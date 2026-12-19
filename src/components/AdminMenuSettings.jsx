import React, { useEffect, useState } from 'react';
import {
  Copy,
  Edit3,
  Plus,
  QrCode,
  Save,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../utils/api.js';
import { formatRp } from '../utils/format.js';

const EMPTY_MENU = {
  id: null,
  name: '',
  category: 'Pasta',
  description: '',
  price: '',
  cost_price: '',
  variantsText: '',
  stock: '',
  is_best_seller: false,
  is_available: true,
};

export default function AdminMenuSettings({
  staffPin,
  dbDriver,
  aiReady,
  onMenusUpdated,
  onSettingsUpdated,
  onPinChanged,
  onNotify,
}) {
  const [subTab, setSubTab] = useState('menus');
  const [menus, setMenus] = useState([]);
  const [menuForm, setMenuForm] = useState(null);
  const [savingMenu, setSavingMenu] = useState(false);

  const [settingsForm, setSettingsForm] = useState(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [shareInfo, setShareInfo] = useState(null);

  async function loadAll() {
    try {
      const [menuRes, setRes, shareRes] = await Promise.all([
        api.getAllMenus(staffPin),
        api.getSettings(staffPin),
        api.getShareInfo(staffPin),
      ]);
      setMenus(menuRes.menus || []);
      setSettingsForm(setRes.settings || {});
      setShareInfo(shareRes);
    } catch (err) {
      onNotify(err.message);
    }
  }

  useEffect(() => {
    loadAll();
  }, [staffPin]);

  function openEditMenu(menu) {
    setMenuForm({
      id: menu.id,
      name: menu.name,
      category: menu.category,
      description: menu.description || '',
      price: String(menu.price),
      cost_price: String(menu.cost_price || 0),
      variantsText: (menu.variants || []).join(', '),
      stock: menu.stock === null || menu.stock === undefined ? '' : String(menu.stock),
      is_best_seller: Boolean(menu.is_best_seller),
      is_available: Boolean(menu.is_available),
    });
  }

  async function handleSaveMenu(e) {
    e.preventDefault();
    setSavingMenu(true);
    try {
      const payload = {
        name: menuForm.name,
        category: menuForm.category,
        description: menuForm.description,
        price: Number(menuForm.price) || 0,
        cost_price: Number(menuForm.cost_price) || 0,
        variants: menuForm.variantsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        stock: menuForm.stock === '' ? null : Number(menuForm.stock),
        is_best_seller: menuForm.is_best_seller,
        is_available: menuForm.is_available,
      };
      if (menuForm.id) {
        await api.updateMenu(menuForm.id, payload, staffPin);
        onNotify('Menu diperbarui!');
      } else {
        await api.createMenu(payload, staffPin);
        onNotify('Menu baru ditambahkan!');
      }
      setMenuForm(null);
      await loadAll();
      onMenusUpdated?.();
    } catch (err) {
      onNotify(err.message);
    } finally {
      setSavingMenu(false);
    }
  }

  async function handleDeleteMenu(menu) {
    if (!window.confirm(`Hapus menu "${menu.name}"?`)) return;
    try {
      await api.deleteMenu(menu.id, staffPin);
      onNotify('Menu dihapus');
      await loadAll();
      onMenusUpdated?.();
    } catch (err) {
      onNotify(err.message);
    }
  }

  async function handleToggleAvailable(menu) {
    try {
      await api.updateMenu(menu.id, { is_available: !menu.is_available }, staffPin);
      await loadAll();
      onMenusUpdated?.();
    } catch (err) {
      onNotify(err.message);
    }
  }

  async function handleSaveSettings(e) {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const prevPin = staffPin;
      const res = await api.saveSettings(settingsForm, staffPin);
      setSettingsForm(res.settings);
      if (res.settings.staff_pin && res.settings.staff_pin !== prevPin) {
        onPinChanged?.(res.settings.staff_pin);
      }
      onSettingsUpdated?.();
      onNotify('Pengaturan disimpan!');
    } catch (err) {
      onNotify(err.message);
    } finally {
      setSavingSettings(false);
    }
  }

  return (
    <div className="container" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h2 style={{ fontSize: '1.35rem', color: 'var(--red)' }}>Kelola Menu & Pengaturan</h2>
          <div style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>
            Database: <strong>{dbDriver === 'supabase' ? 'Supabase PostgreSQL' : 'SQLite Lokal'}</strong> • Scan AI:{' '}
            <strong>{aiReady ? 'Aktif (Gemini)' : 'Belum diset'}</strong>
          </div>
        </div>
        <div className="chip-wrap">
          <button
            type="button"
            className={`chip ${subTab === 'menus' ? 'active' : ''}`}
            onClick={() => setSubTab('menus')}
          >
            Katalog Menu ({menus.length})
          </button>
          <button
            type="button"
            className={`chip ${subTab === 'settings' ? 'active' : ''}`}
            onClick={() => setSubTab('settings')}
          >
            Pengaturan & PIN
          </button>
          <button
            type="button"
            className={`chip ${subTab === 'share' ? 'active' : ''}`}
            onClick={() => setSubTab('share')}
          >
            <QrCode size={14} /> Link HP & AI
          </button>
        </div>
      </div>

      {subTab === 'menus' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div style={{ fontSize: '0.82rem', color: 'var(--muted)' }}>
              Katalog ini dipakai oleh Kasir Cepat, Parser Teks WA, dan AI Scan Nota untuk mencocokkan nama menu & modal HPP.
            </div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => setMenuForm({ ...EMPTY_MENU })}
            >
              <Plus size={15} /> Tambah Menu
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 270px), 1fr))', gap: 12 }}>
            {menus.map((m) => (
              <div key={m.id} className="card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <div>
                    <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--muted)' }}>{m.category}</div>
                    <strong style={{ fontSize: '0.98rem' }}>{m.name}</strong>
                  </div>
                  <strong style={{ color: 'var(--red)', fontSize: '0.96rem' }}>{formatRp(m.price)}</strong>
                </div>

                <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
                  Modal HPP: <strong>{formatRp(m.cost_price)}</strong>
                  {m.variants?.length > 0 && ` • Varian: ${m.variants.join(', ')}`}
                </div>

                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 'auto' }}>
                  <button
                    type="button"
                    className={`btn btn-sm ${m.is_available ? 'btn-green' : 'btn-outline'}`}
                    onClick={() => handleToggleAvailable(m)}
                  >
                    {m.is_available ? 'Aktif' : 'Nonaktif'}
                  </button>
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => openEditMenu(m)}>
                    <Edit3 size={14} /> Edit
                  </button>
                  <button type="button" className="btn btn-danger btn-sm" onClick={() => handleDeleteMenu(m)}>
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === 'settings' && settingsForm && (
        <form onSubmit={handleSaveSettings} className="card" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 680 }}>
          <h3 style={{ fontSize: '1.1rem' }}>Identitas Toko & Keamanan</h3>

          <div className="form-grid-2">
            <div>
              <label className="label">Nama Toko</label>
              <input
                className="input"
                value={settingsForm.store_name || ''}
                onChange={(e) => setSettingsForm({ ...settingsForm, store_name: e.target.value })}
              />
            </div>
            <div>
              <label className="label">Handle Instagram</label>
              <input
                className="input"
                value={settingsForm.store_handle || ''}
                onChange={(e) => setSettingsForm({ ...settingsForm, store_handle: e.target.value })}
              />
            </div>
          </div>

          <div className="form-grid-2">
            <div>
              <label className="label">Nomor WhatsApp (Tujuan Kirim Rekap)</label>
              <input
                className="input"
                value={settingsForm.whatsapp || ''}
                onChange={(e) => setSettingsForm({ ...settingsForm, whatsapp: e.target.value })}
              />
            </div>
            <div>
              <label className="label">PIN Masuk (4-8 digit angka)</label>
              <input
                className="input"
                value={settingsForm.staff_pin || ''}
                onChange={(e) => setSettingsForm({ ...settingsForm, staff_pin: e.target.value })}
              />
            </div>
          </div>

          <div className="form-grid-2">
            <div>
              <label className="label">Alamat Outlet</label>
              <input
                className="input"
                value={settingsForm.store_address || ''}
                onChange={(e) => setSettingsForm({ ...settingsForm, store_address: e.target.value })}
              />
            </div>
            <div>
              <label className="label">Jam Operasional</label>
              <input
                className="input"
                value={settingsForm.open_hours || ''}
                onChange={(e) => setSettingsForm({ ...settingsForm, open_hours: e.target.value })}
              />
            </div>
          </div>

          <div>
            <label className="label">Tagline</label>
            <input
              className="input"
              value={settingsForm.tagline || ''}
              onChange={(e) => setSettingsForm({ ...settingsForm, tagline: e.target.value })}
            />
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.86rem', fontWeight: 600 }}>
            <input
              type="checkbox"
              checked={settingsForm.auto_record_hpp === '1'}
              onChange={(e) => setSettingsForm({ ...settingsForm, auto_record_hpp: e.target.checked ? '1' : '0' })}
            />
            Otomatis catat Modal (HPP) sebagai pengeluaran saat transaksi masuk
          </label>

          <button type="submit" className="btn btn-primary" disabled={savingSettings}>
            <Save size={16} /> {savingSettings ? 'Menyimpan...' : 'Simpan Pengaturan'}
          </button>
        </form>
      )}

      {subTab === 'share' && (
        <div className="form-grid-2">
          <div className="card" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'center', textAlign: 'center' }}>
            <h3 style={{ fontSize: '1.1rem', color: 'var(--red)' }}>Buka di HP / Install PWA</h3>
            {shareInfo?.qr_data_url && (
              <img
                src={shareInfo.qr_data_url}
                alt="QR Aplikasi ALEPASTA"
                style={{ width: 200, borderRadius: 12, border: '1.5px solid var(--card-line)' }}
              />
            )}
            <div style={{ fontSize: '0.82rem', wordBreak: 'break-all' }}>
              <strong>{shareInfo?.public_url || window.location.origin}</strong>
            </div>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => {
                navigator.clipboard?.writeText(shareInfo?.public_url || window.location.origin);
                onNotify('Link aplikasi disalin!');
              }}
            >
              <Copy size={14} /> Salin Link
            </button>
          </div>

          <div className="card" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <h3 style={{ fontSize: '1.1rem', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Sparkles size={18} color="var(--red)" /> Status AI Scan Nota (Gemini)
            </h3>
            <div className={`badge ${aiReady ? 'badge-green' : 'badge-amber'}`} style={{ width: 'fit-content' }}>
              {aiReady ? 'AKTIF — Siap Scan Gambar Nota' : 'BELUM AKTIF — GEMINI_API_KEY kosong'}
            </div>
            <div style={{ fontSize: '0.84rem', color: 'var(--muted)', lineHeight: 1.55 }}>
              1. Buka <strong>aistudio.google.com/apikey</strong> dan login akun Google.<br />
              2. Klik <strong>Create API Key</strong>.<br />
              3. Salin key tersebut ke file <code>.env</code> (atau Environment Variables Vercel) pada variabel <code>GEMINI_API_KEY</code>.<br />
              4. Restart server / redeploy Vercel.
            </div>
          </div>
        </div>
      )}

      {/* Menu Form Modal */}
      {menuForm && (
        <div className="modal-backdrop" onClick={() => setMenuForm(null)}>
          <form className="modal-sheet" onSubmit={handleSaveMenu} onClick={(e) => e.stopPropagation()} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ fontSize: '1.1rem', color: 'var(--red)' }}>
                {menuForm.id ? 'Edit Menu' : 'Tambah Menu Baru'}
              </h3>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setMenuForm(null)}>
                <X size={16} />
              </button>
            </div>

            <div className="form-grid-2">
              <div>
                <label className="label">Nama Menu *</label>
                <input
                  className="input"
                  required
                  value={menuForm.name}
                  onChange={(e) => setMenuForm({ ...menuForm, name: e.target.value })}
                />
              </div>
              <div>
                <label className="label">Kategori</label>
                <input
                  className="input"
                  value={menuForm.category}
                  onChange={(e) => setMenuForm({ ...menuForm, category: e.target.value })}
                />
              </div>
            </div>

            <div className="form-grid-2">
              <div>
                <label className="label">Harga Jual (Rp) *</label>
                <input
                  type="number"
                  min="0"
                  required
                  className="input"
                  value={menuForm.price}
                  onChange={(e) => setMenuForm({ ...menuForm, price: e.target.value })}
                />
              </div>
              <div>
                <label className="label">Modal / HPP (Rp)</label>
                <input
                  type="number"
                  min="0"
                  className="input"
                  value={menuForm.cost_price}
                  onChange={(e) => setMenuForm({ ...menuForm, cost_price: e.target.value })}
                />
              </div>
            </div>

            <div>
              <label className="label">Varian / Level (pisahkan dengan koma)</label>
              <input
                className="input"
                placeholder="Tidak Pedas, Sedang, Pedas, Extra Pedas"
                value={menuForm.variantsText}
                onChange={(e) => setMenuForm({ ...menuForm, variantsText: e.target.value })}
              />
            </div>

            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.84rem' }}>
                <input
                  type="checkbox"
                  checked={menuForm.is_best_seller}
                  onChange={(e) => setMenuForm({ ...menuForm, is_best_seller: e.target.checked })}
                />
                Best Seller
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.84rem' }}>
                <input
                  type="checkbox"
                  checked={menuForm.is_available}
                  onChange={(e) => setMenuForm({ ...menuForm, is_available: e.target.checked })}
                />
                Menu Tersedia
              </label>
            </div>

            <button type="submit" className="btn btn-primary" disabled={savingMenu}>
              <Save size={16} /> {savingMenu ? 'Menyimpan...' : 'Simpan Menu'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
