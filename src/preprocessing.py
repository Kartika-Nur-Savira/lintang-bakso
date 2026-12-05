"""
Module: Preprocessing
Fungsi-fungsi persiapan data, pembersihan, penanganan hari tutup,
ekstraksi fitur eksogen, dan segmentasi produk untuk forecasting permintaan harian.
"""

import pandas as pd
import numpy as np
from typing import Tuple, Dict, List, Optional


# Hari Libur Nasional Indonesia Tahun 2026 (SKB 3 Menteri - known calendar events)
INDONESIA_HOLIDAYS_2026 = frozenset({
    "2026-01-01",  # Tahun Baru 2026
    "2026-01-16",  # Isra Mikraj
    "2026-02-17",  # Tahun Baru Imlek 2577
    "2026-03-19",  # Hari Suci Nyepi
    "2026-03-21",  # Idulfitri 1447H Hari 1
    "2026-03-22",  # Idulfitri 1447H Hari 2
    "2026-04-03",  # Wafat Yesus Kristus
    "2026-04-05",  # Paskah
    "2026-05-01",  # Hari Buruh Internasional
    "2026-05-14",  # Kenaikan Yesus Kristus
    "2026-05-27",  # Iduladha 1447H
    "2026-05-31",  # Waisak 2570 BE
    "2026-06-01",  # Hari Lahir Pancasila
    "2026-06-16",  # 1 Muharam 1448H
    "2026-08-17",  # Kemerdekaan RI
    "2026-08-25",  # Maulid Nabi Muhammad SAW
    "2026-12-25",  # Hari Raya Natal
})

EXOG_FEATURE_COLUMNS: List[str] = [
    'is_weekend',
    'is_open',
    'is_holiday',
    'day_Monday',
    'day_Tuesday',
    'day_Wednesday',
    'day_Thursday',
    'day_Saturday',
]

# V2: 6 dummy hari (drop_first -> Friday sebagai referensi) + is_holiday, tanpa is_weekend & is_open
EXOG_FEATURE_COLUMNS_V2: List[str] = [
    'day_Monday',
    'day_Saturday',
    'day_Sunday',
    'day_Thursday',
    'day_Tuesday',
    'day_Wednesday',
    'is_holiday',
]


def build_exog_matrix(
    dates: pd.DatetimeIndex,
    is_open: Optional[pd.Series] = None,
    version: str = 'v1',
) -> pd.DataFrame:
    """
    Membentuk matriks variabel eksogen kalender berperingkat penuh (full-rank, bebas multikolinearitas)
    dan bebas data leakage untuk dipakai bersama oleh SARIMAX dan LSTM Multivariate:

    version='v1' (lama, dipertahankan untuk perbandingan):
    - is_weekend, is_open, is_holiday, 5 dummy hari (Monday..Thursday, Saturday)

    version='v2' (baru, sesuai revisi metodologi):
    - 6 dummy hari (drop_first -> Friday sebagai referensi) + is_holiday
    - Tanpa is_weekend dan is_open
    """
    idx = pd.DatetimeIndex(dates)
    exog_df = pd.DataFrame(index=idx)
    exog_df['is_holiday'] = idx.strftime('%Y-%m-%d').isin(INDONESIA_HOLIDAYS_2026).astype(int)

    day_names = idx.day_name()
    if version == 'v2':
        for d in ['Monday', 'Saturday', 'Sunday', 'Thursday', 'Tuesday', 'Wednesday']:
            exog_df[f'day_{d}'] = (day_names == d).astype(int)
        return exog_df[EXOG_FEATURE_COLUMNS_V2]

    if version == 'v1':
        exog_df['is_weekend'] = idx.dayofweek.isin([5, 6]).astype(int)
        if is_open is not None:
            exog_df['is_open'] = pd.Series(is_open.values, index=idx).astype(int)
        else:
            exog_df['is_open'] = 1
        for d in ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Saturday']:
            exog_df[f'day_{d}'] = (day_names == d).astype(int)
        return exog_df[EXOG_FEATURE_COLUMNS]

    raise ValueError(f"Unknown exog version: {version!r}. Expected 'v1' or 'v2'.")


def load_raw_data(filepath: str = "data/daily_item_demand.csv") -> pd.DataFrame:
    """
    Memuat dataset harian item demand dan memastikan tipe data sesuai standar.
    """
    df = pd.read_csv(filepath)
    df['date'] = pd.to_datetime(df['date'])
    return df


