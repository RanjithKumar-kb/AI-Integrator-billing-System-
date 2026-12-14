export type UserRole = 'super_admin' | 'owner' | 'cashier';

export type NavSection =
  | 'dashboard'
  | 'billing'
  | 'orders'
  | 'products'
  | 'inventory'
  | 'customers'
  | 'reports'
  | 'customizer'
  | 'ai'
  | 'settings'
  | 'platform';

export type BusinessTypeId =
  | 'clothing'
  | 'restaurant'
  | 'grocery'
  | 'medical'
  | 'electronics'
  | 'salon'
  | 'mobile_computer'
  | 'bakery'
  | 'hardware'
  | 'stationery'
  | 'service'
  | 'online_seller'
  | 'custom';

export type ProductUnit = 'pcs' | 'kg' | 'g' | 'ltr' | 'ml' | 'box' | 'hr' | 'session';

export type SwatchColor = 'slate' | 'blue' | 'emerald' | 'amber' | 'rose' | 'indigo' | 'teal' | 'stone';

export type PaymentMethod = 'cash' | 'upi' | 'card' | 'bank_transfer' | 'credit';

export type DiscountType = 'percent' | 'fixed';

export type OrderStatus = 'draft' | 'held' | 'completed' | 'cancelled' | 'refunded';

export type PaymentStatus = 'paid' | 'partial' | 'unpaid' | 'refunded';

export type BillingLayoutMode = 'grid' | 'compact' | 'list';

export type ButtonSize = 'sm' | 'md' | 'lg';

export type PrinterProtocol =
  | 'browser_print'
  | 'escpos_ble'
  | 'android_rawbt'
  | 'mobile_share'
  | 'usb_serial'
  | 'escpos_spp_bridge'
  | 'wifi_network';

export type PrinterCommandMode =
  | 'budget_escpos'
  | 'standard_escpos'
  | 'advanced_escpos'
  | 'raster_escpos'
  | 'pocket_cat_ble';

export interface UserPermissions {
  canDiscount: boolean;
  maxDiscountPercent: number;
  canCancelOrder: boolean;
  canRefundOrder: boolean;
  canViewReports: boolean;
  canManageProducts: boolean;
  canManageInventory: boolean;
  canManageCustomers: boolean;
  canUseAI: boolean;
  canAccessSettings: boolean;
  canEditReceipt: boolean;
  canCustomizeBilling: boolean;
}

export interface User {
  id: string;
  businessId: string | null; // null for super_admin
  outletId: string | null;
  name: string;
  email: string;
  pin: string;
  role: UserRole;
  active: boolean;
  permissions: UserPermissions;
  createdAt: string;
}

export interface Business {
  id: string;
  name: string;
  businessType: BusinessTypeId;
  logoDataUrl?: string;
  address: string;
  phone: string;
  email: string;
  gstin: string;
  currencySymbol: string;
  currencyCode: string;
  taxName: string;
  defaultTaxRate: number;
  taxInclusive: boolean;
  invoicePrefix: string;
  nextInvoiceNumber: number;
  trackInventory: boolean;
  loyaltyEnabled: boolean;
  loyaltyPointsPerUnit: number;
  aiEnabled: boolean;
  plan: 'Local Free' | 'Starter' | 'Growth' | 'Multi-Outlet';
  active: boolean;
  activeConfigVersion: number;
  activeOutletId: string;
  createdAt: string;
  updatedAt: string;
}

export interface Outlet {
  id: string;
  businessId: string;
  name: string;
  address: string;
  phone: string;
  printerId?: string;
  active: boolean;
}

export type CustomFieldType = 'text' | 'number' | 'select' | 'checkbox';

export interface CustomOrderField {
  id: string;
  key: string;
  label: string;
  type: CustomFieldType;
  required: boolean;
  visible: boolean;
  placeholder?: string;
  options?: string[];
  defaultValue?: string | boolean;
}

