# ALEPASTA — Rekapan Penjualan, Upload Nota AI & Kasir PWA (Supabase)

Aplikasi web & PWA pencatatan dan rekapan penjualan untuk **ALEPASTA (`@alepasta.co`)** — Madukara, Banjarnegara, terhubung ke database **Supabase PostgreSQL** (dengan fallback SQLite lokal untuk pengujian) dan opsional **Google Gemini Vision AI** untuk pembacaan screenshot/foto nota otomatis.

## Fitur Utama
1. **Upload Screenshot / Foto Nota (AI Vision)**: Scan screenshot order GrabFood, screenshot chat WhatsApp, atau foto nota kertas -> preview otomatis -> cek duplikat -> simpan ke rekapan.
2. **Copy-Paste Teks Order WhatsApp (Instan & Gratis)**: Tempel pesan order format `alepasta.store` (satu atau banyak pesan sekaligus) -> langsung terurai menjadi item, level pedas, qty, harga, dan total tanpa biaya API.
3. **Kasir Cepat**: Input order langsung per menu/varian dari HP saat jualan di booth.
4. **Dashboard Rekapan Penjualan & Keuangan**: Ringkasan omzet, porsi terjual, pecahan per metode bayar (**Tunai / QRIS / Transfer / GrabFood**) & channel (**Booth / WhatsApp / GrabFood**), menu terlaris, catatan pengeluaran bahan, rekap tutup kasir siap kirim ke WA, dan Export CSV/Excel.

## Setup Cepat
1. Salin `.env.example` menjadi `.env`, isi `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, dan `GEMINI_API_KEY`.
2. Jalankan SQL pada [supabase/schema.sql](supabase/schema.sql) di **SQL Editor** Supabase.
3. Jalankan aplikasi:
   ```bash
   npm install
   npm run build
   npm start
   ```
4. Buka `http://localhost:3000` (PIN awal: `8787`, dapat diubah di tab **Kelola**).

## Deploy ke Vercel
Project ini sudah dilengkapi [api/index.js](api/index.js) dan [vercel.json](vercel.json):
1. Import repository GitHub ini di [Vercel Dashboard](https://vercel.com/new).
2. Pada menu **Environment Variables**, tambahkan:
   - `SUPABASE_URL`
   - `SUPABASE_SECRET_KEY`
   - `GEMINI_API_KEY`
   - `GEMINI_MODEL` (`gemini-3.5-flash-lite`)
3. Klik **Deploy** — aplikasi langsung aktif dan bisa di-install sebagai PWA di HP.
