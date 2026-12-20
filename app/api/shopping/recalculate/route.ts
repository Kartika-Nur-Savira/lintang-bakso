import { NextRequest } from 'next/server';
import { apiError, apiSuccess, requireRole } from '@/lib/api-helpers';
import { recordActivity } from '@/lib/services/activity-log.service';
import { isModeledSarimaxMenu } from '@/lib/constants';
import { clampForecastHorizon } from '@/lib/forecast-horizon';
import { generateShoppingListForDate } from '@/lib/services/purchasing.service';
import { createAdminClient } from '@/lib/supabase/admin';

type MenuForecastRow = {
  menu_id: string;
  target_date: string;
  predicted_quantity: number;
  menus: { id: string; name: string } | { id: string; name: string }[] | null;
};

export async function POST(request: NextRequest) {
  const auth = await requireRole(['owner', 'kitchen_staff']);

  if (auth.error) {
    return auth.error;
  }

  let requestedDays = 1;
  try {
    const body = await request.json().catch(() => null);
    if (body && typeof body === 'object' && 'horizonDays' in body) {
      requestedDays = clampForecastHorizon(
        (body as { horizonDays?: unknown }).horizonDays,
        1,
      );
    }
  } catch {
    requestedDays = 1;
  }

  const supabase = (() => {
    try {
      return createAdminClient();
    } catch {
      return auth.supabase;
    }
  })();

  try {
    // Jalankan 3 query awal secara paralel untuk menghemat waktu round-trip database.
    const [saleRes, runRes, activeListsRes] = await Promise.all([
      supabase
        .from('daily_sales')
        .select('sale_date')
        .eq('status', 'sale')
        .order('sale_date', { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from('forecast_runs')
        .select('id')
        .order('generated_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from('purchase_lists')
        .select('id')
        .neq('status', 'completed'),
    ]);

    if (saleRes.error) {
      return apiError(
        'INTERNAL_ERROR',
        'Gagal memeriksa histori penjualan terakhir.',
        500,
      );
    }

    const latestActualDate = saleRes.data?.sale_date
      ? String(saleRes.data.sale_date).slice(0, 10)
      : null;

    if (!latestActualDate) {
      return apiError(
        'NOT_FOUND',
        'Belum ada data penjualan untuk menghitung kebutuhan Smart Belanja.',
        404,
      );
    }

    const latestRun = runRes.data;
    if (runRes.error || !latestRun) {
      return apiError(
        'NOT_FOUND',
        'Belum ada hasil proyeksi permintaan untuk menghitung Smart Belanja.',
        404,
      );
    }

    const { data: forecastRows, error: forecastErr } = await supabase
      .from('menu_forecasts')
      .select('menu_id, target_date, predicted_quantity, menus!inner(id, name)')
      .eq('run_id', latestRun.id)
      .gt('target_date', latestActualDate)
      .order('target_date', { ascending: true });

    if (forecastErr) {
      return apiError(
        'INTERNAL_ERROR',
        `Gagal membaca data proyeksi permintaan: ${forecastErr.message}`,
        500,
      );
    }

    const rows = (forecastRows ?? []) as unknown as MenuForecastRow[];
    const uniqueDates = Array.from(
      new Set(rows.map((r) => r.target_date.slice(0, 10))),
    )
      .sort((a, b) => a.localeCompare(b))
      .slice(0, requestedDays);

    if (uniqueDates.length === 0) {
      return apiError(
        'NOT_FOUND',
        'Tanggal proyeksi belum tersedia untuk rentang hari yang dipilih.',
        404,
      );
    }

    const selectedDateSet = new Set(uniqueDates);
    const targetDate = uniqueDates[0];
    const predictedQtyByMenu = new Map<string, number>();

    for (const row of rows) {
      const dateKey = row.target_date.slice(0, 10);
      if (!selectedDateSet.has(dateKey)) continue;

      const menu = Array.isArray(row.menus) ? row.menus[0] : row.menus;
      if (!menu || !isModeledSarimaxMenu(menu.name)) continue;

      const qty = Math.max(0, Number(row.predicted_quantity) || 0);
      if (qty <= 0) continue;

      predictedQtyByMenu.set(
        row.menu_id,
        (predictedQtyByMenu.get(row.menu_id) ?? 0) + qty,
      );
    }

    if (predictedQtyByMenu.size === 0) {
      return apiError(
        'NOT_FOUND',
        'Tidak ada proyeksi permintaan menu pada rentang hari yang dipilih.',
        404,
      );
    }

    // Bersihkan daftar belanja aktif (belum 'completed') agar tidak menumpuk saat horizon diubah.
    // Riwayat belanja yang sudah 'completed' tetap utuh tidak tersentuh.
    const activeIds = (activeListsRes.data ?? []).map((list) => list.id);
    if (activeIds.length > 0) {
      await supabase
        .from('purchase_list_items')
        .delete()
        .in('list_id', activeIds);
      await supabase.from('purchase_lists').delete().in('id', activeIds);
    }

    const result = await generateShoppingListForDate({
      supabase,
      targetDate,
      runId: latestRun.id,
      predictedQtyByMenu,
    });
    await recordActivity(auth.supabase, {
      actorId: auth.user.id,
      actorEmail: auth.user.email ?? null,
      actorRole: auth.user.role ?? null,
      action: 'shopping_recalculated',
      entityType: 'smart_shopping',
      description: 'Menghitung ulang rekomendasi Smart Belanja.',
    });

    return apiSuccess(
      {
        ...result,
        targetDate,
        horizonDays: uniqueDates.length,
        endDate: uniqueDates[uniqueDates.length - 1],
        shoppingData: {
          date: targetDate,
          totalEstimatedCost: result.totalCost,
          isStockFallbackZero: result.isStockFallbackZero,
          items: result.items,
        },
      },
      `Smart Belanja berhasil diperbarui untuk kebutuhan ${uniqueDates.length} hari ke depan.`,
      200,
    );
  } catch (error) {
    console.error('[POST /api/shopping/recalculate] Error:', error);
    return apiError(
      'INTERNAL_ERROR',
      error instanceof Error
        ? error.message
        : 'Gagal menghitung ulang Smart Belanja.',
      500,
    );
  }
}
