# Perbandingan Algoritma LSTM Dan SARIMAX Untuk Demand Forecast
## Studi Komparasi Pemodelan Deret Waktu Parametrik vs Deep Learning
**Studi Kasus Bisnis:** Warung Bakso Lintang (Ketintang, Surabaya)  
**Tujuan Penelitian:** Membandingkan akurasi dan karakteristik algoritma **Long Short-Term Memory (`LSTM Multivariate`)**, **`SARIMAX`**, dan *baseline* **`Seasonal Naive`** untuk peramalan permintaan menu rutin harian (7 hari ke depan) serta integrasinya ke *Bill of Materials* (BOM) dapur dan Dashboard Business Intelligence.  
**Dataset Utama:** Panel harian `data/daily_item_demand.csv` (18.423 baris, 69 produk, 267 hari kalender: 264 hari buka + 3 hari tutup, 1 Jan–24 Sep 2026) yang diturunkan dari data transaksi POS APOS (`64.327` baris mentah → `61.431` baris bersih).  
*(Catatan Privasi: File CSV transaksi mentah dan turunan granular `data/raw/sales_report.csv`, `data/processed/sales_*.csv`, serta `data/daily_item_demand.csv` tidak disertakan dalam repositori demi kerahasiaan data transaksi mitra dan dapat diregenerasi secara lokal melalui [`notebooks/00_cleaning_sales.ipynb`](notebooks/00_cleaning_sales.ipynb)).*

---

## 1. Executive Summary & Jawaban Riset

### Desain Evaluasi V4 (3 Model Inti pada 25 Menu Rutin, Tanpa `Croston SBA`)
Seluruh **69 menu** disegmentasikan berdasarkan kerangka Syntetos–Boylan–Croston (ADI–$CV^2$):
- **25 Menu Rutin (*Smooth/Erratic*):** Dievaluasi menggunakan **validasi 8-fold *Rolling-Origin*** (Folds 1–4 kalibrasi + Folds 5–8 holdout 28 hari: `2026-08-28` s/d `2026-09-24`) pada **3 model inti** di skala asli (`none`):
  1. **`Seasonal Naive`** *(baseline kontrol tanpa eksogen: menyalin penjualan 7 hari sebelumnya)*
  2. **`SARIMAX(1,0,1)(0,0,0)[7]`** *(model statistik utama + variabel eksogen 6 dummy hari + `is_holiday`)*
  3. **`LSTM Multivariate`** *(deep learning pembanding — 5 seed `[42..46]`, variabel eksogen identik)*
- **44 Menu Jarang Laku / Non-Aktif (*Intermittent/Lumpy*):** Tidak di-forecast dengan model time-series (tanpa `Croston SBA`), melainkan dikelola melalui kebijakan operasional **Made-to-Order / Stok Minimum**.

### Ringkasan Temuan Utama (Holdout 28 Hari, $n = 25$ Menu Rutin)
- **`SARIMAX` unggul terbaik di seluruh metrik utama:** Mencatat rata-rata **`MASE = 0.6434`**, **`MAE = 4.2015`**, **`RMSE = 5.1699`**, **`WAPE = 49.07%`**, dan **`Bias = +0.1978`**, dengan tingkat konvergensi MLE **`200/200` (`100%`)**.
- **`SARIMAX` mengungguli `LSTM Multivariate` secara signifikan:** Pada input variabel eksogen yang identik, `SARIMAX` (`MASE = 0.6434`) lebih akurat dibanding `LSTM Multivariate` 5-seed (`MASE = 0.6842`, `MAE = 4.5103`, `RMSE = 5.4454`, `WAPE = 52.18%`, `Bias = +1.5461`; Wilcoxon signed-rank $W = 33.0, p = 0.0002$).
- **Jauh mengungguli baseline `Seasonal Naive`:** Baik `SARIMAX` maupun `LSTM Multivariate` mengalahkan `Seasonal Naive` (`MASE = 0.8674`, `MAE = 5.6157`, `RMSE = 6.8845`, `WAPE = 63.50%`) secara signifikan (masing-masing Wilcoxon $p < 0.0001$).
- **Efek Eksogen Terbukti pada Menu Utama (*Bakso Kecil*):** Hari Minggu (`+18.56` porsi, $p = 0.0016$), Sabtu (`+11.82` porsi, $p = 0.0198$), dan Hari Libur Nasional (`+12.12` porsi, $p = 0.0424$) menaikkan permintaan secara signifikan dibanding hari acuan Jumat.

