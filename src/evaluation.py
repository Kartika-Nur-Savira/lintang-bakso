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
        fit_sarima_model,
        fit_sarimax_model,
        apply_target_transform,
        inverse_target_transform,
        extract_clean_residuals,
        _resolve_default_trend,
    )
except ImportError:
    from .modeling import (
        fast_candidate_search,
        fit_lstm_multivariate,
        predict_lstm_multivariate_7_days_ahead,
        fit_sarima_model,
        fit_sarimax_model,
        apply_target_transform,
        inverse_target_transform,
        extract_clean_residuals,
        _resolve_default_trend,
    )
from scipy import stats as scipy_stats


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
    Menangani NaN (hari toko tutup) secara kausal dengan fallback ke pengamatan terbuka terdekat.
    """
    clean = train_series.ffill().bfill().fillna(0.0)
    last_season = clean.iloc[-s:].values.astype(float)
    return np.tile(last_season, int(np.ceil(horizon / s)))[:horizon]


def static_stock_forecast(train_series: pd.Series, horizon: int = 7) -> np.ndarray:
    """
    Baseline operasional stok statis untuk item intermittent/lumpy:
    pembulatan rata-rata permintaan pada hari operasional terbuka (train_series.dropna()).
    """
    clean = train_series.dropna().values.astype(float)
    if len(clean) == 0:
        return np.zeros(horizon, dtype=float)
    level = max(0.0, float(np.round(np.mean(clean))))
    return np.full(horizon, level, dtype=float)


def lstm_forecast(
    train_series: pd.Series,
    horizon: int = 7,
    window_size: int = 14,
    hidden_dim: int = 16,
    epochs: int = 30,
    lr: float = 0.02,
    train_exog: Optional[pd.DataFrame] = None,
    future_exog: Optional[pd.DataFrame] = None,
    seed: int = 42,
) -> np.ndarray:
    """
    Melatih model LSTM (Multivariate bila train_exog & future_exog tersedia)
    dengan scaling eksklusif pada train_series/train_exog, lalu melakukan
    proyeksi 7 hari dan inverse transform ke skala porsi asli.
    """
    vals = train_series.ffill().bfill().fillna(0.0).values.astype(float)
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
        seed=seed,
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
    Syntetos-Boylan Approximation (SBA / Croston) yang diperbaiki untuk permintaan intermiten / sparse:
    1. Mengabaikan NaN (hari toko tutup) agar interval antar-kejadian hanya menghitung hari operasional.
    2. Menghitung interval 1-berbasis yang benar: np.diff(np.concatenate(([-1], nz))) sehingga kejadian
       pertama pada indeks 0 memiliki interval 1 (bukan 0 yang menyebabkan inisialisasi p terdistorsi).
    3. Menangani periode nol di ujung series (trailing zeros / item dorman/discontinued): apabila
       lama hari tanpa permintaan melebihi estimasi interval p, peluang kejadian meluruh dengan
       faktor (1 - alpha) ** max(0, trailing_zeros - p), mencegah prediksi membeku pada laju lama.
    """
    vals = pd.Series(series).dropna().values.astype(float)
    nz = np.where(vals > 0)[0]
    if len(nz) == 0:
        return np.zeros(horizon, dtype=float)

    intervals = np.diff(np.concatenate(([-1], nz))).astype(float)
    sizes = vals[nz].astype(float)

    z = float(sizes[0])
    # Left-censoring guard: jika penjualan pertama kebetulan berada di hari ke-0 (awal observasi),
    # interval sebelumnya tidak teramati sehingga tidak boleh diasumsikan = 1 hari bila ada observasi berikutnya.
    p = float(intervals[1]) if (nz[0] == 0 and len(intervals) > 1) else float(intervals[0])

    for i in range(1, len(sizes)):
        z = alpha * sizes[i] + (1.0 - alpha) * z
        p = alpha * intervals[i] + (1.0 - alpha) * p

    trailing_zeros = float(len(vals) - 1 - int(nz[-1]))
    obsolescence_decay = (1.0 - alpha) ** max(0.0, trailing_zeros - p)
    demand_rate = (1.0 - alpha / 2.0) * (z / p if p > 0.0 else 0.0) * obsolescence_decay
    return np.full(horizon, max(0.0, float(demand_rate)), dtype=float)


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


# ==============================================================================
# EVALUASI V2: 8-FOLD ROLLING ORIGIN (4 SELECTION + 4 HOLDOUT), MASE/RMSSE, P80/P90
# ==============================================================================

def compute_scale_factors(train_series: pd.Series, s: int = 7) -> Tuple[float, float]:
    """
    Menghitung skala MASE & RMSSE in-sample berbasis Seasonal Naive lag-s
    pada observasi terbuka (non-NaN), dengan fallback aman apabila skala bernilai nol:
    1) Seasonal naive lag-s pada train_series terbuka
    2) Naive lag-1 pada train_series terbuka
    3) Mean absolut / std non-zero pada train_series terbuka
    4) 1.0 (konstan positif agar metrik selalu terdefinisi)
    """
    clean = pd.Series(train_series).dropna().values.astype(float)
    scale_mae = 0.0
    scale_rmse = 0.0

    if len(clean) > s:
        diffs_s = clean[s:] - clean[:-s]
        scale_mae = float(np.mean(np.abs(diffs_s)))
        scale_rmse = float(np.sqrt(np.mean(diffs_s ** 2)))

    if scale_mae <= 1e-8 and len(clean) > 1:
        diffs_1 = np.diff(clean)
        scale_mae = float(np.mean(np.abs(diffs_1)))
    if scale_rmse <= 1e-8 and len(clean) > 1:
        diffs_1 = np.diff(clean)
        scale_rmse = float(np.sqrt(np.mean(diffs_1 ** 2)))

    if scale_mae <= 1e-8 and len(clean) > 0:
        scale_mae = float(np.mean(np.abs(clean)))
    if scale_rmse <= 1e-8 and len(clean) > 0:
        scale_rmse = float(np.sqrt(np.mean(clean ** 2)))

    return (
        scale_mae if scale_mae > 1e-8 else 1.0,
        scale_rmse if scale_rmse > 1e-8 else 1.0,
    )


