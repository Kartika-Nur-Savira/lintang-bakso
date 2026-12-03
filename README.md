# Perbandingan Algoritma LSTM Dan SARIMAX Untuk Demand Forecast
## Studi Komparasi Pemodelan Deret Waktu Parametrik vs Deep Learning
**Studi Kasus Bisnis:** Warung Bakso Lintang (Ketintang, Surabaya)  
**Tujuan Penelitian:** Membandingkan akurasi dan karakteristik algoritma Long Short-Term Memory (LSTM) dengan keluarga model Seasonal Autoregressive Integrated Moving Average (SARIMA / SARIMAX) untuk peramalan permintaan menu harian (7 hari ke depan) serta integrasinya ke *Bill of Materials* (BOM) dapur.  
**Dataset Utama:** [`data/daily_item_demand.csv`](data/daily_item_demand.csv) (18.423 baris, 69 produk, 267 hari kalender harian: 264 hari buka + 3 hari tutup, Jan–Sep 2026)

---

## 1. Executive Summary & Jawaban Riset

### Pertanyaan 1 (Eksperimen A): Apakah penambahan variabel eksogen meningkatkan akurasi demand forecasting?
Berdasarkan rancangan **Eksperimen A (`SARIMA` tanpa eksogen vs `SARIMAX` dengan eksogen kalender: `is_weekend`, `is_open`, `is_holiday` SKB 3 Menteri 2026, dan dummy `day_name`)** menggunakan validasi *Rolling-Origin* 4 fold (28 hari uji, `2026-08-28` s/d `2026-09-24`) di seluruh **69 produk**:
- **Secara keseluruhan (69 produk):** `SARIMA` univariat mencatat rata-rata error lebih rendah (WAPE **92.84%**, MAE **1.9970**) dibanding `SARIMAX` (WAPE **114.94%**, MAE **2.0253**), dengan `SARIMAX` menang hanya di **18/69 produk** (Wilcoxon WAPE $p = 0.0006$).
- **Pada 25 produk *Continuous* (`Smooth` + `Erratic`):** Kinerja `SARIMA` (WAPE **45.12%**, MAE **4.2089**) dan `SARIMAX` (WAPE **45.64%**, MAE **4.2259**) hampir seimbang dan tidak berbeda signifikan secara statistik (`SARIMAX` menang di **10/25 produk**, Wilcoxon WAPE $p = 0.4758$). Hal ini karena komponen musiman $(P,D,Q)_7$ pada `SARIMA` sudah menangkap siklus mingguan 7 hari secara efisien pada sampel $N=267$.
- **Pada 44 produk *Intermittent / Lumpy*:** Penambahan 8 parameter eksogen pada `SARIMAX` menyebabkan *overfitting* dan menaikkan WAPE menjadi **154.32%** vs **119.96%** pada `SARIMA` (Wilcoxon $p = 0.0004$).
- **Kesimpulan Eksperimen A:** Penambahan variabel eksogen kalender **tidak meningkatkan akurasi secara universal**; kontribusinya bersifat selektif pada sebagian item kontinu (`10/25` item), sementara pada item berfrekuensi nol tinggi `SARIMA` univariat lebih stabil.

---

### Pertanyaan 2 (Eksperimen B): Apakah SARIMAX atau LSTM Multivariate lebih unggul dengan input sebanding?
Pada **Eksperimen B (`SARIMAX` vs `LSTM Multivariate`)**, kedua model menerima **himpunan variabel eksogen kalender yang identik** dengan *scaling* eksklusif pada data latih per fold (`MinMaxScaler`) dan *inverse transform* sebelum evaluasi:
- **Pada 25 produk *Continuous* (`Smooth` + `Erratic`):** **`SARIMAX` unggul signifikan secara statistik atas `LSTM Multivariate`** baik dari rata-rata WAPE (**45.64%** vs **49.04%**, Wilcoxon $p = 0.0283$) maupun MAE (**4.2259** vs **4.5659**, Wilcoxon $p = 0.0219$), menang di **18/25 produk** (*win rate* 72%). `LSTM Multivariate` juga cenderung memiliki bias positif (`+1.21` porsi vs `-0.85` pada `SARIMAX`).
- **Perbandingan dengan LSTM Univariat Sebelumnya:** Penambahan variabel eksogen pada `LSTM Multivariate` membuat performa deep learning jauh lebih kompetitif pada item bervolume tinggi (mis. pada *Bakso Kecil* mencapai WAPE 28-hari **35.99%** vs **36.93%** SARIMAX, dan pada *Bakso Telur Asin* membaik dari WAPE ~66% menjadi **51.66%**), namun secara statistik lintas produk **`SARIMAX` tetap lebih unggul dan konsisten** untuk ukuran sampel $N=267$.

