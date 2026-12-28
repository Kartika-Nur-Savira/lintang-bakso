# Versi Ringkas Final (V4): 1 Model Utama `SARIMAX` + `Croston SBA`

Dokumen ini merangkum penyederhanaan pipeline peramalan dari V3 menjadi **V4 (versi ringkas dan mudah dijelaskan)** tanpa menghilangkan validitas metodologi bebas *data leakage*. Salinan V3 tersimpan di `notebooks/04_sarimax_modeling_v3_backup.ipynb` dan `notebooks/05_forecasting_evaluation_v3_backup.ipynb`. Keluaran baru tersimpan dengan suffix `_v4`.

---

## 1. Apa yang Disederhanakan dari V3 → V4?

1. **Menghapus "25 Model Berbeda":** Alih-alih mencari spesifikasi `(p,d,q)(P,D,Q)` yang berbeda-beda per item lewat grid search CV panjang, seluruh **25 menu *Smooth/Erratic*** memakai **1 model seragam `SARIMAX(1,0,1)(0,0,0)[7]`** ($D = 0$, skala asli `none`) vs **1 baseline `SARIMA(1,0,1)(0,1,1)[7]`**. Konvergensi MLE mencapai **`25/25` (`100%`)** di NB04 dan **`200/200` (`100%`)** di evaluasi 8-fold NB05.
2. **Menghapus Cabang Transformasi & Smearing:** Semua model berjalan pada skala porsi asli (`none`), menghapus cabang `log1p`/`sqrt`, *Duan smearing*, dan komparasi multi-kebijakan/ensemble yang rumit.
3. **2 Variabel Eksogen Konseptual (`EXOG_FEATURE_COLUMNS_V2`):** Tetap mempertahankan **Hari dalam seminggu** (`day_name` di-encode 6 dummy, Jumat sebagai acuan) + **`is_holiday`** (Libur Nasional 2026), identik untuk `SARIMAX` dan `LSTM Multivariate`, dengan hari tutup dibiarkan `NaN` untuk `SARIMA`/`SARIMAX`. Pada *Bakso Kecil*, koefisien `day_Sunday` (`+18.56` porsi, $p = 0.0016$), `day_Saturday` (`+11.82` porsi, $p = 0.0198$), dan `is_holiday` (`+12.12` porsi, $p = 0.0424$) signifikan secara statistik.
4. **Hanya 2 Aturan Produksi untuk Belanja 7 Hari ke Depan:**
   - **25 menu rutin (*Smooth/Erratic*):** seluruhnya memakai **`SARIMAX(1,0,1)(0,0,0)[7]`**.
   - **38 menu jarang laku aktif (*Intermittent/Lumpy*):** seluruhnya memakai **`Croston SBA`**, sedangkan **6 menu tidak aktif** ($\ge 180$ hari kalender nol berturut-turut: `Bakso Beranak`, `Ceker`, `Crispy Balls`, `Kuah Pedas`, `Merapi Beranak`, `Mie Teriyaki`) diset `0`.

---

## 2. Perbandingan Hasil Holdout (`2026-08-28` s/d `2026-09-24`) — V3 vs V4 Ringkas

### A. 25 Menu Smooth/Erratic

| Model | V3 `MASE` (25 orde + smearing) | V4 `MAE` | V4 `RMSE` | V4 `Bias` | V4 `MASE` (seragam) | V4 `RMSSE` | V4 `TotalError7D` | V4 `WAPE` (%) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **`SARIMAX` (Model Utama V4)** | 0.6570 | **4.2015** | **5.1699** | +0.1978 | **0.6434** | **0.5843** | 14.6804 | 49.07 |
| **`SARIMA`** | **0.6401** | 4.2130 | 5.1761 | **+0.1343** | 0.6448 | 0.5869 | **14.6653** | **49.04** |
| **`LSTM Multivariate` (5-Seed)** | 0.6842 | 4.5103 | 5.4454 | +1.5461 | 0.6842 | 0.6150 | 16.3491 | 52.18 |
| **`Seasonal Naive` (Kontrol)** | 0.8674 | 5.6157 | 6.8845 | -0.6643 | 0.8674 | 0.7936 | 14.6900 | 63.50 |

- **Uji Wilcoxon Holdout `MASE` ($n = 25$, hari holdout identik — tidak independen antar-item):**
  - **Eksperimen A (`SARIMA vs SARIMAX`):** $W = 150.0, p = 0.7510$ (*tidak berbeda signifikan*, karena `is_holiday = 0` di seluruh holdout sehingga hanya 6 dummy hari yang bekerja).
  - **Eksperimen B (`SARIMAX vs LSTM Multivariate`):** $W = 33.0, p = 0.0002$ (*signifikan*: `SARIMAX` mengungguli `LSTM`).
  - **Semua model vs `Seasonal Naive`:** $p < 0.0001$.

### B. 38 Menu Intermittent/Lumpy Aktif

- `Croston SBA`: `MAE = 0.9408`, **`RMSE = 1.1537`**, `Bias = -0.4960`, `MASE = 1.4492`, **`RMSSE = 0.6588`**, `TotalError7D = 4.8772`.
- `Seasonal Naive`: **`MAE = 0.8872`**, `RMSE = 1.2523`, `Bias = -0.1184`, **`MASE = 1.3119`**, `RMSSE = 0.7169`, `TotalError7D = 2.9474`.

### C. Proyeksi Belanja 7 Hari (`forecast_7_days_v4.csv` & `forecast_weekly_v4.csv`)

- **Empirical Coverage Holdout (kuantil *pooled* dari Folds 1–4):**
  - Seluruh item aktif ($N = 252$): **`Cov@P80 = 76.59%`**, **`Cov@P90 = 91.67%`**.
  - Smooth/Erratic ($N = 100$): **`Cov@P80 = 67.00%`**, **`Cov@P90 = 92.00%`**.
- **Sanity Check Mingguan vs Aktual 4 Minggu Terakhir (`2,235.75` porsi/minggu; Jan–Sep = `2,605.40`):**
  - Total `Forecast Mean Raw` (63 item aktif): **`2,326.11` porsi** (**`+4.04%`** vs rata-rata 4 minggu terakhir).
  - **`Ceil(Weekly Sum)`**: **`2,360`** | **`Pooled P80`**: **`2,829`** | **`Pooled P90`**: **`3,324`** (`+48.67%` vs 4 minggu terakhir).
