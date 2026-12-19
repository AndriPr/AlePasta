import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import QRCode from 'qrcode';
import { broadcastStaff, registerStaffClient } from './events.js';
import { scanReceiptImageWithGemini } from './parsers/receiptVision.js';
import { parseWhatsAppOrdersBatch } from './parsers/whatsapp.js';
import {
  checkSchemaReady,
  createFinanceEntry,
  createMenu,
  createOrder,
  deleteFinanceEntry,
  deleteMenu,
  findDuplicateWarnings,
  getAllSettings,
  getDriverName,
  getFinanceReport,
  getPublicSettings,
  listMenus,
  listOrders,
  localDateString,
  updateMenu,
  updateOrder,
  updateSettings,
} from './services.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const SCHEMA_SQL_PATH = path.join(ROOT_DIR, 'supabase', 'schema.sql');

const app = express();
app.use(express.json({ limit: '12mb' }));

function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

async function getStaffPin() {
  const settings = await getAllSettings();
  return settings.staff_pin || '8787';
}

async function isValidPin(req) {
  const pin = req.headers['x-staff-pin'] || req.query.pin || '';
  if (!pin) return false;
  const current = await getStaffPin();
  return String(pin) === String(current);
}

const requireStaff = asyncHandler(async (req, res, next) => {
  if (!(await isValidPin(req))) {
    return res.status(401).json({ error: 'PIN Admin diperlukan atau salah.' });
  }
  next();
});

function getLanAddresses() {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        ips.push(net.address);
      }
    }
  }
  return ips;
}

function getSupabaseProjectRef() {
  const raw = process.env.SUPABASE_URL || '';
  const match = raw.match(/^https:\/\/([a-z0-9-]+)\.supabase\.co/i);
  return match ? match[1] : '';
}

function isGeminiConfigured() {
  return Boolean(String(process.env.GEMINI_API_KEY || '').trim());
}

// Health check
app.get(
  '/api/health',
  asyncHandler(async (req, res) => {
    const schema = await checkSchemaReady();
    res.json({
      ok: schema.ok,
      driver: getDriverName(),
      schema_ready: schema.schema_ready,
      ai_ready: isGeminiConfigured(),
      gemini_model: String(process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite'),
      project_ref: getSupabaseProjectRef(),
      today: localDateString(),
      message: schema.message || '',
    });
  })
);

// Public SQL setup helper when Supabase schema is not yet applied
app.get(
  '/api/setup-sql',
  asyncHandler(async (req, res) => {
    const sql = fs.existsSync(SCHEMA_SQL_PATH) ? fs.readFileSync(SCHEMA_SQL_PATH, 'utf8') : '';
    res.json({
      project_ref: getSupabaseProjectRef(),
      sql_editor_url: getSupabaseProjectRef()
        ? `https://supabase.com/dashboard/project/${getSupabaseProjectRef()}/sql/new`
        : 'https://supabase.com/dashboard',
      sql,
    });
  })
);

// Public bootstrap (never exposes staff_pin or secret keys)
app.get(
  '/api/bootstrap',
  asyncHandler(async (req, res) => {
    const [settings, menus] = await Promise.all([
      getPublicSettings(),
      listMenus({ includeUnavailable: false }),
    ]);
    res.json({
      driver: getDriverName(),
      ai_ready: isGeminiConfigured(),
      settings,
      menus,
      today: localDateString(),
    });
  })
);

// Staff PIN verification
app.post(
  '/api/auth/verify',
  asyncHandler(async (req, res) => {
    const pin = String(req.body?.pin || '');
    const expected = await getStaffPin();
    if (pin !== expected) {
      return res.status(401).json({ ok: false, error: 'PIN salah.' });
    }
    res.json({ ok: true });
  })
);

// Staff real-time SSE
app.get(
  '/api/events',
  asyncHandler(async (req, res) => {
    if (!(await isValidPin(req))) {
      return res.status(401).json({ error: 'PIN Admin diperlukan.' });
    }
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.write('event: connected\ndata: {"ok":true}\n\n');
    registerStaffClient(res);

    const heartbeat = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(heartbeat);
      }
    }, 25000);

    res.on('close', () => clearInterval(heartbeat));
  })
);

// Menus CRUD
app.get(
  '/api/menus',
  asyncHandler(async (req, res) => {
    const includeAll = req.query.all === '1' && (await isValidPin(req));
    const menus = await listMenus({ includeUnavailable: includeAll });
    res.json({ menus });
  })
);

app.post(
  '/api/menus',
  requireStaff,
  asyncHandler(async (req, res) => {
    const menu = await createMenu(req.body || {});
    broadcastStaff('menu_updated', { action: 'create', menu });
    res.status(201).json({ menu });
  })
);

app.put(
  '/api/menus/:id',
  requireStaff,
  asyncHandler(async (req, res) => {
    const menu = await updateMenu(Number(req.params.id), req.body || {});
    broadcastStaff('menu_updated', { action: 'update', menu });
    res.json({ menu });
  })
);

