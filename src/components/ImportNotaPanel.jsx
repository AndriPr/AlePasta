import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ClipboardPaste,
  MessageSquareText,
  Plus,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { api } from '../utils/api.js';
import { compressImageToDataUrl, formatRp, todayISO } from '../utils/format.js';

const SAMPLE_WA_TEXT = `Halo ALEPASTA, saya mau order menu ini: 1. *Alfredo* [Lvl: Tidak Pedas] (1 Porsi) = 10k 2. *Milo* [Es] (1 Porsi) = 9k *Total Pesanan:* 19k Mohon diproses ya, terima kasih!`;

function DraftCard({
  draft,
  index,
  menus,
  onChange,
  onRemove,
  onSaveOne,
  savingId,
}) {
  const subtotal = (draft.items || []).reduce(
    (sum, it) => sum + Number(it.unit_price || 0) * Number(it.qty || 1),
    0
  );
  const total = Math.max(0, subtotal - Number(draft.discount || 0));
  const net = Math.max(0, total - Number(draft.platform_fee || 0));

  function updateField(field, value) {
    onChange({ ...draft, [field]: value, subtotal, total });
  }

  function updateItem(itemIdx, patch) {
    const nextItems = (draft.items || []).map((it, i) => {
      if (i !== itemIdx) return it;
      const merged = { ...it, ...patch };
      const qty = Math.max(1, Math.round(Number(merged.qty) || 1));
      const unitPrice = Math.max(0, Math.round(Number(merged.unit_price) || 0));
      return { ...merged, qty, unit_price: unitPrice, line_total: unitPrice * qty };
    });
    const nextSub = nextItems.reduce((s, it) => s + it.line_total, 0);
    onChange({
      ...draft,
      items: nextItems,
      subtotal: nextSub,
      total: Math.max(0, nextSub - Number(draft.discount || 0)),
    });
  }

  function selectCatalogMenu(itemIdx, menuIdStr) {
    if (!menuIdStr) {
      updateItem(itemIdx, { menu_id: null, matched_catalog: false });
      return;
    }
    const found = menus.find((m) => String(m.id) === String(menuIdStr));
    if (!found) return;
    updateItem(itemIdx, {
      menu_id: found.id,
      menu_name: found.name,
      unit_price: found.price,
      matched_catalog: true,
    });
  }

  function addEmptyItem() {
    const first = menus[0];
    const nextItems = [
      ...(draft.items || []),
      {
        menu_id: first ? first.id : null,
        menu_name: first ? first.name : '',
        variant: first?.variants?.[0] || '',
        qty: 1,
        unit_price: first ? first.price : 10000,
        line_total: first ? first.price : 10000,
        matched_catalog: Boolean(first),
      },
    ];
    const nextSub = nextItems.reduce((s, it) => s + it.line_total, 0);
    onChange({ ...draft, items: nextItems, subtotal: nextSub, total: nextSub });
  }

  function removeItem(itemIdx) {
    const nextItems = (draft.items || []).filter((_, i) => i !== itemIdx);
    const nextSub = nextItems.reduce((s, it) => s + it.line_total, 0);
    onChange({
      ...draft,
      items: nextItems,
      subtotal: nextSub,
      total: Math.max(0, nextSub - Number(draft.discount || 0)),
    });
  }

  return (
    <div
      className="card"
      style={{
        padding: 16,
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
        borderColor: draft.duplicate_warning ? '#d97706' : 'var(--card-line)',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span className="badge badge-red">Draft #{index + 1}</span>
          <span className="badge badge-blue">
            {draft.input_method === 'scan_nota' ? 'Scan Nota AI' : 'Parser Teks WA'}
          </span>
          {draft.source_label && (
            <span style={{ fontSize: '0.76rem', color: 'var(--muted)' }}>{draft.source_label}</span>
          )}
        </div>
        <button type="button" className="btn btn-danger btn-sm" onClick={onRemove}>
          <Trash2 size={14} /> Buang
        </button>
      </div>

      {draft.duplicate_warning && (
        <div
          style={{
            padding: 10,
            borderRadius: 10,
            background: 'var(--amber-soft)',
            border: '1px solid #f59e0b',
            color: '#92400e',
            fontSize: '0.8rem',
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <AlertTriangle size={16} style={{ flexShrink: 0 }} />
          <span>{draft.duplicate_warning}</span>
        </div>
      )}

      {draft.confidence_note && (
        <div style={{ fontSize: '0.78rem', color: '#92400e', background: '#fffbeb', padding: '6px 10px', borderRadius: 8 }}>
          Catatan AI: {draft.confidence_note}
        </div>
      )}

      <div className="form-grid-2">
        <div>
          <label className="label">Tanggal Transaksi</label>
          <input
            type="date"
            className="input"
            value={draft.transaction_date || todayISO()}
            onChange={(e) => updateField('transaction_date', e.target.value)}
          />
        </div>
        <div>
          <label className="label">Channel Penjualan</label>
          <select
            className="select"
            value={draft.channel || 'WhatsApp'}
            onChange={(e) => {
              const nextCh = e.target.value;
              updateField('channel', nextCh);
              if (nextCh === 'GrabFood' && draft.payment_method === 'Tunai') {
                onChange({ ...draft, channel: nextCh, payment_method: 'GrabFood' });
              }
            }}
          >
            <option value="WhatsApp">WhatsApp</option>
            <option value="Booth">Booth</option>
            <option value="GrabFood">GrabFood</option>
          </select>
        </div>
        <div>
          <label className="label">Metode Pembayaran</label>
          <select
            className="select"
            value={draft.payment_method || 'Tunai'}
            onChange={(e) => updateField('payment_method', e.target.value)}
          >
            <option value="Tunai">Tunai</option>
            <option value="QRIS">QRIS</option>
            <option value="Transfer">Transfer</option>
            <option value="GrabFood">GrabFood</option>
          </select>
        </div>
        <div>
          <label className="label">Nama Pelanggan / Ket.</label>
          <input
            className="input"
            value={draft.customer_name || ''}
            placeholder="Pelanggan"
            onChange={(e) => updateField('customer_name', e.target.value)}
          />
        </div>
      </div>

      {/* Items Table */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <strong style={{ fontSize: '0.86rem' }}>Item Menu Terbaca ({draft.items?.length || 0})</strong>
          <button type="button" className="btn btn-outline btn-sm" onClick={addEmptyItem}>
            <Plus size={14} /> Tambah Baris
          </button>
        </div>

        {(draft.items || []).map((it, itemIdx) => (
          <div
            key={itemIdx}
            style={{
              padding: 10,
              borderRadius: 12,
              background: 'var(--cream)',
              border: '1px solid var(--border)',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <select
                className="select"
                style={{ flex: '1 1 180px' }}
                value={it.menu_id || ''}
                onChange={(e) => selectCatalogMenu(itemIdx, e.target.value)}
              >
                <option value="">-- Item Bebas / Custom --</option>
                {menus.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({formatRp(m.price)})
                  </option>
                ))}
              </select>
              {!it.menu_id && (
                <input
                  className="input"
                  style={{ flex: '1 1 150px' }}
                  placeholder="Nama menu..."
                  value={it.menu_name || ''}
                  onChange={(e) => updateItem(itemIdx, { menu_name: e.target.value })}
                />
              )}
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => removeItem(itemIdx)}
                title="Hapus baris"
              >
                <Trash2 size={14} />
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 0.7fr 1fr', gap: 8 }}>
              <div>
                <label className="label">Level / Varian</label>
                <input
                  className="input"
                  placeholder="Tidak Pedas / Es"
                  value={it.variant || ''}
                  onChange={(e) => updateItem(itemIdx, { variant: e.target.value })}
                />
              </div>
              <div>
                <label className="label">Qty</label>
                <input
                  type="number"
                  min="1"
                  className="input"
                  value={it.qty}
                  onChange={(e) => updateItem(itemIdx, { qty: e.target.value })}
                />
              </div>
              <div>
                <label className="label">Harga Satuan</label>
                <input
                  type="number"
                  min="0"
                  className="input"
                  value={it.unit_price}
                  onChange={(e) => updateItem(itemIdx, { unit_price: e.target.value })}
                />
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Discount, Platform Fee, Ref */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8 }}>
        <div>
          <label className="label">Kode / Ref Nota (Opsional)</label>
          <input
            className="input"
            placeholder="GF-xxx"
            value={draft.receipt_ref || ''}
            onChange={(e) => updateField('receipt_ref', e.target.value)}
          />
        </div>
        <div>
          <label className="label">Diskon / Promo (Rp)</label>
          <input
            type="number"
            min="0"
            className="input"
            value={draft.discount || 0}
            onChange={(e) => updateField('discount', Number(e.target.value) || 0)}
          />
        </div>
        <div>
          <label className="label">Potongan Platform (Rp)</label>
          <input
            type="number"
            min="0"
            className="input"
            value={draft.platform_fee || 0}
            onChange={(e) => updateField('platform_fee', Number(e.target.value) || 0)}
          />
        </div>
      </div>

      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 10,
          paddingTop: 8,
          borderTop: '1px solid var(--border)',
        }}
      >
        <div>
          <div style={{ fontSize: '0.76rem', color: 'var(--muted)' }}>
            Total Penjualan: <strong style={{ color: 'var(--red)', fontSize: '1.05rem' }}>{formatRp(total)}</strong>
            {Number(draft.platform_fee || 0) > 0 && (
              <>
                {' '}• Terima Bersih: <strong style={{ color: 'var(--green)' }}>{formatRp(net)}</strong>
              </>
            )}
          </div>
        </div>
        <button
          type="button"
          className="btn btn-green"
          disabled={savingId !== null || (draft.items || []).length === 0}
          onClick={onSaveOne}
        >
          <CheckCircle2 size={16} />
          {savingId === draft._localId ? 'Menyimpan...' : 'Simpan ke Rekapan'}
        </button>
      </div>
    </div>
  );
}

export default function ImportNotaPanel({
  menus,
  aiReady,
  staffPin,
  onSaved,
  onNotify,
}) {
  const [mode, setMode] = useState('image');
  const [waText, setWaText] = useState('');
  const [parsing, setParsing] = useState(false);
  const [scanQueueStatus, setScanQueueStatus] = useState('');
  const [drafts, setDrafts] = useState([]);
  const [savingId, setSavingId] = useState(null);
  const [imageThumbs, setImageThumbs] = useState([]);
  const fileInputRef = useRef(null);

  async function processImageFiles(files) {
    const fileList = Array.from(files || []).filter((f) => f.type.startsWith('image/'));
    if (fileList.length === 0) return;

    setParsing(true);
    let added = 0;
    for (let i = 0; i < fileList.length; i++) {
      const file = fileList[i];
      setScanQueueStatus(`Membaca nota ${i + 1} dari ${fileList.length} (${file.name})...`);
      try {
        const dataUrl = await compressImageToDataUrl(file);
        setImageThumbs((prev) => [{ name: file.name, url: dataUrl }, ...prev].slice(0, 6));
        const res = await api.scanReceiptImage(dataUrl, staffPin);
        const withIds = (res.drafts || []).map((d, idx) => ({
          ...d,
          _localId: `${Date.now()}-${i}-${idx}`,
          source_label: file.name,
        }));
        setDrafts((prev) => [...withIds, ...prev]);
        added += withIds.length;
      } catch (err) {
        onNotify(err.message);
      }
    }
    setScanQueueStatus('');
    setParsing(false);
    if (added > 0) {
      onNotify(`${added} draft nota terbaca! Silakan cek lalu klik Simpan.`);
    }
  }

  // Support Ctrl+V pasting screenshots directly when on image mode
  useEffect(() => {
    function handlePaste(e) {
      if (mode !== 'image') return;
      const items = e.clipboardData?.items;
      if (!items) return;
      const imageFiles = [];
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) imageFiles.push(f);
        }
      }
      if (imageFiles.length > 0) {
        e.preventDefault();
        processImageFiles(imageFiles);
      }
    }
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  });

  async function handleParseWaText(e) {
    e.preventDefault();
    if (!waText.trim()) return;
    setParsing(true);
    try {
      const res = await api.parseWaText(waText, staffPin);
      const withIds = (res.drafts || []).map((d, idx) => ({
        ...d,
        _localId: `wa-${Date.now()}-${idx}`,
        source_label: 'Teks WA',
      }));
      setDrafts((prev) => [...withIds, ...prev]);
      onNotify(`${withIds.length} order WhatsApp terurai otomatis!`);
    } catch (err) {
      onNotify(err.message);
    } finally {
      setParsing(false);
    }
  }

  function buildOrderPayload(draft) {
    return {
      channel: draft.channel || 'WhatsApp',
      input_method: draft.input_method || 'paste_wa',
      receipt_ref: draft.receipt_ref || '',
      customer_name: draft.customer_name || 'Pelanggan',
      customer_phone: draft.customer_phone || '',
      notes: draft.notes || '',
      payment_method: draft.payment_method || 'Tunai',
      payment_status: 'lunas',
      order_status: 'selesai',
      discount: Number(draft.discount || 0),
      platform_fee: Number(draft.platform_fee || 0),
      transaction_date: draft.transaction_date || todayISO(),
      items: (draft.items || []).map((it) => ({
        menu_id: it.menu_id || null,
        menu_name: it.menu_name,
        variant: it.variant || '',
        qty: Number(it.qty || 1),
        unit_price: Number(it.unit_price || 0),
      })),
    };
  }

  async function handleSaveOne(draft) {
    setSavingId(draft._localId);
    try {
      await api.createOrder(buildOrderPayload(draft), staffPin);
      setDrafts((prev) => prev.filter((d) => d._localId !== draft._localId));
      onNotify('Transaksi masuk ke Rekapan Penjualan!');
      onSaved?.();
    } catch (err) {
      onNotify(err.message);
    } finally {
      setSavingId(null);
    }
  }

  async function handleSaveAll() {
    if (drafts.length === 0) return;
    setSavingId('ALL');
    try {
      const payloads = drafts.map(buildOrderPayload);
      const res = await api.createOrdersBatch(payloads, staffPin);
      setDrafts([]);
      setWaText('');
      onNotify(`${res.orders?.length || payloads.length} transaksi sekaligus tersimpan ke Rekapan!`);
      onSaved?.();
    } catch (err) {
      onNotify(err.message);
    } finally {
      setSavingId(null);
    }
  }

  return (
    <div className="container" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Intro Hero */}
      <div className="hero-card" style={{ marginBottom: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
          <Sparkles size={17} />
          <strong style={{ fontSize: '0.84rem', letterSpacing: '0.02em' }}>
            INPUT OTOMATIS ALEPASTA
          </strong>
        </div>
        <h2 style={{ fontSize: '1.38rem', lineHeight: 1.2 }}>
          Upload Screenshot Nota atau Tempel Teks Order WA
        </h2>
        <p style={{ margin: '6px 0 0', fontSize: '0.85rem', opacity: 0.94 }}>
          Cek preview hasil baca sebentar, lalu simpan — omzet, channel, metode bayar, dan menu terlaris langsung terekap otomatis.
        </p>
      </div>

      {/* Mode Switcher */}
      <div className="chip-wrap">
        <button
          type="button"
          className={`chip ${mode === 'image' ? 'active' : ''}`}
          onClick={() => setMode('image')}
        >
          <Camera size={15} /> 1. Upload / Foto Nota (AI)
        </button>
        <button
          type="button"
          className={`chip ${mode === 'text' ? 'active' : ''}`}
          onClick={() => setMode('text')}
        >
          <MessageSquareText size={15} /> 2. Paste Teks Order WA (Gratis & Instan)
        </button>
      </div>

      {mode === 'image' ? (
        <div className="card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
          {!aiReady && (
            <div
              style={{
                padding: 12,
                borderRadius: 12,
                background: 'var(--amber-soft)',
                border: '1px solid #f59e0b',
                color: '#78350f',
                fontSize: '0.82rem',
              }}
            >
              <strong>Gemini API Key belum dipasang di server (.env):</strong> fitur scan gambar akan aktif otomatis begitu <code>GEMINI_API_KEY</code> diisi (gratis di <strong>aistudio.google.com/apikey</strong>). Sementara itu, mode <strong>Paste Teks Order WA</strong> & <strong>Kasir Cepat</strong> sudah langsung bisa dipakai!
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            style={{ display: 'none' }}
            onChange={(e) => {
              processImageFiles(e.target.files);
              e.target.value = '';
            }}
          />

          <div
            className="dropzone"
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              processImageFiles(e.dataTransfer?.files);
            }}
          >
            <Upload size={28} color="var(--red)" />
            <div style={{ fontWeight: 800, color: 'var(--red)', fontSize: '0.98rem' }}>
              {parsing ? scanQueueStatus || 'Sedang membaca gambar nota...' : 'Klik untuk Pilih / Foto Nota (Bisa Banyak Sekaligus)'}
            </div>
            <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
              Mendukung screenshot order WA, GrabFood, struk kasir, atau foto nota kertas • Bisa langsung <strong>Ctrl+V</strong> tempel screenshot di sini!
            </div>
          </div>

          {imageThumbs.length > 0 && (
            <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingTop: 4 }}>
              {imageThumbs.map((img, i) => (
                <img
                  key={i}
                  src={img.url}
                  alt={img.name}
                  title={img.name}
                  style={{
                    width: 64,
                    height: 64,
                    objectFit: 'cover',
                    borderRadius: 10,
                    border: '1.5px solid var(--card-line)',
                    flexShrink: 0,
                  }}
                />
              ))}
            </div>
          )}
        </div>
      ) : (
        <form
          onSubmit={handleParseWaText}
          className="card"
          style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div>
              <strong style={{ fontSize: '0.95rem' }}>Tempel Chat Order WhatsApp</strong>
              <div style={{ fontSize: '0.76rem', color: 'var(--muted)' }}>
                Cocok untuk format order web Alepasta atau pesan WA biasa. Bisa tempel banyak pesan sekaligus (pisahkan baris baru atau <code>---</code>).
              </div>
            </div>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => setWaText(SAMPLE_WA_TEXT)}
            >
              <ClipboardPaste size={14} /> Isi Contoh Format Alepasta
            </button>
          </div>

          <textarea
            className="textarea"
            rows={5}
            placeholder="Tempel teks order WA di sini... Contoh: Halo ALEPASTA, saya mau order menu ini: 1. *Alfredo* [Lvl: Tidak Pedas] (1 Porsi) = 10k *Total Pesanan:* 10k"
            value={waText}
            onChange={(e) => setWaText(e.target.value)}
          />

          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
            {waText && (
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setWaText('')}>
                Bersihkan
              </button>
            )}
            <button type="submit" className="btn btn-primary" disabled={parsing || !waText.trim()}>
              <Sparkles size={16} />
              {parsing ? 'Mengurai...' : 'Baca & Buat Preview Rekapan'}
            </button>
          </div>
        </form>
      )}

      {/* Preview List */}
      {drafts.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <h3 style={{ fontSize: '1.15rem', color: 'var(--red)' }}>
              Preview Hasil Baca ({drafts.length} Transaksi)
            </h3>
            {drafts.length > 1 && (
              <button
                type="button"
                className="btn btn-green"
                disabled={savingId !== null}
                onClick={handleSaveAll}
              >
                <CheckCircle2 size={16} />
                {savingId === 'ALL' ? 'Menyimpan Semua...' : `Simpan Semua (${drafts.length}) ke Rekapan`}
              </button>
            )}
          </div>

          {drafts.map((draft, idx) => (
            <DraftCard
              key={draft._localId}
              draft={draft}
              index={idx}
              menus={menus}
              savingId={savingId}
              onChange={(updated) =>
                setDrafts((prev) => prev.map((d) => (d._localId === draft._localId ? updated : d)))
              }
              onRemove={() =>
                setDrafts((prev) => prev.filter((d) => d._localId !== draft._localId))
              }
              onSaveOne={() => handleSaveOne(draft)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
