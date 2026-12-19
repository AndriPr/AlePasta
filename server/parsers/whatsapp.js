import { localDateString, matchMenuByName, parseMoneyValue } from '../utils.js';

/**
 * Split bulk WhatsApp text into individual order blocks when multiple orders
 * are pasted at once (e.g., repeated "Halo ALEPASTA..." greetings or "---").
 */
export function splitWhatsAppOrderBlocks(rawText) {
  const text = String(rawText || '').replace(/\r\n/g, '\n').trim();
  if (!text) return [];

  // Split on explicit separator lines first
  if (/^\s*[-=]{3,}\s*$/m.test(text)) {
    return text
      .split(/^\s*[-=]{3,}\s*$/m)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  // Split before repeated greetings like "Halo ALEPASTA..."
  const greetingStarts = [...text.matchAll(/(?:^|\n|\s)(?=Halo\s+ALEPASTA\b)/gi)]
    .map((m) => m.index + (m[0].length === 1 ? 1 : 0))
    .filter((idx) => idx > 0);

  if (greetingStarts.length > 0) {
    const blocks = [];
    let prev = 0;
    for (const idx of greetingStarts) {
      const part = text.slice(prev, idx).trim();
      if (part) blocks.push(part);
      prev = idx;
    }
    const last = text.slice(prev).trim();
    if (last) blocks.push(last);
    return blocks;
  }

  return [text];
}

function buildParsedItem(rawName, rawVariant, qty, lineTotalRaw, menus) {
  const cleanName = String(rawName || '')
    .replace(/[*_`~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const matched = matchMenuByName(cleanName, menus);
  const safeQty = Math.max(1, Math.round(Number(qty) || 1));

  let lineTotal = parseMoneyValue(lineTotalRaw);
  let unitPrice = 0;

  if (lineTotal > 0) {
    unitPrice = Math.round(lineTotal / safeQty);
  } else if (matched) {
    unitPrice = Number(matched.price || 0);
    lineTotal = unitPrice * safeQty;
  }

  return {
    menu_id: matched ? matched.id : null,
    menu_name: matched ? matched.name : cleanName,
    extracted_name: cleanName,
    matched_catalog: Boolean(matched),
    variant: String(rawVariant || '').replace(/[\[\]]/g, '').trim(),
    qty: safeQty,
    unit_price: unitPrice,
    line_total: lineTotal,
    item_note: '',
  };
}

/**
 * Parse one WhatsApp order block (supporting alepasta.store template and casual WA lines).
 */
export function parseSingleWhatsAppOrder(blockText, menus = []) {
  const raw = String(blockText || '').replace(/\s+/g, ' ').trim();
  const items = [];

  // 1. Primary pattern: alepasta.store format
  // Example: 1. *Alfredo* [Lvl: Tidak Pedas] (1 Porsi) = 10k
  const storeRegex =
    /(?:^|\s)\d+\.\s*\*?([^*\n[\]()=]+?)\*?\s*(?:\[([^\]]+)\])?\s*(?:\((\d+)\s*(?:porsi|pcs|x|cup|gelas|box|buah)?\))?\s*(?:=\s*([^\s*]+))?(?=\s+\d+\.|\s*\*?Total\b|\s*Catatan\b|\s*Mohon\b|$)/gi;

  for (const match of raw.matchAll(storeRegex)) {
    const [, namePart, bracketPart, qtyPart, pricePart] = match;
    const cleanedName = String(namePart || '').trim();
    if (!cleanedName) continue;

    // Clean "Lvl: Tidak Pedas" -> "Tidak Pedas"
    const variant = String(bracketPart || '')
      .replace(/^(?:lvl|level|rasa|varian|opsi)\s*:\s*/i, '')
      .trim();

    items.push(buildParsedItem(cleanedName, variant, qtyPart || 1, pricePart || 0, menus));
  }

  // 2. Fallback line-by-line parser for casual WA orders (e.g., "2x Mac & Cheese pedas 20k")
  if (items.length === 0) {
    const lines = String(blockText || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    for (const line of lines) {
      if (/^(halo|total|nama|alamat|metode|pembayaran|catatan|mohon|terima kasih)/i.test(line)) {
        continue;
      }
      const lineMatch = line.match(
        /^(?:\d+[.)]\s*)?(?:(\d+)\s*[xX]\s*)?(.+?)(?:\s*(?:=|-|:)\s*(Rp?\s*[\d.,]+\s*(?:k|rb)?))?$/i
      );
      if (!lineMatch) continue;
      let [, qtyStr, nameBody, priceStr] = lineMatch;
      let qty = Number(qtyStr || 0);
      if (!qty) {
        const tailQty = nameBody.match(/\s+(\d+)\s*(?:porsi|pcs|x)?$/i);
        if (tailQty) {
          qty = Number(tailQty[1]);
          nameBody = nameBody.slice(0, tailQty.index).trim();
        } else {
          qty = 1;
        }
      }
      const matched = matchMenuByName(nameBody, menus);
      if (matched || priceStr) {
        items.push(buildParsedItem(nameBody, '', qty, priceStr || 0, menus));
      }
    }
  }

  const totalMatch = raw.match(/\*?Total(?:\s+Pesanan|\s+Bayar)?\s*:\*?\s*([^\s*]+)/i);
  const statedTotal = totalMatch ? parseMoneyValue(totalMatch[1]) : 0;

  const nameMatch = String(blockText || '').match(/(?:Nama|Pemesan)\s*:\s*([^\n\r]+)/i);
  const phoneMatch = String(blockText || '').match(/(?:No\.?\s*WA|HP|Telp)\s*:\s*([0-9+\-\s]{8,16})/i);
  const noteMatch = String(blockText || '').match(/(?:Catatan|Note)\s*:\s*([^\n\r]+)/i);

  let paymentMethod = 'Tunai';
  if (/qris/i.test(raw)) paymentMethod = 'QRIS';
  else if (/transfer|tf\b|bca|bri|mandiri|seabank|dana|gopay|ovo/i.test(raw)) {
    paymentMethod = 'Transfer';
  }

  const computedSubtotal = items.reduce((sum, it) => sum + Number(it.line_total || 0), 0);
  const total = computedSubtotal > 0 ? computedSubtotal : statedTotal;

  return {
    channel: 'WhatsApp',
    input_method: 'paste_wa',
    transaction_date: localDateString(),
    receipt_ref: '',
    customer_name: nameMatch ? nameMatch[1].trim() : 'Order WhatsApp',
    customer_phone: phoneMatch ? phoneMatch[1].trim() : '',
    payment_method: paymentMethod,
    discount: 0,
    platform_fee: 0,
    subtotal: computedSubtotal || statedTotal,
    total,
    stated_total: statedTotal,
    notes: noteMatch ? noteMatch[1].trim() : '',
    raw_text: String(blockText || '').trim(),
    items,
  };
}

/** Parse one or many WhatsApp order messages into preview drafts. */
export function parseWhatsAppOrdersBatch(rawText, menus = []) {
  const blocks = splitWhatsAppOrderBlocks(rawText);
  return blocks
    .map((block) => parseSingleWhatsAppOrder(block, menus))
    .filter((draft) => draft.items.length > 0 || draft.total > 0);
}
