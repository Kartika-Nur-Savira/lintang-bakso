import { NextRequest } from 'next/server';
import { apiError, apiSuccess, requireRole } from '@/lib/api-helpers';
import { recordActivity } from '@/lib/services/activity-log.service';
import type {
  BomMenuSource,
  PurchaseUnit,
  ShoppingItemDetail,
  ShoppingItemUpdateResult,
} from '@/lib/types';
import {
  validateShoppingItemId,
  validateShoppingUpdate,
} from '@/lib/validations/shopping.schema';

type RouteContext = {
  params: Promise<{ id: string }>;
};

type JoinedIngredient = {
  id: string;
  name: string;
  purchase_unit: PurchaseUnit;
};

type JoinedPurchaseList = {
  id: string;
  purchase_date: string;
  run_id?: string | null;
};

type ShoppingItemDetailRow = {
  id: string;
  list_id: string;
  ingredient_id: string;
  gross_requirement: number;
  remaining_stock: number;
  net_requirement: number;
  purchase_quantity: number;
  purchase_unit: string;
  is_bought: boolean;
  ingredients: JoinedIngredient | JoinedIngredient[] | null;
  purchase_lists: JoinedPurchaseList | JoinedPurchaseList[] | null;
};

type ForecastMenuSourceRow = {
  menu_id: string;
  predicted_quantity: number;
  menus: { id: string; name: string } | { id: string; name: string }[] | null;
};

export async function GET(
  _request: NextRequest,
  context: RouteContext,
) {
  const auth = await requireRole(['owner', 'kitchen_staff']);

  if (auth.error) {
    return auth.error;
  }

  const { id } = await context.params;
  const idValidation = validateShoppingItemId(id);

  if (!idValidation.success) {
    const details = idValidation.error.issues.map((issue) => ({
      field: 'id',
      message: issue.message,
    }));

    return apiError(
      'VALIDATION_ERROR',
      'ID item belanja tidak valid.',
      422,
      details,
    );
  }

  const itemId = idValidation.data;

  try {
    const { data, error } = await auth.supabase
      .from('purchase_list_items')
      .select(
        'id, list_id, ingredient_id, gross_requirement, remaining_stock, net_requirement, purchase_quantity, purchase_unit, is_bought, ingredients!inner(id, name, purchase_unit), purchase_lists!inner(*)',
      )
      .eq('id', itemId)
      .maybeSingle();

    if (error) {
      console.error('[GET /api/shopping/[id]] Item query error:', error);
      return apiError(
        'INTERNAL_ERROR',
        'Gagal mengambil detail item belanja.',
        500,
      );
    }

    if (!data) {
      return apiError(
        'NOT_FOUND',
        'Item daftar belanja tidak ditemukan.',
        404,
      );
    }

    const row = data as unknown as ShoppingItemDetailRow;
    const ingredient = Array.isArray(row.ingredients)
      ? row.ingredients[0]
      : row.ingredients;
    const purchaseList = Array.isArray(row.purchase_lists)
      ? row.purchase_lists[0]
      : row.purchase_lists;

    // Tentukan run_id dari purchase_lists jika ada, atau dari forecast_runs terbaru.
    let runId = purchaseList?.run_id ?? null;

    if (!runId) {
      const { data: latestRun, error: runError } = await auth.supabase
        .from('forecast_runs')
        .select('id')
        .order('generated_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (runError) {
        console.error('[GET /api/shopping/[id]] Run query error:', runError);
        return apiError(
          'INTERNAL_ERROR',
          'Gagal mengambil referensi hasil forecasting.',
          500,
        );
      }

      runId = latestRun?.id ?? null;
    }

    const { data: recipeItems, error: recipeError } = await auth.supabase
      .from('recipe_items')
      .select('menu_id, quantity_per_portion')
      .eq('ingredient_id', row.ingredient_id);

    if (recipeError) {
      console.error('[GET /api/shopping/[id]] Recipe query error:', recipeError);
      return apiError(
        'INTERNAL_ERROR',
        'Gagal mengambil komposisi resep bahan baku.',
        500,
      );
    }

    const quantityPerPortionByMenu = new Map<string, number>();
    for (const recipe of recipeItems ?? []) {
      quantityPerPortionByMenu.set(
        recipe.menu_id,
        Number(recipe.quantity_per_portion) || 0,
      );
    }

    const menuSources: BomMenuSource[] = [];
    const recipeMenuIds = Array.from(quantityPerPortionByMenu.keys());

    if (runId && purchaseList?.purchase_date && recipeMenuIds.length > 0) {
      const { data: forecasts, error: forecastError } = await auth.supabase
        .from('menu_forecasts')
        .select('menu_id, predicted_quantity, menus!inner(id, name)')
        .eq('run_id', runId)
        .eq('target_date', purchaseList.purchase_date)
        .in('menu_id', recipeMenuIds);

      if (forecastError) {
        console.error(
          '[GET /api/shopping/[id]] Forecast query error:',
          forecastError,
        );
        return apiError(
          'INTERNAL_ERROR',
          'Gagal mengambil rincian proyeksi menu untuk BOM.',
          500,
        );
      }

      const forecastRows = (forecasts ?? []) as unknown as ForecastMenuSourceRow[];

      for (const forecast of forecastRows) {
        const menu = Array.isArray(forecast.menus)
          ? forecast.menus[0]
          : forecast.menus;
        const quantityPerPortion =
          quantityPerPortionByMenu.get(forecast.menu_id) ?? 0;
        const predictedQuantity = Number(forecast.predicted_quantity) || 0;

        if (!menu || quantityPerPortion <= 0) continue;

        menuSources.push({
          menuName: menu.name,
          predictedQuantity,
          quantityPerPortion,
          totalRequirement: Number(
            (predictedQuantity * quantityPerPortion).toFixed(2),
          ),
        });
      }

      menuSources.sort((a, b) => b.totalRequirement - a.totalRequirement);
    }

    const detail: ShoppingItemDetail = {
      id: row.id,
      ingredientName: ingredient?.name ?? 'Bahan Baku',
      grossRequirement: Number(row.gross_requirement) || 0,
      remainingStock: Number(row.remaining_stock) || 0,
      netRequirement: Number(row.net_requirement) || 0,
      purchaseQuantity: Number(row.purchase_quantity) || 0,
      purchaseUnit: (row.purchase_unit ||
        ingredient?.purchase_unit ||
        'kg') as PurchaseUnit,
      isPurchased: Boolean(row.is_bought),
      bomCalculationDetails: {
        menuSources,
      },
    };

    return apiSuccess(detail, 'Detail item berhasil diambil', 200);
  } catch (error) {
    console.error('[GET /api/shopping/[id]] Unexpected error:', error);

    return apiError(
      'INTERNAL_ERROR',
      'Terjadi kesalahan server saat mengambil detail item belanja.',
      500,
    );
  }
}