def calculate_metrics_v2(
    actual: np.ndarray,
    predicted: np.ndarray,
    train_series: pd.Series,
    is_continuous: bool = True,
    s: int = 7,
) -> Dict[str, float]:
    """
    Menghitung set metrik V2 untuk satu fold rolling-origin:
    - MAE, RMSE, Bias
    - MASE, RMSSE (berbasis skala seasonal naive in-sample dengan fallback)
    - TotalError7D = |sum(predicted) - sum(actual)| pada fold 7 hari
    - WAPE: hanya dihitung untuk item Smooth/Erratic (is_continuous=True); NaN jika
            item Intermittent/Lumpy atau jika sum(actual) == 0 dan sum(|err|) > 0.
    """
    actual_arr = np.asarray(actual, dtype=float)
    pred_arr = np.clip(np.asarray(predicted, dtype=float), a_min=0.0, a_max=None)

    valid_mask = np.isfinite(actual_arr) & np.isfinite(pred_arr)
    if not np.any(valid_mask):
        return {
            'MAE': float('nan'), 'RMSE': float('nan'), 'Bias': float('nan'),
            'MASE': float('nan'), 'RMSSE': float('nan'), 'TotalError7D': float('nan'),
            'WAPE': float('nan'),
        }

    act_v = actual_arr[valid_mask]
    pred_v = pred_arr[valid_mask]
    errors = pred_v - act_v
    abs_errors = np.abs(errors)

    mae = float(np.mean(abs_errors))
    rmse = float(np.sqrt(np.mean(errors ** 2)))
    bias = float(np.mean(errors))
    total_err_7d = float(np.abs(np.sum(pred_v) - np.sum(act_v)))

    scale_mae, scale_rmse = compute_scale_factors(train_series, s=s)
    mase = mae / scale_mae
    rmsse = rmse / scale_rmse

    if is_continuous:
        total_actual = float(np.sum(act_v))
        if total_actual > 0.0:
            wape = float((np.sum(abs_errors) / total_actual) * 100.0)
        elif np.sum(abs_errors) == 0.0:
            wape = 0.0
        else:
            wape = float('nan')
    else:
        wape = float('nan')

    return {
        'MAE': round(mae, 4),
        'RMSE': round(rmse, 4),
        'Bias': round(bias, 4),
        'MASE': round(mase, 4),
        'RMSSE': round(rmsse, 4),
        'TotalError7D': round(total_err_7d, 4),
        'WAPE': round(wape, 2) if np.isfinite(wape) else float('nan'),
    }


def evaluate_smooth_erratic_8fold(
    series_raw: pd.Series,
    series_imputed: pd.Series,
    exog_v2: pd.DataFrame,
    sarima_order: Tuple[int, int, int],
    sarima_seasonal: Tuple[int, int, int, int],
    sarima_transform: str,
    sarimax_order: Tuple[int, int, int],
    sarimax_seasonal: Tuple[int, int, int, int],
    sarimax_transform: str,
    horizon: int = 7,
    n_selection_folds: int = 4,
    n_holdout_folds: int = 4,
    lstm_seeds: Tuple[int, ...] = (42, 43, 44, 45, 46),
    lstm_epochs: int = 30,
) -> Tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """
    Evaluasi 8-fold x 7-hari (56 hari terakhir) untuk item Smooth/Erratic:
    - Folds 1..4 (selection): dipakai untuk seleksi model per item (tidak membocorkan holdout)
    - Folds 5..8 (holdout, 28 hari terakhir): pelaporan akhir murni out-of-sample
    Model: Seasonal Naive, SARIMA (target NaN), SARIMAX (target NaN + eksogen V2),
           dan LSTM Multivariate (target imputasi kausal + eksogen V2, multi-seed).
    """
    total_folds = n_selection_folds + n_holdout_folds
    total_len = len(series_raw)
    start_train_len = total_len - total_folds * horizon

    fold_rows: List[Dict] = []
    pred_rows: List[Dict] = []
    seed_fold_rows: List[Dict] = []

    for fold in range(total_folds):
        fold_num = fold + 1
        phase = 'selection' if fold_num <= n_selection_folds else 'holdout'
        train_end = start_train_len + fold * horizon
        val_end = train_end + horizon

        tr_raw = series_raw.iloc[:train_end]
        va_raw = series_raw.iloc[train_end:val_end]
        tr_imp = series_imputed.iloc[:train_end]
        tr_exog = exog_v2.iloc[:train_end]
        va_exog = exog_v2.iloc[train_end:val_end]
        val_dates = series_raw.index[train_end:val_end]
        actuals = va_raw.values.astype(float)

        # 1. Seasonal Naive
        sn_pred = seasonal_naive_forecast(tr_raw, horizon=horizon, s=7)

        # 2. SARIMA V2 (NaN closed days + transform terpilih pada pra-holdout)
        try:
            with warnings.catch_warnings():
                warnings.simplefilter('ignore')
                tr_sar = apply_target_transform(tr_raw, transform=sarima_transform)
                res_sar = fit_sarima_model(
                    tr_sar,
                    order=sarima_order,
                    seasonal_order=sarima_seasonal,
                    maxiter=80,
                )
                pred_raw = res_sar.get_forecast(steps=horizon).predicted_mean.values
                sarima_pred = inverse_target_transform(pred_raw, transform=sarima_transform)
        except Exception:
            sarima_pred = np.full(horizon, float(tr_raw.dropna().mean()))

        # 3. SARIMAX V2 (NaN closed days + eksogen V2 + transform terpilih pada pra-holdout)
        try:
            with warnings.catch_warnings():
                warnings.simplefilter('ignore')
                tr_sx = apply_target_transform(tr_raw, transform=sarimax_transform)
                res_sx = fit_sarimax_model(
                    tr_sx,
                    exog=tr_exog,
                    order=sarimax_order,
                    seasonal_order=sarimax_seasonal,
                    maxiter=80,
                )
                pred_raw_sx = res_sx.get_forecast(steps=horizon, exog=va_exog).predicted_mean.values
                sarimax_pred = inverse_target_transform(pred_raw_sx, transform=sarimax_transform)
        except Exception:
            sarimax_pred = sarima_pred.copy()

        # 4. LSTM Multivariate (5 seeds)
        seed_preds = []
        for s_val in lstm_seeds:
            try:
                p_seed = lstm_forecast(
                    tr_imp,
                    horizon=horizon,
                    window_size=14,
                    epochs=lstm_epochs,
                    train_exog=tr_exog,
                    future_exog=va_exog,
                    seed=s_val,
                )
            except Exception:
                p_seed = sn_pred.copy()
            p_seed = np.clip(np.asarray(p_seed, dtype=float), a_min=0.0, a_max=None)
            seed_preds.append(p_seed)
            m_seed = calculate_metrics_v2(actuals, p_seed, tr_raw, is_continuous=True, s=7)
            seed_fold_rows.append({
                'fold': fold_num,
                'phase': phase,
                'seed': s_val,
                **m_seed,
            })

        lstm_mean_pred = np.mean(np.vstack(seed_preds), axis=0)

        preds_map = {
            'Seasonal Naive': sn_pred,
            'SARIMA': sarima_pred,
            'SARIMAX': sarimax_pred,
            'LSTM Multivariate': lstm_mean_pred,
        }

        for m_name, p_arr in preds_map.items():
            p_clean = np.clip(np.asarray(p_arr, dtype=float), a_min=0.0, a_max=None)
            m_dict = calculate_metrics_v2(actuals, p_clean, tr_raw, is_continuous=True, s=7)
            fold_rows.append({
                'fold': fold_num,
                'phase': phase,
                'model': m_name,
                'val_start': val_dates[0].strftime('%Y-%m-%d'),
                'val_end': val_dates[-1].strftime('%Y-%m-%d'),
                **m_dict,
            })
            for dt, act_v, pred_v in zip(val_dates, actuals, p_clean):
                pred_rows.append({
                    'fold': fold_num,
                    'phase': phase,
                    'date': dt.strftime('%Y-%m-%d'),
                    'model': m_name,
                    'actual': float(act_v),
                    'predicted': round(float(pred_v), 4),
                    'error_signed': round(float(act_v - pred_v), 4),
                })

    return pd.DataFrame(fold_rows), pd.DataFrame(pred_rows), pd.DataFrame(seed_fold_rows)


