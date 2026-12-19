export const VALID_CHANNELS = ['Booth', 'WhatsApp', 'GrabFood'];
export const VALID_INPUT_METHODS = ['kasir', 'paste_wa', 'scan_nota'];
export const VALID_PAYMENT_METHODS = ['Tunai', 'QRIS', 'Transfer', 'GrabFood'];

/** Format Date object to local YYYY-MM-DD string. */
export function localDateString(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Convert text to URL-safe slug. */
export function slugify(text) {
  return (
    String(text || 'menu')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '') || 'menu'
  );
}

/** Normalize string for fuzzy menu matching. */
export function normalizeText(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[*_`~[\]()]/g, ' ')
    .replace(/[^a-z0-9&/\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Parse Indonesian currency strings such as "10k", "10.000", "Rp 15,000", "12rb". */
export function parseMoneyValue(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.max(0, Math.round(raw));
  }
  const str = String(raw || '').trim().toLowerCase();
  if (!str) return 0;

  const kMatch = str.match(/(\d+(?:[.,]\d+)?)\s*(?:k|rb|ribu)\b/i);
  if (kMatch) {
    const num = Number(kMatch[1].replace(',', '.'));
    return Number.isFinite(num) ? Math.max(0, Math.round(num * 1000)) : 0;
  }

  const cleaned = str.replace(/rp/gi, '').replace(/[^\d]/g, '');
  if (!cleaned) return 0;
  const val = Number(cleaned);
  return Number.isFinite(val) ? Math.max(0, Math.round(val)) : 0;
}

/** Match an extracted item name against the catalog menu list. */
export function matchMenuByName(rawName, menus) {
  const target = normalizeText(rawName);
  if (!target || !Array.isArray(menus) || menus.length === 0) return null;

  const exact = menus.find((m) => normalizeText(m.name) === target);
  if (exact) return exact;

  // Common Indonesian / GrabFood / casual aliases
  const aliasTarget = target
    .replace(/\bmac\s*n\s*cheese\b/g, 'mac & cheese')
    .replace(/\bmac\s+and\s+cheese\b/g, 'mac & cheese')
    .replace(/\baglio\s+olio\b/g, 'aglio e olio')
    .replace(/\bal\s*pasta\b/g, 'alepasta')
    .replace(/\bkentang\s*goreng\b/g, 'french fries')
    .replace(/\bes\s+teh\b/g, 'teh')
    .replace(/\bes\s+milo\b/g, 'milo')
    .replace(/\bes\s+matcha\b/g, 'matcha')
    .replace(/\botak\s+otak\b/g, 'otak-otak')
    .trim();

  const aliasExact = menus.find((m) => normalizeText(m.name) === aliasTarget);
  if (aliasExact) return aliasExact;

  // Substring containment preferring longest menu name match
  const candidates = menus
    .map((m) => {
      const norm = normalizeText(m.name);
      if (aliasTarget.includes(norm) || norm.includes(aliasTarget)) {
        return { menu: m, score: norm.length };
      }
      const targetTokens = aliasTarget.split(' ').filter((w) => w.length > 1);
      const menuTokens = norm.split(' ').filter((w) => w.length > 1);
      const overlap = targetTokens.filter((t) => menuTokens.includes(t)).length;
      if (overlap > 0 && overlap >= Math.ceil(menuTokens.length * 0.6)) {
        return { menu: m, score: overlap * 10 - Math.abs(targetTokens.length - menuTokens.length) };
      }
      return null;
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score);

  return candidates[0]?.menu || null;
}

/** Format raw DB menu row for API responses. */
export function formatMenuRow(row) {
  if (!row) return null;
  let variants = [];
  try {
    const parsed = JSON.parse(row.variants_json || '[]');
    if (Array.isArray(parsed)) variants = parsed.map(String).filter(Boolean);
  } catch {
    variants = [];
  }
  return {
    id: Number(row.id),
    name: row.name,
    slug: row.slug,
    category: row.category,
    description: row.description || '',
    price: Number(row.price),
    cost_price: Number(row.cost_price || 0),
    variants,
    is_best_seller: Boolean(row.is_best_seller),
    is_available: Boolean(row.is_available),
    stock: row.stock === null || row.stock === undefined ? null : Number(row.stock),
    sort_order: Number(row.sort_order || 0),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

/** Hydrate order row with sorted numeric item records. */
export function hydrateOrder(orderRow, itemsArg) {
  if (!orderRow) return null;
  const rawItems = itemsArg || orderRow.order_items || orderRow.items || [];
  const { order_items: _discard, ...rest } = orderRow;
  const items = [...rawItems]
    .sort((a, b) => Number(a.id || 0) - Number(b.id || 0))
    .map((it) => ({
      ...it,
      id: Number(it.id),
      order_id: Number(it.order_id),
      menu_id: it.menu_id === null || it.menu_id === undefined ? null : Number(it.menu_id),
      unit_price: Number(it.unit_price),
      unit_hpp: Number(it.unit_hpp || 0),
      qty: Number(it.qty),
      line_total: Number(it.line_total),
      line_hpp: Number(it.line_hpp || 0),
    }));

  const total = Number(rest.total || 0);
  const platformFee = Number(rest.platform_fee || 0);

  return {
    ...rest,
    id: Number(rest.id),
    subtotal: Number(rest.subtotal || 0),
    discount: Number(rest.discount || 0),
    platform_fee: platformFee,
    total,
    net_total: Math.max(0, total - platformFee),
    total_hpp: Number(rest.total_hpp || 0),
    cash_received: Number(rest.cash_received || 0),
    change_amount: Number(rest.change_amount || 0),
    transaction_date: String(rest.transaction_date || '').slice(0, 10) || localDateString(),
    items,
  };
}

/** Aggregate sales, channel/payment breakdowns, top menus, and cashflow report. */
export function aggregateFinanceReport({ entries, paidOrders, pendingOrdersCount, totalOrdersCount }) {
  let totalPemasukan = 0;
  let totalPengeluaran = 0;
  let totalOperasional = 0;
  let totalHppTercatat = 0;

  const dailyMap = new Map();
  const expenseCatMap = new Map();

  for (const e of entries) {
    const amt = Number(e.amount);
    const dateKey = String(e.entry_date || '').slice(0, 10);
    if (!dailyMap.has(dateKey)) {
      dailyMap.set(dateKey, { date: dateKey, pemasukan: 0, pengeluaran: 0 });
    }
    const day = dailyMap.get(dateKey);

    if (e.type === 'pemasukan') {
      totalPemasukan += amt;
      day.pemasukan += amt;
    } else {
      totalPengeluaran += amt;
      day.pengeluaran += amt;
      if (e.is_auto && e.category === 'Modal / HPP') {
        totalHppTercatat += amt;
      } else {
        totalOperasional += amt;
      }
      expenseCatMap.set(e.category, (expenseCatMap.get(e.category) || 0) + amt);
    }
  }

  let totalOmzetKotor = 0;
  let totalPlatformFee = 0;
  let totalDiskon = 0;
  let totalPorsiTerjual = 0;
  let estimasiHppPenjualan = 0;

  const menuAgg = new Map();
  const channelMap = new Map();
  const paymentMap = new Map();
  const inputMethodMap = new Map();

  for (const order of paidOrders) {
    const total = Number(order.total || 0);
    const fee = Number(order.platform_fee || 0);
    const net = Math.max(0, total - fee);

    totalOmzetKotor += total;
    totalPlatformFee += fee;
    totalDiskon += Number(order.discount || 0);
    estimasiHppPenjualan += Number(order.total_hpp || 0);

    const ch = order.channel || 'Booth';
    const chPrev = channelMap.get(ch) || { channel: ch, count: 0, gross: 0, fee: 0, net: 0 };
    chPrev.count += 1;
    chPrev.gross += total;
    chPrev.fee += fee;
    chPrev.net += net;
    channelMap.set(ch, chPrev);

    const pm = order.payment_method || 'Tunai';
    const pmPrev = paymentMap.get(pm) || { payment_method: pm, count: 0, total: 0 };
    pmPrev.count += 1;
    pmPrev.total += net;
    paymentMap.set(pm, pmPrev);

    const im = order.input_method || 'kasir';
    const imPrev = inputMethodMap.get(im) || { input_method: im, count: 0, total: 0 };
    imPrev.count += 1;
    imPrev.total += net;
    inputMethodMap.set(im, imPrev);

    for (const it of order.items || []) {
      const qty = Number(it.qty || 0);
      totalPorsiTerjual += qty;
      const prev = menuAgg.get(it.menu_name) || {
        menu_name: it.menu_name,
        total_qty: 0,
        total_omzet: 0,
      };
      prev.total_qty += qty;
      prev.total_omzet += Number(it.line_total || 0);
      menuAgg.set(it.menu_name, prev);
    }
  }

  const daily_series = [...dailyMap.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-31);

  const expense_by_category = [...expenseCatMap.entries()]
    .map(([category, total]) => ({ category, total }))
    .sort((a, b) => b.total - a.total);

  const top_menus = [...menuAgg.values()]
    .sort((a, b) => b.total_qty - a.total_qty)
    .slice(0, 12);

  const by_channel = [...channelMap.values()].sort((a, b) => b.net - a.net);
  const by_payment = [...paymentMap.values()].sort((a, b) => b.total - a.total);
  const by_input_method = [...inputMethodMap.values()].sort((a, b) => b.count - a.count);

  return {
    summary: {
      total_omzet_kotor: totalOmzetKotor,
      total_platform_fee: totalPlatformFee,
      total_diskon: totalDiskon,
      total_porsi_terjual: totalPorsiTerjual,
      total_pemasukan: totalPemasukan,
      total_pengeluaran: totalPengeluaran,
      total_pengeluaran_operasional: totalOperasional,
      total_hpp_tercatat: totalHppTercatat,
      estimasi_hpp_penjualan: estimasiHppPenjualan,
      laba_bersih: totalPemasukan - totalPengeluaran,
      arus_kas_operasional: totalPemasukan - totalOperasional,
      orders_count: totalOrdersCount,
      paid_orders_count: paidOrders.length,
      pending_orders_count: pendingOrdersCount,
    },
    daily_series,
    expense_by_category,
    top_menus,
    by_channel,
    by_payment,
    by_input_method,
    entries,
  };
}
