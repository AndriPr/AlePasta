import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Copy,
  Download,
  ExternalLink,
  MessageCircle,
  Plus,
  Trash2,
  Wallet,
} from 'lucide-react';
import { api } from '../utils/api.js';
import {
  buildClosingRecapText,
  daysAgoISO,
  formatRp,
  formatShortDate,
  monthStartISO,
  normalizeWaPhone,
  todayISO,
} from '../utils/format.js';

const EXPENSE_CATEGORIES = [
  'Belanja Bahan',
  'Kemasan & Mika',
  'Gas & Listrik',
  'Ongkir / Transport',
  'Gaji / Upah',
  'Operasional Lain',
];

const INCOME_CATEGORIES = ['Pemasukan Lain', 'Modal Tambahan'];

export default function RecapDashboard({
  settings,
  staffPin,
  refreshSignal,
  onNotify,
}) {
  const [preset, setPreset] = useState('hari');
  const [fromDate, setFromDate] = useState(todayISO());
  const [toDate, setToDate] = useState(todayISO());
  const [channelFilter, setChannelFilter] = useState('semua');
  const [typeFilter, setTypeFilter] = useState('semua');
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);

  // Manual entry form
  const [entryType, setEntryType] = useState('pengeluaran');
  const [category, setCategory] = useState('Belanja Bahan');
  const [amount, setAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('Tunai');
  const [entryDate, setEntryDate] = useState(todayISO());
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadFinance = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.getFinance(
        {
          from: fromDate || '',
          to: toDate || '',
          channel: channelFilter === 'semua' ? '' : channelFilter,
          type: typeFilter === 'semua' ? '' : typeFilter,
        },
        staffPin
      );
      setReport(data);
    } catch (err) {
      onNotify(err.message);
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate, channelFilter, typeFilter, staffPin, onNotify]);

  useEffect(() => {
    loadFinance();
  }, [loadFinance, refreshSignal]);

  function applyPreset(nextPreset) {
    setPreset(nextPreset);
    const today = todayISO();
    if (nextPreset === 'hari') {
      setFromDate(today);
      setToDate(today);
    } else if (nextPreset === '7hari') {
      setFromDate(daysAgoISO(6));
      setToDate(today);
    } else if (nextPreset === 'bulan') {
      setFromDate(monthStartISO());
      setToDate(today);
    } else {
      setFromDate('');
      setToDate('');
    }
  }

  function switchEntryType(nextType) {
    setEntryType(nextType);
    setCategory(nextType === 'pengeluaran' ? EXPENSE_CATEGORIES[0] : INCOME_CATEGORIES[0]);
  }

  async function handleAddEntry(e) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.addFinanceEntry(
        {
          type: entryType,
          category,
          amount: Number(amount),
          payment_method: paymentMethod,
          channel: channelFilter === 'semua' ? 'Booth' : channelFilter,
          entry_date: entryDate,
          description,
        },
        staffPin
      );
      setAmount('');
      setDescription('');
      onNotify(entryType === 'pengeluaran' ? 'Pengeluaran dicatat!' : 'Pemasukan tambahan dicatat!');
      loadFinance();
    } catch (err) {
      onNotify(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(id) {
    if (!window.confirm('Hapus catatan keuangan manual ini?')) return;
    try {
      await api.deleteFinanceEntry(id, staffPin);
      onNotify('Catatan dihapus');
      loadFinance();
    } catch (err) {
      onNotify(err.message);
    }
  }

  const s = report?.summary || {
    total_omzet_kotor: 0,
    total_platform_fee: 0,
    total_porsi_terjual: 0,
    total_pemasukan: 0,
    total_pengeluaran: 0,
    total_pengeluaran_operasional: 0,
    total_hpp_tercatat: 0,
    laba_bersih: 0,
    paid_orders_count: 0,
  };

  const dailySeries = report?.daily_series || [];
  const maxBar = Math.max(1, ...dailySeries.map((d) => Math.max(d.pemasukan, d.pengeluaran)));

  const queryParams = new URLSearchParams({
    from: fromDate || '',
    to: toDate || '',
    channel: channelFilter === 'semua' ? '' : channelFilter,
    pin: staffPin,
  }).toString();

  const salesExportUrl = `/api/sales/export.csv?${queryParams}`;
  const financeExportUrl = `/api/finance/export.csv?${queryParams}&type=${encodeURIComponent(
    typeFilter === 'semua' ? '' : typeFilter
  )}`;

  const closingWaText = buildClosingRecapText({ report, settings, fromDate, toDate });
  const ownerWaPhone = normalizeWaPhone(settings?.whatsapp || '081390108787');
  const closingWaUrl = ownerWaPhone
    ? `https://wa.me/${ownerWaPhone}?text=${encodeURIComponent(closingWaText)}`
    : '';

  return (
    <div className="container" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Header & Exports */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h2 style={{ fontSize: '1.35rem', color: 'var(--red)' }}>Rekapan Penjualan & Keuangan</h2>
          <div style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>
            Ringkasan omzet per channel, metode bayar, menu terlaris, dan laba bersih ALEPASTA.
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => {
              navigator.clipboard?.writeText(closingWaText);
              onNotify('Teks rekap tutup kasir disalin!');
            }}
          >
            <Copy size={14} /> Salin Rekap WA
          </button>
          {closingWaUrl && (
            <a
              href={closingWaUrl}
              target="_blank"
              rel="noreferrer"
              className="btn btn-green btn-sm"
              style={{ textDecoration: 'none' }}
            >
              <MessageCircle size={14} /> Kirim ke WA <ExternalLink size={12} />
            </a>
          )}
          <a href={salesExportUrl} className="btn btn-amber btn-sm" style={{ textDecoration: 'none' }}>
            <Download size={14} /> CSV Penjualan
          </a>
          <a href={financeExportUrl} className="btn btn-outline btn-sm" style={{ textDecoration: 'none' }}>
            <Download size={14} /> CSV Buku Kas
          </a>
        </div>
      </div>

      {/* Filters */}
      <div className="card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div>
          <span className="label">Periode</span>
          <div className="chip-row">
            {[
              { id: 'hari', label: 'Hari Ini' },
              { id: '7hari', label: '7 Hari' },
              { id: 'bulan', label: 'Bulan Ini' },
              { id: 'semua', label: 'Semua' },
            ].map((p) => (
              <button
                key={p.id}
                type="button"
                className={`chip ${preset === p.id ? 'active' : ''}`}
                onClick={() => applyPreset(p.id)}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <span className="label">Channel</span>
          <div className="chip-row">
            {['semua', 'Booth', 'WhatsApp', 'GrabFood'].map((ch) => (
              <button
                key={ch}
                type="button"
                className={`chip ${channelFilter === ch ? 'active' : ''}`}
                onClick={() => setChannelFilter(ch)}
              >
                {ch === 'semua' ? 'Semua' : ch}
              </button>
            ))}
          </div>
        </div>

        <div className="form-grid-2">
          <div>
            <label className="label" htmlFor="recap-from">Dari Tanggal</label>
            <input
              id="recap-from"
              type="date"
              className="input"
              value={fromDate}
              onChange={(e) => {
                setPreset('custom');
                setFromDate(e.target.value);
              }}
            />
          </div>
          <div>
            <label className="label" htmlFor="recap-to">Sampai Tanggal</label>
            <input
              id="recap-to"
              type="date"
              className="input"
              value={toDate}
              onChange={(e) => {
                setPreset('custom');
                setToDate(e.target.value);
              }}
            />
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="kpi-grid">
        <div className="card kpi-card">
          <div className="kpi-label">Omzet Kotor</div>
          <div className="kpi-val" style={{ color: 'var(--red)' }}>{formatRp(s.total_omzet_kotor)}</div>
          <div style={{ fontSize: '0.73rem', color: 'var(--muted)', marginTop: 3 }}>
            {s.paid_orders_count} transaksi • {s.total_porsi_terjual} item terjual
          </div>
        </div>

        <div className="card kpi-card">
          <div className="kpi-label" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <ArrowUpCircle size={14} color="var(--green)" /> Pemasukan Bersih
          </div>
          <div className="kpi-val" style={{ color: 'var(--green)' }}>{formatRp(s.total_pemasukan)}</div>
          <div style={{ fontSize: '0.73rem', color: 'var(--muted)', marginTop: 3 }}>
            {s.total_platform_fee > 0
              ? `Potongan platform: ${formatRp(s.total_platform_fee)}`
              : 'Termasuk pemasukan tambahan'}
          </div>
        </div>

        <div className="card kpi-card">
          <div className="kpi-label" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <ArrowDownCircle size={14} color="var(--red)" /> Pengeluaran & HPP
          </div>
          <div className="kpi-val" style={{ color: 'var(--red-dark)' }}>{formatRp(s.total_pengeluaran)}</div>
          <div style={{ fontSize: '0.73rem', color: 'var(--muted)', marginTop: 3 }}>
            Belanja: {formatRp(s.total_pengeluaran_operasional)} • HPP: {formatRp(s.total_hpp_tercatat)}
          </div>
        </div>

        <div className="card kpi-card">
          <div className="kpi-label" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <Wallet size={14} color="var(--amber)" /> Saldo / Laba Bersih
          </div>
          <div className="kpi-val" style={{ color: s.laba_bersih >= 0 ? 'var(--green)' : 'var(--red)' }}>
            {formatRp(s.laba_bersih)}
          </div>
          <div style={{ fontSize: '0.73rem', color: 'var(--muted)', marginTop: 3 }}>
            Pemasukan − Pengeluaran
          </div>
        </div>
      </div>

      {/* Channel & Payment Breakdown */}
      <div className="form-grid-2">
        <div className="card" style={{ padding: 16 }}>
          <h3 style={{ fontSize: '1.05rem', marginBottom: 10 }}>Rekap per Channel</h3>
          {!report?.by_channel?.length ? (
            <div style={{ fontSize: '0.84rem', color: 'var(--muted)' }}>Belum ada transaksi pada periode ini.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {report.by_channel.map((c) => (
                <div
                  key={c.channel}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '8px 10px',
                    borderRadius: 10,
                    background: 'var(--cream)',
                    border: '1px solid var(--border)',
                    fontSize: '0.85rem',
                  }}
                >
                  <div>
                    <strong>{c.channel}</strong>{' '}
                    <span style={{ color: 'var(--muted)', fontSize: '0.78rem' }}>({c.count} transaksi)</span>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <strong style={{ color: 'var(--red)' }}>{formatRp(c.net)}</strong>
                    {c.fee > 0 && (
                      <div style={{ fontSize: '0.7rem', color: 'var(--muted)' }}>
                        Kotor {formatRp(c.gross)}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card" style={{ padding: 16 }}>
          <h3 style={{ fontSize: '1.05rem', marginBottom: 10 }}>Rekap per Metode Bayar (Tutup Laci)</h3>
          {!report?.by_payment?.length ? (
            <div style={{ fontSize: '0.84rem', color: 'var(--muted)' }}>Belum ada transaksi pada periode ini.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {report.by_payment.map((p) => (
                <div
                  key={p.payment_method}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '8px 10px',
                    borderRadius: 10,
                    background: 'var(--cream)',
                    border: '1px solid var(--border)',
                    fontSize: '0.85rem',
                  }}
                >
                  <div>
                    <strong>{p.payment_method}</strong>{' '}
                    <span style={{ color: 'var(--muted)', fontSize: '0.78rem' }}>({p.count}x)</span>
                  </div>
                  <strong style={{ color: 'var(--green)' }}>{formatRp(p.total)}</strong>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Expense Form + Top Menus & Daily Chart */}
      <div className="pos-layout">
        <form
          onSubmit={handleAddEntry}
          className="card"
          style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}
        >
          <h3 style={{ fontSize: '1.08rem' }}>Catat Pengeluaran / Pemasukan Manual</h3>

          <div className="chip-wrap">
            <button
              type="button"
              className={`chip ${entryType === 'pengeluaran' ? 'active' : ''}`}
              onClick={() => switchEntryType('pengeluaran')}
            >
              Pengeluaran (Belanja/Biaya)
            </button>
            <button
              type="button"
              className={`chip ${entryType === 'pemasukan' ? 'active' : ''}`}
              onClick={() => switchEntryType('pemasukan')}
            >
              Pemasukan Lain
            </button>
          </div>

          <div className="form-grid-2">
            <div>
              <label className="label">Kategori</label>
              <select className="select" value={category} onChange={(e) => setCategory(e.target.value)}>
                {(entryType === 'pengeluaran' ? EXPENSE_CATEGORIES : INCOME_CATEGORIES).map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Nominal (Rp) *</label>
              <input
                type="number"
                min="1"
                required
                className="input"
                placeholder="Contoh: 50000"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>
          </div>

          <div className="form-grid-2">
            <div>
              <label className="label">Metode</label>
              <select className="select" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
                <option value="Tunai">Tunai</option>
                <option value="QRIS">QRIS</option>
                <option value="Transfer">Transfer</option>
              </select>
            </div>
            <div>
              <label className="label">Tanggal</label>
              <input type="date" className="input" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} />
            </div>
          </div>

          <div>
            <label className="label">Keterangan *</label>
            <input
              className="input"
              required
              placeholder={
                entryType === 'pengeluaran'
                  ? 'Contoh: Beli spaghetti, keju, saus, kemasan'
                  : 'Contoh: Saldo awal laci kasir'
              }
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <button type="submit" className="btn btn-primary" disabled={submitting}>
            <Plus size={16} />
            {submitting
              ? 'Menyimpan...'
              : entryType === 'pengeluaran'
                ? 'Simpan Pengeluaran'
                : 'Simpan Pemasukan'}
          </button>
        </form>

        <div className="card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <h3 style={{ fontSize: '1.08rem' }}>Grafik Harian & Menu Terlaris</h3>

          {dailySeries.length === 0 ? (
            <div style={{ fontSize: '0.84rem', color: 'var(--muted)' }}>
              Belum ada data grafik untuk rentang tanggal ini.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', gap: 12, fontSize: '0.74rem', fontWeight: 700 }}>
                <span style={{ color: 'var(--green)' }}>■ Pemasukan</span>
                <span style={{ color: 'var(--red)' }}>■ Pengeluaran</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, height: 120, overflowX: 'auto', paddingBottom: 4 }}>
                {dailySeries.map((d) => {
                  const inH = Math.round((d.pemasukan / maxBar) * 90);
                  const outH = Math.round((d.pengeluaran / maxBar) * 90);
                  return (
                    <div
                      key={d.date}
                      title={`${d.date}\nPemasukan: ${formatRp(d.pemasukan)}\nPengeluaran: ${formatRp(d.pengeluaran)}`}
                      style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, minWidth: 34 }}
                    >
                      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: 94 }}>
                        <div style={{ width: 11, height: Math.max(3, inH), background: 'var(--green)', borderRadius: '4px 4px 0 0' }} />
                        <div style={{ width: 11, height: Math.max(3, outH), background: 'var(--red)', borderRadius: '4px 4px 0 0' }} />
                      </div>
                      <span style={{ fontSize: '0.68rem', color: 'var(--muted)' }}>{formatShortDate(d.date)}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {report?.top_menus?.length > 0 && (
            <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10 }}>
              <div style={{ fontSize: '0.8rem', fontWeight: 700, marginBottom: 6 }}>
                Menu Terlaris
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                {report.top_menus.slice(0, 8).map((m) => (
                  <div key={m.menu_name} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem' }}>
                    <span>
                      {m.menu_name} <strong>({m.total_qty}x)</strong>
                    </span>
                    <strong style={{ color: 'var(--red)' }}>{formatRp(m.total_omzet)}</strong>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Ledger Entries */}
      <div className="card" style={{ padding: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
          <h3 style={{ fontSize: '1.08rem' }}>Buku Kas & Catatan Keuangan</h3>
          <div className="chip-wrap">
            {[
              { id: 'semua', label: 'Semua' },
              { id: 'pemasukan', label: 'Pemasukan' },
              { id: 'pengeluaran', label: 'Pengeluaran' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                className={`chip ${typeFilter === t.id ? 'active' : ''}`}
                onClick={() => setTypeFilter(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div style={{ textAlign: 'center', padding: 24, color: 'var(--muted)' }}>Memuat rekapan...</div>
        ) : !report?.entries?.length ? (
          <div style={{ textAlign: 'center', padding: 24, color: 'var(--muted)' }}>
            Belum ada catatan keuangan pada periode ini.
          </div>
        ) : (
          <div className="table-scroll">
            <table className="table-basic">
              <thead>
                <tr>
                  <th>Tanggal</th>
                  <th>Kategori & Channel</th>
                  <th>Keterangan</th>
                  <th>Metode</th>
                  <th style={{ textAlign: 'right' }}>Nominal</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {report.entries.map((e) => (
                  <tr key={e.id}>
                    <td style={{ whiteSpace: 'nowrap' }}>{formatShortDate(e.entry_date)}</td>
                    <td>
                      <span className={`badge ${e.type === 'pemasukan' ? 'badge-green' : 'badge-red'}`}>
                        {e.category}
                      </span>
                    </td>
                    <td>
                      {e.description}
                      {e.is_auto && (
                        <span style={{ fontSize: '0.7rem', color: 'var(--muted)', marginLeft: 6 }}>(Auto)</span>
                      )}
                    </td>
                    <td>{e.payment_method}</td>
                    <td
                      style={{
                        textAlign: 'right',
                        fontWeight: 800,
                        whiteSpace: 'nowrap',
                        color: e.type === 'pemasukan' ? 'var(--green)' : 'var(--red)',
                      }}
                    >
                      {e.type === 'pemasukan' ? '+' : '-'} {formatRp(e.amount)}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      {!e.is_auto && (
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => handleDelete(e.id)}
                          title="Hapus catatan"
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
