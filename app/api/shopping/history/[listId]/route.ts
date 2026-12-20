import { NextRequest } from 'next/server';
import { apiError, apiSuccess, requireRole } from '@/lib/api-helpers';
import { recordActivity } from '@/lib/services/activity-log.service';

type RouteContext = {
  params: Promise<{ listId: string }>;
};

export async function DELETE(
  _request: NextRequest,
  context: RouteContext,
) {
  const auth = await requireRole(['owner', 'kitchen_staff']);

  if (auth.error) {
    return auth.error;
  }

  const { listId } = await context.params;
  if (!listId?.trim()) {
    return apiError('BAD_REQUEST', 'ID riwayat belanja tidak valid.', 400);
  }

  try {
    const { data: existing, error: findError } = await auth.supabase
      .from('purchase_lists')
      .select('id, purchase_date')
      .eq('id', listId)
      .maybeSingle();

    if (findError) {
      return apiError(
        'INTERNAL_ERROR',
        'Gagal memeriksa data riwayat belanja.',
        500,
      );
    }

    if (!existing) {
      return apiError('NOT_FOUND', 'Riwayat belanja tidak ditemukan.', 404);
    }

    const { error: deleteItemsError } = await auth.supabase
      .from('purchase_list_items')
      .delete()
      .eq('list_id', listId);

    if (deleteItemsError) {
      return apiError(
        'INTERNAL_ERROR',
        `Gagal menghapus item riwayat belanja: ${deleteItemsError.message}`,
        500,
      );
    }

    const { error: deleteListError } = await auth.supabase
      .from('purchase_lists')
      .delete()
      .eq('id', listId);

    if (deleteListError) {
      return apiError(
        'INTERNAL_ERROR',
        `Gagal menghapus riwayat belanja: ${deleteListError.message}`,
        500,
      );
    }
    await recordActivity(auth.supabase, {
      actorId: auth.user.id,
      actorEmail: auth.user.email ?? null,
      actorRole: auth.user.role ?? null,
      action: 'shopping_history_deleted',
      entityType: 'smart_shopping',
      description: 'Menghapus riwayat daftar Smart Belanja.',
    });


    return apiSuccess(
      { id: existing.id, purchaseDate: existing.purchase_date },
      'Riwayat belanja berhasil dihapus secara permanen.',
      200,
    );
  } catch (error) {
    console.error('[DELETE /api/shopping/history/[listId]] Error:', error);
    return apiError(
      'INTERNAL_ERROR',
      'Terjadi kesalahan saat menghapus riwayat belanja.',
      500,
    );
  }
}
