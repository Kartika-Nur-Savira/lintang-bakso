import { NextRequest } from 'next/server';
import { apiError, apiSuccess } from '@/lib/api-helpers';
import { getCurrentUser } from '@/lib/services/auth.service';
import { createClient } from '@/lib/supabase/server';

interface ActivityLogRow {
  id: string;
  actor_id?: string | null;
  actor_email: string | null;
  actor_role: string | null;
  action: string;
  entity_type: string;
  description: string;
  created_at: string;
}

const STAFF_ALLOWED_ENTITIES = [
  'inventory',
  'stock',
  'smart_shopping',
  'shopping',
];

export async function GET(request: NextRequest) {
  const user = await getCurrentUser();

  if (!user) {
    return apiError(
      'UNAUTHORIZED',
      'Sesi tidak valid atau belum login. Silakan masuk terlebih dahulu.',
      401,
    );
  }

  const limitParam = Number(request.nextUrl.searchParams.get('limit') ?? '25');
  const limit = Number.isFinite(limitParam)
    ? Math.min(Math.max(Math.trunc(limitParam), 1), 100)
    : 25;

  const isOwner = user.role === 'owner';

  try {
    const supabase = await createClient();

    const db = supabase as unknown as {
      from: (table: 'activity_logs') => {
        select: (columns: string) => {
          eq: (column: string, value: string) => unknown;
          in: (column: string, values: string[]) => unknown;
          order: (
            column: string,
            options: { ascending: boolean },
          ) => {
            limit: (
              count: number,
            ) => Promise<{
              data: ActivityLogRow[] | null;
              error: { code?: string; message: string; details?: string } | null;
            }>;
          };
        };
      };
    };

    type ActivityQuery = {
      eq: (column: string, value: string) => ActivityQuery;
      in: (column: string, values: string[]) => ActivityQuery;
      order: (
        column: string,
        options: { ascending: boolean },
      ) => {
        limit: (
          count: number,
        ) => Promise<{
          data: ActivityLogRow[] | null;
          error: { code?: string; message: string; details?: string } | null;
        }>;
      };
    };

    let query = db
      .from('activity_logs')
      .select(
        'id, actor_id, actor_email, actor_role, action, entity_type, description, created_at',
      ) as unknown as ActivityQuery;

    if (!isOwner) {
      query = query
        .eq('actor_role', 'kitchen_staff')
        .eq('actor_id', user.id)
        .in('entity_type', STAFF_ALLOWED_ENTITIES);
    }

    const { data, error } = await query
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) {
      if (error.code === '42P01' || error.code === 'PGRST205') {
        return apiSuccess(
          [],
          'Tabel activity_logs belum tersedia di database',
          200,
        );
      }

      console.error('[GET /api/activity-logs] DB_ERROR:', error);
      return apiError(
        'DB_ERROR',
        error.message || 'Gagal memuat riwayat aktivitas dari database.',
        500,
      );
    }

    const rows = (data ?? []).filter((row) => {
      if (isOwner) return true;
      const roleMatch = row.actor_role === 'kitchen_staff';
      const ownerMatch =
        row.actor_id === user.id ||
        (!row.actor_id &&
          Boolean(user.email) &&
          row.actor_email?.toLowerCase() === user.email?.toLowerCase());
      const entityMatch = STAFF_ALLOWED_ENTITIES.includes(
        (row.entity_type ?? '').toLowerCase(),
      );
      return roleMatch && ownerMatch && entityMatch;
    });

    return apiSuccess(rows, 'Riwayat aktivitas berhasil diambil', 200);
  } catch (err) {
    console.error('[GET /api/activity-logs] INTERNAL_ERROR:', err);
    return apiError(
      'INTERNAL_ERROR',
      err instanceof Error ? err.message : 'Terjadi kesalahan server.',
      500,
    );
  }
}