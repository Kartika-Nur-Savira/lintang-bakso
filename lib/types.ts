export interface TopMenuSummary {
  menuId: string;
  menuName: string;
  quantity: number;
}


/* =========================================================
   1. AUTHENTICATION & USER
========================================================= */

export type UserRole = 'owner' | 'kitchen_staff';

export interface User {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  avatarUrl?: string | null;
  role: UserRole;
  createdAt?: string;
}

export interface AuthSession {
  user: User;
}

/* =========================================================
   2. API RESPONSE STANDARD
========================================================= */

export interface ApiResponse<T> {
  success: true;
  message: string;
  data: T;
  // Opsional sementara karena contoh response endpoint
  // dalam API Contract belum semuanya mencantumkan meta.
  meta?: {
    timestamp: string;
  };
}

export interface ApiErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
    details?: Array<{
      field?: string;
      message: string;
    }>;
  };
  meta?: {
    timestamp: string;
  };
}

/* =========================================================
   3. SALES
========================================================= */

export interface SaleItem {
  id: string;
  date: string;
  menuId: string;
  menuName: string;
  category: MenuCategory;
  quantity: number;
  revenue: number;
  refundQuantity: number;
  paymentMethod?: string | null;
  salesChannel?: string | null;
  visitHour?: string | null;
}

export interface SalesSummary {
  totalRevenue: number;
  totalPortions: number;
  topMenu?: TopMenuSummary | null;
}

export interface SalesData {
  summary: SalesSummary;
  sales: SaleItem[];
}

export interface SalesUploadResult {
  batchId: string;
  fileName: string;
  format: 'csv' | 'xlsx';
  totalRows: number;
  errorRows: number;
  processedRows: number;
  uploadedAt: string;
  uploadedBy: string;
}

export interface SalesUploadDetailRow {
  id: string;
  batchId: string;
  menuId: string;
  menuName: string;
  category: MenuCategory;
  saleDate: string;
  quantity: number;
  revenue: number;
  status: 'sale' | 'refund';
  refundReason: string | null;
}

export interface SalesUploadDetail {
  batch: SalesUploadResult;
  rows: SalesUploadDetailRow[];
}

export interface SalesUploadRowUpdate {
  saleDate: string;
  quantity: number;
  revenue: number;
  status: 'sale' | 'refund';
  refundReason?: string | null;
}

/* =========================================================
   4. MENU
========================================================= */

export type MenuCategory =
  | 'bakso'
  | 'bundle_package'
  | 'gorengan'
  | 'ice_cream_aice'
  | 'mie'
  | 'minuman'
  | 'tambahan'
  | 'uncategorized';

export interface Menu {
  id: string;
  code: string;
  name: string;
  category: MenuCategory;
  price: number;
  description?: string;
  isActive?: boolean;
}

/* =========================================================
   5. INVENTORY & INGREDIENTS
========================================================= */

export type IngredientCategory =
  | 'daging'
  | 'bumbu'
  | 'tepung'
  | 'sayuran'
  | 'kemasan'
  | 'lainnya';

export type StockUnit =
  | 'gram'
  | 'ml'
  | 'pcs'
  | 'butir';

export type PurchaseUnit =
  | 'gram'
  | 'kg'
  | 'liter'
  | 'pack'
  | 'ikat'
  | 'pcs'
  | 'kotak'
  | 'biji'
  | 'sachet'
  | 'plastik';

export type StockStatusLevel = 'aman' | 'menipis' | 'habis';

/**
 * Tipe Ingredient dipertahankan untuk mock-data.ts.
 * Jangan menghapus field tanpa memeriksa penggunaannya.
 */
export interface Ingredient {
  id: string;
  name: string;
  category: IngredientCategory;
  currentStock: number;
  minimumStock: number;
  unitStock: StockUnit;
  unitPurchase: PurchaseUnit;
  conversionFactor: number;
  packageSize: number;
  costPerUnitPurchase: number | null;
  shelfLifeDays: number;
  wastePct: number;
  isActive: boolean;
  status: 'aman' | 'menipis' | 'habis';
  lastUpdated: string | null;
}

/**
 * Tipe InventoryItem khusus response GET /api/inventory.
 * Field mengikuti API Contract v1.1.0.
 */
