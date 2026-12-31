# Perbandingan Algoritma LSTM Dan SARIMAX Untuk Demand Forecast
## Studi Komparasi Pemodelan Deret Waktu Parametrik vs Deep Learning
**Studi Kasus Bisnis:** Warung Bakso Lintang (Ketintang, Surabaya)  
**Tujuan Penelitian:** Membandingkan akurasi dan karakteristik algoritma **Long Short-Term Memory (`LSTM Multivariate`)**, **`SARIMAX`**, dan *baseline* **`Seasonal Naive`** untuk peramalan permintaan menu rutin harian (7 hari ke depan) serta integrasinya ke *Bill of Materials* (BOM) dapur dan Dashboard Business Intelligence.  
**Dataset Utama:** Panel harian `data/daily_item_demand.csv` (**18.423 baris × 13 kolom**, **69 produk**, **267 hari kalender**: **264 hari buka** + **3 hari tutup**, `2026-01-01` s/d `2026-09-24`) yang diturunkan dari data transaksi POS APOS (`64.327` baris mentah → `61.431` baris bersih).  
*(Catatan Privasi: File CSV transaksi mentah dan turunan granular `data/raw/sales_report.csv`, `data/processed/sales_*.csv`, serta `data/daily_item_demand.csv` tidak disertakan dalam repositori demi kerahasiaan data transaksi mitra dan dapat diregenerasi secara lokal melalui [`notebooks/00_cleaning_sales.ipynb`](notebooks/00_cleaning_sales.ipynb)).*

---

## 1. Executive Summary & Jawaban Riset

### Desain Evaluasi V4 (3 Model Inti pada 25 Menu Rutin, Tanpa `Croston SBA`)
Seluruh **69 menu** disegmentasikan berdasarkan kerangka Syntetos–Boylan–Croston (ADI–$CV^2$):
- **25 Menu Rutin (*Smooth/Erratic*):** Dievaluasi menggunakan **validasi 8-fold *Rolling-Origin*** (Folds 1–4 kalibrasi + Folds 5–8 holdout 28 hari: `2026-08-28` s/d `2026-09-24`) pada **3 model inti** di skala asli (`none`):
  1. **`Seasonal Naive`** *(baseline kontrol tanpa eksogen: menyalin penjualan 7 hari sebelumnya)*
  2. **`SARIMAX(1,0,1)(0,0,0)[7]`** *(model statistik utama + variabel eksogen 6 dummy hari acuan Jumat + `is_holiday`)*
  3. **`LSTM Multivariate`** *(deep learning pembanding — 5 seed `[42..46]`, variabel eksogen identik)*
- **44 Menu Jarang Laku / Non-Aktif (*Intermittent/Lumpy*):** Tidak di-forecast dengan model time-series (tanpa `Croston SBA`), melainkan dikelola melalui kebijakan operasional **Made-to-Order / Stok Minimum**.

### Ringkasan Temuan Utama (Holdout 28 Hari, $n = 25$ Menu Rutin)
- **`SARIMAX` unggul terbaik di seluruh metrik utama:** Mencatat rata-rata **`MASE = 0.6434`**, **`RMSSE = 0.5843`**, **`MAE = 4.2015`**, **`RMSE = 5.1699`**, **`WAPE = 49.07%`**, **`TotalError7D = 14.6804`**, dan **`Bias = +0.1978`**, dengan tingkat konvergensi MLE **`200/200` (`100%`)**.
- **`SARIMAX` mengungguli `LSTM Multivariate` secara signifikan:** Pada input variabel eksogen yang identik, `SARIMAX` (`MASE = 0.6434`) lebih akurat dibanding `LSTM Multivariate` 5-seed (`MASE = 0.6842`, `RMSSE = 0.6150`, `MAE = 4.5103`, `RMSE = 5.4454`, `WAPE = 52.18%`, `Bias = +1.5461`; stabilitas per-seed `MASE = 0.7099 ± 0.0177`, `MAE = 4.6732 ± 0.1655`; Wilcoxon signed-rank $W = 33.0, p = 0.0002$).
- **Jauh mengungguli baseline `Seasonal Naive`:** Baik `SARIMAX` maupun `LSTM Multivariate` mengalahkan `Seasonal Naive` (`MASE = 0.8674`, `RMSSE = 0.7936`, `MAE = 5.6157`, `RMSE = 6.8845`, `WAPE = 63.50%`, `Bias = -0.6643`) secara signifikan (masing-masing Wilcoxon $p < 0.0001$).
- **Efek Eksogen Terbukti pada Menu Utama (*Bakso Kecil*):** Hari Minggu (`+18.5580` porsi, $p = 0.0016$), Sabtu (`+11.8182` porsi, $p = 0.0198$), dan Hari Libur Nasional (`+12.1183` porsi, $p = 0.0424$) menaikkan permintaan secara signifikan dibanding hari acuan Jumat.

