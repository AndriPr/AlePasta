import React, { useMemo, useState } from 'react';
import { Printer, RefreshCw, RotateCcw, XCircle } from 'lucide-react';
import { api } from '../utils/api.js';
import {
  CHANNEL_META,
  INPUT_METHOD_LABELS,
  formatDateTime,
  formatRp,
} from '../utils/format.js';
import ReceiptModal from './ReceiptModal.jsx';

export default function HistoryPanel({
  orders,
  settings,
  staffPin,
  onReloadOrders,
  onNotify,
}) {
  const [channelFilter, setChannelFilter] = useState('semua');
  const [inputFilter, setInputFilter] = useState('semua');
  const [statusFilter, setStatusFilter] = useState('selesai');
  const [busyId, setBusyId] = useState(null);
  const [receiptOrder, setReceiptOrder] = useState(null);

  const filtered = useMemo(() => {
    return (orders || []).filter((o) => {
      if (channelFilter !== 'semua' && o.channel !== channelFilter) return false;
      if (inputFilter !== 'semua' && o.input_method !== inputFilter) return false;
      if (statusFilter !== 'semua' && o.order_status !== statusFilter) return false;
      return true;
    });
  }, [orders, channelFilter, inputFilter, statusFilter]);

  async function toggleStatus(order, nextStatus) {
    setBusyId(order.id);
    try {
      await api.updateOrder(order.id, { order_status: nextStatus }, staffPin);
      onNotify(
        nextStatus === 'dibatalkan'
          ? `Transaksi #${order.order_code} dibatalkan (rekapan otomatis disesuaikan).`
          : `Transaksi #${order.order_code} diaktifkan kembali.`
      );
      onReloadOrders?.();
    } catch (err) {
      onNotify(err.message);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="container" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h2 style={{ fontSize: '1.35rem', color: 'var(--red)' }}>Riwayat Transaksi</h2>
          <div style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>
            Semua penjualan dari Upload Nota, Paste WA, dan Kasir Cepat tercatat di sini.
          </div>
        </div>
        <button type="button" className="btn btn-outline btn-sm" onClick={onReloadOrders}>
          <RefreshCw size={15} /> Refresh
        </button>
      </div>

      <div className="card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div className="chip-row">
          {['semua', 'Booth', 'WhatsApp', 'GrabFood'].map((ch) => (
            <button
              key={ch}
              type="button"
              className={`chip ${channelFilter === ch ? 'active' : ''}`}
              onClick={() => setChannelFilter(ch)}
            >
              {ch === 'semua' ? 'Semua Channel' : ch}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <div className="chip-wrap">
            {[
              { id: 'semua', label: 'Semua Input' },
              { id: 'scan_nota', label: 'Scan Nota AI' },
              { id: 'paste_wa', label: 'Paste Teks WA' },
              { id: 'kasir', label: 'Kasir Cepat' },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                className={`chip ${inputFilter === m.id ? 'active' : ''}`}
                onClick={() => setInputFilter(m.id)}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="chip-wrap">
            {[
              { id: 'selesai', label: 'Aktif / Lunas' },
              { id: 'dibatalkan', label: 'Dibatalkan' },
              { id: 'semua', label: 'Semua' },
            ].map((st) => (
              <button
                key={st.id}
                type="button"
                className={`chip ${statusFilter === st.id ? 'active' : ''}`}
                onClick={() => setStatusFilter(st.id)}
              >
                {st.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="card" style={{ padding: 32, textAlign: 'center', color: 'var(--muted)' }}>
          Belum ada transaksi yang sesuai filter.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {filtered.map((o) => {
            const chMeta = CHANNEL_META[o.channel] || { label: o.channel, badge: 'badge-blue' };
            const isCancelled = o.order_status === 'dibatalkan';
            return (
              <div
                key={o.id}
                className="card"
                style={{
                  padding: 14,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                  opacity: isCancelled ? 0.65 : 1,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <strong style={{ color: 'var(--red)' }}>#{o.order_code}</strong>
                    <span className={`badge ${chMeta.badge}`}>{chMeta.label}</span>
                    <span className="badge badge-purple">
                      {INPUT_METHOD_LABELS[o.input_method] || o.input_method}
                    </span>
                    <span className="badge badge-green">{o.payment_method}</span>
                    {isCancelled && <span className="badge badge-red">Dibatalkan</span>}
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <strong style={{ fontSize: '1.04rem', color: 'var(--red)' }}>{formatRp(o.total)}</strong>
                    {o.platform_fee > 0 && (
                      <div style={{ fontSize: '0.72rem', color: 'var(--green)', fontWeight: 700 }}>
                        Bersih: {formatRp(o.net_total)}
                      </div>
                    )}
                  </div>
                </div>

                <div style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>
                  Tgl Transaksi: <strong>{o.transaction_date}</strong> • {o.customer_name}
                  {o.receipt_ref ? ` • Ref: ${o.receipt_ref}` : ''} • Dicatat {formatDateTime(o.created_at)}
                </div>

                <div
                  style={{
                    padding: '8px 10px',
                    borderRadius: 10,
                    background: 'var(--cream)',
                    border: '1px solid var(--border)',
                    fontSize: '0.82rem',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 3,
                  }}
                >
                  {(o.items || []).map((it, idx) => (
                    <div key={idx} style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>
                        <strong>{it.qty}x</strong> {it.menu_name}
                        {it.variant ? ` (${it.variant})` : ''}
                      </span>
                      <span>{formatRp(it.line_total)}</span>
                    </div>
                  ))}
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => setReceiptOrder(o)}
                  >
                    <Printer size={14} /> Struk
                  </button>
                  {!isCancelled ? (
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      disabled={busyId === o.id}
                      onClick={() => toggleStatus(o, 'dibatalkan')}
                    >
                      <XCircle size={14} /> Batalkan
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-green btn-sm"
                      disabled={busyId === o.id}
                      onClick={() => toggleStatus(o, 'selesai')}
                    >
                      <RotateCcw size={14} /> Aktifkan Lagi
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ReceiptModal
        order={receiptOrder}
        settings={settings}
        onClose={() => setReceiptOrder(null)}
        onNotify={onNotify}
      />
    </div>
  );
}
