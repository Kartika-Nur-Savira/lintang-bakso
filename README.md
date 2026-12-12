# Perbandingan Algoritma LSTM Dan SARIMAX Untuk Demand Forecast
## Studi Komparasi Pemodelan Deret Waktu Parametrik vs Deep Learning
**Studi Kasus Bisnis:** Warung Bakso Lintang (Ketintang, Surabaya)  
**Tujuan Penelitian:** Membandingkan akurasi dan karakteristik algoritma **Long Short-Term Memory (`LSTM Multivariate`)**, **`SARIMAX`**, dan *baseline* **`Seasonal Naive`** untuk peramalan permintaan menu rutin harian (7 hari ke depan) serta integrasinya ke *Bill of Materials* (BOM) dapur.  
**Dataset Utama:** [`data/daily_item_demand.csv`](data/daily_item_demand.csv) (18.423 baris, 69 produk, 267 hari kalender harian: 264 hari buka + 3 hari tutup, Jan–Sep 2026)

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
- **`SARIMAX` mengungguli `LSTM Multivariate` secara signifikan:** Pada input variabel eksogen yang identik, `SARIMAX` (`MASE = 0.6434`) lebih akurat dibanding `LSTM Multivariate` 5-seed (`MASE = 0.6842`, `MAE = 4.5103`, `WAPE = 52.18%`, `Bias = +1.5461`; Wilcoxon signed-rank $W = 33.0, p = 0.0002$).
- **Jauh mengungguli baseline `Seasonal Naive`:** Baik `SARIMAX` maupun `LSTM Multivariate` mengalahkan `Seasonal Naive` (`MASE = 0.8674`, `MAE = 5.6157`, `WAPE = 63.50%`) secara signifikan (masing-masing Wilcoxon $p < 0.0001$).
- **Efek Eksogen Terbukti pada Menu Utama (*Bakso Kecil*):** Hari Minggu (`+18.56` porsi, $p = 0.0016$), Sabtu (`+11.82` porsi, $p = 0.0198$), dan Hari Libur Nasional (`+12.12` porsi, $p = 0.0424$) menaikkan permintaan secara signifikan dibanding hari acuan Jumat.

> **Rekomendasi Riset Lanjutan:** Untuk memanfaatkan kekuatan deep learning (*LSTM / DeepAR / TFT*) secara penuh di masa mendatang, disarankan menunggu akumulasi data minimal **2–3 tahun ($>1.000$ hari)** dengan pendekatan *Global Forecasting Model* lintas seluruh menu secara simultan.

---

## 2. Struktur Proyek

