import { NextRequest } from 'next/server';
import { apiError, apiSuccess, requireRole } from '@/lib/api-helpers';
import { recordActivity } from '@/lib/services/activity-log.service';
import { createAdminClient } from '@/lib/supabase/admin';

type RouteContext = {
  params: Promise<{ staffId: string }>;
};

export async function DELETE(
  _request: NextRequest,
  context: RouteContext,
) {
  const auth = await requireRole(['owner']);
  if (auth.error) return auth.error;

  const { staffId } = await context.params;
  if (!staffId?.trim()) {
    return apiError('BAD_REQUEST', 'ID staff tidak valid.', 400);
  }

  if (staffId === auth.user.id) {
    return apiError(
      'FORBIDDEN',
      'Tidak dapat menghapus akun yang sedang digunakan.',
      403,
    );
  }

  try {
    const admin = createAdminClient();

    const { data: target, error: findError } = await admin
      .from('profiles')
      .select('id, full_name, role')
      .eq('id', staffId)
      .maybeSingle();

    if (findError) {
      return apiError(
        'INTERNAL_ERROR',
        'Gagal memeriksa data akun staff.',
        500,
      );
    }

    if (!target) {
      return apiError('NOT_FOUND', 'Akun staff tidak ditemukan.', 404);
    }

    if (target.role !== 'kitchen_staff') {
      return apiError(
        'FORBIDDEN',
        'Hanya akun Kitchen Staff yang dapat dihapus dari halaman ini.',
        403,
      );
    }

    const { error: deleteAuthError } =
      await admin.auth.admin.deleteUser(staffId);

    if (deleteAuthError) {
      console.error(
        '[DELETE /api/staff/[staffId]] Auth delete error:',
        deleteAuthError,
      );
      return apiError(
        'INTERNAL_ERROR',
        `Gagal menghapus akun staff: ${deleteAuthError.message}`,
        500,
      );
    }

    const { error: deleteProfileError } = await admin
      .from('profiles')
      .delete()
      .eq('id', staffId);

    if (deleteProfileError) {
      console.error(
        '[DELETE /api/staff/[staffId]] Profile delete error:',
        deleteProfileError,
      );
      return apiError(
        'INTERNAL_ERROR',
        `Gagal menghapus profil staff: ${deleteProfileError.message}`,
        500,
      );
    }
    await recordActivity(auth.supabase, {
      actorId: auth.user.id,
      actorEmail: auth.user.email ?? null,
      actorRole: auth.user.role ?? null,
      action: 'staff_deleted',
      entityType: 'staff',
      description: 'Menghapus akun Kitchen Staff.',
    });


    return apiSuccess(
      { id: staffId, name: target.full_name },
      `Akun staff "${target.full_name}" berhasil dihapus secara permanen.`,
      200,
    );
  } catch (error) {
    console.error('[DELETE /api/staff/[staffId]] Error:', error);
    return apiError(
      'INTERNAL_ERROR',
      'Terjadi kesalahan saat menghapus akun staff.',
      500,
    );
  }
}
