"""
Module: Modeling
Fungsi-fungsi estimasi, tuning hyperparameter grid-search terkontrol,
diagnostik residual statistik, dan forecasting untuk model SARIMA dan SARIMAX.
"""

import warnings
import itertools
import random
import pandas as pd
import numpy as np
from typing import Dict, List, Tuple, Optional
import statsmodels.api as sm
from statsmodels.tsa.statespace.sarimax import SARIMAX, SARIMAXResultsWrapper
from statsmodels.stats.diagnostic import acorr_ljungbox
from statsmodels.stats.stattools import jarque_bera
from statsmodels.tsa.stattools import acf as sm_acf


def apply_target_transform(series: pd.Series, transform: str = 'none') -> pd.Series:
    """
    Menerapkan transformasi varians pada target series sembari mempertahankan NaN (hari tutup):
    - 'none': skala asli
    - 'log1p': log(1 + max(0, y))
    - 'sqrt': sqrt(max(0, y))
    """
    s = series.astype(float).copy()
    if transform == 'none':
        return s
    mask = s.notna()
    vals = s[mask].clip(lower=0.0)
    if transform == 'log1p':
        s.loc[mask] = np.log1p(vals)
        return s
    if transform == 'sqrt':
        s.loc[mask] = np.sqrt(vals)
        return s
    raise ValueError(f"Unknown transform: {transform!r}. Expected 'none', 'log1p', or 'sqrt'.")


def extract_clean_residuals(results: SARIMAXResultsWrapper) -> np.ndarray:
    """
    Mengekstrak residual bersih in-sample setelah burn-in dan membuang NaN (hari toko tutup).
    """
    burn = int(getattr(results, 'loglikelihood_burn', 0) or 0)
    resid_raw = results.resid
    if burn > 0 and burn < len(resid_raw):
        return resid_raw.iloc[burn:].dropna().values.astype(float)
    return resid_raw.dropna().values.astype(float)


def inverse_target_transform(
    values,
    transform: str = 'none',
    smearing_resids: Optional[np.ndarray] = None,
):
    """
    Mengembalikan prediksi/interval ke skala porsi asli dan menjaga batas fisik >= 0.
    Jika smearing_resids diberikan untuk transform 'log1p' atau 'sqrt', menerapkan
    koreksi Duan smearing: E[g^{-1}(z_hat + e)] = mean(max(0, g^{-1}(z_hat + e_i))).
    """
    arr = np.asarray(values, dtype=float)
    use_smearing = (
        smearing_resids is not None
        and len(smearing_resids) > 0
        and transform in ('log1p', 'sqrt')
    )

    if transform == 'none':
        out = np.maximum(0.0, arr)
    elif transform == 'log1p':
        if use_smearing:
            res_arr = np.asarray(smearing_resids, dtype=float)
            res_arr = res_arr[np.isfinite(res_arr)]
            if len(res_arr) > 0:
                u = np.clip(arr[:, None] + res_arr[None, :], a_min=-20.0, a_max=15.0)
                out = np.mean(np.maximum(0.0, np.expm1(u)), axis=1)
            else:
                out = np.maximum(0.0, np.expm1(np.clip(arr, -20.0, 15.0)))
        else:
            out = np.maximum(0.0, np.expm1(np.clip(arr, -20.0, 15.0)))
    elif transform == 'sqrt':
        if use_smearing:
            res_arr = np.asarray(smearing_resids, dtype=float)
            res_arr = res_arr[np.isfinite(res_arr)]
            if len(res_arr) > 0:
                u = np.maximum(0.0, arr[:, None] + res_arr[None, :])
                out = np.mean(np.square(u), axis=1)
            else:
                out = np.square(np.maximum(0.0, arr))
        else:
            out = np.square(np.maximum(0.0, arr))
    else:
        raise ValueError(f"Unknown transform: {transform!r}.")

    if isinstance(values, pd.Series):
        return pd.Series(out, index=values.index, name=values.name)
    return out


def _resolve_default_trend(
    order: Tuple[int, int, int],
    seasonal_order: Tuple[int, int, int, int],
    trend: Optional[str],
) -> str:
    if trend is not None:
        return trend
    return 'c' if (order[1] == 0 and seasonal_order[1] == 0) else 'n'