```text
lintang-bakso/
├── data/
│   ├── raw/
│   │   └── sales_report.csv                  # Data transaksi mentah dari mesin kasir APOS
│   ├── processed/
│   │   ├── sales_clean.csv                   # Dataset hasil cleaning (61.431 baris x 26 kolom)
│   │   ├── sales_final.csv                   # Dataset transaksi granular untuk dashboard BI (61.431 baris x 24 kolom)
│   │   ├── sales_audit.csv                   # Dataset jejak audit & rekonsiliasi keuangan
│   │   ├── refunds.csv                       # Data audit transaksi refund (149 baris pra-agregasi)
│   │   └── dropped_nagih.csv                 # Arsip transaksi uji coba warkop 0-Nagih (392 baris)
│   ├── seed/
│   │   ├── ingredients.csv                   # Master 22 bahan baku + 1 setengah jadi (SSoT v3.0)
│   │   ├── menus.csv                         # Master menu BOM (SF001 + FG001..FG005)
│   │   ├── recipe_items.csv                  # Matriks gramasi resep 2 tingkat
│   │   └── id_referensi.csv                  # Pemetaan UUID <-> kode sederhana (ING/MNU/FG)
│   └── daily_item_demand.csv                 # Panel harian (18.423 baris: 267 hari x 69 menu)
│
├── notebooks/
│   ├── 00_cleaning_sales.ipynb               # Audit & cleaning data kasir APOS
│   ├── 01_data_understanding.ipynb           # Integritas panel, volume tier & klasifikasi ADI-CV2
│   ├── 02_exploratory_data_analysis.ipynb    # Analisis tren agregat, kategori, weekday vs weekend
│   ├── 03_time_series_analysis.ipynb         # Dekomposisi aditif, uji ADF & correlogram ACF/PACF
│   ├── 04_sarimax_modeling.ipynb             # Spesifikasi SARIMAX seragam, audit eksogen & diagnostik residual
│   └── 05_forecasting_evaluation.ipynb       # Rolling-Origin CV 8-fold (3 model inti) & proyeksi 7 hari (SARIMAX)
│
├── outputs/
│   ├── best_model_parameters_v4.csv          # Spesifikasi SARIMAX 25 menu rutin & routing 44 menu intermittent
│   ├── evaluation_results_v4.csv             # Metrik per-fold 25 menu rutin x 8 folds x 3 model inti
│   ├── evaluation_summary_v4.csv             # Ringkasan holdout 28 hari (Seasonal Naive, SARIMAX, LSTM Multivariate)
│   ├── forecast_7_days_v4.csv                # Proyeksi harian 7 hari ke depan 25 menu rutin (SARIMAX)
│   ├── forecast_weekly_v4.csv                # Proyeksi mingguan + buffer stok aman Pooled P80/P90
│   ├── daily_shopping_recommendation.json    # Output daftar belanja harian dari BOM Engine
│   ├── dashboard_bi_preview.html             # Pratinjau dashboard HTML interaktif (Chart.js + PapaParse)
│   ├── embedded_baseline.js                  # Baseline data (granularitas jam) untuk pratinjau HTML
│   └── figures/                              # Visualisasi riset resolusi tinggi (150 DPI)
│
├── src/
│   ├── __init__.py                           # Package initializer
│   ├── preprocessing.py                      # Pemuatan data, imputasi hari tutup, ADI-CV2, fitur eksogen V2
│   ├── modeling.py                           # Estimasi SARIMAX, diagnostik residual, PyTorch LSTM Multivariate
│   └── evaluation.py                         # MAE/RMSE/WAPE/MASE/Bias, Wilcoxon & Rolling-Origin CV 8-fold
│
├── app.py                                    # Aplikasi Dashboard Business Intelligence (Streamlit)
├── bom_engine.py                             # Mesin kalkulasi Bill of Materials 2-tingkat (SSoT v3.0)
├── run_daily_shopping.py                     # Pipeline penghubung forecast_7_days.csv -> BOM Engine
├── test_bom_engine.py                        # 17 unit test suite untuk BOM Engine
├── PRD.md                                    # Dokumen Persyaratan Produk (PRD v1.1)
├── cleaning_report.md                        # Laporan audit pembersihan data kasir APOS
├── requirements.txt                          # Daftar dependensi Python proyek
└── README.md                                 # Laporan komprehensif penelitian & operasional bisnis
```

---

## 3. Metodologi Penelitian & Ringkasan Hasil

### Tahap 1: Data Understanding, Segmentasi Volume & Klasifikasi ADI–$CV^2$
1. **Dimensi & Kelengkapan Panel:** Dataset [`data/daily_item_demand.csv`](data/daily_item_demand.csv) merupakan *balanced panel* berukuran **18.423 baris $\times$ 13 kolom**, memuat 69 produk selama 267 hari kalender (01 Januari s/d 24 September 2026), dengan 0 duplikasi pada `['date', 'item_name']`.
2. **Hari Tutup vs Permintaan Nol:** Terdapat 3 hari tutup operasional resmi (22–23 Maret: Nyepi, 27 Mei: Waisak $\rightarrow$ 207 sel `NaN`). Nilai ini diimputasi dengan **Day-of-Week Median Imputation** disertai variabel eksogen biner `is_open`, sementara nilai `0` pada 264 hari buka dipertahankan sebagai nol riil.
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

