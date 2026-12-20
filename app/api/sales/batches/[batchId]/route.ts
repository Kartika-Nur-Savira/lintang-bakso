import { NextRequest } from 'next/server';
import { apiError, apiSuccess, requireRole } from '@/lib/api-helpers';
import { recordActivity } from '@/lib/services/activity-log.service';
import type {
  MenuCategory,
  SalesUploadDetail,
  SalesUploadDetailRow,
  SalesUploadResult,
} from '@/lib/types';

type RouteContext = {
  params: Promise<{ batchId: string }>;
};

type UploadBatchRow = {
  id: string;
  uploaded_by: string | null;
  file_name: string;
  format: 'csv' | 'xlsx';
  total_rows: number;
  error_rows: number;
  uploaded_at: string;
  profiles:
    | { full_name: string }
    | { full_name: string }[]
    | null;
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

function mapBatch(row: UploadBatchRow): SalesUploadResult {
  const profile = Array.isArray(row.profiles)
    ? row.profiles[0]
    : row.profiles;

  return {
    batchId: row.id,
    fileName: row.file_name,
    format: row.format,
    totalRows: row.total_rows,
    errorRows: row.error_rows,
    processedRows: row.total_rows - row.error_rows,
    uploadedAt: row.uploaded_at,
    uploadedBy: profile?.full_name ?? 'Pengguna Terhapus',
  };
}

function mapSale(row: DailySalesRow): SalesUploadDetailRow {
  const menu = Array.isArray(row.menus) ? row.menus[0] : row.menus;

  return {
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
}

export async function GET(
  _request: NextRequest,
  context: RouteContext,
) {
  const auth = await requireRole(['owner']);

  if (auth.error) {
    return auth.error;
  }

  const { batchId } = await context.params;

  try {
    const { data: batch, error: batchError } = await auth.supabase
      .from('upload_batches')
      .select(
        'id, uploaded_by, file_name, format, total_rows, error_rows, uploaded_at, profiles:profiles!upload_batches_uploaded_by_fkey(full_name)',
      )
      .eq('id', batchId)
      .maybeSingle();

    if (batchError) {
      console.error(
        '[GET /api/sales/batches/[batchId]] Batch query error:',
        batchError,
      );
      return apiError(
        'INTERNAL_ERROR',
        'Gagal mengambil detail upload penjualan.',
        500,
      );
    }

    if (!batch) {
      return apiError(
        'NOT_FOUND',
        'Riwayat upload penjualan tidak ditemukan.',
        404,
      );
    }

    const { data: sales, error: salesError } = await auth.supabase
      .from('daily_sales')
      .select(
        'id, upload_id, menu_id, sale_date, quantity, revenue, status, refund_reason, menus!inner(name, category)',
      )
      .eq('upload_id', batchId)
      .order('sale_date', { ascending: true })
      .order('created_at', { ascending: true });

    if (salesError) {
      console.error(
        '[GET /api/sales/batches/[batchId]] Sales query error:',
        salesError,
      );
      return apiError(
        'INTERNAL_ERROR',
        'Gagal mengambil baris penjualan dari upload.',
        500,
      );
    }

    const detail: SalesUploadDetail = {
      batch: mapBatch(batch as unknown as UploadBatchRow),
      rows: ((sales ?? []) as unknown as DailySalesRow[]).map(mapSale),
    };

    return apiSuccess(
      detail,
      'Detail upload penjualan berhasil diambil',
      200,
    );
  } catch (error) {
    console.error(
      '[GET /api/sales/batches/[batchId]] Unexpected error:',
      error,
    );
    return apiError(
      'INTERNAL_ERROR',
      'Terjadi kesalahan server saat mengambil detail upload.',
      500,
    );
  }
}


export async function DELETE(
  _request: NextRequest,
  context: RouteContext,
) {
  const auth = await requireRole(['owner']);

  if (auth.error) {
    return auth.error;
  }

  const { batchId } = await context.params;

  if (!batchId?.trim()) {
    return apiError('BAD_REQUEST', 'Batch ID tidak valid.', 400);
  }

  try {
    const { data: existing, error: findError } = await auth.supabase
      .from('upload_batches')
      .select('id, file_name')
      .eq('id', batchId)
      .maybeSingle();

    if (findError) {
      return apiError(
        'INTERNAL_ERROR',
        'Gagal memeriksa riwayat upload penjualan.',
        500,
      );
    }

    if (!existing) {
      return apiError(
        'NOT_FOUND',
        'Dokumen riwayat upload tidak ditemukan.',
        404,
      );
    }

    const { error: deleteSalesError } = await auth.supabase
      .from('daily_sales')
      .delete()
      .eq('upload_id', batchId);

    if (deleteSalesError) {
      return apiError(
        'INTERNAL_ERROR',
        `Gagal menghapus transaksi pada dokumen: ${deleteSalesError.message}`,
        500,
      );
    }

    const { error: deleteBatchError } = await auth.supabase
      .from('upload_batches')
      .delete()
      .eq('id', batchId);

    if (deleteBatchError) {
      return apiError(
        'INTERNAL_ERROR',
        `Gagal menghapus dokumen riwayat upload: ${deleteBatchError.message}`,
        500,
      );
    }
    await recordActivity(auth.supabase, {
      actorId: auth.user.id,
      actorEmail: auth.user.email ?? null,
      actorRole: auth.user.role ?? null,
      action: 'sales_batch_deleted',
      entityType: 'sales',
      description: 'Menghapus batch data CSV penjualan.',
    });


    return apiSuccess(
      { batchId, fileName: existing.file_name },
      'Dokumen berhasil dihapus secara permanen.',
      200,
    );
  } catch (error) {
    console.error('[DELETE /api/sales/batches/[batchId]] Error:', error);
    return apiError(
      'INTERNAL_ERROR',
      'Terjadi kesalahan saat menghapus dokumen.',
      500,
    );
  }
}