def _fit_sarimax_with_retry(
    model: SARIMAX,
    maxiter: int = 150,
    primary_method: str = 'lbfgs',
    fallback_method: Optional[str] = 'bfgs',
) -> Tuple[SARIMAXResultsWrapper, bool]:
    """
    Melatih state-space SARIMAX dengan batas iterasi memadai dan satu retry optimizer
    sekunder apabila L-BFGS belum konvergen (mle_retvals['converged'] == False).
    Mengembalikan (results, converged_flag).
    """
    with np.errstate(divide='ignore', over='ignore', invalid='ignore'):
        res = model.fit(disp=False, maxiter=maxiter, method=primary_method)
        converged = bool(getattr(res, 'mle_retvals', {}).get('converged', True))
        if (not converged) and fallback_method:
            try:
                res_fb = model.fit(start_params=res.params, disp=False, maxiter=maxiter, method=fallback_method)
                conv_fb = bool(getattr(res_fb, 'mle_retvals', {}).get('converged', False))
                if conv_fb or (np.isfinite(res_fb.llf) and res_fb.llf >= res.llf):
                    res = res_fb
                    converged = conv_fb
            except Exception:
                pass
    return res, converged


def fit_sarima_model(
    endog: pd.Series,
    order: Tuple[int, int, int] = (1, 0, 1),
    seasonal_order: Tuple[int, int, int, int] = (1, 0, 1, 7),
    enforce_stationarity: bool = True,
    enforce_invertibility: bool = True,
    trend: Optional[str] = None,
    maxiter: int = 200,
) -> SARIMAXResultsWrapper:
    """
    Membuat dan melatih model SARIMA murni tanpa variabel eksogen.
    Mendukung NaN pada hari toko tutup secara native melalui state-space Kalman filter.
    """
    resolved_trend = _resolve_default_trend(order, seasonal_order, trend)
    model = SARIMAX(
        endog=endog,
        order=order,
        seasonal_order=seasonal_order,
        trend=resolved_trend,
        enforce_stationarity=enforce_stationarity,
        enforce_invertibility=enforce_invertibility,
    )
    results, _ = _fit_sarimax_with_retry(model, maxiter=maxiter)
    return results


def fit_sarimax_model(
    endog: pd.Series,
    exog: pd.DataFrame,
    order: Tuple[int, int, int] = (1, 0, 1),
    seasonal_order: Tuple[int, int, int, int] = (1, 0, 1, 7),
    enforce_stationarity: bool = True,
    enforce_invertibility: bool = True,
    trend: Optional[str] = None,
    maxiter: int = 200,
) -> SARIMAXResultsWrapper:
    """
    Membuat dan melatih model SARIMAX dengan matriks variabel eksogen.
    Mendukung NaN pada hari toko tutup secara native melalui state-space Kalman filter.
    """
    resolved_trend = _resolve_default_trend(order, seasonal_order, trend)
    model = SARIMAX(
        endog=endog,
        exog=exog,
        order=order,
        seasonal_order=seasonal_order,
        trend=resolved_trend,
        enforce_stationarity=enforce_stationarity,
        enforce_invertibility=enforce_invertibility,
    )
    results, _ = _fit_sarimax_with_retry(model, maxiter=maxiter)
    return results


def fast_candidate_search(
    endog: pd.Series,
    exog: Optional[pd.DataFrame] = None,
    candidate_specs: Optional[List[Tuple[Tuple, Tuple]]] = None,
    criterion: str = 'aic'
) -> Tuple[Tuple, Tuple, pd.DataFrame]:
    """
    Pencarian efisien berbasis daftar kandidat spesifikasi Box-Jenkins terkurasi
    untuk mempercepat konvergensi tanpa mengurangi ketepatan seleksi model.
    """
    if candidate_specs is None:
        candidate_specs = [
            ((1, 0, 1), (1, 0, 0, 7)),
            ((1, 1, 1), (1, 1, 1, 7)),
            ((1, 0, 0), (1, 0, 0, 7)),
            ((0, 1, 1), (0, 1, 1, 7)),
            ((1, 0, 1), (0, 1, 1, 7)),
            ((2, 0, 1), (1, 0, 1, 7)),
            ((1, 0, 0), (0, 0, 0, 7)),
            ((0, 0, 0), (1, 0, 0, 7)),
        ]
        
    results_list = []
    best_score = float('inf')
    best_order = candidate_specs[0][0]
    best_seasonal = candidate_specs[0][1]
    
    for order, seasonal_order in candidate_specs:
        try:
            with warnings.catch_warnings():
                warnings.simplefilter('ignore')
                if exog is not None:
                    model = SARIMAX(
                        endog=endog,
                        exog=exog,
                        order=order,
                        seasonal_order=seasonal_order,
                        enforce_stationarity=False,
                        enforce_invertibility=False
                    )
                else:
                    model = SARIMAX(
                        endog=endog,
                        order=order,
                        seasonal_order=seasonal_order,
                        enforce_stationarity=False,
                        enforce_invertibility=False
                    )
                res = model.fit(disp=False, maxiter=40, method='lbfgs')
            score = res.aic if criterion == 'aic' else res.bic
            results_list.append({
                'order': str(order),
                'seasonal_order': str(seasonal_order),
                'aic': res.aic,
                'bic': res.bic
            })
            if score < best_score:
                best_score = score
                best_order = order
                best_seasonal = seasonal_order
        except Exception:
            continue
            
    df_results = pd.DataFrame(results_list)
    if not df_results.empty:
        df_results = df_results.sort_values(criterion).reset_index(drop=True)
    return best_order, best_seasonal, df_results