> **Rekomendasi Riset Lanjutan:** Untuk memanfaatkan kekuatan deep learning (*LSTM / DeepAR / TFT*) secara penuh di masa mendatang, disarankan menunggu akumulasi data minimal **2–3 tahun ($>1.000$ hari)** dengan pendekatan *Global Forecasting Model* lintas seluruh 69 produk secara simultan.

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
│   ├── 04_sarimax_modeling.ipynb             # Controlled Grid Search & 4-panel diagnostik residual
│   └── 05_forecasting_evaluation.ipynb       # Rolling-Origin CV (4 folds) & proyeksi 7 hari ke depan
│
├── outputs/
│   ├── best_model_parameters.csv             # Parameter pra-test SARIMA & SARIMAX seluruh 69 produk
│   ├── evaluation_results.csv                # Metrik per-fold 69 produk x 4 folds x 5 model
│   ├── evaluation_summary_all_items.csv      # Ringkasan evaluasi 28 hari & model terbaik OOS per produk
│   ├── evaluation_daily_predictions.csv      # Prediksi harian out-of-sample untuk plot Actual vs Predicted
│   ├── forecast_7_days.csv                   # Proyeksi 7 hari ke depan + 95% CI + Safety Stock (483 baris)
│   ├── daily_shopping_recommendation.json    # Output daftar belanja harian dari BOM Engine
│   ├── dashboard_bi_preview.html             # Pratinjau dashboard HTML interaktif (Chart.js + PapaParse)
│   ├── embedded_baseline.js                  # Baseline data (granularitas jam) untuk pratinjau HTML
│   └── figures/                              # Visualisasi riset resolusi tinggi (150 DPI)
│
├── src/
│   ├── __init__.py                           # Package initializer
│   ├── preprocessing.py                      # Pemuatan data, imputasi hari tutup, ADI-CV2, fitur eksogen
│   ├── modeling.py                           # Estimasi SARIMA/SARIMAX, grid search, diagnostik, PyTorch LSTM
│   └── evaluation.py                         # MAE/RMSE/WAPE/Bias, Croston SBA & Rolling-Origin CV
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
     - **Smooth (23 produk):** 14 *High Demand* + 9 *Medium Demand* $\rightarrow$ ideal untuk **SARIMA / SARIMAX**.
     - **Erratic (2 produk):** *Bakso Jumbo Merekah*, *Mie Gebres* $\rightarrow$ **SARIMA / SARIMAX + Safety Buffer**.
     - **Intermittent (32 produk):** 5 *Medium Demand* (mis. *Bakso Pedas* 67.8% nol, *Es Teler Regular* 78.4% nol) + 16 *Low* + 11 *Sparse* $\rightarrow$ **Croston SBA / Made-to-Order**.
     - **Lumpy (12 produk):** 4 *Medium* + 5 *Low* + 3 *Sparse* $\rightarrow$ **Croston SBA / Static Safety Stock**.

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

