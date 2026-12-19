import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Isolate verification in a temp SQLite database so any live Supabase DB stays clean
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alepasta-verify-'));
process.env.DB_DRIVER = 'sqlite';
process.env.DATA_DIR = tmpDir;
process.env.DB_PATH = path.join(tmpDir, 'test.db');
process.env.DISABLE_LISTEN = '1';
process.env.GEMINI_API_KEY = '';

const { default: app } = await import('../server/index.js');
const server = await new Promise((resolve) => {
  const s = app.listen(0, '127.0.0.1', () => resolve(s));
});
const { port } = server.address();
const BASE = `http://127.0.0.1:${port}`;
const PIN = '8787';

async function apiFetch(p, opts = {}) {
  const res = await fetch(`${BASE}${p}`, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...(opts.headers || {}),
    },
  });
  const text = await res.text();
  let data = {};
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text };
  }
  return { status: res.status, data, headers: res.headers };
}

try {
  // 1. Bootstrap seeds 32 Alepasta menus & hides staff_pin
  const boot = await apiFetch('/api/bootstrap');
  assert.equal(boot.status, 200);
  assert.equal(boot.data.menus.length, 32);
  assert.equal(boot.data.settings.staff_pin, undefined);
  assert.equal(boot.data.settings.store_name, 'ALEPASTA');
  assert.equal(boot.data.ai_ready, false);

  // 2. PIN enforcement
  const unauth = await apiFetch('/api/orders');
  assert.equal(unauth.status, 401);
  const badPin = await apiFetch('/api/auth/verify', {
    method: 'POST',
    body: JSON.stringify({ pin: '1234' }),
  });
  assert.equal(badPin.status, 401);
  const goodPin = await apiFetch('/api/auth/verify', {
    method: 'POST',
    body: JSON.stringify({ pin: PIN }),
  });
  assert.equal(goodPin.status, 200);

  // 3. Mode 2: Parse exact alepasta.store WhatsApp order text + multi-order batch
  const sampleSingle =
    'Halo ALEPASTA, saya mau order menu ini: 1. *Alfredo* [Lvl: Tidak Pedas] (1 Porsi) = 10k *Total Pesanan:* 10k Mohon diproses ya, terima kasih!';
  const parse1 = await apiFetch('/api/import/parse-text', {
    method: 'POST',
    headers: { 'x-staff-pin': PIN },
    body: JSON.stringify({ text: sampleSingle }),
  });
  assert.equal(parse1.status, 200);
  assert.equal(parse1.data.drafts.length, 1);
  const d1 = parse1.data.drafts[0];
  assert.equal(d1.channel, 'WhatsApp');
  assert.equal(d1.total, 10000);
  assert.equal(d1.items.length, 1);
  assert.equal(d1.items[0].menu_name, 'Alfredo');
  assert.equal(d1.items[0].variant, 'Tidak Pedas');
  assert.equal(d1.items[0].qty, 1);
  assert.equal(d1.items[0].unit_price, 10000);
  assert.equal(d1.items[0].matched_catalog, true);

  // Batch multi-order & multi-item WA paste
  const sampleBatch = [
    'Halo ALEPASTA, saya mau order menu ini: 1. *Mac & Cheese* [Lvl: Pedas] (2 Porsi) = 20k 2. *Milo* [Es] (1 Porsi) = 9k *Total Pesanan:* 29k Mohon diproses ya!',
    'Halo ALEPASTA, saya mau order menu ini: 1. *Curry Bowl* [Lvl: Sedang] (1 Porsi) = 12k *Total Pesanan:* 12k Pembayaran: QRIS',
  ].join('\n');
  const parseBatch = await apiFetch('/api/import/parse-text', {
    method: 'POST',
    headers: { 'x-staff-pin': PIN },
    body: JSON.stringify({ text: sampleBatch }),
  });
  assert.equal(parseBatch.status, 200);
  assert.equal(parseBatch.data.drafts.length, 2);
  assert.equal(parseBatch.data.drafts[0].total, 29000);
  assert.equal(parseBatch.data.drafts[0].items.length, 2);
  assert.equal(parseBatch.data.drafts[1].payment_method, 'QRIS');

  // Save batch to DB
  const saveBatch = await apiFetch('/api/orders/batch', {
    method: 'POST',
    headers: { 'x-staff-pin': PIN },
    body: JSON.stringify({ orders: [d1, ...parseBatch.data.drafts] }),
  });
  assert.equal(saveBatch.status, 201);
  assert.equal(saveBatch.data.orders.length, 3);

  // Re-parsing exact same WA order should trigger duplicate warning
  const dupCheck = await apiFetch('/api/import/parse-text', {
    method: 'POST',
    headers: { 'x-staff-pin': PIN },
    body: JSON.stringify({ text: sampleSingle }),
  });
  assert.equal(dupCheck.status, 200);
  assert.ok(dupCheck.data.drafts[0].duplicate_warning.length > 0);

  // 4. Mode 1: Scan image cleanly reports missing GEMINI_API_KEY
  const scanNoKey = await apiFetch('/api/import/scan-image', {
    method: 'POST',
    headers: { 'x-staff-pin': PIN },
    body: JSON.stringify({ image: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/' }),
  });
  assert.equal(scanNoKey.status, 503);
  assert.equal(scanNoKey.data.code, 'GEMINI_NOT_CONFIGURED');

  // 5. Kasir / GrabFood order with platform fee
  const grabRes = await apiFetch('/api/orders', {
    method: 'POST',
    headers: { 'x-staff-pin': PIN },
    body: JSON.stringify({
      channel: 'GrabFood',
      input_method: 'kasir',
      receipt_ref: 'GF-99123',
      payment_method: 'GrabFood',
      platform_fee: 4000,
      items: [
        { menu_name: 'Alepasta Bowl', qty: 1, unit_price: 12000 },
        { menu_name: 'Teh', variant: 'Es', qty: 2, unit_price: 3000 },
      ],
    }),
  });
  assert.equal(grabRes.status, 201);
  assert.equal(grabRes.data.order.total, 18000);
  assert.equal(grabRes.data.order.net_total, 14000);

  // 6. Manual expense
  const expRes = await apiFetch('/api/finance', {
    method: 'POST',
    headers: { 'x-staff-pin': PIN },
    body: JSON.stringify({
      type: 'pengeluaran',
      category: 'Belanja Bahan',
      amount: 15000,
      description: 'Beli keju & susu UHT',
    }),
  });
  assert.equal(expRes.status, 201);

  // 7. Verify Recap Dashboard aggregations
  const fin = await apiFetch('/api/finance', { headers: { 'x-staff-pin': PIN } });
  assert.equal(fin.status, 200);
  // Gross: 10k + 29k + 12k + 18k = 69k; Platform fee: 4k; Net income: 65k
  assert.equal(fin.data.summary.total_omzet_kotor, 69000);
  assert.equal(fin.data.summary.total_platform_fee, 4000);
  assert.equal(fin.data.summary.total_pemasukan, 65000);
  assert.equal(fin.data.summary.total_pengeluaran_operasional, 15000);
  assert.equal(fin.data.summary.laba_bersih, 50000);
  assert.equal(fin.data.by_channel.length, 2);

  // 8. Sales CSV & Finance CSV endpoints work
  const salesCsv = await apiFetch('/api/sales/export.csv', { headers: { 'x-staff-pin': PIN } });
  assert.equal(salesCsv.status, 200);
  assert.ok(salesCsv.data.raw.includes('GF-99123'));

  const finCsv = await apiFetch('/api/finance/export.csv', { headers: { 'x-staff-pin': PIN } });
  assert.equal(finCsv.status, 200);
  assert.ok(finCsv.data.raw.includes('Beli keju & susu UHT'));

  // 9. Share QR endpoint works
  const shareRes = await apiFetch('/api/share-info', { headers: { 'x-staff-pin': PIN } });
  assert.equal(shareRes.status, 200);
  assert.ok(shareRes.data.qr_data_url.startsWith('data:image/png;base64,'));

  console.log('ALL ALEPASTA REKAP API & PARSER TESTS PASSED!');
  await new Promise((resolve) => server.close(resolve));
} catch (err) {
  console.error('VERIFICATION FAILED:', err);
  await new Promise((resolve) => server.close(resolve));
  process.exitCode = 1;
} finally {
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {
    // ignore temp dir cleanup on Windows
  }
}
