"""
Unit Test Suite untuk BOM Engine (SSoT v3.0) - Bakso Lintang
Mencakup 5 Kasus Uji Acuan (TC-01 s/d TC-05) dari Google Sheets + 12 kasus uji tambahan
(total 17 test cases) untuk bukti Bab 5 Project Brief.
"""

import json
import pytest
from bom_engine import BOMEngine


@pytest.fixture(scope="module")
def engine() -> BOMEngine:
    return BOMEngine.from_csv_dir("data/seed")


@pytest.fixture
def baseline_forecast() -> dict:
    return {
        "FG001": 100,  # Bakso Kecil (15g adonan -> 1500g)
        "FG002": 50,   # Bakso Isi Keju (38g adonan -> 1900g, 6g keju -> 300g)
        "FG003": 50,   # Bakso Jamur (38g adonan -> 1900g, 6g jamur -> 300g)
        "FG004": 40,   # Bakso Urat Jumbo (70g adonan -> 2800g, 18g tetelan -> 720g, 0.27g royco -> 10.8g)
        "FG005": 50,   # Bakso Mercon Besar (38g adonan -> 1900g, 5g sambal -> 250g)
    }


@pytest.fixture
def baseline_sisa_stok() -> dict:
    return {
        "ING001": 800,
        "ING002": 500,
        "ING003": 0,
        "ING004": 100,
        "ING005": 100,
        "ING006": 1200,
        "ING007": 500,
        "ING008": 250,
        "ING009": 50,
        "ING010": 50,
        "ING011": 200,
        "ING012": 5000,
        "ING013": 500,
        "ING014": 5,
        "ING015": 0,
        "ING016": 800,
        "ING017": 1500,
        "ING018": 0,
        "ING019": 1000,
        "ING020": 100,
        "ING021": 200,
        "ING022": 300,
    }


def _get_item(result: dict, ing_code: str) -> dict:
    for item in result["items"]:
        if item["ingredient_code"] == ing_code:
            return item
    raise KeyError(f"Ingredient {ing_code} tidak ditemukan di output")


# =====================================================================
# 5 KASUS UJI ACUAN UTAMA (TC-01 s/d TC-05 - COCOK 100% DENGAN EXCEL)
# =====================================================================

def test_tc01_baseline_normal(engine, baseline_forecast, baseline_sisa_stok):
    """TC-01: Skenario Baseline normal dengan Opsi B (sisa stok riil)."""
    res = engine.calculate(baseline_forecast, baseline_sisa_stok, demand_factor=1.0)

    assert res["parameters"]["total_adonan_gram"] == pytest.approx(10000.0, abs=0.001)
    assert res["parameters"]["adonan_batch_multiplier"] == pytest.approx(10000.0 / 6214.0, abs=1e-5)
    assert res["summary"]["total_ingredients"] == 22
    assert res["summary"]["items_to_buy"] == 20
    assert res["summary"]["total_estimasi_biaya"] == pytest.approx(655000.0, abs=0.01)

    ayam = _get_item(res, "ING002")
    assert ayam["kebutuhan_kotor"] == pytest.approx(3218.5388, abs=0.001)
    assert ayam["kebutuhan_netto"] == pytest.approx(2718.5388, abs=0.001)
    assert ayam["jumlah_pembelian"] == 3
    assert ayam["purchase_unit"] == "kg"
    assert ayam["estimasi_biaya"] == 135000.0

    daging = _get_item(res, "ING003")
    assert daging["kebutuhan_netto"] == pytest.approx(3218.5388, abs=0.001)
    assert daging["jumlah_pembelian"] == 4
    assert daging["estimasi_biaya"] == 520000.0


def test_tc02_demand_surge_plus_15_percent(engine, baseline_forecast, baseline_sisa_stok):
    """TC-02: Lonjakan permintaan +15% (demand_factor = 1.15)."""
    res = engine.calculate(baseline_forecast, baseline_sisa_stok, demand_factor=1.15)

    assert res["parameters"]["demand_factor_applied"] == 1.15
    assert res["parameters"]["total_adonan_gram"] == pytest.approx(11500.0, abs=0.001)
    assert res["parameters"]["adonan_batch_multiplier"] == pytest.approx(11500.0 / 6214.0, abs=1e-5)

    ayam = _get_item(res, "ING002")
    assert ayam["kebutuhan_netto"] == pytest.approx(3201.3196, abs=0.001)
    assert ayam["jumlah_pembelian"] == 4
    assert res["summary"]["total_estimasi_biaya"] == pytest.approx(700000.0, abs=0.01)


