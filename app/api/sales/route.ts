import { NextRequest } from 'next/server';
import { apiError, apiSuccess, requireRole } from '@/lib/api-helpers';
import type { MenuCategory, SaleItem, SalesData } from '@/lib/types';
import { validateSalesQuery } from '@/lib/validations/sales.schema';

type JoinedMenuRow = {
  id: string;
  name: string;
  category: MenuCategory;
};

type DailySaleQueryRow = {
  id: string;
  sale_date: string;
  menu_id: string;
  quantity: number;
  revenue: number;
  status: 'sale' | 'refund' | null;
  payment_method: string | null;
  sales_channel: string | null;
  visit_hour: number | null;
  menus: JoinedMenuRow | JoinedMenuRow[] | null;
};

export async function GET(request: NextRequest) {
  const auth = await requireRole(['owner']);

  if (auth.error) {
    return auth.error;
  }

  const { searchParams } = request.nextUrl;

  const validation = validateSalesQuery({
    startDate: searchParams.get('startDate') ?? undefined,
    endDate: searchParams.get('endDate') ?? undefined,
    category: searchParams.get('category') ?? undefined,
    page: searchParams.get('page') ?? undefined,
    limit: searchParams.get('limit') ?? undefined,
  });

  if (!validation.success) {
    const details = validation.error.issues.map((issue) => ({
      field: issue.path.join('.') || undefined,
      message: issue.message,
    }));

    return apiError(
      'VALIDATION_ERROR',
      'Parameter query penjualan tidak valid.',
      422,
      details,
    );
  }

  const { startDate, endDate, category, page, limit } = validation.data;

  try {
    const PAGE_SIZE = 1000;
    const rows: DailySaleQueryRow[] = [];
    let from = 0;

    while (true) {
      let query = auth.supabase
        .from('daily_sales')
        .select(
          'id, sale_date, menu_id, quantity, revenue, status, payment_method, sales_channel, visit_hour, menus!inner(id, name, category)',
        )
        .order('sale_date', { ascending: false })
        .order('created_at', { ascending: false })
        .order('id', { ascending: true })
        .range(from, from + PAGE_SIZE - 1);

      if (startDate) {
        query = query.gte('sale_date', startDate);
      }

      if (endDate) {
        query = query.lte('sale_date', endDate);
      }

      if (category) {
        query = query.eq('menus.category', category);
      }

      const { data, error } = await query;

      if (error) {
        console.error('[GET /api/sales] Query error:', error);
        return apiError(
          'INTERNAL_ERROR',
          'Gagal mengambil data penjualan dari database.',
          500,
        );
      }

      const batch = (data ?? []) as unknown as DailySaleQueryRow[];
      rows.push(...batch);

      if (batch.length < PAGE_SIZE) {
        break;
      }

      from += PAGE_SIZE;
    }

    let totalRevenue = 0;
    let totalPortions = 0;

    const allSales: SaleItem[] = [];

    for (const row of rows) {
      const menu = Array.isArray(row.menus) ? row.menus[0] : row.menus;
      if (!menu) continue;

      const quantity = Number(row.quantity) || 0;
      const revenue = Number(row.revenue) || 0;
      const isRefund = row.status === 'refund';

      // Jumlah porsi terjual hanya menghitung transaksi status 'sale';
      // total pendapatan bersih menghitung status 'sale' dikurangi 'refund'.
      if (!isRefund) {
        totalPortions += quantity;
        totalRevenue += revenue;
      } else {
        totalRevenue -= revenue;
      }

      const parsedVisitHour =
        row.visit_hour !== null && row.visit_hour !== undefined
          ? Number(row.visit_hour)
          : -1;
      const visitHour =
        Number.isInteger(parsedVisitHour) &&
        parsedVisitHour >= 0 &&
        parsedVisitHour <= 23
          ? String(parsedVisitHour).padStart(2, '0')
          : null;

      allSales.push({
        id: row.id,
        date: row.sale_date,
        menuId: row.menu_id,
        menuName: menu.name,
        category: menu.category,
        quantity: isRefund ? 0 : quantity,
        revenue: isRefund ? -revenue : revenue,
        refundQuantity: isRefund ? quantity : 0,
        paymentMethod: row.payment_method ?? null,
        salesChannel: row.sales_channel ?? null,
        visitHour,
      });
    }

    const menuTotals = new Map<string, { menuId: string; menuName: string; quantity: number }>();
    for (const item of allSales) {
      if (item.quantity <= 0) continue;
      const key = item.menuId || item.menuName;
      const existing = menuTotals.get(key);
      if (existing) {
        existing.quantity += item.quantity;
      } else {
        menuTotals.set(key, {
          menuId: item.menuId,
          menuName: item.menuName,
          quantity: item.quantity,
        });
      }
    }
    let topMenu: { menuId: string; menuName: string; quantity: number } | null = null;
    for (const entry of menuTotals.values()) {
      if (!topMenu || entry.quantity > topMenu.quantity) {
        topMenu = entry;
      }
    }

    const isPaginated = page !== undefined || limit !== undefined;
    const resolvedPage = page ?? 1;
    const resolvedLimit = limit ?? 20;

    const sales = isPaginated
      ? allSales.slice(
          (resolvedPage - 1) * resolvedLimit,
          resolvedPage * resolvedLimit,
        )
      : allSales;

    const responseData: SalesData = {
      summary: {
        totalRevenue,
        totalPortions,
        topMenu,
      },
      sales,
    };

    const extraMeta = isPaginated
      ? {
          page: resolvedPage,
          limit: resolvedLimit,
          totalItems: allSales.length,
          totalPages: Math.ceil(allSales.length / resolvedLimit),
        }
      : undefined;

    return apiSuccess(
      responseData,
      'Data penjualan berhasil diambil',
      200,
      extraMeta,
    );
  } catch (error) {
    console.error('[GET /api/sales] Unexpected error:', error);

    return apiError(
      'INTERNAL_ERROR',
      'Terjadi kesalahan server saat mengambil data penjualan.',
      500,
    );
  }
}
