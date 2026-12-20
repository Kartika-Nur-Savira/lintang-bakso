import { NextRequest } from 'next/server';
import { apiError, apiSuccess } from '@/lib/api-helpers';
import { recordActivity } from '@/lib/services/activity-log.service';
import { getCurrentUser } from '@/lib/services/auth.service';
import { createClient } from '@/lib/supabase/server';

export async function POST(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return apiError('UNAUTHORIZED', 'Sesi tidak valid atau belum login.', 401);
  }

  try {
    const body = (await request.json().catch(() => null)) as {
      currentPassword?: string;
      newPassword?: string;
    } | null;

    const currentPassword = body?.currentPassword ?? '';
    const newPassword = body?.newPassword ?? '';

    if (!currentPassword || newPassword.length < 8) {
      return apiError(
        'VALIDATION_ERROR',
        'Password saat ini wajib diisi dan password baru minimal 8 karakter.',
        400,
      );
    }

    const supabase = await createClient();

    if (user.email) {
      const { error: verifyError } = await supabase.auth.signInWithPassword({
        email: user.email,
        password: currentPassword,
      });

      if (verifyError) {
        return apiError(
          'INVALID_CREDENTIALS',
          'Password saat ini tidak sesuai.',
          401,
        );
      }
    }

    const { error: updateError } = await supabase.auth.updateUser({
      password: newPassword,
    });

    if (updateError) {
      return apiError(
        'UPDATE_PASSWORD_FAILED',
        updateError.message || 'Gagal memperbarui password akun.',
        400,
      );
    }

    await recordActivity(supabase, {
      actorId: user.id,
      actorEmail: user.email ?? null,
      actorRole: user.role ?? null,
      action: 'password_changed',
      entityType: 'account',
      description: 'Memperbarui password akun.',
    });

    return apiSuccess(null, 'Password akun berhasil diperbarui.', 200);
  } catch (err) {
    console.error('[POST /api/auth/change-password] INTERNAL_ERROR:', err);
    return apiError(
      'INTERNAL_ERROR',
      err instanceof Error ? err.message : 'Terjadi kesalahan server.',
      500,
    );
  }
}