export interface InventoryItem {
  id: string;
  name: string;
  category: IngredientCategory;
  currentStock: number;
  minimumStock: number;
  unitStock: StockUnit;
  unitPurchase: PurchaseUnit;
  conversionFactor: number;
  costPerUnitPurchase: number | null;
  status: StockStatusLevel;
  lastUpdated: string | null;
  inputBy?: string;
  demandRequirement?: number;
  operationalStatus?: 'aman' | 'dipersiapkan' | 'darurat';
}

export interface DailyInventoryInputItem {
  ingredientId: string;
  physicalStock: number;
  notes?: string;
}

export interface DailyInventoryInputPayload {
  date: string;
  items: DailyInventoryInputItem[];
}

export interface DailyInventoryInputResult {
  recordedDate: string;
  totalItemsUpdated: number;
}

/* =========================================================
   6. FORECASTING
========================================================= */

export interface MenuForecast {
  menuId: string;
  menuName: string;
  predictedQuantity: number;
  lowerBound: number;
  upperBound: number;
  estimatedRevenue: number;
}

export interface DailyForecast {
  date: string;
  items: MenuForecast[];
}

export interface ForecastingSummary {
  peakDemandDay: string;
  topPredictedMenu: string;
  expectedRevenueTrend: number;
}

export interface ForecastingData {
  generatedAt: string;
  modelUsed: string;
  periodDays: number;
  forecasts: DailyForecast[];
  summary?: ForecastingSummary;
}

/* =========================================================
   7. MARKET TRENDS & AI INSIGHTS
========================================================= */

export type TrendDirection = 'naik' | 'turun' | 'stabil';

export type CommodityCategory =
  | 'daging'
  | 'cabai_bumbu'
  | 'minyak_tepung'
  | 'sayuran';

export interface CommodityPriceHistoryPoint {
  date: string;
  price: number;
}

export interface CommodityPrice {
  name: string;
  type: 'commodity';
  date: string;
  region: string;
  price: number | null;
  changePercentage: number | null;
  source: string;
  priceHistory?: CommodityPriceHistoryPoint[];
}

export interface FoodTrend {
  name: string;
  type: 'food_trend';
  date: string;
  payload: {
    description: string;
    recommendation: string;
    [key: string]: unknown;
  };
}

export interface ExecutiveSummary {
  headline: string;
  content: string;
  actionItems: string[];
  generatedAt?: string;
}

export interface MarketTrendsData {
  commodities: CommodityPrice[];
  foodTrends: FoodTrend[];
  executiveSummary: ExecutiveSummary;
}

/* =========================================================
   8. SMART PURCHASING
========================================================= */

export interface ShoppingItem {
  id: string;
  ingredientId: string;
  ingredientName: string;
  grossRequirement: number;
  remainingStock: number;
  netRequirement: number;
  purchaseQuantity: number;
  purchaseUnit: PurchaseUnit;
  estimatedSubtotal: number;
  isPurchased: boolean;
}

export interface ShoppingListData {
  date: string;
  totalEstimatedCost: number;
  isStockFallbackZero: boolean;
  items: ShoppingItem[];
}

export interface BomMenuSource {
  menuName: string;
  predictedQuantity: number;
  quantityPerPortion: number;
  totalRequirement: number;
}

export interface ShoppingItemDetail {
  id: string;
  ingredientName: string;
  grossRequirement: number;
  remainingStock: number;
  netRequirement: number;
  purchaseQuantity: number;
  purchaseUnit: PurchaseUnit;
  isPurchased: boolean;
  bomCalculationDetails: {
    menuSources: BomMenuSource[];
  };
}

export interface ShoppingItemUpdatePayload {
  isPurchased: boolean;
}

export interface ShoppingItemUpdateResult {
  id: string;
  isPurchased: boolean;
}

/* =========================================================
   9. DAILY PROCESSING / CRON
========================================================= */

export interface DailyProcessingPayload {
  targetDate: string;
  forceRerun: boolean;
}

export type ProcessingStatus = 'success' | 'failed';

export interface DailyProcessingResult {
  forecasting: ProcessingStatus;
  marketTrends: ProcessingStatus;
  executiveSummary: ProcessingStatus;
  shoppingList: ProcessingStatus;
  targetDate: string;
  fallbacksTriggered: string[];
}