### Tahap 4: Pemodelan SARIMA vs SARIMAX & Audit Eksogen (Pra-Test, Anti-Leakage)
1. **Audit Variabel Eksogen (`EXOG_FEATURE_COLUMNS`):** Menggunakan 8 fitur kalender/operasional *full rank* bebas multikolinearitas dan diketahui di muka: `is_weekend`, `is_open`, `is_holiday` (Hari Libur Nasional 2026 SKB 3 Menteri, +22.1% lift permintaan pada hari libur buka), dan 5 dummy hari (`day_Monday`–`day_Thursday`, `day_Saturday`). Variabel `discount_applied` (`is_promo`) dari `sales_final.csv` diaudit dan **tidak dipakai** karena bersifat *post-hoc* transaksional (tercatat di 264/264 hari buka tanpa jadwal kalender ke depan).
2. **Grid Search Pra-Test 69 Produk ([`outputs/best_model_parameters.csv`](outputs/best_model_parameters.csv)):** Dijalankan **eksklusif pada 239 hari pra-test** (`2026-01-01` s/d `2026-08-27`) agar tidak menyentuh data uji. Berdasarkan AIC pra-test, **64 produk** memilih orde `SARIMA` dan **5 produk** memilih orde `SARIMAX`, sedangkan **keputusan model akhir ditetapkan berdasarkan evaluasi out-of-sample** di Tahap 5.
3. **Diagnostik Residual (Bakso Kecil, Pra-Test):**
   - **Uji Ljung-Box:** Lag 7 ($Q = 4.02, p = 0.7774 > 0.05$) dan Lag 14 ($Q = 10.37, p = 0.7345 > 0.05$) $\rightarrow$ residual terbukti **White Noise**.
   - **Uji Jarque-Bera:** $JB = 1.074,85$ ($p < 0.0001$), $\mu_e = -1.18$, *skewness* $= 1.82$, *kurtosis* $= 12.73$.

---

### Tahap 5: Validasi Rolling-Origin (69 Produk, 28 Hari Uji) & Proyeksi 7 Hari ke Depan
Ringkasan agregat 28 hari out-of-sample (4 fold $\times$ 7 hari) dari [`outputs/evaluation_summary_all_items.csv`](outputs/evaluation_summary_all_items.csv):

**1. Perbandingan Lintas Kelompok Pola Permintaan (Continuous vs Intermittent/Lumpy):**

| Kelompok Pola | Model | Mean MAE | Mean RMSE | Mean WAPE (%) | Mean MAPE (%) | Mean Bias |
|---|---|---:|---:|---:|---:|---:|
| **Continuous (`Smooth`/`Erratic`, n=25)** | **Croston SBA** | 4.1547 | 5.4716 | **44.25%** | **49.85%** | -1.3522 |
| | **SARIMA** | **4.2089** | **5.3931** | **45.12%** | 53.09% | -0.7744 |
| | **SARIMAX** | 4.2259 | 5.4183 | 45.64% | 53.63% | -0.8525 |
| | **LSTM Multivariate** | 4.5659 | 5.6775 | 49.04% | 68.34% | +1.2109 |
| | Seasonal Naive | 5.6157 | 7.0822 | 60.04% | 69.59% | -0.6643 |
| **Intermittent/Lumpy (n=44)** | Seasonal Naive | 0.7662 | 1.1720 | 76.28% | 90.97% | -0.1023 |
| | **SARIMA** | **0.7402** | **0.9914** | 119.96% | 72.78% | +0.0227 |
| | LSTM Multivariate | 0.8221 | 1.1197 | 149.58% | 72.26% | +0.0790 |
| | SARIMAX | 0.7750 | 1.0239 | 154.32% | 71.55% | +0.0381 |
| | Croston SBA | 1.0693 | 1.3079 | 156.58% | **69.63%** | -0.1648 |

**2. Detail 4 Produk Representatif (28 Hari Out-of-Sample):**

