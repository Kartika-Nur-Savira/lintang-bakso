import { NextRequest } from 'next/server';
import { apiError, apiSuccess, requireRole } from '@/lib/api-helpers';
import { recordActivity } from '@/lib/services/activity-log.service';
import {
  processSalesUpload,
  UploadServiceError,
} from '@/lib/services/upload.service';
import { validateSalesUpload } from '@/lib/validations/sales.schema';

export async function POST(request: NextRequest) {
  const auth = await requireRole(['owner']);

  if (auth.error) {
    return auth.error;
  }

  let formData: FormData;

  try {
    formData = await request.formData();
  } catch {
    return apiError(
      'BAD_REQUEST',
      'Request harus menggunakan multipart/form-data.',
      400,
    );
  }

  const file = formData.get('file');
  const reportDate = formData.get('reportDate');

  const validation = validateSalesUpload({
    file,
    reportDate: typeof reportDate === 'string' ? reportDate.trim() : '',
  });

  if (!validation.success) {
    const details = validation.error.issues.map((issue) => ({
      field: issue.path.join('.') || undefined,
      message: issue.message,
    }));

    return apiError(
      'VALIDATION_ERROR',
      details[0]?.message ?? 'Data upload laporan APOS tidak valid.',
      422,
      details,
    );
  }

  try {
    const result = await processSalesUpload({
      supabase: auth.supabase,
      userId: auth.user.id,
      file: validation.data.file,
      reportDate: validation.data.reportDate,
    });
    await recordActivity(auth.supabase, {
      actorId: auth.user.id,
      actorEmail: auth.user.email ?? null,
      actorRole: auth.user.role ?? null,
      action: 'sales_csv_uploaded',
      entityType: 'sales',
      description: 'Mengunggah file CSV laporan penjualan APOS.',
    });

    return apiSuccess(result, 'Laporan APOS berhasil diproses', 200);
  } catch (error) {
    if (error instanceof UploadServiceError) {
      return apiError(error.code, error.message, error.status, error.details);
    }

    console.error('[POST /api/sales/upload] Unexpected error:', error);

    return apiError(
      'INTERNAL_ERROR',
      'Terjadi kesalahan server saat memproses file laporan APOS.',
      500,
    );
  }
}
