"""
Module: Modeling
Fungsi-fungsi estimasi, tuning hyperparameter grid-search terkontrol,
diagnostik residual statistik, dan forecasting untuk model SARIMA dan SARIMAX.
"""

import warnings
import pandas as pd
import numpy as np
from typing import Dict, List, Tuple, Optional
import statsmodels.api as sm
from statsmodels.tsa.statespace.sarimax import SARIMAX, SARIMAXResultsWrapper
from statsmodels.stats.diagnostic import acorr_ljungbox
from statsmodels.stats.stattools import jarque_bera


def fit_sarima_model(
    endog: pd.Series,
    order: Tuple[int, int, int] = (1, 1, 1),
    seasonal_order: Tuple[int, int, int, int] = (1, 1, 1, 7),
    enforce_stationarity: bool = False,
    enforce_invertibility: bool = False
) -> SARIMAXResultsWrapper:
    """
    Membuat dan melatih model SARIMA murni tanpa variabel eksogen.
    """
    model = SARIMAX(
        endog=endog,
        order=order,
        seasonal_order=seasonal_order,
        enforce_stationarity=enforce_stationarity,
        enforce_invertibility=enforce_invertibility
    )
    results = model.fit(disp=False, maxiter=200)
    return results


def fit_sarimax_model(
    endog: pd.Series,
    exog: pd.DataFrame,
    order: Tuple[int, int, int] = (1, 1, 1),
    seasonal_order: Tuple[int, int, int, int] = (1, 1, 1, 7),
    enforce_stationarity: bool = False,
    enforce_invertibility: bool = False
) -> SARIMAXResultsWrapper:
    """
    Membuat dan melatih model SARIMAX dengan matriks variabel eksogen.
    """
    model = SARIMAX(
        endog=endog,
        exog=exog,
        order=order,
        seasonal_order=seasonal_order,
        enforce_stationarity=enforce_stationarity,
        enforce_invertibility=enforce_invertibility
    )
    results = model.fit(disp=False, maxiter=200)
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



def run_residual_diagnostics(results: SARIMAXResultsWrapper, lags: int = 14) -> Dict:
    """
    Melakukan uji diagnostik statistik komprehensif terhadap residual model:
    1. Ljung-Box Test untuk autokorelasi residual (H0: tidak ada autokorelasi, residual white noise).
    2. Jarque-Bera Test untuk normalitas residual (H0: residual berdistribusi normal).
    3. Rangkuman statistik deskriptif residual (Mean, Std, Skew, Kurtosis).
    """
    residuals = results.resid
    
    # Ljung-Box Test (statsmodels >= 0.13 mengembalikan DataFrame secara default)
    lb_df = acorr_ljungbox(residuals, lags=[7, lags])
    lb_stat_7 = lb_df.loc[7, 'lb_stat']
    lb_pvalue_7 = lb_df.loc[7, 'lb_pvalue']
    lb_stat_14 = lb_df.loc[lags, 'lb_stat']
    lb_pvalue_14 = lb_df.loc[lags, 'lb_pvalue']
    
    # Jarque-Bera Test
    jb_stat, jb_pvalue, skew, kurtosis = jarque_bera(residuals)
    
    # White noise check: p-value Ljung-Box > 0.05
    is_white_noise = (lb_pvalue_7 > 0.05) and (lb_pvalue_14 > 0.05)
    is_normal = jb_pvalue > 0.05
    
    return {
        "residual_mean": float(residuals.mean()),
        "residual_std": float(residuals.std()),
        "residual_skew": float(skew),
        "residual_kurtosis": float(kurtosis),
        "lb_stat_lag7": float(lb_stat_7),
        "lb_pvalue_lag7": float(lb_pvalue_7),
        "lb_stat_lag14": float(lb_stat_14),
        "lb_pvalue_lag14": float(lb_pvalue_14),
        "jb_stat": float(jb_stat),
        "jb_pvalue": float(jb_pvalue),
        "is_white_noise": bool(is_white_noise),
        "is_normal": bool(is_normal)
    }


def predict_7_days_ahead(
    results: SARIMAXResultsWrapper,
    horizon: int = 7,
    exog_future: Optional[pd.DataFrame] = None,
    alpha: float = 0.05
) -> pd.DataFrame:
    """
    Menghasilkan proyeksi 7 hari ke depan lengkap dengan interval kepercayaan (Confidence Interval 95%).
    Menerapkan batas bawah 0 (kuantitas permintaan fisik tidak mungkin bernilai negatif).
    """
    forecast_res = results.get_forecast(steps=horizon, exog=exog_future)
    mean_forecast = forecast_res.predicted_mean
    conf_int = forecast_res.conf_int(alpha=alpha)
    
    df_forecast = pd.DataFrame({
        'forecast': mean_forecast,
        'ci_lower': conf_int.iloc[:, 0].clip(lower=0.0),
        'ci_upper': conf_int.iloc[:, 1].clip(lower=0.0)
    })
    
    # Floor forecast di 0
    df_forecast['forecast'] = df_forecast['forecast'].clip(lower=0.0)
    # Rekomendasi operasional: Pembulatan ke atas (ceil) untuk buffer stok aman dapur,
    # atau pembulatan standar (round)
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
) -> Dict:
    """
    Melatih model LSTM (Multivariate bila exog diberikan) hanya menggunakan data training.
    - Scaling (MinMaxScaler) di-fit HANYA pada data training (series & exog) agar bebas data leakage.
    - Mengembalikan dictionary artefak model beserta target_scaler & exog_scaler untuk inverse transform.
    """
    vals = series.values.astype(float).reshape(-1, 1)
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

    loader = DataLoader(dataset, batch_size=32, shuffle=True)

    torch.manual_seed(42)
    np.random.seed(42)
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