> **Rekomendasi Riset Lanjutan:** Untuk memanfaatkan kekuatan deep learning (*LSTM / DeepAR / TFT*) secara penuh di masa mendatang, disarankan menunggu akumulasi data minimal **2–3 tahun ($>730$–$1.000$ hari)** dengan pendekatan *Global Forecasting Model* lintas seluruh menu secara simultan.

---

## 2. Struktur Proyek

```text
lintang-bakso/
├── data/
│   ├── raw/                                  # Direktori input mentah POS APOS (sales_report.csv lokal, tidak di-commit)
│   ├── processed/
│   │   ├── refunds.csv                       # Data audit transaksi refund (149 baris pra-agregasi)
│   │   └── dropped_nagih.csv                 # Arsip transaksi uji coba warkop 0-Nagih (392 baris, 98 struk)
│   │   # (Output lokal dari NB00: sales_clean.csv, sales_final.csv, sales_audit.csv, dan data/daily_item_demand.csv)
│   └── seed/
│       ├── ingredients.csv                   # Master 22 bahan baku + 1 setengah jadi (SSoT v3.0)
│       ├── menus.csv                         # Master menu BOM (SF001 + FG001..FG005)
│       ├── recipe_items.csv                  # Matriks gramasi resep 2 tingkat
│       └── id_referensi.csv                  # Pemetaan UUID <-> kode sederhana (ING/MNU/FG)
│
├── notebooks/
│   ├── 00_cleaning_sales.ipynb               # Audit, pembersihan & rekonsiliasi data kasir APOS (selisih Rp 0)
│   ├── 01_data_understanding.ipynb           # Integritas panel, volume tier & klasifikasi ADI-CV2
│   ├── 02_exploratory_data_analysis.ipynb    # Analisis tren bulanan, kategori, Top-5 menu & weekday vs weekend
│   ├── 03_time_series_analysis.ipynb         # Dekomposisi aditif, uji ADF (25 menu), ACF/PACF & efek libur nasional
│   ├── 04_sarimax_modeling.ipynb             # Spesifikasi SARIMAX seragam V4, audit eksogen & diagnostik residual
│   └── 05_forecasting_evaluation.ipynb       # Rolling-Origin CV 8-fold (3 model inti), grafik bar & proyeksi 7 hari
│
├── outputs/
│   ├── best_model_parameters_v4.csv          # Spesifikasi SARIMAX 25 menu rutin & routing 44 menu intermittent
│   ├── evaluation_results_v4.csv             # Metrik per-fold 25 menu rutin x 8 folds x 3 model inti
│   ├── evaluation_summary_v4.csv             # Ringkasan holdout 28 hari (Seasonal Naive, SARIMAX, LSTM Multivariate)
│   ├── forecast_7_days_v4.csv                # Proyeksi harian 7 hari ke depan 25 menu rutin (SARIMAX)
│   ├── forecast_weekly_v4.csv                # Proyeksi mingguan + buffer stok aman Pooled P80/P90
│   ├── daily_shopping_recommendation.json    # Output daftar belanja harian dari BOM Engine
│   ├── embedded_baseline.js                  # Baseline data agregasi untuk pratinjau visualisasi
│   ├── figures/                              # Visualisasi riset resolusi tinggi (150 DPI), termasuk grafik V4 terbaru:
│   │   ├── 02_monthly_sales_trend.png        # Tren penjualan bulanan (Jan–Sep 2026)
│   │   ├── 02_top5_menu_terlaris.png         # Grafik Top-5 menu terlaris
│   │   ├── 04_residual_diagnostics_bakso_kecil_v4.png
│   │   ├── 05_holdout_comparison_v4.png      # Boxplot distribusi MASE & WAPE 3 model inti
│   │   ├── 05_holdout_actual_vs_pred_v4.png  # Plot aktual vs prediksi holdout 28 hari
│   │   └── 05_model_barchart_v4.png          # Bar chart perbandingan MAE, RMSE, MASE & WAPE 3 model inti
│   └── (*.csv tanpa suffix _v4)              # Arsip keluaran iterasi sebelumnya (V3)
│
├── src/
│   ├── __init__.py                           # Package initializer
│   ├── preprocessing.py                      # Pemuatan data, imputasi hari tutup, ADI-CV2, fitur eksogen V2
│   ├── modeling.py                           # Estimasi SARIMAX, diagnostik residual, PyTorch LSTM Multivariate
│   └── evaluation.py                         # MAE/RMSE/WAPE/MASE/Bias, Wilcoxon & Rolling-Origin CV 8-fold V4
│
├── app.py                                    # Aplikasi Dashboard Business Intelligence (Streamlit)
├── bom_engine.py                             # Mesin kalkulasi Bill of Materials 2-tingkat (SSoT v3.0)
├── run_daily_shopping.py                     # Pipeline penghubung forecast_7_days_v4.csv -> BOM Engine
├── test_bom_engine.py                        # 17 unit test suite untuk BOM Engine
├── test_croston_sba.py                       # Unit test arsip untuk modul Croston SBA
├── PRD.md                                    # Dokumen Persyaratan Produk (PRD v1.1)
├── cleaning_report.md                        # Laporan audit pembersihan data kasir APOS
├── CHANGES_v4.md                             # Dokumentasi ringkasan perubahan arsitektur V3 -> V4
├── INTERPRETASI_MODEL.md                     # Interpretasi statistik, bisnis & operasional model V4
├── Laporan_Akhir_Warung_Bakso_Lintang_Revisi.docx # Laporan akhir studi independen lengkap
├── requirements.txt                          # Daftar dependensi Python proyek
└── README.md                                 # Laporan komprehensif penelitian & operasional bisnis
```

