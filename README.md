# Bakso Lintang — Inventory Forecasting, Smart Purchasing & Data Science

Repositori terpadu (**Web Aplikasi Next.js** + **Riset Data Science**) untuk manajemen operasional, peramalan permintaan (*demand forecasting*), pengelolaan stok & resep BOM (*Bill of Materials*), serta rekomendasi belanja otomatis (**Smart Belanja**) pada **Warung Bakso Lintang (Ketintang, Surabaya)**.

---

## 1. Ringkasan Fitur Aplikasi Web (Next.js)
- **Beranda Analitik**: Ringkasan penjualan aktual (filter `1 Hari Terakhir`, `Pilih Tanggal (Per Hari)`, `7 Hari Terakhir`, `1 Bulan Terakhir`, `Semua Periode`, `Rentang Tanggal`, kategori menu, saluran penjualan, & metode pembayaran), grafik omzet adaptif (otomatis menampilkan Top 8 Menu saat mode 1 hari), jam puncak kunjungan, dan ringkasan AI.
- **Data Penjualan**: Unggah laporan CSV penjualan kasir APOS, validasi & normalisasi otomatis, riwayat unggahan, serta detail & edit per baris transaksi.
- **Proyeksi Demand (SARIMAX)**: Peramalan permintaan **1–7 hari ke depan** menggunakan spesifikasi tunggal parsimonious **`SARIMAX(1,0,1)(0,0,0)[7]`** dengan 7 variabel eksogen kalender (**6 dummy hari** dengan Jumat sebagai referensi + **`is_holiday`** Hari Libur Nasional Indonesia) untuk **25 menu rutin utama** (*Smooth/Erratic*), sementara **44 menu *Intermittent/Lumpy*** dikelola lewat kebijakan operasional (*Made-to-Order / Stok Minimum*).
- **Radar Tren & Ringkasan AI**: Pemantauan fluktuasi harga komoditas, tren kuliner, dan ringkasan eksekutif terintegrasi dengan layanan FastAPI Railway.
- **Stok Bahan Baku & Resep Menu (BOM)**: Pencatatan stok fisik harian (`+`/`-`), input stok massal, tambah/edit/hapus bahan baku via modal terpusat, serta tab khusus **Resep Menu / BOM** (Owner) untuk menyusun takaran bahan per porsi termasuk opsi menulis menu baru secara manual.
- **Smart Belanja**: Perhitungan otomatis kebutuhan belanja bahan baku sesuai horizon 1–7 hari berdasarkan proyeksi demand, resep BOM, konversi satuan, dan stok tersedia, lengkap dengan riwayat belanja.
- **Manajemen Akun & Hak Akses**: Role `Owner` (akses penuh + kelola akun staff + registrasi berbasis kode rahasia) dan `Kitchen Staff` (Beranda operasional, Stok, Smart Belanja).

---

## 2. Ringkasan Riset Data Science (`data-science/`)
Dokumentasi lengkap metodologi, tabel hasil per notebook, dan panduan reproduksi tersedia di **[`data-science/README.md`](data-science/README.md)**.

- **Dataset Utama**: `64.327` baris mentah POS APOS (`2026-01-01` s/d `2026-09-24`) → `61.431` baris bersih (selisih rekonsiliasi keuangan `Rp 0,00`; `98` struk `0-Nagih` / `392` baris diarsipkan) → panel seimbang `daily_item_demand.csv` (**`18.423` baris × `13` kolom**: `267` hari kalender = `264` hari buka + `3` hari tutup pada `22–23 Maret` Idulfitri & `27 Mei` Iduladha, `69` menu, total **`98.236` porsi** `qty_payment`).
- **Segmentasi Syntetos–Boylan–Croston (ADI–$CV^2$)**: `23 Smooth` + `2 Erratic` = **25 menu rutin** dimodelkan dengan **`SARIMAX(1,0,1)(0,0,0)[7]`**, sedangkan `32 Intermittent` + `12 Lumpy` = **44 menu** diarahkan ke kebijakan *Made-to-Order / Stok Minimum* (tanpa `Croston SBA`).
- **Hasil Validasi 8-Fold Rolling-Origin (Holdout 28 Hari `2026-08-28` s/d `2026-09-24`, $n = 25$ Menu Rutin)**:
  - **`SARIMAX(1,0,1)(0,0,0)[7]`** *(eksogen kalender)*: **`MASE = 0.6434`**, **`RMSSE = 0.5843`**, **`MAE = 4.2015`**, **`RMSE = 5.1699`**, **`WAPE = 49.07%`**, **`Bias = +0.1978`** (konvergensi MLE **`200/200` / `100%`**) — unggul signifikan atas `LSTM Multivariate` (Wilcoxon $W = 33.0, p = 0.0002$) dan `Seasonal Naive` ($W = 2.0, p < 0.0001$).
  - **`LSTM Multivariate`** *(5 seed, eksogen identik)*: `MASE = 0.6842`, `RMSSE = 0.6150`, `MAE = 4.5103`, `RMSE = 5.4454`, `WAPE = 52.18%`, `Bias = +1.5461`.
  - **`Seasonal Naive`** *(baseline)*: `MASE = 0.8674`, `RMSSE = 0.7936`, `MAE = 5.6157`, `RMSE = 6.8845`, `WAPE = 63.50%`, `Bias = -0.6643`.
