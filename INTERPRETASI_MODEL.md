# Interpretasi Model Demand Forecasting V4 (`Warung Bakso Lintang`)

Dokumen ini berisi interpretasi statistik, bisnis, dan operasional dari pipeline peramalan permintaan harian **V4** pada [04_sarimax_modeling.ipynb](notebooks/04_sarimax_modeling.ipynb) dan [05_forecasting_evaluation.ipynb](notebooks/05_forecasting_evaluation.ipynb). Seluruh angka bersumber langsung dari data [daily_item_demand.csv](data/daily_item_demand.csv) dan keluaran V4 di folder `outputs/`.

---

## 1. Gambaran Arsitektur & Pembagian Tugas Model

Dari **69 produk** selama **267 hari** (`2026-01-01` s/d `2026-09-24`: `264` hari buka + `3` hari tutup pada `2026-03-22`, `2026-03-23`, dan `2026-05-27`), sistem memisahkan penanganan menjadi dua aturan sederhana:

1. **Kelompok Rutin (`Smooth` = 23 item, `Erratic` = 2 item → Total 25 item):**
   - Memakai **1 model utama seragam: `SARIMAX(1, 0, 1)(0, 0, 0)[7]`** pada skala asli (`none`, tanpa transformasi) dengan `2` variabel eksogen konseptual (**Hari dalam seminggu** sebagai 6 dummy + **Hari Libur Nasional `is_holiday`**).
   - Tiga hari toko tutup dibiarkan **`NaN`** sehingga *Kalman filter* mengestimasi parameter tanpa distorsi angka nol buatan maupun kebocoran masa depan.
   - Dibandingkan pada periode uji (*holdout*) 28 hari (`2026-08-28` s/d `2026-09-24`) terhadap `SARIMA(1,0,1)(0,1,1)[7]` (tanpa eksogen), `LSTM Multivariate` (5 seed `[42..46]`, eksogen sama), dan `Seasonal Naive`.
2. **Kelompok Jarang Laku (`Intermittent` = 32 item, `Lumpy` = 12 item → Total 44 item):**
   - **6 item tidak aktif (`inactive`):** `Kuah Pedas` (206 hari nol terakhir), `Merapi Beranak` (226 hari), `Crispy Balls` (180 hari), `Bakso Beranak` (220 hari), `Ceker` (234 hari), dan `Mie Teriyaki` (256 hari) diset **`0`** dan dikeluarkan dari daftar belanja.
   - **38 item aktif:** memakai **`Croston SBA`** (versi perbaikan interval 1-berbasis dan *obsolescence decay* agar item yang melambat tidak membeku di laju lama).

---

## 2. Interpretasi Parameter Internal & Variabel Eksogen `SARIMAX`

Persamaan model utama untuk setiap menu rutin memiliki dua bagian utama:

### A. Dinamika Autoregresif & Rata-Rata Bergerak — `(1, 0, 1)(0, 0, 0)[7]`
Pada 10 menu bervolume tertinggi (tabel koefisien pra-holdout `[:-28]`), terlihat pola yang sangat konsisten:
- **`ar.L1` tinggi positif (`0.828` s/d `0.984`)** berpasangan dengan **`ma.L1` negatif (`-0.615` s/d `-0.928`)**.
- Secara ekonometrika, pasangan $(\phi_1 \approx 0.9, \theta_1 \approx -0.8)$ bekerja seperti ***local-level tracker* / pemulusan eksponensial adaptif**: komponen AR menangkap pergeseran tren permintaan jangka menengah (misalnya penurunan bertahap menu *Kemasan* atau kenaikan bertahap menu *Es Teh*), sementara MA meredam fluktuasi acak harian agar prediksi tidak terlalu reaktif terhadap satu hari sepi/ramai yang ekstrem.
- **`D = 0` pada komponen musiman:** sengaja tidak dilakukan *seasonal differencing* $(1 - B^7)$ agar variabel dummy 6 hari tidak tereliminasi ($x_t - x_{t-7} = 0$).

### B. Dampak Variabel Eksogen Kalender (Acuan = Hari Jumat Normal)
Seluruh koefisien dummy hari dan `is_holiday` dibaca langsung dalam satuan **tambahan porsi per hari** relatif terhadap **hari Jumat non-libur (`intercept`)**:

| Menu | `ar.L1` | `ma.L1` | `Mon` | `Tue` | `Wed` | `Thu` | `Sat` | **`Sun`** (`p`) | **`Holiday`** (`p`) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **Bakso Kecil** | 0.984 | -0.928 | -0.17 | +1.71 | +8.83 | -0.22 | +11.82 | **+18.56** (`0.0016`) | **+12.12** (`0.0424`) |
| **Mie Kuning/Putih** | 0.828 | -0.615 | -2.35 | +0.73 | +1.25 | -2.01 | +0.87 | **+10.37** (`<0.0001`) | **+7.11** (`0.0088`) |
| **Es Teh/Lemontea Refill** | 0.938 | -0.748 | +2.87 | +3.67 | +4.87 | +1.19 | +3.03 | **+8.23** (`0.0003`) | **+5.73** (`0.0200`) |
| **Tahu** | 0.877 | -0.693 | -1.47 | +2.04 | +3.39 | -1.47 | -0.64 | **+5.09** (`0.0149`) | **+5.90** (`0.0114`) |
| **Bakso Urat Kecil** | 0.926 | -0.692 | -3.90 | +0.39 | -0.15 | -1.65 | +0.60 | +0.80 (`0.7870`) | +1.30 (`0.6738`) |
| **Mie Ayam** | 0.930 | -0.760 | +3.36 | +3.80 | +6.36 | +0.45 | +0.64 | **+6.45** (`0.0015`) | +2.28 (`0.3696`) |
| **Somay** | 0.979 | -0.879 | +0.20 | +4.65 | +4.91 | +0.51 | +2.32 | **+5.76** (`0.0022`) | **+5.38** (`0.0075`) |
| **Bakso Isi Keju** | 0.980 | -0.912 | -2.10 | -0.73 | -1.28 | -1.49 | +0.76 | **+6.67** (`<0.0001`) | +2.86 (`0.1191`) |
| **Goreng Panjang** | 0.964 | -0.881 | -0.16 | +0.90 | +1.54 | +1.21 | +1.31 | **+3.83** (`0.0012`) | +2.09 (`0.1209`) |
| **Kemasan** | 0.978 | -0.897 | -0.70 | +0.59 | +1.66 | -2.17 | -0.86 | **+4.72** (`0.0065`) | **+4.40** (`0.0273`) |

**Temuan utama perilaku pelanggan dari koefisien eksogen:**
1. **Efek Hari Minggu adalah pendorong permintaan terbesar & paling konsisten:** Pada `9` dari `10` menu utama teratas, `day_Sunday` bernilai positif dan signifikan secara statistik ($p \le 0.0149$). Pada menu jangkar *Bakso Kecil*, Minggu rata-rata menambah **`+18.56` porsi**, disusul Sabtu **`+11.82` porsi**.
2. **Hari kerja tidak merata (alasan dummy 6 hari dipertahankan):** Terlihat `Wednesday` cenderung positif (`+8.83` pada *Bakso Kecil*, `+6.36` pada *Mie Ayam*, `+4.91` pada *Somay*), sedangkan `Monday` dan `Thursday` cenderung datar atau sedikit lebih rendah dibanding Jumat.
3. **Efek Tanggal Merah (`is_holiday`) selalu positif pada top 10 menu** dan signifikan ($p < 0.05$) pada `6` dari `10` menu teratas (`+4.40` s/d `+12.12` porsi tambahan). Inilah nilai operasional utama `SARIMAX` dibanding `SARIMA`: ketika ada hari libur nasional jatuh pada hari kerja biasa, `SARIMAX` otomatis menaikkan proyeksi permintaan.

---

## 3. Interpretasi Diagnostik Residual & Perbandingan Performa Holdout

### A. Diagnostik Residual (`Bakso Kecil`, `n = 236`, `arma_df = 2`)
- **Ljung-Box Test (`model_df = 2`):** Lag 7 ($Q = 3.2074, p = 0.6680$) dan Lag 14 ($Q = 6.3260, p = 0.8988$), dengan `ACF_1 = 0.0693` dan `ACF_7 = -0.0121`. Artinya, **tidak ada autokorelasi tersisa** (*white noise* terpenuhi — model sudah menangkap pola temporal & mingguannya dengan bersih).
- **Jarque-Bera Test:** $JB = 1219.1264, p < 0.0001$ (*skewness* $= +1.8997$, *kurtosis* $= 13.4663$). Residual **tidak berdistribusi Normal** karena terdapat beberapa lonjakan permintaan ekstrem (*right-tail spikes* hingga > `+150` porsi pada hari ramai tertentu). Karena ketidaknormalan inilah estimasi stok pengaman (`P80`/`P90`) **tidak memakai asumsi kurva Normal**, melainkan **kuantil empiris error CV**.

### B. Performa Holdout (Folds 5–8: `2026-08-28` s/d `2026-09-24`)
**Keseluruhan 25 Item *Smooth/Erratic*:**
- **`SARIMAX(1,0,1)(0,0,0)[7]`:** `MASE = 0.6434` | `RMSSE = 0.5843` | `MAE = 4.2015` | `RMSE = 5.1699` | `WAPE = 49.07%` | `Bias = +0.1978`
- **`SARIMA(1,0,1)(0,1,1)[7]`:** `MASE = 0.6448` | `RMSSE = 0.5869` | `MAE = 4.2130` | `RMSE = 5.1761` | `WAPE = 49.04%` | `Bias = +0.1343`
- **`LSTM Multivariate` (5-Seed):** `MASE = 0.6842` | `RMSSE = 0.6150` | `MAE = 4.5103` | `RMSE = 5.4454` | `WAPE = 52.18%` | `Bias = +1.5461`
- **`Seasonal Naive`:** `MASE = 0.8674` | `RMSSE = 0.7936` | `MAE = 5.6157` | `RMSE = 6.8845` | `WAPE = 63.50%` | `Bias = -0.6643`