---

## 3. Metodologi Penelitian & Ringkasan Hasil

### Tahap 0: Data Cleaning & Penanganan Variabel Dataset Awal (`00_cleaning_sales.ipynb`)
Dataset mentah dari mesin kasir POS APOS (`64.327` baris $\times$ `25` kolom, periode `2026-01-01` s/d `2026-09-24`) diaudit dan dibersihkan menjadi `61.431` baris $\times$ `26` kolom dengan **rekonsiliasi keuangan tepat selisih Rp 0,00** (Gross Sales bersih Rp 577.677.500; Net Sales bersih Rp 544.329.042,52; dokumentasi lengkap di [`cleaning_report.md`](cleaning_report.md)).

**Penanganan Setiap Variabel Dataset Awal (25 Kolom Mentah POS APOS):**

| Variabel Awal | Penanganan | Hasil |
|---|---|---|
| `Date`, `Time` | Digabung menjadi `Datetime`, lalu diturunkan menjadi fitur waktu (`Year_Month`, `Day_Name`, `Hour`, `Is_Weekend`). | 2 kolom dihapus; 5 fitur baru. |
| `Outlet`, `Brand`, `Gratuity`, `Tax`, `Collected By` | Dihapus karena konstan, kosong, atau tidak relevan. | 5 kolom dihapus. |
| `Variant`, `SKU`, `Served By` | Dihapus karena 100% kosong (64.327 baris). | 3 kolom dihapus. |
| `Customer` | Dihapus dari seluruh berkas untuk menjaga privasi. | 1 kolom dihapus. |
| `Receipt Number` | Dipertahankan sebagai kunci struk untuk identifikasi dan penggabungan baris. | Dipertahankan. |
| `Category` | Struk `0-Nagih` dikeluarkan (kebijakan owner), dibuat fitur `Item_Flag`. | 392 baris (98 struk) dikeluarkan; 61.317 Normal, 80 Bundle, 34 Custom Amount. |
| `Items` | Dibersihkan dari spasi berlebih. | Dipertahankan. |
| `Quantity` | Baris identik per struk digabung dengan menjumlahkan kuantitas, dibuat `Merged_Row_Count`. | 2.504 baris digabung. |
| `Modifier Applied` | Diurai berdasarkan pemisah `\|` menjadi `Modifier_List` (nilai kosong diisi `"Tidak Ada"`). | Dipertahankan (63.743 kosong pada data mentah). |
| `Discount Applied` | Nilai kosong diisi `"Tidak Ada"`. | Tidak ada nilai kosong (54.350 baris diisi). |
| `Gross Sales`, `Discounts`, `Refunds`, `Net Sales` | Dipertahankan dan direkonsiliasi dengan data mentah. | Selisih Rp 0, persamaan `Net = Gross − Discounts − Refunds` terpenuhi pada 100% baris. |
| `Sales Type` | Dibersihkan dari spasi berlebih. | Dipertahankan. |
| `Payment Method` | Penyeragaman label *split payment* `Gopay;Cash` menjadi `Split (Gopay+Cash)`. | 33 baris diseragamkan. |
| `Event Type` | Digunakan untuk menandai refund (`Is_Refund`), mendeteksi anomali (`Anomaly_Flag`), dan memisahkan arsip [`data/processed/refunds.csv`](data/processed/refunds.csv) pra-agregasi. | 149 baris refund pra-agregasi (137 baris sesudah agregasi); 4 kategori `Anomaly_Flag`. |
| `Reason of Refund` | Teks asli disimpan di `Reason_Raw`, lalu dipetakan ke 7 kategori alasan baku (nilai kosong diisi `"Tidak Ada"`) disertai `Refund_Type`. | 137 baris refund terklasifikasi rapi tanpa nilai kosong. |

