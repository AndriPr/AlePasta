import {
  VALID_CHANNELS,
  VALID_PAYMENT_METHODS,
  localDateString,
  matchMenuByName,
  parseMoneyValue,
} from '../utils.js';

function extractBase64Payload(imageDataUrl) {
  const str = String(imageDataUrl || '').trim();
  const match = str.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (match) {
    return { mimeType: match[1], base64: match[2] };
  }
  return { mimeType: 'image/jpeg', base64: str };
}

function buildScannerPrompt(menus) {
  const catalogList = menus
    .map((m) => `- ${m.name} (${m.category}, Rp ${m.price})`)
    .join('\n');

  return `Kamu adalah asisten akuntansi & kasir UMKM kuliner Indonesia "ALEPASTA" (@alepasta.co).
Tugasmu: baca gambar nota / screenshot order WhatsApp / screenshot GrabFood / struk kasir / foto nota tulis tangan di gambar ini dan ekstrak datanya menjadi JSON VALID SAJA (tanpa markdown).

Daftar menu resmi ALEPASTA:
${catalogList}

Aturan ekstraksi:
1. Jika gambar berisi lebih dari 1 transaksi/order yang jelas terpisah, kembalikan semuanya dalam array "orders". Biasanya 1 gambar = 1 order.
2. "channel": pilih salah satu dari "Booth", "WhatsApp", "GrabFood".
   - Screenshot aplikasi GrabFood / GrabMerchant -> "GrabFood"
   - Screenshot chat WhatsApp / format "Halo ALEPASTA, saya mau order..." -> "WhatsApp"
   - Nota kertas booth / struk tunai langsung -> "Booth"
3. "payment_method": pilih salah satu dari "Tunai", "QRIS", "Transfer", "GrabFood".
4. "transaction_date": format "YYYY-MM-DD" jika tanggal terlihat di nota/screenshot; jika tidak terlihat, kosongkan "".
5. "receipt_ref": kode order / ID transaksi (misal GF-xxx atau kode struk) jika terlihat, selain itu "".
6. "items": array berisi tiap menu yang dibeli:
   - "menu_name": cocokan sedekat mungkin dengan daftar menu resmi ALEPASTA jika cocok; jika tidak ada di daftar, tulis nama yang tertulis di nota.
   - "variant": level pedas / rasa / opsi jika tertulis (contoh: "Tidak Pedas", "Pedas", "Cokelat", "Es").
   - "qty": bilangan bulat >= 1.
   - "unit_price": harga satuan dalam Rupiah (angka penuh, misal 10k = 10000).
   - "line_total": subtotal item = qty * unit_price.
7. "discount": potongan harga/promo dalam Rupiah (angka >= 0).
8. "platform_fee": biaya komisi/potongan platform GrabFood jika terlihat di nota merchant (angka >= 0, default 0).
9. "total": total tagihan/penjualan akhir dalam Rupiah (angka bulat).
10. "confidence_note": catatan singkat jika ada tulisan yang kurang jelas/buram, atau "" jika jelas.

Kembalikan JSON dengan format PERSIS ini:
{
  "orders": [
    {
      "channel": "WhatsApp",
      "transaction_date": "",
      "receipt_ref": "",
      "customer_name": "",
      "payment_method": "Tunai",
      "discount": 0,
      "platform_fee": 0,
      "total": 0,
      "notes": "",
      "confidence_note": "",
      "items": [
        {
          "menu_name": "",
          "variant": "",
          "qty": 1,
          "unit_price": 0,
          "line_total": 0
        }
      ]
    }
  ]
}`;
}

