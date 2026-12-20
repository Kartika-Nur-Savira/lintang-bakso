'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import {
  Award,
  CalendarDays,
  ChartNoAxesCombined,
  ChevronRight,
  RefreshCw,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import type {
  DailyForecast,
  ForecastingData,
  MenuCategory,
  MenuForecast,
} from '@/lib/types';
import {
  DICTIONARY_MENU_CATEGORIES,
  getMenuCategory,
  MENU_CATEGORY_LABELS,
  MENU_CATEGORY_OPTIONS,
  normalizeMenuName,
} from '@/lib/menu-categories';
import {
  clampForecastHorizon,
  FORECAST_HORIZON_OPTIONS,
  readStoredForecastHorizon,
  writeStoredForecastHorizon,
  writeSyncedShoppingHorizon,
  type ForecastHorizonDays,
} from '@/lib/forecast-horizon';
import { recalculateShoppingList } from '@/lib/services/shopping.service';
import { formatCurrency } from '@/lib/utils';

interface ActualForecastRecord {
  date: string;
  menuId?: string;
  menuName: string;
  quantity: number;
  revenue?: number;
}

interface ExtendedMenuForecast extends MenuForecast {
  category?: string | null;
  modelUsed?: string | null;
  demandTier?: string | null;
}

interface DemoForecastingProps {
  data: ForecastingData;
  isFallback: boolean;
  fallbackReason: string;
  onRefresh: () => void;
  actuals?: ActualForecastRecord[];
}

interface ForecastTableRow extends ExtendedMenuForecast {
  date: string;
}

interface DailyChartDatum {
  date: string;
  actualQuantity: number | null;
  forecastQuantity: number | null;
  actualRevenue: number | null;
  forecastRevenue: number | null;
}

interface MenuSummary {
  menuName: string;
  category: ForecastCategory;
  modelUsed: string;
  totalQuantity: number;
  totalRevenue: number;
}

type DetailMetricFilter = 'all' | 'portion' | 'revenue';

type ForecastCategory = MenuCategory;

type CategoryFilter = 'all' | ForecastCategory;

const CATEGORY_OPTIONS = MENU_CATEGORY_OPTIONS;
const CATEGORY_LABELS = MENU_CATEGORY_LABELS;

function numberFormat(value: number) {
  return new Intl.NumberFormat('id-ID').format(Math.round(value));
}

function formatDate(value: string, withYear = false) {
  const date = new Date(`${value.slice(0, 10)}T00:00:00`);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat('id-ID', {
    weekday: withYear ? 'long' : undefined,
    day: 'numeric',
    month: 'short',
    ...(withYear ? { year: 'numeric' as const } : {}),
  }).format(date);
}

function getPeriodLabel(forecasts: DailyForecast[]) {
  if (forecasts.length === 0) {
    return 'Periode belum tersedia';
  }

  const dates = forecasts
    .map((day) => day.date.slice(0, 10))
    .sort((a, b) => a.localeCompare(b));

  const firstDate = dates[0];
  const lastDate = dates[dates.length - 1];

  if (firstDate === lastDate) {
    return formatDate(firstDate, true);
  }

  const lastYear = new Date(`${lastDate}T00:00:00`).getFullYear();

  return `${formatDate(firstDate)} – ${formatDate(lastDate)} ${lastYear}`;
}