def evaluate_intermittent_lumpy_8fold(
    series_raw: pd.Series,
    horizon: int = 7,
    n_selection_folds: int = 4,
    n_holdout_folds: int = 4,
    croston_alpha: float = 0.1,
) -> Tuple[pd.DataFrame, pd.DataFrame]:
    """
    Evaluasi 8-fold x 7-hari untuk item Intermittent/Lumpy:
    Membandingkan Croston SBA (revisi) vs Stok Statis vs Seasonal Naive.
    """
    total_folds = n_selection_folds + n_holdout_folds
    total_len = len(series_raw)
    start_train_len = total_len - total_folds * horizon

    fold_rows: List[Dict] = []
    pred_rows: List[Dict] = []

    for fold in range(total_folds):
        fold_num = fold + 1
        phase = 'selection' if fold_num <= n_selection_folds else 'holdout'
        train_end = start_train_len + fold * horizon
        val_end = train_end + horizon

        tr_raw = series_raw.iloc[:train_end]
        va_raw = series_raw.iloc[train_end:val_end]
        val_dates = series_raw.index[train_end:val_end]
        actuals = va_raw.values.astype(float)

        preds_map = {
            'Croston SBA': croston_sba_forecast(tr_raw, horizon=horizon, alpha=croston_alpha),
            'Static Stock': static_stock_forecast(tr_raw, horizon=horizon),
            'Seasonal Naive': seasonal_naive_forecast(tr_raw, horizon=horizon, s=7),
        }

        for m_name, p_arr in preds_map.items():
            p_clean = np.clip(np.asarray(p_arr, dtype=float), a_min=0.0, a_max=None)
            m_dict = calculate_metrics_v2(actuals, p_clean, tr_raw, is_continuous=False, s=7)
            fold_rows.append({
                'fold': fold_num,
                'phase': phase,
                'model': m_name,
                'val_start': val_dates[0].strftime('%Y-%m-%d'),
                'val_end': val_dates[-1].strftime('%Y-%m-%d'),
                **m_dict,
            })
            for dt, act_v, pred_v in zip(val_dates, actuals, p_clean):
                pred_rows.append({
                    'fold': fold_num,
                    'phase': phase,
                    'date': dt.strftime('%Y-%m-%d'),
                    'model': m_name,
                    'actual': float(act_v),
                    'predicted': round(float(pred_v), 4),
                    'error_signed': round(float(act_v - pred_v), 4),
                })

    return pd.DataFrame(fold_rows), pd.DataFrame(pred_rows)


def run_wilcoxon_holdout(
    holdout_item_df: pd.DataFrame,
    model_a: str,
    model_b: str,
    metric: str = 'MASE',
) -> Dict:
    """
    Uji Wilcoxon Signed-Rank berpasangan pada metrik skala (MASE) di periode holdout.
    """
    piv = holdout_item_df.pivot(index='item_name', columns='model', values=metric)
    sub = piv[[model_a, model_b]].dropna()
    diffs = sub[model_a].values - sub[model_b].values
    nonzero = diffs[np.abs(diffs) > 1e-12]
    if len(nonzero) == 0:
        return {
            'comparison': f'{model_a} vs {model_b}',
            'metric': metric,
            'n_items': int(len(sub)),
            'median_a': float(sub[model_a].median()),
            'median_b': float(sub[model_b].median()),
            'mean_a': float(sub[model_a].mean()),
            'mean_b': float(sub[model_b].mean()),
            'stat': float('nan'),
            'p_value': 1.0,
            'significant_05': False,
        }
    stat, p_val = scipy_stats.wilcoxon(sub[model_a].values, sub[model_b].values)
    return {
        'comparison': f'{model_a} vs {model_b}',
        'metric': metric,
        'n_items': int(len(sub)),
        'median_a': float(sub[model_a].median()),
        'median_b': float(sub[model_b].median()),
        'mean_a': float(sub[model_a].mean()),
        'mean_b': float(sub[model_b].mean()),
        'stat': float(stat),
        'p_value': float(p_val),
        'significant_05': bool(p_val < 0.05),
    }


def compute_empirical_quantiles_and_weekly(
    daily_forecast_df: pd.DataFrame,
    cv_preds_df: pd.DataFrame,
    raw_df: pd.DataFrame,
) -> Tuple[pd.DataFrame, pd.DataFrame]:
    """
    Menghitung kuantil empiris harian P80 dan P90 dari distribusi error CV (actual - predicted)
    masing-masing item & model terpilih, tanpa ceil(mean) harian:
    - daily_df columns: date, item_name, model_used, forecast_mean, p80, p90
    - weekly_df: menjumlahkan per minggu lebih dulu baru dibulatkan ke atas (ceil), disertai
      sanity check terhadap rata-rata historis mingguan (5 x rata-rata weekday + 2 x rata-rata weekend).
    """
    open_df = raw_df[raw_df['is_open'] == True].copy()
    open_df['is_wknd'] = pd.to_datetime(open_df['date']).dt.dayofweek.isin([5, 6])
    hist_stats = (
        open_df.groupby(['item_name', 'is_wknd'])['qty_payment']
        .mean()
        .unstack(fill_value=0.0)
    )

    out_daily_parts = []
    weekly_rows = []

    for item_name, item_fc in daily_forecast_df.groupby('item_name', sort=False):
        model_used = str(item_fc['model_used'].iloc[0])
        sub_cv = cv_preds_df[
            (cv_preds_df['item_name'] == item_name) & (cv_preds_df['model'] == model_used)
        ]
        if sub_cv.empty:
            q80_daily, q90_daily = 0.0, 0.0
        else:
            daily_errs = (sub_cv['actual'].values - sub_cv['predicted'].values).astype(float)
            q80_daily = float(np.quantile(daily_errs, 0.80))
            q90_daily = float(np.quantile(daily_errs, 0.90))

        part = item_fc.copy()
        part['forecast_mean'] = np.round(np.maximum(0.0, part['forecast_mean'].values), 4)
        part['p80'] = np.round(np.maximum(0.0, part['forecast_mean'].values + q80_daily), 4)
        part['p90'] = np.round(np.maximum(0.0, part['forecast_mean'].values + q90_daily), 4)
        out_daily_parts.append(part[['date', 'item_name', 'model_used', 'forecast_mean', 'p80', 'p90']])

        sum_mean = float(part['forecast_mean'].sum())
        sum_p80 = float(part['p80'].sum())
        sum_p90 = float(part['p90'].sum())

        wkday_mean = float(hist_stats.loc[item_name, False]) if (item_name in hist_stats.index and False in hist_stats.columns) else 0.0
        wknd_mean = float(hist_stats.loc[item_name, True]) if (item_name in hist_stats.index and True in hist_stats.columns) else 0.0
        hist_weekly_avg = 5.0 * wkday_mean + 2.0 * wknd_mean

        weekly_rows.append({
            'item_name': item_name,
            'model_used': model_used,
            'weekly_forecast_mean_raw': round(sum_mean, 2),
            'weekly_forecast_ceil': int(np.ceil(sum_mean)),
            'weekly_p80_raw': round(sum_p80, 2),
            'weekly_p80_ceil': int(np.ceil(sum_p80)),
            'weekly_p90_raw': round(sum_p90, 2),
            'weekly_p90_ceil': int(np.ceil(sum_p90)),
            'hist_weekly_avg': round(hist_weekly_avg, 2),
            'diff_vs_hist_weekly': round(sum_mean - hist_weekly_avg, 2),
        })

    daily_out = pd.concat(out_daily_parts, ignore_index=True) if out_daily_parts else pd.DataFrame()
    weekly_out = pd.DataFrame(weekly_rows)
    return daily_out, weekly_out