function normalizeVisionOrder(rawOrder, menus) {
  const channel = VALID_CHANNELS.includes(rawOrder?.channel) ? rawOrder.channel : 'Booth';
  const defaultPay = channel === 'GrabFood' ? 'GrabFood' : 'Tunai';
  const paymentMethod = VALID_PAYMENT_METHODS.includes(rawOrder?.payment_method)
    ? rawOrder.payment_method
    : defaultPay;

  const txDate = /^\d{4}-\d{2}-\d{2}$/.test(String(rawOrder?.transaction_date || '').trim())
    ? String(rawOrder.transaction_date).trim()
    : localDateString();

  const rawItems = Array.isArray(rawOrder?.items) ? rawOrder.items : [];
  const items = rawItems
    .map((it) => {
      const cleanName = String(it?.menu_name || '').trim();
      if (!cleanName) return null;
      const matched = matchMenuByName(cleanName, menus);
      const qty = Math.max(1, Math.round(Number(it?.qty) || 1));
      let unitPrice = parseMoneyValue(it?.unit_price);
      let lineTotal = parseMoneyValue(it?.line_total);

      if (lineTotal <= 0 && unitPrice > 0) lineTotal = unitPrice * qty;
      if (unitPrice <= 0 && lineTotal > 0) unitPrice = Math.round(lineTotal / qty);
      if (unitPrice <= 0 && matched) {
        unitPrice = Number(matched.price || 0);
        lineTotal = unitPrice * qty;
      }

      return {
        menu_id: matched ? matched.id : null,
        menu_name: matched ? matched.name : cleanName,
        extracted_name: cleanName,
        matched_catalog: Boolean(matched),
        variant: String(it?.variant || '')
          .replace(/^(?:lvl|level|rasa|varian|opsi)\s*:\s*/i, '')
          .trim(),
        qty,
        unit_price: unitPrice,
        line_total: lineTotal,
        item_note: '',
      };
    })
    .filter(Boolean);

  const subtotal = items.reduce((s, it) => s + Number(it.line_total || 0), 0);
  const discount = parseMoneyValue(rawOrder?.discount);
  const platformFee = parseMoneyValue(rawOrder?.platform_fee);
  const parsedTotal = parseMoneyValue(rawOrder?.total);
  const total = parsedTotal > 0 ? parsedTotal : Math.max(0, subtotal - discount);

  return {
    channel,
    input_method: 'scan_nota',
    transaction_date: txDate,
    receipt_ref: String(rawOrder?.receipt_ref || '').trim(),
    customer_name:
      String(rawOrder?.customer_name || '').trim() ||
      (channel === 'GrabFood' ? 'Order GrabFood' : channel === 'WhatsApp' ? 'Order WhatsApp' : 'Pelanggan Booth'),
    customer_phone: '',
    payment_method: paymentMethod,
    discount,
    platform_fee: platformFee,
    subtotal: subtotal || total,
    total,
    notes: String(rawOrder?.notes || '').trim(),
    confidence_note: String(rawOrder?.confidence_note || '').trim(),
    items,
  };
}

/** Scan a receipt / screenshot image using Google Gemini Vision API. */
export async function scanReceiptImageWithGemini({ imageDataUrl, menus = [] }) {
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw Object.assign(
      new Error(
        'GEMINI_API_KEY belum diisi di file .env server. Dapatkan gratis di aistudio.google.com/apikey atau gunakan fitur Paste Teks WA terlebih dahulu.'
      ),
      { status: 503, code: 'GEMINI_NOT_CONFIGURED' }
    );
  }

  const { mimeType, base64 } = extractBase64Payload(imageDataUrl);
  if (!base64 || base64.length < 32) {
    throw Object.assign(new Error('File gambar nota tidak valid atau kosong.'), { status: 400 });
  }

  const model = String(process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [
            { text: buildScannerPrompt(menus) },
            { inlineData: { mimeType, data: base64 } },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
      },
    }),
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const errMsg = payload?.error?.message || `Gemini API error HTTP ${response.status}`;
    throw Object.assign(new Error(`Gagal membaca gambar nota via Gemini: ${errMsg}`), {
      status: response.status === 429 ? 429 : 502,
      code: 'GEMINI_API_ERROR',
    });
  }

  const rawText = payload?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  let parsed;
  try {
    const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    parsed = JSON.parse(cleaned);
  } catch {
    throw Object.assign(new Error('Respon AI tidak valid JSON saat membaca nota. Coba foto ulang lebih jelas.'), {
      status: 422,
    });
  }

  const rawOrders = Array.isArray(parsed?.orders)
    ? parsed.orders
    : parsed && typeof parsed === 'object'
      ? [parsed]
      : [];

  const drafts = rawOrders
    .map((o) => normalizeVisionOrder(o, menus))
    .filter((d) => d.items.length > 0 || d.total > 0);

  if (drafts.length === 0) {
    throw Object.assign(
      new Error('Tidak ada item atau nominal penjualan yang terbaca di gambar tersebut.'),
      { status: 422 }
    );
  }

  return drafts;
}
