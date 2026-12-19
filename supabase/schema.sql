-- Schema Database Supabase (PostgreSQL) untuk ALEPASTA (@alepasta.co)
-- Jalankan SQL ini di Supabase Dashboard -> SQL Editor -> New query -> Run

CREATE TABLE IF NOT EXISTS public.settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.menus (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  category TEXT NOT NULL DEFAULT 'Pasta',
  description TEXT NOT NULL DEFAULT '',
  price INTEGER NOT NULL DEFAULT 0,
  cost_price INTEGER NOT NULL DEFAULT 0,
  variants_json TEXT NOT NULL DEFAULT '[]',
  is_best_seller BOOLEAN NOT NULL DEFAULT FALSE,
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  stock INTEGER,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.orders (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_code TEXT UNIQUE NOT NULL,
  channel TEXT NOT NULL DEFAULT 'Booth' CHECK (channel IN ('Booth', 'WhatsApp', 'GrabFood')),
  input_method TEXT NOT NULL DEFAULT 'kasir' CHECK (input_method IN ('kasir', 'paste_wa', 'scan_nota')),
  receipt_ref TEXT NOT NULL DEFAULT '',
  customer_name TEXT NOT NULL DEFAULT 'Pelanggan Umum',
  customer_phone TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  payment_method TEXT NOT NULL DEFAULT 'Tunai' CHECK (payment_method IN ('Tunai', 'QRIS', 'Transfer', 'GrabFood')),
  payment_status TEXT NOT NULL DEFAULT 'lunas' CHECK (payment_status IN ('belum_bayar', 'lunas')),
  order_status TEXT NOT NULL DEFAULT 'selesai' CHECK (order_status IN ('selesai', 'dibatalkan')),
  subtotal INTEGER NOT NULL DEFAULT 0,
  discount INTEGER NOT NULL DEFAULT 0,
  platform_fee INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  total_hpp INTEGER NOT NULL DEFAULT 0,
  cash_received INTEGER NOT NULL DEFAULT 0,
  change_amount INTEGER NOT NULL DEFAULT 0,
  transaction_date DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.order_items (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id BIGINT NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  menu_id BIGINT REFERENCES public.menus(id) ON DELETE SET NULL,
  menu_name TEXT NOT NULL,
  variant TEXT NOT NULL DEFAULT '',
  unit_price INTEGER NOT NULL DEFAULT 0,
  unit_hpp INTEGER NOT NULL DEFAULT 0,
  qty INTEGER NOT NULL DEFAULT 1,
  line_total INTEGER NOT NULL DEFAULT 0,
  line_hpp INTEGER NOT NULL DEFAULT 0,
  item_note TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.finance_entries (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('pemasukan', 'pengeluaran')),
  category TEXT NOT NULL,
  amount INTEGER NOT NULL,
  description TEXT NOT NULL,
  payment_method TEXT NOT NULL DEFAULT 'Tunai',
  channel TEXT NOT NULL DEFAULT 'Booth',
  order_id BIGINT REFERENCES public.orders(id) ON DELETE CASCADE,
  is_auto BOOLEAN NOT NULL DEFAULT FALSE,
  entry_date DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_orders_tx_date ON public.orders(transaction_date DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_orders_channel ON public.orders(channel);
CREATE INDEX IF NOT EXISTS idx_orders_code ON public.orders(order_code);
CREATE INDEX IF NOT EXISTS idx_orders_receipt_ref ON public.orders(receipt_ref) WHERE receipt_ref <> '';
CREATE INDEX IF NOT EXISTS idx_order_items_order ON public.order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_order_items_menu ON public.order_items(menu_id);
CREATE INDEX IF NOT EXISTS idx_finance_date ON public.finance_entries(entry_date DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_finance_order ON public.finance_entries(order_id);

-- Aktifkan RLS agar key publik tidak bisa mengakses tabel langsung dari browser
-- Backend Express/Vercel menggunakan Secret Key di sisi server
ALTER TABLE public.settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.menus ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_entries ENABLE ROW LEVEL SECURITY;

-- Fungsi atomik untuk update stok menu (opsional jika stok diaktifkan)
CREATE OR REPLACE FUNCTION public.adjust_menu_stock(p_menu_id BIGINT, p_delta INTEGER)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_stock INTEGER;
BEGIN
  SELECT stock INTO v_stock FROM public.menus WHERE id = p_menu_id FOR UPDATE;
  IF NOT FOUND OR v_stock IS NULL THEN
    RETURN NULL;
  END IF;
  IF v_stock + p_delta < 0 THEN
    RAISE EXCEPTION 'Stok menu tidak mencukupi (tersisa %)', v_stock;
  END IF;
  UPDATE public.menus
  SET stock = v_stock + p_delta,
      updated_at = NOW()
  WHERE id = p_menu_id;
  RETURN v_stock + p_delta;
END;
$$;

REVOKE ALL ON FUNCTION public.adjust_menu_stock(BIGINT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.adjust_menu_stock(BIGINT, INTEGER) TO service_role;

-- Pengaturan awal ALEPASTA
INSERT INTO public.settings (key, value) VALUES
  ('store_name', 'ALEPASTA'),
  ('store_handle', '@alepasta.co'),
  ('tagline', 'Your Daily Homemade Pasta • Rekapan Penjualan'),
  ('whatsapp', '081390108787'),
  ('staff_pin', '8787'),
  ('auto_record_hpp', '1'),
  ('store_address', 'Madukara, Banjarnegara'),
  ('open_hours', '05.00 - 21.00')
ON CONFLICT (key) DO NOTHING;

-- Katalog menu awal sesuai postingan Instagram @alepasta.co (Desember 2026)
INSERT INTO public.menus (
  name, slug, category, description, price, cost_price, variants_json, is_best_seller, is_available, stock, sort_order
) VALUES
  ('Aglio E Olio', 'aglio-e-olio', 'Pasta', 'Pasta tumis minyak bawang putih gurih dengan taburan chili flakes.', 10000, 0, '["Tidak Pedas","Sedang","Pedas","Extra Pedas"]', FALSE, TRUE, NULL, 1),
  ('Alfredo', 'alfredo', 'Pasta', 'Pasta saus putih creamy dengan aroma bawang putih gurih.', 10000, 0, '["Tidak Pedas","Sedang","Pedas","Extra Pedas"]', FALSE, TRUE, NULL, 2),
  ('Bolognese', 'bolognese', 'Pasta', 'Pasta saus Bolognese gurih dengan daging cincang melimpah.', 10000, 0, '["Tidak Pedas","Sedang","Pedas","Extra Pedas"]', FALSE, TRUE, NULL, 3),
  ('Mac & Cheese', 'mac-and-cheese', 'Pasta', 'Makaroni lembut berbalut saus keju creamy favorit pelanggan.', 10000, 0, '["Tidak Pedas","Sedang","Pedas","Extra Pedas"]', TRUE, TRUE, NULL, 4),
  ('Spaghetti Chili Oil', 'spaghetti-chili-oil', 'Pasta', 'Spaghetti gurih pedas dengan racikan chili oil aromatik.', 10000, 0, '["Sedang","Pedas","Extra Pedas"]', FALSE, TRUE, NULL, 5),
  ('Macaroni Chili Oil', 'macaroni-chili-oil', 'Pasta', 'Makaroni kenyal gurih pedas dengan sensasi chili oil.', 10000, 0, '["Sedang","Pedas","Extra Pedas"]', FALSE, TRUE, NULL, 6),

  ('Alepasta Bowl', 'alepasta-bowl', 'Rice & Noodles', 'Nasi ayam krispi dengan lumuran saus homemade rahasia khas Alepasta.', 12000, 0, '["Tidak Pedas","Sedang","Pedas"]', FALSE, TRUE, NULL, 7),
  ('Bolognese Bowl', 'bolognese-bowl', 'Rice & Noodles', 'Nasi ayam krispi dengan siraman saus Bolognese.', 12000, 0, '["Tidak Pedas","Sedang","Pedas"]', FALSE, TRUE, NULL, 8),
  ('Curry Bowl', 'curry-bowl', 'Rice & Noodles', 'Nasi ayam krispi dengan siraman saus kari Jepang kental.', 12000, 0, '["Tidak Pedas","Sedang","Pedas"]', TRUE, TRUE, NULL, 9),
  ('Indomie Batagor', 'indomie-batagor', 'Rice & Noodles', 'Indomie gurih kenyal berpadu topping batagor renyah bumbu kacang/kuah spesial.', 12000, 0, '["Bumbu Kacang","Kuah Spesial"]', FALSE, TRUE, NULL, 10),
  ('Indomie Batagor (Double)', 'indomie-batagor-double', 'Rice & Noodles', 'Porsi dobel 2 keping Indomie dengan topping batagor melimpah.', 18000, 0, '["Bumbu Kacang","Kuah Spesial"]', FALSE, TRUE, NULL, 11),

  ('Snackz', 'snackz', 'Side Menu & Salad', 'Isian kentang goreng, sosis, nugget, dan saus spesial.', 10000, 0, '[]', FALSE, TRUE, NULL, 12),
  ('Chicken Wrap', 'chicken-wrap', 'Side Menu & Salad', 'Tortilla jumbo isian ayam krispi, selada, keju, dan saus Alepasta.', 12000, 0, '["Tidak Pedas","Pedas"]', FALSE, TRUE, NULL, 13),
  ('Egg Wrap', 'egg-wrap', 'Side Menu & Salad', 'Tortilla gulung dengan isian telur dadar gurih, sayuran segar, dan saus.', 12000, 0, '["Tidak Pedas","Pedas"]', FALSE, TRUE, NULL, 14),
  ('French Fries', 'french-fries', 'Side Menu & Salad', 'Kentang goreng renyah porsi puas dengan saus cocol.', 15000, 0, '[]', FALSE, TRUE, NULL, 15),
  ('Burger W/Fries', 'burger-with-fries', 'Side Menu & Salad', 'Burger ayam krispi dipadukan dengan kentang goreng renyah.', 15000, 0, '[]', FALSE, TRUE, NULL, 16),
  ('Combo', 'combo', 'Side Menu & Salad', 'Paket makaroni, ayam, dan kentang dengan saus homemade.', 15000, 0, '[]', FALSE, TRUE, NULL, 17),
  ('Simple Green Salad', 'simple-green-salad', 'Side Menu & Salad', 'Salad sayur segar dengan topping telur rebus dan dressing.', 15000, 0, '[]', FALSE, TRUE, NULL, 18),
  ('Caesar Salad', 'caesar-salad', 'Side Menu & Salad', 'Selada renyah dan roti panggang berbalut homemade Caesar dressing.', 15000, 0, '["1/2 Telur","Chicken"]', FALSE, TRUE, NULL, 19),

  ('Garlic Bolognese Toast', 'garlic-bolognese-toast', 'Toast & Snacks', 'Roti bakar mentega bawang putih wangi dengan olesan saus Bolognese.', 5000, 0, '[]', FALSE, TRUE, NULL, 20),
  ('Cheezy Choco Toast', 'cheezy-choco-toast', 'Toast & Snacks', 'Roti bakar renyah manis berisi cokelat crunchy dan keju.', 5000, 0, '[]', FALSE, TRUE, NULL, 21),
  ('Ayam Crispy', 'ayam-crispy', 'Toast & Snacks', 'Ayam crispy boneless renyah.', 6000, 0, '[]', FALSE, TRUE, NULL, 22),
  ('Sosis Sapi', 'sosis-sapi', 'Toast & Snacks', 'Sosis sapi gurih digoreng mekar.', 1000, 0, '[]', FALSE, TRUE, NULL, 23),
  ('Nugget', 'nugget', 'Toast & Snacks', 'Nugget ayam renyah seribuan.', 1000, 0, '[]', FALSE, TRUE, NULL, 24),
  ('Bintang', 'bintang', 'Toast & Snacks', 'Camilan olahan ikan/daging bentuk bintang goreng renyah.', 1000, 0, '[]', FALSE, TRUE, NULL, 25),
  ('Otak-Otak', 'otak-otak', 'Toast & Snacks', 'Otak-otak ikan gurih kenyal goreng hangat.', 1000, 0, '[]', FALSE, TRUE, NULL, 26),

  ('Teh', 'teh', 'Beverage', 'Es / hangat teh manis segar.', 3000, 0, '["Es","Hangat"]', FALSE, TRUE, NULL, 27),
  ('Pop Ice Milky', 'pop-ice-milky', 'Beverage', 'Minuman blended manis creamy aneka rasa.', 5000, 0, '["Cokelat","Permen Karet","Blueberry","Strawberry"]', FALSE, TRUE, NULL, 28),
  ('Blue Ocean Lemon', 'blue-ocean-lemon', 'Beverage', 'Sensasi asam manis lemon segar berwarna biru.', 7000, 0, '[]', FALSE, TRUE, NULL, 29),
  ('Lemon Tea', 'lemon-tea', 'Beverage', 'Teh lemon dengan takaran asam manis seimbang.', 7000, 0, '["Es","Hangat"]', FALSE, TRUE, NULL, 30),
  ('Matcha', 'matcha', 'Beverage', 'Teh hijau creamy dengan aroma matcha autentik.', 9000, 0, '["Es","Hangat"]', FALSE, TRUE, NULL, 31),
  ('Milo', 'milo', 'Beverage', 'Racikan cokelat Milo kental dan pekat.', 9000, 0, '["Es","Hangat"]', TRUE, TRUE, NULL, 32)
ON CONFLICT (slug) DO NOTHING;