def evaluate_smooth_item_worker(task: Tuple) -> Tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """
    Helper paralel (top-level picklable) untuk evaluasi 8-fold satu item Smooth/Erratic.
    """
    (
        item, category, sbc_cls, y_raw, y_imp, x_v2,
        sar_o, sar_so, sar_tr, sx_o, sx_so, sx_tr,
        lstm_seeds, lstm_epochs,
    ) = task
    f_df, p_df, s_df = evaluate_smooth_erratic_8fold(
        series_raw=y_raw,
        series_imputed=y_imp,
        exog_v2=x_v2,
        sarima_order=sar_o,
        sarima_seasonal=sar_so,
        sarima_transform=sar_tr,
        sarimax_order=sx_o,
        sarimax_seasonal=sx_so,
        sarimax_transform=sx_tr,
        lstm_seeds=lstm_seeds,
        lstm_epochs=lstm_epochs,
    )
    for d in (f_df, p_df, s_df):
        d['item_name'] = item
        d['category'] = category
        d['sbc_class'] = sbc_cls
        d['eval_scope'] = 'Smooth/Erratic'
    return f_df, p_df, s_df


# ==============================================================================
# EVALUASI V3: DUAN SMEARING, TANPA TRANSFORM, POLICY COMPARISON, POOLED P80/P90
# ==============================================================================

def format_p_value(p_val: float) -> str:
    """Memformat p-value dengan aturan: laporkan '< 0.0001' jika p < 0.0001 (termasuk 0)."""
    if not np.isfinite(p_val):
        return "NaN"
    if p_val < 0.0001:
        return "< 0.0001"
    return f"{p_val:.4f}"


def count_trailing_zero_days(series_raw: pd.Series) -> int:
    """
    Menghitung jumlah hari kalender berturut-turut dengan permintaan nol/kosong di ujung deret
    hingga tanggal terakhir observasi. Item dengan >= 180 hari nol berturut-turut ditandai inactive.
    """
    s = pd.Series(series_raw).sort_index()
    vals = s.fillna(0.0).values.astype(float)
    nz = np.where(vals > 0.0)[0]
    if len(nz) == 0:
        return int(len(vals))
    if isinstance(s.index, pd.DatetimeIndex):
        return int((s.index[-1] - s.index[int(nz[-1])]).days)
    return int(len(vals) - 1 - int(nz[-1]))


def empirical_weekly_quantile_stock_forecast(
    train_series: pd.Series,
    quantile: float = 0.80,
    horizon: int = 7,
) -> np.ndarray:
    """
    Kebijakan stok berbasis kuantil empiris permintaan mingguan historis untuk item Intermittent/Lumpy:
    Membentuk blok 7-hari berturut-turut pada train_series (dari akhir ke belakang), mengambil
    kuantil Q_p mingguan, dan mengonversi menjadi laju harian konstan Q_p / 7.
    """
    vals = pd.Series(train_series).fillna(0.0).values.astype(float)
    n_weeks = len(vals) // 7
    if n_weeks == 0:
        return np.zeros(horizon, dtype=float)
    trimmed = vals[len(vals) - n_weeks * 7:]
    weekly_totals = trimmed.reshape(n_weeks, 7).sum(axis=1)
    q_week = float(np.quantile(weekly_totals, quantile))
    return np.full(horizon, max(0.0, q_week / 7.0), dtype=float)


def _fit_and_predict_pair(
    tr_raw: pd.Series,
    exog_tr: Optional[pd.DataFrame],
    exog_va: Optional[pd.DataFrame],
    order: Tuple[int, int, int],
    seasonal_order: Tuple[int, int, int, int],
    transform: str,
    horizon: int = 7,
    maxiter: int = 120,
) -> Tuple[np.ndarray, np.ndarray, bool]:
    """
    Melatih SARIMA/SARIMAX dan mengembalikan (pred_duan_smearing, pred_naive_bt, converged_flag).
    """
    with warnings.catch_warnings():
        warnings.simplefilter('ignore')
        tr_t = apply_target_transform(tr_raw, transform=transform)
        if exog_tr is None:
            res = fit_sarima_model(tr_t, order=order, seasonal_order=seasonal_order, maxiter=maxiter)
            pred_z = res.get_forecast(steps=horizon).predicted_mean.values
        else:
            res = fit_sarimax_model(tr_t, exog=exog_tr, order=order, seasonal_order=seasonal_order, maxiter=maxiter)
            pred_z = res.get_forecast(steps=horizon, exog=exog_va).predicted_mean.values
        converged = bool(getattr(res, 'mle_retvals', {}).get('converged', True))
        clean_resids = extract_clean_residuals(res)
        pred_duan = inverse_target_transform(pred_z, transform=transform, smearing_resids=clean_resids)
        pred_naive = inverse_target_transform(pred_z, transform=transform, smearing_resids=None)
    return pred_duan, pred_naive, converged


