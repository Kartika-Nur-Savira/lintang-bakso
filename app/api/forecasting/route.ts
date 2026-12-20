
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { apiError, apiSuccess, requireRole } from '@/lib/api-helpers';
import { isModeledSarimaxMenu } from '@/lib/constants';
import { runDailyProcessing } from '@/lib/services/cron.service';
import type {
  DailyForecast,
  ForecastingData,
  ForecastingSummary,
  MenuForecast,
} from '@/lib/types';
import { validateForecastingQuery } from '@/lib/validations/forecasting.schema';

type SupabaseClient = NonNullable<
  Awaited<ReturnType<typeof requireRole>>['supabase']
>;

type JoinedMenu = {
  id: string;
  name: string;
};

type MenuForecastRow = {
  id: string;
  menu_id: string;
  target_date: string;
  predicted_quantity: number;
  lower_bound: number;
  upper_bound: number;
  estimated_revenue: number;
  menus: JoinedMenu | JoinedMenu[] | null;
};

interface DemoForecastRow {
  date: string;
  item_name: string;
  model_used: string;
  forecast_mean: string | number;
  p80_daily_share: string | number;
  p90_daily_share: string | number;
  weekly_p80_ceil: string | number;
  weekly_p90_ceil: string | number;
  is_inactive: string | boolean;
}

interface CompatibleMenuForecast extends MenuForecast {
  p80DailyShare: number;
  p90DailyShare: number;
  weeklyP80Ceil: number;
  weeklyP90Ceil: number;
  isInactive: boolean;
  modelUsed: string;
}

interface CompatibleDailyForecast {
  date: string;
  items: CompatibleMenuForecast[];
}

function toNumber(value: string | number): number {
  const result = Number(value);
  return Number.isFinite(result) ? result : 0;
}

function isInactiveRow(value: string | boolean): boolean {
  return value === true || String(value).toLowerCase() === 'true';
}