---

### Tahap 1: Data Understanding, Segmentasi Volume & Klasifikasi ADI–$CV^2$ (`01_data_understanding.ipynb`)
1. **Dimensi & Kelengkapan Panel:** Panel harian `data/daily_item_demand.csv` merupakan *balanced panel* berukuran **18.423 baris $\times$ 13 kolom**, memuat 69 produk selama 267 hari kalender (01 Januari s/d 24 September 2026), dengan 0 duplikasi pada `['date', 'item_name']`.
2. **Hari Tutup vs Permintaan Nol:** Terdapat 3 hari tutup operasional resmi (22–23 Maret: Nyepi, 27 Mei: Waisak $\rightarrow$ 207 sel `NaN`). Pada `SARIMAX`, hari tutup dibiarkan `NaN` agar ditangani *Kalman filter* secara natural, sedangkan pada `LSTM Multivariate` diimputasi secara kausal (**Day-of-Week Median Imputation**). Nilai `0` pada 264 hari buka dipertahankan sebagai nol riil.
3. **Target Variabel (`qty_payment`):** Dipilih karena bahan baku fisik sudah dikonsumsi dapur meski terjadi *refund* pasca-pemasakan (total *refund* hanya 187 unit atau 0,19% dari 98.236 unit).
4. **Segmentasi 2 Dimensi (Volume Tier $\times$ Pola ADI–$CV^2$):**
   - **Kuadran Volume (`categorize_demand_tiers`):**
     - **High Demand (14 produk, 20.3%):** Rata-rata $\ge 10$ porsi/hari (*Bakso Kecil, Mie Kuning/Putih, Es Teh/Lemontea Refill, Tahu, Bakso Urat Kecil, Mie Ayam, Somay, Bakso Isi Keju, Goreng Panjang, Kemasan, Bakso Goreng, Bakso Jamur, Goreng Kembang, Isi Telor Puyuh*).
     - **Medium Demand (20 produk, 29.0%):** Rata-rata $1.0$–$<10.0$ porsi/hari (hari nol $<90\%$).
     - **Low Demand (21 produk, 30.4%):** Rata-rata $<1.0$ porsi/hari (hari nol $<90\%$).
     - **Sparse Demand (14 produk, 20.3%):** Hari nol $\ge 90\%$ atau `is_sparse_item=True` (*Bakso Beranak, Bingo Cone, Choco Melt, Air Putih*, dll.).
   - **Klasifikasi Syntetos–Boylan–Croston (`classify_adi_cv2`, ambang $\text{ADI}=1.32$, $CV^2=0.49$):**
     - **Smooth (23 produk):** 14 *High Demand* + 9 *Medium Demand* $\rightarrow$ ideal untuk **SARIMAX**.
     - **Erratic (2 produk):** *Bakso Jumbo Merekah*, *Mie Gebres* $\rightarrow$ **SARIMAX + Safety Buffer**.
     - **Intermittent (32 produk):** 5 *Medium Demand* (mis. *Bakso Pedas* 67.8% nol, *Es Teler Regular* 78.4% nol) + 16 *Low* + 11 *Sparse* $\rightarrow$ **Made-to-Order / Stok Minimum**.
     - **Lumpy (12 produk):** 4 *Medium* + 5 *Low* + 3 *Sparse* $\rightarrow$ **Made-to-Order / Static Safety Stock**.

---