> **Rekomendasi Riset Lanjutan:** Untuk memanfaatkan kekuatan deep learning (*LSTM / DeepAR / TFT*) secara penuh di masa mendatang, disarankan menunggu akumulasi data minimal **2–3 tahun ($>730$–$1.000$ hari)** dengan pendekatan *Global Forecasting Model* lintas seluruh menu secara simultan.

---

## 2. Struktur Folder `data-science/`

```text
data-science/
├── data/
│   ├── processed/
│   │   ├── refunds.csv                       # Data audit transaksi refund (149 baris x 25 kolom pra-agregasi)
│   │   └── dropped_nagih.csv                 # Arsip transaksi uji coba warkop 0-Nagih (392 baris, 98 struk)
│   │   # (Output lokal dari NB00: sales_clean.csv, sales_final.csv, sales_audit.csv, & data/daily_item_demand.csv)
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
│   ├── 03_time_series_analysis.ipynb         # Dekomposisi aditif, uji ADF (4 wakil & 25 menu), ACF/PACF & is_holiday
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
│   ├── figures/                              # Visualisasi riset resolusi tinggi (150 DPI):
│   │   ├── 01_demand_tier_distribution.png
│   │   ├── 01_adi_cv2_classification.png
│   │   ├── 02_category_demand_distribution.png
│   │   ├── 02_top5_menu_terlaris.png
│   │   ├── 02_monthly_sales_trend.png
│   │   ├── 02_aggregate_daily_demand_trend.png
│   │   ├── 02_day_of_week_and_weekend_comparison.png
│   │   ├── 02_representative_items_time_series_rolling.png
│   │   ├── 02_representative_items_distributions_daypatterns.png
│   │   ├── 03_seasonal_decomposition_bakso_kecil.png
│   │   ├── 03_seasonal_decomposition_other_tiers.png
│   │   ├── 03_differencing_rolling_comparison.png
│   │   ├── 03_acf_pacf_representative_items.png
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
│   └── evaluation.py                         # MAE/RMSE/WAPE/MASE/RMSSE/Bias, Wilcoxon & Rolling-Origin CV 8-fold V4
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
├── requirements.txt                          # Daftar dependensi Python proyek
└── README.md                                 # Dokumentasi teknis penelitian & operasional Data Science
```

---

## 3. Metodologi Penelitian & Ringkasan Hasil per Notebook

### Tahap 0: Data Cleaning & Standarisasi POS APOS ([`00_cleaning_sales.ipynb`](notebooks/00_cleaning_sales.ipynb))
Dataset mentah dari mesin kasir POS APOS (`64.327` baris × `25` kolom, periode `2026-01-01` s/d `2026-09-24`) diaudit dan dibersihkan menjadi `61.431` baris × `26` kolom dengan **rekonsiliasi keuangan tepat selisih Rp 0,00** (dokumentasi lengkap di [`cleaning_report.md`](cleaning_report.md)):
- **Gross Sales:** Raw `Rp 579.298.500,00` − Dropped Nagih `Rp 1.621.000,00` = Clean **`Rp 577.677.500,00`** *(selisih Rp 0,00)*.
- **Net Sales:** Raw `Rp 545.722.042,59` − Dropped Nagih `Rp 1.393.000,07` = Clean **`Rp 544.329.042,52`** *(selisih Rp 0,00)*.
- **Pembuangan Struk `0-Nagih`:** `98` struk (`392` baris: `382` item `0-Nagih` + `10` item non-Nagih dalam struk yang sama) diarsipkan ke [`data/processed/dropped_nagih.csv`](data/processed/dropped_nagih.csv).

**Penanganan 25 Variabel Dataset Awal POS APOS:**