def evaluate_smooth_erratic_8fold_v3(
    series_raw: pd.Series,
    series_imputed: pd.Series,
    exog_v2: pd.DataFrame,
    sarima_order: Tuple[int, int, int],
    sarima_seasonal: Tuple[int, int, int, int],
    sarima_transform: str,
    sarima_none_order: Tuple[int, int, int],
    sarima_none_seasonal: Tuple[int, int, int, int],
    sarimax_order: Tuple[int, int, int],
    sarimax_seasonal: Tuple[int, int, int, int],
    sarimax_transform: str,
    sarimax_none_order: Tuple[int, int, int],
    sarimax_none_seasonal: Tuple[int, int, int, int],
    horizon: int = 7,
    n_selection_folds: int = 4,
    n_holdout_folds: int = 4,
    lstm_seeds: Tuple[int, ...] = (42, 43, 44, 45, 46),
    lstm_epochs: int = 25,
) -> Tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame, Dict]:
    """
    Evaluasi 8-fold x 7-hari V3 untuk item Smooth/Erratic:
    - SARIMA & SARIMAX dengan koreksi Duan smearing (untuk log1p/sqrt)
    - Varian tanpa smearing ('Naive BT') untuk melaporkan Bias sebelum vs sesudah koreksi
    - Varian tanpa transformasi ('No Transform') sebagai pembanding bias
    - LSTM Multivariate (5 seeds), 'SARIMA + LSTM Avg', dan kontrol 'Seasonal Naive'
    """
    total_folds = n_selection_folds + n_holdout_folds
    total_len = len(series_raw)
    start_train_len = total_len - total_folds * horizon

    fold_rows: List[Dict] = []
    pred_rows: List[Dict] = []
    seed_fold_rows: List[Dict] = []
    conv_counts = {'sarima_total': 0, 'sarima_conv': 0, 'sarimax_total': 0, 'sarimax_conv': 0}

    for fold in range(total_folds):
        fold_num = fold + 1
        phase = 'selection' if fold_num <= n_selection_folds else 'holdout'
        train_end = start_train_len + fold * horizon
        val_end = train_end + horizon

        tr_raw = series_raw.iloc[:train_end]
        va_raw = series_raw.iloc[train_end:val_end]
        tr_imp = series_imputed.iloc[:train_end]
        tr_exog = exog_v2.iloc[:train_end]
        va_exog = exog_v2.iloc[train_end:val_end]
        val_dates = series_raw.index[train_end:val_end]
        actuals = va_raw.values.astype(float)

        sn_pred = seasonal_naive_forecast(tr_raw, horizon=horizon, s=7)

        # SARIMA terpilih (Duan smearing + Naive BT)
        conv_counts['sarima_total'] += 1
        try:
            sarima_duan, sarima_naive_bt, c_sar = _fit_and_predict_pair(
                tr_raw, None, None, sarima_order, sarima_seasonal, sarima_transform, horizon=horizon
            )
            if c_sar:
                conv_counts['sarima_conv'] += 1
        except Exception:
            fallback = np.full(horizon, float(tr_raw.dropna().mean()))
            sarima_duan, sarima_naive_bt = fallback, fallback.copy()

        # SARIMA No Transform
        if sarima_transform == 'none':
            sarima_none_pred = sarima_duan.copy()
        else:
            try:
                sarima_none_pred, _, _ = _fit_and_predict_pair(
                    tr_raw, None, None, sarima_none_order, sarima_none_seasonal, 'none', horizon=horizon
                )
            except Exception:
                sarima_none_pred = sarima_duan.copy()

        # SARIMAX terpilih (D=0 terkunci; Duan smearing + Naive BT)
        conv_counts['sarimax_total'] += 1
        try:
            sarimax_duan, sarimax_naive_bt, c_sx = _fit_and_predict_pair(
                tr_raw, tr_exog, va_exog, sarimax_order, sarimax_seasonal, sarimax_transform, horizon=horizon
            )
            if c_sx:
                conv_counts['sarimax_conv'] += 1
        except Exception:
            sarimax_duan, sarimax_naive_bt = sarima_duan.copy(), sarima_naive_bt.copy()

        # SARIMAX No Transform
        if sarimax_transform == 'none':
            sarimax_none_pred = sarimax_duan.copy()
        else:
            try:
                sarimax_none_pred, _, _ = _fit_and_predict_pair(
                    tr_raw, tr_exog, va_exog, sarimax_none_order, sarimax_none_seasonal, 'none', horizon=horizon
                )
            except Exception:
                sarimax_none_pred = sarimax_duan.copy()

        # LSTM Multivariate (5 seeds)
        seed_preds = []
        for s_val in lstm_seeds:
            try:
                p_seed = lstm_forecast(
                    tr_imp,
                    horizon=horizon,
                    window_size=14,
                    epochs=lstm_epochs,
                    train_exog=tr_exog,
                    future_exog=va_exog,
                    seed=s_val,
                )
            except Exception:
                p_seed = sn_pred.copy()
            p_seed = np.clip(np.asarray(p_seed, dtype=float), a_min=0.0, a_max=None)
            seed_preds.append(p_seed)
            m_seed = calculate_metrics_v2(actuals, p_seed, tr_raw, is_continuous=True, s=7)
            seed_fold_rows.append({'fold': fold_num, 'phase': phase, 'seed': s_val, **m_seed})

        lstm_mean_pred = np.mean(np.vstack(seed_preds), axis=0)
        sarima_lstm_avg = 0.5 * (np.clip(sarima_duan, 0.0, None) + lstm_mean_pred)

        preds_map = {
            'Seasonal Naive': sn_pred,
            'SARIMA': sarima_duan,
            'SARIMAX': sarimax_duan,
            'SARIMA (Naive BT)': sarima_naive_bt,
            'SARIMAX (Naive BT)': sarimax_naive_bt,
            'SARIMA (No Transform)': sarima_none_pred,
            'SARIMAX (No Transform)': sarimax_none_pred,
            'LSTM Multivariate': lstm_mean_pred,
            'SARIMA + LSTM Avg': sarima_lstm_avg,
        }

        for m_name, p_arr in preds_map.items():
            p_clean = np.clip(np.asarray(p_arr, dtype=float), a_min=0.0, a_max=None)
            m_dict = calculate_metrics_v2(actuals, p_clean, tr_raw, is_continuous=True, s=7)
            fold_rows.append({
                'fold': fold_num,
                'phase': phase,
                'model': m_name,
                'val_start': val_dates[0].strftime('%Y-%m-%d'),
                'val_end': val_dates[-1].strftime('%Y-%m-%d'),
                **m_dict,
            })
            for dt, act_v, pred_v in zip(val_dates, actuals, p_clean):
                pred_rows.append({
                    'fold': fold_num,
                    'phase': phase,
                    'date': dt.strftime('%Y-%m-%d'),
                    'model': m_name,
                    'actual': float(act_v),
                    'predicted': round(float(pred_v), 4),
                    'error_signed': round(float(act_v - pred_v), 4),
                })

    return pd.DataFrame(fold_rows), pd.DataFrame(pred_rows), pd.DataFrame(seed_fold_rows), conv_counts


def evaluate_smooth_item_worker_v3(task: Tuple) -> Tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame, Dict]:
    (
        item, category, tier, sbc_cls, y_raw, y_imp, x_v2,
        sar_o, sar_so, sar_tr, sar_no, sar_nso,
        sx_o, sx_so, sx_tr, sx_no, sx_nso,
        lstm_seeds, lstm_epochs,
    ) = task
    f_df, p_df, s_df, conv = evaluate_smooth_erratic_8fold_v3(
        series_raw=y_raw,
        series_imputed=y_imp,
        exog_v2=x_v2,
        sarima_order=sar_o,
        sarima_seasonal=sar_so,
        sarima_transform=sar_tr,
        sarima_none_order=sar_no,
        sarima_none_seasonal=sar_nso,
        sarimax_order=sx_o,
        sarimax_seasonal=sx_so,
        sarimax_transform=sx_tr,
        sarimax_none_order=sx_no,
        sarimax_none_seasonal=sx_nso,
        lstm_seeds=lstm_seeds,
        lstm_epochs=lstm_epochs,
    )
    for d in (f_df, p_df, s_df):
        d['item_name'] = item
        d['category'] = category
        d['demand_tier'] = tier
        d['sbc_class'] = sbc_cls
        d['eval_scope'] = 'Smooth/Erratic'
    conv['item_name'] = item
    return f_df, p_df, s_df, conv


