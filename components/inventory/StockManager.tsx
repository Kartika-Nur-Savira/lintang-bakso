'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ClipboardEdit,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  DailyInventoryInputPayload,
  InventoryItem,
} from '@/lib/types';
import {
  INGREDIENT_CATEGORIES,
  PURCHASE_UNITS,
  STOCK_UNITS,
} from '@/lib/constants';
import { submitDailyInventory } from '@/lib/services/inventory.service';

interface MenuOption {
  id: string;
  name: string;
}

interface StockManagerProps {
  ingredients: InventoryItem[];
  menuOptions?: MenuOption[];
  menuNamesByIngredient?: Record<string, string[]>;
  menuIdsByIngredient?: Record<string, string[]>;
  onSuccess?: () => void;
}

type StockStatusFilter = 'all' | 'aman' | 'dipersiapkan' | 'darurat';

const OPERATIONAL_STATUS_LABELS = {
  aman: 'Aman',
  dipersiapkan: 'Dipersiapkan',
  darurat: 'Darurat',
} as const;

function getOperationalStatus(
  ingredient: InventoryItem,
): 'aman' | 'dipersiapkan' | 'darurat' {
  return (
    ingredient.operationalStatus ??
    (ingredient.status === 'menipis'
      ? 'dipersiapkan'
      : ingredient.status === 'habis'
        ? 'darurat'
        : 'aman')
  );
}

