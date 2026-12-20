import { NextRequest } from 'next/server';
import { apiError, apiSuccess, requireRole } from '@/lib/api-helpers';
import { recordActivity } from '@/lib/services/activity-log.service';
import { createAdminClient } from '@/lib/supabase/admin';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function GET() {
  const auth = await requireRole(['owner']);
  if (auth.error) return auth.error;

  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from('profiles')
      .select('id, full_name, email, avatar_url, created_at')
      .eq('role', 'kitchen_staff')
      .order('created_at', { ascending: false });

    if (error) {
      return apiError(
        'INTERNAL_ERROR',
        `Gagal memuat daftar akun staff: ${error.message}`,
        500,
      );
    }

    const items = (data ?? []).map((row) => ({
      id: row.id,
      name: row.full_name,
      email: row.email ?? '',
      avatarUrl: row.avatar_url ?? null,
    }));

    return apiSuccess(items, 'Daftar akun staff berhasil dimuat.', 200);
  } catch (error) {
    console.error('[GET /api/staff] Error:', error);
    return apiError(
      'INTERNAL_ERROR',
      'Terjadi kesalahan saat mengambil daftar akun staff.',
      500,
    );
  }
}

const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const ALLOWED_AVATAR_MIME_TO_EXT = new Map<string, string>([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
]);

export async function POST(request: NextRequest) {
  const auth = await requireRole(['owner']);
  if (auth.error) return auth.error;

  const contentType = request.headers.get('content-type') ?? '';
  let name = '';
  let email = '';
  let password = '';
  let avatarFile: File | null = null;

  if (contentType.includes('multipart/form-data')) {
    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return apiError('BAD_REQUEST', 'Format FormData tidak valid.', 400);
    }

    const rawName = formData.get('name');
    const rawEmail = formData.get('email');
    const rawPassword = formData.get('password');
    const rawAvatar = formData.get('avatar');

    name = typeof rawName === 'string' ? rawName.trim() : '';
    email = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '';
    password = typeof rawPassword === 'string' ? rawPassword : '';

    if (rawAvatar instanceof File && rawAvatar.size > 0) {
      avatarFile = rawAvatar;
    }
  } else {
    let body: Record<string, unknown>;
    try {
      const parsed = await request.json();
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return apiError('BAD_REQUEST', 'Request body tidak valid.', 400);
      }
      body = parsed as Record<string, unknown>;
    } catch {
      return apiError('BAD_REQUEST', 'Format JSON tidak valid.', 400);
    }

    name = typeof body.name === 'string' ? body.name.trim() : '';
    email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    password = typeof body.password === 'string' ? body.password : '';
  }

  if (!name) {
    return apiError('VALIDATION_ERROR', 'Nama staff wajib diisi.', 422);
  }
  if (!EMAIL_PATTERN.test(email)) {
    return apiError('VALIDATION_ERROR', 'Format email staff tidak valid.', 422);
  }
  if (password.length < 8) {
    return apiError('VALIDATION_ERROR', 'Password minimal 8 karakter.', 422);
  }

  let avatarExt: string | null = null;
  if (avatarFile) {
    avatarExt = ALLOWED_AVATAR_MIME_TO_EXT.get(avatarFile.type) ?? null;
    if (!avatarExt) {
      return apiError('VALIDATION_ERROR', 'Foto harus berformat JPG, PNG, atau WebP.', 422);
    }
    if (avatarFile.size > MAX_AVATAR_BYTES) {
      return apiError('VALIDATION_ERROR', 'Ukuran foto maksimal 2 MB.', 422);
    }
  }

  try {
    const admin = createAdminClient();
    const { data: createdAuth, error: authError } =
      await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: {
          full_name: name,
          role: 'kitchen_staff',
        },
      });

    if (authError || !createdAuth?.user) {
      return apiError(
        'VALIDATION_ERROR',
        authError?.message || 'Gagal membuat akun Kitchen Staff.',
        422,
      );
    }

    const userId = createdAuth.user.id;
    let avatarUrl: string | null = null;
    let uploadedPath: string | null = null;

    if (avatarFile && avatarExt) {
      uploadedPath = `${userId}/avatar.${avatarExt}`;
      const buffer = Buffer.from(await avatarFile.arrayBuffer());

      const { error: uploadError } = await admin.storage
        .from('avatars')
        .upload(uploadedPath, buffer, {
          contentType: avatarFile.type,
          upsert: true,
        });

      if (uploadError) {
        await admin.auth.admin.deleteUser(userId);
        return apiError(
          'INTERNAL_ERROR',
          `Gagal mengunggah foto staff: ${uploadError.message}`,
          500,
        );
      }

      const { data: publicUrlData } = admin.storage
        .from('avatars')
        .getPublicUrl(uploadedPath);
      avatarUrl = `${publicUrlData.publicUrl}?t=${Date.now()}`;
    }

    const { error: profileError } = await admin.from('profiles').upsert(
      {
        id: userId,
        full_name: name,
        email,
        role: 'kitchen_staff',
        avatar_url: avatarUrl,
      },
      { onConflict: 'id' },
    );

    if (profileError) {
      if (uploadedPath) {
        await admin.storage.from('avatars').remove([uploadedPath]);
      }
      await admin.auth.admin.deleteUser(userId);
      return apiError(
        'INTERNAL_ERROR',
        `Gagal menyimpan profil staff: ${profileError.message}`,
        500,
      );
    }
    await recordActivity(auth.supabase, {
      actorId: auth.user.id,
      actorEmail: auth.user.email ?? null,
      actorRole: auth.user.role ?? null,
      action: 'staff_created',
      entityType: 'staff',
      description: 'Membuat akun Kitchen Staff baru.',
    });

    return apiSuccess(
      { id: userId, name, email, avatarUrl },
      'Akun Kitchen Staff berhasil dibuat.',
      201,
    );
  } catch (error) {
    console.error('[POST /api/staff] Error:', error);
    return apiError(
      'INTERNAL_ERROR',
      'Terjadi kesalahan server saat membuat akun staff.',
      500,
    );
  }
}