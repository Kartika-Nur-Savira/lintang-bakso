"""
Module: Evaluation (Eksperimen A: SARIMA vs SARIMAX | Eksperimen B: SARIMAX vs LSTM Multivariate)
Fungsi evaluasi peramalan deret waktu berbasis validasi urutan waktu
(Rolling-Origin Time Series Cross-Validation) tanpa data leakage:
1. Seasonal Naive (Heuristic Baseline / Kontrol Acuan)
2. SARIMA (Statistical Univariate - Eksperimen A)
3. SARIMAX (Statistical Multivariate dengan Eksogen - Eksperimen A & B)
4. LSTM Multivariate (Deep Learning dengan Eksogen yang Sama - Eksperimen B)
5. Croston SBA (Pembanding khusus pola Intermittent / Sparse)
"""

import warnings
import numpy as np
import pandas as pd
from typing import Dict, List, Tuple, Optional, Union
from statsmodels.tsa.statespace.sarimax import SARIMAX

try:
    from src.modeling import (
        fast_candidate_search,
        fit_lstm_multivariate,
        predict_lstm_multivariate_7_days_ahead,
    )
except ImportError:
    from .modeling import (
        fast_candidate_search,
        fit_lstm_multivariate,
        predict_lstm_multivariate_7_days_ahead,
    )


def calculate_metrics(actual: np.ndarray, predicted: np.ndarray) -> Dict[str, float]:
    """
    Menghitung metrik performa forecasting:
    - MAE  : Mean Absolute Error (selisih absolut rata-rata dalam porsi).
    - RMSE : Root Mean Squared Error (penalti lebih berat untuk kesalahan besar).
    - WAPE : Weighted Absolute Percentage Error = (sum |actual - pred| / sum actual) * 100.
    - MAPE : Masked Mean Absolute Percentage Error pada hari dengan actual > 0
             (menangani nilai aktual nol tanpa division-by-zero; NaN bila seluruh actual == 0).
    - Bias : Mean Forecast Error = mean(predicted - actual).
    """
    actual = np.asarray(actual, dtype=float)
    predicted = np.clip(np.asarray(predicted, dtype=float), a_min=0.0, a_max=None)

    errors = predicted - actual
    abs_errors = np.abs(errors)

    mae = float(np.mean(abs_errors))
    rmse = float(np.sqrt(np.mean(errors ** 2)))

    total_actual = float(np.sum(actual))
    if total_actual > 0.0:
        wape = float((np.sum(abs_errors) / total_actual) * 100.0)
    else:
        wape = 0.0 if np.sum(abs_errors) == 0.0 else 100.0

    nz_mask = actual > 0.0
    if np.any(nz_mask):
        mape = round(float(np.mean(abs_errors[nz_mask] / actual[nz_mask]) * 100.0), 2)
    else:
        mape = float('nan')

    bias = float(np.mean(errors))

    return {
        "MAE": round(mae, 4),
        "RMSE": round(rmse, 4),
        "WAPE": round(wape, 2),
        "MAPE": mape,
        "Bias": round(bias, 4),
    }


def seasonal_naive_forecast(train_series: pd.Series, horizon: int = 7, s: int = 7) -> np.ndarray:
    """
    Model Baseline Heuristik: Seasonal Naive (y_{t+h} = y_{t+h-s}).
    """
    last_season = train_series.iloc[-s:].values
    return np.tile(last_season, int(np.ceil(horizon / s)))[:horizon]


def lstm_forecast(
    train_series: pd.Series,
    horizon: int = 7,
    window_size: int = 14,
    hidden_dim: int = 16,
    epochs: int = 30,
    lr: float = 0.02,
    train_exog: Optional[pd.DataFrame] = None,
    future_exog: Optional[pd.DataFrame] = None,
) -> np.ndarray:
    """
    Melatih model LSTM (Multivariate bila train_exog & future_exog tersedia)
    dengan scaling eksklusif pada train_series/train_exog, lalu melakukan
    proyeksi 7 hari dan inverse transform ke skala porsi asli.
    """
    vals = train_series.values.astype(float)
    if float(np.max(vals)) == 0.0:
        return np.zeros(horizon)
    if len(vals) - window_size < 10:
        return np.full(horizon, float(np.mean(vals)))

    artifact = fit_lstm_multivariate(
        train_series,
        exog=train_exog,
        window_size=window_size,
        hidden_dim=hidden_dim,
        epochs=epochs,
        lr=lr,
    )
    return predict_lstm_multivariate_7_days_ahead(
        artifact,
        train_series,
        exog_history=train_exog,
        exog_future=future_exog,
        horizon=horizon,
    )


