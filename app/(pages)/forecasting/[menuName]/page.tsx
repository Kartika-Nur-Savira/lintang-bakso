'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';

import Header from '@/components/layout/header';
import Sidebar from '@/components/layout/sidebar';
import { useSidebar } from '@/hooks/use-sidebar';

import { getForecasting } from '@/lib/services/forecasting.service';
import { getSales } from '@/lib/services/sales.service';

import type { ForecastingData, SalesData } from '@/lib/types';

import { formatCurrency } from '@/lib/utils';

function normalizeMenuName(value: string) {
  return value.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(`${value.slice(0, 10)}T00:00:00`));
}

function getLocalDateString(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
}

function ForecastMenuDetailPageContent() {
  const params = useParams<{ menuName: string }>();
  const router = useRouter();

  const menuName = decodeURIComponent(params.menuName ?? '');
  const normalizedMenuName = normalizeMenuName(menuName);

  const { sidebarOpen, toggleSidebar, setSidebarOpen } = useSidebar();
  const [forecastData, setForecastData] =
    useState<ForecastingData | null>(null);
  const [salesData, setSalesData] = useState<SalesData | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');
  const [salesError, setSalesError] = useState('');

  useEffect(() => {
    let cancelled = false;

    async function loadData() {
      setIsLoading(true);
      setErrorMessage('');
      setSalesError('');

      const [forecastResult, salesResult] = await Promise.allSettled([
        getForecasting(7),
        getSales(),
      ]);

      if (cancelled) return;

      if (forecastResult.status === 'fulfilled') {
        setForecastData(forecastResult.value);
      } else {
        setForecastData(null);
        setErrorMessage(
          forecastResult.reason instanceof Error
            ? forecastResult.reason.message
            : 'Gagal mengambil data forecasting.',
        );
      }

      if (salesResult.status === 'fulfilled') {
        setSalesData(salesResult.value);
      } else {
        setSalesData(null);
        setSalesError(
          salesResult.reason instanceof Error
            ? salesResult.reason.message
            : 'Gagal mengambil data penjualan aktual.',
        );
      }

      setIsLoading(false);
    }

    void loadData();

    return () => {
      cancelled = true;
    };
  }, [menuName]);

  const forecastItems = useMemo(
    () =>
      forecastData?.forecasts.flatMap((day) =>
        day.items
          .filter(
            (item) =>
              normalizeMenuName(item.menuName) === normalizedMenuName,
          )
          .map((item) => ({
            ...item,
            date: day.date,
          })),
      ) ?? [],
    [forecastData, normalizedMenuName],
  );

  const targetMenuIds = useMemo(
    () => new Set(forecastItems.map((item) => item.menuId).filter(Boolean)),
    [forecastItems],
  );

  const actualSales = useMemo(() => {
    const allSales = salesData?.sales ?? [];
    if (allSales.length === 0) return [];

    const menuSales = allSales.filter(
      (sale) =>
        normalizeMenuName(sale.menuName) === normalizedMenuName ||
        (Boolean(sale.menuId) && targetMenuIds.has(sale.menuId)),
    );

    if (menuSales.length === 0) return [];

    const latestSaleDate = menuSales.reduce(
      (maxDate, sale) => (sale.date > maxDate ? sale.date : maxDate),
      menuSales[0].date,
    );

    const anchor = new Date(`${latestSaleDate.slice(0, 10)}T00:00:00`);
    const cutoff = new Date(anchor);
    cutoff.setDate(cutoff.getDate() - 29);
    const cutoffString = getLocalDateString(cutoff);

    return menuSales.filter(
      (sale) => sale.date >= cutoffString && sale.date <= latestSaleDate,
    );
  }, [salesData, normalizedMenuName, targetMenuIds]);

  const actualQuantity = actualSales.reduce(
    (total, sale) => total + sale.quantity,
    0,
  );

  const actualRevenue = actualSales.reduce(
    (total, sale) => total + sale.revenue,
    0,
  );

  const forecastQuantity = forecastItems.reduce(
    (total, item) => total + item.predictedQuantity,
    0,
  );

  const forecastRevenue = forecastItems.reduce(
    (total, item) => total + item.estimatedRevenue,
    0,
  );

  return (
    <div className="owner-dashboard">
      <Sidebar
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />

      <main className="owner-dashboard-main">
        <Header
          title="Rincian Menu"
          description="Detail proyeksi permintaan dan omzet menu."
          onBack={() => router.push('/forecasting')}
          onMenuClick={toggleSidebar}
        />

        <div className="owner-dashboard-content forecast-page-content">
          <section className="forecast-panel forecast-detail-menu-panel">
            <div className="forecast-panel-heading forecast-detail-menu-header">
              <div>
                <h2>{menuName || 'Menu'}</h2>
                <p>
                  Ringkasan proyeksi 7 hari dan penjualan aktual
                  30 hari terakhir.
                </p>
              </div>
            </div>

            {isLoading ? (
              <div className="forecast-state-card">
                <div className="forecast-loading-spinner" />
                <p>Sedang mengambil rincian menu...</p>
              </div>
            ) : errorMessage ? (
              <div className="forecast-state-card forecast-error">
                <h2>Rincian forecasting belum tersedia</h2>
                <p>{errorMessage}</p>
                <button
                  type="button"
                  className="forecast-primary-button"
                  onClick={() => router.refresh()}
                >
                  Muat Ulang Halaman
                </button>
              </div>
            ) : (
              <>
                <div className="forecast-detail-summary">
                  <article>
                    <span>Proyeksi porsi 7 hari</span>
                    <strong>
                      {forecastQuantity.toLocaleString('id-ID')} porsi
                    </strong>
                  </article>

                  <article>
                    <span>Aktual porsi 30 hari</span>
                    <strong>
                      {actualQuantity.toLocaleString('id-ID')} porsi
                    </strong>
                  </article>

                  <article>
                    <span>Proyeksi omzet</span>
                    <strong>
                      {formatCurrency(forecastRevenue)}
                    </strong>
                  </article>

                  <article>
                    <span>Omzet aktual</span>
                    <strong>
                      {formatCurrency(actualRevenue)}
                    </strong>
                  </article>
                </div>

                {salesError && (
                  <p className="forecast-table-empty">
                    Data penjualan aktual tidak berhasil dimuat: {salesError}
                  </p>
                )}

                <div className="forecast-table-scroll forecast-detail-table-scroll">
                  <table className="forecast-daily-table">
                    <thead>
                      <tr>
                        <th>Tanggal</th>
                        <th className="text-right">Proyeksi porsi</th>
                        <th className="text-right">Proyeksi omzet</th>
                      </tr>
                    </thead>

                    <tbody>
                      {forecastItems.length > 0 ? (
                        forecastItems.map((item) => (
                          <tr key={`${item.menuId}-${item.date}`}>
                            <td>{formatDate(item.date)}</td>
                            <td className="text-right">
                              {item.predictedQuantity.toLocaleString('id-ID')}
                            </td>
                            <td className="text-right">
                              {formatCurrency(item.estimatedRevenue)}
                            </td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td colSpan={3}>
                            <p className="forecast-table-empty">
                              Belum ada hasil proyeksi untuk menu ini.
                            </p>
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}

export default function ForecastMenuDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="owner-dashboard">
          <main className="owner-dashboard-main">
            <div className="owner-dashboard-content forecast-page-content">
              <section className="forecast-state-card">
                <div className="forecast-loading-spinner" />
                <p>Sedang mengambil rincian menu...</p>
              </section>
            </div>
          </main>
        </div>
      }
    >
      <ForecastMenuDetailPageContent />
    </Suspense>
  );
}