export interface BusinessConfig {
  id: string;
  businessId: string;
  version: number;
  status: 'draft' | 'published';
  billingLayout: BillingLayoutMode;
  columns: 2 | 3 | 4;
  buttonSize: ButtonSize;
  showImages: boolean;
  showStock: boolean;
  showSku: boolean;
  categoryPosition: 'top' | 'left';
  orderModes: string[];
  orderFields: CustomOrderField[];
  categoryOrder: string[];
  note: string;
  publishedAt?: string;
  createdAt: string;
}

export interface Category {
  id: string;
  businessId: string;
  name: string;
  color: SwatchColor;
  sortOrder: number;
  active: boolean;
}

export interface VariantOption {
  label: string;
  priceDelta: number;
}

export interface VariantGroup {
  name: string;
  required: boolean;
  multiSelect?: boolean;
  options: VariantOption[];
}

export interface Product {
  id: string;
  businessId: string;
  categoryId: string;
  name: string;
  sku: string;
  barcode: string;
  imageUrl?: string;
  buttonColor: SwatchColor;
  unit: ProductUnit;
  isWeightBased: boolean;
  isService: boolean;
  purchasePrice: number;
  sellingPrice: number;
  taxRateOverride: number | null;
  trackStock: boolean;
  stockQty: number;
  minStockLevel: number;
  supplierId?: string;
  available: boolean;
  variants: VariantGroup[];
  customAttributes: Record<string, string>;
  sortOrder: number;
  updatedAt: string;
}

export interface InventoryMovement {
  id: string;
  businessId: string;
  outletId: string;
  productId: string;
  productName: string;
  type: 'in' | 'out' | 'adjustment' | 'sale' | 'refund';
  quantityDelta: number;
  previousQty: number;
  newQty: number;
  unitCost?: number;
  reason: string;
  referenceId?: string;
  userId: string;
  userName: string;
  createdAt: string;
}

export interface Supplier {
  id: string;
  businessId: string;
  name: string;
  contactPerson: string;
  phone: string;
  email: string;
  address: string;
  notes: string;
}

export interface PurchaseRecord {
  id: string;
  businessId: string;
  outletId: string;
  supplierId: string;
  supplierName: string;
  invoiceRef: string;
  items: Array<{
    productId: string;
    productName: string;
    quantity: number;
    unitCost: number;
    lineTotal: number;
  }>;
  totalAmount: number;
  notes: string;
  userId: string;
  createdAt: string;
}

