"""
BOM Engine (SSoT v3.0) - Bakso Lintang UMKM Capstone Project
Menghitung kebutuhan kotor, memecah resep 2-tingkat (Adonan Bakso SF001/ING023),
menghitung belanja netto dengan sisa stok malam (Opsi B / fallback Opsi A = 0),
dan membulatkan ke atas ke satuan beli pasar (purchase_unit).
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any, Dict, List, Optional, Union

import pandas as pd


class BOMEngine:
    """Mesin kalkulasi Bill of Materials (BOM) dua tingkat berbasis SSoT v3.0."""

    ADONAN_MENU_CODE = "SF001"
    ADONAN_ING_CODE = "ING023"
    ADONAN_BATCH_GRAMS = 6214.0  # Total gramasi bahan padat/cair dalam 1 batch ADONAN-01
    MIN_DEMAND_FACTOR = 0.85
    MAX_DEMAND_FACTOR = 1.15

    def __init__(
        self,
        ingredients_df: pd.DataFrame,
        menus_df: pd.DataFrame,
        recipe_items_df: pd.DataFrame,
        id_referensi_df: Optional[pd.DataFrame] = None,
    ) -> None:
        self.ingredients_df = ingredients_df.copy()
        self.menus_df = menus_df.copy()
        self.recipe_items_df = recipe_items_df.copy()
        self.id_referensi_df = id_referensi_df.copy() if id_referensi_df is not None else None

        self._build_lookup_maps()

    @classmethod
    def from_csv_dir(cls, data_dir: Union[str, Path] = "data/seed") -> "BOMEngine":
        """Memuat dataset master BOM langsung dari direktori file CSV."""
        base = Path(data_dir)
        ingredients_df = pd.read_csv(base / "ingredients.csv")
        menus_df = pd.read_csv(base / "menus.csv")
        recipe_items_df = pd.read_csv(base / "recipe_items.csv")
        ref_path = base / "id_referensi.csv"
        id_referensi_df = pd.read_csv(ref_path) if ref_path.exists() else None
        return cls(ingredients_df, menus_df, recipe_items_df, id_referensi_df)

    def _build_lookup_maps(self) -> None:
        """Membangun kamus pemetaan UUID <-> kode sederhana (INGxxx / MNUxxx / FGxxx)."""
        self.ing_by_uuid: Dict[str, Dict[str, Any]] = {}
        for _, row in self.ingredients_df.iterrows():
            self.ing_by_uuid[str(row["id"])] = row.to_dict()

        self.menu_by_uuid: Dict[str, Dict[str, Any]] = {}
        self.menu_alias_to_uuid: Dict[str, str] = {}
        for _, row in self.menus_df.iterrows():
            m_uuid = str(row["id"])
            self.menu_by_uuid[m_uuid] = row.to_dict()
            self.menu_alias_to_uuid[m_uuid] = m_uuid
            if pd.notna(row.get("code")):
                self.menu_alias_to_uuid[str(row["code"]).strip()] = m_uuid
            if pd.notna(row.get("name")):
                self.menu_alias_to_uuid[str(row["name"]).strip().lower()] = m_uuid

        self.ing_alias_to_uuid: Dict[str, str] = {u: u for u in self.ing_by_uuid}
        self.uuid_to_ing_code: Dict[str, str] = {}
        self.uuid_to_menu_code: Dict[str, str] = {}

        if self.id_referensi_df is not None:
            for _, row in self.id_referensi_df.iterrows():
                jenis = str(row.get("jenis_data", "")).strip()
                u = str(row.get("uuid", "")).strip()
                simple_id = str(row.get("id_sederhana", "")).strip()
                prod_code = str(row.get("kode_produk", "")).strip() if pd.notna(row.get("kode_produk")) else ""
                nama = str(row.get("nama", "")).strip().lower()

                if jenis == "ingredients" and u in self.ing_by_uuid:
                    self.uuid_to_ing_code[u] = simple_id
                    if simple_id:
                        self.ing_alias_to_uuid[simple_id] = u
                    if nama:
                        self.ing_alias_to_uuid[nama] = u
                elif jenis == "menus" and u in self.menu_by_uuid:
                    self.uuid_to_menu_code[u] = simple_id
                    if simple_id:
                        self.menu_alias_to_uuid[simple_id] = u
                    if prod_code:
                        self.menu_alias_to_uuid[prod_code] = u
                    if nama:
                        self.menu_alias_to_uuid[nama] = u

        # Identifikasi UUID Adonan Bakso (ING023 & SF001/MNU001)
        self.adonan_ing_uuid = self.ing_alias_to_uuid.get(self.ADONAN_ING_CODE)
        self.adonan_menu_uuid = self.menu_alias_to_uuid.get(self.ADONAN_MENU_CODE)

    def _resolve_menu_uuid(self, key: str) -> Optional[str]:
        k = str(key).strip()
        if k in self.menu_alias_to_uuid:
            return self.menu_alias_to_uuid[k]
        return self.menu_alias_to_uuid.get(k.lower())

    def _resolve_ing_uuid(self, key: str) -> Optional[str]:
        k = str(key).strip()
        if k in self.ing_alias_to_uuid:
            return self.ing_alias_to_uuid[k]
        return self.ing_alias_to_uuid.get(k.lower())

    @classmethod
    def clamp_demand_factor(cls, demand_factor: float, enforce_bounds: bool = True) -> float:
        """Membatasi demand_factor di rentang [0.85, 1.15] (kecuali zero-demand test)."""
        val = float(demand_factor)
        if val == 0.0:
            return 0.0
        if not enforce_bounds:
            return val
        return max(cls.MIN_DEMAND_FACTOR, min(cls.MAX_DEMAND_FACTOR, val))

    def calculate(
        self,
        prediksi_porsi: Dict[str, float],
        sisa_stok: Optional[Dict[str, Optional[float]]] = None,
        demand_factor: float = 1.0,
        waste_pct: float = 0.0,
        enforce_demand_bounds: bool = True,
    ) -> Dict[str, Any]:
        """
        Menghitung daftar belanja bersih berbasis ING001-ING022 sesuai rumus SSoT v3.0.
        """
        effective_df = self.clamp_demand_factor(demand_factor, enforce_bounds=enforce_demand_bounds)
        effective_waste = max(0.0, float(waste_pct))
        
        # 1. Normalisasi input sisa_stok ke map {ing_uuid: float} (fallback 0 jika None/NaN)
        normalized_stock: Dict[str, float] = {}
        if sisa_stok:
            for raw_key, raw_val in sisa_stok.items():
                ing_u = self._resolve_ing_uuid(raw_key)
                if ing_u is None:
                    continue
                if raw_val is None or (isinstance(raw_val, float) and math.isnan(raw_val)):
                    val = 0.0
                else:
                    val = max(0.0, float(raw_val))
                normalized_stock[ing_u] = val

        # 2. Hitung kebutuhan kotor tingkat 1 (dari menu produk jadi)
        gross_by_ing_uuid: Dict[str, float] = {u: 0.0 for u in self.ing_by_uuid}
        unmapped_menus: List[str] = []

        for raw_menu_key, raw_qty in (prediksi_porsi or {}).items():
            menu_u = self._resolve_menu_uuid(raw_menu_key)
            if menu_u is None:
                unmapped_menus.append(str(raw_menu_key))
                continue

            menu_info = self.menu_by_uuid[menu_u]
            if not bool(menu_info.get("is_active", True)):
                continue

            qty_forecast = max(0.0, float(raw_qty or 0.0))
            if qty_forecast == 0.0 or effective_df == 0.0:
                continue

            adjusted_qty = qty_forecast * effective_df * (1.0 + effective_waste)
            menu_recipes = self.recipe_items_df[self.recipe_items_df["menu_id"] == menu_u]

            for _, r_row in menu_recipes.iterrows():
                ing_u = str(r_row["ingredient_id"])
                qty_per_portion = float(r_row["quantity_per_portion"])
                if ing_u in gross_by_ing_uuid:
                    gross_by_ing_uuid[ing_u] += adjusted_qty * qty_per_portion

        # 3. Ekspansi BOM tingkat 2: pecah kebutuhan Adonan Bakso (ING023) ke ING001-ING018
        total_adonan_gram = 0.0
        batch_multiplier = 0.0
        if self.adonan_ing_uuid and self.adonan_menu_uuid:
            total_adonan_gram = gross_by_ing_uuid.get(self.adonan_ing_uuid, 0.0)
            if total_adonan_gram > 0.0:
                batch_multiplier = total_adonan_gram / self.ADONAN_BATCH_GRAMS
                adonan_recipes = self.recipe_items_df[
                    self.recipe_items_df["menu_id"] == self.adonan_menu_uuid
                ]
                for _, a_row in adonan_recipes.iterrows():
                    sub_ing_u = str(a_row["ingredient_id"])
                    qty_per_batch = float(a_row["quantity_per_portion"])
                    if sub_ing_u in gross_by_ing_uuid:
                        gross_by_ing_uuid[sub_ing_u] += batch_multiplier * qty_per_batch

        # 4. Hitung belanja netto & pembulatan satuan beli untuk bahan baku (ING001-ING022)
        items_output: List[Dict[str, Any]] = []
        total_estimated_cost = 0.0
        items_to_buy_count = 0

        for _, ing_row in self.ingredients_df.iterrows():
            ing_u = str(ing_row["id"])
            # Lewati produk setengah jadi (ING023) karena sudah dipecah ke bahan baku mentah
            if str(ing_row.get("category", "")).strip() == "produk_setengah_jadi":
                continue

            ing_code = self.uuid_to_ing_code.get(ing_u, ing_u)
            kebutuhan_kotor = round(gross_by_ing_uuid.get(ing_u, 0.0), 6)
            min_stock = float(ing_row["min_stock_gram"]) if pd.notna(ing_row.get("min_stock_gram")) else 0.0
            total_target = round(kebutuhan_kotor + min_stock, 6)
            sisa = round(normalized_stock.get(ing_u, 0.0), 6)

            kebutuhan_netto = round(max(0.0, total_target - sisa), 6)

            conv_factor = float(ing_row["conversion_factor"]) if pd.notna(ing_row.get("conversion_factor")) else 1.0
            if conv_factor <= 0:
                conv_factor = 1.0

            if kebutuhan_netto > 0.0:
                ratio = round(kebutuhan_netto / conv_factor, 9)
                jumlah_pembelian = int(math.ceil(ratio))
            else:
                jumlah_pembelian = 0

            total_diterima = round(jumlah_pembelian * conv_factor, 6)

            est_price_raw = ing_row.get("estimated_price")
            estimated_price = float(est_price_raw) if pd.notna(est_price_raw) else None
            estimasi_biaya = round(jumlah_pembelian * estimated_price, 2) if estimated_price is not None else 0.0

            if jumlah_pembelian > 0:
                items_to_buy_count += 1
            total_estimated_cost += estimasi_biaya

            items_output.append(
                {
                    "ingredient_code": ing_code,
                    "ingredient_id": ing_u,
                    "name": str(ing_row["name"]),
                    "base_unit": str(ing_row["base_unit"]),
                    "kebutuhan_kotor": round(kebutuhan_kotor, 4),
                    "min_stock_gram": round(min_stock, 4),
                    "total_target_stok": round(total_target, 4),
                    "sisa_stok": round(sisa, 4),
                    "kebutuhan_netto": round(kebutuhan_netto, 4),
                    "jumlah_pembelian": jumlah_pembelian,
                    "purchase_unit": str(ing_row["purchase_unit"]),
                    "conversion_factor": conv_factor,
                    "total_diterima": round(total_diterima, 4),
                    "estimated_price": estimated_price,
                    "estimasi_biaya": estimasi_biaya,
                }
            )

        return {
            "status": "draft",
            "ssot_version": "v3.0",
            "parameters": {
                "demand_factor_input": float(demand_factor),
                "demand_factor_applied": effective_df,
                "waste_pct": effective_waste,
                "stock_mode": "opsi_b" if sisa_stok else "opsi_a_fallback",
                "total_adonan_gram": round(total_adonan_gram, 4),
                "adonan_batch_multiplier": round(batch_multiplier, 6),
            },
            "summary": {
                "total_ingredients": len(items_output),
                "items_to_buy": items_to_buy_count,
                "total_estimasi_biaya": round(total_estimated_cost, 2),
                "unmapped_menus": unmapped_menus,
            },
            "items": items_output,
        }

    def to_json(self, result: Dict[str, Any], indent: int = 2) -> str:
        """Mengonversi output dictionary menjadi string JSON rapi."""
        return json.dumps(result, indent=indent, ensure_ascii=False)


if __name__ == "__main__":
    engine = BOMEngine.from_csv_dir("data/seed")

    # Contoh eksekusi TC-01 (Baseline)
    sample_forecast = {
        "FG001": 100,  # Bakso Kecil
        "FG002": 50,   # Bakso Isi Keju
        "FG003": 50,   # Bakso Jamur
        "FG004": 40,   # Bakso Urat Jumbo
        "FG005": 50,   # Bakso Mercon Besar
    }
    sample_sisa_stok = {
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

    output = engine.calculate(prediksi_porsi=sample_forecast, sisa_stok=sample_sisa_stok)
    print(engine.to_json(output))