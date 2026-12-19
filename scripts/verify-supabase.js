import 'dotenv/config';
import assert from 'node:assert/strict';

process.env.DISABLE_LISTEN = '1';

const { default: app } = await import('../server/index.js');
const server = await new Promise((resolve) => {
  const s = app.listen(0, '127.0.0.1', () => resolve(s));
});
const { port } = server.address();
const BASE = `http://127.0.0.1:${port}`;

try {
  const res = await fetch(`${BASE}/api/health`);
  const health = await res.json();
  console.log('Supabase Health Check:', health);
  assert.equal(res.status, 200);
  assert.equal(health.driver, 'supabase');
  assert.equal(health.ok, true);

  if (!health.schema_ready) {
    console.log('STATUS: Koneksi Supabase OK, namun tabel belum dibuat (schema_ready: false).');
  } else {
    const bootRes = await fetch(`${BASE}/api/bootstrap`);
    const boot = await bootRes.json();
    assert.equal(bootRes.status, 200);
    assert.ok(Array.isArray(boot.menus) && boot.menus.length >= 30);
    console.log(`Supabase Schema Ready! Menus loaded: ${boot.menus.length}.`);
  }
  await new Promise((resolve) => server.close(resolve));
} catch (err) {
  console.error('SUPABASE VERIFICATION FAILED:', err);
  await new Promise((resolve) => server.close(resolve));
  process.exitCode = 1;
}