function slugifyMenuId(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function computeForecastSummary(
  forecasts: DailyForecast[],
): ForecastingSummary {
  if (forecasts.length === 0) {
    return {
      peakDemandDay: '',
      topPredictedMenu: '',
      expectedRevenueTrend: 0,
    };
  }

  let peakDemandDay = forecasts[0].date;
  let peakDemandQty = -1;

  const menuTotals = new Map<
    string,
    { name: string; quantity: number }
  >();

  const dailyRevenues: number[] = [];

  for (const day of forecasts) {
    let dayQty = 0;
    let dayRevenue = 0;

    for (const item of day.items) {
      dayQty += item.predictedQuantity;
      dayRevenue += item.estimatedRevenue;

      const existing = menuTotals.get(item.menuId);

      if (existing) {
        existing.quantity += item.predictedQuantity;
      } else {
        menuTotals.set(item.menuId, {
          name: item.menuName,
          quantity: item.predictedQuantity,
        });
      }
    }

    if (dayQty > peakDemandQty) {
      peakDemandQty = dayQty;
      peakDemandDay = day.date;
    }

    dailyRevenues.push(dayRevenue);
  }

  let topPredictedMenu = '';
  let topMenuQty = -1;

  for (const entry of menuTotals.values()) {
    if (entry.quantity > topMenuQty) {
      topMenuQty = entry.quantity;
      topPredictedMenu = entry.name;
    }
  }

  let expectedRevenueTrend = 0;

  if (dailyRevenues.length >= 2) {
    const mid = Math.floor(dailyRevenues.length / 2);
    const firstHalf = dailyRevenues.slice(0, mid);
    const secondHalf = dailyRevenues.slice(mid);

    const avgFirst =
      firstHalf.reduce((sum, value) => sum + value, 0) /
      firstHalf.length;

    const avgSecond =
      secondHalf.reduce((sum, value) => sum + value, 0) /
      secondHalf.length;

    if (avgFirst > 0) {
      expectedRevenueTrend = Number(
        (((avgSecond - avgFirst) / avgFirst) * 100).toFixed(2),
      );
    }
  }

  return {
    peakDemandDay,
    topPredictedMenu,
    expectedRevenueTrend,
  };
}

function createEmptyForecast(
  days: number,
  generatedAt = new Date().toISOString(),
  modelUsed = 'Belum tersedia',
): ForecastingData {
  return {
    generatedAt,
    modelUsed,
    periodDays: days,
    forecasts: [],
    summary: computeForecastSummary([]),
  };
}

function withoutRevenue(data: ForecastingData): ForecastingData {
  return {
    ...data,
    forecasts: data.forecasts.map((day) => ({
      ...day,
      items: day.items.map((item) => ({
        ...item,
        estimatedRevenue: 0,
      })),
    })),
    ...(data.summary
      ? {
          summary: {
            ...data.summary,
            expectedRevenueTrend: 0,
          },
        }
      : {}),
  };
}

async function getLatestActualDate(
  supabase: SupabaseClient,
): Promise<{ date: string | null; error: boolean }> {
  const { data, error } = await supabase
    .from('daily_sales')
    .select('sale_date')
    .eq('status', 'sale')
    .order('sale_date', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error(
      '[GET /api/forecasting] Latest actual date query error:',
      error,
    );

    return {
      date: null,
      error: true,
    };
  }

  return {
    date: data?.sale_date
      ? String(data.sale_date).slice(0, 10)
      : null,
    error: false,
  };
}

async function readDemoForecastingData(
  days: number,
  menuPrices: Map<string, number>,
  latestActualDate: string | null,
): Promise<ForecastingData | null> {
  try {
    const filePath = path.join(
      process.cwd(),
      'public',
      'demo',
      'forecast_7_days_v4.json',
    );

    const rawData = await readFile(filePath, 'utf8');
    const cleanData = rawData.replace(/^\uFEFF/, '');
    const rows = JSON.parse(cleanData) as DemoForecastRow[];

    if (!Array.isArray(rows) || rows.length === 0) {
      return null;
    }

    const validRows = rows.filter((row) => {
      if (!row.date) return false;

      if (
        latestActualDate &&
        row.date.slice(0, 10) <= latestActualDate
      ) {
        return false;
      }

      return true;
    });

    if (validRows.length === 0) {
      return null;
    }

    const dates = [
      ...new Set(validRows.map((row) => row.date.slice(0, 10))),
    ]
      .sort()
      .slice(0, days);

    const selectedRows = validRows.filter((row) =>
      dates.includes(row.date.slice(0, 10)),
    );

    const forecasts: CompatibleDailyForecast[] = dates.map(
      (date) => ({
        date,
        items: selectedRows
          .filter((row) => row.date.slice(0, 10) === date)
          .map((row) => {
            const predictedQuantity = toNumber(row.forecast_mean);
            const p80DailyShare = toNumber(row.p80_daily_share);
            const p90DailyShare = toNumber(row.p90_daily_share);

            const menuId = slugifyMenuId(row.item_name);
            const menuPrice = menuPrices.get(menuId) ?? 0;

            return {
              menuId,
              menuName: row.item_name,
              predictedQuantity,
              lowerBound: Math.max(
                0,
                Math.round(predictedQuantity * 0.85),
              ),
              upperBound: Math.max(
                Math.round(predictedQuantity),
                Math.round(p80DailyShare),
              ),
              estimatedRevenue: Math.round(
                predictedQuantity * menuPrice,
              ),
              p80DailyShare,
              p90DailyShare,
              weeklyP80Ceil: toNumber(row.weekly_p80_ceil),
              weeklyP90Ceil: toNumber(row.weekly_p90_ceil),
              isInactive: isInactiveRow(row.is_inactive),
              modelUsed: row.model_used,
            };
          }),
      }),
    );

    if (forecasts.length === 0) {
      return null;
    }

    return {
      generatedAt: new Date().toISOString(),
      modelUsed: selectedRows[0]?.model_used ?? 'Unknown',
      periodDays: forecasts.length,
      forecasts,
      summary: computeForecastSummary(forecasts),
    };
  } catch (error) {
    console.warn(
      '[GET /api/forecasting] Demo dataset fallback unavailable:',
      error,
    );

    return null;
  }
}

async function loadJsonForecastLookup(): Promise<
  Map<string, DemoForecastRow[]>
> {
  const map = new Map<string, DemoForecastRow[]>();
  try {
    const filePath = path.join(
      process.cwd(),
      'public',
      'demo',
      'forecast_7_days_v4.json',
    );
    const rawData = await readFile(filePath, 'utf8');
    const cleanData = rawData.replace(/^\uFEFF/, '');
    const parsed = JSON.parse(cleanData);
    const rows: DemoForecastRow[] = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.data)
        ? parsed.data
        : [];

    for (const row of rows) {
      const nameKey = String(row?.item_name ?? '').trim().toLowerCase();
      if (!nameKey) continue;
      const list = map.get(nameKey) ?? [];
      list.push(row);
      map.set(nameKey, list);
    }
  } catch (err) {
    console.warn('[GET /api/forecasting] Gagal memuat lookup model JSON:', err);
  }
  return map;
}