def croston_sba_forecast(series: pd.Series, horizon: int = 7, alpha: float = 0.1) -> np.ndarray:
    """
    Syntetos-Boylan Approximation (SBA / Croston) untuk permintaan intermiten / sparse.
    """
    vals = series.values
    nz = np.where(vals > 0)[0]
    if len(nz) == 0:
        return np.zeros(horizon)

    intervals = np.diff(np.concatenate(([0], nz)))
    sizes = vals[nz]

    z = sizes[0]
    p = intervals[0] if len(intervals) > 0 and intervals[0] > 0 else 1.0

    for i in range(1, len(sizes)):
        z = alpha * sizes[i] + (1 - alpha) * z
        p = alpha * intervals[i] + (1 - alpha) * p

    demand_rate = (1.0 - alpha / 2.0) * (z / p if p > 0 else 0.0)
    return np.full(horizon, max(0.0, float(demand_rate)))


def rolling_origin_evaluation(
    series: pd.Series,
    exog: Optional[pd.DataFrame] = None,
    order: Optional[Tuple[int, int, int]] = None,
    seasonal_order: Optional[Tuple[int, int, int, int]] = None,
    sarima_order: Optional[Tuple[int, int, int]] = None,
    sarima_seasonal: Optional[Tuple[int, int, int, int]] = None,
    sarimax_order: Optional[Tuple[int, int, int]] = None,
    sarimax_seasonal: Optional[Tuple[int, int, int, int]] = None,
    horizon: int = 7,
    n_splits: int = 4,
    include_croston: bool = True,
    return_predictions: bool = True,
    lstm_epochs: int = 30,
) -> Union[Tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame], Tuple[pd.DataFrame, pd.DataFrame]]:
    """
    Evaluasi peramalan out-of-sample berbasis Rolling-Origin Cross-Validation
    yang bebas data leakage (parameter search AIC & scaler fit hanya pada data pra-test):
    - Eksperimen A: SARIMA (tanpa eksogen) vs SARIMAX (dengan eksogen)
    - Eksperimen B: SARIMAX vs LSTM Multivariate (dengan himpunan eksogen yang sama)
    - Kontrol & Intermiten: Seasonal Naive + Croston SBA
    """
    total_len = len(series)
    test_len = horizon * n_splits
    start_train_len = total_len - test_len

    pretest_s = series.iloc[:start_train_len]
    pretest_exog = exog.iloc[:start_train_len] if exog is not None else None

    if sarima_order is None or sarima_seasonal is None:
        if order is not None and seasonal_order is not None:
            sarima_order, sarima_seasonal = order, seasonal_order
        else:
            sarima_order, sarima_seasonal, _ = fast_candidate_search(pretest_s, exog=None, criterion='aic')

    if sarimax_order is None or sarimax_seasonal is None:
        if order is not None and seasonal_order is not None:
            sarimax_order, sarimax_seasonal = order, seasonal_order
        elif pretest_exog is not None:
            sarimax_order, sarimax_seasonal, _ = fast_candidate_search(pretest_s, exog=pretest_exog, criterion='aic')
        else:
            sarimax_order, sarimax_seasonal = sarima_order, sarima_seasonal

    fold_details: List[Dict] = []
    pred_records: List[Dict] = []

    for fold in range(n_splits):
        train_end_idx = start_train_len + (fold * horizon)
        val_end_idx = train_end_idx + horizon

        train_s = series.iloc[:train_end_idx]
        val_s = series.iloc[train_end_idx:val_end_idx]
        val_dates = series.index[train_end_idx:val_end_idx]
        actuals = val_s.values

        # 1. Seasonal Naive
        sn_pred = seasonal_naive_forecast(train_s, horizon=horizon, s=7)

        # 2. SARIMA (Eksperimen A: tanpa eksogen)
        try:
            with warnings.catch_warnings():
                warnings.simplefilter('ignore')
                sarima = SARIMAX(
                    train_s,
                    order=sarima_order,
                    seasonal_order=sarima_seasonal,
                    enforce_stationarity=False,
                    enforce_invertibility=False,
                )
                sarima_fit = sarima.fit(disp=False, maxiter=50)
                sarima_pred = sarima_fit.get_forecast(steps=horizon).predicted_mean.clip(lower=0.0).values
        except Exception:
            sarima_pred = np.full(horizon, float(train_s.mean()))

        # 3. SARIMAX (Eksperimen A & B: dengan eksogen)
        if exog is not None:
            train_exog = exog.iloc[:train_end_idx]
            val_exog = exog.iloc[train_end_idx:val_end_idx]
            try:
                with warnings.catch_warnings():
                    warnings.simplefilter('ignore')
                    sarimax = SARIMAX(
                        train_s,
                        exog=train_exog,
                        order=sarimax_order,
                        seasonal_order=sarimax_seasonal,
                        enforce_stationarity=False,
                        enforce_invertibility=False,
                    )
                    sarimax_fit = sarimax.fit(disp=False, maxiter=50)
                    sarimax_pred = sarimax_fit.get_forecast(steps=horizon, exog=val_exog).predicted_mean.clip(lower=0.0).values
            except Exception:
                sarimax_pred = sarima_pred
        else:
            train_exog = None
            val_exog = None
            sarimax_pred = sarima_pred

        # 4. LSTM Multivariate (Eksperimen B: demand + eksogen identik, scaling fit di train saja)
        try:
            lstm_pred = lstm_forecast(
                train_s,
                horizon=horizon,
                window_size=14,
                epochs=lstm_epochs,
                train_exog=train_exog,
                future_exog=val_exog,
            )
        except Exception:
            lstm_pred = sn_pred

        preds_dict: Dict[str, np.ndarray] = {
            'Seasonal Naive': sn_pred,
            'SARIMA': sarima_pred,
            'SARIMAX': sarimax_pred,
            'LSTM Multivariate': lstm_pred,
        }

        if include_croston:
            preds_dict['Croston SBA'] = croston_sba_forecast(train_s, horizon=horizon)

        for m_name, p_arr in preds_dict.items():
            p_clean = np.clip(np.asarray(p_arr, dtype=float), a_min=0.0, a_max=None)
            m_metrics = calculate_metrics(actuals, p_clean)
            fold_details.append({
                'fold': fold + 1,
                'model': m_name,
                'val_start': val_dates[0].strftime('%Y-%m-%d'),
                'val_end': val_dates[-1].strftime('%Y-%m-%d'),
                'MAE': m_metrics['MAE'],
                'RMSE': m_metrics['RMSE'],
                'WAPE': m_metrics['WAPE'],
                'MAPE': m_metrics['MAPE'],
                'Bias': m_metrics['Bias'],
            })
            if return_predictions:
                for dt, act_v, pred_v in zip(val_dates, actuals, p_clean):
                    pred_records.append({
                        'fold': fold + 1,
                        'date': dt.strftime('%Y-%m-%d'),
                        'model': m_name,
                        'actual': float(act_v),
                        'predicted': round(float(pred_v), 4),
                        'error': round(float(pred_v - act_v), 4),
                    })

    df_folds = pd.DataFrame(fold_details)
    df_summary = (
        df_folds.groupby('model', as_index=False)
        .agg({'MAE': 'mean', 'RMSE': 'mean', 'WAPE': 'mean', 'MAPE': 'mean', 'Bias': 'mean'})
        .round(4)
    )

    if return_predictions:
        return df_folds, df_summary, pd.DataFrame(pred_records)
    return df_folds, df_summary


def select_best_oos_model(
    df_summary: pd.DataFrame,
    sbc_class: str = 'Smooth',
) -> str:
    """
    Memilih model terbaik per produk berdasarkan evaluasi out-of-sample (bukan AIC saja).
    Kriteria peringkat: WAPE terkecil, lalu MAE terkecil, lalu RMSE terkecil.
    - Smooth / Erratic: membandingkan SARIMA, SARIMAX, LSTM Multivariate.
    - Intermittent / Lumpy: menyertakan Croston SBA sebagai kandidat resmi.
    """
    allowed = ['SARIMA', 'SARIMAX', 'LSTM Multivariate']
    if sbc_class in ('Intermittent', 'Lumpy'):
        allowed.append('Croston SBA')

    sub = df_summary[df_summary['model'].isin(allowed)].copy()
    if sub.empty:
        return 'SARIMA'
    sub = sub.sort_values(by=['WAPE', 'MAE', 'RMSE'], ascending=[True, True, True])
    return str(sub.iloc[0]['model'])