| Variabel Awal | Penanganan | Hasil |
|---|---|---|
| `Date`, `Time` | Digabung menjadi `Datetime`, lalu diturunkan menjadi fitur waktu (`Year_Month`, `Day_Name`, `Hour`, `Is_Weekend`). | 2 kolom redundan dihapus; 5 fitur waktu baru. |
| `Outlet`, `Brand`, `Gratuity`, `Tax`, `Collected By` | Dihapus karena konstan, bernilai 0, atau tidak relevan. | 5 kolom dihapus. |
| `Variant`, `SKU`, `Served By` | Dihapus karena 100% kosong (`64.327` baris). | 3 kolom dihapus. |
| `Customer` | Dihapus dari seluruh berkas demi privasi pelanggan. | 1 kolom dihapus (terverifikasi 0 kolom `Customer`/telepon). |
| `Receipt Number` | Dipertahankan sebagai kunci struk untuk identifikasi dan penggabungan baris identik. | Dipertahankan. |
| `Category` | Struk `0-Nagih` dikeluarkan (kebijakan owner), dibuat fitur `Item_Flag`. | `392` baris (`98` struk) dikeluarkan; `61.317` Normal, `80` Bundle, `34` Custom Amount. |
| `Items` | Dibersihkan dari *leading/trailing whitespace* (total 15 kolom teks dibersihkan). | Dipertahankan. |
| `Quantity` | Baris identik per struk digabung dengan menjumlahkan kuantitas, dibuat `Merged_Row_Count`. | `2.504` baris digabung (`63.935` → `61.431` baris). |
| `Modifier Applied` | Diurai berdasarkan pemisah `\|` menjadi `Modifier_List` (nilai kosong diisi `"Tidak Ada"`). | Dipertahankan (`63.743` kosong pada data mentah). |
| `Discount Applied` | Nilai kosong diisi `"Tidak Ada"`. | Tidak ada nilai kosong (`54.350` baris diisi). |
| `Gross Sales`, `Discounts`, `Refunds`, `Net Sales` | Dipertahankan dan direkonsiliasi dengan data mentah (`max \|net_diff\| = 0.03 <= 0.5`). | Selisih Rp 0,00 pada 100% baris. |
| `Sales Type` | Dibersihkan dari spasi berlebih. | Dipertahankan. |
| `Payment Method` | Penyeragaman label *split payment* `Gopay;Cash` menjadi `Split (Gopay+Cash)`. | `33` baris diseragamkan. |
| `Event Type` | Menandai refund (`Is_Refund`), mendeteksi anomali (`Anomaly_Flag`), dan memisahkan arsip [`data/processed/refunds.csv`](data/processed/refunds.csv) pra-agregasi. | `149` baris × `25` kolom refund pra-agregasi (`137` baris sesudah agregasi); 4 kategori `Anomaly_Flag`. |
| `Reason of Refund` | Teks asli disimpan di `Reason_Raw`, dipetakan ke 7 kategori alasan baku (kosong → `"Tidak Ada"`) disertai `Refund_Type`. | `137` baris refund terklasifikasi rapi. |

**Keluaran Siap-Pakai NB00 (8/8 Asersi Integritas PASS):**
1. `sales_clean.csv` (`61.431 × 26`) — data bersih standar.
2. `sales_final.csv` (`61.431 × 24` kolom `snake_case` + `row_id`) — input Dashboard BI & database.
3. `sales_audit.csv` (`61.431 × 9`) — penelusuran audit (`row_id`, nomor struk, `merged_row_count`, `reason_raw`, `net_diff`).
4. `daily_item_demand.csv` (**`18.423 × 13`**: `267` hari × `69` menu) — mengecualikan `Custom Amount`, `Bundle`, `Kemungkinan Uji Coba`, dan `Outlier Gross` (termasuk struk 50 porsi *Mie Gebres* `3BOOCW`). Mencatat **`qty_payment = 98.236`**, **`qty_refund = -187`**, **`qty_net = 98.049`**, **`qty_gratis = 4.384`**, dan **9 menu sparse** (`<30` porsi: *Air Putih, Bakso Beranak, Bingo Cone, Ceker, Choco Melt, Crispy Balls, Markisa Stik, Mie Teriyaki, Mochi Vanila*).

---