def test_tc03_fallback_opsi_a_tanpa_sisa_stok(engine, baseline_forecast):
    """TC-03: Sisa stok malam kosong/None -> otomatis fallback Opsi A (sisa = 0)."""
    res = engine.calculate(baseline_forecast, sisa_stok=None, demand_factor=1.0)

    assert res["parameters"]["stock_mode"] == "opsi_a_fallback"
    assert res["summary"]["items_to_buy"] == 22
    assert res["summary"]["total_estimasi_biaya"] == pytest.approx(700000.0, abs=0.01)

    ayam = _get_item(res, "ING002")
    assert ayam["sisa_stok"] == 0.0
    assert ayam["kebutuhan_netto"] == pytest.approx(3218.5388, abs=0.001)
    assert ayam["jumlah_pembelian"] == 4

    es_batu = _get_item(res, "ING012")
    assert es_batu["total_target_stok"] == pytest.approx(11931.1233, abs=0.001)
    assert es_batu["jumlah_pembelian"] == 3


def test_tc04_zero_demand_toko_libur(engine, baseline_sisa_stok):
    """TC-04: Forecast 0 / toko libur -> kebutuhan kotor 0, tidak error #DIV/0!."""
    zero_forecast = {"FG001": 0, "FG002": 0, "FG003": 0, "FG004": 0, "FG005": 0}
    res = engine.calculate(zero_forecast, baseline_sisa_stok, demand_factor=1.0)

    assert res["parameters"]["total_adonan_gram"] == 0.0
    assert res["summary"]["total_estimasi_biaya"] == 0.0

    # Ayam & Daging min_stock = 0 -> beli 0
    assert _get_item(res, "ING002")["jumlah_pembelian"] == 0
    assert _get_item(res, "ING003")["jumlah_pembelian"] == 0
    # Beefbroth min_stock = 1000, sisa = 800 -> beli 200 gram untuk isi buffer
    assert _get_item(res, "ING001")["kebutuhan_netto"] == 200.0
    assert _get_item(res, "ING001")["jumlah_pembelian"] == 200


def test_tc05_overstock_floor_limit_zero(engine, baseline_forecast, baseline_sisa_stok):
    """TC-05: Sisa stok melebihi total target -> dijepit batas minimal 0 (tidak minus)."""
    res = engine.calculate(baseline_forecast, baseline_sisa_stok, demand_factor=1.0)

    bwg_putih_grg = _get_item(res, "ING006")
    assert bwg_putih_grg["total_target_stok"] == pytest.approx(1096.5562, abs=0.001)
    assert bwg_putih_grg["sisa_stok"] == 1200.0
    assert bwg_putih_grg["kebutuhan_netto"] == 0.0
    assert bwg_putih_grg["jumlah_pembelian"] == 0

    lada = _get_item(res, "ING008")
    assert lada["total_target_stok"] == pytest.approx(219.3112, abs=0.001)
    assert lada["sisa_stok"] == 250.0
    assert lada["kebutuhan_netto"] == 0.0
    assert lada["jumlah_pembelian"] == 0


# =====================================================================
# 12 UNIT TEST TAMBAHAN (CAKUPAN EDGE CASE & INTEGRASI PIPELINE)
# =====================================================================

def test_tc06_multi_component_ingredient_royco(engine, baseline_forecast, baseline_sisa_stok):
    """TC-06: Bahan ganda (ING017 Royco Sapi dipakai di adonan DAN isian Bakso Urat)."""
    res = engine.calculate(baseline_forecast, baseline_sisa_stok)
    royco = _get_item(res, "ING017")
    # 77.2449g (adonan) + 10.8g (isian FG004) = 88.0449g
    assert royco["kebutuhan_kotor"] == pytest.approx(88.0449, abs=0.001)
    assert royco["kebutuhan_netto"] == pytest.approx(588.0449, abs=0.001)
    assert royco["jumlah_pembelian"] == 1
    assert royco["purchase_unit"] == "pack"


def test_tc07_unit_conversion_ceil_small_fraction(engine):
    """TC-07: Pembulatan ke atas (CEIL) untuk pecahan kecil agar stok tidak kurang."""
    res = engine.calculate({"FG001": 1}, sisa_stok={})
    ayam = _get_item(res, "ING002")
    assert ayam["kebutuhan_netto"] == pytest.approx(4.8278, abs=0.001)
    assert ayam["jumlah_pembelian"] == 1
    assert ayam["total_diterima"] == 1000.0


def test_tc08_egg_unit_butir_to_kg_conversion(engine, baseline_forecast, baseline_sisa_stok):
    """TC-08: Bahan non-gram (ING014 Telor Ayam: base_unit=butir, 1 kg = 16 butir)."""
    res = engine.calculate(baseline_forecast, baseline_sisa_stok)
    telor = _get_item(res, "ING014")
    assert telor["base_unit"] == "butir"
    assert telor["kebutuhan_kotor"] == pytest.approx(6.4371, abs=0.001)
    assert telor["kebutuhan_netto"] == pytest.approx(11.4371, abs=0.001)
    assert telor["jumlah_pembelian"] == 1
    assert telor["purchase_unit"] == "kg"
    assert telor["total_diterima"] == 16.0


