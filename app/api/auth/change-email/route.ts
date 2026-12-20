import { NextRequest } from 'next/server';
import { apiError, apiSuccess } from '@/lib/api-helpers';
import { recordActivity } from '@/lib/services/activity-log.service';
import { getCurrentUser } from '@/lib/services/auth.service';
import { createClient } from '@/lib/supabase/server';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return apiError('UNAUTHORIZED', 'Sesi tidak valid atau belum login.', 401);
  }

  try {
    const body = (await request.json().catch(() => null)) as {
      email?: string;
      password?: string;
    } | null;

    const nextEmail = body?.email?.trim().toLowerCase() ?? '';
    const currentPassword = body?.password ?? '';

    if (!EMAIL_PATTERN.test(nextEmail) || !currentPassword) {
      return apiError(
        'VALIDATION_ERROR',
        'Email baru yang valid dan password saat ini wajib diisi.',
        400,
      );
    }

    if (user.email && nextEmail === user.email.toLowerCase()) {
      return apiError(
        'VALIDATION_ERROR',
        'Email baru harus berbeda dari email saat ini.',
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
      return apiError('INVALID_CREDENTIALS',
          'Password saat ini tidak sesuai.',
          401,
        );
      }
    }

    const { error: updateError } = await supabase.auth.updateUser({
      email: nextEmail,
    });

    if (updateError) {
      return apiError('UPDATE_EMAIL_FAILED',
        updateError.message || 'Gagal memperbarui email akun.',
        400,
      );
    }

    await recordActivity(supabase, {
      actorId: user.id,
      actorEmail: user.email ?? null,
      actorRole: user.role ?? null,
      action: 'email_changed',
      entityType: 'account',
      description: `Mengajukan perubahan email akun ke ${nextEmail}.`,
    });

    return apiSuccess(
      { email: nextEmail },
      'Permintaan perubahan email berhasil diproses. Cek kotak masuk untuk konfirmasi.',
      200,
    );
  } catch (err) {
    console.error('[POST /api/auth/change-email] INTERNAL_ERROR:', err);
    return apiError(
      'INTERNAL_ERROR',
      err instanceof Error ? err.message : 'Terjadi kesalahan server.',
      500,
    );
  }
}