### Tahap 1: Data Understanding, Segmentasi Volume & Klasifikasi ADI–$CV^2$ ([`01_data_understanding.ipynb`](notebooks/01_data_understanding.ipynb))
1. **Dimensi & Kelengkapan Panel:** Panel harian `data/daily_item_demand.csv` merupakan *balanced panel* berukuran **18.423 baris × 13 kolom**, memuat **69 produk** selama **267 hari kalender** berurutan (`2026-01-01` s/d `2026-09-24`), dengan **0 duplikasi** pada `['date', 'item_name']` dan **0 missing values** pada hari buka.
2. **Hari Tutup vs Permintaan Nol:** Terdapat **3 hari tutup operasional** — `2026-03-22` (Minggu — Idulfitri 1447H), `2026-03-23` (Senin — libur/cuti Idulfitri), dan `2026-05-27` (Rabu — Iduladha 1447H) — yang menyumbang seluruh **207 sel `NaN`** ($3 \times 69$). Pada `SARIMAX` (V4), hari tutup dibiarkan `NaN` agar ditangani *Kalman filter* secara natural, sedangkan pada `LSTM Multivariate` (dan eksplorasi kontinu NB01–NB03) diimputasi secara kausal dengan **Day-of-Week Median Imputation**. Nilai `0` pada **264 hari buka** dipertahankan sebagai nol riil.
3. **Target Variabel (`qty_payment`):** Dipilih sebagai target primer karena bahan baku fisik sudah terpakai di dapur meski terjadi *refund* pasca-pemasakan (total *refund* hanya **187 unit** atau **0,19%** dari **98.236 unit** `qty_payment`; `qty_net = 98.049`, rata-rata harian per sel `5.3928`, std `10.4758`, maks `212`).
4. **Segmentasi 2 Dimensi (`Volume Tier` × `ADI–CV²`, $N = 264$ hari buka):**
   - **Kuadran Volume (`categorize_demand_tiers`):**
     - **High Demand (14 produk, 20.3%):** Rata-rata $\ge 10$ porsi/hari (*Bakso Kecil, Mie Kuning/Putih, Es Teh/Lemontea Refill, Tahu, Bakso Urat Kecil, Mie Ayam, Somay, Bakso Isi Keju, Goreng Panjang, Kemasan, Bakso Goreng, Bakso Jamur, Goreng Kembang, Isi Telor Puyuh*).
     - **Medium Demand (20 produk, 29.0%):** Rata-rata $1.0$–$<10.0$ porsi/hari (hari nol $<90\%$).
     - **Low Demand (21 produk, 30.4%):** Rata-rata $<1.0$ porsi/hari (hari nol $<90\%$).
     - **Sparse Demand (14 produk, 20.3%):** Hari nol $\ge 90\%$ atau `is_sparse_item=True` (*Bakso Beranak, Bingo Cone, Choco Melt, Air Putih*, dll.).
   - **Klasifikasi Syntetos–Boylan–Croston (`classify_adi_cv2`, ambang $\text{ADI}=1.32$, $CV^2=0.49$):**
     - **Smooth (23 produk):** `14` High Demand + `9` Medium Demand → **SARIMAX**.
     - **Erratic (2 produk):** *Bakso Jumbo Merekah*, *Mie Gebres* (keduanya Medium Demand) → **SARIMAX + Safety Buffer**.
     - **Intermittent (32 produk):** `5` Medium (*Bakso Pedas* `67.8%` nol, *Bakso Mercon Besar* `38.3%` nol, *Es Teler Regular* `78.4%` nol, dll.) + `16` Low + `11` Sparse → **Made-to-Order / Stok Minimum**.
     - **Lumpy (12 produk):** `4` Medium (*Halus Special* `53.8%` nol, *Miki Miki Stik*, dll.) + `5` Low + `3` Sparse → **Made-to-Order / Static Safety Stock**.
5. **4 Produk Representatif Lintas Kuadran:**

| Produk | Kategori | Volume Tier | Kelas SBC | ADI | $CV^2$ | Total Porsi | Rata-rata/Hari | Zero % |
|---|---|---|---|---:|---:|---:|---:|---:|
| **Bakso Kecil** | Bakso | High Demand | Smooth | 1.0038 | 0.2064 | 13.578 | 51.43 | 0.38% |
| **Bakso Telur Asin** | Bakso | Medium Demand | Smooth | 1.1379 | 0.3575 | 656 | 2.48 | 12.12% |
| **Mie Spicy Barbeque** | Mie | Low Demand | Intermittent | 3.8261 | 0.4185 | 92 | 0.35 | 73.86% |
| **Bakso Beranak** | Bakso | Sparse Demand | Intermittent | 20.3077 | 0.0612 | 14 | 0.05 | 95.08% |

---

### Tahap 2: Exploratory Data Analysis (EDA) ([`02_exploratory_data_analysis.ipynb`](notebooks/02_exploratory_data_analysis.ipynb))
1. **Gambaran Umum & Distribusi Kategori:** Selama **264 hari operasional**, terjual **98.236 porsi** (rata-rata **372,11 porsi/hari**) dengan total omzet bersih panel **`Rp 540.461.734`**:
   - **Bakso:** `59.810` porsi (`60,9%` | `Rp 311.237.338`)
   - **Minuman:** `12.049` porsi (`12,3%` | `Rp 72.965.541`)
   - **Gorengan:** `11.233` porsi (`11,4%` | `Rp 42.544.629`)
   - **Mie:** `7.280` porsi (`7,4%` | `Rp 97.527.228`)
   - **Tambahan:** `5.185` porsi (`5,3%` | `Rp 13.166.896`)
   - **Ice Cream Aice:** `2.679` porsi (`2,7%` | `Rp 3.020.101`)
