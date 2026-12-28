"""
Pipeline Penghubung Forecast (Kartika/Savira) -> BOM Engine (Aftita)
Membaca outputs/forecast_7_days.csv dan menghitung daftar belanja bersih harian (JSON).
"""

from __future__ import annotations

import argparse
from pathlib import Path
from typing import Dict, Optional

import pandas as pd
from bom_engine import BOMEngine


def generate_shopping_from_forecast(
    forecast_csv: str = "outputs/forecast_7_days_v4.csv",
    seed_dir: str = "data/seed",
    target_date: Optional[str] = None,
    quantity_col: str = "forecast_mean",
    sisa_stok: Optional[Dict[str, Optional[float]]] = None,
    demand_factor: float = 1.0,
    output_json: Optional[str] = "outputs/daily_shopping_recommendation.json",
) -> dict:
    """
    Mengonversi hasil prediksi 7 hari dari Savira menjadi daftar belanja bahan baku.

    Parameters
    ----------
    forecast_csv : str
        Lokasi file CSV hasil prediksi model SARIMAX.
    seed_dir : str
        Direktori master data BOM (ingredients, menus, recipe_items, id_referensi).
    target_date : str, optional
        Tanggal target prediksi (format YYYY-MM-DD). Default mengambil tanggal paling awal.
    quantity_col : str, default 'forecast_rounded'
        Kolom kuantitas prediksi yang dipakai ('forecast_rounded', 'forecast_safe_stock', atau 'forecast').
    sisa_stok : dict, optional
        Data sisa stok malam (ING001..ING022 atau UUID). Jika None, fallback Opsi A (0).
    demand_factor : float, default 1.0
        Pengali tren permintaan (+/-15%).
    output_json : str, optional
        Lokasi file JSON output. Set None jika tidak ingin menulis file.
    """
    df_fc = pd.read_csv(forecast_csv)
    if df_fc.empty:
        raise ValueError(f"File forecast kosong: {forecast_csv}")

    available_dates = sorted(df_fc["date"].astype(str).unique())
    selected_date = target_date if target_date is not None else available_dates[0]

    if selected_date not in available_dates:
        raise ValueError(f"Tanggal {selected_date} tidak ditemukan. Tersedia: {available_dates}")

    if quantity_col not in df_fc.columns:
        raise ValueError(f"Kolom '{quantity_col}' tidak ditemukan di {forecast_csv}")

    df_day = df_fc[df_fc["date"].astype(str) == selected_date]
    prediksi_porsi = dict(zip(df_day["item_name"], df_day[quantity_col].fillna(0)))

    engine = BOMEngine.from_csv_dir(seed_dir)
    result = engine.calculate(
        prediksi_porsi=prediksi_porsi,
        sisa_stok=sisa_stok,
        demand_factor=demand_factor,
    )

    # Tambahkan metadata tanggal & sumber forecast
    result["target_date"] = selected_date
    result["forecast_source"] = str(forecast_csv)
    result["forecast_column_used"] = quantity_col

    if output_json:
        out_path = Path(output_json)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(engine.to_json(result), encoding="utf-8")

    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Hitung daftar belanja harian dari forecast_7_days_v4.csv")
    parser.add_argument("--date", type=str, default=None, help="Tanggal target (YYYY-MM-DD), default tanggal pertama")
    parser.add_argument(
        "--col",
        type=str,
        default="forecast_mean",
        choices=["forecast_mean", "p80_daily_share", "p90_daily_share", "forecast", "forecast_rounded", "forecast_safe_stock"],
        help="Kolom prediksi yang digunakan",
    )
    parser.add_argument("--demand-factor", type=float, default=1.0, help="Pengali tren (0.85 - 1.15)")
    args = parser.parse_args()

    res = generate_shopping_from_forecast(
        target_date=args.date,
        quantity_col=args.col,
        demand_factor=args.demand_factor,
    )
    print(f"Tanggal Target      : {res['target_date']}")
    print(f"Kolom Forecast      : {res['forecast_column_used']}")
    print(f"Total Adonan Bakso  : {res['parameters']['total_adonan_gram']} gram")
    print(f"Item Perlu Dibeli   : {res['summary']['items_to_buy']} dari {res['summary']['total_ingredients']} bahan")
    print(f"Total Estimasi Biaya: Rp {res['summary']['total_estimasi_biaya']:,.0f}")
    print("Output tersimpan di : outputs/daily_shopping_recommendation.json")