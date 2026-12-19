import React from 'react';
import { Copy, Printer, X } from 'lucide-react';
import { INPUT_METHOD_LABELS, formatDateTime, formatRp } from '../utils/format.js';

export default function ReceiptModal({ order, settings, onClose, onNotify }) {
  if (!order) return null;

  function buildReceiptText() {
    const lines = [
      `*${settings?.store_name || 'ALEPASTA'}* (${settings?.store_handle || '@alepasta.co'})`,
      `Kode: #${order.order_code}`,
      `Tanggal: ${order.transaction_date}`,
      `Channel: ${order.channel} | Bayar: ${order.payment_method}`,
      `Pelanggan: ${order.customer_name}`,
    ];
    if (order.receipt_ref) lines.push(`Ref Nota: ${order.receipt_ref}`);
    lines.push('----------------');
    for (const it of order.items || []) {
      const v = it.variant ? ` (${it.variant})` : '';
      lines.push(`${it.qty}x ${it.menu_name}${v} = ${formatRp(it.line_total)}`);
    }
    lines.push('----------------');
    if (order.discount > 0) lines.push(`Diskon: -${formatRp(order.discount)}`);
    if (order.platform_fee > 0) lines.push(`Potongan Platform: -${formatRp(order.platform_fee)}`);
    lines.push(`*Total: ${formatRp(order.total)}*`);
    if (order.platform_fee > 0) {
      lines.push(`*Terima Bersih: ${formatRp(order.net_total)}*`);
    }
    return lines.join('\n');
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-sheet" style={{ maxWidth: 420 }} onClick={(e) => e.stopPropagation()}>
        <div
          className="no-print"
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}
        >
          <h3 style={{ fontSize: '1.1rem', color: 'var(--red)' }}>Bukti Transaksi</h3>
          <button type="button" className="btn btn-outline btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div
          style={{
            border: '1.5px dashed var(--card-line)',
            borderRadius: 14,
            padding: 16,
            background: '#fffdf9',
          }}
        >
          <div style={{ textAlign: 'center', marginBottom: 10 }}>
            <div className="brand-font" style={{ fontSize: '1.2rem', color: 'var(--red)' }}>
              {settings?.store_name || 'ALEPASTA'}
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--muted)' }}>
              {settings?.store_handle || '@alepasta.co'} • {settings?.store_address || 'Madukara, Banjarnegara'}
            </div>
            <div style={{ fontSize: '0.74rem', color: 'var(--muted)' }}>
              Tgl: {order.transaction_date} • Input: {INPUT_METHOD_LABELS[order.input_method] || order.input_method}
            </div>
          </div>

          <div
            style={{
              borderTop: '1px dashed var(--border)',
              borderBottom: '1px dashed var(--border)',
              padding: '8px 0',
              fontSize: '0.82rem',
              display: 'flex',
              flexDirection: 'column',
              gap: 3,
            }}
          >
            <div>
              Kode: <strong>#{order.order_code}</strong>
            </div>
            <div>
              Channel: <strong>{order.channel}</strong> • Bayar: <strong>{order.payment_method}</strong>
            </div>
            <div>Pelanggan: {order.customer_name}</div>
            {order.receipt_ref && <div>Ref Nota: {order.receipt_ref}</div>}
            <div style={{ fontSize: '0.74rem', color: 'var(--muted)' }}>
              Dicatat: {formatDateTime(order.created_at)}
            </div>
          </div>

          <div style={{ padding: '10px 0', display: 'flex', flexDirection: 'column', gap: 6, fontSize: '0.84rem' }}>
            {(order.items || []).map((it, idx) => (
              <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <div>
                  <div>
                    <strong>{it.qty}x</strong> {it.menu_name}
                  </div>
                  {it.variant && (
                    <div style={{ fontSize: '0.74rem', color: 'var(--muted)' }}>{it.variant}</div>
                  )}
                </div>
                <strong>{formatRp(it.line_total)}</strong>
              </div>
            ))}
          </div>

          <div
            style={{
              borderTop: '1px dashed var(--border)',
              paddingTop: 8,
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
              fontSize: '0.85rem',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Subtotal</span>
              <span>{formatRp(order.subtotal)}</span>
            </div>
            {order.discount > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--red)' }}>
                <span>Diskon</span>
                <span>-{formatRp(order.discount)}</span>
              </div>
            )}
            {order.platform_fee > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--red)' }}>
                <span>Potongan Platform</span>
                <span>-{formatRp(order.platform_fee)}</span>
              </div>
            )}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: '1.05rem',
                fontWeight: 800,
                color: 'var(--red)',
              }}
            >
              <span>Total Penjualan</span>
              <span>{formatRp(order.total)}</span>
            </div>
            {order.platform_fee > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, color: 'var(--green)' }}>
                <span>Terima Bersih</span>
                <span>{formatRp(order.net_total)}</span>
              </div>
            )}
            {order.payment_method === 'Tunai' && order.cash_received > 0 && (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--muted)' }}>
                  <span>Tunai</span>
                  <span>{formatRp(order.cash_received)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--green)' }}>
                  <span>Kembali</span>
                  <span>{formatRp(order.change_amount)}</span>
                </div>
              </>
            )}
          </div>
        </div>

        <div className="no-print" style={{ display: 'flex', gap: 8, marginTop: 14 }}>
          <button
            type="button"
            className="btn btn-outline"
            style={{ flex: 1 }}
            onClick={() => {
              navigator.clipboard?.writeText(buildReceiptText());
              onNotify?.('Rekap struk disalin!');
            }}
          >
            <Copy size={15} /> Salin Teks
          </button>
          <button
            type="button"
            className="btn btn-primary"
            style={{ flex: 1 }}
            onClick={() => window.print()}
          >
            <Printer size={15} /> Cetak Struk
          </button>
        </div>
      </div>
    </div>
  );
}