export async function GET(request: NextRequest) {
  const operationalAccess =
    request.nextUrl.searchParams.get('scope') === 'operations';
  const auth = await requireRole(
    operationalAccess ? ['owner', 'kitchen_staff'] : ['owner'],
  );

  if (auth.error) {
    return auth.error;
  }

  if (!auth.supabase) {
    return apiError(
      'INTERNAL_ERROR',
      'Koneksi database belum tersedia.',
      500,
    );
  }

  const supabase = auth.supabase;

  const rawDays = request.nextUrl.searchParams.get('days');

  const validation = validateForecastingQuery({
    days: rawDays ?? undefined,
  });

  if (!validation.success) {
    const details = validation.error.issues.map((issue) => ({
      field: issue.path.join('.') || undefined,
      message: issue.message,
    }));

    return apiError(
      'VALIDATION_ERROR',
      'Parameter query forecasting tidak valid.',
      422,
      details,
    );
  }

  const { days } = validation.data;
  const respond = (
    data: ForecastingData,
    message: string,
    status = 200,
    extraMeta?: Record<string, unknown>,
  ) =>
    apiSuccess(
      auth.user.role === 'kitchen_staff' ? withoutRevenue(data) : data,
      message,
      status,
      extraMeta,
    );

  try {
    const actualResult = await getLatestActualDate(supabase);

    if (actualResult.error) {
      return apiError(
        'INTERNAL_ERROR',
        'Gagal memeriksa tanggal penjualan aktual terakhir.',
        500,
      );
    }

    const latestActualDate = actualResult.date;

    // Jika seluruh data penjualan (daily_sales) kosong/telah dihapus,
    // halaman Proyeksi Demand harus ikut kosong (tidak menampilkan forecast lama atau data demo).
    if (!latestActualDate) {
      return respond(
        createEmptyForecast(days),
        'Belum ada data penjualan untuk menampilkan proyeksi permintaan.',
        200,
        {
          isFallback: false,
        },
      );
    }

    const { data: initialLatestRun, error: runError } = await supabase
      .from('forecast_runs')
      .select('id, generated_at, model_used, horizon_days')
      .order('generated_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    let latestRun = initialLatestRun;

    if (runError) {
      console.error(
        '[GET /api/forecasting] Run query error:',
        runError,
      );

      return apiError(
        'INTERNAL_ERROR',
        'Gagal mengambil riwayat proses forecasting.',
        500,
      );
    }

    const addOneDayIso = (isoDate: string): string => {
      const [y, m, d] = isoDate.split('-').map(Number);
      return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
    };

    const loadRowsForRun = async (run: {
      id: string;
      generated_at: string;
      model_used: string;
      horizon_days: number;
    }) => {
      const { data: forecastRows, error: rowsError } = await supabase
        .from('menu_forecasts')
        .select(
          'id, menu_id, target_date, predicted_quantity, lower_bound, upper_bound, estimated_revenue, menus!inner(id, name)',
        )
        .eq('run_id', run.id)
        .order('target_date', { ascending: true });

      if (rowsError) {
        return { rows: null, error: rowsError };
      }

      const rows = (forecastRows ?? []) as unknown as MenuForecastRow[];
      const isStaticJsonRun =
        String(run.model_used ?? '').trim() === 'SARIMAX_STATIC_DEMO';
      const jsonLookup = isStaticJsonRun
        ? await loadJsonForecastLookup()
        : new Map<string, DemoForecastRow[]>();

      const weeklyUpperByMenu = new Map<string, number>();
      const weeklyPredByMenu = new Map<string, number>();

      for (const row of rows) {
        weeklyUpperByMenu.set(
          row.menu_id,
          (weeklyUpperByMenu.get(row.menu_id) ?? 0) +
            (Number(row.upper_bound) || 0),
        );

        weeklyPredByMenu.set(
          row.menu_id,
          (weeklyPredByMenu.get(row.menu_id) ?? 0) +
            (Number(row.predicted_quantity) || 0),
        );
      }

      const groupedByDate = new Map<string, CompatibleMenuForecast[]>();

      for (const row of rows) {
        const menu = Array.isArray(row.menus) ? row.menus[0] : row.menus;
        if (!menu) continue;
        if (!isModeledSarimaxMenu(menu.name)) continue;

        const dateKey = row.target_date.slice(0, 10);
        if (latestActualDate && dateKey <= latestActualDate) {
          continue;
        }

        const predictedQuantity = Number(row.predicted_quantity) || 0;
        const lowerBound = Number(row.lower_bound) || 0;
        const upperBound = Number(row.upper_bound) || 0;
        const weeklyUpper = weeklyUpperByMenu.get(row.menu_id) ?? upperBound;
        const weeklyPred =
          weeklyPredByMenu.get(row.menu_id) ?? predictedQuantity;

        const jsonRowsForMenu = isStaticJsonRun
          ? jsonLookup.get(menu.name.trim().toLowerCase())
          : undefined;
        const forecastDow = new Date(`${dateKey}T00:00:00Z`).getUTCDay();
        const matchedJsonRow =
          jsonRowsForMenu?.find((r) => r.date?.slice(0, 10) === dateKey) ??
          jsonRowsForMenu?.find((r) => {
            const d = String(r.date ?? '').slice(0, 10);
            return (
              /^\d{4}-\d{2}-\d{2}$/.test(d) &&
              new Date(`${d}T00:00:00Z`).getUTCDay() === forecastDow
            );
          }) ??
          jsonRowsForMenu?.[0];

        const item: CompatibleMenuForecast = {
          menuId: row.menu_id,
          menuName: menu.name,
          predictedQuantity,
          lowerBound,
          upperBound,
          estimatedRevenue: Number(row.estimated_revenue) || 0,
          p80DailyShare: matchedJsonRow
            ? toNumber(matchedJsonRow.p80_daily_share) || predictedQuantity
            : predictedQuantity,
          p90DailyShare: matchedJsonRow
            ? toNumber(matchedJsonRow.p90_daily_share) || upperBound
            : upperBound,
          weeklyP80Ceil: matchedJsonRow
            ? toNumber(matchedJsonRow.weekly_p80_ceil) || Math.ceil(weeklyPred)
            : Math.ceil(weeklyPred),
          weeklyP90Ceil: matchedJsonRow
            ? toNumber(matchedJsonRow.weekly_p90_ceil) || Math.ceil(weeklyUpper)
            : Math.ceil(weeklyUpper),
          isInactive: matchedJsonRow
            ? isInactiveRow(matchedJsonRow.is_inactive)
            : weeklyPred <= 0,
          modelUsed: matchedJsonRow?.model_used?.trim() || run.model_used,
        };

        const existing = groupedByDate.get(dateKey);
        if (existing) {
          existing.push(item);
        } else {
          groupedByDate.set(dateKey, [item]);
        }
      }

      const forecasts: CompatibleDailyForecast[] = Array.from(
        groupedByDate.entries(),
      )
        .sort(([dateA], [dateB]) => dateA.localeCompare(dateB))
        .slice(0, days)
        .map(([date, items]) => ({
          date,
          items,
        }));

      return { rows: forecasts, error: null };
    };

    let forecasts: CompatibleDailyForecast[] = [];

    if (latestRun) {
      const initialLoad = await loadRowsForRun(latestRun);
      if (initialLoad.error) {
        console.error(
          '[GET /api/forecasting] Forecasts query error:',
          initialLoad.error,
        );
        return apiError(
          'INTERNAL_ERROR',
          'Gagal mengambil detail prediksi permintaan menu.',
          500,
        );
      }
      forecasts = initialLoad.rows ?? [];
    }

    // Auto-heal: jika belum ada forecast setelah tanggal penjualan aktual terakhir,
    // hitung otomatis secara dinamis dari histori daily_sales.
    if (forecasts.length === 0 && latestActualDate) {
      try {
        const nextTargetDate = addOneDayIso(latestActualDate);
        await runDailyProcessing(nextTargetDate, true);

        const { data: refreshedRun } = await supabase
          .from('forecast_runs')
          .select('id, generated_at, model_used, horizon_days')
          .order('generated_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (refreshedRun) {
          latestRun = refreshedRun;
          const refreshedLoad = await loadRowsForRun(refreshedRun);
          if (!refreshedLoad.error) {
            forecasts = refreshedLoad.rows ?? [];
          }
        }
      } catch (autoHealErr) {
        console.warn(
          '[GET /api/forecasting] Auto-heal forecasting gagal:',
          autoHealErr,
        );
      }
    }

    const loadDemoFallback = async () => {
      const { data: menuRows, error: menuError } = await supabase
        .from('menus')
        .select('name, price');

      if (menuError) {
        console.error(
          '[GET /api/forecasting] Menu price query error:',
          menuError,
        );

        return {
          data: null,
          error: true,
        };
      }

      const menuPrices = new Map<string, number>();
      const duplicateMenuIds = new Set<string>();

      for (const menu of menuRows ?? []) {
        const menuId = slugifyMenuId(menu.name);

        if (menuPrices.has(menuId)) {
          menuPrices.delete(menuId);
          duplicateMenuIds.add(menuId);
          continue;
        }

        if (duplicateMenuIds.has(menuId)) {
          continue;
        }

        menuPrices.set(
          menuId,
          Number(menu.price) || 0,
        );
      }

      return {
        data: await readDemoForecastingData(
          days,
          menuPrices,
          latestActualDate,
        ),
        error: false,
      };
    };

    if (!latestRun) {
      const demoResult = await loadDemoFallback();

      if (demoResult.error) {
        return apiError(
          'INTERNAL_ERROR',
          'Gagal mengambil harga menu untuk perhitungan estimasi pendapatan.',
          500,
        );
      }

      if (demoResult.data) {
        return respond(
          demoResult.data,
          'Data demo forecasting berhasil diambil.',
          200,
          {
            isFallback: true,
            fallbackReason:
              'Proses forecasting belum pernah dijalankan; menggunakan dataset demo yang tanggalnya masih berada setelah penjualan aktual terakhir.',
          },
        );
      }

      return respond(
        createEmptyForecast(days),
        'Data forecasting belum tersedia untuk periode setelah penjualan aktual terakhir.',
        200,
        {
          isFallback: true,
          fallbackReason:
            'Proses forecasting belum tersedia atau dataset demo sudah tidak relevan dengan tanggal penjualan aktual terakhir.',
        },
      );
    }

    if (forecasts.length === 0) {
      return respond(
        createEmptyForecast(
          days,
          latestRun.generated_at,
          latestRun.model_used,
        ),
        'Belum ada prediksi untuk periode setelah penjualan aktual terakhir.',
        200,
        {
          isFallback: true,
          fallbackReason:
            'Proses forecasting terakhir belum menghasilkan tanggal prediksi setelah transaksi aktual terakhir. Dataset demo lama tidak digunakan.',
        },
      );
    }

    const responseData: ForecastingData = {
      generatedAt: latestRun.generated_at,
      modelUsed: latestRun.model_used,
      periodDays: forecasts.length,
      forecasts,
      summary: computeForecastSummary(forecasts),
    };

    return respond(
      responseData,
      'Data forecasting berhasil diambil.',
      200,
      {
        isFallback: false,
      },
    );
  } catch (error) {
    console.error(
      '[GET /api/forecasting] Unexpected error:',
      error,
    );

    return apiError(
      'INTERNAL_ERROR',
      'Terjadi kesalahan server saat mengambil data forecasting.',
      500,
    );
  }
}