- **Daftar Notebook Riset ([`data-science/notebooks/`](data-science/notebooks/))**:
  1. `00_cleaning_sales.ipynb` — Pembersihan, rekonsiliasi finansial Rp 0, & ekspor panel harian
  2. `01_data_understanding.ipynb` — Integritas panel, target `qty_payment`, volume tier & klasifikasi ADI–$CV^2$
  3. `02_exploratory_data_analysis.ipynb` — Distribusi kategori, Top-5 menu, tren bulanan & uji weekend (`+16,34%`)
  4. `03_time_series_analysis.ipynb` — Dekomposisi aditif ($s=7$), uji ADF (4 wakil & 25 menu rutin), ACF/PACF & efek `is_holiday` (`+22,12%`)
  5. `04_sarimax_modeling.ipynb` — Spesifikasi tunggal `SARIMAX(1,0,1)(0,0,0)[7]`, audit eksogen V2 & diagnostik residual
  6. `05_forecasting_evaluation.ipynb` — Evaluasi 8-fold 3 model inti, uji Wilcoxon, proyeksi 7 hari & buffer `Pooled P80/P90`

---

## 3. Struktur Folder
```text
LintangBakso/
├── app/                     # Next.js App Router (halaman UI & API routes)
│   ├── (pages)/             # Halaman aplikasi (dashboard, sales, forecasting, trends, inventory, shopping, profile, login, register)
│   ├── api/                 # API Routes (Next.js server endpoints)
│   ├── favicon.ico          # Ikon tab browser Bakso Lintang (bulat)
│   ├── icon.png             # App icon (192x192)
│   ├── apple-icon.png       # Apple touch icon (180x180)
│   ├── globals.css          # Styling global aplikasi
│   └── layout.tsx           # Root layout & metadata
├── components/              # Komponen React per domain fitur
│   ├── dashboard/           # Grafik, KPI, filter, & ringkasan Beranda
│   ├── forecasting/         # Tampilan & grafik Proyeksi Demand
│   ├── inventory/           # StockStatus, StockManager, & BomManager
│   ├── layout/              # Sidebar & Header
│   ├── profile/             # Profil & Kelola Akun Staff
│   ├── sales/               # Upload CSV, riwayat, & analitik penjualan
│   ├── shared/              # Komponen UI bersama
│   ├── shopping/            # Daftar & detail Smart Belanja
│   ├── trends/              # Kartu komoditas & tren pasar
│   └── ui/                  # Primitif UI (shadcn/ui)
├── data-science/            # Workspace riset Data Science (6 notebook, src/, data/seed, outputs/, BOM engine, Streamlit)
├── docs/                    # Dokumentasi proyek, ERD, kontrak API, & referensi backend AI
│   ├── reference/           # Referensi entrypoint layanan FastAPI (ai-service-main.py)
│   └── database-context.json
├── hooks/                   # Custom React hooks
├── lib/                     # Utilitas inti, SARIMAX engine, kamus kategori menu, Supabase client, & services
├── public/                  # Aset statis publik (logo & data demo)
├── scripts/                 # Skrip utilitas lokal (simulate-forecast.cjs)
├── supabase/                # Skema migrasi SQL & seed database
├── .vercelignore            # Mengecualikan data-science/, docs/, & scripts/ dari deploy Vercel
├── proxy.ts                 # Middleware autentikasi & RBAC Next.js 16
└── vercel.json              # Konfigurasi framework Next.js & cron harian Vercel
```

---

## 4. Menjalankan Secara Lokal

### Aplikasi Web (Next.js)
1. Pastikan file `.env.local` sudah terisi konfigurasi Supabase, Railway AI API, dan secret yang diperlukan.
2. Install dependensi dan jalankan server pengembangan:
   ```bash
   npm install
   npm run dev
   ```
3. Buka `http://localhost:3000` di browser.

### Riset Data Science (Notebook / BOM CLI / Streamlit)
```bash
cd data-science
pip install -r requirements.txt
pytest -v test_bom_engine.py
streamlit run app.py
```

---

## Tech Stack
- **Frontend & API**: Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4, Recharts, Lucide Icons
- **Data Science**: Python 3.10+, pandas, numpy, statsmodels (`SARIMAX`), PyTorch (`LSTM Multivariate`), scipy, matplotlib, Streamlit
- **Database & Auth**: Supabase (PostgreSQL + Row Level Security)
- **AI & Trend Service**: FastAPI (Railway)
- **Deployment**: Vercel