export default function DemoForecasting({
  data,
  isFallback,
  onRefresh,
  actuals = [],
}: DemoForecastingProps) {
  const [selectedHorizon, setSelectedHorizon] = useState<ForecastHorizonDays>(() => readStoredForecastHorizon(7));
  const [syncingShopping, setSyncingShopping] = useState(false);
  const [noticeText, setNoticeText] = useState('Berhasil menerapkan filter.');
  const [draftMenuSearch, setDraftMenuSearch] = useState('');
  const [draftDetailMetric, setDraftDetailMetric] =
    useState<DetailMetricFilter>('all');
  const [draftCategory, setDraftCategory] =
    useState<CategoryFilter>('all');

  const [menuSearch, setMenuSearch] = useState('');
  const [detailMetric, setDetailMetric] =
    useState<DetailMetricFilter>('all');
  const [selectedCategory, setSelectedCategory] =
    useState<CategoryFilter>('all');

  const [filterNotice, setFilterNotice] = useState(false);
  const [filterNoticeVersion, setFilterNoticeVersion] = useState(0);

  useEffect(() => {
    if (!filterNotice) return;

    const timeout = window.setTimeout(() => {
      setFilterNotice(false);
    }, 2200);

    return () => window.clearTimeout(timeout);
  }, [filterNotice, filterNoticeVersion]);

  const activeForecasts = useMemo(
    () => data.forecasts.slice(0, selectedHorizon),
    [data.forecasts, selectedHorizon],
  );

  // Seluruh data proyeksi sesuai horizon hari yang dipilih (1, 2, 3, 5, atau 7 hari ke depan).
  const summary = useMemo(() => {
    const tableData: ForecastTableRow[] = activeForecasts
      .flatMap((day) =>
        day.items.map((item) => ({
          ...(item as ExtendedMenuForecast),
          date: day.date.slice(0, 10),
        })),
      )
      .sort(
        (a, b) =>
          a.date.localeCompare(b.date) ||
          a.menuName.localeCompare(b.menuName),
      );

    return { tableData };
  }, [activeForecasts]);

  // Filter nama menu dan kategori.
  const availableCategoryOptions = useMemo(() => {
    const presentCategories = new Set(
      summary.tableData.map((row) => getMenuCategory(row.menuName)),
    );
    const filtered = CATEGORY_OPTIONS.filter((category) =>
      presentCategories.has(category),
    );
    return filtered.length > 0 ? filtered : DICTIONARY_MENU_CATEGORIES;
  }, [summary.tableData]);

  const filteredTableData = useMemo(() => {
    const normalizedSearch = normalizeMenuName(menuSearch);

    return summary.tableData.filter((row) => {
      const menuKey = normalizeMenuName(row.menuName);
      const category = getMenuCategory(row.menuName);

      const matchesSearch =
        !normalizedSearch || menuKey.includes(normalizedSearch);

      const matchesCategory =
        selectedCategory === 'all' || category === selectedCategory;

      return matchesSearch && matchesCategory;
    });
  }, [menuSearch, selectedCategory, summary.tableData]);

  // Kelompokkan data proyeksi berdasarkan menu.
  const groupedMenuForecasts = useMemo<MenuSummary[]>(() => {
    const menuMap = new Map<string, MenuSummary>();

    for (const row of filteredTableData) {
      const key = normalizeMenuName(row.menuName);

      const current = menuMap.get(key) ?? {
        menuName: row.menuName,
        category: getMenuCategory(row.menuName),
        modelUsed: row.modelUsed || data.modelUsed || 'Belum tersedia',
        totalQuantity: 0,
        totalRevenue: 0,
      };

      current.totalQuantity += Number(row.predictedQuantity) || 0;
      current.totalRevenue += Number(row.estimatedRevenue) || 0;

      menuMap.set(key, current);
    }

    return Array.from(menuMap.values()).sort(
      (a, b) =>
        b.totalQuantity - a.totalQuantity ||
        a.menuName.localeCompare(b.menuName),
    );
  }, [filteredTableData, data.modelUsed]);

  // Data aktual mengikuti menu yang lolos filter.
  const filteredActuals = useMemo(() => {
    const selectedMenuNames = new Set(
      filteredTableData.map((row) => normalizeMenuName(row.menuName)),
    );

    return actuals.filter((row) =>
      selectedMenuNames.has(normalizeMenuName(row.menuName)),
    );
  }, [actuals, filteredTableData]);

  // Ringkasan proyeksi harian.
  const filteredSummary = useMemo(() => {
    const dailyMap = new Map<
      string,
      {
        date: string;
        quantity: number;
        revenue: number;
      }
    >();

    for (const row of filteredTableData) {
      const day = dailyMap.get(row.date) ?? {
        date: row.date,
        quantity: 0,
        revenue: 0,
      };

      day.quantity += Number(row.predictedQuantity) || 0;
      day.revenue += Number(row.estimatedRevenue) || 0;

      dailyMap.set(row.date, day);
    }

    const forecastDaily = Array.from(dailyMap.values()).sort(
      (a, b) => a.date.localeCompare(b.date),
    );

    const totalQuantity = filteredTableData.reduce(
      (total, row) =>
        total + (Number(row.predictedQuantity) || 0),
      0,
    );

    const totalRevenue = filteredTableData.reduce(
      (total, row) =>
        total + (Number(row.estimatedRevenue) || 0),
      0,
    );

    const peakDay = [...forecastDaily].sort(
      (a, b) => b.quantity - a.quantity,
    )[0];

    const forecastDailyWithTrend = forecastDaily.map((day, index) => {
      const previousDay = forecastDaily[index - 1];

      let trend: 'naik' | 'turun' | 'stabil' | 'awal' = 'awal';

      if (previousDay) {
        if (day.quantity > previousDay.quantity) {
          trend = 'naik';
        } else if (day.quantity < previousDay.quantity) {
          trend = 'turun';
        } else {
          trend = 'stabil';
        }
      }

      return { ...day, trend };
    });

    return {
      forecastDailyWithTrend,
      totalQuantity,
      totalRevenue,
      peakDay,
    };
  }, [filteredTableData]);

  // Data grafik aktual dan proyeksi.
  const filteredChartData = useMemo<DailyChartDatum[]>(() => {
    const chartMap = new Map<string, DailyChartDatum>();

    const createEmptyDatum = (date: string): DailyChartDatum => ({
      date,
      actualQuantity: null,
      forecastQuantity: null,
      actualRevenue: null,
      forecastRevenue: null,
    });

    for (const row of filteredActuals) {
      const date = row.date.slice(0, 10);
      const current = chartMap.get(date) ?? createEmptyDatum(date);

      current.actualQuantity =
        (current.actualQuantity ?? 0) +
        (Number(row.quantity) || 0);

      if (row.revenue !== undefined && row.revenue !== null) {
        current.actualRevenue =
          (current.actualRevenue ?? 0) +
          (Number(row.revenue) || 0);
      }

      chartMap.set(date, current);
    }

    const forecastDates = filteredTableData
      .map((row) => row.date.slice(0, 10))
      .filter(Boolean)
      .sort();
    const firstForecastDate = forecastDates[0];

    for (const row of filteredTableData) {
      const date = row.date.slice(0, 10);
      const current =
        chartMap.get(date) ?? createEmptyDatum(date);

      current.forecastQuantity =
        (current.forecastQuantity ?? 0) +
        (Number(row.predictedQuantity) || 0);

      current.forecastRevenue =
        (current.forecastRevenue ?? 0) +
        (Number(row.estimatedRevenue) || 0);

      chartMap.set(date, current);
    }

    const sortedEntries = Array.from(chartMap.values()).sort((a, b) =>
      a.date.localeCompare(b.date),
    );

    if (firstForecastDate) {
      const firstForecastIndex = sortedEntries.findIndex(
        (entry) => entry.date === firstForecastDate,
      );

      if (firstForecastIndex > 0) {
        for (let i = firstForecastIndex - 1; i >= 0; i -= 1) {
          const prev = sortedEntries[i];
          if (prev.actualQuantity !== null || prev.actualRevenue !== null) {
            if (prev.forecastQuantity === null && prev.actualQuantity !== null) {
              prev.forecastQuantity = prev.actualQuantity;
            }
            if (prev.forecastRevenue === null && prev.actualRevenue !== null) {
              prev.forecastRevenue = prev.actualRevenue;
            }
            break;
          }
        }
      }
    }

    return sortedEntries;
  }, [filteredActuals, filteredTableData]);

  const handleHorizonChange = async (nextValue: number) => {
    const nextHorizon = clampForecastHorizon(nextValue, 1);
    setSelectedHorizon(nextHorizon);
    writeStoredForecastHorizon(nextHorizon);

    if (data.forecasts.length === 0) return;

    setSyncingShopping(true);
    try {
      await recalculateShoppingList(nextHorizon);
      writeSyncedShoppingHorizon(nextHorizon);
      setNoticeText(
        nextHorizon === 1
          ? 'Proyeksi & Smart Belanja otomatis disesuaikan untuk besok (1 hari).'
          : `Proyeksi & Smart Belanja otomatis disesuaikan untuk ${nextHorizon} hari ke depan.`,
      );
      setFilterNotice(true);
      setFilterNoticeVersion((version) => version + 1);
    } catch {
      // Tetap perbarui tampilan Proyeksi Demand meski recalculation gagal
    } finally {
      setSyncingShopping(false);
    }
  };

  const applyFilters = () => {
    setMenuSearch(draftMenuSearch);
    setDetailMetric(draftDetailMetric);
    setSelectedCategory(draftCategory);

    setNoticeText('Berhasil menerapkan filter.');
    setFilterNotice(true);
    setFilterNoticeVersion((version) => version + 1);
  };

  const resetFilters = () => {
    setDraftMenuSearch('');
    setDraftDetailMetric('all');
    setDraftCategory('all');

    setMenuSearch('');
    setDetailMetric('all');
    setSelectedCategory('all');

    setNoticeText('Filter berhasil direset.');
    setFilterNotice(true);
    setFilterNoticeVersion((version) => version + 1);
    void handleHorizonChange(7);
  };

  const periodLabel = getPeriodLabel(activeForecasts);
  const activeHorizonDays =
    activeForecasts.length > 0 ? activeForecasts.length : selectedHorizon;
  const hasForecast = filteredTableData.length > 0;
  const hasActual = filteredActuals.length > 0;

  const avgDailyPortions =
    filteredSummary.forecastDailyWithTrend.length > 0
      ? filteredSummary.totalQuantity /
        filteredSummary.forecastDailyWithTrend.length
      : 0;
  const activeMenuCount = groupedMenuForecasts.filter(
    (menu) => menu.totalQuantity > 0,
  ).length;
  const topMenuInHorizon = groupedMenuForecasts[0] ?? null;

  // Hari puncak pada horizon penuh (7 hari) sebagai referensi saat pengguna memilih 1 hari (Besok).
  const fullWeekPeakDay = useMemo(() => {
    const normalizedSearch = normalizeMenuName(menuSearch);
    let best: { date: string; quantity: number } | null = null;

    for (const day of data.forecasts) {
      let dayQty = 0;
      for (const item of day.items) {
        const menuKey = normalizeMenuName(item.menuName);
        const category = getMenuCategory(item.menuName);
        if (normalizedSearch && !menuKey.includes(normalizedSearch)) continue;
        if (selectedCategory !== 'all' && category !== selectedCategory) {
          continue;
        }
        dayQty += Number(item.predictedQuantity) || 0;
      }

      if (!best || dayQty > best.quantity) {
        best = { date: day.date.slice(0, 10), quantity: dayQty };
      }
    }

    return best && best.quantity > 0 ? best : null;
  }, [data.forecasts, menuSearch, selectedCategory]);

  const isSingleDayView = activeHorizonDays === 1;

  // Empat kartu ringkasan KPI setelah filter (adaptif untuk tampilan 1 hari vs multi-hari).
  const cards = [
    {
      title: 'Total Permintaan',
      value: `${numberFormat(filteredSummary.totalQuantity)} porsi`,
      description: hasForecast
        ? isSingleDayView
          ? 'Proyeksi permintaan besok (H+1)'
          : `Akumulasi proyeksi ${activeHorizonDays} hari ke depan`
        : 'Belum ada data sesuai filter',
      icon: ChartNoAxesCombined,
    },
    {
      title: 'Estimasi Omzet',
      value: formatCurrency(filteredSummary.totalRevenue),
      description: !hasForecast
        ? 'Belum ada estimasi omzet'
        : isFallback
          ? 'Estimasi simulasi fallback'
          : isSingleDayView
            ? 'Proyeksi pendapatan besok (H+1)'
            : 'Proyeksi pendapatan periode aktif',
      icon: TrendingUp,
    },
    isSingleDayView
      ? {
          title: 'Menu Terlaris Besok',
          value: topMenuInHorizon ? topMenuInHorizon.menuName : '—',
          description: topMenuInHorizon
            ? `${numberFormat(topMenuInHorizon.totalQuantity)} porsi diproyeksikan besok`
            : 'Data belum tersedia',
          icon: Award,
        }
      : {
          title: 'Hari Puncak',
          value: filteredSummary.peakDay
            ? formatDate(filteredSummary.peakDay.date, true)
            : '—',
          description: filteredSummary.peakDay
            ? `${numberFormat(filteredSummary.peakDay.quantity)} porsi diproyeksikan`
            : 'Data belum tersedia',
          icon: CalendarDays,
        },
    isSingleDayView
      ? {
          title: `Hari Puncak (${data.forecasts.length || 7} Hari)`,
          value: fullWeekPeakDay
            ? formatDate(fullWeekPeakDay.date, true)
            : '—',
          description: fullWeekPeakDay
            ? `${numberFormat(fullWeekPeakDay.quantity)} porsi diproyeksikan`
            : 'Data belum tersedia',
          icon: CalendarDays,
        }
      : {
          title: 'Rata-rata Harian',
          value: hasForecast ? `${numberFormat(avgDailyPortions)} porsi` : '—',
          description: hasForecast
            ? `${activeMenuCount} menu aktif terproyeksi`
            : 'Belum ada data harian',
          icon: ChartNoAxesCombined,
        },
  ];

  return (
    <div className="forecast-content">
      {/* Bar Status & Muat Ulang */}
      <section className="forecast-topbar">
        <div className="forecast-status-row">
          <div className="forecast-status-chip forecast-status-chip--primary">
            <CalendarDays size={14} />
            <span>Periode: {periodLabel}</span>
          </div>

          {isFallback && (
            <div className="forecast-status-chip">
              <span>
                {hasForecast ? 'Mode Fallback' : 'Data Belum Tersedia'}
              </span>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onRefresh}
          className="forecast-secondary-button"
        >
          <RefreshCw size={15} />
          Muat Ulang
        </button>
      </section>

      {filterNotice && (
        <div className="forecast-filter-notice" role="status">
          {noticeText}
        </div>
      )}

      {/* Filter Bar Inline */}
      <section className="forecast-filter-panel forecast-filter-panel--inline">
        <div className="forecast-filter-field">
          <label htmlFor="forecast-menu-search">Cari Menu</label>
          <input
            id="forecast-menu-search"
            type="search"
            list="forecast-menu-options"
            value={draftMenuSearch}
            placeholder="Cari nama menu..."
            onChange={(event) =>
              setDraftMenuSearch(event.target.value)
            }
          />

          <datalist id="forecast-menu-options">
            {Array.from(
              new Set(
                summary.tableData.map((row) => row.menuName),
              ),
            )
              .sort()
              .map((menuName) => (
                <option key={menuName} value={menuName} />
              ))}
          </datalist>
        </div>

        <div className="forecast-filter-field">
          <label htmlFor="forecast-category">Kategori</label>
          <select
            id="forecast-category"
            value={draftCategory}
            onChange={(event) =>
              setDraftCategory(
                event.target.value as CategoryFilter,
              )
            }
          >
            <option value="all">Semua Kategori</option>

            {availableCategoryOptions.map((category) => (
              <option key={category} value={category}>
                {CATEGORY_LABELS[category]}
              </option>
            ))}
          </select>
        </div>

        <div className="forecast-filter-field">
          <label htmlFor="forecast-detail-metric">Tampilan</label>
          <select
            id="forecast-detail-metric"
            value={draftDetailMetric}
            onChange={(event) =>
              setDraftDetailMetric(
                event.target.value as DetailMetricFilter,
              )
            }
          >
            <option value="all">Semua Data</option>
            <option value="portion">Proyeksi Porsi</option>
            <option value="revenue">Proyeksi Omzet</option>
          </select>
        </div>

        <div className="forecast-filter-actions">
          <button
            type="button"
            className="forecast-filter-button"
            onClick={applyFilters}
          >
            Terapkan
          </button>

          <button
            type="button"
            className="forecast-secondary-button"
            onClick={resetFilters}
          >
            Reset
          </button>
        </div>
      </section>

      {/* Empat kartu KPI ringkas */}
      <section className="forecast-summary-grid">
        {cards.map((card) => {
          const Icon = card.icon;

          return (
            <article
              className="forecast-summary-card"
              key={card.title}
            >
              <div className="forecast-summary-top">
                <p className="forecast-summary-title">{card.title}</p>
                <div className="forecast-summary-icon">
                  <Icon size={17} />
                </div>
              </div>

              <h2 className="forecast-summary-value">
                {card.value}
              </h2>

              <p className="forecast-summary-description">
                {card.description}
              </p>
            </article>
          );
        })}
      </section>

      {/* Grafik Aktual vs Proyeksi Demand & Tren Estimasi Omzet */}
      <div className="forecast-chart-grid">
        <section className="forecast-panel">
          <div className="forecast-panel-heading">
            <div>
              <h2>Aktual vs Proyeksi Demand</h2>
              <p>
                Penjualan aktual dibandingkan proyeksi permintaan.
              </p>
            </div>

            <select
              aria-label="Pilih rentang hari proyeksi demand"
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

          <div className="forecast-chart">
            {filteredChartData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={filteredChartData}
                  margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                >
                  <CartesianGrid
                    stroke="#E2E8F0"
                    strokeDasharray="3 3"
                    vertical={false}
                  />

                  <XAxis
                    dataKey="date"
                    tickFormatter={(value: string) =>
                      formatDate(value)
                    }
                    tick={{ fill: '#64748B', fontSize: 12 }}
                    axisLine={false}
                    tickLine={false}
                  />

                  <YAxis
                    tick={{ fill: '#64748B', fontSize: 12 }}
                    axisLine={false}
                    tickLine={false}
                    allowDecimals={false}
                  />

                  <Tooltip
                    labelFormatter={(value) =>
                      formatDate(String(value), true)
                    }
                    formatter={(value, name) => [
                      `${numberFormat(Number(value))} porsi`,
                      name === 'Aktual' ? 'Aktual' : 'Proyeksi',
                    ]}
                    contentStyle={{
                      fontSize: 12.5,
                      borderRadius: 8,
                      border: '1px solid #E2E8F0',
                      boxShadow: '0 4px 12px rgba(15, 23, 42, 0.08)',
                    }}
                  />

                  <Legend
                    verticalAlign="top"
                    align="right"
                    height={32}
                  />

                  <Line
                    type="monotone"
                    dataKey="actualQuantity"
                    name="Aktual"
                    stroke="#0A6C44"
                    strokeWidth={2.5}
                    connectNulls={false}
                    dot={{ r: 3, fill: '#0A6C44' }}
                    activeDot={{ r: 5 }}
                  />

                  <Line
                    type="monotone"
                    dataKey="forecastQuantity"
                    name="Proyeksi"
                    stroke="#E0483A"
                    strokeWidth={2.5}
                    strokeDasharray="5 4"
                    connectNulls={false}
                    dot={{ r: 3, fill: '#E0483A' }}
                    activeDot={{ r: 5 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <p className="forecast-table-empty">
                Data aktual dan proyeksi belum tersedia.
              </p>
            )}
          </div>

          {!hasActual && (
            <p className="forecast-table-note">
              Belum ada transaksi aktual untuk menu yang sesuai filter
              dari API penjualan.
            </p>
          )}
        </section>

        <section className="forecast-panel">
          <div className="forecast-panel-heading">
            <div>
              <h2>Tren Estimasi Omzet</h2>
              <p>
                Perbandingan omzet aktual dan estimasi omzet proyeksi.
              </p>
            </div>

            <select
              aria-label="Pilih rentang hari tren estimasi omzet"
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

          <div className="forecast-chart">
            {filteredChartData.some(
              (item) =>
                item.forecastRevenue !== null ||
                item.actualRevenue !== null,
            ) ? (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={filteredChartData}
                  margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                >
                  <CartesianGrid
                    stroke="#E2E8F0"
                    strokeDasharray="3 3"
                    vertical={false}
                  />

                  <XAxis
                    dataKey="date"
                    tickFormatter={(value: string) =>
                      formatDate(value)
                    }
                    tick={{ fill: '#64748B', fontSize: 12 }}
                    axisLine={false}
                    tickLine={false}
                  />

                  <YAxis
                    width={76}
                    tick={{ fill: '#64748B', fontSize: 12 }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(value: number) =>
                      `Rp${numberFormat(value / 1000)}rb`
                    }
                  />

                  <Tooltip
                    labelFormatter={(value) =>
                      formatDate(String(value), true)
                    }
                    formatter={(value, name) => [
                      formatCurrency(Number(value)),
                      name === 'Omzet Aktual'
                        ? 'Omzet Aktual'
                        : 'Estimasi Omzet',
                    ]}
                    contentStyle={{
                      fontSize: 12.5,
                      borderRadius: 8,
                      border: '1px solid #E2E8F0',
                      boxShadow: '0 4px 12px rgba(15, 23, 42, 0.08)',
                    }}
                  />

                  <Legend
                    verticalAlign="top"
                    align="right"
                    height={32}
                  />

                  <Line
                    type="monotone"
                    dataKey="actualRevenue"
                    name="Omzet Aktual"
                    stroke="#0A6C44"
                    strokeWidth={2.5}
                    connectNulls={false}
                    dot={{ r: 3, fill: '#0A6C44' }}
                    activeDot={{ r: 5 }}
                  />

                  <Line
                    type="monotone"
                    dataKey="forecastRevenue"
                    name="Estimasi Omzet"
                    stroke="#0D9488"
                    strokeWidth={2.5}
                    strokeDasharray="5 4"
                    connectNulls={false}
                    dot={{ r: 3, fill: '#0D9488' }}
                    activeDot={{ r: 5 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <p className="forecast-table-empty">
                Data omzet belum tersedia.
              </p>
            )}
          </div>
        </section>
      </div>

      {/* Rincian proyeksi setiap menu */}
      <section className="forecast-panel">
        <div className="forecast-panel-heading">
          <div>
            <h2>Rincian Proyeksi Setiap Menu</h2>
            <p>
              Diurutkan dari permintaan tertinggi. Pilih menu untuk melihat
              detail harian dan kebutuhan bahan baku.
            </p>
          </div>

          <span className="forecast-count-badge">
            {groupedMenuForecasts.length > 8
              ? `${groupedMenuForecasts.length} menu · Scroll untuk lainnya`
              : `${groupedMenuForecasts.length} menu`}
          </span>
        </div>

        <div className="forecast-table-scroll forecast-table-scroll--compact">
          <table className="forecast-daily-table">
            <thead>
              <tr>
                <th>Nama Menu</th>
                <th>Kategori</th>

                {detailMetric !== 'revenue' && (
                  <th className="text-right">Total Porsi</th>
                )}

                {detailMetric !== 'portion' && (
                  <th className="text-right">Estimasi Omzet</th>
                )}

                <th className="text-right">Aksi</th>
              </tr>
            </thead>

            <tbody>
              {groupedMenuForecasts.map((menu) => {
                const menuKey = normalizeMenuName(menu.menuName);

                return (
                  <tr key={menuKey}>
                    <td className="forecast-menu-name">
                      {menu.menuName}
                    </td>

                    <td>
                      <span className="forecast-category-pill">
                        {CATEGORY_LABELS[menu.category]}
                      </span>
                    </td>

                    {detailMetric !== 'revenue' && (
                      <td className="text-right forecast-quantity">
                        {numberFormat(menu.totalQuantity)} porsi
                      </td>
                    )}

                    {detailMetric !== 'portion' && (
                      <td className="text-right">
                        {formatCurrency(menu.totalRevenue)}
                      </td>
                    )}

                    <td className="text-right">
                      <Link
                        href={`/forecasting/${encodeURIComponent(menu.menuName)}`}
                        className="forecast-detail-link"
                      >
                        Detail
                        <ChevronRight size={15} />
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {groupedMenuForecasts.length === 0 && (
            <p className="forecast-table-empty">
              Tidak ada data proyeksi yang sesuai dengan filter.
            </p>
          )}
        </div>

        <p className="forecast-table-note">
          Proyeksi permintaan diterapkan khusus pada{' '}
          <strong>25 produk utama</strong> dengan frekuensi pembelian tertinggi.
          44 produk lainnya bersifat intermiten dan dikelola menggunakan kebijakan
          operasional.
        </p>
      </section>

      {/* Ringkasan permintaan harian */}
      <section className="forecast-panel">
        <div className="forecast-panel-heading">
          <div>
            <h2>Ringkasan Permintaan Harian</h2>
            <p>
              Perbandingan proyeksi porsi dan tren permintaan harian berdasarkan filter aktif.
            </p>
          </div>
        </div>

        <div className="forecast-table-scroll">
          <table className="forecast-daily-table">
            <thead>
              <tr>
                <th>Tanggal</th>
                <th className="text-right">Proyeksi Porsi</th>
                <th className="text-right">Estimasi Omzet</th>
                <th>Tren Permintaan</th>
              </tr>
            </thead>

            <tbody>
              {filteredSummary.forecastDailyWithTrend.map((day) => (
                <tr key={day.date}>
                  <td>{formatDate(day.date, true)}</td>

                  <td className="text-right forecast-quantity">
                    {numberFormat(day.quantity)} porsi
                  </td>

                  <td className="text-right">
                    {formatCurrency(day.revenue)}
                  </td>

                  <td>
                    <span
                      className={`forecast-trend-pill forecast-trend-pill--${day.trend}`}
                    >
                      {day.trend === 'naik' ? (
                        <>
                          <TrendingUp size={13} />
                          Naik
                        </>
                      ) : day.trend === 'turun' ? (
                        <>
                          <TrendingDown size={13} />
                          Turun
                        </>
                      ) : day.trend === 'stabil' ? (
                        'Stabil'
                      ) : (
                        'Awal periode'
                      )}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {filteredSummary.forecastDailyWithTrend.length === 0 && (
            <p className="forecast-table-empty">
              Data permintaan harian belum tersedia untuk filter ini.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}