def _compute_seasonal_rmsse_scale(train_series: pd.Series, season: int = 7) -> float:
    """
    Menghitung skala RMSSE berbasis naive musiman in-sample pada data observasi terbuka (non-NaN),
    dengan fallback bertingkat apabila skala bernilai nol.
    """
    clean = train_series.dropna().values.astype(float)
    if len(clean) > season:
        diffs = clean[season:] - clean[:-season]
        scale = float(np.sqrt(np.mean(diffs ** 2)))
        if scale > 1e-8:
            return scale
    if len(clean) > 1:
        diffs1 = np.diff(clean)
        scale1 = float(np.sqrt(np.mean(diffs1 ** 2)))
        if scale1 > 1e-8:
            return scale1
    std_val = float(np.std(clean)) if len(clean) > 0 else 0.0
    return std_val if std_val > 1e-8 else 1.0


def select_sarima_orders_cv(
    endog: pd.Series,
    exog: Optional[pd.DataFrame] = None,
    selection_folds: int = 4,
    horizon: int = 7,
    d_variants: Tuple[int, ...] = (0, 1),
    transforms: Tuple[str, ...] = ('none', 'log1p', 'sqrt'),
    top_k_per_stratum: int = 2,
    selection_metric: str = 'rmsse',
    s: int = 7,
    apply_smearing: bool = True,
) -> Tuple[Tuple[int, int, int], Tuple[int, int, int, int], str, pd.DataFrame]:
    """
    Seleksi orde (p,d,q)(P,D,Q,s) dan transformasi target (none, log1p, sqrt) berbasis
    rolling-origin CV pra-holdout tanpa membandingkan AIC lintas d/D maupun transformasi:
    - V3 Rule: Jika exog is not None (SARIMAX), kunci D=0 (d_variants=(0,)) karena
      seasonal differencing (1 - B^7) menghapus dummy hari dalam seminggu.
    - SARIMA (exog is None) tetap membandingkan D=0 vs D=1.
    - Back-transform log1p/sqrt pada Tahap 2 menerapkan Duan smearing jika apply_smearing=True.
    - Mencatat total fit & status konvergensi MLE pada cv_df.attrs['convergence'].
    """
    cv_total_len = selection_folds * horizon
    if len(endog) <= cv_total_len + 30:
        raise ValueError("Series terlalu pendek untuk rolling-origin CV pra-holdout.")

    effective_d_variants = (0,) if exog is not None else d_variants
    pre_cv_y = endog.iloc[:-cv_total_len]
    pre_cv_x = exog.iloc[:-cv_total_len] if exog is not None else None

    shortlist: List[Tuple[Tuple[int, int, int], Tuple[int, int, int, int], str, float]] = []
    stage1_total = 0
    stage1_conv = 0

    for D_val in effective_d_variants:
        max_p = 2 if D_val == 0 else 1
        grid_orders = [(p, 0, q) for p in range(max_p + 1) for q in range(2)]
        grid_seasonal = [(P, D_val, Q, s) for P in range(2) for Q in range(2)]
        for transform in transforms:
            y_trans = apply_target_transform(pre_cv_y, transform=transform)
            stratum_fits = []
            for order, seasonal_order in itertools.product(grid_orders, grid_seasonal):
                trend = _resolve_default_trend(order, seasonal_order, None)
                stage1_total += 1
                try:
                    with warnings.catch_warnings():
                        warnings.simplefilter('ignore')
                        model = SARIMAX(
                            endog=y_trans,
                            exog=pre_cv_x,
                            order=order,
                            seasonal_order=seasonal_order,
                            trend=trend,
                            enforce_stationarity=True,
                            enforce_invertibility=True,
                        )
                        res, converged = _fit_sarimax_with_retry(model, maxiter=100, fallback_method='bfgs')
                    if converged:
                        stage1_conv += 1
                    if np.isfinite(res.aic):
                        stratum_fits.append((order, seasonal_order, transform, float(res.aic), converged))
                except Exception:
                    continue
            # Prioritaskan kandidat konvergen terlebih dahulu di tiap stratum AIC
            stratum_fits.sort(key=lambda item: (not item[4], item[3]))
            shortlist.extend([(o, so, tr, aic_v) for o, so, tr, aic_v, _ in stratum_fits[:top_k_per_stratum]])

    if not shortlist:
        fallback_o, fallback_so = (1, 0, 1), (1, 0, 1, s)
        empty_df = pd.DataFrame()
        empty_df.attrs['convergence'] = {
            'stage1_total': stage1_total, 'stage1_converged': stage1_conv,
            'stage2_total': 0, 'stage2_converged': 0,
        }
        return fallback_o, fallback_so, 'none', empty_df

    n_total = len(endog)
    cv_rows = []
    stage2_total = 0
    stage2_conv = 0
    for order, seasonal_order, transform, stage1_aic in shortlist:
        trend = _resolve_default_trend(order, seasonal_order, None)
        fold_maes = []
        fold_rmsses = []
        fold_conv = 0
        valid_folds = 0
        for f_idx in range(selection_folds):
            split_idx = n_total - (selection_folds - f_idx) * horizon
            y_tr = endog.iloc[:split_idx]
            y_va = endog.iloc[split_idx:split_idx + horizon]
            x_tr = exog.iloc[:split_idx] if exog is not None else None
            x_va = exog.iloc[split_idx:split_idx + horizon] if exog is not None else None

            mask_va = y_va.notna().values
            if not mask_va.any():
                continue

            y_tr_trans = apply_target_transform(y_tr, transform=transform)
            stage2_total += 1
            try:
                with warnings.catch_warnings():
                    warnings.simplefilter('ignore')
                    model = SARIMAX(
                        endog=y_tr_trans,
                        exog=x_tr,
                        order=order,
                        seasonal_order=seasonal_order,
                        trend=trend,
                        enforce_stationarity=True,
                        enforce_invertibility=True,
                    )
                    res, conv_f = _fit_sarimax_with_retry(model, maxiter=150)
                    if conv_f:
                        stage2_conv += 1
                        fold_conv += 1
                    pred_raw = res.get_forecast(steps=horizon, exog=x_va).predicted_mean.values
                    clean_resids = extract_clean_residuals(res) if apply_smearing else None
                pred_orig = inverse_target_transform(pred_raw, transform=transform, smearing_resids=clean_resids)
                actual_vals = y_va.values[mask_va]
                pred_vals = pred_orig[mask_va]
                mae_f = float(np.mean(np.abs(actual_vals - pred_vals)))
                rmse_f = float(np.sqrt(np.mean((actual_vals - pred_vals) ** 2)))
                scale_f = _compute_seasonal_rmsse_scale(y_tr, season=s)
                rmsse_f = rmse_f / scale_f
                fold_maes.append(mae_f)
                fold_rmsses.append(rmsse_f)
                valid_folds += 1
            except Exception:
                continue

        if valid_folds == selection_folds:
            cv_rows.append({
                'order': str(order),
                'seasonal_order': str(seasonal_order),
                'D': seasonal_order[1],
                'transform': transform,
                'stage1_aic': stage1_aic,
                'cv_mae': float(np.mean(fold_maes)),
                'cv_rmsse': float(np.mean(fold_rmsses)),
                'cv_converged_folds': fold_conv,
                '_order_tuple': order,
                '_seasonal_tuple': seasonal_order,
            })

    cv_df = pd.DataFrame(cv_rows)
    conv_stats = {
        'stage1_total': stage1_total, 'stage1_converged': stage1_conv,
        'stage2_total': stage2_total, 'stage2_converged': stage2_conv,
    }
    if cv_df.empty:
        best_o, best_so, best_tr, _ = shortlist[0]
        cv_df.attrs['convergence'] = conv_stats
        return best_o, best_so, best_tr, cv_df

    sort_col = 'cv_rmsse' if selection_metric == 'rmsse' else 'cv_mae'
    tie_col = 'cv_mae' if sort_col == 'cv_rmsse' else 'cv_rmsse'
    cv_df = cv_df.sort_values([sort_col, tie_col]).reset_index(drop=True)
    best_row = cv_df.iloc[0]
    best_order = best_row['_order_tuple']
    best_seasonal = best_row['_seasonal_tuple']
    best_transform = str(best_row['transform'])
    cv_public = cv_df.drop(columns=['_order_tuple', '_seasonal_tuple'])
    cv_public.attrs['convergence'] = conv_stats
    return best_order, best_seasonal, best_transform, cv_public