export async function PATCH(
  request: NextRequest,
  context: RouteContext,
) {
  const auth = await requireRole(['owner', 'kitchen_staff']);

  if (auth.error) {
    return auth.error;
  }

  const { id } = await context.params;
  const itemIdInput = id.startsWith('emergency-')
    ? id.slice('emergency-'.length)
    : id;
  const idValidation = validateShoppingItemId(itemIdInput);

  if (!idValidation.success) {
    const details = idValidation.error.issues.map((issue) => ({
      field: 'id',
      message: issue.message,
    }));

    return apiError(
      'VALIDATION_ERROR',
      'ID item belanja tidak valid.',
      422,
      details,
    );
  }

  const itemId = idValidation.data;

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return apiError(
      'BAD_REQUEST',
      'Request body harus berupa JSON yang valid.',
      400,
    );
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return apiError(
      'BAD_REQUEST',
      'Request body harus berupa objek JSON.',
      400,
    );
  }

  const bodyValidation = validateShoppingUpdate(body);

  if (!bodyValidation.success) {
    const details = bodyValidation.error.issues.map((issue) => ({
      field: issue.path.join('.') || undefined,
      message: issue.message,
    }));

    return apiError(
      'VALIDATION_ERROR',
      details[0]?.message ?? 'Data status pembelian tidak valid.',
      422,
      details,
    );
  }

  const { isPurchased } = bodyValidation.data;

  try {
    const { data: existingItem, error: existingError } = await auth.supabase
      .from('purchase_list_items')
      .select('id, list_id')
      .eq('id', itemId)
      .maybeSingle();

    if (existingError) {
      console.error(
        '[PATCH /api/shopping/[id]] Lookup error:',
        existingError,
      );
      return apiError(
        'INTERNAL_ERROR',
        'Gagal memeriksa item daftar belanja.',
        500,
      );
    }

    if (!existingItem) {
      return apiError(
        'NOT_FOUND',
        'Item daftar belanja tidak ditemukan.',
        404,
      );
    }

    const { error: updateItemError } = await auth.supabase
      .from('purchase_list_items')
      .update({ is_bought: isPurchased })
      .eq('id', itemId);

    if (updateItemError) {
      console.error(
        '[PATCH /api/shopping/[id]] Item update error:',
        updateItemError,
      );
      return apiError(
        'INTERNAL_ERROR',
        'Gagal memperbarui status pembelian item.',
        500,
      );
    }

    const { data: siblingItems, error: siblingError } = await auth.supabase
      .from('purchase_list_items')
      .select('is_bought')
      .eq('list_id', existingItem.list_id);

    if (siblingError) {
      console.error(
        '[PATCH /api/shopping/[id]] Sibling items query error:',
        siblingError,
      );
      return apiError(
        'INTERNAL_ERROR',
        'Gagal memeriksa status seluruh item daftar belanja.',
        500,
      );
    }

    const listItems = siblingItems ?? [];
    const anyBought = listItems.some((item) => Boolean(item.is_bought));

    // Jangan otomatis mengubah status menjadi 'completed' saat centang satu per satu;
    // 'completed' hanya ditetapkan saat pengguna klik tombol "Tandai Semua Selesai".
    const parentStatus = anyBought ? 'in_progress' : 'draft';

    const { error: updateListError } = await auth.supabase
      .from('purchase_lists')
      .update({ status: parentStatus })
      .eq('id', existingItem.list_id);

    if (updateListError) {
      console.error(
        '[PATCH /api/shopping/[id]] Parent list status update error:',
        updateListError,
      );
      return apiError(
        'INTERNAL_ERROR',
        'Gagal memperbarui status daftar belanja.',
        500,
      );
    }

    const result: ShoppingItemUpdateResult = {
      id: itemId,
      isPurchased,
    };
    await recordActivity(auth.supabase, {
      actorId: auth.user.id,
      actorEmail: auth.user.email ?? null,
      actorRole: auth.user.role ?? null,
      action: 'shopping_item_updated',
      entityType: 'smart_shopping',
      description: 'Memperbarui status/item pada Smart Belanja.',
    });


    return apiSuccess(result, 'Status pembelian berhasil diperbarui', 200);
  } catch (error) {
    console.error('[PATCH /api/shopping/[id]] Unexpected error:', error);

    return apiError(
      'INTERNAL_ERROR',
      'Terjadi kesalahan server saat memperbarui status pembelian.',
      500,
    );
  }
}