app.delete(
  '/api/menus/:id',
  requireStaff,
  asyncHandler(async (req, res) => {
    await deleteMenu(Number(req.params.id));
    broadcastStaff('menu_updated', { action: 'delete', id: Number(req.params.id) });
    res.json({ ok: true });
  })
);

// Mode 2: Parse pasted WhatsApp order text (instant, zero API cost)
app.post(
  '/api/import/parse-text',
  requireStaff,
  asyncHandler(async (req, res) => {
    const text = String(req.body?.text || '').trim();
    if (!text) {
      return res.status(400).json({ error: 'Tempel teks order WhatsApp terlebih dahulu.' });
    }
    const menus = await listMenus({ includeUnavailable: true });
    const drafts = parseWhatsAppOrdersBatch(text, menus);
    if (drafts.length === 0) {
      return res.status(422).json({
        error: 'Format order tidak terbaca. Pastikan menyertakan nama menu atau jumlah item.',
      });
    }
    const annotated = await findDuplicateWarnings(drafts);
    res.json({ drafts: annotated });
  })
);

// Mode 1: Scan uploaded receipt / screenshot image with Gemini Vision AI
app.post(
  '/api/import/scan-image',
  requireStaff,
  asyncHandler(async (req, res) => {
    const imageDataUrl = String(req.body?.image || '').trim();
    if (!imageDataUrl) {
      return res.status(400).json({ error: 'Pilih atau tempel gambar nota terlebih dahulu.' });
    }
    const menus = await listMenus({ includeUnavailable: true });
    const drafts = await scanReceiptImageWithGemini({ imageDataUrl, menus });
    const annotated = await findDuplicateWarnings(drafts);
    res.json({ drafts: annotated });
  })
);

// Orders CRUD + batch save from preview
app.post(
  '/api/orders',
  requireStaff,
  asyncHandler(async (req, res) => {
    const order = await createOrder(req.body || {});
    broadcastStaff('order_created', order);
    broadcastStaff('finance_updated', { order_id: order.id });
    res.status(201).json({ order });
  })
);

app.post(
  '/api/orders/batch',
  requireStaff,
  asyncHandler(async (req, res) => {
    const list = Array.isArray(req.body?.orders) ? req.body.orders : [];
    if (list.length === 0) {
      return res.status(400).json({ error: 'Tidak ada draft transaksi untuk disimpan.' });
    }
    const saved = [];
    for (const item of list) {
      const order = await createOrder(item);
      saved.push(order);
    }
    broadcastStaff('order_created', { batch_count: saved.length });
    broadcastStaff('finance_updated', { batch_count: saved.length });
    res.status(201).json({ orders: saved });
  })
);

app.get(
  '/api/orders',
  requireStaff,
  asyncHandler(async (req, res) => {
    const orders = await listOrders({
      status: req.query.status,
      channel: req.query.channel,
      input_method: req.query.input_method,
      payment_method: req.query.payment_method,
      from: req.query.from,
      to: req.query.to,
      limit: req.query.limit,
    });
    res.json({ orders });
  })
);

app.patch(
  '/api/orders/:id',
  requireStaff,
  asyncHandler(async (req, res) => {
    const order = await updateOrder(Number(req.params.id), req.body || {});
    broadcastStaff('order_updated', order);
    broadcastStaff('finance_updated', { order_id: order.id });
    res.json({ order });
  })
);

