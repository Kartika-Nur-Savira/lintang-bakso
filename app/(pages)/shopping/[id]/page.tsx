
'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import {
  ArrowLeft,
  AlertCircle,
  RefreshCw,
  ShoppingBasket,
} from 'lucide-react';

import type { ShoppingItemDetail } from '@/lib/types';
import { getShoppingItemDetailWithMeta } from '@/lib/services/shopping.service';
import type { } from '@/lib/api';
import IngredientDetail from '@/components/shopping/IngredientDetail';
import { shoppingPreviewDetails } from '@/lib/mocks/shopping-preview';

const isPreviewMode =
  process.env.NEXT_PUBLIC_SHOPPING_PREVIEW === 'true';

function ShoppingDetailContent() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const itemId = params.id;

  const [detail, setDetail] = useState<ShoppingItemDetail | null>(null);
  const [detailItemId, setDetailItemId] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');

  const hasCurrentDetail =
    detail !== null && detailItemId === itemId;

    const loadDetail = useCallback(
    async (signal?: AbortSignal) => {
      if (!itemId) {
        setErrorMessage('ID item belanja tidak ditemukan.');
        setIsLoading(false);
        return;
      }

      setIsLoading(true);
      setErrorMessage('');

      if (isPreviewMode) {
        const previewDetail = shoppingPreviewDetails[itemId];

        if (!previewDetail) {
          setErrorMessage('Data preview bahan baku tidak ditemukan.');
          setDetail(null);
          setDetailItemId('');
        } else {
          setDetail(previewDetail);
          setDetailItemId(itemId);
        }

        setIsLoading(false);
        return;
      }

      try {
        const response = await getShoppingItemDetailWithMeta(itemId, {
          signal,
        });

        if (signal?.aborted) return;

        setDetail(response.data);
        setDetailItemId(itemId);
      } catch (error) {
        if (signal?.aborted) return;

        setErrorMessage(
          error instanceof Error
            ? error.message
            : 'Gagal mengambil detail bahan baku.',
        );
      } finally {
        if (!signal?.aborted) {
          setIsLoading(false);
        }
      }
    },
    [itemId],
  );

  useEffect(() => {
    const controller = new AbortController();

    const timeoutId = window.setTimeout(() => {
      void loadDetail(controller.signal);
    }, 0);

    return () => {
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [loadDetail]);

  return (
    <main className="shopping-detail-page">
      <div className="shopping-detail-header">
        <button
          type="button"
          onClick={() => router.push('/shopping')}
          className="shopping-back-button"
        >
          <ArrowLeft size={18} />
          <span>Kembali ke Smart Belanja</span>
        </button>

        <div className="shopping-detail-heading">
          <div>
            <p className="shopping-detail-eyebrow">
              SMART PURCHASING
            </p>
            <h1>Detail Belanja</h1>
            <p>
              Informasi kebutuhan bahan baku dan sumber perhitungannya.
            </p>
          </div>
        </div>
      </div>


      {isLoading && !hasCurrentDetail && (
        <div className="shopping-detail-feedback">
          <RefreshCw size={22} className="animate-spin" />
          <p>Memuat detail bahan baku...</p>
        </div>
      )}

      {isLoading && hasCurrentDetail && (
        <div className="shopping-detail-feedback">
          <RefreshCw size={18} className="animate-spin" />
          <p>Memperbarui detail. Data sebelumnya tetap ditampilkan.</p>
        </div>
      )}

      {errorMessage && (
        <div className="shopping-detail-error" role="alert">
          <AlertCircle size={22} />
          <div>
            <h2>
              {hasCurrentDetail
                ? 'Gagal memperbarui detail'
                : 'Gagal memuat detail'}
            </h2>
            <p>{errorMessage}</p>

            {hasCurrentDetail && (
              <p>Data sebelumnya tetap ditampilkan.</p>
            )}

            <button
              type="button"
              onClick={() => void loadDetail()}
              disabled={isLoading}
            >
              <RefreshCw size={15} />
              {isLoading ? 'Memuat...' : 'Coba Lagi'}
            </button>
          </div>
        </div>
      )}

      {hasCurrentDetail && (
        <IngredientDetail data={detail} />
      )}

      {!isLoading && !errorMessage && !hasCurrentDetail && (
        <div className="shopping-detail-feedback">
          <ShoppingBasket size={28} />
          <h2>Detail Belum Tersedia</h2>
          <p>
            Data detail bahan baku belum tersedia untuk item ini.
          </p>
          <button
            type="button"
            onClick={() => void loadDetail()}
          >
            <RefreshCw size={15} />
            Muat Ulang
          </button>
        </div>
      )}
    </main>
  );
}

export default function ShoppingDetailPage() {
  return (
    <Suspense
      fallback={
        <main className="shopping-detail-page">
          <div className="shopping-detail-feedback">
            <RefreshCw size={22} className="animate-spin" />
            <p>Memuat halaman detail belanja...</p>
          </div>
        </main>
      }
    >
      <ShoppingDetailContent />
    </Suspense>
  );
}
