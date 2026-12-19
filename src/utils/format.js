export function formatRp(amount) {
  const num = Math.round(Number(amount) || 0);
  return 'Rp ' + num.toLocaleString('id-ID');
}

export function todayISO() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function daysAgoISO(days) {
  const d = new Date();
  d.setDate(d.getDate() - days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function monthStartISO() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}-01`;
}

export function formatShortDate(isoDate) {
  if (!isoDate) return '-';
  const parts = String(isoDate).slice(0, 10).split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}`;
}

export function formatDateTime(str) {
  if (!str) return '-';
  const normalized = str.includes('T') ? str : str.replace(' ', 'T');
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return str;
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function normalizeWaPhone(raw) {
  let digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) digits = '62' + digits.slice(1);
  else if (digits.startsWith('8')) digits = '62' + digits;
  return digits;
}

/** Compress an uploaded receipt File/Blob to a <=1400px JPEG Data URL for fast AI upload. */
export async function compressImageToDataUrl(file, maxDim = 1400) {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gagal membaca file gambar'));
      el.src = objectUrl;
    });

    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, width, height);
    return canvas.toDataURL('image/jpeg', 0.86);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/** Build a ready-to-send WhatsApp closing recap message for the owner. */
export function buildClosingRecapText({ report, settings, fromDate, toDate }) {
  const s = report?.summary || {};
  const storeName = settings?.store_name || 'ALEPASTA';
  const periodLabel =
    fromDate && toDate
      ? fromDate === toDate
        ? fromDate
        : `${fromDate} s/d ${toDate}`
      : 'Semua Waktu';

  const lines = [
    `*REKAPAN PENJUALAN ${storeName}*`,
    `Periode: ${periodLabel}`,
    `Transaksi Lunas: ${s.paid_orders_count || 0} order (${s.total_porsi_terjual || 0} porsi)`,
    `Omzet Kotor: *${formatRp(s.total_omzet_kotor || 0)}*`,
  ];
  if (s.total_platform_fee > 0) {
    lines.push(`Potongan Platform: -${formatRp(s.total_platform_fee)}`);
  }
  lines.push(`Pemasukan Bersih: *${formatRp(s.total_pemasukan || 0)}*`);
  lines.push(`Pengeluaran Operasional: ${formatRp(s.total_pengeluaran_operasional || 0)}`);
  lines.push(`Saldo / Laba Bersih: *${formatRp(s.laba_bersih || 0)}*`);

  if (report?.by_channel?.length) {
    lines.push('', '*Per Channel:*');
    for (const c of report.by_channel) {
      lines.push(`• ${c.channel}: ${c.count}x = ${formatRp(c.net)}`);
    }
  }

  if (report?.by_payment?.length) {
    lines.push('', '*Per Metode Bayar:*');
    for (const p of report.by_payment) {
      lines.push(`• ${p.payment_method}: ${p.count}x = ${formatRp(p.total)}`);
    }
  }

  if (report?.top_menus?.length) {
    lines.push('', '*Menu Terlaris:*');
    for (const m of report.top_menus.slice(0, 5)) {
      lines.push(`• ${m.menu_name} (${m.total_qty}x) = ${formatRp(m.total_omzet)}`);
    }
  }

  return lines.join('\n');
}

export const CHANNEL_META = {
  Booth: { label: 'Booth', badge: 'badge-red' },
  WhatsApp: { label: 'WhatsApp', badge: 'badge-green' },
  GrabFood: { label: 'GrabFood', badge: 'badge-amber' },
};

export const INPUT_METHOD_LABELS = {
  kasir: 'Kasir Cepat',
  paste_wa: 'Paste Teks WA',
  scan_nota: 'Scan Nota AI',
};