// Sales Recap CSV export (per transaction)
app.get(
  '/api/sales/export.csv',
  requireStaff,
  asyncHandler(async (req, res) => {
    const orders = await listOrders({
      status: req.query.status || 'selesai',
      channel: req.query.channel,
      from: req.query.from,
      to: req.query.to,
      limit: 500,
    });
    const csvEscape = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const header = [
      'Tanggal',
      'Kode',
      'Channel',
      'Metode Input',
      'Ref Nota',
      'Pelanggan',
      'Item Menu',
      'Qty Total',
      'Subtotal',
      'Diskon',
      'Potongan Platform',
      'Omzet Kotor',
      'Terima Bersih',
      'Modal HPP',
      'Metode Bayar',
      'Status',
    ];
    const lines = [header.join(',')];
    for (const o of orders) {
      const itemsText = (o.items || [])
        .map((it) => `${it.qty}x ${it.menu_name}${it.variant ? ` (${it.variant})` : ''}`)
        .join('; ');
      const qtyTotal = (o.items || []).reduce((s, it) => s + Number(it.qty || 0), 0);
      lines.push(
        [
          o.transaction_date,
          o.order_code,
          o.channel,
          o.input_method,
          o.receipt_ref,
          o.customer_name,
          itemsText,
          qtyTotal,
          o.subtotal,
          o.discount,
          o.platform_fee,
          o.total,
          o.net_total,
          o.total_hpp,
          o.payment_method,
          o.order_status,
        ]
          .map(csvEscape)
          .join(',')
      );
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="rekapan-penjualan-alepasta-${localDateString()}.csv"`
    );
    res.send('\uFEFF' + lines.join('\r\n'));
  })
);

// Finance & Expenses
app.get(
  '/api/finance',
  requireStaff,
  asyncHandler(async (req, res) => {
    const report = await getFinanceReport({
      from: req.query.from,
      to: req.query.to,
      type: req.query.type,
      channel: req.query.channel,
    });
    res.json(report);
  })
);

app.post(
  '/api/finance',
  requireStaff,
  asyncHandler(async (req, res) => {
    const entry = await createFinanceEntry(req.body || {});
    broadcastStaff('finance_updated', { entry });
    res.status(201).json({ entry });
  })
);

app.delete(
  '/api/finance/:id',
  requireStaff,
  asyncHandler(async (req, res) => {
    await deleteFinanceEntry(Number(req.params.id));
    broadcastStaff('finance_updated', { deleted_id: Number(req.params.id) });
    res.json({ ok: true });
  })
);

app.get(
  '/api/finance/export.csv',
  requireStaff,
  asyncHandler(async (req, res) => {
    const report = await getFinanceReport({
      from: req.query.from,
      to: req.query.to,
      type: req.query.type,
      channel: req.query.channel,
    });
    const header = ['Tanggal', 'Tipe', 'Kategori', 'Channel', 'Keterangan', 'Metode', 'Nominal', 'Otomatis'];
    const csvEscape = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const lines = [header.join(',')];
    for (const e of report.entries) {
      lines.push(
        [
          e.entry_date,
          e.type,
          e.category,
          e.channel || 'Booth',
          e.description,
          e.payment_method,
          e.amount,
          e.is_auto ? 'Ya' : 'Manual',
        ]
          .map(csvEscape)
          .join(',')
      );
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="buku-kas-alepasta-${localDateString()}.csv"`
    );
    res.send('\uFEFF' + lines.join('\r\n'));
  })
);

// Settings & Mobile Share QR
app.get(
  '/api/settings',
  requireStaff,
  asyncHandler(async (req, res) => {
    const settings = await getAllSettings();
    res.json({ settings });
  })
);

app.put(
  '/api/settings',
  requireStaff,
  asyncHandler(async (req, res) => {
    const settings = await updateSettings(req.body || {});
    broadcastStaff('settings_updated', settings);
    res.json({ settings });
  })
);

app.get(
  '/api/share-info',
  requireStaff,
  asyncHandler(async (req, res) => {
    const port = Number(process.env.PORT || 3000);
    const ips = getLanAddresses();
    const hostHeader = req.headers.host || `localhost:${port}`;
    const isLocal = hostHeader.startsWith('localhost') || hostHeader.startsWith('127.0.0.1');
    const primaryLanUrl = ips.length ? `http://${ips[0]}:${port}` : `http://${hostHeader}`;
    const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
    const publicUrl = isLocal ? primaryLanUrl : `${proto}://${hostHeader}`;
    const qrDataUrl = await QRCode.toDataURL(publicUrl, {
      width: 320,
      margin: 2,
      color: { dark: '#D31919', light: '#FFF9F2' },
    });
    res.json({
      driver: getDriverName(),
      ai_ready: isGeminiConfigured(),
      public_url: publicUrl,
      lan_urls: ips.map((ip) => `http://${ip}:${port}`),
      qr_data_url: qrDataUrl,
    });
  })
);

// Static files & SPA fallback
if (fs.existsSync(PUBLIC_DIR)) {
  app.use(express.static(PUBLIC_DIR));
}

if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

// Error handler
app.use((err, _req, res, _next) => {
  const status = err.status || 500;
  res.status(status).json({
    error: err.message || 'Terjadi kesalahan server',
    code: err.code || undefined,
  });
});

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

if (!process.env.VERCEL && !process.env.DISABLE_LISTEN) {
  app.listen(PORT, HOST, async () => {
    const ips = getLanAddresses();
    const driver = getDriverName();
    console.log(`\n=== ALEPASTA Rekapan Penjualan & Kasir (${driver.toUpperCase()}) ===`);
    console.log(`Lokal  : http://localhost:${PORT}`);
    for (const ip of ips) {
      console.log(`HP/WiFi: http://${ip}:${PORT}`);
    }
    console.log(`Gemini AI Scan Nota: ${isGeminiConfigured() ? 'AKTIF' : 'Belum diset (Paste WA & Kasir tetap aktif)'}`);
    try {
      const health = await checkSchemaReady();
      if (!health.schema_ready) {
        console.log('PERHATIAN: Tabel Supabase belum dibuat! Jalankan supabase/schema.sql di SQL Editor.');
      } else {
        console.log('Database siap!');
      }
    } catch (err) {
      console.log(`Status DB: ${err.message}`);
    }
    console.log('');
  });
}

export default app;