def evaluate_intermittent_lumpy_8fold_v3(
    series_raw: pd.Series,
    horizon: int = 7,
    n_selection_folds: int = 4,
    n_holdout_folds: int = 4,
    croston_alpha: float = 0.1,
) -> Tuple[pd.DataFrame, pd.DataFrame]:
    """
    Evaluasi 8-fold x 7-hari V3 untuk item Intermittent/Lumpy:
    Membandingkan Croston SBA vs Static Stock vs Seasonal Naive vs
    kebijakan stok berbasis kuantil empiris permintaan mingguan (P80 dan P90).
    """
    total_folds = n_selection_folds + n_holdout_folds
    total_len = len(series_raw)
    start_train_len = total_len - total_folds * horizon

    fold_rows: List[Dict] = []
    pred_rows: List[Dict] = []

    for fold in range(total_folds):
        fold_num = fold + 1
        phase = 'selection' if fold_num <= n_selection_folds else 'holdout'
        train_end = start_train_len + fold * horizon
        val_end = train_end + horizon

        tr_raw = series_raw.iloc[:train_end]
        va_raw = series_raw.iloc[train_end:val_end]
        val_dates = series_raw.index[train_end:val_end]
        actuals = va_raw.values.astype(float)

        preds_map = {
            'Croston SBA': croston_sba_forecast(tr_raw, horizon=horizon, alpha=croston_alpha),
            'Static Stock': static_stock_forecast(tr_raw, horizon=horizon),
            'Seasonal Naive': seasonal_naive_forecast(tr_raw, horizon=horizon, s=7),
            'Empirical Weekly P80': empirical_weekly_quantile_stock_forecast(tr_raw, quantile=0.80, horizon=horizon),
            'Empirical Weekly P90': empirical_weekly_quantile_stock_forecast(tr_raw, quantile=0.90, horizon=horizon),
        }

        for m_name, p_arr in preds_map.items():
            p_clean = np.clip(np.asarray(p_arr, dtype=float), a_min=0.0, a_max=None)
            m_dict = calculate_metrics_v2(actuals, p_clean, tr_raw, is_continuous=False, s=7)
            fold_rows.append({
                'fold': fold_num,
                'phase': phase,
                'model': m_name,
                'val_start': val_dates[0].strftime('%Y-%m-%d'),
                'val_end': val_dates[-1].strftime('%Y-%m-%d'),
                **m_dict,
            })
            for dt, act_v, pred_v in zip(val_dates, actuals, p_clean):
                pred_rows.append({
                    'fold': fold_num,
                    'phase': phase,
                    'date': dt.strftime('%Y-%m-%d'),
                    'model': m_name,
                    'actual': float(act_v),
                    'predicted': round(float(pred_v), 4),
                    'error_signed': round(float(act_v - pred_v), 4),
                })

    return pd.DataFrame(fold_rows), pd.DataFrame(pred_rows)


