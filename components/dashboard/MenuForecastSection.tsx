
'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowRight,
  CalendarDays,
  ChartNoAxesCombined,
  RefreshCw,
  TrendingUp,
} from 'lucide-react';

import type { ForecastingData } from '@/lib/types';
import {
  clampForecastHorizon,
  FORECAST_HORIZON_OPTIONS,
  readStoredForecastHorizon,
  writeStoredForecastHorizon,
  writeSyncedShoppingHorizon,
  type ForecastHorizonDays,
} from '@/lib/forecast-horizon';
import { recalculateShoppingList } from '@/lib/services/shopping.service';

interface MenuForecastItem {
  menuId: string;
  menuName: string;
  predictedQuantity: number;
  lowerBound: number;
  upperBound: number;
  estimatedRevenue: number;
}

interface MenuForecastSectionProps {
  data: ForecastingData | null;
  isFallback: boolean;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  period?: 'today' | '7days' | 'month';
}

const formatNumber = (value: number) =>
  new Intl.NumberFormat('id-ID').format(value);

const formatCurrency = (value: number) =>
  new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(value);

export default function MenuForecastSection({
  data,
  isFallback,
  loading,
  error,
  onRetry,
}: MenuForecastSectionProps) {
  const [selectedHorizon, setSelectedHorizon] = useState<ForecastHorizonDays>(() => readStoredForecastHorizon(1));
  const [syncingShopping, setSyncingShopping] = useState(false);

  const handleHorizonChange = async (nextValue: number) => {
    const nextHorizon = clampForecastHorizon(nextValue, 1);
    setSelectedHorizon(nextHorizon);
    writeStoredForecastHorizon(nextHorizon);
    if (!data || data.forecasts.length === 0) return;

    setSyncingShopping(true);
    try {
      await recalculateShoppingList(nextHorizon);
      writeSyncedShoppingHorizon(nextHorizon);
    } catch {
      // Tetap perbarui tampilan Dashboard meski sinkronisasi Smart Belanja gagal
    } finally {
      setSyncingShopping(false);
    }
  };

  const selectedForecasts = useMemo(
    () => (data?.forecasts ?? []).slice(0, selectedHorizon),
    [data, selectedHorizon],
  );

  const menuItems = useMemo<MenuForecastItem[]>(() => {
    if (!data || selectedForecasts.length === 0) return [];

    const grouped = new Map<string, MenuForecastItem>();

    selectedForecasts.forEach((day) => {
      day.items.forEach((item) => {
        const existing = grouped.get(item.menuId);

        if (existing) {
          existing.predictedQuantity += item.predictedQuantity;
          existing.lowerBound += item.lowerBound;
          existing.upperBound += item.upperBound;
          existing.estimatedRevenue += item.estimatedRevenue;
        } else {
          grouped.set(item.menuId, {
            menuId: item.menuId,
            menuName: item.menuName,
            predictedQuantity: item.predictedQuantity,
            lowerBound: item.lowerBound,
            upperBound: item.upperBound,
            estimatedRevenue: item.estimatedRevenue,
          });
        }
      });
    });

    return Array.from(grouped.values()).sort(
      (a, b) => b.predictedQuantity - a.predictedQuantity,
    );
  }, [data, selectedForecasts]);

  const hasData = menuItems.length > 0;

  const formatDate = (date: string) =>
    new Intl.DateTimeFormat('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'Asia/Jakarta',
    }).format(new Date(`${date.slice(0, 10)}T00:00:00+07:00`));

  const forecastDates = selectedForecasts
    .map((item) => item.date)
    .filter(Boolean)
    .sort();

  const firstDate = forecastDates[0];
  const lastDate = forecastDates[forecastDates.length - 1];
  const actualDayCount = Math.max(selectedForecasts.length, 0);

  return (
    <section className="menu-forecast-card">
      <div className="menu-forecast-header">
        <div>
          <div className="menu-forecast-heading">
            <ChartNoAxesCombined size={20} />
            <h2 className="menu-forecast-title">
              {selectedHorizon === 1
                ? 'Proyeksi Besok (1 Hari ke Depan)'
                : `Proyeksi ${selectedHorizon} Hari ke Depan`}
            </h2>
          </div>

          <p className="menu-forecast-description">
            Perkiraan kebutuhan menu untuk{' '}
            {selectedHorizon === 1
              ? 'besok (H+1)'
              : `${selectedHorizon} hari ke depan (H+1 s/d H+${selectedHorizon})`}
          </p>
        </div>

        <span className="menu-forecast-status">
          {loading
            ? hasData
              ? 'Memperbarui...'
              : 'Memuat Data'
            : error
              ? hasData
                ? 'Data Sebelumnya'
                : 'Tidak Tersedia'
              : isFallback
                ? 'Model Fallback'
                : data
                  ? 'Data Terbaru'
                  : 'Belum Tersedia'}
        </span>
      </div>

      <div className="forecast-horizon-bar">
        <div className="menu-forecast-period">
          <CalendarDays size={16} />

          <span>
            {firstDate
              ? selectedHorizon === 1 || firstDate === lastDate
                ? `Besok · ${formatDate(firstDate)}`
                : `${actualDayCount || selectedHorizon} hari (${formatDate(firstDate)} – ${formatDate(lastDate)})`
              : `Periode proyeksi: ${selectedHorizon} hari ke depan`}
          </span>
        </div>

        <select
          aria-label="Pilih rentang hari proyeksi"
          className="menu-prep-day-select"
          value={selectedHorizon}
          disabled={syncingShopping}
          onChange={(event) =>
            void handleHorizonChange(Number(event.target.value))
          }
        >
          {FORECAST_HORIZON_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>

      {loading && !hasData && (
        <div className="dashboard-empty" role="status">
          Sedang mengambil data proyeksi permintaan...
        </div>
      )}

      {loading && hasData && (
        <div className="dashboard-empty" role="status">
          Memperbarui data proyeksi. Menampilkan hasil sebelumnya sementara.
        </div>
      )}

      {error && (
        <div className="dashboard-empty" role="alert">
          <div className="flex items-center gap-2">
            <AlertCircle size={17} />
            <span>
              {hasData
                ? 'Pembaruan gagal. Data proyeksi sebelumnya tetap ditampilkan.'
                : error}
            </span>
          </div>

          <button
            type="button"
            className="dashboard-filter-button"
            onClick={onRetry}
            disabled={loading}
            style={{ marginTop: 12 }}
          >
            <RefreshCw size={14} />
            Coba Lagi
          </button>
        </div>
      )}

      {!loading && !error && !hasData && (
        <div className="dashboard-empty">
          Data proyeksi belum tersedia. Silakan tunggu proses forecasting
          selesai.
        </div>
      )}

      {hasData && (
        <>
          <div className="menu-forecast-table-scroll">
            <table className="menu-forecast-table">
              <thead>
                <tr>
                  <th>Nama Menu</th>
                  <th>Prediksi Permintaan</th>
                  <th>Rentang Prediksi</th>
                  <th>Estimasi Pendapatan</th>
                </tr>
              </thead>

              <tbody>
                {menuItems.slice(0, 5).map((item) => (
                  <tr key={item.menuId}>
                    <td>
                      <div className="menu-forecast-table-menu">
                        <TrendingUp size={15} />
                        <span>{item.menuName}</span>
                      </div>
                    </td>
                    <td>
                      {formatNumber(item.predictedQuantity)} porsi
                    </td>
                    <td>
                      {formatNumber(item.lowerBound)} –{' '}
                      {formatNumber(item.upperBound)} porsi
                    </td>
                    <td>
                      {formatCurrency(item.estimatedRevenue)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {menuItems.length > 5 && (
            <p className="menu-forecast-note">
              Menampilkan 5 menu teratas dari {menuItems.length} menu.
            </p>
          )}

          <div className="menu-forecast-footer">
            <Link
              href="/forecasting"
              className="menu-forecast-full-btn"
            >
              Lihat Selengkapnya <ArrowRight size={15} />
            </Link>
          </div>
        </>
      )}
    </section>
  );
}