2. **Menu Terlaris (Top 5 — 40.096 porsi / 40,8% total volume):**
   - *Bakso Kecil* (`13.578` porsi; `51,4`/hari; `13,8%`), *Mie Kuning/Putih* (`8.100`; `30,7`/hari; `8,2%`), *Es Teh/Lemontea Refill* (`7.650`; `29,0`/hari; `7,8%`), *Tahu* (`5.567`; `21,1`/hari; `5,7%`), dan *Bakso Urat Kecil* (`5.201`; `19,7`/hari; `5,3%`).
3. **Tren Penjualan Bulanan (Jan–Sep 2026):**
   - Stabil di awal tahun: Jan (`10.644` | `343,4`/hari), Feb (`10.380` | `370,7`/hari), Mar (`10.542` | `363,5`/hari, 29 hari buka).
   - Memuncak pada **April (`13.412` | `447,1`/hari)** dan **Mei (`13.585` | `452,8`/hari)**.
   - Melandai pada Jun (`11.899` | `396,6`/hari), Jul (`10.351` | `333,9`/hari), hingga titik terendah bulan penuh pada **Agustus (`9.495` | `306,3`/hari)**; September parsial (24 hari) mencatat **`7.928` porsi (`330,3`/hari)**.
4. **Pembuktian Pola Musiman Mingguan:** Rata-rata permintaan naik dari **`355,60` porsi** (*std `103,56`*) pada *weekday* (Senin–Jumat) menjadi **`413,71` porsi** (*std `105,93`*) pada *weekend* (Sabtu–Minggu), atau lonjakan **`+16,34%`** (Welch's t-test $t = 4.0452, p = 8.81 \times 10^{-5}$; Mann-Whitney U 1-tail $U = 9370.0, p = 2.26 \times 10^{-5}$).

---

### Tahap 3: Analisis Deret Waktu (Time Series Analysis) ([`03_time_series_analysis.ipynb`](notebooks/03_time_series_analysis.ipynb))
1. **Dekomposisi Aditif ($s=7$):** Dipilih secara metodologis karena data mengandung nilai nol (menghindari *division by zero* model multiplikatif). Pada *Bakso Kecil*, komponen musiman $S_t$ terendah pada Senin (`-12` porsi) dan tertinggi pada Minggu (`+24` porsi); pada *Bakso Telur Asin* puncak akhir pekan `+1,8` porsi; sementara pada *Mie Spicy Barbeque* dan *Bakso Beranak* sinyal musiman sangat lemah.
2. **Uji Stasioneritas Augmented Dickey-Fuller (ADF):**
   - **4 Produk Representatif pada Level ($d=0$, seluruhnya stasioner pada $\alpha=5\%$):** *Bakso Kecil* (`ADF = -13.7582`, $p = 1.02 \times 10^{-25}$), *Bakso Telur Asin* (`ADF = -9.5154`, $p = 3.17 \times 10^{-16}$), *Mie Spicy Barbeque* (`ADF = -16.6540`, $p = 1.60 \times 10^{-29}$), dan *Bakso Beranak* (`ADF = -4.7848`, $p = 5.82 \times 10^{-5}$).
   - **Seluruh 25 Menu *Smooth/Erratic*:** Pada level ($d=0$), **16/25 menu (`64,0%`)** stasioner di $\alpha=5\%$ (**20/25 = `80,0%`** di $\alpha=10\%$), dan **25/25 menu (`100%`)** stasioner setelah *first differencing* ($d=1$, $p < 10^{-6}$).
3. **Correlogram ACF/PACF & Verifikasi `is_holiday`:**
   - ACF/PACF pada produk *Smooth* mengonfirmasi struktur musiman mingguan ($s=7$) di lag 7, 14, 21, 28 dan dinamika jangka pendek orde 1 (`ARMA(1,1)`).
   - Pada hari buka, **14 Hari Libur Nasional 2026** mencatat rata-rata **`449,14` porsi/hari** (*median `459,5`, std `102,42`*) dibanding **250 hari biasa** **`367,79` porsi/hari** (*median `364,0`, std `106,11`*) atau **`+22,12%`**, memvalidasi fitur kalender `is_holiday` bebas *data leakage*.

---

### Tahap 4: Pemodelan `SARIMAX` Seragam & Audit Eksogen V4 ([`04_sarimax_modeling.ipynb`](notebooks/04_sarimax_modeling.ipynb))
1. **Audit Variabel Eksogen (`EXOG_FEATURE_COLUMNS_V2`):** Menggunakan 7 fitur kalender *full rank* (`rank = 8 = 1 + 7` termasuk intersep), bebas multikolinearitas dan *data leakage*: **6 dummy hari** (`day_Monday`, `day_Tuesday`, `day_Wednesday`, `day_Thursday`, `day_Saturday`, `day_Sunday`, dengan **Jumat sebagai referensi**) + **`is_holiday`** (17 Hari Libur Nasional Indonesia 2026 di `src/preprocessing.py`). Hari toko tutup dibiarkan `NaN` (`3` hari) untuk `SARIMAX` dan diimputasi kausal (`0 NaN`) untuk `LSTM Multivariate`.
2. **Pembagian Periode Evaluasi & Catatan Kalender:**
   - `Pre-CV Train ([:-56])`: `2026-01-01` s/d `2026-07-30` (`holiday = 14`, `closed = 3`)
   - `Selection ([-56:-28])`: `2026-07-31` s/d `2026-08-27` (`holiday = 2`, `closed = 0`)
   - `Holdout ([-28:])`: `2026-08-28` s/d `2026-09-24` (`holiday = 0`, `closed = 0`)
   - `Horizon 7 Hari`: `2026-09-25` s/d `2026-10-01` (`holiday = 0`, `closed = 0`)
   - *Catatan:* Karena `is_holiday = 0` di seluruh Holdout & Horizon 7 hari, selisih akurasi pada Holdout murni menguji kontribusi **6 dummy hari**, sedangkan efek `is_holiday` diestimasi dari 16 tanggal merah pada fase pra-holdout.
3. **Spesifikasi Tunggal 25 Menu Rutin ([`outputs/best_model_parameters_v4.csv`](outputs/best_model_parameters_v4.csv)):** Seluruh **25 menu *Smooth/Erratic*** memakai **`SARIMAX(1,0,1)(0,0,0)[7]`** ($d = 0, D = 0$, skala asli `none`) dengan konvergensi MLE **`25/25` (`100%`)** pada 239 hari pra-holdout (`2026-01-01` s/d `2026-08-27`), sedangkan **44 menu *Intermittent/Lumpy*** diarahkan ke kebijakan **Made-to-Order / Stok Minimum**.
4. **Koefisien Variabel Eksogen & Diagnostik Residual (`Bakso Kecil`, Pra-Holdout, $n = 236$, `arma_df = 2`):**

| Variabel | Koefisien (porsi) | Std. Error | $p$-value | Keterangan |
|---|---:|---:|---:|---|
| `intercept` | `+0.6586` | 0.8400 | 0.4330 | Baseline hari Jumat |
| `day_Monday` | `-0.1701` | 6.2385 | 0.9782 | Tidak berbeda signifikan vs Jumat |
| `day_Tuesday` | `+1.7088` | 5.9937 | 0.7756 | Tidak berbeda signifikan vs Jumat |
| `day_Wednesday` | `+8.8345` | 5.6542 | 0.1182 | Cenderung naik |
| `day_Thursday` | `-0.2243` | 5.8517 | 0.9694 | Tidak berbeda signifikan vs Jumat |
| **`day_Saturday`** | **`+11.8182`** | **5.0719** | **`0.0198`** | **Signifikan ($\alpha = 5\%$)** |
| **`day_Sunday`** | **`+18.5580`** | **5.8836** | **`0.0016`** | **Signifikan ($\alpha = 1\%$)** |
| **`is_holiday`** | **`+12.1183`** | **5.9705** | **`0.0424`** | **Signifikan ($\alpha = 5\%$)** |

   - **Diagnostik Residual:** `Mean = 0.6163`, `Std = 21.7207`, `ACF Lag 1 = 0.0693`, `ACF Lag 7 = -0.0121`.
   - **Uji Ljung-Box:** Lag 7 (`df=5`: $Q = 3.2074, p = 0.6680 > 0.05$) dan Lag 14 (`df=12`: $Q = 6.3260, p = 0.8988 > 0.05$) → residual terbukti **White Noise**.
   - **Uji Jarque-Bera:** $JB = 1219.1264$ ($p < 0.0001$), *skewness* $= +1.8997$, *kurtosis* $= 13.4663$ → normalitas ditolak akibat lonjakan outlier positif.

---

### Tahap 5: Validasi 8-Fold Rolling-Origin (3 Model Inti) & Proyeksi 7 Hari ([`05_forecasting_evaluation.ipynb`](notebooks/05_forecasting_evaluation.ipynb))
Ringkasan agregat 28 hari holdout (Folds 5–8: `2026-08-28` s/d `2026-09-24`) dari [`outputs/evaluation_summary_v4.csv`](outputs/evaluation_summary_v4.csv) (konvergensi 8-fold SARIMAX: **`200/200` / `100%`**; visualisasi: [`05_model_barchart_v4.png`](outputs/figures/05_model_barchart_v4.png), [`05_holdout_comparison_v4.png`](outputs/figures/05_holdout_comparison_v4.png), [`05_holdout_actual_vs_pred_v4.png`](outputs/figures/05_holdout_actual_vs_pred_v4.png)):

**1. Perbandingan 3 Model Inti pada 25 Menu Rutin (*Smooth/Erratic*, Skala Asli):**

| Model | Eksogen | Mean MAE | Mean RMSE | Mean Bias | Mean MASE | Mean RMSSE | Mean TotalError7D | Mean WAPE (%) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **`SARIMAX(1,0,1)(0,0,0)[7]`** | Ya | **4.2015** | **5.1699** | **+0.1978** | **0.6434** | **0.5843** | **14.6804** | **49.07%** |
| **`LSTM Multivariate`** *(5 seed)* | Ya | 4.5103 | 5.4454 | +1.5461 | 0.6842 | 0.6150 | 16.3491 | 52.18% |
| **`Seasonal Naive`** *(baseline)* | Tidak | 5.6157 | 6.8845 | -0.6643 | 0.8674 | 0.7936 | 14.6900 | 63.50% |

- *Stabilitas 5-seed individu `LSTM Multivariate`:* `MASE = 0.7099 ± 0.0177` | `MAE = 4.6732 ± 0.1655`.
- *Catatan Khusus Item `Kemasan` (Holdout):* `SARIMAX` (`MASE = 0.7260`, `MAE = 5.5830`, `WAPE = 85.40%`) juga unggul atas `LSTM Multivariate` (`MASE = 0.9123`, `WAPE = 107.79%`) dan `Seasonal Naive` (`MASE = 0.9984`, `WAPE = 108.15%`).
- *Catatan Metrik:* **WAPE** dan **MASE** digunakan sebagai pengganti **MAPE** karena data harian per menu mengandung angka nol ($y_t = 0$) dan volume kecil yang membuat MAPE tidak terdefinisi ($\infty$) atau meledak secara tidak proporsional.

**2. Uji Signifikansi Wilcoxon Signed-Rank (Holdout MASE, $n = 25$, hari holdout identik — $p$-value indikatif):**

| Perbandingan | Median A | Median B | Mean A | Mean B | Stat $W$ | $p$-value | Signifikan ($\alpha=5\%$) |
|---|---:|---:|---:|---:|---:|---:|---|
| **`SARIMAX` vs `LSTM Multivariate`** | 0.6809 | 0.7266 | 0.6434 | 0.6842 | 33.0 | **`0.0002`** | Ya (`SARIMAX` unggul) |
| **`SARIMAX` vs `Seasonal Naive`** | 0.6809 | 0.8886 | 0.6434 | 0.8674 | 2.0 | **`< 0.0001`** | Ya (`SARIMAX` unggul) |
| **`LSTM Multivariate` vs `Seasonal Naive`** | 0.7266 | 0.8886 | 0.6842 | 0.8674 | 1.0 | **`< 0.0001`** | Ya (`LSTM` unggul) |

**3. Proyeksi Belanja 7 Hari ke Depan (`2026-09-25` s/d `2026-10-01` — [`outputs/forecast_7_days_v4.csv`](outputs/forecast_7_days_v4.csv) & [`outputs/forecast_weekly_v4.csv`](outputs/forecast_weekly_v4.csv)):**
- **Aturan Produksi Tunggal:** Seluruh **25 menu rutin** di-forecast menggunakan **`SARIMAX`**, sedangkan **44 menu *Intermittent/Lumpy*** dikelola secara operasional (*Made-to-Order / Stok Minimum*).
- **Empirical Coverage Holdout (*Pooled* dari Folds 1–4, $N = 100$):** `Cov@P80 = 67.00%` | `Cov@P90 = 92.00%`.
- **Sanity Check Mingguan (25 Menu Rutin):**
  - Aktual 4 Minggu Terakhir: **`1.961,50` porsi/minggu** *(Baseline Jan–Sep: `2.353,24` porsi/minggu)*.
  - Forecast Mean Raw: **`2.121,82` porsi** (**`+8,17%`** vs 4 minggu terakhir), `Ceil(Weekly Sum) = 2.137`.
  - Buffer stok aman (*pooled weekly quantiles*): **`Pooled P80 = 2.424` porsi** dan **`Pooled P90 = 2.630` porsi** (**`+34,08%`** vs 4 minggu terakhir).
- **Top-10 Menu Rutin Mingguan (`SARIMAX`):**

| Menu | Forecast Raw | Forecast Ceil | Pooled P80 | Pooled P90 | Aktual 4w Terakhir | Selisih vs 4w |
|---|---:|---:|---:|---:|---:|---:|
| **Bakso Kecil** | 349.55 | 350 | 392 | 422 | 329.00 | +20.55 |
| **Mie Kuning/Putih** | 203.40 | 204 | 229 | 247 | 180.50 | +22.90 |
| **Es Teh/Lemontea Refill** | 163.21 | 164 | 187 | 204 | 141.75 | +21.46 |
| **Bakso Urat Kecil** | 127.33 | 128 | 144 | 155 | 108.75 | +18.58 |
| **Tahu** | 126.83 | 127 | 144 | 157 | 114.00 | +12.83 |
| **Mie Ayam** | 121.77 | 122 | 138 | 149 | 133.50 | -11.73 |
| **Bakso Isi Keju** | 120.18 | 121 | 135 | 146 | 118.75 | +1.43 |
| **Somay** | 109.32 | 110 | 125 | 136 | 100.75 | +8.57 |
| **Goreng Panjang** | 87.75 | 88 | 98 | 106 | 77.75 | +10.00 |
| **Bakso Urat Jumbo** | 79.66 | 80 | 90 | 97 | 76.00 | +3.66 |

---

## 4. Implementasi Bisnis: Integrasi ke Bill of Materials (BOM) & Dashboard BI

Hasil proyeksi porsi pada [`outputs/forecast_7_days_v4.csv`](outputs/forecast_7_days_v4.csv) diintegrasikan ke [`bom_engine.py`](bom_engine.py) (SSoT v3.0) lewat [`run_daily_shopping.py`](run_daily_shopping.py) dan modul **03. Predictive Analytics** di [`app.py`](app.py):

$$\text{Kebutuhan Bersih } j = \max\Big(0,\; \big(\text{Kebutuhan Kotor}_j + \text{Min Stock}_j\big) - \text{Sisa Stok}_j\Big)$$

- **Ekspansi Resep 2-Tingkat:** Kebutuhan adonan setengah jadi (`SF001` / `ING023`, `6.214` gram/batch) dipecah otomatis ke 18 bahan baku penyusunnya (`ING001`–`ING018`), lalu digabung dengan bahan isian/pendukung (`ING019`–`ING022`) dan dibulatkan ke atas (`ceil`) ke satuan beli pasar (`purchase_unit`).
- **Status Cakupan Master BOM Seed:** Master data [`data/seed/menus.csv`](data/seed/menus.csv) mencakup **5 menu jadi** (`FG001`–`FG005`) plus `SF001` *Adonan Bakso*, sedangkan pada aplikasi web Next.js di root repositori, Owner sudah dapat menambah/mengedit resep BOM seluruh 25+ menu secara langsung melalui tab **Stok → Resep Menu / BOM**.

---

## 5. Panduan Menjalankan Ulang (Reproducibility Guide)

### Prasyarat Lingkungan
```bash
# Pastikan Python 3.10+ terpasang, dijalankan dari folder data-science/
cd data-science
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
# Hitung rekomendasi belanja dari hasil forecast V4
# Pilihan --col: forecast_mean, p80_daily_share, p90_daily_share, forecast, forecast_rounded, forecast_safe_stock
python run_daily_shopping.py --date 2026-09-25 --col forecast_mean --demand-factor 1.0

# Jalankan 17 unit test BOM Engine
pytest -v test_bom_engine.py
```

### 3. Menjalankan Dashboard Business Intelligence (Streamlit)
```bash
streamlit run app.py
```
*(Jika `data/processed/sales_final.csv` belum ada secara lokal, unggah file CSV transaksi langsung melalui tombol **Upload CSV** di bilah atas dashboard).*