def compute_pooled_weekly_quantiles_and_coverage(
    daily_forecast_df: pd.DataFrame,
    cv_preds_df: pd.DataFrame,
    raw_df: pd.DataFrame,
    meta_df: pd.DataFrame,
    selected_model_map: Dict[str, str],
    inactive_items: set,
) -> Tuple[pd.DataFrame, pd.DataFrame, Dict]:
    """
    Menghitung kuantil P80 dan P90 V3 TANPA menjumlahkan kuantil harian:
    1. Menggunakan error total 7-hari per fold: E_{i,f} = sum(actual) - sum(predicted).
    2. Menormalisasi menjadi error relatif terhadap mean mingguan historis item: E_{i,f} / max(mu_weekly_i, 1.0),
       lalu melakukan pooling per tier demand (High Demand, Medium Demand, Intermittent Active).
    3. Menghitung empirical coverage di holdout (Folds 5-8) memakai kuantil yang dikalibrasi
       eksklusif pada Folds 1-4 (selection), lalu memakai pooled Folds 1-8 untuk horizon masa depan.
    4. Sanity check membandingkan forecast mingguan terhadap:
       - Rata-rata 4 minggu terakhir aktual tepat sebelum 2026-09-25 (2026-08-28 s/d 2026-09-24)
       - Baseline lama Jan-Sep (5 x weekday_mean + 2 x weekend_mean).
    """
    last_dt = pd.to_datetime(raw_df['date']).max()
    last4w_start = last_dt - pd.Timedelta(days=27)

    # Rata-rata 4 minggu terakhir aktual (28 hari = 4 minggu penuh)
    l4w_df = raw_df[pd.to_datetime(raw_df['date']) >= last4w_start].copy()
    l4w_df['qty_payment'] = l4w_df['qty_payment'].fillna(0.0)
    l4w_weekly = (l4w_df.groupby('item_name')['qty_payment'].sum() / 4.0).to_dict()

    # Baseline lama Jan-Sep (5*weekday + 2*weekend)
    open_df = raw_df[raw_df['is_open'] == True].copy()
    open_df['is_wknd'] = pd.to_datetime(open_df['date']).dt.dayofweek.isin([5, 6])
    js_stats = open_df.groupby(['item_name', 'is_wknd'])['qty_payment'].mean().unstack(fill_value=0.0)
    jansep_weekly = {}
    for item_n in js_stats.index:
        wd = float(js_stats.loc[item_n, False]) if False in js_stats.columns else 0.0
        we = float(js_stats.loc[item_n, True]) if True in js_stats.columns else 0.0
        jansep_weekly[item_n] = 5.0 * wd + 2.0 * we

    # Skala mingguan pra-holdout (Jan s/d akhir selection Folds 1-4) agar kalibrasi bebas leakage
    pre_hold_df = open_df[pd.to_datetime(open_df['date']) <= (last_dt - pd.Timedelta(days=28))]
    pre_hold_weekly = (pre_hold_df.groupby('item_name')['qty_payment'].mean() * 7.0).to_dict()

    # Bentuk pool error relatif 7-hari hanya untuk model terpilih tiap item
    meta_lookup = meta_df.set_index('item_name').to_dict(orient='index')

    chosen_mask = cv_preds_df.apply(
        lambda r: r['model'] == selected_model_map.get(r['item_name'], ''), axis=1
    )
    chosen_preds = cv_preds_df[chosen_mask].copy()
    weekly_fold_df = (
        chosen_preds.groupby(['item_name', 'fold', 'phase'], as_index=False)
        .agg({'actual': 'sum', 'predicted': 'sum'})
    )

    def _pool_tier(it: str) -> str:
        info = meta_lookup.get(it, {})
        if info.get('eval_scope') == 'Smooth/Erratic':
            return str(info.get('demand_tier', 'Medium Demand'))
        return 'Intermittent Active' if it not in inactive_items else 'Inactive'

    weekly_fold_df['pool_tier'] = weekly_fold_df['item_name'].map(_pool_tier)
    weekly_fold_df['scale_weekly'] = weekly_fold_df['item_name'].map(
        lambda it: max(float(pre_hold_weekly.get(it, jansep_weekly.get(it, 1.0))), 1.0)
    )
    weekly_fold_df['err_7d'] = weekly_fold_df['actual'] - weekly_fold_df['predicted']
    weekly_fold_df['rel_err_7d'] = weekly_fold_df['err_7d'] / weekly_fold_df['scale_weekly']

    # Kalibrasi kuantil Folds 1-4 untuk uji holdout empirical coverage (Folds 5-8)
    sel_wf = weekly_fold_df[(weekly_fold_df['phase'] == 'selection') & (weekly_fold_df['pool_tier'] != 'Inactive')]
    hold_wf = weekly_fold_df[(weekly_fold_df['phase'] == 'holdout') & (weekly_fold_df['pool_tier'] != 'Inactive')].copy()

    sel_tier_q = {}
    for t_name, grp in sel_wf.groupby('pool_tier'):
        sel_tier_q[t_name] = (
            float(np.quantile(grp['rel_err_7d'].values, 0.80)),
            float(np.quantile(grp['rel_err_7d'].values, 0.90)),
            int(len(grp)),
        )

    if not hold_wf.empty:
        hold_wf['q80_rel'] = hold_wf['pool_tier'].map(lambda t: sel_tier_q.get(t, (0.0, 0.0, 0))[0])
        hold_wf['q90_rel'] = hold_wf['pool_tier'].map(lambda t: sel_tier_q.get(t, (0.0, 0.0, 0))[1])
        hold_wf['hold_p80_ceil'] = np.ceil(np.maximum(0.0, hold_wf['predicted'] + hold_wf['q80_rel'] * hold_wf['scale_weekly']))
        hold_wf['hold_p90_ceil'] = np.ceil(np.maximum(0.0, hold_wf['predicted'] + hold_wf['q90_rel'] * hold_wf['scale_weekly']))
        hold_wf['cov80'] = hold_wf['actual'] <= hold_wf['hold_p80_ceil']
        hold_wf['cov90'] = hold_wf['actual'] <= hold_wf['hold_p90_ceil']

    coverage_report = {
        'overall_active_n': int(len(hold_wf)),
        'overall_cov80': float(hold_wf['cov80'].mean()) if not hold_wf.empty else np.nan,
        'overall_cov90': float(hold_wf['cov90'].mean()) if not hold_wf.empty else np.nan,
        'smooth_cov80': float(hold_wf[hold_wf['pool_tier'].isin(['High Demand', 'Medium Demand'])]['cov80'].mean()) if not hold_wf.empty else np.nan,
        'smooth_cov90': float(hold_wf[hold_wf['pool_tier'].isin(['High Demand', 'Medium Demand'])]['cov90'].mean()) if not hold_wf.empty else np.nan,
        'tier_coverage': hold_wf.groupby('pool_tier')[['cov80', 'cov90']].agg(['count', 'mean']).round(4) if not hold_wf.empty else pd.DataFrame(),
        'sel_tier_q': sel_tier_q,
    }

    # Untuk horizon masa depan 7 hari (setelah holdout), pool seluruh 8 fold aktif
    all_wf = weekly_fold_df[weekly_fold_df['pool_tier'] != 'Inactive'].copy()
    all_wf['scale_full'] = all_wf['item_name'].map(
        lambda it: max(float(jansep_weekly.get(it, 1.0)), 1.0)
    )
    all_wf['rel_err_full'] = all_wf['err_7d'] / all_wf['scale_full']

    full_tier_q = {}
    for t_name, grp in all_wf.groupby('pool_tier'):
        full_tier_q[t_name] = (
            float(np.quantile(grp['rel_err_full'].values, 0.80)),
            float(np.quantile(grp['rel_err_full'].values, 0.90)),
            int(len(grp)),
        )
    coverage_report['full_tier_q'] = full_tier_q

    out_daily_parts = []
    weekly_rows = []

    for item_name, item_fc in daily_forecast_df.groupby('item_name', sort=False):
        is_inact = item_name in inactive_items
        tier_p = _pool_tier(item_name)
        model_used = 'Inactive (>=180d Zero)' if is_inact else str(item_fc['model_used'].iloc[0])

        part = item_fc.copy()
        if is_inact:
            part['model_used'] = model_used
            part['forecast_mean'] = 0.0
            sum_mean = 0.0
            sum_p80_raw = 0.0
            sum_p90_raw = 0.0
        else:
            part['forecast_mean'] = np.round(np.maximum(0.0, part['forecast_mean'].values), 4)
            sum_mean = float(part['forecast_mean'].sum())
            scale_i = max(float(jansep_weekly.get(item_name, 1.0)), 1.0)
            q80_rel, q90_rel, _ = full_tier_q.get(tier_p, (0.0, 0.0, 0))
            sum_p80_raw = max(0.0, sum_mean + q80_rel * scale_i)
            sum_p90_raw = max(0.0, sum_mean + q90_rel * scale_i)

        w_ceil = int(np.ceil(sum_mean)) if not is_inact else 0
        w_p80_ceil = int(np.ceil(sum_p80_raw)) if not is_inact else 0
        w_p90_ceil = int(np.ceil(sum_p90_raw)) if not is_inact else 0

        # Alokasi proporsional kuantil mingguan (agar penjumlahan harian = total mingguan pooled, bukan penjumlahan kuantil harian independen)
        if is_inact:
            part['p80_daily_share'] = 0.0
            part['p90_daily_share'] = 0.0
        elif sum_mean > 1e-8:
            part['p80_daily_share'] = np.round(part['forecast_mean'] * (sum_p80_raw / sum_mean), 4)
            part['p90_daily_share'] = np.round(part['forecast_mean'] * (sum_p90_raw / sum_mean), 4)
        else:
            part['p80_daily_share'] = round(sum_p80_raw / len(part), 4)
            part['p90_daily_share'] = round(sum_p90_raw / len(part), 4)

        part['weekly_p80_ceil'] = w_p80_ceil
        part['weekly_p90_ceil'] = w_p90_ceil
        part['is_inactive'] = bool(is_inact)
        out_daily_parts.append(
            part[['date', 'item_name', 'model_used', 'forecast_mean', 'p80_daily_share', 'p90_daily_share', 'weekly_p80_ceil', 'weekly_p90_ceil', 'is_inactive']]
        )

        l4w_avg = float(l4w_weekly.get(item_name, 0.0))
        js_avg = float(jansep_weekly.get(item_name, 0.0))

        weekly_rows.append({
            'item_name': item_name,
            'pool_tier': tier_p,
            'is_inactive': bool(is_inact),
            'model_used': model_used,
            'weekly_forecast_mean_raw': round(sum_mean, 2),
            'weekly_forecast_ceil': w_ceil,
            'weekly_p80_raw': round(sum_p80_raw, 2),
            'weekly_p80_ceil': w_p80_ceil,
            'weekly_p90_raw': round(sum_p90_raw, 2),
            'weekly_p90_ceil': w_p90_ceil,
            'hist_last4w_weekly_avg': round(l4w_avg, 2),
            'hist_jansep_baseline': round(js_avg, 2),
            'diff_vs_last4w': round(sum_mean - l4w_avg, 2),
            'diff_vs_jansep': round(sum_mean - js_avg, 2),
        })

    daily_out = pd.concat(out_daily_parts, ignore_index=True) if out_daily_parts else pd.DataFrame()
    weekly_out = pd.DataFrame(weekly_rows)
    return daily_out, weekly_out, coverage_report