export interface Customer {
  id: string;
  businessId: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  notes: string;
  loyaltyPoints: number;
  outstandingBalance: number;
  totalSpent: number;
  orderCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CartItem {
  cartKey: string;
  productId: string;
  productName: string;
  categoryId: string;
  sku: string;
  unit: ProductUnit;
  isWeightBased: boolean;
  isService: boolean;
  basePrice: number;
  variantDelta: number;
  unitPrice: number;
  purchasePrice: number;
  quantity: number;
  selectedVariants: Record<string, string>;
  note: string;
  discountType: DiscountType;
  discountValue: number;
  taxRate: number;
}

export interface OrderItemSnapshot {
  id: string;
  productId: string;
  productName: string;
  categoryId: string;
  sku: string;
  unit: ProductUnit;
  unitPrice: number;
  purchasePrice: number;
  quantity: number;
  selectedVariants: Record<string, string>;
  note: string;
  discountType: DiscountType;
  discountValue: number;
  discountAmount: number;
  taxRate: number;
  taxAmount: number;
  lineTotal: number;
}

export interface PaymentRecord {
  id: string;
  method: PaymentMethod;
  amount: number;
  reference: string;
  recordedAt: string;
  recordedBy: string;
  confirmed: boolean;
}

export interface Order {
  id: string;
  businessId: string;
  outletId: string;
  outletName: string;
  invoiceNumber: string;
  configVersion: number;
  status: OrderStatus;
  orderMode: string;
  orderFieldValues: Record<string, string | boolean>;
  customerId: string | null;
  customerSnapshot: {
    name: string;
    phone: string;
    email?: string;
  } | null;
  cashierId: string;
  cashierName: string;
  items: OrderItemSnapshot[];
  subtotal: number;
  itemDiscountTotal: number;
  orderDiscountType: DiscountType;
  orderDiscountValue: number;
  orderDiscountAmount: number;
  taxableAmount: number;
  taxTotal: number;
  taxInclusive: boolean;
  grandTotal: number;
  payments: PaymentRecord[];
  amountPaid: number;
  changeDue: number;
  balanceDue: number;
  paymentStatus: PaymentStatus;
  notes: string;
  createdAt: string;
  updatedAt: string;
  cancelledReason?: string;
  cancelledBy?: string;
  refundedReason?: string;
  refundedAt?: string;
}

export interface ReceiptTemplate {
  id: string;
  businessId: string;
  name: string;
  paperWidth: 58 | 80;
  isDefault: boolean;
  headerAlignment: 'left' | 'center' | 'right';
  fontSize: 'sm' | 'md' | 'lg';
  boldHeader: boolean;
  logoPlacement: 'top' | 'none';
  showAddress: boolean;
  showPhone: boolean;
  showGstin: boolean;
  showInvoiceNumber: boolean;
  showDateTime: boolean;
  showCashier: boolean;
  showCustomer: boolean;
  showOrderFields: boolean;
  showSku: boolean;
  showItemDiscount: boolean;
  showTaxBreakdown: boolean;
  showPaymentDetails: boolean;
  showQrCode: boolean;
  qrLabel: string;
  qrPayloadTemplate: string;
  showBarcode: boolean;
  returnPolicy: string;
  footerMessage: string;
  thankYouMessage: string;
}

export interface PrinterDevice {
  id: string;
  businessId: string;
  outletId: string;
  name: string;
  address: string;
  protocol: PrinterProtocol;
  paperWidth: 58 | 80;
  encoding: 'UTF-8' | 'CP437' | 'PC858' | 'GB18030';
  commandMode?: PrinterCommandMode;
  mtuChunkSize?: 20 | 60 | 100 | 180;
  packetDelayMs?: number;
  baudRate?: 9600 | 19200 | 38400 | 115200;
  cutPaper?: boolean;
  openDrawer?: boolean;
  density?: 'light' | 'normal' | 'dark';
  bridgeUrl?: string;
  isPreferred: boolean;
  autoReconnect: boolean;
  status: 'connected' | 'disconnected' | 'error';
  lastConnectedAt?: string;
  vendorNote: string;
}

export interface PrintJob {
  id: string;
  businessId: string;
  orderId: string;
  invoiceNumber: string;
  printerId: string;
  printerName: string;
  protocol: PrinterProtocol;
  idempotencyKey: string;
  status: 'queued' | 'printing' | 'printed' | 'failed';
  attempts: number;
  isReprint: boolean;
  errorMessage?: string;
  byteLength: number;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLog {
  id: string;
  businessId: string | null;
  userId: string;
  userName: string;
  action: string;
  entityType: string;
  entityId: string;
  details: string;
  createdAt: string;
}

export interface AiLog {
  id: string;
  businessId: string;
  userId: string;
  feature: 'setup' | 'ocr' | 'analytics' | 'chat' | 'voice';
  promptSummary: string;
  approved: boolean;
  createdAt: string;
}

export interface SyncRecord {
  id: string;
  businessId: string;
  entityType: string;
  entityId: string;
  operation: 'create' | 'update' | 'delete';
  status: 'local_only' | 'pending_sync' | 'synced' | 'conflict';
  timestamp: string;
}

export interface PlatformSettings {
  platformName: string;
  enabledTemplates: BusinessTypeId[];
  allowAiGlobally: boolean;
  allowSelfRegistration: boolean;
}

export interface PosDatabase {
  schemaVersion: number;
  platform: PlatformSettings;
  businesses: Business[];
  outlets: Outlet[];
  users: User[];
  businessConfigs: BusinessConfig[];
  categories: Category[];
  products: Product[];
  inventoryMovements: InventoryMovement[];
  suppliers: Supplier[];
  purchases: PurchaseRecord[];
  customers: Customer[];
  orders: Order[];
  receiptTemplates: ReceiptTemplate[];
  printers: PrinterDevice[];
  printJobs: PrintJob[];
  auditLogs: AuditLog[];
  aiLogs: AiLog[];
  syncRecords: SyncRecord[];
}

export interface TemplateProductSeed {
  name: string;
  category: string;
  sku: string;
  barcode?: string;
  imageUrl?: string;
  buttonColor: SwatchColor;
  unit: ProductUnit;
  isWeightBased?: boolean;
  isService?: boolean;
  purchasePrice: number;
  sellingPrice: number;
  stockQty: number;
  minStockLevel: number;
  variants?: VariantGroup[];
  customAttributes?: Record<string, string>;
}

export interface IndustryTemplate {
  id: BusinessTypeId;
  name: string;
  summary: string;
  defaultTaxRate: number;
  taxName: string;
  taxInclusive: boolean;
  trackInventory: boolean;
  billingLayout: BillingLayoutMode;
  columns: 2 | 3 | 4;
  orderModes: string[];
  orderFields: Omit<CustomOrderField, 'id'>[];
  categories: Array<{ name: string; color: SwatchColor }>;
  products: TemplateProductSeed[];
  receiptFooter: string;
  returnPolicy: string;
  thankYouMessage: string;
}

export const SWATCH_STYLES: Record<
  SwatchColor,
  { tileBg: string; tileText: string; bar: string; label: string; dotHex: string }
> = {
  slate: {
    tileBg: 'bg-slate-100 dark:bg-slate-800',
    tileText: 'text-slate-700 dark:text-slate-200',
    bar: 'bg-slate-600',
    label: 'Slate',
    dotHex: '#475569',
  },
  blue: {
    tileBg: 'bg-blue-50 dark:bg-blue-950/60',
    tileText: 'text-blue-800 dark:text-blue-200',
    bar: 'bg-blue-600',
    label: 'Cobalt',
    dotHex: '#2563EB',
  },
  emerald: {
    tileBg: 'bg-emerald-50 dark:bg-emerald-950/60',
    tileText: 'text-emerald-800 dark:text-emerald-200',
    bar: 'bg-emerald-600',
    label: 'Forest',
    dotHex: '#059669',
  },
  amber: {
    tileBg: 'bg-amber-50 dark:bg-amber-950/60',
    tileText: 'text-amber-800 dark:text-amber-200',
    bar: 'bg-amber-600',
    label: 'Ochre',
    dotHex: '#D97706',
  },
  rose: {
    tileBg: 'bg-rose-50 dark:bg-rose-950/60',
    tileText: 'text-rose-800 dark:text-rose-200',
    bar: 'bg-rose-600',
    label: 'Crimson',
    dotHex: '#E11D48',
  },
  indigo: {
    tileBg: 'bg-indigo-50 dark:bg-indigo-950/60',
    tileText: 'text-indigo-800 dark:text-indigo-200',
    bar: 'bg-indigo-600',
    label: 'Indigo',
    dotHex: '#4F46E5',
  },
  teal: {
    tileBg: 'bg-teal-50 dark:bg-teal-950/60',
    tileText: 'text-teal-800 dark:text-teal-200',
    bar: 'bg-teal-600',
    label: 'Teal',
    dotHex: '#0D9488',
  },
  stone: {
    tileBg: 'bg-stone-100 dark:bg-stone-800',
    tileText: 'text-stone-700 dark:text-stone-200',
    bar: 'bg-stone-600',
    label: 'Stone',
    dotHex: '#57534E',
  },
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Cash',
  upi: 'UPI',
  card: 'Card',
  bank_transfer: 'Bank transfer',
  credit: 'Credit / Pay later',
};
