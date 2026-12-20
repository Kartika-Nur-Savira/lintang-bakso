import { NextRequest } from 'next/server';
import { apiError, apiSuccess, requireRole } from '@/lib/api-helpers';
import { recordActivity } from '@/lib/services/activity-log.service';
import type {
  MenuCategory,
  SalesUploadDetailRow,
  SalesUploadRowUpdate,
} from '@/lib/types';

type RouteContext = {
  params: Promise<{ batchId: string; rowId: string }>;
};

type DailySalesRow = {
  id: string;
  upload_id: string;
  menu_id: string;
  sale_date: string;
  quantity: number;
  revenue: number;
  status: 'sale' | 'refund';
  refund_reason: string | null;
  menus:
    | { name: string; category: MenuCategory | null }
    | { name: string; category: MenuCategory | null }[]
    | null;
};

function validatePayload(
  payload: unknown,
): payload is SalesUploadRowUpdate {
  if (!payload || typeof payload !== 'object') return false;

  const value = payload as Record<string, unknown>;
  const datePattern = /^\d{4}-\d{2}-\d{2}$/;

  return (
    typeof value.saleDate === 'string' &&
    datePattern.test(value.saleDate) &&
    typeof value.quantity === 'number' &&
    Number.isFinite(value.quantity) &&
    value.quantity >= 0 &&
    typeof value.revenue === 'number' &&
    Number.isFinite(value.revenue) &&
    value.revenue >= 0 &&
    (value.status === 'sale' || value.status === 'refund') &&
    (value.refundReason === undefined ||
      value.refundReason === null ||
      typeof value.refundReason === 'string')
  );
}

export async function PATCH(
  request: NextRequest,
  context: RouteContext,
) {
  const auth = await requireRole(['owner']);

  if (auth.error) {
    return auth.error;
  }

  const { batchId, rowId } = await context.params;

  let payload: unknown;

  try {
    payload = await request.json();
  } catch {
    return apiError(
      'BAD_REQUEST',
      'Payload perubahan penjualan harus JSON.',
      400,
    );
  }

  if (!validatePayload(payload)) {
    return apiError(
      'VALIDATION_ERROR',
      'Data perubahan penjualan tidak valid.',
      422,
    );
  }

  try {
    const { data: existing, error: existingError } = await auth.supabase
      .from('daily_sales')
      .select('id')
      .eq('id', rowId)
      .eq('upload_id', batchId)
      .maybeSingle();

    if (existingError) {
      console.error(
        '[PATCH /api/sales/batches/[batchId]/[rowId]] Existing query error:',
        existingError,
      );
      return apiError(
        'INTERNAL_ERROR',
        'Gagal memeriksa baris penjualan.',
        500,
      );
    }

    if (!existing) {
      return apiError(
        'NOT_FOUND',
        'Baris penjualan tidak ditemukan pada upload tersebut.',
        404,
      );
    }

    const { data, error } = await auth.supabase
      .from('daily_sales')
      .update({
        sale_date: payload.saleDate,
        quantity: payload.quantity,
        revenue: payload.revenue,
        status: payload.status,
        refund_reason: payload.refundReason ?? null,
      })
      .eq('id', rowId)
      .eq('upload_id', batchId)
      .select(
        'id, upload_id, menu_id, sale_date, quantity, revenue, status, refund_reason, menus!inner(name, category)',
      )
      .maybeSingle();

    if (error) {
      console.error(
        '[PATCH /api/sales/batches/[batchId]/[rowId]] Update error:',
        error,
      );
      return apiError(
        'INTERNAL_ERROR',
        'Gagal menyimpan perubahan penjualan.',
        500,
      );
    }

    if (!data) {
      return apiError(
        'NOT_FOUND',
        'Baris penjualan tidak ditemukan.',
        404,
      );
    }

    const row = data as unknown as DailySalesRow;
    const menu = Array.isArray(row.menus) ? row.menus[0] : row.menus;
    const updated: SalesUploadDetailRow = {
      id: row.id,
      batchId: row.upload_id,
      menuId: row.menu_id,
      menuName: menu?.name ?? 'Menu tidak tersedia',
      category: menu?.category ?? 'bakso',
      saleDate: row.sale_date,
      quantity: Number(row.quantity) || 0,
      revenue: Number(row.revenue) || 0,
      status: row.status,
      refundReason: row.refund_reason,
    };
    await recordActivity(auth.supabase, {
      actorId: auth.user.id,
      actorEmail: auth.user.email ?? null,
      actorRole: auth.user.role ?? null,
      action: 'sales_row_updated',
      entityType: 'sales',
      description: 'Mengubah baris data CSV penjualan.',
    });


    return apiSuccess(
      updated,
      'Baris penjualan berhasil diperbarui',
      200,
    );
  } catch (error) {
    console.error(
      '[PATCH /api/sales/batches/[batchId]/[rowId]] Unexpected error:',
      error,
    );
    return apiError(
      'INTERNAL_ERROR',
      'Terjadi kesalahan server saat menyimpan perubahan.',
      500,
    );
  }
}