def inspect_dataset_health(df: pd.DataFrame) -> Dict:
    """
    Memeriksa kesehatan dataset: dimensi, kelengkapan tanggal, missing values,
    dan hari ketika toko tutup.
    """
    min_date = df['date'].min()
    max_date = df['date'].max()
    expected_days = (max_date - min_date).days + 1
    actual_days = df['date'].nunique()
    
    closed_dates = df[df['is_open'] == False]['date'].drop_duplicates().sort_values().tolist()
    
    missing_by_col = df.isnull().sum().to_dict()
    duplicates_count = df.duplicated(subset=['date', 'item_name']).sum()
    
    return {
        "n_rows": len(df),
        "n_cols": len(df.columns),
        "n_items": df['item_name'].nunique(),
        "min_date": min_date.strftime("%Y-%m-%d"),
        "max_date": max_date.strftime("%Y-%m-%d"),
        "expected_days": expected_days,
        "actual_days": actual_days,
        "is_continuous": expected_days == actual_days,
        "closed_dates": [d.strftime("%Y-%m-%d") for d in closed_dates],
        "closed_count": len(closed_dates),
        "duplicates": duplicates_count,
        "missing_values": missing_by_col
    }


def categorize_demand_tiers(df: pd.DataFrame) -> pd.DataFrame:
    """
    Mengelompokkan 69 produk ke dalam 4 kuadran permintaan:
    1. High Demand: Rata-rata penjualan harian > 10 porsi / hari
    2. Medium Demand: Rata-rata 1.0 - 10.0 porsi / hari
    3. Low Demand: Rata-rata < 1.0 porsi / hari (tetapi bukan sparse)
    4. Sparse / Intermittent: Ditandai is_sparse_item=True atau zero demand > 90%
    """
    df_open = df[df['is_open'] == True]
    
    stats = df_open.groupby(['item_name', 'category']).agg(
        total_payment_qty=('qty_payment', 'sum'),
        mean_daily_qty=('qty_payment', 'mean'),
        median_daily_qty=('qty_payment', 'median'),
        std_daily_qty=('qty_payment', 'std'),
        max_daily_qty=('qty_payment', 'max'),
        zero_pct=('qty_payment', lambda x: (x == 0).mean() * 100),
        is_sparse_flag=('is_sparse_item', 'first')
    ).reset_index()
    
    def assign_tier(row):
        if row['is_sparse_flag'] or row['zero_pct'] >= 90.0:
            return 'Sparse Demand'
        elif row['mean_daily_qty'] >= 10.0:
            return 'High Demand'
        elif row['mean_daily_qty'] >= 1.0:
            return 'Medium Demand'
        else:
            return 'Low Demand'
            
    stats['demand_tier'] = stats.apply(assign_tier, axis=1)
    stats = stats.sort_values('total_payment_qty', ascending=False).reset_index(drop=True)
    return stats


SBC_MODEL_ROUTING: Dict[str, str] = {
    'Smooth': 'SARIMA / SARIMAX',
    'Erratic': 'SARIMA / SARIMAX + Safety Buffer',
    'Intermittent': 'Croston SBA / Made-to-Order',
    'Lumpy': 'Croston SBA / Static Safety Stock',
}


def classify_adi_cv2(
    df: pd.DataFrame,
    target_col: str = 'qty_payment',
    adi_threshold: float = 1.32,
    cv2_threshold: float = 0.49,
) -> pd.DataFrame:
    """
    Mengklasifikasikan produk berdasarkan kerangka Syntetos-Boylan-Croston (ADI-CV^2):
    - ADI (Average Demand Interval) = jumlah hari toko buka / jumlah hari dengan permintaan > 0
    - CV^2 (Squared Coefficient of Variation) = (std_nonzero / mean_nonzero)^2

    Empat kuadran baku (Syntetos, Boylan & Croston, 2005):
    - Smooth       : ADI < 1.32  dan CV^2 < 0.49
    - Erratic      : ADI < 1.32  dan CV^2 >= 0.49
    - Intermittent : ADI >= 1.32 dan CV^2 < 0.49
    - Lumpy        : ADI >= 1.32 dan CV^2 >= 0.49
    """
    df_open = df[df['is_open'] == True].sort_values(['item_name', 'date'])
    records: List[Dict] = []

    for (item_name, category), grp in df_open.groupby(['item_name', 'category'], sort=False):
        vals = grp[target_col].fillna(0.0).to_numpy(dtype=float)
        n_open = len(vals)
        nz_vals = vals[vals > 0.0]
        n_nonzero = len(nz_vals)

        if n_nonzero == 0:
            adi = float('inf')
            cv2 = 0.0
        else:
            adi = n_open / n_nonzero
            mean_nz = float(np.mean(nz_vals))
            std_nz = float(np.std(nz_vals, ddof=0))
            cv2 = (std_nz / mean_nz) ** 2 if mean_nz > 0.0 else 0.0

        if adi < adi_threshold and cv2 < cv2_threshold:
            sbc_class = 'Smooth'
        elif adi < adi_threshold and cv2 >= cv2_threshold:
            sbc_class = 'Erratic'
        elif adi >= adi_threshold and cv2 < cv2_threshold:
            sbc_class = 'Intermittent'
        else:
            sbc_class = 'Lumpy'

        records.append({
            'item_name': item_name,
            'category': category,
            'n_open_days': int(n_open),
            'n_nonzero_days': int(n_nonzero),
            'adi': round(float(adi), 4) if np.isfinite(adi) else float('inf'),
            'cv2': round(float(cv2), 4),
            'sbc_class': sbc_class,
            'recommended_model': SBC_MODEL_ROUTING[sbc_class],
        })

    return pd.DataFrame(records)


