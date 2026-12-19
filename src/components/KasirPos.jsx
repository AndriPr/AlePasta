import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  CheckCircle2,
  Minus,
  Plus,
  Search,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../utils/api.js';
import { formatRp, todayISO } from '../utils/format.js';
import ReceiptModal from './ReceiptModal.jsx';

export default function KasirPos({
  menus,
  settings,
  staffPin,
  onOrderCreated,
  onNotify,
}) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('Semua');
  const [cart, setCart] = useState([]);
  const [variantModalMenu, setVariantModalMenu] = useState(null);

  const [channel, setChannel] = useState('Booth');
  const [paymentMethod, setPaymentMethod] = useState('Tunai');
  const [transactionDate, setTransactionDate] = useState(todayISO());
  const [customerName, setCustomerName] = useState('');
  const [discount, setDiscount] = useState('');
  const [platformFee, setPlatformFee] = useState('');
  const [cashReceived, setCashReceived] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [receiptOrder, setReceiptOrder] = useState(null);
  const cartRef = useRef(null);

  const totalQty = useMemo(
    () => cart.reduce((acc, it) => acc + it.qty, 0),
    [cart]
  );

  const categories = useMemo(() => {
    const set = new Set(menus.map((m) => m.category).filter(Boolean));
    return ['Semua', ...set];
  }, [menus]);

  const filteredMenus = useMemo(() => {
    const q = search.trim().toLowerCase();
    return menus.filter((m) => {
      const catOk = category === 'Semua' || m.category === category;
      const qOk = !q || m.name.toLowerCase().includes(q);
      return catOk && qOk;
    });
  }, [menus, search, category]);

  const subtotal = useMemo(
    () => cart.reduce((acc, it) => acc + it.price * it.qty, 0),
    [cart]
  );
  const discNum = Math.min(subtotal, Math.max(0, Math.round(Number(discount) || 0)));
  const feeNum = Math.max(0, Math.round(Number(platformFee) || 0));
  const total = Math.max(0, subtotal - discNum);
  const net = Math.max(0, total - feeNum);
  const cashNum = Number(cashReceived) || 0;
  const change = paymentMethod === 'Tunai' && cashNum >= total ? cashNum - total : 0;

  function addItem(menu, variant = '') {
    if (!menu.is_available) {
      onNotify(`"${menu.name}" sedang ditandai habis.`);
      return;
    }
    const key = `${menu.id}::${variant}`;
    setCart((prev) => {
      const idx = prev.findIndex((x) => x.key === key);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], qty: next[idx].qty + 1 };
        return next;
      }
      return [
        ...prev,
        {
          key,
          menu_id: menu.id,
          name: menu.name,
          price: menu.price,
          variant,
          qty: 1,
        },
      ];
    });
  }

  function handleMenuClick(menu) {
    if (menu.stock !== null && menu.stock <= 0) {
      onNotify(`Stok "${menu.name}" habis.`);
      return;
    }
    if (menu.variants && menu.variants.length > 0) {
      setVariantModalMenu(menu);
    } else {
      addItem(menu, '');
    }
  }

  function updateQty(key, delta) {
    setCart((prev) =>
      prev
        .map((it) => (it.key === key ? { ...it, qty: it.qty + delta } : it))
        .filter((it) => it.qty > 0)
    );
  }

  async function handleSubmitSale(e) {
    e.preventDefault();
    if (cart.length === 0) {
      onNotify('Pilih minimal 1 menu dulu.');
      return;
    }
    setSaving(true);
    try {
      const res = await api.createOrder(
        {
          channel,
          input_method: 'kasir',
          customer_name: customerName.trim() || (channel === 'Booth' ? 'Pelanggan Booth' : `Order ${channel}`),
          payment_method: paymentMethod,
          payment_status: 'lunas',
          order_status: 'selesai',
          discount: discNum,
          platform_fee: feeNum,
          cash_received: paymentMethod === 'Tunai' ? cashNum || total : total,
          transaction_date: transactionDate || todayISO(),
          notes: notes.trim(),
          items: cart.map((it) => ({
            menu_id: it.menu_id,
            menu_name: it.name,
            variant: it.variant,
            qty: it.qty,
            unit_price: it.price,
          })),
        },
        staffPin
      );
      setCart([]);
      setCustomerName('');
      setDiscount('');
      setPlatformFee('');
      setCashReceived('');
      setNotes('');
      setReceiptOrder(res.order);
      onNotify(`Penjualan #${res.order.order_code} masuk rekapan!`);
      onOrderCreated?.();
    } catch (err) {
      onNotify(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="container">
      <div style={{ marginBottom: 14 }}>
        <h2 style={{ fontSize: '1.32rem', color: 'var(--red)' }}>Kasir Cepat ALEPASTA</h2>
        <div style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>
          Tap menu untuk catat transaksi booth / WA / GrabFood secara langsung ke rekapan.
        </div>
      </div>

      <div className="pos-layout">
        {/* Left: Menu Picker */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
          <div style={{ position: 'relative' }}>
            <Search
              size={18}
              style={{
                position: 'absolute',
                left: 12,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--muted)',
              }}
            />
            <input
              type="search"
              className="input"
              style={{ paddingLeft: 38 }}
              placeholder="Cari menu pasta, bowl, toast, minuman..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="chip-row">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                className={`chip ${category === cat ? 'active' : ''}`}
                onClick={() => setCategory(cat)}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="menu-grid">
            {filteredMenus.map((menu) => (
              <button
                key={menu.id}
                type="button"
                onClick={() => handleMenuClick(menu)}
                className="card"
                style={{
                  padding: '10px 11px',
                  textAlign: 'left',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: 6,
                  opacity: menu.is_available ? 1 : 0.55,
                  background: '#fff',
                  minWidth: 0,
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 4, alignItems: 'flex-start' }}>
                    <span style={{ fontSize: '0.67rem', fontWeight: 700, color: 'var(--muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {menu.category}
                    </span>
                    {menu.is_best_seller && (
                      <span className="badge badge-amber" style={{ fontSize: '0.6rem', padding: '1px 5px', flexShrink: 0 }}>
                        Best
                      </span>
                    )}
                  </div>
                  <div style={{ fontWeight: 800, fontSize: '0.88rem', marginTop: 2, overflowWrap: 'anywhere' }}>{menu.name}</div>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                  <strong style={{ color: 'var(--red)', fontSize: '0.88rem' }}>{formatRp(menu.price)}</strong>
                  {menu.variants?.length > 0 && (
                    <span style={{ fontSize: '0.66rem', color: 'var(--muted)', whiteSpace: 'nowrap' }}>
                      {menu.variants.length} opsi
                    </span>
                  )}
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Right: Cart & Payment */}
        <form ref={cartRef} onSubmit={handleSubmitSale} className="card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ fontSize: '1.1rem', display: 'flex', alignItems: 'center', gap: 6 }}>
              <ShoppingBag size={18} color="var(--red)" /> Keranjang Kasir
            </h3>
            {cart.length > 0 && (
              <button type="button" className="btn btn-danger btn-sm" onClick={() => setCart([])}>
                <Trash2 size={14} /> Kosongkan
              </button>
            )}
          </div>

          {cart.length === 0 ? (
            <div
              style={{
                padding: 20,
                borderRadius: 12,
                background: 'var(--cream)',
                border: '1px dashed var(--border)',
                textAlign: 'center',
                fontSize: '0.84rem',
                color: 'var(--muted)',
              }}
            >
              Tap menu di sebelah kiri untuk mulai mencatat transaksi.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 250, overflowY: 'auto' }}>
              {cart.map((it) => (
                <div
                  key={it.key}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 8,
                    padding: 8,
                    borderRadius: 10,
                    background: 'var(--cream)',
                    border: '1px solid var(--border)',
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: '0.86rem' }}>{it.name}</div>
                    {it.variant && (
                      <div style={{ fontSize: '0.72rem', color: 'var(--muted)' }}>{it.variant}</div>
                    )}
                    <div style={{ fontSize: '0.76rem', color: 'var(--red)', fontWeight: 700 }}>
                      {formatRp(it.price * it.qty)}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      style={{ padding: '4px 8px' }}
                      onClick={() => updateQty(it.key, -1)}
                    >
                      <Minus size={13} />
                    </button>
                    <strong style={{ minWidth: 20, textAlign: 'center' }}>{it.qty}</strong>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      style={{ padding: '4px 8px' }}
                      onClick={() => updateQty(it.key, 1)}
                    >
                      <Plus size={13} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="form-grid-2">
            <div>
              <label className="label">Channel</label>
              <select
                className="select"
                value={channel}
                onChange={(e) => {
                  const val = e.target.value;
                  setChannel(val);
                  if (val === 'GrabFood') setPaymentMethod('GrabFood');
                  else if (paymentMethod === 'GrabFood') setPaymentMethod('Tunai');
                }}
              >
                <option value="Booth">Booth</option>
                <option value="WhatsApp">WhatsApp</option>
                <option value="GrabFood">GrabFood</option>
              </select>
            </div>
            <div>
              <label className="label">Metode Bayar</label>
              <select
                className="select"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
              >
                <option value="Tunai">Tunai</option>
                <option value="QRIS">QRIS</option>
                <option value="Transfer">Transfer</option>
                <option value="GrabFood">GrabFood</option>
              </select>
            </div>
          </div>

          <div className="form-grid-2">
            <div>
              <label className="label">Tanggal Transaksi</label>
              <input
                type="date"
                className="input"
                value={transactionDate}
                onChange={(e) => setTransactionDate(e.target.value)}
              />
            </div>
            <div>
              <label className="label">Nama Pelanggan (Opsional)</label>
              <input
                className="input"
                placeholder="Pelanggan Booth"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
              />
            </div>
          </div>

          <div className="form-grid-2">
            <div>
              <label className="label">Diskon (Rp)</label>
              <input
                type="number"
                min="0"
                className="input"
                placeholder="0"
                value={discount}
                onChange={(e) => setDiscount(e.target.value)}
              />
            </div>
            <div>
              <label className="label">Potongan Platform (Rp)</label>
              <input
                type="number"
                min="0"
                className="input"
                placeholder="0"
                value={platformFee}
                onChange={(e) => setPlatformFee(e.target.value)}
              />
            </div>
          </div>

          {paymentMethod === 'Tunai' && total > 0 && (
            <div>
              <label className="label">Uang Diterima (Rp)</label>
              <input
                type="number"
                min="0"
                className="input"
                placeholder={String(total)}
                value={cashReceived}
                onChange={(e) => setCashReceived(e.target.value)}
              />
              {cashNum >= total && cashNum > 0 && (
                <div style={{ fontSize: '0.82rem', color: 'var(--green)', fontWeight: 700, marginTop: 4 }}>
                  Kembalian: {formatRp(change)}
                </div>
              )}
            </div>
          )}

          <div
            style={{
              padding: 12,
              borderRadius: 12,
              background: 'var(--cream)',
              border: '1px solid var(--border)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <div>
              <div style={{ fontSize: '0.76rem', color: 'var(--muted)' }}>Total Penjualan</div>
              {feeNum > 0 && (
                <div style={{ fontSize: '0.74rem', color: 'var(--green)', fontWeight: 700 }}>
                  Terima Bersih: {formatRp(net)}
                </div>
              )}
            </div>
            <strong style={{ fontSize: '1.3rem', color: 'var(--red)' }}>{formatRp(total)}</strong>
          </div>

          <button type="submit" className="btn btn-primary" disabled={saving || cart.length === 0}>
            <CheckCircle2 size={17} />
            {saving ? 'Menyimpan...' : 'Simpan ke Rekapan'}
          </button>
        </form>
      </div>

      {/* Variant Picker Modal */}
      {variantModalMenu && (
        <div className="modal-backdrop" onClick={() => setVariantModalMenu(null)}>
          <div className="modal-sheet" style={{ maxWidth: 420 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div>
                <h3 style={{ fontSize: '1.1rem', color: 'var(--red)' }}>{variantModalMenu.name}</h3>
                <div style={{ fontSize: '0.82rem', color: 'var(--muted)' }}>
                  Pilih Level / Varian • {formatRp(variantModalMenu.price)}
                </div>
              </div>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setVariantModalMenu(null)}>
                <X size={16} />
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {variantModalMenu.variants.map((v) => (
                <button
                  key={v}
                  type="button"
                  className="btn btn-outline"
                  style={{ justifyContent: 'space-between' }}
                  onClick={() => {
                    addItem(variantModalMenu, v);
                    setVariantModalMenu(null);
                  }}
                >
                  <span>{v}</span>
                  <strong style={{ color: 'var(--red)' }}>+ Tambah</strong>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <ReceiptModal
        order={receiptOrder}
        settings={settings}
        onClose={() => setReceiptOrder(null)}
        onNotify={onNotify}
      />

      {cart.length > 0 && (
        <button
          type="button"
          className="floating-cart-bar no-print"
          onClick={() => cartRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
        >
          <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, fontSize: '0.88rem' }}>
            <ShoppingBag size={17} /> {totalQty} item • {formatRp(total)}
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.8rem', fontWeight: 700, background: 'rgba(255,255,255,0.2)', padding: '4px 10px', borderRadius: 999 }}>
            Keranjang <ArrowDown size={14} />
          </span>
        </button>
      )}
    </div>
  );
}
