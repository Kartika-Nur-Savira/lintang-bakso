# Bakso Lintang — Inventory Forecasting & Smart Purchasing

Aplikasi web manajemen operasional, peramalan permintaan (*demand forecasting*), pengelolaan stok & resep BOM (*Bill of Materials*), serta rekomendasi belanja otomatis (**Smart Belanja**) untuk **Bakso Lintang**.

## Fitur Utama
- **Beranda Analitik**: Ringkasan penjualan aktual (filter 1 hari terakhir, pilih tanggal per hari, 7 hari, 1 bulan, semua periode, rentang tanggal, kategori, saluran penjualan, & metode pembayaran), grafik omzet, jam puncak kunjungan, dan ringkasan AI.
- **Data Penjualan**: Unggah laporan CSV penjualan kasir, validasi & normalisasi otomatis, riwayat unggahan, serta detail & edit per baris transaksi.
- **Proyeksi Demand (SARIMAX)**: Peramalan permintaan 1–7 hari ke depan menggunakan model tunggal parsimonious `SARIMAX(1,0,1)(0,0,0)[7]` dengan variabel eksogen kalender (6 dummy hari acuan Jumat + Hari Libur Nasional) untuk 25 menu rutin utama.
- **Radar Tren & Ringkasan AI**: Pemantauan harga komoditas, tren kuliner, dan ringkasan eksekutif terintegrasi dengan layanan FastAPI Railway.
- **Stok Bahan Baku & Resep Menu (BOM)**: Pencatatan stok fisik harian (`+`/`-`), tambah/edit/hapus bahan baku melalui modal terpusat, serta manajemen resep BOM (takaran per porsi) khusus Owner.
- **Smart Belanja**: Perhitungan otomatis kebutuhan belanja bahan baku sesuai horizon 1–7 hari berdasarkan proyeksi demand, resep BOM, konversi satuan, dan stok tersedia, lengkap dengan riwayat belanja.
- **Manajemen Akun & Hak Akses**: Role `Owner` (akses penuh + kelola akun staff + registrasi berbasis kode rahasia) dan `Kitchen Staff` (Beranda operasional, Stok, Smart Belanja).

## Struktur Folder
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
├── data-science/            # Workspace eksperimen Data Science (notebook, EDA, pemodelan SARIMAX/RFM, evaluasi)
├── docs/                    # Dokumentasi proyek, ERD, kontrak API, & referensi backend AI
│   ├── reference/           # Referensi entrypoint layanan FastAPI
│   └── database-context.json
├── hooks/                   # Custom React hooks
├── lib/                     # Utilitas inti, SARIMAX engine, kamus kategori menu, Supabase client, & services
├── public/                  # Aset statis publik (logo & data demo)
├── scripts/                 # Skrip utilitas lokal (mis. simulasi forecast)
└── supabase/                # Skema migrasi SQL & seed database
```

## Menjalankan Secara Lokal

1. Pastikan file `.env.local` sudah terisi konfigurasi Supabase, Railway AI API, dan `OWNER_REGISTER_SECRET`.
2. Install dependensi dan jalankan server pengembangan:

```bash
npm install
npm run dev
```

3. Buka `http://localhost:3000` di browser.

## Tech Stack
- **Frontend & API**: Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4, Recharts, Lucide Icons
- **Database & Auth**: Supabase (PostgreSQL + Row Level Security)
- **AI & Trend Service**: FastAPI (Railway)
- **Deployment**: Vercel
