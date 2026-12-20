import { NextRequest } from 'next/server';
import { apiError, apiSuccess, requireRole } from '@/lib/api-helpers';
import { recordActivity } from '@/lib/services/activity-log.service';
import type {
  DailyInventoryInputResult,
  InventoryItem,
  StockStatusLevel,
} from '@/lib/types';
import {
  validateDailyInventory,
  validateInventoryQuery,
} from '@/lib/validations/inventory.schema';

function computeStockStatus(
  currentStock: number,
  minimumStock: number,
): StockStatusLevel {
  if (currentStock <= 0) {
    return 'habis';
  }
  if (currentStock < minimumStock) {
    return 'menipis';
  }
  return 'aman';
}

export async function GET(request: NextRequest) {
  const auth = await requireRole(['owner', 'kitchen_staff']);

  if (auth.error) {
    return auth.error;
  }

  const { searchParams } = request.nextUrl;

  const validation = validateInventoryQuery({
    category: searchParams.get('category') ?? undefined,
    status: searchParams.get('status') ?? undefined,
  });

  if (!validation.success) {
    const details = validation.error.issues.map((issue) => ({
      field: issue.path.join('.') || undefined,
      message: issue.message,
    }));

    return apiError(
      'VALIDATION_ERROR',
      'Parameter filter inventory tidak valid.',
      422,
      details,
    );
  }

  const { category, status } = validation.data;

  try {
    let ingredientsQuery = auth.supabase
      .from('ingredients')
      .select(
        'id, name, category, min_stock_gram, base_unit, purchase_unit, conversion_factor, estimated_price',
      )
      .order('name', { ascending: true });

    if (category) {
      ingredientsQuery = ingredientsQuery.eq('category', category);
    }

    const [ingredientsResult, inputsResult] = await Promise.all([
      ingredientsQuery,
      auth.supabase
        .from('daily_inventory_inputs')
        .select(
          'ingredient_id, physical_stock, stock_date, created_at, input_by, profiles:profiles!daily_inventory_inputs_input_by_fkey(full_name)',
        )
        .order('stock_date', { ascending: false })
        .order('created_at', { ascending: false }),
    ]);

    if (ingredientsResult.error) {
      console.error('[GET /api/inventory] Ingredients error:', ingredientsResult.error);
      return apiError(
        'INTERNAL_ERROR',
        'Gagal mengambil data master bahan baku.',
        500,
      );
    }

    if (inputsResult.error) {
      console.error('[GET /api/inventory] Inputs error:', inputsResult.error);
      return apiError(
        'INTERNAL_ERROR',
        'Gagal mengambil riwayat stok fisik bahan baku.',
        500,
      );
    }

    const latestStockByIngredient = new Map<
      string,
      {
        physical_stock: number;
        created_at: string;
        input_by: string | null;
        profiles:
          | { full_name: string }
          | { full_name: string }[]
          | null;
      }
    >();

    for (const input of inputsResult.data ?? []) {
      if (!latestStockByIngredient.has(input.ingredient_id)) {
        latestStockByIngredient.set(input.ingredient_id, {
          physical_stock: Number(input.physical_stock),
          created_at: input.created_at,
          input_by: input.input_by,
          profiles: input.profiles,
        });
      }
    }

    const items: InventoryItem[] = (ingredientsResult.data ?? [])
      .map((ingredient) => {
        const latest = latestStockByIngredient.get(ingredient.id);
        const currentStock = latest ? latest.physical_stock : 0;
        const minimumStock = Number(ingredient.min_stock_gram);
        const computedStatus = computeStockStatus(currentStock, minimumStock);

        return {
          id: ingredient.id,
          name: ingredient.name,
          category: ingredient.category ?? 'lainnya',
          currentStock,
          minimumStock,
          unitStock: ingredient.base_unit,
          unitPurchase: ingredient.purchase_unit,
          conversionFactor: Number(ingredient.conversion_factor),
          costPerUnitPurchase:
            ingredient.estimated_price !== null
              ? Number(ingredient.estimated_price)
              : null,
          status: computedStatus,
          lastUpdated: latest ? latest.created_at : null,
          inputBy: latest
            ? (Array.isArray(latest.profiles)
                ? latest.profiles[0]?.full_name
                : latest.profiles?.full_name) ?? 'Pengguna Terhapus'
            : undefined,
        };
      })
      .filter((item) => (status ? item.status === status : true));

    return apiSuccess(items, 'Data inventory berhasil diambil', 200, {
      isFallback: false,
    });
  } catch (error) {
    console.error('[GET /api/inventory] Unexpected error:', error);

    return apiError(
      'INTERNAL_ERROR',
      'Terjadi kesalahan server saat mengambil data inventory.',
      500,
    );
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireRole(['owner', 'kitchen_staff']);

  if (auth.error) {
    return auth.error;
  }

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

  const record = body as Record<string, unknown>;
  // Mendukung `date` (sesuai kontrak & FE) maupun `stockDate`.
  const rawDate =
    typeof record.date === 'string'
      ? record.date.trim()
      : typeof record.stockDate === 'string'
        ? record.stockDate.trim()
        : '';

  const validation = validateDailyInventory({
    date: rawDate,
    items: record.items,
  });

  if (!validation.success) {
    const details = validation.error.issues.map((issue) => ({
      field: issue.path.join('.') || undefined,
      message: issue.message,
    }));

    return apiError(
      'VALIDATION_ERROR',
      details[0]?.message ?? 'Data input stok fisik tidak valid.',
      422,
      details,
    );
  }

  // Deduplikasi item per ingredientId (mengambil nilai input terakhir).
  const dedupedMap = new Map<
    string,
    { ingredientId: string; physicalStock: number; notes?: string }
  >();
  for (const item of validation.data.items) {
    dedupedMap.set(item.ingredientId, item);
  }

  const dedupedItems = Array.from(dedupedMap.values());
  const ingredientIds = dedupedItems.map((item) => item.ingredientId);

  try {
    const { data: existingIngredients, error: ingredientsError } =
      await auth.supabase
        .from('ingredients')
        .select('id')
        .in('id', ingredientIds);

    if (ingredientsError) {
      console.error(
        '[POST /api/inventory] Ingredient lookup error:',
        ingredientsError,
      );
      return apiError(
        'INTERNAL_ERROR',
        'Gagal memverifikasi daftar bahan baku.',
        500,
      );
    }

    const foundIds = new Set(
      (existingIngredients ?? []).map((row) => row.id),
    );
    const missingIds = ingredientIds.filter((id) => !foundIds.has(id));

    if (missingIds.length > 0) {
      return apiError(
        'NOT_FOUND',
        'Sebagian ID bahan baku tidak ditemukan.',
        404,
        missingIds.map((id) => ({
          field: 'ingredientId',
          message: `Bahan baku dengan ID ${id} tidak ditemukan.`,
        })),
      );
    }

    const stockDate = validation.data.date;

    const { data: existingDailyInputs, error: existingInputsError } =
      await auth.supabase
        .from('daily_inventory_inputs')
        .select('id, ingredient_id')
        .eq('stock_date', stockDate)
        .in('ingredient_id', ingredientIds);

    if (existingInputsError) {
      console.error(
        '[POST /api/inventory] Existing inputs check error:',
        existingInputsError,
      );
      return apiError(
        'INTERNAL_ERROR',
        'Gagal memeriksa riwayat stok pada tanggal tersebut.',
        500,
      );
    }

    const existingRowByIngredient = new Map<string, string>();
    for (const row of existingDailyInputs ?? []) {
      if (!existingRowByIngredient.has(row.ingredient_id)) {
        existingRowByIngredient.set(row.ingredient_id, row.id);
      }
    }

    const rowsToInsert: Array<{
      ingredient_id: string;
      physical_stock: number;
      notes: string | null;
      stock_date: string;
      input_by: string;
    }> = [];

    for (const item of dedupedItems) {
      const existingRowId = existingRowByIngredient.get(item.ingredientId);

      if (existingRowId) {
        const { error: updateError } = await auth.supabase
          .from('daily_inventory_inputs')
          .update({
            physical_stock: item.physicalStock,
            notes: item.notes ?? null,
            input_by: auth.user.id,
          })
          .eq('id', existingRowId);

        if (updateError) {
          console.error('[POST /api/inventory] Update error:', updateError);
          return apiError(
            'INTERNAL_ERROR',
            'Gagal memperbarui data stok fisik harian.',
            500,
          );
        }
      } else {
        rowsToInsert.push({
          ingredient_id: item.ingredientId,
          physical_stock: item.physicalStock,
          notes: item.notes ?? null,
          stock_date: stockDate,
          input_by: auth.user.id,
        });
      }
    }

    if (rowsToInsert.length > 0) {
      const { error: insertError } = await auth.supabase
        .from('daily_inventory_inputs')
        .insert(rowsToInsert);

      if (insertError) {
        console.error('[POST /api/inventory] Insert error:', insertError);
        return apiError(
          'INTERNAL_ERROR',
          'Gagal menyimpan input stok fisik ke database.',
          500,
        );
      }
    }

    await recordActivity(auth.supabase, {
      actorId: auth.user.id,
      actorEmail: auth.user.email ?? null,
      actorRole: auth.user.role ?? null,
      action: 'inventory_stock_added',
      entityType: 'inventory',
            description: `Input/penambahan stok bahan baku (${dedupedItems.length} item) pada ${stockDate}.`,
    });

    const result: DailyInventoryInputResult = {
      recordedDate: stockDate,
      totalItemsUpdated: dedupedItems.length,
    };

    return apiSuccess(result, 'Input stok berhasil disimpan', 201);
  } catch (error) {
    console.error('[POST /api/inventory] Unexpected error:', error);

    return apiError(
      'INTERNAL_ERROR',
      'Terjadi kesalahan server saat menyimpan input stok fisik.',
      500,
    );
  }
}