def run_residual_diagnostics(results: SARIMAXResultsWrapper, lags: int = 14) -> Dict:
    """
    Melakukan uji diagnostik statistik terhadap residual model:
    1. Memangkas burn-in dan membuang NaN (hari toko tutup) agar uji valid.
    2. Ljung-Box Test dengan koreksi derajat kebebasan model_df = p + q + P + Q.
    3. Jarque-Bera Test serta ACF lag 1 dan lag 7 untuk pelaporan berbasis data.
    """
    burn = int(getattr(results, 'loglikelihood_burn', 0) or 0)
    resid_raw = results.resid
    if burn > 0 and burn < len(resid_raw):
        residuals = resid_raw.iloc[burn:].dropna()
    else:
        residuals = resid_raw.dropna()

    order = getattr(results.model, 'order', (0, 0, 0))
    seasonal_order = getattr(results.model, 'seasonal_order', (0, 0, 0, 0))
    arma_df = int(order[0] + order[2] + seasonal_order[0] + seasonal_order[2])

    test_lags = sorted(set([l for l in [7, lags] if l > arma_df]))
    if not test_lags:
        test_lags = [arma_df + 1, max(lags, arma_df + 2)]

    lb_df = acorr_ljungbox(residuals, lags=test_lags, model_df=arma_df)
    lag_a = 7 if 7 in lb_df.index else test_lags[0]
    lag_b = lags if lags in lb_df.index else test_lags[-1]
    lb_stat_7 = lb_df.loc[lag_a, 'lb_stat']
    lb_pvalue_7 = lb_df.loc[lag_a, 'lb_pvalue']
    lb_stat_14 = lb_df.loc[lag_b, 'lb_stat']
    lb_pvalue_14 = lb_df.loc[lag_b, 'lb_pvalue']

    jb_stat, jb_pvalue, skew, kurtosis = jarque_bera(residuals)

    nlags_acf = max(7, lags)
    acf_vals = sm_acf(residuals.values, nlags=min(nlags_acf, max(1, len(residuals) - 1)), fft=False)
    acf_lag1 = float(acf_vals[1]) if len(acf_vals) > 1 else np.nan
    acf_lag7 = float(acf_vals[7]) if len(acf_vals) > 7 else np.nan

    is_white_noise = (lb_pvalue_7 > 0.05) and (lb_pvalue_14 > 0.05)
    is_normal = jb_pvalue > 0.05

    return {
        "n_resid": int(len(residuals)),
        "burn_in": burn,
        "arma_df": arma_df,
        "residual_mean": float(residuals.mean()),
        "residual_std": float(residuals.std()),
        "residual_skew": float(skew),
        "residual_kurtosis": float(kurtosis),
        "acf_lag1": acf_lag1,
        "acf_lag7": acf_lag7,
        "lb_stat_lag7": float(lb_stat_7),
        "lb_pvalue_lag7": float(lb_pvalue_7),
        "lb_stat_lag14": float(lb_stat_14),
        "lb_pvalue_lag14": float(lb_pvalue_14),
        "jb_stat": float(jb_stat),
        "jb_pvalue": float(jb_pvalue),
        "is_white_noise": bool(is_white_noise),
        "is_normal": bool(is_normal),
    }


