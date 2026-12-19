import React, { useState } from 'react';
import { Lock } from 'lucide-react';
import { api } from '../utils/api.js';

export default function PinGateModal({ settings, onUnlocked }) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!pin.trim()) return;
    setChecking(true);
    setError('');
    try {
      await api.verifyPin(pin.trim());
      onUnlocked(pin.trim());
    } catch (err) {
      setError(err.message || 'PIN salah');
    } finally {
      setChecking(false);
    }
  }

  return (
    <div className="container" style={{ maxWidth: 440, paddingTop: 28 }}>
      <div className="card" style={{ padding: 24 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 12,
              background: 'var(--red-soft)',
              color: 'var(--red)',
              border: '1.5px solid var(--card-line)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Lock size={20} />
          </div>
          <div>
            <h2 style={{ fontSize: '1.22rem', color: 'var(--red)' }}>
              Masuk {settings?.store_name || 'ALEPASTA'}
            </h2>
            <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
              Rekapan Penjualan, Upload Nota & Kasir ({settings?.store_address || 'Madukara, Banjarnegara'})
            </div>
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          style={{ marginTop: 18, display: 'flex', flexDirection: 'column', gap: 12 }}
        >
          <div>
            <label className="label" htmlFor="staff-pin-input">
              Masukkan PIN Pengelola
            </label>
            <input
              id="staff-pin-input"
              type="password"
              inputMode="numeric"
              autoFocus
              className="input"
              style={{ fontSize: '1.3rem', letterSpacing: '0.35em', textAlign: 'center' }}
              placeholder="••••"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
            />
          </div>

          {error && (
            <div style={{ color: 'var(--red-dark)', fontSize: '0.82rem', fontWeight: 700 }}>{error}</div>
          )}

          <button type="submit" className="btn btn-primary" disabled={checking}>
            {checking ? 'Memeriksa...' : 'Buka Rekapan & Kasir'}
          </button>

          <div
            style={{
              padding: 10,
              borderRadius: 10,
              background: 'var(--cream)',
              border: '1px solid var(--border)',
              fontSize: '0.76rem',
              color: 'var(--muted)',
              textAlign: 'center',
            }}
          >
            PIN standar awal: <strong>8787</strong> (dapat diubah kapan saja di tab Kelola)
          </div>
        </form>
      </div>
    </div>
  );
}