def build_demand_segmentation(
    df: pd.DataFrame,
    target_col: str = 'qty_payment',
    adi_threshold: float = 1.32,
    cv2_threshold: float = 0.49,
) -> pd.DataFrame:
    """
    Menggabungkan segmentasi volume/dampak bisnis (High/Medium/Low/Sparse)
    dengan klasifikasi pola permintaan ADI-CV^2 (Smooth/Erratic/Intermittent/Lumpy)
    untuk menghasilkan matriks prioritas BOM dan routing model forecasting.
    """
    tiers_df = categorize_demand_tiers(df)
    sbc_df = classify_adi_cv2(
        df,
        target_col=target_col,
        adi_threshold=adi_threshold,
        cv2_threshold=cv2_threshold,
    )
    merged = tiers_df.merge(
        sbc_df.drop(columns=['category']),
        on='item_name',
        how='left',
    )
    return merged


def prepare_item_series(
    df: pd.DataFrame, 
    item_name: str, 
    target_col: str = 'qty_payment',
    closed_handling: str = 'day_of_week_median',
    causal_impute: bool = True,
    impute_closed: bool = True,
    exog_version: str = 'v1',
) -> Tuple[pd.Series, pd.DataFrame]:
    """
    Mengekstrak series target dan matriks fitur eksogen untuk 1 produk spesifik.
    
    Metodologi Penanganan Hari Toko Tutup (is_open == False):
    - Jika impute_closed == False (SARIMA/SARIMAX V2):
      Nilai target pada hari toko tutup dibiarkan NaN tanpa imputasi agar state-space
      Kalman filter menangani missing observation secara alami.
    - Jika impute_closed == True (LSTM dengan causal_impute=True):
      1. closed_handling == 'day_of_week_median' & causal_impute=True: median hari yang sama
         hanya dari observasi sebelum t (idx < t & is_open).
      2. closed_handling == 'linear': interpolasi linier.
      3. closed_handling == 'zero': mengisi dengan 0.
    """
    item_df = df[df['item_name'] == item_name].copy()
    item_df = item_df.sort_values('date').set_index('date')
    
    # Target series
    target_series = item_df[target_col].astype(float).copy()
    if 'is_open' in item_df.columns:
        target_series.loc[item_df['is_open'] == False] = np.nan
    
    # Tangani hari tutup jika imputasi diaktifkan
    if impute_closed and closed_handling != 'none' and target_series.isnull().any():
        if closed_handling == 'day_of_week_median':
            if causal_impute:
                for idx in target_series[target_series.isnull()].index:
                    past_open = item_df.loc[(item_df.index < idx) & (item_df['is_open'] == True), target_col].dropna()
                    same_dow = past_open[past_open.index.dayofweek == idx.dayofweek]
                    if not same_dow.empty:
                        target_series.loc[idx] = float(same_dow.median())
                    elif not past_open.empty:
                        target_series.loc[idx] = float(past_open.median())
                    else:
                        target_series.loc[idx] = 0.0
            else:
                item_df['dow'] = item_df.index.dayofweek
                dow_medians = item_df[item_df['is_open'] == True].groupby('dow')[target_col].median()
                for idx in target_series[target_series.isnull()].index:
                    target_series.loc[idx] = dow_medians.get(idx.dayofweek, 0.0)
        elif closed_handling == 'linear':
            target_series = target_series.interpolate(method='time').bfill().ffill()
        elif closed_handling == 'zero':
            target_series = target_series.fillna(0.0)
            
    # Pastikan frekuensi harian eksplisit
    target_series = target_series.asfreq('D')
    
    # Matriks Fitur Eksogen yang identik & bebas multikolinearitas
    exog_df = build_exog_matrix(item_df.index, is_open=item_df['is_open'], version=exog_version).asfreq('D')
    
    return target_series, exog_df


def generate_future_exog(
    last_date: pd.Timestamp,
    horizon: int = 7,
    version: str = 'v1',
) -> pd.DataFrame:
    """
    Menghasilkan matriks fitur eksogen untuk horizon prediksi 7 hari ke depan.
    Seluruh fitur bersifat deterministik kalender (known future events), bebas data leakage.
    """
    future_dates = pd.date_range(start=last_date + pd.Timedelta(days=1), periods=horizon, freq='D')
    return build_exog_matrix(future_dates, is_open=None, version=version)
