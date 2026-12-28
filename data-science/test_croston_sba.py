"""
Unit tests untuk perbaikan fungsi croston_sba_forecast pada permintaan intermiten/sparse.
"""

import unittest
import numpy as np
import pandas as pd

from src.evaluation import croston_sba_forecast
from src.preprocessing import load_raw_data, prepare_item_series


class TestCrostonSBA(unittest.TestCase):
    def test_all_zero_series_returns_zero(self):
        s = pd.Series(np.zeros(60))
        fc = croston_sba_forecast(s, horizon=7, alpha=0.1)
        self.assertEqual(len(fc), 7)
        np.testing.assert_allclose(fc, np.zeros(7))

    def test_initial_nonzero_at_index_zero_uses_unit_interval(self):
        # Kejadian konstan 2.0 setiap 5 hari: rata-rata sejati = 0.40/hari
        vals = np.zeros(50)
        vals[::5] = 2.0
        s = pd.Series(vals)
        fc = croston_sba_forecast(s, horizon=7, alpha=0.1)
        # Tanpa bug interval awal=0, laju SBA harus berada di dekat 0.38 (bukan melonjak > 0.5)
        self.assertGreater(fc[0], 0.30)
        self.assertLess(fc[0], 0.45)

    def test_dormant_trailing_zeros_decay_toward_zero(self):
        # Produk aktif hanya di awal (t < 30), lalu 200 hari berturut-turut nol
        vals = np.zeros(230)
        vals[[0, 4, 8, 12, 16, 20, 24]] = 2.0
        s = pd.Series(vals)
        fc = croston_sba_forecast(s, horizon=7, alpha=0.1)
        self.assertLess(fc[0], 0.01)

    def test_nan_closed_days_ignored_safely(self):
        vals = np.array([2.0, 0.0, np.nan, 0.0, 2.0, 0.0, 0.0, np.nan, 2.0])
        s = pd.Series(vals)
        fc = croston_sba_forecast(s, horizon=7, alpha=0.1)
        self.assertTrue(np.all(np.isfinite(fc)))
        self.assertTrue(np.all(fc >= 0.0))

    def test_bakso_beranak_not_overpredicted(self):
        df = load_raw_data()
        s, _ = prepare_item_series(df, "Bakso Beranak", impute_closed=False, exog_version="v2")
        open_mean = float(s.dropna().mean())
        fc = croston_sba_forecast(s, horizon=7, alpha=0.1)
        # Bug lama menghasilkan ~0.34/hari meski rata-rata historis ~0.053/hari (95% nol)
        self.assertLess(fc[0], open_mean)
        self.assertLess(fc[0], 0.05)


if __name__ == "__main__":
    unittest.main()