def predict_7_days_ahead(
    results: SARIMAXResultsWrapper,
    horizon: int = 7,
    exog_future: Optional[pd.DataFrame] = None,
    alpha: float = 0.05,
    transform: str = 'none',
    apply_smearing: bool = True,
) -> pd.DataFrame:
    """
    Menghasilkan proyeksi 7 hari ke depan lengkap dengan interval kepercayaan (CI 95%),
    melakukan back-transform ke skala asli (dengan Duan smearing untuk mean jika apply_smearing=True),
    serta menerapkan batas bawah fisik 0.
    """
    forecast_res = results.get_forecast(steps=horizon, exog=exog_future)
    smearing_resids = extract_clean_residuals(results) if apply_smearing else None
    mean_forecast = inverse_target_transform(
        forecast_res.predicted_mean,
        transform=transform,
        smearing_resids=smearing_resids,
    )
    conf_int = forecast_res.conf_int(alpha=alpha)
    ci_lower = inverse_target_transform(conf_int.iloc[:, 0], transform=transform, smearing_resids=None)
    ci_upper = inverse_target_transform(conf_int.iloc[:, 1], transform=transform, smearing_resids=None)

    df_forecast = pd.DataFrame({
        'forecast': mean_forecast,
        'ci_lower': ci_lower,
        'ci_upper': ci_upper,
    })

    df_forecast['forecast'] = df_forecast['forecast'].clip(lower=0.0)
    df_forecast['forecast_rounded'] = df_forecast['forecast'].round().astype(int)
    df_forecast['forecast_safe_stock'] = np.ceil(df_forecast['forecast']).astype(int)

    return df_forecast