| Kuadran & SBC | Produk Sampel | Model | MAE | RMSE | WAPE (%) | MAPE (%) | Bias | Pemenang OOS |
|---|---|---|---:|---:|---:|---:|---:|---|
| **High × Smooth** | **Bakso Kecil** | **LSTM Multivariate** | **16.91** | **21.48** | **35.99%** | 59.76% | +1.66 | **LSTM Multivariate** |
| | | SARIMA | 17.34 | 21.61 | 36.89% | 51.63% | -4.25 | |
| | | SARIMAX | 17.36 | 21.65 | 36.93% | **51.05%** | -4.71 | |
| | | Seasonal Naive | 20.46 | 24.94 | 43.54% | 61.47% | -4.11 | |
| **Medium × Smooth** | **Bakso Telur Asin** | **SARIMA** | **0.9219** | **1.1870** | **46.93%** | **39.76%** | +0.03 | **SARIMA** |
| | | LSTM Multivariate | 1.0148 | 1.2165 | 51.66% | 51.03% | +0.46 | |
| | | SARIMAX | 1.1984 | 1.4949 | 61.01% | 64.89% | +0.83 | |
| | | Seasonal Naive | 1.3214 | 1.6147 | 67.27% | 79.00% | -0.04 | |
| **Low × Intermittent** | **Mie Spicy Barbeque** | **SARIMA** | **0.2291** | **0.3506** | **160.37%** | 87.51% | -0.02 | **SARIMA** |
| | | LSTM Multivariate | 0.2514 | 0.3556 | 176.00% | 76.08% | +0.03 | |
| | | SARIMAX | 0.3733 | 0.3997 | 261.33% | **66.40%** | +0.18 | |
| **Sparse × Intermittent** | **Bakso Beranak** | SARIMAX | 0.0011 | 0.0017 | 100.00% | NaN* | +0.001 | SARIMAX* |
| | | Croston SBA | 0.3361 | 0.3361 | 100.00% | NaN* | +0.34 | *(Operasional: Frozen)* |

*\*Catatan: Pada item Sparse yang bernilai 0 di seluruh 28 hari uji (`Bakso Beranak`), `MAPE` menjadi `NaN` karena tidak ada observasi `actual > 0`, dan model kontinu yang memprediksi dekat 0 menghasilkan MAE terkecil secara matematis tetapi berisiko stockout; untuk operasional dapur tetap disarankan memakai laju Croston SBA (0.34 porsi/hari) dan stok beku Made-to-Order.*

**3. Distribusi Pemenang Out-of-Sample (`best_oos_model` di 69 Produk) & Proyeksi 7 Hari (`outputs/forecast_7_days.csv`):**
- **Pemenang OOS:** `SARIMA` (**36 produk**), `LSTM Multivariate` (**14 produk**), `SARIMAX` (**12 produk**), `Croston SBA` (**7 produk**).
- **Proyeksi 7 Hari (`2026-09-25` s/d `2026-10-01`):** Total seluruh 69 menu adalah **2.340 porsi** (`forecast_rounded`) atau **2.600 unit** (`forecast_safe_stock`). Contoh *Bakso Kecil* (`LSTM Multivariate`):
  - `2026-09-25` (Jumat): **47.49** $\rightarrow$ **47 porsi** (95% CI: `[5.39, 89.59]`) | Safe Stock: **48**
  - `2026-09-26` (Sabtu): **58.38** $\rightarrow$ **58 porsi** (95% CI: `[16.28, 100.48]`) | Safe Stock: **59**
  - `2026-09-27` (Minggu): **67.65** $\rightarrow$ **68 porsi** (95% CI: `[25.55, 109.75]`) | Safe Stock: **68** (*Peak Weekend*)
  - `2026-09-28` (Senin): **43.90** $\rightarrow$ **44 porsi** (95% CI: `[1.80, 86.00]`) | Safe Stock: **44**
  - `2026-09-29` (Selasa): **42.07** $\rightarrow$ **42 porsi** (95% CI: `[0.00, 84.17]`) | Safe Stock: **43**
  - `2026-09-30` (Rabu): **47.40** $\rightarrow$ **47 porsi** (95% CI: `[5.30, 89.50]`) | Safe Stock: **48**
  - `2026-10-01` (Kamis): **44.99** $\rightarrow$ **45 porsi** (95% CI: `[2.89, 87.09]`) | Safe Stock: **45**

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