export default function StockManager({
  ingredients,
  menuOptions = [],
  menuNamesByIngredient = {},
  menuIdsByIngredient = {},
  onSuccess,
}: StockManagerProps) {
  const [statusFilter, setStatusFilter] = useState<StockStatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [bannerMessage, setBannerMessage] = useState('');

  // Modal 1: Edit / Input Stok Fisik per Bahan Baku
  const [editTarget, setEditTarget] = useState<InventoryItem | null>(null);
  const [editDate, setEditDate] = useState('');
  const [editDelta, setEditDelta] = useState('');
  const [editMinStock, setEditMinStock] = useState('');
  const [editMenuIds, setEditMenuIds] = useState<string[]>([]);
  const [editMenuSearch, setEditMenuSearch] = useState('');
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [editError, setEditError] = useState('');

  // Modal 2: Tambah Bahan Baku Baru
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState('lainnya');
  const [newBaseUnit, setNewBaseUnit] = useState('gram');
  const [newPurchaseUnit, setNewPurchaseUnit] = useState('kg');
  const [newMinStock, setNewMinStock] = useState('');
  const [newInitialStock, setNewInitialStock] = useState('');
  const [selectedNewMenuIds, setSelectedNewMenuIds] = useState<string[]>([]);
  const [addMenuSearch, setAddMenuSearch] = useState('');
  const [isAddingIngredient, setIsAddingIngredient] = useState(false);
  const [addError, setAddError] = useState('');

  // Modal 3: Input Stok Massal (beberapa bahan sekaligus)
  const [isBulkModalOpen, setIsBulkModalOpen] = useState(false);
  const [bulkDate, setBulkDate] = useState('');
  const [bulkSearch, setBulkSearch] = useState('');
  const [bulkDeltas, setBulkDeltas] = useState<Record<string, string>>({});
  const [isSubmittingBulk, setIsSubmittingBulk] = useState(false);
  const [bulkError, setBulkError] = useState('');

  // Modal 4: Konfirmasi Hapus Bahan Baku
  const [deleteTarget, setDeleteTarget] = useState<InventoryItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  // Tutup modal dengan tombol Escape
  useEffect(() => {
    const anyModalOpen =
      Boolean(editTarget) ||
      isAddModalOpen ||
      isBulkModalOpen ||
      Boolean(deleteTarget);
    if (!anyModalOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (deleteTarget && !isDeleting) {
        setDeleteTarget(null);
      } else if (editTarget && !isSavingEdit) {
        setEditTarget(null);
      } else if (isAddModalOpen && !isAddingIngredient) {
        setIsAddModalOpen(false);
      } else if (isBulkModalOpen && !isSubmittingBulk) {
        setIsBulkModalOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    editTarget,
    isSavingEdit,
    isAddModalOpen,
    isAddingIngredient,
    isBulkModalOpen,
    isSubmittingBulk,
    deleteTarget,
    isDeleting,
  ]);

  const statusCounts = useMemo(() => {
    return ingredients.reduce(
      (acc, item) => {
        const status = getOperationalStatus(item);
        acc[status] += 1;
        return acc;
      },
      { aman: 0, dipersiapkan: 0, darurat: 0 },
    );
  }, [ingredients]);

  const filteredIngredients = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return ingredients.filter((ingredient) => {
      const status = getOperationalStatus(ingredient);
      if (statusFilter !== 'all' && status !== statusFilter) return false;
      if (!query) return true;

      const categoryLabel =
        INGREDIENT_CATEGORIES.find((cat) => cat.value === ingredient.category)
          ?.label ?? ingredient.category;
      const linkedMenus = menuNamesByIngredient[ingredient.id] ?? [];

      return (
        ingredient.name.toLowerCase().includes(query) ||
        categoryLabel.toLowerCase().includes(query) ||
        linkedMenus.some((menuName) => menuName.toLowerCase().includes(query))
      );
    });
  }, [ingredients, statusFilter, searchQuery, menuNamesByIngredient]);

  const filteredEditMenus = useMemo(() => {
    const q = editMenuSearch.trim().toLowerCase();
    if (!q) return menuOptions;
    return menuOptions.filter((menu) => menu.name.toLowerCase().includes(q));
  }, [menuOptions, editMenuSearch]);

  const filteredAddMenus = useMemo(() => {
    const q = addMenuSearch.trim().toLowerCase();
    if (!q) return menuOptions;
    return menuOptions.filter((menu) => menu.name.toLowerCase().includes(q));
  }, [menuOptions, addMenuSearch]);

  const filteredBulkIngredients = useMemo(() => {
    const q = bulkSearch.trim().toLowerCase();
    if (!q) return ingredients;
    return ingredients.filter((ing) => ing.name.toLowerCase().includes(q));
  }, [ingredients, bulkSearch]);

  const openEditModal = (ingredient: InventoryItem) => {
    setEditTarget(ingredient);
    setEditDate(new Date().toLocaleDateString('en-CA'));
    setEditDelta('');
    setEditMinStock(String(ingredient.minimumStock));
    setEditMenuIds(menuIdsByIngredient[ingredient.id] ?? []);
    setEditMenuSearch('');
    setEditError('');
  };

  const openAddModal = () => {
    setNewName('');
    setNewCategory('lainnya');
    setNewBaseUnit('gram');
    setNewPurchaseUnit('kg');
    setNewMinStock('');
    setNewInitialStock('');
    setSelectedNewMenuIds([]);
    setAddMenuSearch('');
    setAddError('');
    setIsAddModalOpen(true);
  };

  const openBulkModal = () => {
    setBulkDate(new Date().toLocaleDateString('en-CA'));
    setBulkSearch('');
    setBulkDeltas({});
    setBulkError('');
    setIsBulkModalOpen(true);
  };

  const handleSaveEditModal = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!editTarget) return;

    setEditError('');

    const rawDelta = editDelta.trim();
    const hasDelta = rawDelta !== '';
    const parsedDelta = hasDelta ? Number(rawDelta.replace(',', '.')) : 0;

    if (hasDelta && (!Number.isFinite(parsedDelta) || parsedDelta === 0)) {
      setEditError(
        'Masukkan angka positif untuk menambah stok atau negatif (mis. -50) untuk mengurangi stok.',
      );
      return;
    }

    const parsedMin = Number(editMinStock.replace(',', '.'));
    if (!Number.isFinite(parsedMin) || parsedMin < 0) {
      setEditError('Stok minimal harus berupa angka 0 atau lebih.');
      return;
    }

    const savedMenuIds = menuIdsByIngredient[editTarget.id] ?? [];
    const minChanged = parsedMin !== editTarget.minimumStock;
    const menusChanged =
      editMenuIds.length !== savedMenuIds.length ||
      editMenuIds.some((id) => !savedMenuIds.includes(id));

    if (!hasDelta && !minChanged && !menusChanged) {
      setEditError(
        'Belum ada perubahan. Isi penambahan/pengurangan stok, ubah stok minimal, atau atur menu terkait.',
      );
      return;
    }

    setIsSavingEdit(true);
    try {
      const updatedParts: string[] = [];

      if (hasDelta) {
        const nextStock = Math.max(
          0,
          Math.round((editTarget.currentStock + parsedDelta) * 1000) / 1000,
        );
        const payload: DailyInventoryInputPayload = {
          date: editDate || new Date().toLocaleDateString('en-CA'),
          items: [
            {
              ingredientId: editTarget.id,
              physicalStock: nextStock,
            },
          ],
        };
        await submitDailyInventory(payload);
        updatedParts.push(
          `stok menjadi ${nextStock.toLocaleString('id-ID')} ${editTarget.unitStock}`,
        );
      }

      if (minChanged || menusChanged) {
        const patchBody: { minimumStock?: number; menuIds?: string[] } = {};
        if (minChanged) patchBody.minimumStock = parsedMin;
        if (menusChanged) patchBody.menuIds = editMenuIds;

        const response = await fetch(
          `/api/inventory/ingredients/${encodeURIComponent(editTarget.id)}`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify(patchBody),
          },
        );
        const result = await response.json().catch(() => null);
        if (!response.ok || !result?.success) {
          throw new Error(
            result?.message || 'Gagal memperbarui pengaturan bahan baku.',
          );
        }
        if (minChanged) {
          updatedParts.push(
            `stok min ${parsedMin.toLocaleString('id-ID')} ${editTarget.unitStock}`,
          );
        }
        if (menusChanged) {
          updatedParts.push('relasi menu diperbarui');
        }
      }

      setBannerMessage(
        `Bahan baku "${editTarget.name}" berhasil diperbarui (${updatedParts.join(', ')}).`,
      );
      setEditTarget(null);
      onSuccess?.();
    } catch (error) {
      setEditError(
        error instanceof Error
          ? error.message
          : 'Gagal menyimpan perubahan bahan baku.',
      );
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleAddIngredient = async (
    event: React.FormEvent<HTMLFormElement>,
  ) => {
    event.preventDefault();
    setAddError('');

    if (!newName.trim()) {
      setAddError('Nama bahan baku wajib diisi.');
      return;
    }

    try {
      setIsAddingIngredient(true);
      const response = await fetch('/api/inventory/ingredients', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          name: newName.trim(),
          category: newCategory,
          baseUnit: newBaseUnit,
          purchaseUnit: newPurchaseUnit,
          minimumStock: Number(newMinStock) || 0,
          initialStock: Number(newInitialStock) || 0,
        }),
      });

      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.success) {
        throw new Error(
          result?.message || 'Gagal menambahkan bahan baku baru.',
        );
      }

      const createdId: string | undefined = result?.data?.id;
      if (createdId && selectedNewMenuIds.length > 0) {
        await fetch(
          `/api/inventory/ingredients/${encodeURIComponent(createdId)}`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({
              menuIds: selectedNewMenuIds,
            }),
          },
        );
      }

      setBannerMessage(
        `Bahan baku "${newName.trim()}" berhasil ditambahkan ke daftar stok.`,
      );
      setIsAddModalOpen(false);
      onSuccess?.();
    } catch (error) {
      setAddError(
        error instanceof Error
          ? error.message
          : 'Gagal menambahkan bahan baku baru.',
      );
    } finally {
      setIsAddingIngredient(false);
    }
  };

  const handleSubmitBulkStock = async (event: React.FormEvent) => {
    event.preventDefault();
    setBulkError('');

    const filledItems = ingredients.filter(
      (ing) => (bulkDeltas[ing.id] ?? '').trim() !== '',
    );

    if (filledItems.length === 0) {
      setBulkError('Masukkan perubahan stok minimal satu bahan baku.');
      return;
    }

    const parsedDeltas = filledItems.map((ingredient) => ({
      ingredient,
      delta: Number((bulkDeltas[ingredient.id] ?? '').replace(',', '.')),
    }));

    if (parsedDeltas.some(({ delta }) => !Number.isFinite(delta) || delta === 0)) {
      setBulkError(
        'Masukkan angka positif untuk menambah stok atau angka negatif (mis. -50) untuk mengurangi stok.',
      );
      return;
    }

    const payload: DailyInventoryInputPayload = {
      date: bulkDate || new Date().toLocaleDateString('en-CA'),
      items: parsedDeltas.map(({ ingredient, delta }) => ({
        ingredientId: ingredient.id,
        physicalStock: Math.max(
          0,
          Math.round((ingredient.currentStock + delta) * 1000) / 1000,
        ),
      })),
    };

    try {
      setIsSubmittingBulk(true);
      const response = await submitDailyInventory(payload);
      setBannerMessage(
        `Stok fisik untuk ${response.totalItemsUpdated} bahan baku berhasil diperbarui.`,
      );
      setIsBulkModalOpen(false);
      onSuccess?.();
    } catch (error) {
      setBulkError(
        error instanceof Error
          ? error.message
          : 'Gagal menyimpan perubahan stok massal.',
      );
    } finally {
      setIsSubmittingBulk(false);
    }
  };

  const handleConfirmDeleteIngredient = async () => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    setDeleteError('');

    try {
      const response = await fetch(
        `/api/inventory/ingredients/${encodeURIComponent(deleteTarget.id)}`,
        {
          method: 'DELETE',
          credentials: 'include',
        },
      );
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.success) {
        throw new Error(result?.message || 'Gagal menghapus bahan baku.');
      }

      setBannerMessage(`Bahan baku "${deleteTarget.name}" berhasil dihapus.`);
      setDeleteTarget(null);
      onSuccess?.();
    } catch (error) {
      setDeleteError(
        error instanceof Error ? error.message : 'Gagal menghapus bahan baku.',
      );
    } finally {
      setIsDeleting(false);
    }
  };

  // Hitung pratinjau stok baru di Modal Edit
  const parsedEditDelta =
    editDelta.trim() !== '' ? Number(editDelta.replace(',', '.')) : NaN;
  const hasEditDeltaPreview =
    Boolean(editTarget) &&
    Number.isFinite(parsedEditDelta) &&
    parsedEditDelta !== 0;
  const projectedEditStock =
    editTarget && hasEditDeltaPreview
      ? Math.max(
          0,
          Math.round((editTarget.currentStock + parsedEditDelta) * 1000) / 1000,
        )
      : editTarget?.currentStock ?? 0;

  const filledBulkCount = Object.values(bulkDeltas).filter(
    (val) => val.trim() !== '' && Number(val.replace(',', '.')) !== 0,
  ).length;

  return (
    <>
      <section className="inventory-panel">
        <div className="inventory-panel-heading inventory-panel-heading--row">
          <div>
            <h2>Daftar Bahan Baku &amp; Stok Fisik</h2>
            <p>
              Pantau persediaan, perbarui stok harian (+/-), dan kelola bahan
              baku Bakso Lintang.
            </p>
          </div>

          <div className="stock-header-actions">
            <button
              type="button"
              className="forecast-secondary-button"
              onClick={openBulkModal}
              disabled={ingredients.length === 0}
            >
              <ClipboardEdit size={15} />
              Input Stok Massal
            </button>
            <button
              type="button"
              className="forecast-filter-button"
              onClick={openAddModal}
            >
              <Plus size={15} />
              Tambah Bahan Baku
            </button>
          </div>
        </div>

        {bannerMessage && (
          <div className="bom-success-banner" role="status">
            <span>{bannerMessage}</span>
            <button
              type="button"
              className="bom-banner-close"
              aria-label="Tutup notifikasi"
              onClick={() => setBannerMessage('')}
            >
              <X size={14} />
            </button>
          </div>
        )}

        <div className="bom-manager-toolbar">
          <div
            className="bom-filter-pills"
            role="tablist"
            aria-label="Filter status stok bahan baku"
          >
            <button
              type="button"
              role="tab"
              aria-selected={statusFilter === 'all'}
              className={`bom-filter-pill ${
                statusFilter === 'all' ? 'bom-filter-pill--active' : ''
              }`}
              onClick={() => setStatusFilter('all')}
            >
              Semua ({ingredients.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={statusFilter === 'aman'}
              className={`bom-filter-pill ${
                statusFilter === 'aman' ? 'bom-filter-pill--active' : ''
              }`}
              onClick={() => setStatusFilter('aman')}
            >
              Aman ({statusCounts.aman})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={statusFilter === 'dipersiapkan'}
              className={`bom-filter-pill ${
                statusFilter === 'dipersiapkan' ? 'bom-filter-pill--active' : ''
              }`}
              onClick={() => setStatusFilter('dipersiapkan')}
            >
              Dipersiapkan ({statusCounts.dipersiapkan})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={statusFilter === 'darurat'}
              className={`bom-filter-pill ${
                statusFilter === 'darurat' ? 'bom-filter-pill--active' : ''
              }`}
              onClick={() => setStatusFilter('darurat')}
            >
              Darurat ({statusCounts.darurat})
            </button>
          </div>

          <label className="bom-search-box">
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              placeholder="Cari bahan baku atau kategori..."
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
            />
          </label>
        </div>

        <div className="inventory-table-wrapper inventory-table-wrapper--scroll15 bom-table-wrapper">
          <table className="inventory-table bom-list-table stock-list-table">
            <thead>
              <tr>
                <th className="stock-col-name">Bahan Baku</th>
                <th className="text-right">Stok Saat Ini</th>
                <th className="text-right">Stok Min</th>
                <th>Status</th>
                <th className="text-right">Kebutuhan Demand</th>
                <th className="text-right">Jumlah Belanja</th>
                <th className="bom-col-actions text-right">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {filteredIngredients.length > 0 ? (
                filteredIngredients.map((ingredient) => {
                  const categoryLabel =
                    INGREDIENT_CATEGORIES.find(
                      (cat) => cat.value === ingredient.category,
                    )?.label ?? ingredient.category;
                  const linkedMenus = menuNamesByIngredient[ingredient.id] ?? [];
                  const demandRequirement = Math.max(
                    0,
                    Number(ingredient.demandRequirement) || 0,
                  );
                  const currentStock = Math.max(
                    0,
                    Number(ingredient.currentStock) || 0,
                  );
                  const minimumStock = Math.max(
                    0,
                    Number(ingredient.minimumStock) || 0,
                  );
                  const conversionFactor = Math.max(
                    1,
                    Number(ingredient.conversionFactor) || 1,
                  );
                  const totalNeededBase = demandRequirement + minimumStock;
                  const netNeededBase = Math.max(
                    0,
                    totalNeededBase - currentStock,
                  );
                  const purchaseQuantity =
                    netNeededBase > 0
                      ? Math.ceil(netNeededBase / conversionFactor)
                      : 0;
                  const operationalStatus = getOperationalStatus(ingredient);

                  return (
                    <tr
                      key={ingredient.id}
                      className={
                        editTarget?.id === ingredient.id
                          ? 'bom-row--selected'
                          : undefined
                      }
                    >
                      <td className="stock-col-name">
                        <div className="bom-menu-cell">
                          <span className="bom-menu-title">
                            {ingredient.name}
                          </span>
                          <div className="stock-item-meta">
                            <span className="bom-category-text">
                              {categoryLabel}
                            </span>
                            {linkedMenus.length > 0 && (
                              <span
                                className="stock-linked-count"
                                title={linkedMenus.join(', ')}
                              >
                                {linkedMenus.length} menu
                              </span>
                            )}
                          </div>
                        </div>
                      </td>

                      <td className="text-right stock-numeric-cell">
                        <strong>
                          {currentStock.toLocaleString('id-ID')}
                        </strong>{' '}
                        <span className="stock-unit-text">
                          {ingredient.unitStock}
                        </span>
                      </td>

                      <td className="text-right stock-numeric-cell">
                        {minimumStock.toLocaleString('id-ID')}{' '}
                        <span className="stock-unit-text">
                          {ingredient.unitStock}
                        </span>
                      </td>

                      <td>
                        <span
                          className={`bom-status-pill ${
                            operationalStatus === 'aman'
                              ? 'bom-status-pill--ready'
                              : operationalStatus === 'dipersiapkan'
                                ? 'bom-status-pill--empty'
                                : 'bom-status-pill--danger'
                          }`}
                        >
                          {OPERATIONAL_STATUS_LABELS[operationalStatus]}
                        </span>
                      </td>

                      <td className="text-right stock-numeric-cell">
                        {demandRequirement.toLocaleString('id-ID')}{' '}
                        <span className="stock-unit-text">
                          {ingredient.unitStock}
                        </span>
                        {conversionFactor > 1 && demandRequirement > 0 && (
                          <div className="inventory-sub-unit">
                            ≈{' '}
                            {(
                              demandRequirement / conversionFactor
                            ).toLocaleString('id-ID', {
                              maximumFractionDigits: 2,
                            })}{' '}
                            {ingredient.unitPurchase}
                          </div>
                        )}
                      </td>

                      <td className="text-right stock-numeric-cell">
                        <span
                          className={`bom-status-pill ${
                            purchaseQuantity > 0
                              ? 'bom-status-pill--empty'
                              : 'bom-status-pill--ready'
                          }`}
                        >
                          {purchaseQuantity > 0
                            ? `${purchaseQuantity.toLocaleString('id-ID')} ${ingredient.unitPurchase}`
                            : 'Cukup'}
                        </span>
                      </td>

                      <td className="bom-col-actions text-right">
                        <div className="bom-row-actions">
                          <button
                            type="button"
                            className="bom-action-edit"
                            onClick={() => openEditModal(ingredient)}
                          >
                            <Pencil size={13} />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            className="bom-action-delete"
                            aria-label={`Hapus ${ingredient.name}`}
                            onClick={() => {
                              setDeleteError('');
                              setDeleteTarget(ingredient);
                            }}
                          >
                            <Trash2 size={13} />
                            <span>Hapus</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={7} className="inventory-table-empty">
                    {searchQuery.trim()
                      ? `Tidak ada bahan baku yang cocok dengan "${searchQuery}".`
                      : 'Belum ada data bahan baku pada filter ini.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Modal 1: Edit & Input Stok Fisik per Bahan Baku */}
      {editTarget && (
        <div
          className="profile-dialog-overlay bom-modal-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="stock-edit-modal-title"
          onClick={() => {
            if (!isSavingEdit) setEditTarget(null);
          }}
        >
          <div
            className="bom-modal"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="bom-modal-header">
              <div>
                <h3 id="stock-edit-modal-title">
                  Kelola Stok — {editTarget.name}
                </h3>
                <p>
                  Stok saat ini:{' '}
                  <strong>
                    {editTarget.currentStock.toLocaleString('id-ID')}{' '}
                    {editTarget.unitStock}
                  </strong>{' '}
                  · Satuan beli: {editTarget.unitPurchase}
                </p>
              </div>
              <button
                type="button"
                className="bom-modal-close"
                aria-label="Tutup modal edit stok"
                disabled={isSavingEdit}
                onClick={() => setEditTarget(null)}
              >
                <X size={18} />
              </button>
            </div>

            <form
              onSubmit={(event) => void handleSaveEditModal(event)}
              className="bom-modal-form"
            >
              <div className="bom-modal-body">
                <div className="stock-modal-grid">
                  <div className="stock-modal-field">
                    <label
                      htmlFor="stock-edit-date"
                      className="bom-field-label"
                    >
                      Tanggal Pencatatan
                    </label>
                    <input
                      id="stock-edit-date"
                      type="date"
                      className="bom-menu-input"
                      value={editDate}
                      onChange={(event) => setEditDate(event.target.value)}
                      required
                    />
                  </div>

                  <div className="stock-modal-field">
                    <label
                      htmlFor="stock-edit-min"
                      className="bom-field-label"
                    >
                      Stok Minimal ({editTarget.unitStock})
                    </label>
                    <input
                      id="stock-edit-min"
                      type="number"
                      min="0"
                      step="any"
                      className="bom-menu-input"
                      value={editMinStock}
                      onChange={(event) => setEditMinStock(event.target.value)}
                    />
                  </div>
                </div>

                <div className="stock-delta-card">
                  <label
                    htmlFor="stock-edit-delta"
                    className="bom-field-label"
                  >
                    Tambah / Kurangi Stok Fisik ({editTarget.unitStock})
                  </label>
                  <p className="stock-delta-helper">
                    Isi angka positif (mis. <strong>100</strong>) untuk menambah
                    stok, atau angka negatif (mis. <strong>-50</strong>) untuk
                    mengurangi stok saat ini.
                  </p>
                  <div className="stock-delta-input-row">
                    <input
                      id="stock-edit-delta"
                      type="number"
                      step="any"
                      placeholder="Contoh: 100 atau -50"
                      className="bom-menu-input"
                      value={editDelta}
                      onChange={(event) => {
                        setEditDelta(event.target.value);
                        setEditError('');
                      }}
                    />
                    <span className="bom-add-unit">{editTarget.unitStock}</span>
                  </div>

                  {hasEditDeltaPreview && (
                    <div
                      className={`stock-delta-preview-box ${
                        parsedEditDelta < 0
                          ? 'stock-delta-preview-box--minus'
                          : 'stock-delta-preview-box--plus'
                      }`}
                    >
                      <span>
                        {editTarget.currentStock.toLocaleString('id-ID')}{' '}
                        {parsedEditDelta > 0
                          ? `+ ${parsedEditDelta.toLocaleString('id-ID')}`
                          : `- ${Math.abs(parsedEditDelta).toLocaleString('id-ID')}`}
                      </span>
                      <strong>
                        = {projectedEditStock.toLocaleString('id-ID')}{' '}
                        {editTarget.unitStock}
                      </strong>
                    </div>
                  )}
                </div>

                {menuOptions.length > 0 && (
                  <div className="stock-menu-picker">
                    <div className="bom-menu-mode-row">
                      <span className="bom-field-label">
                        Menu Terkait ({editMenuIds.length} dipilih)
                      </span>
                      <input
                        type="search"
                        className="stock-mini-search"
                        placeholder="Filter menu..."
                        value={editMenuSearch}
                        onChange={(event) =>
                          setEditMenuSearch(event.target.value)
                        }
                      />
                    </div>
                    <div className="stock-menu-chips-scroll">
                      {filteredEditMenus.map((menu) => {
                        const checked = editMenuIds.includes(menu.id);
                        return (
                          <label
                            key={menu.id}
                            className={`stock-menu-chip ${
                              checked ? 'stock-menu-chip--active' : ''
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setEditMenuIds((prev) =>
                                  prev.includes(menu.id)
                                    ? prev.filter((id) => id !== menu.id)
                                    : [...prev, menu.id],
                                )
                              }
                            />
                            <span>{menu.name}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}

                {editError && (
                  <p className="inventory-message error" role="alert">
                    {editError}
                  </p>
                )}
              </div>

              <div className="bom-modal-footer">
                <span className="stock-footer-hint">
                  Stok baru langsung tersinkron ke Smart Belanja
                </span>
                <div className="bom-modal-footer-actions">
                  <button
                    type="button"
                    className="forecast-secondary-button"
                    disabled={isSavingEdit}
                    onClick={() => setEditTarget(null)}
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    className="forecast-filter-button"
                    disabled={isSavingEdit}
                  >
                    <Check size={15} />
                    {isSavingEdit ? 'Menyimpan...' : 'Simpan Perubahan'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 2: Tambah Bahan Baku Baru */}
      {isAddModalOpen && (
        <div
          className="profile-dialog-overlay bom-modal-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="stock-add-modal-title"
          onClick={() => {
            if (!isAddingIngredient) setIsAddModalOpen(false);
          }}
        >
          <div
            className="bom-modal"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="bom-modal-header">
              <div>
                <h3 id="stock-add-modal-title">Tambah Bahan Baku Baru</h3>
                <p>
                  Daftarkan bahan baku baru beserta satuan dan stok awalnya ke
                  inventaris Bakso Lintang.
                </p>
              </div>
              <button
                type="button"
                className="bom-modal-close"
                aria-label="Tutup modal tambah bahan"
                disabled={isAddingIngredient}
                onClick={() => setIsAddModalOpen(false)}
              >
                <X size={18} />
              </button>
            </div>

            <form
              onSubmit={(event) => void handleAddIngredient(event)}
              className="bom-modal-form"
            >
              <div className="bom-modal-body">
                <div className="stock-modal-grid">
                  <div className="stock-modal-field">
                    <label htmlFor="new-ing-name" className="bom-field-label">
                      Nama Bahan Baku
                    </label>
                    <input
                      id="new-ing-name"
                      type="text"
                      className="bom-menu-input"
                      placeholder="Contoh: Bawang Putih"
                      value={newName}
                      onChange={(event) => setNewName(event.target.value)}
                      required
                    />
                  </div>

                  <div className="stock-modal-field">
                    <label htmlFor="new-ing-cat" className="bom-field-label">
                      Kategori
                    </label>
                    <select
                      id="new-ing-cat"
                      className="bom-menu-select"
                      value={newCategory}
                      onChange={(event) => setNewCategory(event.target.value)}
                    >
                      {INGREDIENT_CATEGORIES.map((cat) => (
                        <option key={cat.value} value={cat.value}>
                          {cat.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="stock-modal-field">
                    <label htmlFor="new-ing-unit" className="bom-field-label">
                      Satuan Stok
                    </label>
                    <select
                      id="new-ing-unit"
                      className="bom-menu-select"
                      value={newBaseUnit}
                      onChange={(event) => setNewBaseUnit(event.target.value)}
                    >
                      {STOCK_UNITS.map((unit) => (
                        <option key={unit.value} value={unit.value}>
                          {unit.label}
                        </option>
                      ))}
                      <option value="butir">Butir</option>
                    </select>
                  </div>

                  <div className="stock-modal-field">
                    <label
                      htmlFor="new-ing-purchase-unit"
                      className="bom-field-label"
                    >
                      Satuan Beli
                    </label>
                    <select
                      id="new-ing-purchase-unit"
                      className="bom-menu-select"
                      value={newPurchaseUnit}
                      onChange={(event) =>
                        setNewPurchaseUnit(event.target.value)
                      }
                    >
                      {PURCHASE_UNITS.map((unit) => (
                        <option key={unit.value} value={unit.value}>
                          {unit.label}
                        </option>
                      ))}
                      <option value="sachet">Sachet</option>
                      <option value="plastik">Plastik</option>
                    </select>
                  </div>

                  <div className="stock-modal-field">
                    <label htmlFor="new-ing-min" className="bom-field-label">
                      Stok Minimum
                    </label>
                    <input
                      id="new-ing-min"
                      type="number"
                      min="0"
                      step="any"
                      className="bom-menu-input"
                      placeholder="0"
                      value={newMinStock}
                      onChange={(event) => setNewMinStock(event.target.value)}
                    />
                  </div>

                  <div className="stock-modal-field">
                    <label htmlFor="new-ing-init" className="bom-field-label">
                      Stok Awal
                    </label>
                    <input
                      id="new-ing-init"
                      type="number"
                      min="0"
                      step="any"
                      className="bom-menu-input"
                      placeholder="0"
                      value={newInitialStock}
                      onChange={(event) =>
                        setNewInitialStock(event.target.value)
                      }
                    />
                  </div>
                </div>

                {menuOptions.length > 0 && (
                  <div className="stock-menu-picker">
                    <div className="bom-menu-mode-row">
                      <span className="bom-field-label">
                        Menu Terkait ({selectedNewMenuIds.length} dipilih)
                      </span>
                      <input
                        type="search"
                        className="stock-mini-search"
                        placeholder="Filter menu..."
                        value={addMenuSearch}
                        onChange={(event) =>
                          setAddMenuSearch(event.target.value)
                        }
                      />
                    </div>
                    <div className="stock-menu-chips-scroll">
                      {filteredAddMenus.map((menu) => {
                        const checked = selectedNewMenuIds.includes(menu.id);
                        return (
                          <label
                            key={menu.id}
                            className={`stock-menu-chip ${
                              checked ? 'stock-menu-chip--active' : ''
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setSelectedNewMenuIds((prev) =>
                                  prev.includes(menu.id)
                                    ? prev.filter((id) => id !== menu.id)
                                    : [...prev, menu.id],
                                )
                              }
                            />
                            <span>{menu.name}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}

                {addError && (
                  <p className="inventory-message error" role="alert">
                    {addError}
                  </p>
                )}
              </div>

              <div className="bom-modal-footer">
                <span className="stock-footer-hint">
                  Takaran per porsi bisa diatur di tab Resep Menu / BOM
                </span>
                <div className="bom-modal-footer-actions">
                  <button
                    type="button"
                    className="forecast-secondary-button"
                    disabled={isAddingIngredient}
                    onClick={() => setIsAddModalOpen(false)}
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    className="forecast-filter-button"
                    disabled={isAddingIngredient}
                  >
                    <Plus size={15} />
                    {isAddingIngredient
                      ? 'Menambahkan...'
                      : 'Simpan Bahan Baru'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 3: Input Stok Fisik Massal */}
      {isBulkModalOpen && (
        <div
          className="profile-dialog-overlay bom-modal-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="stock-bulk-modal-title"
          onClick={() => {
            if (!isSubmittingBulk) setIsBulkModalOpen(false);
          }}
        >
          <div
            className="bom-modal bom-modal--wide"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="bom-modal-header">
              <div>
                <h3 id="stock-bulk-modal-title">Input Stok Fisik Massal</h3>
                <p>
                  Isi angka positif (mis. <strong>100</strong>) untuk menambah
                  stok atau negatif (mis. <strong>-50</strong>) untuk mengurangi
                  stok beberapa bahan sekaligus.
                </p>
              </div>
              <button
                type="button"
                className="bom-modal-close"
                aria-label="Tutup modal input stok massal"
                disabled={isSubmittingBulk}
                onClick={() => setIsBulkModalOpen(false)}
              >
                <X size={18} />
              </button>
            </div>

            <form
              onSubmit={(event) => void handleSubmitBulkStock(event)}
              className="bom-modal-form"
            >
              <div className="bom-modal-body">
                <div className="stock-modal-grid">
                  <div className="stock-modal-field">
                    <label
                      htmlFor="stock-bulk-date"
                      className="bom-field-label"
                    >
                      Tanggal Pencatatan
                    </label>
                    <input
                      id="stock-bulk-date"
                      type="date"
                      className="bom-menu-input"
                      value={bulkDate}
                      onChange={(event) => setBulkDate(event.target.value)}
                      required
                    />
                  </div>
                  <div className="stock-modal-field">
                    <label
                      htmlFor="stock-bulk-search"
                      className="bom-field-label"
                    >
                      Cari Bahan Baku
                    </label>
                    <input
                      id="stock-bulk-search"
                      type="search"
                      className="bom-menu-input"
                      placeholder="Ketik nama bahan baku..."
                      value={bulkSearch}
                      onChange={(event) => setBulkSearch(event.target.value)}
                    />
                  </div>
                </div>

                <div className="bom-modal-table-wrap stock-bulk-table-wrap">
                  <table className="inventory-table bom-modal-table">
                    <thead>
                      <tr>
                        <th>Bahan Baku</th>
                        <th className="text-right">Stok Saat Ini</th>
                        <th className="text-right">Tambah / Kurang (+/-)</th>
                        <th className="text-right">Hasil Stok</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredBulkIngredients.map((ingredient) => {
                        const rawVal = bulkDeltas[ingredient.id] ?? '';
                        const parsed =
                          rawVal.trim() !== ''
                            ? Number(rawVal.replace(',', '.'))
                            : NaN;
                        const validDelta =
                          Number.isFinite(parsed) && parsed !== 0;
                        const nextVal = validDelta
                          ? Math.max(
                              0,
                              Math.round(
                                (ingredient.currentStock + parsed) * 1000,
                              ) / 1000,
                            )
                          : ingredient.currentStock;

                        return (
                          <tr key={ingredient.id}>
                            <td className="inventory-table-name">
                              {ingredient.name}
                            </td>
                            <td className="text-right stock-numeric-cell">
                              {ingredient.currentStock.toLocaleString('id-ID')}{' '}
                              <span className="stock-unit-text">
                                {ingredient.unitStock}
                              </span>
                            </td>
                            <td className="text-right">
                              <div className="bom-qty-input-wrap">
                                <input
                                  type="number"
                                  step="any"
                                  placeholder="+100 / -50"
                                  aria-label={`Ubah stok ${ingredient.name}`}
                                  className="bom-qty-input stock-bulk-qty-input"
                                  value={rawVal}
                                  onChange={(event) => {
                                    setBulkDeltas((prev) => ({
                                      ...prev,
                                      [ingredient.id]: event.target.value,
                                    }));
                                    setBulkError('');
                                  }}
                                />
                                <span className="bom-unit-muted">
                                  {ingredient.unitStock}
                                </span>
                              </div>
                            </td>
                            <td className="text-right stock-numeric-cell">
                              {validDelta ? (
                                <span
                                  className={`inventory-delta-preview ${
                                    parsed < 0
                                      ? 'inventory-delta-preview--minus'
                                      : 'inventory-delta-preview--plus'
                                  }`}
                                >
                                  {nextVal.toLocaleString('id-ID')}{' '}
                                  {ingredient.unitStock}
                                </span>
                              ) : (
                                <span className="stock-unit-text">-</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {bulkError && (
                  <p className="inventory-message error" role="alert">
                    {bulkError}
                  </p>
                )}
              </div>

              <div className="bom-modal-footer">
                <span className="dashboard-badge">
                  {filledBulkCount} bahan akan diperbarui
                </span>
                <div className="bom-modal-footer-actions">
                  <button
                    type="button"
                    className="forecast-secondary-button"
                    disabled={isSubmittingBulk}
                    onClick={() => setIsBulkModalOpen(false)}
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    className="forecast-filter-button"
                    disabled={isSubmittingBulk || filledBulkCount === 0}
                  >
                    <Check size={15} />
                    {isSubmittingBulk
                      ? 'Menyimpan...'
                      : 'Simpan Perubahan Stok'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 4: Konfirmasi Hapus Bahan Baku */}
      {deleteTarget && (
        <div
          className="profile-dialog-overlay bom-modal-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-ingredient-title"
          onClick={() => {
            if (!isDeleting) setDeleteTarget(null);
          }}
        >
          <div
            className="profile-dialog"
            onClick={(event) => event.stopPropagation()}
          >
            <h3 id="delete-ingredient-title">Konfirmasi Hapus Bahan Baku</h3>
            <p>
              Apakah Anda yakin ingin menghapus bahan baku{' '}
              <strong>{deleteTarget.name}</strong>? Data ini akan dihapus secara
              permanen.
            </p>
            {deleteError && (
              <p className="inventory-message error">{deleteError}</p>
            )}
            <div className="confirm-dialog-actions">
              <button
                type="button"
                className="forecast-secondary-button"
                disabled={isDeleting}
                onClick={() => setDeleteTarget(null)}
              >
                Batal
              </button>
              <button
                type="button"
                className="danger-solid-button"
                disabled={isDeleting}
                onClick={() => void handleConfirmDeleteIngredient()}
              >
                <Trash2 size={15} />
                {isDeleting ? 'Menghapus...' : 'Ya, Hapus Permanen'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