# ==============================================================================
# DEEP LEARNING: LSTM MULTIVARIATE (HISTORICAL DEMAND + EXOGENOUS FEATURES)
# ==============================================================================
from sklearn.preprocessing import MinMaxScaler
import torch
import torch.nn as nn
from torch.utils.data import TensorDataset, DataLoader


class PyTorchLSTM(nn.Module):
    """
    Arsitektur Deep Learning Recurrent Neural Network (LSTM) untuk peramalan
    univariat maupun multivariat (demand historis + variabel eksogen kalender).
    """
    def __init__(self, input_dim: int = 1, exog_dim: int = 0, hidden_dim: int = 16, num_layers: int = 1):
        super().__init__()
        self.exog_dim = exog_dim
        self.lstm = nn.LSTM(input_dim, hidden_dim, num_layers=num_layers, batch_first=True)
        self.fc = nn.Linear(hidden_dim + exog_dim, 1)

    def forward(self, x_seq, x_target_exog=None):
        out, _ = self.lstm(x_seq)
        last_hidden = out[:, -1, :]
        if self.exog_dim > 0 and x_target_exog is not None:
            combined = torch.cat([last_hidden, x_target_exog], dim=-1)
        else:
            combined = last_hidden
        return self.fc(combined)


def fit_lstm_model(
    series: pd.Series,
    exog: Optional[pd.DataFrame] = None,
    window_size: int = 14,
    hidden_dim: int = 16,
    epochs: int = 30,
    lr: float = 0.02,
    seed: int = 42,
) -> Dict:
    """
    Melatih model LSTM (Multivariate bila exog diberikan) hanya menggunakan data training.
    - Scaling (MinMaxScaler) di-fit HANYA pada data training (series & exog) agar bebas data leakage.
    - Mengatur random, numpy, torch, dan DataLoader generator sesuai seed untuk eksperimen multi-seed.
    """
    vals = series.ffill().bfill().fillna(0.0).values.astype(float).reshape(-1, 1)
    exog_dim = int(exog.shape[1]) if exog is not None else 0

    target_scaler = MinMaxScaler(feature_range=(0.0, 1.0))
    scaled_y = target_scaler.fit_transform(vals).ravel()

    if exog is not None:
        exog_arr = exog.values.astype(float)
        exog_scaler = MinMaxScaler(feature_range=(0.0, 1.0))
        scaled_exog = exog_scaler.fit_transform(exog_arr)
    else:
        exog_scaler = None
        scaled_exog = None

    max_val = float(np.max(vals))
    if max_val == 0.0 or len(vals) - window_size < 10:
        model = PyTorchLSTM(input_dim=1 + exog_dim, exog_dim=exog_dim, hidden_dim=hidden_dim)
        return {
            "model": model,
            "target_scaler": target_scaler,
            "exog_scaler": exog_scaler,
            "exog_dim": exog_dim,
            "is_constant_zero": max_val == 0.0,
            "fallback_mean": float(np.mean(vals)),
            "window_size": window_size,
            "seed": seed,
        }

    X_seq, X_target_ex, y = [], [], []
    for i in range(len(scaled_y) - window_size):
        t_idx = i + window_size
        if scaled_exog is not None:
            seq_block = np.column_stack([scaled_y[i:t_idx], scaled_exog[i:t_idx]])
            X_target_ex.append(scaled_exog[t_idx])
        else:
            seq_block = scaled_y[i:t_idx].reshape(-1, 1)
        X_seq.append(seq_block)
        y.append(scaled_y[t_idx])

    X_seq_t = torch.tensor(np.array(X_seq), dtype=torch.float32)
    y_t = torch.tensor(np.array(y), dtype=torch.float32).unsqueeze(-1)

    if scaled_exog is not None:
        X_ex_t = torch.tensor(np.array(X_target_ex), dtype=torch.float32)
        dataset = TensorDataset(X_seq_t, X_ex_t, y_t)
    else:
        dataset = TensorDataset(X_seq_t, y_t)

    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    dl_gen = torch.Generator().manual_seed(seed)
    loader = DataLoader(dataset, batch_size=32, shuffle=True, generator=dl_gen)

    model = PyTorchLSTM(input_dim=1 + exog_dim, exog_dim=exog_dim, hidden_dim=hidden_dim)
    optimizer = torch.optim.Adam(model.parameters(), lr=lr)
    criterion = nn.MSELoss()

    model.train()
    for _ in range(epochs):
        for batch in loader:
            optimizer.zero_grad()
            if scaled_exog is not None:
                bx_seq, bx_ex, by = batch
                pred = model(bx_seq, bx_ex)
            else:
                bx_seq, by = batch
                pred = model(bx_seq)
            loss = criterion(pred, by)
            loss.backward()
            optimizer.step()

    return {
        "model": model,
        "target_scaler": target_scaler,
        "exog_scaler": exog_scaler,
        "exog_dim": exog_dim,
        "is_constant_zero": False,
        "fallback_mean": float(np.mean(vals)),
        "window_size": window_size,
        "seed": seed,
    }