### Tahap 2: Exploratory Data Analysis (EDA)
1. **Dominasi Kategori:** Kategori **Bakso menyumbang 55.4%** total volume porsi (54.407 porsi), disusul Minuman (17.5%), Gorengan (13.3%), dan Mie (8.4%).
2. **Pembuktian Pola Musiman Mingguan:** Rata-rata penjualan harian naik dari **330.9 porsi pada weekday (Senin–Jumat)** menjadi **475.3 porsi pada weekend (Sabtu–Minggu)**, atau lonjakan **+43.6%** (Welch's t-test $t = 11.84, p = 2.19 \times 10^{-24}$; Mann-Whitney U $p = 1.05 \times 10^{-21}$).

---

### Tahap 3: Analisis Deret Waktu (Time Series Analysis)
1. **Dekomposisi Aditif ($s=7$):** Dipilih karena data mengandung angka nol (menghindari *division by zero* model multiplikatif). Pada *Bakso Kecil*, komponen musiman $S_t$ terendah pada Senin (-12 porsi) dan tertinggi pada Minggu (+24 porsi).
2. **Uji Stasioneritas ADF:** Pada level ($d=0$), *Bakso Kecil* menghasilkan ADF $-3.82$ ($p = 0.0027 < 0.05$); dengan *seasonal differencing* ($D=1, s=7$) ADF mencapai $-7.45$ ($p < 10^{-10}$).
3. **Correlogram ACF & PACF:** ACF menunjukkan *spikes* musiman kuat pada lag 7, 14, 21, dan 28; PACF terpotong setelah lag 7, mengarahkan kandidat orde Box-Jenkins di sekitar $(p, d, q)(P, D, Q)_7$.

---

### Tahap 4: Pemodelan `SARIMAX` Seragam & Audit Eksogen (Pra-Holdout, Anti-Leakage)
1. **Audit Variabel Eksogen (`EXOG_FEATURE_COLUMNS_V2`):** Menggunakan 7 fitur kalender *full rank* bebas multikolinearitas dan diketahui di muka: **6 dummy hari** (`day_Monday` s/d `day_Sunday` dengan Jumat sebagai referensi) + **`is_holiday`** (17 Hari Libur Nasional Indonesia 2026 SKB 3 Menteri). Variabel pasca-transaksi (`discount_applied`, harga efektif, `n_receipts`, dll.) **tidak dipakai** untuk mencegah *data leakage*, dan harga paten per menu tidak dimasukkan karena bernilai konstan (*varians = 0*) pada pemodelan per item.
2. **Spesifikasi Tunggal 25 Menu Rutin ([`outputs/best_model_parameters_v4.csv`](outputs/best_model_parameters_v4.csv)):** Dijalankan eksklusif pada 239 hari pra-holdout (`2026-01-01` s/d `2026-08-27`). Seluruh **25 produk *Smooth/Erratic*** memakai **`SARIMAX(1,0,1)(0,0,0)[7]`** ($D = 0$, skala asli `none`) dengan konvergensi MLE **`25/25` (`100%`)**, sementara **44 produk *Intermittent/Lumpy*** diarahkan ke kebijakan **Made-to-Order / Stok Minimum**.
3. **Diagnostik Residual (`Bakso Kecil`, Pra-Holdout, $n = 236$, `arma_df = 2`):**
   - **Uji Ljung-Box:** Lag 7 ($Q = 3.2074, p = 0.6680 > 0.05$) dan Lag 14 ($Q = 6.3260, p = 0.8988 > 0.05$) $\rightarrow$ residual terbukti **White Noise**.
   - **Uji Jarque-Bera:** $JB = 1.219,13$ ($p < 0.0001$), *skewness* $= +1.90$, *kurtosis* $= 13.47$ akibat lonjakan outlier positif.

---

### Tahap 5: Validasi 8-Fold Rolling-Origin (25 Menu Rutin, 3 Model Inti) & Proyeksi 7 Hari ke Depan
Ringkasan agregat 28 hari holdout (Folds 5–8: `2026-08-28` s/d `2026-09-24`) dari [`outputs/evaluation_summary_v4.csv`](outputs/evaluation_summary_v4.csv):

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

**3. Proyeksi Belanja 7 Hari ke Depan (`outputs/forecast_7_days_v4.csv` & `outputs/forecast_weekly_v4.csv`):**
- **Aturan Produksi Tunggal:** Seluruh **25 menu rutin** di-forecast menggunakan **`SARIMAX`**, sedangkan **44 menu jarang laku / non-aktif** dikelola dengan kebijakan *Made-to-Order / Stok Minimum*.
- **Sanity Check Mingguan (`2026-09-25` s/d `2026-10-01`):**
  - Total forecast rata-rata 25 menu rutin: **`2.121,82` porsi** (`Ceil = 2.137`, **`+8,17%`** dibanding rata-rata aktual 4 minggu terakhir `1.961,50` porsi/minggu).
  - Buffer stok aman mingguan (*pooled weekly quantiles*): **`Pooled P80 = 2.424` porsi** (`Cov@P80 = 67.00%`) dan **`Pooled P90 = 2.630` porsi** (`Cov@P90 = 92.00%`).
  - Top-5 menu rutin mingguan (`SARIMAX`): *Bakso Kecil* (`350` porsi; `P90 = 422`), *Mie Kuning/Putih* (`204`; `P90 = 247`), *Es Teh/Lemontea Refill* (`164`; `P90 = 204`), *Bakso Urat Kecil* (`128`; `P90 = 155`), *Tahu* (`127`; `P90 = 157`).

---

## 4. Implementasi Bisnis: Integrasi ke Bill of Materials (BOM) & Dashboard BI

Hasil proyeksi porsi pada [`outputs/forecast_7_days.csv`](outputs/forecast_7_days.csv) diintegrasikan ke [`bom_engine.py`](bom_engine.py) (SSoT v3.0) lewat [`run_daily_shopping.py`](run_daily_shopping.py) dan modul **03. Predictive Analytics** di [`app.py`](app.py):

$$\text{Kebutuhan Bersih } j = \max\Big(0,\; \big(\text{Kebutuhan Kotor}_j + \text{Min Stock}_j\big) - \text{Sisa Stok}_j\Big)$$

- **Ekspansi Resep 2-Tingkat:** Kebutuhan adonan setengah jadi (`SF001` / `ING023`, 6.214 gram/batch) dipecah otomatis ke 18 bahan baku penyusunnya (`ING001`–`ING018`), lalu digabung dengan bahan isian/pendukung (`ING019`–`ING022`) dan dibulatkan ke atas (`ceil`) ke satuan beli pasar (`purchase_unit`).
- **Status Cakupan Master BOM Saat Ini:** Master data [`data/seed/menus.csv`](data/seed/menus.csv) saat ini mencakup **5 menu jadi** (`FG001`–`FG005`) plus `SF001` *Adonan Bakso*, sedangkan 64 menu lainnya masih tercatat di `unmapped_menus` (serta baru 2 bahan baku di [`data/seed/ingredients.csv`](data/seed/ingredients.csv) yang terisi `estimated_price`). Melengkapi resep minimal untuk 14 menu *High Demand* merupakan langkah lanjutan utama agar daftar belanja mencakup seluruh menu terlaris.

---

## 5. Panduan Menjalankan Ulang (Reproducibility Guide)

### Prasyarat Lingkungan
```bash
# Pastikan Python 3.10+ terpasang
pip install -r requirements.txt
```

### 1. Eksekusi Notebook Riset
Buka dan jalankan berurutan dari folder `notebooks/`:
- `00_cleaning_sales.ipynb`
- `01_data_understanding.ipynb`
- `02_exploratory_data_analysis.ipynb`
- `03_time_series_analysis.ipynb`
- `04_sarimax_modeling.ipynb`
- `05_forecasting_evaluation.ipynb`

### 2. Menjalankan Pipeline Daftar Belanja (BOM Engine) & Unit Tests
```bash
# Hitung rekomendasi belanja dari hasil forecast
python run_daily_shopping.py --date 2026-09-25 --col forecast_rounded --demand-factor 1.0

# Jalankan 17 unit test BOM Engine
pytest -v test_bom_engine.py
```

### 3. Menjalankan Dashboard Business Intelligence (Streamlit)
```bash
streamlit run app.py
```