# ==============================================================================
# EVALUASI V4 (VERSI RINGKAS & BERSIH): 1 MODEL SARIMAX SERAGAM + CROSTON SBA
# ==============================================================================

def evaluate_smooth_worker_v4(task: Tuple) -> Tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame, Dict]:
    """
    Worker paralel versi ringkas (V4) untuk 25 item Smooth/Erratic pada skala asli ('none'):
    hanya mengevaluasi 4 model inti (Seasonal Naive, SARIMA, SARIMAX, LSTM Multivariate 5-seed).
    """
    (
        item, category, tier, sbc_cls, y_raw, y_imp, x_v2,
        sar_o, sar_so, sx_o, sx_so, lstm_seeds, lstm_epochs,
    ) = task
    horizon = 7
    n_sel, n_hold = 4, 4
    total_folds = n_sel + n_hold
    start_train_len = len(y_raw) - total_folds * horizon

    fold_rows, pred_rows, seed_fold_rows = [], [], []
    conv = {'sarima_total': 0, 'sarima_conv': 0, 'sarimax_total': 0, 'sarimax_conv': 0}

    for fold in range(total_folds):
        fold_num = fold + 1
        phase = 'selection' if fold_num <= n_sel else 'holdout'
        tr_end = start_train_len + fold * horizon
        va_end = tr_end + horizon

        tr_raw = y_raw.iloc[:tr_end]
        va_raw = y_raw.iloc[tr_end:va_end]
        tr_imp = y_imp.iloc[:tr_end]
        tr_x = x_v2.iloc[:tr_end]
        va_x = x_v2.iloc[tr_end:va_end]
        val_dates = y_raw.index[tr_end:va_end]
        actuals = va_raw.values.astype(float)

        sn_pred = seasonal_naive_forecast(tr_raw, horizon=horizon, s=7)

        conv['sarima_total'] += 1
        try:
            sar_pred, _, c_sar = _fit_and_predict_pair(
                tr_raw, None, None, sar_o, sar_so, 'none', horizon=horizon, maxiter=120
            )
            if c_sar:
                conv['sarima_conv'] += 1
        except Exception:
            sar_pred = np.full(horizon, float(tr_raw.dropna().mean()))

        conv['sarimax_total'] += 1
        try:
            sx_pred, _, c_sx = _fit_and_predict_pair(
                tr_raw, tr_x, va_x, sx_o, sx_so, 'none', horizon=horizon, maxiter=120
            )
            if c_sx:
                conv['sarimax_conv'] += 1
        except Exception:
            sx_pred = sar_pred.copy()

        seed_preds = []
        for sv in lstm_seeds:
            try:
                p_s = lstm_forecast(
                    tr_imp, horizon=horizon, window_size=14, epochs=lstm_epochs,
                    train_exog=tr_x, future_exog=va_x, seed=sv,
                )
            except Exception:
                p_s = sn_pred.copy()
            p_s = np.clip(np.asarray(p_s, dtype=float), a_min=0.0, a_max=None)
            seed_preds.append(p_s)
            m_s = calculate_metrics_v2(actuals, p_s, tr_raw, is_continuous=True, s=7)
            seed_fold_rows.append({'fold': fold_num, 'phase': phase, 'seed': sv, **m_s})

        lstm_pred = np.mean(np.vstack(seed_preds), axis=0)

        for m_name, p_arr in [
            ('Seasonal Naive', sn_pred),
            ('SARIMA', sar_pred),
            ('SARIMAX', sx_pred),
            ('LSTM Multivariate', lstm_pred),
        ]:
            p_clean = np.clip(np.asarray(p_arr, dtype=float), a_min=0.0, a_max=None)
            m_dict = calculate_metrics_v2(actuals, p_clean, tr_raw, is_continuous=True, s=7)
            fold_rows.append({
                'fold': fold_num, 'phase': phase, 'model': m_name,
                'val_start': val_dates[0].strftime('%Y-%m-%d'),
                'val_end': val_dates[-1].strftime('%Y-%m-%d'),
                **m_dict,
            })
            for dt, act_v, pred_v in zip(val_dates, actuals, p_clean):
                pred_rows.append({
                    'fold': fold_num, 'phase': phase,
                    'date': dt.strftime('%Y-%m-%d'), 'model': m_name,
                    'actual': float(act_v), 'predicted': round(float(pred_v), 4),
                    'error_signed': round(float(act_v - pred_v), 4),
                })

    f_df, p_df, s_df = pd.DataFrame(fold_rows), pd.DataFrame(pred_rows), pd.DataFrame(seed_fold_rows)
    for d in (f_df, p_df, s_df):
        d['item_name'] = item
        d['category'] = category
        d['demand_tier'] = tier
        d['sbc_class'] = sbc_cls
        d['eval_scope'] = 'Smooth/Erratic'
    conv['item_name'] = item
    return f_df, p_df, s_df, conv


def evaluate_intermittent_clean_8fold_v4(
    series_raw: pd.Series,
    horizon: int = 7,
    n_selection_folds: int = 4,
    n_holdout_folds: int = 4,
    croston_alpha: float = 0.1,
) -> Tuple[pd.DataFrame, pd.DataFrame]:
    """
    Evaluasi 8-fold ringkas (V4) untuk item Intermittent/Lumpy:
    Croston SBA (revisi) vs Seasonal Naive (pembanding tunggal).
    """
    total_folds = n_selection_folds + n_holdout_folds
    start_train_len = len(series_raw) - total_folds * horizon
    fold_rows, pred_rows = [], []

    for fold in range(total_folds):
        fold_num = fold + 1
        phase = 'selection' if fold_num <= n_selection_folds else 'holdout'
        tr_end = start_train_len + fold * horizon
        va_end = tr_end + horizon

        tr_raw = series_raw.iloc[:tr_end]
        va_raw = series_raw.iloc[tr_end:va_end]
        val_dates = series_raw.index[tr_end:va_end]
        actuals = va_raw.values.astype(float)

        for m_name, p_arr in [
            ('Croston SBA', croston_sba_forecast(tr_raw, horizon=horizon, alpha=croston_alpha)),
            ('Seasonal Naive', seasonal_naive_forecast(tr_raw, horizon=horizon, s=7)),
        ]:
            p_clean = np.clip(np.asarray(p_arr, dtype=float), a_min=0.0, a_max=None)
            m_dict = calculate_metrics_v2(actuals, p_clean, tr_raw, is_continuous=False, s=7)
            fold_rows.append({
                'fold': fold_num, 'phase': phase, 'model': m_name,
                'val_start': val_dates[0].strftime('%Y-%m-%d'),
                'val_end': val_dates[-1].strftime('%Y-%m-%d'),
                **m_dict,
            })
            for dt, act_v, pred_v in zip(val_dates, actuals, p_clean):
                pred_rows.append({
                    'fold': fold_num, 'phase': phase,
                    'date': dt.strftime('%Y-%m-%d'), 'model': m_name,
                    'actual': float(act_v), 'predicted': round(float(pred_v), 4),
                    'error_signed': round(float(act_v - pred_v), 4),
                })

    return pd.DataFrame(fold_rows), pd.DataFrame(pred_rows)