def predict_lstm_7_days_ahead(
    artifact: Dict,
    series: pd.Series,
    exog_history: Optional[pd.DataFrame] = None,
    exog_future: Optional[pd.DataFrame] = None,
    horizon: int = 7,
) -> np.ndarray:
    """
    Menghasilkan proyeksi 7 hari ke depan secara autoregresif rekursif menggunakan LSTM Multivariate,
    memanfaatkan exog_future yang diketahui di muka dan melakukan inverse_transform ke skala porsi asli.
    """
    window_size = artifact["window_size"]
    if artifact.get("is_constant_zero", False):
        return np.zeros(horizon)

    vals = series.values.astype(float).reshape(-1, 1)
    if len(vals) < window_size or (len(vals) - window_size < 10):
        return np.full(horizon, max(0.0, artifact.get("fallback_mean", float(np.mean(vals)))))

    model = artifact["model"]
    target_scaler = artifact["target_scaler"]
    exog_scaler = artifact["exog_scaler"]
    exog_dim = artifact["exog_dim"]

    scaled_y = target_scaler.transform(vals).ravel()
    if exog_dim > 0 and exog_history is not None and exog_future is not None and exog_scaler is not None:
        scaled_exog_hist = exog_scaler.transform(exog_history.values.astype(float))
        scaled_exog_fut = exog_scaler.transform(exog_future.iloc[:horizon].values.astype(float))
        curr_window = [
            np.concatenate([[scaled_y[k]], scaled_exog_hist[k]])
            for k in range(len(scaled_y) - window_size, len(scaled_y))
        ]
    else:
        scaled_exog_fut = None
        curr_window = [[scaled_y[k]] for k in range(len(scaled_y) - window_size, len(scaled_y))]

    preds_orig: List[float] = []
    model.eval()
    with torch.no_grad():
        for h in range(horizon):
            seq_np = np.array(curr_window[-window_size:], dtype=np.float32)
            inp_seq = torch.tensor(seq_np, dtype=torch.float32).unsqueeze(0)
            if scaled_exog_fut is not None:
                fut_ex_np = scaled_exog_fut[h].astype(np.float32)
                inp_ex = torch.tensor(fut_ex_np, dtype=torch.float32).unsqueeze(0)
                pred_scaled = float(model(inp_seq, inp_ex).item())
            else:
                fut_ex_np = None
                pred_scaled = float(model(inp_seq).item())

            # Inverse transform ke skala porsi asli sebelum evaluasi & kliping fisik >= 0
            pred_orig = float(target_scaler.inverse_transform([[pred_scaled]])[0, 0])
            pred_orig = max(0.0, pred_orig)
            preds_orig.append(pred_orig)

            # Re-scale nilai prediksi bersih ke jendela rekursif bersama eksogen hari t+h
            pred_re_scaled = float(target_scaler.transform([[pred_orig]])[0, 0])
            if fut_ex_np is not None:
                curr_window.append(np.concatenate([[pred_re_scaled], fut_ex_np]))
            else:
                curr_window.append([pred_re_scaled])

    return np.array(preds_orig, dtype=float)


