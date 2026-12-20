import { NextRequest } from 'next/server';
import { apiError, apiSuccess, requireRole } from '@/lib/api-helpers';
import { recordActivity } from '@/lib/services/activity-log.service';

export async function POST(request: NextRequest) {
  const auth = await requireRole(['owner', 'kitchen_staff']);

  if (auth.error) {
    return auth.error;
  }

  let purchaseDate: string | null = null;
  try {
    const body = await request.json().catch(() => null);
    if (body && typeof body.date === 'string' && body.date.trim()) {
      purchaseDate = body.date.trim().slice(0, 10);
    }
  } catch {
    // Opsional: jika body kosong, selesaikan daftar aktif terbaru
  }

  try {
    let listQuery = auth.supabase
      .from('purchase_lists')
      .select('id, purchase_date, status')
      .neq('status', 'completed')
      .order('purchase_date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(1);

    if (purchaseDate) {
      listQuery = listQuery.eq('purchase_date', purchaseDate);
    }

    const { data: targetList, error: findError } =
      await listQuery.maybeSingle();

    if (findError) {
      return apiError(
        'INTERNAL_ERROR',
        'Gagal mencari daftar belanja aktif.',
        500,
      );
    }

    if (!targetList) {
      return apiError(
        'NOT_FOUND',
        'Tidak ada daftar belanja aktif untuk diselesaikan.',
        404,
      );
    }

    const { error: updateItemsError } = await auth.supabase
      .from('purchase_list_items')
      .update({ is_bought: true })
      .eq('list_id', targetList.id);

    if (updateItemsError) {
      return apiError(
        'INTERNAL_ERROR',
        `Gagal menandai seluruh item selesai: ${updateItemsError.message}`,
        500,
      );
    }

    const { error: updateListError } = await auth.supabase
      .from('purchase_lists')
      .update({ status: 'completed' })
      .eq('id', targetList.id);

    if (updateListError) {
      return apiError(
        'INTERNAL_ERROR',
        `Gagal menyelesaikan daftar belanja: ${updateListError.message}`,
        500,
      );
    }
    await recordActivity(auth.supabase, {
      actorId: auth.user.id,
      actorEmail: auth.user.email ?? null,
      actorRole: auth.user.role ?? null,
      action: 'shopping_completed',
      entityType: 'smart_shopping',
      description: 'Menyelesaikan daftar Smart Belanja dan memindahkan riwayat belanja.',
    });

    return apiSuccess(
      {
        id: targetList.id,
        purchaseDate: targetList.purchase_date,
        status: 'completed',
      },
      'Daftar belanja telah diselesaikan dan dipindahkan ke Riwayat Belanja.',
      200,
    );
  } catch (error) {
    console.error('[POST /api/shopping/complete] Error:', error);
    return apiError(
      'INTERNAL_ERROR',
      'Terjadi kesalahan saat menyelesaikan daftar belanja.',
      500,
    );
  }
}
