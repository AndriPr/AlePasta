import {
  VALID_CHANNELS,
  VALID_INPUT_METHODS,
  VALID_PAYMENT_METHODS,
  localDateString,
  normalizeText,
} from '../utils.js';

/** Normalize and validate an incoming order payload before DB insertion. */
export function prepareOrderPayload(payload, menuMap) {
  const rawItems = Array.isArray(payload.items) ? payload.items : [];
  if (rawItems.length === 0) {
    throw Object.assign(new Error('Daftar item penjualan masih kosong'), { status: 400 });
  }

  const channel = VALID_CHANNELS.includes(payload.channel) ? payload.channel : 'Booth';
  const inputMethod = VALID_INPUT_METHODS.includes(payload.input_method)
    ? payload.input_method
    : 'kasir';
  const paymentMethod = VALID_PAYMENT_METHODS.includes(payload.payment_method)
    ? payload.payment_method
    : channel === 'GrabFood'
      ? 'GrabFood'
      : 'Tunai';

  const transactionDate = /^\d{4}-\d{2}-\d{2}$/.test(String(payload.transaction_date || '').trim())
    ? String(payload.transaction_date).trim()
    : localDateString();

  const paymentStatus = payload.payment_status === 'belum_bayar' ? 'belum_bayar' : 'lunas';
  const orderStatus = payload.order_status === 'dibatalkan' ? 'dibatalkan' : 'selesai';

  const preparedItems = [];
  let subtotal = 0;
  let totalHpp = 0;

  for (const reqItem of rawItems) {
    const qty = Math.max(1, Math.round(Number(reqItem.qty) || 1));
    const menu = reqItem.menu_id ? menuMap.get(Number(reqItem.menu_id)) : null;

    if (reqItem.menu_id && !menu) {
      throw Object.assign(new Error('Salah satu menu katalog tidak ditemukan'), { status: 400 });
    }
    if (menu && menu.stock !== null && menu.stock !== undefined && Number(menu.stock) < qty) {
      throw Object.assign(
        new Error(`Stok "${menu.name}" hanya tersisa ${menu.stock}`),
        { status: 400 }
      );
    }

    const menuName = String(reqItem.menu_name || menu?.name || '').trim();
    if (!menuName) {
      throw Object.assign(new Error('Nama item menu tidak boleh kosong'), { status: 400 });
    }

    const hasCustomPrice =
      reqItem.unit_price !== undefined &&
      reqItem.unit_price !== null &&
      reqItem.unit_price !== '';
    const unitPrice = hasCustomPrice
      ? Math.max(0, Math.round(Number(reqItem.unit_price) || 0))
      : Number(menu?.price || 0);
    const unitHpp = Number(menu?.cost_price || reqItem.unit_hpp || 0);
    const lineTotal = unitPrice * qty;
    const lineHpp = unitHpp * qty;

    subtotal += lineTotal;
    totalHpp += lineHpp;

    preparedItems.push({
      menu_id: menu ? Number(menu.id) : null,
      menu_name: menuName,
      variant: String(reqItem.variant || '').trim(),
      unit_price: unitPrice,
      unit_hpp: unitHpp,
      qty,
      line_total: lineTotal,
      line_hpp: lineHpp,
      item_note: String(reqItem.item_note || '').trim(),
    });
  }

  const discount = Math.min(subtotal, Math.max(0, Math.round(Number(payload.discount) || 0)));
  const platformFee = Math.max(0, Math.round(Number(payload.platform_fee) || 0));
  const total = Math.max(0, subtotal - discount);
  const cashReceived =
    paymentMethod === 'Tunai'
      ? Math.max(0, Math.round(Number(payload.cash_received) || total))
      : total;
  const changeAmount =
    paymentMethod === 'Tunai' && cashReceived >= total ? cashReceived - total : 0;

  return {
    channel,
    input_method: inputMethod,
    receipt_ref: String(payload.receipt_ref || '').trim(),
    customer_name:
      String(payload.customer_name || '').trim() ||
      (channel === 'GrabFood'
        ? 'Order GrabFood'
        : channel === 'WhatsApp'
          ? 'Order WhatsApp'
          : 'Pelanggan Umum'),
    customer_phone: String(payload.customer_phone || '').trim(),
    notes: String(payload.notes || '').trim(),
    payment_method: paymentMethod,
    payment_status: paymentStatus,
    order_status: orderStatus,
    subtotal,
    discount,
    platform_fee: platformFee,
    total,
    total_hpp: totalHpp,
    cash_received: cashReceived,
    change_amount: changeAmount,
    transaction_date: transactionDate,
    items: preparedItems,
  };
}

/** Build auto-generated finance entries for a paid order. */
export function buildAutoFinanceInserts(order, autoRecordHpp) {
  if (order.payment_status !== 'lunas' || order.order_status === 'dibatalkan') {
    return [];
  }

  const entryDate = String(order.transaction_date || '').slice(0, 10) || localDateString();
  const netAmount = Math.max(0, Number(order.total || 0) - Number(order.platform_fee || 0));
  const channel = order.channel || 'Booth';

  const rows = [
    {
      type: 'pemasukan',
      category: `Penjualan ${channel}`,
      amount: netAmount,
      description: `Rekap #${order.order_code} (${order.customer_name})${
        order.receipt_ref ? ` [${order.receipt_ref}]` : ''
      }`,
      payment_method: order.payment_method || 'Tunai',
      channel,
      order_id: order.id,
      is_auto: true,
      entry_date: entryDate,
    },
  ];

  if (autoRecordHpp && Number(order.total_hpp) > 0) {
    rows.push({
      type: 'pengeluaran',
      category: 'Modal / HPP',
      amount: Number(order.total_hpp),
      description: `Modal bahan (HPP) #${order.order_code}`,
      payment_method: order.payment_method || 'Tunai',
      channel,
      order_id: order.id,
      is_auto: true,
      entry_date: entryDate,
    });
  }

  return rows;
}

/** Detect potential duplicate receipts among existing non-cancelled orders. */
export function annotateDraftDuplicates(drafts, existingOrders) {
  const activeOrders = (existingOrders || []).filter((o) => o.order_status !== 'dibatalkan');
  return drafts.map((draft) => {
    const ref = String(draft.receipt_ref || '').trim().toLowerCase();
    if (ref) {
      const refHit = activeOrders.find(
        (o) => String(o.receipt_ref || '').trim().toLowerCase() === ref
      );
      if (refHit) {
        return {
          ...draft,
          duplicate_warning: `Kode nota "${draft.receipt_ref}" sudah pernah tercatat (#${refHit.order_code}).`,
        };
      }
    }

    const firstItem = normalizeText(draft.items?.[0]?.menu_name || '');
    const sigHit = activeOrders.find(
      (o) =>
        o.transaction_date === draft.transaction_date &&
        o.channel === draft.channel &&
        Number(o.total) === Number(draft.total) &&
        normalizeText(o.items?.[0]?.menu_name || '') === firstItem &&
        (o.items?.length || 0) === (draft.items?.length || 0)
    );

    if (sigHit) {
      return {
        ...draft,
        duplicate_warning: `Kemungkinan duplikat dengan transaksi #${sigHit.order_code} (${sigHit.transaction_date}, ${sigHit.channel}, Rp ${Number(sigHit.total).toLocaleString('id-ID')}).`,
      };
    }

    return { ...draft, duplicate_warning: '' };
  });
}
