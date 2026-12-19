import { createClient } from '@supabase/supabase-js';
import {
  VALID_CHANNELS,
  VALID_PAYMENT_METHODS,
  aggregateFinanceReport,
  formatMenuRow,
  hydrateOrder,
  slugify,
} from '../utils.js';
import {
  annotateDraftDuplicates,
  buildAutoFinanceInserts,
  prepareOrderPayload,
} from './sharedOrderPrep.js';

function mapSupabaseError(error) {
  if (!error) return null;
  const msg = String(error.message || '');
  if (
    error.code === 'PGRST205' ||
    error.code === '42P01' ||
    msg.includes('Could not find the table') ||
    msg.includes('does not exist')
  ) {
    return Object.assign(
      new Error('Tabel Supabase belum dibuat. Jalankan file supabase/schema.sql di SQL Editor Supabase.'),
      { status: 503, code: 'SCHEMA_NOT_READY' }
    );
  }
  return Object.assign(new Error(msg || 'Supabase database error'), {
    status: error.status || 500,
    code: error.code,
  });
}

function unwrap({ data, error }) {
  if (error) throw mapSupabaseError(error);
  return data;
}

/** Create Supabase PostgreSQL storage adapter using server Secret Key. */
export function createSupabaseAdapter({ url, secretKey }) {
  const supabase = createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  async function checkSchemaReady() {
    const { error } = await supabase.from('settings').select('key').limit(1);
    if (!error) return { ok: true, schema_ready: true };
    const mapped = mapSupabaseError(error);
    if (mapped.code === 'SCHEMA_NOT_READY') {
      return { ok: true, schema_ready: false, message: mapped.message };
    }
    return { ok: false, schema_ready: false, message: mapped.message };
  }

  async function getAllSettings() {
    const rows = unwrap(await supabase.from('settings').select('key, value'));
    const obj = {};
    for (const r of rows || []) obj[r.key] = r.value;
    return obj;
  }

  async function updateSettings(updates, allowedKeys) {
    const upsertRows = [];
    for (const key of allowedKeys) {
      if (updates[key] === undefined) continue;
      let val = String(updates[key]).trim();
      if (key === 'staff_pin' && !/^\d{4,8}$/.test(val)) {
        throw Object.assign(new Error('PIN harus 4 sampai 8 digit angka'), { status: 400 });
      }
      if (key === 'auto_record_hpp') {
        val = val === '1' || val === 'true' ? '1' : '0';
      }
      upsertRows.push({ key, value: val });
    }
    if (upsertRows.length > 0) {
      unwrap(await supabase.from('settings').upsert(upsertRows, { onConflict: 'key' }));
    }
    return getAllSettings();
  }

  async function listMenus({ includeUnavailable = false } = {}) {
    let query = supabase
      .from('menus')
      .select('*')
      .order('sort_order', { ascending: true })
      .order('id', { ascending: true });
    if (!includeUnavailable) {
      query = query.eq('is_available', true);
    }
    const rows = unwrap(await query);
    return (rows || []).map(formatMenuRow);
  }

  async function getMenuById(id) {
    const { data, error } = await supabase
      .from('menus')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) throw mapSupabaseError(error);
    return formatMenuRow(data);
  }

  async function createMenu(data) {
    const name = String(data.name || '').trim();
    if (!name) throw Object.assign(new Error('Nama menu wajib diisi'), { status: 400 });

    const baseSlug = slugify(name);
    const { data: existing } = await supabase
      .from('menus')
      .select('id')
      .eq('slug', baseSlug)
      .maybeSingle();
    const slug = existing ? `${baseSlug}-${Date.now().toString(36)}` : baseSlug;

    const { data: maxRows } = await supabase
      .from('menus')
      .select('sort_order')
      .order('sort_order', { ascending: false })
      .limit(1);
    const maxSort = Number(maxRows?.[0]?.sort_order || 0);

    const stock =
      data.stock === '' || data.stock === null || data.stock === undefined
        ? null
        : Math.max(0, Math.round(Number(data.stock)));
    const variants = Array.isArray(data.variants)
      ? data.variants.map((v) => String(v).trim()).filter(Boolean)
      : [];

    const row = unwrap(
      await supabase
        .from('menus')
        .insert({
          name,
          slug,
          category: String(data.category || 'Pasta').trim() || 'Pasta',
          description: String(data.description || '').trim(),
          price: Math.max(0, Math.round(Number(data.price) || 0)),
          cost_price: Math.max(0, Math.round(Number(data.cost_price) || 0)),
          variants_json: JSON.stringify(variants),
          is_best_seller: Boolean(data.is_best_seller),
          is_available: data.is_available === false ? false : true,
          stock,
          sort_order: Number.isFinite(Number(data.sort_order))
            ? Number(data.sort_order)
            : maxSort + 1,
        })
        .select('*')
        .single()
    );
    return formatMenuRow(row);
  }

  async function updateMenu(id, data) {
    const current = await getMenuById(id);
    if (!current) throw Object.assign(new Error('Menu tidak ditemukan'), { status: 404 });

    const name = data.name !== undefined ? String(data.name).trim() : current.name;
    if (!name) throw Object.assign(new Error('Nama menu wajib diisi'), { status: 400 });

    const patch = {
      name,
      category:
        data.category !== undefined ? String(data.category).trim() || 'Pasta' : current.category,
      description:
        data.description !== undefined ? String(data.description).trim() : current.description,
      price:
        data.price !== undefined
          ? Math.max(0, Math.round(Number(data.price) || 0))
          : current.price,
      cost_price:
        data.cost_price !== undefined
          ? Math.max(0, Math.round(Number(data.cost_price) || 0))
          : current.cost_price,
      is_best_seller:
        data.is_best_seller !== undefined ? Boolean(data.is_best_seller) : current.is_best_seller,
      is_available:
        data.is_available !== undefined ? Boolean(data.is_available) : current.is_available,
      updated_at: new Date().toISOString(),
    };

    if (data.stock !== undefined) {
      patch.stock =
        data.stock === '' || data.stock === null
          ? null
          : Math.max(0, Math.round(Number(data.stock)));
    }
    if (data.variants !== undefined) {
      const arr = Array.isArray(data.variants)
        ? data.variants.map((v) => String(v).trim()).filter(Boolean)
        : [];
      patch.variants_json = JSON.stringify(arr);
    }

    const updated = unwrap(
      await supabase.from('menus').update(patch).eq('id', id).select('*').single()
    );
    return formatMenuRow(updated);
  }

  async function deleteMenu(id) {
    const deleted = unwrap(
      await supabase.from('menus').delete().eq('id', id).select('id')
    );
    if (!deleted || deleted.length === 0) {
      throw Object.assign(new Error('Menu tidak ditemukan'), { status: 404 });
    }
  }

  async function getOrderById(id) {
    const { data, error } = await supabase
      .from('orders')
      .select('*, order_items(*)')
      .eq('id', id)
      .maybeSingle();
    if (error) throw mapSupabaseError(error);
    return hydrateOrder(data);
  }

  async function listOrders({ status, channel, input_method, payment_method, from, to, limit = 200 } = {}) {
    let query = supabase
      .from('orders')
      .select('*, order_items(*)')
      .order('transaction_date', { ascending: false })
      .order('id', { ascending: false })
      .limit(Math.min(500, Math.max(1, Number(limit) || 200)));

    if (status && status !== 'semua') query = query.eq('order_status', status);
    if (channel && channel !== 'semua') query = query.eq('channel', channel);
    if (input_method && input_method !== 'semua') query = query.eq('input_method', input_method);
    if (payment_method && payment_method !== 'semua') query = query.eq('payment_method', payment_method);
    if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) query = query.gte('transaction_date', from);
    if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) query = query.lte('transaction_date', to);

    const rows = unwrap(await query);
    return (rows || []).map((r) => hydrateOrder(r));
  }

  async function generateOrderCode(txDate) {
    const yy = txDate.slice(2, 4);
    const mm = txDate.slice(5, 7);
    const dd = txDate.slice(8, 10);
    const prefix = `AP-${yy}${mm}${dd}-`;
    const rows = unwrap(
      await supabase
        .from('orders')
        .select('order_code')
        .like('order_code', `${prefix}%`)
        .order('id', { ascending: false })
        .limit(1)
    );
    let seq = 1;
    if (rows?.[0]?.order_code) {
      const tail = Number(rows[0].order_code.slice(prefix.length));
      if (Number.isFinite(tail)) seq = tail + 1;
    }
    return `${prefix}${String(seq).padStart(3, '0')}`;
  }

  async function syncOrderFinance(order) {
    unwrap(
      await supabase
        .from('finance_entries')
        .delete()
        .eq('order_id', order.id)
        .eq('is_auto', true)
    );

    const settings = await getAllSettings();
    const inserts = buildAutoFinanceInserts(order, settings.auto_record_hpp === '1');
    if (inserts.length > 0) {
      unwrap(await supabase.from('finance_entries').insert(inserts));
    }
  }

  async function adjustStockItems(items, direction) {
    for (const item of items) {
      if (!item.menu_id) continue;
      const delta = direction * Number(item.qty);
      const { error } = await supabase.rpc('adjust_menu_stock', {
        p_menu_id: item.menu_id,
        p_delta: delta,
      });
      if (error) {
        throw Object.assign(
          new Error(error.message || `Stok "${item.menu_name}" tidak mencukupi`),
          { status: 400 }
        );
      }
    }
  }

  async function createOrder(payload) {
    const menuRows = await listMenus({ includeUnavailable: true });
    const menuMap = new Map(menuRows.map((m) => [Number(m.id), m]));
    const prep = prepareOrderPayload(payload, menuMap);
    const orderCode = await generateOrderCode(prep.transaction_date);

    let adjustedItems = [];
    if (prep.order_status !== 'dibatalkan') {
      await adjustStockItems(prep.items, -1);
      adjustedItems = prep.items;
    }

    let insertedOrder = null;
    try {
      insertedOrder = unwrap(
        await supabase
          .from('orders')
          .insert({
            order_code: orderCode,
            channel: prep.channel,
            input_method: prep.input_method,
            receipt_ref: prep.receipt_ref,
            customer_name: prep.customer_name,
            customer_phone: prep.customer_phone,
            notes: prep.notes,
            payment_method: prep.payment_method,
            payment_status: prep.payment_status,
            order_status: prep.order_status,
            subtotal: prep.subtotal,
            discount: prep.discount,
            platform_fee: prep.platform_fee,
            total: prep.total,
            total_hpp: prep.total_hpp,
            cash_received: prep.cash_received,
            change_amount: prep.change_amount,
            transaction_date: prep.transaction_date,
          })
          .select('*')
          .single()
      );

      unwrap(
        await supabase.from('order_items').insert(
          prep.items.map((it) => ({
            order_id: insertedOrder.id,
            ...it,
          }))
        )
      );

      await syncOrderFinance(insertedOrder);
    } catch (err) {
      if (insertedOrder?.id) {
        await supabase.from('orders').delete().eq('id', insertedOrder.id);
      }
      if (adjustedItems.length > 0) {
        await adjustStockItems(adjustedItems, 1).catch(() => {});
      }
      throw err;
    }

    return getOrderById(insertedOrder.id);
  }

  async function updateOrder(id, updates) {
    const existing = await getOrderById(id);
    if (!existing) throw Object.assign(new Error('Transaksi tidak ditemukan'), { status: 404 });

    const nextOrderStatus = ['selesai', 'dibatalkan'].includes(updates.order_status)
      ? updates.order_status
      : existing.order_status;
    const nextPaymentStatus = ['belum_bayar', 'lunas'].includes(updates.payment_status)
      ? updates.payment_status
      : existing.payment_status;
    const nextPaymentMethod = VALID_PAYMENT_METHODS.includes(updates.payment_method)
      ? updates.payment_method
      : existing.payment_method;
    const nextChannel = VALID_CHANNELS.includes(updates.channel)
      ? updates.channel
      : existing.channel;

    if (existing.order_status !== 'dibatalkan' && nextOrderStatus === 'dibatalkan') {
      await adjustStockItems(existing.items, 1);
    } else if (existing.order_status === 'dibatalkan' && nextOrderStatus !== 'dibatalkan') {
      await adjustStockItems(existing.items, -1);
    }

    const updatedOrder = unwrap(
      await supabase
        .from('orders')
        .update({
          order_status: nextOrderStatus,
          payment_status: nextPaymentStatus,
          payment_method: nextPaymentMethod,
          channel: nextChannel,
          updated_at: new Date().toISOString(),
        })
        .eq('id', id)
        .select('*')
        .single()
    );

    await syncOrderFinance(updatedOrder);
    return getOrderById(id);
  }

  async function createFinanceEntry(data) {
    const type = data.type === 'pemasukan' ? 'pemasukan' : 'pengeluaran';
    const amount = Math.round(Number(data.amount) || 0);
    if (amount <= 0) throw Object.assign(new Error('Nominal harus lebih dari Rp 0'), { status: 400 });
    const description = String(data.description || '').trim();
    if (!description) throw Object.assign(new Error('Keterangan wajib diisi'), { status: 400 });
    const category = String(data.category || (type === 'pemasukan' ? 'Pemasukan Lain' : 'Belanja Bahan')).trim();
    const paymentMethod = VALID_PAYMENT_METHODS.includes(data.payment_method) ? data.payment_method : 'Tunai';
    const channel = VALID_CHANNELS.includes(data.channel) ? data.channel : 'Booth';
    const entryDate = /^\d{4}-\d{2}-\d{2}$/.test(String(data.entry_date || ''))
      ? String(data.entry_date)
      : undefined;

    const row = unwrap(
      await supabase
        .from('finance_entries')
        .insert({
          type,
          category,
          amount,
          description,
          payment_method: paymentMethod,
          channel,
          order_id: null,
          is_auto: false,
          ...(entryDate ? { entry_date: entryDate } : {}),
        })
        .select('*')
        .single()
    );

    return { ...row, id: Number(row.id), amount: Number(row.amount), is_auto: Boolean(row.is_auto) };
  }

  async function deleteFinanceEntry(id) {
    const { data: row, error } = await supabase
      .from('finance_entries')
      .select('id, is_auto')
      .eq('id', id)
      .maybeSingle();
    if (error) throw mapSupabaseError(error);
    if (!row) throw Object.assign(new Error('Catatan keuangan tidak ditemukan'), { status: 404 });
    if (row.is_auto) {
      throw Object.assign(
        new Error('Catatan otomatis dari transaksi tidak dapat dihapus langsung; batalkan transaksi di tab Riwayat.'),
        { status: 400 }
      );
    }
    unwrap(await supabase.from('finance_entries').delete().eq('id', id));
  }

  async function getFinanceReport({ from, to, type, channel } = {}) {
    let finQuery = supabase
      .from('finance_entries')
      .select('*')
      .order('entry_date', { ascending: false })
      .order('id', { ascending: false })
      .limit(2000);

    if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) finQuery = finQuery.gte('entry_date', from);
    if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) finQuery = finQuery.lte('entry_date', to);
    if (channel && channel !== 'semua') finQuery = finQuery.eq('channel', channel);

    let orderQuery = supabase
      .from('orders')
      .select('*, order_items(*)')
      .neq('order_status', 'dibatalkan')
      .limit(2000);

    if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) orderQuery = orderQuery.gte('transaction_date', from);
    if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) orderQuery = orderQuery.lte('transaction_date', to);
    if (channel && channel !== 'semua') orderQuery = orderQuery.eq('channel', channel);

    const [finRes, ordRes] = await Promise.all([finQuery, orderQuery]);
    const allEntries = (unwrap(finRes) || []).map((e) => ({
      ...e,
      id: Number(e.id),
      amount: Number(e.amount),
      is_auto: Boolean(e.is_auto),
    }));
    const allOrders = (unwrap(ordRes) || []).map((o) => hydrateOrder(o));

    const paidOrders = allOrders.filter((o) => o.payment_status === 'lunas');
    const pendingOrdersCount = allOrders.filter((o) => o.payment_status === 'belum_bayar').length;

    const aggregated = aggregateFinanceReport({
      entries: allEntries,
      paidOrders,
      pendingOrdersCount,
      totalOrdersCount: allOrders.length,
    });

    const filteredEntries =
      type === 'pemasukan' || type === 'pengeluaran'
        ? allEntries.filter((e) => e.type === type)
        : allEntries;

    return {
      ...aggregated,
      entries: filteredEntries.slice(0, 300),
    };
  }

  async function findDuplicateWarnings(drafts) {
    const recent = await listOrders({ status: 'selesai', limit: 300 });
    return annotateDraftDuplicates(drafts, recent);
  }

  return {
    driver: 'supabase',
    checkSchemaReady,
    getAllSettings,
    updateSettings,
    listMenus,
    getMenuById,
    createMenu,
    updateMenu,
    deleteMenu,
    getOrderById,
    listOrders,
    createOrder,
    updateOrder,
    createFinanceEntry,
    deleteFinanceEntry,
    getFinanceReport,
    findDuplicateWarnings,
  };
}