### Tahap 2: Exploratory Data Analysis (EDA) (`02_exploratory_data_analysis.ipynb`)
1. **Gambaran Umum & Dominasi Kategori:** Selama **264 hari operasional**, terjual total **98.236 porsi** (rata-rata **372,11 porsi/hari**). Kategori **Bakso menyumbang 60,9%** total volume (**59.810 porsi**), disusul **Minuman (12,3% / 12.049 porsi)**, **Gorengan (11,4% / 11.233 porsi)**, **Mie (7,4% / 7.280 porsi)**, **Tambahan (5,3% / 5.185 porsi)**, dan **Ice Cream Aice (2,7% / 2.679 porsi)**.
2. **Menu Terlaris (Top 5):** *Bakso Kecil* (**13.578 porsi**, 51,4/hari), *Mie Kuning/Putih* (**8.100 porsi**, 30,7/hari), *Es Teh/Lemontea Refill* (**7.650 porsi**, 29,0/hari), *Tahu* (**5.567 porsi**, 21,1/hari), dan *Bakso Urat Kecil* (**5.201 porsi**, 19,7/hari) — kelimanya menyumbang **40.096 porsi (40,8%)** dari total penjualan.
3. **Tren Penjualan Bulanan:** Volume relatif stabil pada Jan–Mar (**10.644**, **10.380**, **10.542** porsi), melonjak ke puncak pada **April (13.412 porsi; 447,1/hari)** dan **Mei (13.585 porsi; 452,8/hari)**, lalu menurun bertahap hingga **Agustus (9.495 porsi; 306,3/hari)**; September parsial (24 hari) mencatat **7.928 porsi** (330,3/hari).
4. **Pembuktian Pola Musiman Mingguan:** Rata-rata penjualan harian naik dari **355,60 porsi pada weekday (Senin–Jumat)** menjadi **413,71 porsi pada weekend (Sabtu–Minggu)**, atau lonjakan **+16,34%** (Welch's t-test $t = 4.0452, p = 8.81 \times 10^{-5}$; Mann-Whitney U $U = 9370.0, p = 2.26 \times 10^{-5}$).

---

### Tahap 3: Analisis Deret Waktu (Time Series Analysis) (`03_time_series_analysis.ipynb`)
1. **Dekomposisi Aditif ($s=7$):** Dipilih karena data mengandung angka nol (menghindari *division by zero* model multiplikatif). Pada *Bakso Kecil*, komponen musiman $S_t$ terendah pada Senin (-12 porsi) dan tertinggi pada Minggu (+24 porsi).
2. **Uji Stasioneritas ADF (Seluruh 25 Menu *Smooth/Erratic*):** Pada level ($d=0$), *Bakso Kecil* menghasilkan $\text{ADF} = -13.76$ ($p = 1.02 \times 10^{-25}$). Secara keseluruhan lintas **25 menu rutin**, **16/25 menu (64,0%)** stasioner pada level $d=0$ ($\alpha=5\%$; **20/25 = 80,0%** pada $\alpha=10\%$), dan **25/25 menu (100%)** stasioner setelah *first differencing* ($d=1$, $p < 10^{-6}$).
3. **Correlogram ACF/PACF & Verifikasi `is_holiday`:** ACF/PACF mengonfirmasi struktur musiman mingguan ($s=7$) dan dinamika jangka pendek orde 1. Selain itu, rata-rata permintaan pada **14 Hari Libur Nasional 2026** (hari buka) mencapai **449,14 porsi/hari** (median 459,5) dibandingkan hari biasa **367,79 porsi/hari** (median 364,0) atau **+22,12%**, memvalidasi penambahan fitur kalender `is_holiday` bebas *data leakage*.

---

### Tahap 4: Pemodelan `SARIMAX` Seragam & Audit Eksogen (Pra-Holdout, Anti-Leakage) (`04_sarimax_modeling.ipynb`)
1. **Audit Variabel Eksogen (`EXOG_FEATURE_COLUMNS_V2`):** Menggunakan 7 fitur kalender *full rank* bebas multikolinearitas dan diketahui di muka: **6 dummy hari** (`day_Monday` s/d `day_Sunday` dengan Jumat sebagai referensi) + **`is_holiday`** (17 Hari Libur Nasional Indonesia 2026 SKB 3 Menteri). Variabel pasca-transaksi (`discount_applied`, harga efektif, `n_receipts`, dll.) **tidak dipakai** untuk mencegah *data leakage*, dan harga paten per menu tidak dimasukkan karena bernilai konstan (*varians = 0*) pada pemodelan per item.
2. **Spesifikasi Tunggal 25 Menu Rutin ([`outputs/best_model_parameters_v4.csv`](outputs/best_model_parameters_v4.csv)):** Dijalankan eksklusif pada 239 hari pra-holdout (`2026-01-01` s/d `2026-08-27`). Seluruh **25 produk *Smooth/Erratic*** memakai **`SARIMAX(1,0,1)(0,0,0)[7]`** ($D = 0$, skala asli `none`) dengan konvergensi MLE **`25/25` (`100%`)**, sementara **44 produk *Intermittent/Lumpy*** diarahkan ke kebijakan **Made-to-Order / Stok Minimum**.
3. **Diagnostik Residual (`Bakso Kecil`, Pra-Holdout, $n = 236$, `arma_df = 2`):**
   - **Uji Ljung-Box:** Lag 7 ($Q = 3.2074, p = 0.6680 > 0.05$) dan Lag 14 ($Q = 6.3260, p = 0.8988 > 0.05$) $\rightarrow$ residual terbukti **White Noise**.
   - **Uji Jarque-Bera:** $JB = 1.219,13$ ($p < 0.0001$), *skewness* $= +1.90$, *kurtosis* $= 13.47$ akibat lonjakan outlier positif.

---

### Tahap 5: Validasi 8-Fold Rolling-Origin (25 Menu Rutin, 3 Model Inti) & Proyeksi 7 Hari ke Depan (`05_forecasting_evaluation.ipynb`)
Ringkasan agregat 28 hari holdout (Folds 5–8: `2026-08-28` s/d `2026-09-24`) dari [`outputs/evaluation_summary_v4.csv`](outputs/evaluation_summary_v4.csv) (visualisasi: [`05_model_barchart_v4.png`](outputs/figures/05_model_barchart_v4.png), [`05_holdout_comparison_v4.png`](outputs/figures/05_holdout_comparison_v4.png), [`05_holdout_actual_vs_pred_v4.png`](outputs/figures/05_holdout_actual_vs_pred_v4.png)):

**1. Perbandingan 3 Model Inti pada 25 Menu Rutin (*Smooth/Erratic*, Skala Asli):**

| Model | Eksogen | Mean MAE | Mean RMSE | Mean Bias | Mean MASE | Mean WAPE (%) |
|---|---:|---:|---:|---:|---:|---:|
| **`SARIMAX(1,0,1)(0,0,0)[7]`** | Ya | **4.2015** | **5.1699** | **+0.1978** | **0.6434** | **49.07%** |
| **`LSTM Multivariate`** *(5 seed)* | Ya | 4.5103 | 5.4454 | +1.5461 | 0.6842 | 52.18% |
| **`Seasonal Naive`** *(baseline)* | Tidak | 5.6157 | 6.8845 | -0.6643 | 0.8674 | 63.50% |

*Catatan Metrik:* **WAPE** dan **MASE** digunakan sebagai pengganti **MAPE** karena data harian per menu mengandung angka nol ($y_t = 0$) dan volume kecil yang membuat MAPE tidak terdefinisi ($\infty$) atau meledak secara tidak proporsional.

**2. Uji Signifikansi Wilcoxon Signed-Rank (Holdout MASE, $n = 25$):**
- **`SARIMAX` vs `LSTM Multivariate`:** $W = 33.0$, **$p = 0.0002$** *(Signifikan — `SARIMAX` unggul)*
- **`SARIMAX` vs `Seasonal Naive`:** $W = 2.0$, **$p < 0.0001$** *(Signifikan)*
- **`LSTM Multivariate` vs `Seasonal Naive`:** $W = 1.0$, **$p < 0.0001$** *(Signifikan)*

**3. Proyeksi Belanja 7 Hari ke Depan ([`outputs/forecast_7_days_v4.csv`](outputs/forecast_7_days_v4.csv) & [`outputs/forecast_weekly_v4.csv`](outputs/forecast_weekly_v4.csv)):**
- **Aturan Produksi Tunggal:** Seluruh **25 menu rutin** di-forecast menggunakan **`SARIMAX`**, sedangkan **44 menu jarang laku / non-aktif** dikelola dengan kebijakan *Made-to-Order / Stok Minimum*.
- **Sanity Check Mingguan (`2026-09-25` s/d `2026-10-01`):**
  - Total forecast rata-rata 25 menu rutin: **`2.121,82` porsi** (`Ceil = 2.137`, **`+8,17%`** dibanding rata-rata aktual 4 minggu terakhir `1.961,50` porsi/minggu).
  - Buffer stok aman mingguan (*pooled weekly quantiles*): **`Pooled P80 = 2.424` porsi** (`Cov@P80 = 67.00%`) dan **`Pooled P90 = 2.630` porsi** (`Cov@P90 = 92.00%`).
  - Top-5 menu rutin mingguan (`SARIMAX`): *Bakso Kecil* (`350` porsi; `P90 = 422`), *Mie Kuning/Putih* (`204`; `P90 = 247`), *Es Teh/Lemontea Refill* (`164`; `P90 = 204`), *Bakso Urat Kecil* (`128`; `P90 = 155`), *Tahu* (`127`; `P90 = 157`).

---

## 4. Implementasi Bisnis: Integrasi ke Bill of Materials (BOM) & Dashboard BI

Hasil proyeksi porsi pada [`outputs/forecast_7_days_v4.csv`](outputs/forecast_7_days_v4.csv) diintegrasikan ke [`bom_engine.py`](bom_engine.py) (SSoT v3.0) lewat [`run_daily_shopping.py`](run_daily_shopping.py) dan modul **03. Predictive Analytics** di [`app.py`](app.py):

$$\text{Kebutuhan Bersih } j = \max\Big(0,\; \big(\text{Kebutuhan Kotor}_j + \text{Min Stock}_j\big) - \text{Sisa Stok}_j\Big)$$

- **Ekspansi Resep 2-Tingkat:** Kebutuhan adonan setengah jadi (`SF001` / `ING023`, 6.214 gram/batch) dipecah otomatis ke 18 bahan baku penyusunnya (`ING001`–`ING018`), lalu digabung dengan bahan isian/pendukung (`ING019`–`ING022`) dan dibulatkan ke atas (`ceil`) ke satuan beli pasar (`purchase_unit`).
- **Status Cakupan Master BOM Saat Ini:** Master data [`data/seed/menus.csv`](data/seed/menus.csv) saat ini mencakup **5 menu jadi** (`FG001`–`FG005`) plus `SF001` *Adonan Bakso*, sedangkan menu lainnya masih tercatat di `unmapped_menus` (serta baru 2 bahan baku di [`data/seed/ingredients.csv`](data/seed/ingredients.csv) yang terisi `estimated_price`). Melengkapi resep minimal untuk seluruh 25 menu rutin merupakan langkah lanjutan utama agar daftar belanja mencakup mayoritas kebutuhan dapur.

---

## 5. Panduan Menjalankan Ulang (Reproducibility Guide)

### Prasyarat Lingkungan
```bash
# Pastikan Python 3.10+ terpasang
pip install -r requirements.txt
```

### 1. Eksekusi Notebook Riset
Letakkan file transaksi mentah `sales_report.csv` pada folder `data/raw/` (tidak dipublikasikan di repositori demi privasi data), lalu buka dan jalankan notebook secara berurutan dari folder `notebooks/`:
- [`00_cleaning_sales.ipynb`](notebooks/00_cleaning_sales.ipynb) *(menghasilkan `sales_clean.csv`, `sales_final.csv`, `sales_audit.csv`, dan `daily_item_demand.csv`)*
- [`01_data_understanding.ipynb`](notebooks/01_data_understanding.ipynb)
- [`02_exploratory_data_analysis.ipynb`](notebooks/02_exploratory_data_analysis.ipynb)
- [`03_time_series_analysis.ipynb`](notebooks/03_time_series_analysis.ipynb)
- [`04_sarimax_modeling.ipynb`](notebooks/04_sarimax_modeling.ipynb)
- [`05_forecasting_evaluation.ipynb`](notebooks/05_forecasting_evaluation.ipynb)

### 2. Menjalankan Pipeline Daftar Belanja (BOM Engine) & Unit Tests
```bash
# Hitung rekomendasi belanja dari hasil forecast V4 (pilihan --col: forecast_mean, p80_daily_share, p90_daily_share)
python run_daily_shopping.py --date 2026-09-25 --col forecast_mean --demand-factor 1.0

# Jalankan 17 unit test BOM Engine
pytest -v test_bom_engine.py
```

### 3. Menjalankan Dashboard Business Intelligence (Streamlit)
```bash
streamlit run app.py
```
*(Jika `data/processed/sales_final.csv` belum ada secara lokal, unggah file CSV transaksi langsung melalui tombol **Upload CSV** di bilah atas dashboard).*