def test_tc09_demand_factor_clamping_upper_lower(engine, baseline_forecast):
    """TC-09: Pembatasan demand_factor di rentang +/-15% (0.85 s/d 1.15)."""
    res_high = engine.calculate(baseline_forecast, demand_factor=1.50, enforce_demand_bounds=True)
    assert res_high["parameters"]["demand_factor_applied"] == 1.15

    res_low = engine.calculate(baseline_forecast, demand_factor=0.50, enforce_demand_bounds=True)
    assert res_low["parameters"]["demand_factor_applied"] == 0.85


def test_tc10_demand_drop_minus_15_percent(engine, baseline_forecast, baseline_sisa_stok):
    """TC-10: Penurunan tren permintaan -15% (demand_factor = 0.85)."""
    res = engine.calculate(baseline_forecast, baseline_sisa_stok, demand_factor=0.85)
    assert res["parameters"]["total_adonan_gram"] == pytest.approx(8500.0, abs=0.001)
    ayam = _get_item(res, "ING002")
    assert ayam["jumlah_pembelian"] == 3


def test_tc11_unmapped_menu_without_bom(engine, baseline_forecast):
    """TC-11: Menu tanpa BOM / kode tidak dikenal dicatat di unmapped_menus tanpa crash."""
    forecast = dict(baseline_forecast, MENU_BARU_99=25)
    res = engine.calculate(forecast)
    assert "MENU_BARU_99" in res["summary"]["unmapped_menus"]
    assert res["parameters"]["total_adonan_gram"] == pytest.approx(10000.0, abs=0.001)


def test_tc12_partial_stock_none_values(engine, baseline_forecast):
    """TC-12: Sebagian sisa stok bernilai None atau NaN otomatis fallback ke 0."""
    partial_stock = {"ING002": 500, "ING003": None, "ING012": float("nan")}
    res = engine.calculate(baseline_forecast, sisa_stok=partial_stock)
    assert _get_item(res, "ING002")["sisa_stok"] == 500.0
    assert _get_item(res, "ING003")["sisa_stok"] == 0.0
    assert _get_item(res, "ING012")["sisa_stok"] == 0.0


def test_tc13_uuid_input_keys_compatibility(engine):
    """TC-13: Input menggunakan UUID langsung dari database Supabase/PostgreSQL."""
    forecast_uuid = {
        "373e49b3-3235-5247-a5c2-920d2dacc7ee": 100,  # FG001
        "eddb29b2-b4d5-5cd3-b3ba-8955c5195f4f": 50,   # FG002
    }
    stock_uuid = {
        "eabbfddc-c6d8-58fa-a6c7-c93cc7c93f41": 200,  # ING002 Ayam
    }
    res = engine.calculate(forecast_uuid, stock_uuid)
    assert res["parameters"]["total_adonan_gram"] == pytest.approx(3400.0, abs=0.001)
    assert _get_item(res, "ING002")["sisa_stok"] == 200.0


def test_tc14_menu_name_input_compatibility(engine):
    """TC-14: Input menggunakan nama menu (case-insensitive) dari hasil prediksi."""
    forecast_names = {"bakso kecil": 200, "Bakso Isi Keju": 100}
    res = engine.calculate(forecast_names)
    assert res["parameters"]["total_adonan_gram"] == pytest.approx(6800.0, abs=0.001)


def test_tc15_waste_percentage_application(engine, baseline_forecast):
    """TC-15: Penerapan waste_pct > 0% memperbesar kebutuhan kotor secara proporsional."""
    res = engine.calculate(baseline_forecast, waste_pct=0.05)
    assert res["parameters"]["total_adonan_gram"] == pytest.approx(10500.0, abs=0.001)


def test_tc16_json_serialization_schema(engine, baseline_forecast, baseline_sisa_stok):
    """TC-16: Validasi format output JSON bersih untuk integrasi API Backend."""
    res = engine.calculate(baseline_forecast, baseline_sisa_stok)
    json_str = engine.to_json(res)
    parsed = json.loads(json_str)

    assert parsed["status"] == "draft"
    assert len(parsed["items"]) == 22
    required_keys = {"ingredient_code", "kebutuhan_netto", "jumlah_pembelian", "purchase_unit", "estimasi_biaya"}
    for item in parsed["items"]:
        assert required_keys.issubset(item.keys())
        assert item["ingredient_code"] != "ING023"  # ING023 sudah diekspansi


def test_tc17_direct_main_script_execution():
    """TC-17: Menjalankan skrip utama menghasilkan output valid."""
    import subprocess
    import sys

    proc = subprocess.run([sys.executable, "bom_engine.py"], capture_output=True, text=True, check=True)
    data = json.loads(proc.stdout)
    assert data["summary"]["total_estimasi_biaya"] == 655000.0