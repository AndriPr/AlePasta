import React, { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Calculator,
  Camera,
  ClipboardList,
  Copy,
  Database,
  ExternalLink,
  LogOut,
  RefreshCw,
  Settings,
  Smartphone,
} from 'lucide-react';
import AdminMenuSettings from './components/AdminMenuSettings.jsx';
import HistoryPanel from './components/HistoryPanel.jsx';
import ImportNotaPanel from './components/ImportNotaPanel.jsx';
import KasirPos from './components/KasirPos.jsx';
import PinGateModal from './components/PinGateModal.jsx';
import RecapDashboard from './components/RecapDashboard.jsx';
import { api } from './utils/api.js';

export default function App() {
  const [activeTab, setActiveTab] = useState('import');
  const [menus, setMenus] = useState([]);
  const [settings, setSettings] = useState({});
  const [dbDriver, setDbDriver] = useState('');
  const [aiReady, setAiReady] = useState(false);
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [schemaSetup, setSchemaSetup] = useState(null);
  const [toast, setToast] = useState('');
  const [staffPin, setStaffPin] = useState(() => sessionStorage.getItem('alepasta_staff_pin') || '');
  const [financeRefresh, setFinanceRefresh] = useState(0);
  const [installPrompt, setInstallPrompt] = useState(null);

  const notify = useCallback((msg) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? '' : cur)), 3600);
  }, []);

  const loadBootstrap = useCallback(async () => {
    try {
      const data = await api.bootstrap();
      setMenus(data.menus || []);
      setSettings(data.settings || {});
      setDbDriver(data.driver || '');
      setAiReady(Boolean(data.ai_ready));
      setSchemaSetup(null);
    } catch (err) {
      if (err.code === 'SCHEMA_NOT_READY') {
        try {
          const setup = await api.setupSql();
          setSchemaSetup(setup);
        } catch {
          setSchemaSetup({ sql: '', sql_editor_url: 'https://supabase.com/dashboard' });
        }
      } else {
        notify(err.message || 'Gagal memuat aplikasi');
      }
    } finally {
      setLoading(false);
    }
  }, [notify]);

  const loadOrders = useCallback(async () => {
    if (!staffPin) return;
    try {
      const data = await api.getOrders({ limit: 250 }, staffPin);
      setOrders(data.orders || []);
    } catch (err) {
      if (err.status === 401) {
        sessionStorage.removeItem('alepasta_staff_pin');
        setStaffPin('');
      }
    }
  }, [staffPin]);

  useEffect(() => {
    loadBootstrap();
  }, [loadBootstrap]);

  useEffect(() => {
    if (staffPin) loadOrders();
  }, [staffPin, loadOrders]);

  useEffect(() => {
    function handleBeforeInstall(e) {
      e.preventDefault();
      setInstallPrompt(e);
    }
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
  }, []);

  useEffect(() => {
    if (!staffPin) return;
    const es = new EventSource(`/api/events?pin=${encodeURIComponent(staffPin)}`);
    es.addEventListener('order_created', () => {
      loadOrders();
      setFinanceRefresh((n) => n + 1);
    });
    es.addEventListener('order_updated', () => {
      loadOrders();
      setFinanceRefresh((n) => n + 1);
    });
    es.addEventListener('finance_updated', () => setFinanceRefresh((n) => n + 1));
    es.addEventListener('menu_updated', () => loadBootstrap());
    es.addEventListener('settings_updated', () => loadBootstrap());
    return () => es.close();
  }, [staffPin, loadOrders, loadBootstrap]);

  async function triggerInstallPwa() {
    if (!installPrompt) return;
    installPrompt.prompt();
    const res = await installPrompt.userChoice;
    if (res.outcome === 'accepted') {
      notify('Aplikasi ALEPASTA terpasang di HP!');
      setInstallPrompt(null);
    }
  }

  function handleUnlocked(pin) {
    sessionStorage.setItem('alepasta_staff_pin', pin);
    setStaffPin(pin);
    notify('Selamat datang di Rekapan Penjualan ALEPASTA!');
  }

  function handleLock() {
    sessionStorage.removeItem('alepasta_staff_pin');
    setStaffPin('');
    setOrders([]);
    notify('Sesi dikunci');
  }

  const tabs = [
    { id: 'import', label: 'Import Nota', icon: Camera },
    { id: 'kasir', label: 'Kasir', icon: Calculator },
    { id: 'rekapan', label: 'Rekapan', icon: BarChart3 },
    { id: 'riwayat', label: 'Riwayat', icon: ClipboardList },
    { id: 'kelola', label: 'Kelola', icon: Settings },
  ];

  const isUnlocked = Boolean(staffPin) && !schemaSetup;

  return (
    <div className="app-shell">
      <header className="topbar no-print">
        <div className="checker-strip" />
        <div className="topbar-inner">
          <div className="brand-lockup" onClick={() => isUnlocked && setActiveTab('import')} style={{ cursor: 'pointer' }}>
            <img src="/images/alepasta-logo.svg" alt="ALEPASTA" className="brand-avatar" />
            <div style={{ minWidth: 0 }}>
              <div className="brand-title">{settings.store_name || 'ALEPASTA'}</div>
              <div className="brand-sub">
                {settings.tagline || 'Your Daily Homemade Pasta • Rekapan Penjualan'}
              </div>
            </div>
          </div>

          {isUnlocked && (
            <>
              <nav className="desktop-nav" aria-label="Navigasi Utama">
                {tabs.map((t) => {
                  const Icon = t.icon;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      className={`nav-pill ${activeTab === t.id ? 'active' : ''}`}
                      onClick={() => setActiveTab(t.id)}
                    >
                      <Icon size={16} />
                      <span>{t.label}</span>
                    </button>
                  );
                })}
              </nav>

              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                {installPrompt && (
                  <button type="button" className="btn btn-amber btn-sm" onClick={triggerInstallPwa}>
                    <Smartphone size={14} /> Install
                  </button>
                )}
                <button type="button" className="btn btn-outline btn-sm" onClick={handleLock} title="Kunci">
                  <LogOut size={15} /> Kunci
                </button>
              </div>
            </>
          )}
        </div>
      </header>

      <main style={{ flex: 1 }}>
        {loading ? (
          <div className="container" style={{ textAlign: 'center', padding: 48, color: 'var(--muted)' }}>
            Memuat aplikasi ALEPASTA...
          </div>
        ) : schemaSetup ? (
          <div className="container" style={{ maxWidth: 680 }}>
            <div className="card" style={{ padding: 22, display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div
                  style={{
                    width: 42,
                    height: 42,
                    borderRadius: 12,
                    background: 'var(--red-soft)',
                    color: 'var(--red)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Database size={22} />
                </div>
                <div>
                  <h2 style={{ fontSize: '1.2rem', color: 'var(--red)' }}>
                    Database Supabase Siap Diinisialisasi
                  </h2>
                  <div style={{ fontSize: '0.82rem', color: 'var(--muted)' }}>
                    Koneksi ke Supabase berhasil, jalankan SQL setup sekali di SQL Editor.
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    navigator.clipboard?.writeText(schemaSetup.sql || '');
                    notify('SQL Setup disalin! Paste & Run di Supabase SQL Editor.');
                  }}
                >
                  <Copy size={16} /> Salin SQL Setup
                </button>
                <a
                  href={schemaSetup.sql_editor_url}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-amber"
                  style={{ textDecoration: 'none' }}
                >
                  Buka SQL Editor Supabase <ExternalLink size={15} />
                </a>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => {
                    setLoading(true);
                    loadBootstrap();
                  }}
                >
                  <RefreshCw size={15} /> Muat Ulang
                </button>
              </div>
            </div>
          </div>
        ) : !staffPin ? (
          <PinGateModal settings={settings} onUnlocked={handleUnlocked} />
        ) : (
          <>
            {activeTab === 'import' && (
              <ImportNotaPanel
                menus={menus}
                aiReady={aiReady}
                staffPin={staffPin}
                onSaved={() => {
                  loadOrders();
                  setFinanceRefresh((n) => n + 1);
                }}
                onNotify={notify}
              />
            )}

            {activeTab === 'kasir' && (
              <KasirPos
                menus={menus}
                settings={settings}
                staffPin={staffPin}
                onOrderCreated={() => {
                  loadOrders();
                  loadBootstrap();
                  setFinanceRefresh((n) => n + 1);
                }}
                onNotify={notify}
              />
            )}

            {activeTab === 'rekapan' && (
              <RecapDashboard
                settings={settings}
                staffPin={staffPin}
                refreshSignal={financeRefresh}
                onNotify={notify}
              />
            )}

            {activeTab === 'riwayat' && (
              <HistoryPanel
                orders={orders}
                settings={settings}
                staffPin={staffPin}
                onReloadOrders={() => {
                  loadOrders();
                  loadBootstrap();
                  setFinanceRefresh((n) => n + 1);
                }}
                onNotify={notify}
              />
            )}

            {activeTab === 'kelola' && (
              <AdminMenuSettings
                staffPin={staffPin}
                dbDriver={dbDriver}
                aiReady={aiReady}
                onMenusUpdated={loadBootstrap}
                onSettingsUpdated={loadBootstrap}
                onPinChanged={(nextPin) => {
                  sessionStorage.setItem('alepasta_staff_pin', nextPin);
                  setStaffPin(nextPin);
                }}
                onNotify={notify}
              />
            )}
          </>
        )}
      </main>

      {isUnlocked && (
        <nav className="bottom-nav no-print" aria-label="Navigasi HP">
          {tabs.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                className={`bottom-nav-btn ${activeTab === t.id ? 'active' : ''}`}
                onClick={() => setActiveTab(t.id)}
              >
                <Icon size={20} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </nav>
      )}

      {toast && <div className="toast no-print">{toast}</div>}
    </div>
  );
}
