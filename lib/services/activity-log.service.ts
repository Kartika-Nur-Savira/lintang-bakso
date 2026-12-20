import type { SupabaseClient } from '@supabase/supabase-js';

export interface RecordActivityInput {
  actorId?: string | null;
  actorEmail?: string | null;
  actorRole?: string | null;
  action: string;
  entityType?: string;
  description: string;
}

interface ActivityLogInsertRow {
  actor_id: string | null;
  actor_email: string | null;
  actor_role: string | null;
  action: string;
  entity_type: string;
  description: string;
}

export async function recordActivity(
  supabase: SupabaseClient,
  input: RecordActivityInput,
): Promise<void> {
  try {
    const payload: ActivityLogInsertRow = {
      actor_id: input.actorId ?? null,
      actor_email: input.actorEmail ?? null,
      actor_role: input.actorRole ?? null,
      action: input.action,
      entity_type: input.entityType ?? 'inventory',
      description: input.description,
    };

    const db = supabase as unknown as {
      from: (table: 'activity_logs') => {
        insert: (
          rows: ActivityLogInsertRow,
        ) => Promise<{ error: { code?: string; message?: string } | null }>;
      };
    };

    const { error } = await db.from('activity_logs').insert(payload);

    if (error && error.code !== '42P01' && error.code !== 'PGRST205') {
      console.warn('[recordActivity] Gagal mencatat aktivitas:', error.message);
    }
  } catch (err) {
    console.warn('[recordActivity] Exception saat mencatat aktivitas:', err);
  }
}
