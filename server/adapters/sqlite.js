import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { DEFAULT_SETTINGS, INITIAL_MENUS } from '../seedData.js';
import {
  VALID_CHANNELS,
  VALID_PAYMENT_METHODS,
  aggregateFinanceReport,
  formatMenuRow,
  hydrateOrder,
  localDateString,
  slugify,
} from '../utils.js';
import {
  annotateDraftDuplicates,
  buildAutoFinanceInserts,
  prepareOrderPayload,
} from './sharedOrderPrep.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Create local SQLite storage adapter (used automatically when Supabase env vars are absent). */
export function createSqliteAdapter() {
  const DATA_DIR = process.env.DATA_DIR || path.resolve(__dirname, '..', '..', 'data');
  const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, 'alepasta_rekap.db');

  fs.mkdirSync(DATA_DIR, { recursive: true });

  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS menus (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      slug TEXT UNIQUE NOT NULL,
      category TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      price INTEGER NOT NULL,
      cost_price INTEGER NOT NULL DEFAULT 0,
      variants_json TEXT NOT NULL DEFAULT '[]',
      is_best_seller INTEGER NOT NULL DEFAULT 0,
      is_available INTEGER NOT NULL DEFAULT 1,
      stock INTEGER,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_code TEXT UNIQUE NOT NULL,
      channel TEXT NOT NULL DEFAULT 'Booth' CHECK(channel IN ('Booth', 'WhatsApp', 'GrabFood')),
      input_method TEXT NOT NULL DEFAULT 'kasir' CHECK(input_method IN ('kasir', 'paste_wa', 'scan_nota')),
      receipt_ref TEXT NOT NULL DEFAULT '',
      customer_name TEXT NOT NULL DEFAULT 'Pelanggan Umum',
      customer_phone TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      payment_method TEXT NOT NULL DEFAULT 'Tunai' CHECK(payment_method IN ('Tunai', 'QRIS', 'Transfer', 'GrabFood')),
      payment_status TEXT NOT NULL DEFAULT 'lunas' CHECK(payment_status IN ('belum_bayar', 'lunas')),
      order_status TEXT NOT NULL DEFAULT 'selesai' CHECK(order_status IN ('selesai', 'dibatalkan')),
      subtotal INTEGER NOT NULL DEFAULT 0,
      discount INTEGER NOT NULL DEFAULT 0,
      platform_fee INTEGER NOT NULL DEFAULT 0,
      total INTEGER NOT NULL DEFAULT 0,
      total_hpp INTEGER NOT NULL DEFAULT 0,
      cash_received INTEGER NOT NULL DEFAULT 0,
      change_amount INTEGER NOT NULL DEFAULT 0,
      transaction_date TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      menu_id INTEGER REFERENCES menus(id) ON DELETE SET NULL,
      menu_name TEXT NOT NULL,
      variant TEXT NOT NULL DEFAULT '',
      unit_price INTEGER NOT NULL,
      unit_hpp INTEGER NOT NULL DEFAULT 0,
      qty INTEGER NOT NULL,
      line_total INTEGER NOT NULL,
      line_hpp INTEGER NOT NULL DEFAULT 0,
      item_note TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS finance_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL CHECK(type IN ('pemasukan', 'pengeluaran')),
      category TEXT NOT NULL,
      amount INTEGER NOT NULL,
      description TEXT NOT NULL,
      payment_method TEXT NOT NULL DEFAULT 'Tunai',
      channel TEXT NOT NULL DEFAULT 'Booth',
      order_id INTEGER REFERENCES orders(id) ON DELETE CASCADE,
      is_auto INTEGER NOT NULL DEFAULT 0,
      entry_date TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );
  `);

  const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
    insertSetting.run(k, v);
  }

  const menuCount = db.prepare('SELECT COUNT(*) AS count FROM menus').get().count;
  if (menuCount === 0) {
    const insertMenu = db.prepare(`
      INSERT INTO menus (
        name, slug, category, description, price, cost_price,
        variants_json, is_best_seller, is_available, stock, sort_order
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?)
    `);
    INITIAL_MENUS.forEach((m, idx) => {
      const [name, category, description, price, costPrice, variants, bestSeller] = m;
      insertMenu.run(
        name,
        slugify(name),
        category,
        description,
        price,
        costPrice,
        JSON.stringify(variants),
        bestSeller ? 1 : 0,
        idx + 1
      );
    });
  }

  function withTransaction(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  function getAllSettingsSync() {
    const rows = db.prepare('SELECT key, value FROM settings').all();
    const obj = {};
    for (const r of rows) obj[r.key] = r.value;
    return obj;
  }

  function hydrateSync(row) {
    if (!row) return null;
    const items = db.prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY id ASC').all(row.id);
    return hydrateOrder(row, items);
  }

  function syncOrderFinanceSync(orderId) {
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    if (!order) return;
    db.prepare('DELETE FROM finance_entries WHERE order_id = ? AND is_auto = 1').run(orderId);
    const settings = getAllSettingsSync();
    const inserts = buildAutoFinanceInserts(order, settings.auto_record_hpp === '1');
    const stmt = db.prepare(`
      INSERT INTO finance_entries (
        type, category, amount, description, payment_method, channel, order_id, is_auto, entry_date
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
    `);
    for (const row of inserts) {
      stmt.run(
        row.type,
        row.category,
        row.amount,
        row.description,
        row.payment_method,
        row.channel,
        row.order_id,
        row.entry_date
      );
    }
  }

  function generateOrderCodeSync(txDate) {
    const d = txDate && /^\d{4}-\d{2}-\d{2}$/.test(txDate) ? txDate : localDateString();
    const yy = d.slice(2, 4);
    const mm = d.slice(5, 7);
    const dd = d.slice(8, 10);
    const prefix = `AP-${yy}${mm}${dd}-`;
    const last = db
      .prepare('SELECT order_code FROM orders WHERE order_code LIKE ? ORDER BY id DESC LIMIT 1')
      .get(`${prefix}%`);
    let seq = 1;
    if (last?.order_code) {
      const tail = Number(last.order_code.slice(prefix.length));
      if (Number.isFinite(tail)) seq = tail + 1;
    }
    return `${prefix}${String(seq).padStart(3, '0')}`;
  }

  return {
    driver: 'sqlite',

    async checkSchemaReady() {
      return { ok: true, schema_ready: true };
    },

    async getAllSettings() {
      return getAllSettingsSync();
    },

    async updateSettings(updates, allowedKeys) {
      const stmt = db.prepare(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
      );
      for (const key of allowedKeys) {
        if (updates[key] === undefined) continue;
        let val = String(updates[key]).trim();
        if (key === 'staff_pin' && !/^\d{4,8}$/.test(val)) {
          throw Object.assign(new Error('PIN harus 4 sampai 8 digit angka'), { status: 400 });
        }
        if (key === 'auto_record_hpp') {
          val = val === '1' || val === 'true' ? '1' : '0';
        }
        stmt.run(key, val);
      }
      return getAllSettingsSync();
    },

    async listMenus({ includeUnavailable = false } = {}) {
      const sql = includeUnavailable
        ? 'SELECT * FROM menus ORDER BY sort_order ASC, id ASC'
        : 'SELECT * FROM menus WHERE is_available = 1 ORDER BY sort_order ASC, id ASC';
      return db.prepare(sql).all().map(formatMenuRow);
    },

    async getMenuById(id) {
      return formatMenuRow(db.prepare('SELECT * FROM menus WHERE id = ?').get(id));
    },

    async createMenu(data) {
      const name = String(data.name || '').trim();
      if (!name) throw Object.assign(new Error('Nama menu wajib diisi'), { status: 400 });
      const baseSlug = slugify(name);
      const exists = db.prepare('SELECT id FROM menus WHERE slug = ?').get(baseSlug);
      const slug = exists ? `${baseSlug}-${Date.now().toString(36)}` : baseSlug;
      const maxSort = Number(db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM menus').get().m || 0);
      const stock =
        data.stock === '' || data.stock === null || data.stock === undefined
          ? null
          : Math.max(0, Math.round(Number(data.stock)));
      const variants = Array.isArray(data.variants)
        ? data.variants.map((v) => String(v).trim()).filter(Boolean)
        : [];

      const res = db
        .prepare(`
          INSERT INTO menus (
            name, slug, category, description, price, cost_price,
            variants_json, is_best_seller, is_available, stock, sort_order
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          name,
          slug,
          String(data.category || 'Pasta').trim() || 'Pasta',
          String(data.description || '').trim(),
          Math.max(0, Math.round(Number(data.price) || 0)),
          Math.max(0, Math.round(Number(data.cost_price) || 0)),
          JSON.stringify(variants),
          data.is_best_seller ? 1 : 0,
          data.is_available === false ? 0 : 1,
          stock,
          Number.isFinite(Number(data.sort_order)) ? Number(data.sort_order) : maxSort + 1
        );
      return formatMenuRow(db.prepare('SELECT * FROM menus WHERE id = ?').get(res.lastInsertRowid));
    },

    async updateMenu(id, data) {
      const current = formatMenuRow(db.prepare('SELECT * FROM menus WHERE id = ?').get(id));
      if (!current) throw Object.assign(new Error('Menu tidak ditemukan'), { status: 404 });

      const name = data.name !== undefined ? String(data.name).trim() : current.name;
      if (!name) throw Object.assign(new Error('Nama menu wajib diisi'), { status: 400 });

      const stock =
        data.stock !== undefined
          ? data.stock === '' || data.stock === null
            ? null
            : Math.max(0, Math.round(Number(data.stock)))
          : current.stock;
      const variants =
        data.variants !== undefined
          ? Array.isArray(data.variants)
            ? data.variants.map((v) => String(v).trim()).filter(Boolean)
            : []
          : current.variants;

      db.prepare(`
        UPDATE menus
        SET name = ?, category = ?, description = ?, price = ?, cost_price = ?,
            variants_json = ?, is_best_seller = ?, is_available = ?, stock = ?,
            updated_at = datetime('now', 'localtime')
        WHERE id = ?
      `).run(
        name,
        data.category !== undefined ? String(data.category).trim() || 'Pasta' : current.category,
        data.description !== undefined ? String(data.description).trim() : current.description,
        data.price !== undefined ? Math.max(0, Math.round(Number(data.price) || 0)) : current.price,
        data.cost_price !== undefined ? Math.max(0, Math.round(Number(data.cost_price) || 0)) : current.cost_price,
        JSON.stringify(variants),
        data.is_best_seller !== undefined ? (data.is_best_seller ? 1 : 0) : current.is_best_seller ? 1 : 0,
        data.is_available !== undefined ? (data.is_available ? 1 : 0) : current.is_available ? 1 : 0,
        stock,
        id
      );

      return formatMenuRow(db.prepare('SELECT * FROM menus WHERE id = ?').get(id));
    },

    async deleteMenu(id) {
      const res = db.prepare('DELETE FROM menus WHERE id = ?').run(id);
      if (res.changes === 0) throw Object.assign(new Error('Menu tidak ditemukan'), { status: 404 });
    },

    async getOrderById(id) {
      return hydrateSync(db.prepare('SELECT * FROM orders WHERE id = ?').get(id));
    },

    async listOrders({ status, channel, input_method, payment_method, from, to, limit = 200 } = {}) {
      const clauses = [];
      const params = [];
      if (status && status !== 'semua') {
        clauses.push('order_status = ?');
        params.push(status);
      }
      if (channel && channel !== 'semua') {
        clauses.push('channel = ?');
        params.push(channel);
      }
      if (input_method && input_method !== 'semua') {
        clauses.push('input_method = ?');
        params.push(input_method);
      }
      if (payment_method && payment_method !== 'semua') {
        clauses.push('payment_method = ?');
        params.push(payment_method);
      }
      if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) {
        clauses.push('transaction_date >= ?');
        params.push(from);
      }
      if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) {
        clauses.push('transaction_date <= ?');
        params.push(to);
      }
      const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
      const safeLimit = Math.min(500, Math.max(1, Number(limit) || 200));
      const rows = db
        .prepare(`SELECT * FROM orders ${whereSql} ORDER BY transaction_date DESC, id DESC LIMIT ?`)
        .all(...params, safeLimit);
      return rows.map(hydrateSync);
    },

    async createOrder(payload) {
      const menuRows = db.prepare('SELECT * FROM menus').all().map(formatMenuRow);
      const menuMap = new Map(menuRows.map((m) => [Number(m.id), m]));
      const prep = prepareOrderPayload(payload, menuMap);

      const newId = withTransaction(() => {
        const orderCode = generateOrderCodeSync(prep.transaction_date);
        const res = db
          .prepare(`
            INSERT INTO orders (
              order_code, channel, input_method, receipt_ref, customer_name, customer_phone,
              notes, payment_method, payment_status, order_status, subtotal, discount,
              platform_fee, total, total_hpp, cash_received, change_amount, transaction_date
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `)
          .run(
            orderCode,
            prep.channel,
            prep.input_method,
            prep.receipt_ref,
            prep.customer_name,
            prep.customer_phone,
            prep.notes,
            prep.payment_method,
            prep.payment_status,
            prep.order_status,
            prep.subtotal,
            prep.discount,
            prep.platform_fee,
            prep.total,
            prep.total_hpp,
            prep.cash_received,
            prep.change_amount,
            prep.transaction_date
          );

        const orderId = Number(res.lastInsertRowid);
        const insertItem = db.prepare(`
          INSERT INTO order_items (
            order_id, menu_id, menu_name, variant, unit_price, unit_hpp,
            qty, line_total, line_hpp, item_note
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        const decStock = db.prepare(
          "UPDATE menus SET stock = stock - ?, updated_at = datetime('now', 'localtime') WHERE id = ? AND stock IS NOT NULL"
        );

        for (const it of prep.items) {
          insertItem.run(
            orderId,
            it.menu_id,
            it.menu_name,
            it.variant,
            it.unit_price,
            it.unit_hpp,
            it.qty,
            it.line_total,
            it.line_hpp,
            it.item_note
          );
          if (it.menu_id && prep.order_status !== 'dibatalkan') {
            decStock.run(it.qty, it.menu_id);
          }
        }

        syncOrderFinanceSync(orderId);
        return orderId;
      });

      return hydrateSync(db.prepare('SELECT * FROM orders WHERE id = ?').get(newId));
    },

    async updateOrder(id, updates) {
      const existing = hydrateSync(db.prepare('SELECT * FROM orders WHERE id = ?').get(id));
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

      withTransaction(() => {
        if (existing.order_status !== 'dibatalkan' && nextOrderStatus === 'dibatalkan') {
          const restore = db.prepare('UPDATE menus SET stock = stock + ? WHERE id = ? AND stock IS NOT NULL');
          for (const it of existing.items) {
            if (it.menu_id) restore.run(it.qty, it.menu_id);
          }
        } else if (existing.order_status === 'dibatalkan' && nextOrderStatus !== 'dibatalkan') {
          const dec = db.prepare('UPDATE menus SET stock = stock - ? WHERE id = ? AND stock IS NOT NULL');
          for (const it of existing.items) {
            if (it.menu_id) dec.run(it.qty, it.menu_id);
          }
        }

        db.prepare(`
          UPDATE orders
          SET order_status = ?, payment_status = ?, payment_method = ?, channel = ?,
              updated_at = datetime('now', 'localtime')
          WHERE id = ?
        `).run(nextOrderStatus, nextPaymentStatus, nextPaymentMethod, nextChannel, id);

        syncOrderFinanceSync(id);
      });

      return hydrateSync(db.prepare('SELECT * FROM orders WHERE id = ?').get(id));
    },

    async createFinanceEntry(data) {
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
        : localDateString();

      const res = db
        .prepare(`
          INSERT INTO finance_entries (
            type, category, amount, description, payment_method, channel, order_id, is_auto, entry_date
          ) VALUES (?, ?, ?, ?, ?, ?, NULL, 0, ?)
        `)
        .run(type, category, amount, description, paymentMethod, channel, entryDate);

      const row = db.prepare('SELECT * FROM finance_entries WHERE id = ?').get(res.lastInsertRowid);
      return { ...row, id: Number(row.id), amount: Number(row.amount), is_auto: Boolean(row.is_auto) };
    },

    async deleteFinanceEntry(id) {
      const row = db.prepare('SELECT id, is_auto FROM finance_entries WHERE id = ?').get(id);
      if (!row) throw Object.assign(new Error('Catatan keuangan tidak ditemukan'), { status: 404 });
      if (row.is_auto) {
        throw Object.assign(
          new Error('Catatan otomatis dari transaksi tidak dapat dihapus langsung; batalkan transaksi di tab Riwayat.'),
          { status: 400 }
        );
      }
      db.prepare('DELETE FROM finance_entries WHERE id = ?').run(id);
    },

    async getFinanceReport({ from, to, type, channel } = {}) {
      const finClauses = [];
      const finParams = [];
      if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) {
        finClauses.push('entry_date >= ?');
        finParams.push(from);
      }
      if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) {
        finClauses.push('entry_date <= ?');
        finParams.push(to);
      }
      if (channel && channel !== 'semua') {
        finClauses.push('channel = ?');
        finParams.push(channel);
      }
      const finWhere = finClauses.length ? `WHERE ${finClauses.join(' AND ')}` : '';
      const allEntries = db
        .prepare(`SELECT * FROM finance_entries ${finWhere} ORDER BY entry_date DESC, id DESC LIMIT 2000`)
        .all(...finParams)
        .map((e) => ({ ...e, id: Number(e.id), amount: Number(e.amount), is_auto: Boolean(e.is_auto) }));

      const ordClauses = ["order_status != 'dibatalkan'"];
      const ordParams = [];
      if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) {
        ordClauses.push('transaction_date >= ?');
        ordParams.push(from);
      }
      if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) {
        ordClauses.push('transaction_date <= ?');
        ordParams.push(to);
      }
      if (channel && channel !== 'semua') {
        ordClauses.push('channel = ?');
        ordParams.push(channel);
      }
      const ordRows = db
        .prepare(`SELECT * FROM orders WHERE ${ordClauses.join(' AND ')} ORDER BY transaction_date DESC, id DESC LIMIT 2000`)
        .all(...ordParams)
        .map(hydrateSync);

      const paidOrders = ordRows.filter((o) => o.payment_status === 'lunas');
      const pendingOrdersCount = ordRows.filter((o) => o.payment_status === 'belum_bayar').length;

      const aggregated = aggregateFinanceReport({
        entries: allEntries,
        paidOrders,
        pendingOrdersCount,
        totalOrdersCount: ordRows.length,
      });

      const filteredEntries =
        type === 'pemasukan' || type === 'pengeluaran'
          ? allEntries.filter((e) => e.type === type)
          : allEntries;

      return {
        ...aggregated,
        entries: filteredEntries.slice(0, 300),
      };
    },

    async findDuplicateWarnings(drafts) {
      const recent = db
        .prepare("SELECT * FROM orders WHERE order_status != 'dibatalkan' ORDER BY id DESC LIMIT 300")
        .all()
        .map(hydrateSync);
      return annotateDraftDuplicates(drafts, recent);
    },
  };
}
