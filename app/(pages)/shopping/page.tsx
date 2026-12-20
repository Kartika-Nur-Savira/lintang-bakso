'use client';

import { useCallback, useEffect, useState } from 'react';

import Sidebar from '@/components/layout/sidebar';
import Header from '@/components/layout/header';
import { useSidebar } from '@/hooks/use-sidebar';
import ShoppingList from '@/components/shopping/ShoppingList';

import type {
  ShoppingListData,
  ForecastingData,
  InventoryItem,
} from '@/lib/types';

import {
  getShoppingListWithMeta,
  recalculateShoppingList,
} from '@/lib/services/shopping.service';
import { getOperationalForecasting } from '@/lib/services/forecasting.service';
import { getInventory } from '@/lib/services/inventory.service';
import {
  clampForecastHorizon,
  readStoredForecastHorizon,
  readSyncedShoppingHorizon,
  writeStoredForecastHorizon,
  writeSyncedShoppingHorizon,
  type ForecastHorizonDays,
} from '@/lib/forecast-horizon';

import type { } from '@/lib/api';

export default function ShoppingPage() {
  const { sidebarOpen, toggleSidebar, setSidebarOpen } = useSidebar();

  const [shoppingData, setShoppingData] =
    useState<ShoppingListData | null>(null);

  const [forecastingData, setForecastingData] =
    useState<ForecastingData | null>(null);

  const [inventoryData, setInventoryData] =
    useState<InventoryItem[]>([]);


  const [isLoading, setIsLoading] = useState(true);
  const [isRecalculating, setIsRecalculating] = useState(false);
  const [horizonDays, setHorizonDays] = useState<ForecastHorizonDays>(1);
  const [errorMessage, setErrorMessage] = useState('');
  const [forecastError, setForecastError] = useState('');
  const [inventoryError, setInventoryError] = useState('');

  const loadShoppingList = useCallback(async () => {
    setErrorMessage('');
    setForecastError('');
    setInventoryError('');

    try {
      const [shoppingResult, forecastResult, inventoryResult] =
        await Promise.allSettled([
          getShoppingListWithMeta(),
          getOperationalForecasting(7),
          getInventory(),
        ]);

      // Daftar belanja
      if (shoppingResult.status === 'fulfilled') {
        setShoppingData(shoppingResult.value.data);
      } else {
        setErrorMessage(
          shoppingResult.reason instanceof Error
            ? shoppingResult.reason.message
            : 'Gagal memuat data belanja.',
        );
      }

      // Forecasting 7 hari
      if (forecastResult.status === 'fulfilled') {
        setForecastingData(forecastResult.value);
      } else {
        setForecastingData(null);
        setForecastError(
          forecastResult.reason instanceof Error
            ? forecastResult.reason.message
            : 'Gagal mengambil data forecasting.',
        );
      }

      // Inventory bahan dan stok
      if (inventoryResult.status === 'fulfilled') {
        setInventoryData(inventoryResult.value);
      } else {
        setInventoryData([]);
        setInventoryError(
          inventoryResult.reason instanceof Error
            ? inventoryResult.reason.message
            : 'Gagal mengambil data inventaris.',
        );
      }
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'Terjadi kesalahan saat mengambil data.',
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  const handleHorizonChange = useCallback(
    async (nextDays: ForecastHorizonDays) => {
      const clamped = clampForecastHorizon(nextDays, 1);
      setHorizonDays(clamped);
      writeStoredForecastHorizon(clamped);
      setIsRecalculating(true);
      setErrorMessage('');

      try {
        const result = await recalculateShoppingList(clamped);
        writeSyncedShoppingHorizon(clamped);
        if (result?.shoppingData) {
          setShoppingData(result.shoppingData);
        } else {
          await loadShoppingList();
        }
      } catch (error) {
        setErrorMessage(
          error instanceof Error
            ? error.message
            : 'Gagal menyesuaikan daftar belanja.',
        );
      } finally {
        setIsRecalculating(false);
      }
    },
    [loadShoppingList],
  );

  useEffect(() => {
    let active = true;

    const init = async () => {
      const storedHorizon = readStoredForecastHorizon(1);
      const syncedHorizon = readSyncedShoppingHorizon();
      if (active) {
        setHorizonDays(storedHorizon);
      }

      if (syncedHorizon !== storedHorizon) {
        if (active) setIsRecalculating(true);
        try {
          await recalculateShoppingList(storedHorizon);
          writeSyncedShoppingHorizon(storedHorizon);
        } catch {
          // Jika belum ada forecast/penjualan, tetap muat daftar belanja standar
        } finally {
          if (active) setIsRecalculating(false);
        }
      }

      if (active) {
        await loadShoppingList();
      }
    };

    void init();

    return () => {
      active = false;
    };
  }, [loadShoppingList]);

  return (
    <div className="owner-dashboard shopping-dashboard">
      <Sidebar
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />

      <main className="owner-dashboard-main">
        <Header
          title="Smart Belanja"
          description="Kelola kebutuhan pembelian bahan baku Bakso Lintang"
          onMenuClick={toggleSidebar}
        />

        <div className="owner-dashboard-content shopping-page">
          {shoppingData && errorMessage && (
            <div className="shopping-error" role="alert">
              <p>
                Gagal memperbarui daftar belanja.
                Data sebelumnya tetap ditampilkan.
                Detail: {errorMessage}
              </p>
            </div>
          )}

          {isLoading && !shoppingData ? (
            <div className="shopping-feedback">
              Memuat daftar belanja...
            </div>
          ) : errorMessage && !shoppingData ? (
            <div className="shopping-error" role="alert">
              <p>{errorMessage}</p>

              <button
                type="button"
                onClick={() => void loadShoppingList()}
              >
                Coba Lagi
              </button>
            </div>
          ) : shoppingData ? (
            <>

              {shoppingData.isStockFallbackZero && (
                <div className="shopping-warning">
                  <p className="shopping-warning-title">
                    Perhatian: Data stok menggunakan fallback nol.
                  </p>

                  <p>
                    Periksa kembali stok inventaris sebelum melakukan
                    pembelian bahan baku.
                  </p>
                </div>
              )}

              {forecastError && (
                <div className="shopping-warning" role="status">
                  <p className="shopping-warning-title">
                    Data proyeksi belum tersedia.
                  </p>
                  <p>{forecastError}</p>
                </div>
              )}

              {inventoryError && (
                <div className="shopping-warning" role="status">
                  <p className="shopping-warning-title">
                    Data inventaris belum tersedia.
                  </p>
                  <p>{inventoryError}</p>
                </div>
              )}

              <ShoppingList
                data={shoppingData}
                forecastingData={forecastingData}
                inventoryData={inventoryData}
                previewMode={false}
                horizonDays={horizonDays}
                isRecalculating={isRecalculating}
                onHorizonChange={(days) => void handleHorizonChange(days)}
                onSuccess={() => void loadShoppingList()}
              />
            </>
          ) : (
            <div className="shopping-feedback">
              Data daftar belanja belum tersedia.
            </div>
          )}
        </div>
      </main>
    </div>
  );
}