# Alias eksplisit untuk kejelasan API Eksperimen B
fit_lstm_multivariate = fit_lstm_model
predict_lstm_multivariate_7_days_ahead = predict_lstm_7_days_ahead


def select_pair_v3_worker(task: Tuple) -> Dict:
    """
    Helper paralel V3:
    - SARIMA: membandingkan D=0 vs D=1 dan transform ('none', 'log1p', 'sqrt') via CV pra-holdout
    - SARIMAX: mengunci D=0 (d=0), grid p<=2,q<=1,P<=1,Q<=1,s=7 (tanpa kandidat D=1)
    - Juga mencari orde terbaik tanpa transformasi ('none') sebagai pembanding bias V3.
    - Mencatat total fit & konvergensi MLE di Stage 1 & Stage 2.
    """
    item, category, tier, sbc_cls, mean_qty, zero_pct, y_pre, x_pre = task
    o_s, so_s, tr_s, cv_s = select_sarima_orders_cv(y_pre, exog=None, d_variants=(0, 1))
    o_sx, so_sx, tr_sx, cv_sx = select_sarima_orders_cv(y_pre, exog=x_pre, d_variants=(0,))

    # Pembanding varian tanpa transformasi ('none')
    none_s = cv_s[cv_s['transform'] == 'none'] if not cv_s.empty else pd.DataFrame()
    none_sx = cv_sx[cv_sx['transform'] == 'none'] if not cv_sx.empty else pd.DataFrame()
    o_s_none = none_s.iloc[0]['order'] if not none_s.empty else str(o_s)
    so_s_none = none_s.iloc[0]['seasonal_order'] if not none_s.empty else str(so_s)
    o_sx_none = none_sx.iloc[0]['order'] if not none_sx.empty else str(o_sx)
    so_sx_none = none_sx.iloc[0]['seasonal_order'] if not none_sx.empty else str(so_sx)

    c_s = cv_s.attrs.get('convergence', {})
    c_sx = cv_sx.attrs.get('convergence', {})

    s_rmsse = float(cv_s.iloc[0]['cv_rmsse']) if not cv_s.empty else np.nan
    s_mae = float(cv_s.iloc[0]['cv_mae']) if not cv_s.empty else np.nan
    sx_rmsse = float(cv_sx.iloc[0]['cv_rmsse']) if not cv_sx.empty else np.nan
    sx_mae = float(cv_sx.iloc[0]['cv_mae']) if not cv_sx.empty else np.nan

    return {
        'item_name': item,
        'category': category,
        'demand_tier': tier,
        'sbc_class': sbc_cls,
        'eval_scope': 'Smooth/Erratic',
        'mean_daily_qty': round(float(mean_qty), 2),
        'zero_pct': round(float(zero_pct), 2),
        'sarima_order': str(o_s),
        'sarima_seasonal': str(so_s),
        'sarima_transform': tr_s,
        'sarima_none_order': o_s_none,
        'sarima_none_seasonal': so_s_none,
        'sarima_cv_rmsse': round(s_rmsse, 4) if np.isfinite(s_rmsse) else np.nan,
        'sarima_cv_mae': round(s_mae, 4) if np.isfinite(s_mae) else np.nan,
        'sarima_total_fits': int(c_s.get('stage1_total', 0) + c_s.get('stage2_total', 0)),
        'sarima_converged_fits': int(c_s.get('stage1_converged', 0) + c_s.get('stage2_converged', 0)),
        'sarimax_order': str(o_sx),
        'sarimax_seasonal': str(so_sx),
        'sarimax_transform': tr_sx,
        'sarimax_none_order': o_sx_none,
        'sarimax_none_seasonal': so_sx_none,
        'sarimax_cv_rmsse': round(sx_rmsse, 4) if np.isfinite(sx_rmsse) else np.nan,
        'sarimax_cv_mae': round(sx_mae, 4) if np.isfinite(sx_mae) else np.nan,
        'sarimax_total_fits': int(c_sx.get('stage1_total', 0) + c_sx.get('stage2_total', 0)),
        'sarimax_converged_fits': int(c_sx.get('stage1_converged', 0) + c_sx.get('stage2_converged', 0)),
        'preferred_pretest_cv': 'SARIMAX' if (np.isfinite(sx_rmsse) and np.isfinite(s_rmsse) and sx_rmsse < s_rmsse) else 'SARIMA',
    }