**Pola per Segmen Volume (`High Demand` 14 item vs `Medium Demand` 11 item):**
- Pada **High Demand**, `SARIMA` (`MASE = 0.6303`) dan `SARIMAX` (`MASE = 0.6315`) imbang secara praktis, sedangkan *LSTM* jauh tertinggal (`MASE = 0.6936`).
- Pada **Medium Demand** (volume lebih kecil ~2–9 porsi/hari), **`SARIMAX` mengungguli seluruh model pada semua metrik** (`MASE = 0.6585`, `MAE = 2.2207`, `WAPE = 63.85%` vs `SARIMA` `0.6632` dan `LSTM` `0.6722`).
- **Contoh produk di mana `SARIMAX` paling mengungguli `SARIMA` (MASE holdout):** *Es Jeruk* (`0.7404` vs `0.8171`), *Bakso Kecil* (`0.7400` vs `0.7776`), *Lontong* (`0.7158` vs `0.7417`), *Goreng Panjang* (`0.6278` vs `0.6481`), dan *Bakso Isi Keju* (`0.5726` vs `0.5877`). Sebaliknya, pada *Kemasan* yang fluktuasinya lebih acak di holdout, `SARIMA` (`0.6786`) lebih rendah dari `SARIMAX` (`0.7260`).

### C. Makna Hasil Uji Wilcoxon ($n = 25$ Item)
1. **Eksperimen A (`SARIMA vs SARIMAX`: $W = 150.0, p = 0.7510$):** Tidak berbeda signifikan. Alasannya objektif: di 28 hari holdout (`2026-08-28` s/d `2026-09-24`) kebetulan **`is_holiday = 0` di seluruh 28 hari**, sehingga efek hari libur tidak teruji di jendela ini dan pola harian reguler juga mampu ditangkap komponen musiman `SARIMA`.
2. **Eksperimen B (`SARIMAX vs LSTM Multivariate`: $W = 33.0, p = 0.0002$):** `SARIMAX` unggul secara signifikan. Pada panjang riwayat ~211–260 hari, `LSTM` cenderung mengalami *over-prediction bias* (`Bias = +1.5461` porsi/hari) dibanding `SARIMAX` (`+0.1978`), terutama pada menu bervolume sedang dan tinggi.
3. **Kontrol `Seasonal Naive`:** Ketiga model statistik dan *deep learning* jauh mengungguli `Seasonal Naive` ($p < 0.0001$). *(Catatan inferensi: ke-25 item berasal dari periode 28 hari yang sama sehingga error antar-menu berkorelasi dan p-value bersifat indikatif).*

---

## 4. Interpretasi Operasional Output Belanja Mingguan (`outputs/forecast_weekly_v4.csv`)

Untuk penggunaan dapur dan belanja stok 7 hari ke depan (`2026-09-25` s/d `2026-10-01`):
- **`weekly_forecast_ceil` (`2,360` porsi total aktif):** Ekspektasi tengah (*mean forecast*) yang dijumlahkan seminggu penuh sebelum dibulatkan ke atas (`+4.04%` di atas rata-rata aktual 4 minggu terakhir sebesar `2,235.75` porsi/minggu). Cocok dijadikan acuan **target produksi normal**.
- **`weekly_p80_ceil` (`2,829` porsi) & `weekly_p90_ceil` (`3,324` porsi):** Batas aman stok berbasis distribusi error mingguan *pooled per tier* — pada uji holdout, `P90` terbukti menampung **`91.67%`** realisasi seluruh menu aktif (`92.00%` pada 25 menu rutin). Cocok dipakai untuk **pengaman bahan tahan simpan / *frozen*** agar tidak terjadi kehabisan stok saat lonjakan akhir pekan.
- **Perhatian khusus item musiman naik (*Es Teler Regular*, `Croston SBA`):** Pada kelompok *Intermittent/Lumpy*, *Es Teler Regular* baru melonjak pada bulan terakhir (`92.50` porsi/minggu di 4 minggu terakhir vs `18.06` rata-rata Jan–Sep), sehingga `Croston SBA` menghasilkan rata-rata mingguan konservatif `62.64` dengan buffer `P90 = 98` porsi. Menu bertren musiman baru naik seperti ini sebaiknya dipantau memakai angka `P90`.
