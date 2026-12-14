import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  AiLog,
  Business,
  BusinessConfig,
  BusinessTypeId,
  CartItem,
  Category,
  Customer,
  DiscountType,
  NavSection,
  Order,
  Outlet,
  PaymentRecord,
  PosDatabase,
  PrinterDevice,
  PrintJob,
  Product,
  ReceiptTemplate,
  Supplier,
  User,
  UserRole,
} from '../types/pos';
import {
  buildBusinessFromTemplate,
  CASHIER_PERMISSIONS,
  createSeedDatabase,
  OWNER_PERMISSIONS,
} from '../data/seed';
import {
  computeCartTotals,
  derivePaymentSummary,
  generateId,
  roundMoney,
} from '../utils/billing';
import { getPrinterAdapter } from '../services/printerAdapter';

const STORAGE_KEY = 'tillcraft_pos_db_v1';
const SESSION_KEY = 'tillcraft_session_v1';
const THEME_KEY = 'tillcraft_theme_v1';

interface SessionState {
  userId: string;
  businessId: string;
  outletId: string;
}

export interface ToastMessage {
  id: string;
  tone: 'neutral' | 'success' | 'warning' | 'error';
  text: string;
}

export interface AiSetupProposal {
  suggestedName?: string;
  businessType?: string;
  summary?: string;
  billingLayout?: 'grid' | 'compact' | 'list';
  trackInventory?: boolean;
  suggestedTaxRate?: number;
  orderModes?: string[];
  orderFields?: Array<{
    label: string;
    type: 'text' | 'number' | 'select' | 'checkbox';
    required: boolean;
    options?: string[];
  }>;
  categories?: Array<{ name: string; color?: string }>;
  products?: Array<{
    name: string;
    categoryName: string;
    suggestedPrice: number;
    unit?: string;
    isWeightBased?: boolean;
    isService?: boolean;
    variants?: Array<{ name: string; options: string[] }>;
  }>;
  receiptFooter?: string;
  returnPolicy?: string;
  recommendedReports?: string[];
}

interface PosContextValue {
  db: PosDatabase;
  currentUser: User;
  currentBusiness: Business;
  currentOutlet: Outlet;
  activeConfig: BusinessConfig;
  defaultReceiptTemplate: ReceiptTemplate;
  businessOutlets: Outlet[];
  businessUsers: User[];
  businessConfigs: BusinessConfig[];
  businessCategories: Category[];
  businessProducts: Product[];
  businessCustomers: Customer[];
  businessOrders: Order[];
  businessMovements: PosDatabase['inventoryMovements'];
  businessSuppliers: Supplier[];
  businessPurchases: PosDatabase['purchases'];
  businessReceiptTemplates: ReceiptTemplate[];
  businessPrinters: PrinterDevice[];
  businessPrintJobs: PrintJob[];
  businessAuditLogs: PosDatabase['auditLogs'];
  activeNav: NavSection;
  setActiveNav: (nav: NavSection) => void;
  billingCategoryFilter: string;
  setBillingCategoryFilter: (catId: string) => void;
  isDark: boolean;
  toggleTheme: () => void;
  isOnline: boolean;
  toasts: ToastMessage[];
  notify: (text: string, tone?: ToastMessage['tone']) => void;
  dismissToast: (id: string) => void;

  // Auth & workspace switching
  switchUser: (userId: string) => void;
  verifyAndSwitchUser: (emailOrId: string, pin: string) => { ok: boolean; error?: string };
  switchBusiness: (businessId: string) => void;
  switchOutlet: (outletId: string) => void;
  canAccess: (nav: NavSection) => boolean;

  // Cart & POS
  cart: CartItem[];
  orderMode: string;
  setOrderMode: (mode: string) => void;
  orderFieldValues: Record<string, string | boolean>;
  setOrderFieldValues: React.Dispatch<React.SetStateAction<Record<string, string | boolean>>>;
  selectedCustomerId: string | null;
  setSelectedCustomerId: (id: string | null) => void;
  orderDiscountType: DiscountType;
  setOrderDiscountType: (t: DiscountType) => void;
  orderDiscountValue: number;
  setOrderDiscountValue: (v: number) => void;
  orderNotes: string;
  setOrderNotes: (n: string) => void;
  resumedOrderId: string | null;
  addToCart: (
    product: Product,
    opts?: { quantity?: number; selectedVariants?: Record<string, string>; note?: string }
  ) => void;
  updateCartItem: (cartKey: string, patch: Partial<CartItem>) => void;
  removeCartItem: (cartKey: string) => void;
  clearCart: () => void;
  holdOrDraftCart: (status: 'held' | 'draft') => Order | null;
  resumeOrder: (orderId: string) => void;
  completeCheckout: (payments: PaymentRecord[]) => { ok: boolean; order?: Order; error?: string };
  recordAdditionalPayment: (orderId: string, payment: Omit<PaymentRecord, 'id' | 'recordedAt' | 'recordedBy'>) => void;
  cancelOrder: (orderId: string, reason: string) => void;
  refundOrder: (orderId: string, reason: string) => void;

  // Printing
  printOrder: (
    order: Order,
    opts?: { printerId?: string; templateId?: string; isReprint?: boolean; allowDuplicate?: boolean }
  ) => Promise<{ ok: boolean; job: PrintJob; duplicateBlocked?: boolean }>;
  retryPrintJob: (jobId: string) => Promise<void>;
  clearCompletedPrintJobs: () => void;
  savePrinter: (printer: Omit<PrinterDevice, 'id' | 'businessId'> & { id?: string }) => void;
  deletePrinter: (printerId: string) => void;
  updatePrinterStatus: (printerId: string, status: PrinterDevice['status']) => void;

  // Catalog & Inventory
  saveCategory: (cat: { id?: string; name: string; color: Category['color']; active?: boolean }) => void;
  deleteCategory: (categoryId: string) => void;
  reorderCategories: (orderedIds: string[]) => void;
  saveProduct: (product: Omit<Product, 'id' | 'businessId' | 'updatedAt' | 'sortOrder'> & { id?: string }) => void;
  deleteProduct: (productId: string) => void;
  reorderProducts: (orderedIds: string[]) => void;
  bulkImportProducts: (
    items: Array<{
      name: string;
      categoryName: string;
      sku?: string;
      barcode?: string;
      unit?: Product['unit'];
      purchasePrice: number;
      sellingPrice: number;
      stockQty: number;
      minStockLevel?: number;
      isWeightBased?: boolean;
      isService?: boolean;
    }>
  ) => number;
  adjustStock: (
    productId: string,
    type: 'in' | 'out' | 'adjustment',
    quantity: number,
    reason: string,
    unitCost?: number
  ) => void;
  saveSupplier: (supplier: Omit<Supplier, 'id' | 'businessId'> & { id?: string }) => void;
  deleteSupplier: (supplierId: string) => void;
  recordPurchase: (input: {
    supplierId: string;
    invoiceRef: string;
    notes: string;
    items: Array<{ productId: string; quantity: number; unitCost: number }>;
  }) => void;

  // Customers
  saveCustomer: (customer: {
    id?: string;
    name: string;
    phone: string;
    email: string;
    address: string;
    notes: string;
  }) => Customer;
  deleteCustomer: (customerId: string) => void;

  // Config & Templates
  saveAndPublishConfig: (
    draft: Omit<BusinessConfig, 'id' | 'businessId' | 'version' | 'createdAt' | 'publishedAt' | 'status'>,
    note: string
  ) => void;
  revertToConfigVersion: (version: number) => void;
  saveReceiptTemplate: (template: ReceiptTemplate) => void;
  updateBusiness: (patch: Partial<Business>) => void;
  createBusinessFromTemplate: (params: {
    name: string;
    templateId: BusinessTypeId;
    currencySymbol: string;
    currencyCode: string;
    address: string;
    phone: string;
    gstin: string;
  }) => void;
  applyTemplateToCurrentBusiness: (templateId: BusinessTypeId) => void;
  applyAiSetupProposal: (proposal: AiSetupProposal, mode: 'replace' | 'merge') => void;
  logAiAction: (feature: AiLog['feature'], promptSummary: string, approved: boolean) => void;

  // Outlets & Users
  saveOutlet: (outlet: { id?: string; name: string; address: string; phone: string; printerId?: string; active: boolean }) => void;
  saveUser: (user: {
    id?: string;
    name: string;
    email: string;
    pin: string;
    role: Exclude<UserRole, 'super_admin'>;
    outletId: string;
    active: boolean;
    permissions: User['permissions'];
  }) => void;
  deleteUser: (userId: string) => void;

  // Platform (Super Admin)
  updatePlatformSettings: (patch: Partial<PosDatabase['platform']>) => void;
  updateBusinessAdmin: (businessId: string, patch: Partial<Pick<Business, 'plan' | 'active' | 'aiEnabled'>>) => void;

  // Backup & Restore
  exportDatabase: () => PosDatabase;
  importDatabase: (incoming: PosDatabase) => { ok: boolean; error?: string };
  resetDemoData: () => void;
  markLocalRecordsSynced: () => void;
}

const PosContext = createContext<PosContextValue | null>(null);

function migrateStoredPrinters(db: PosDatabase): PosDatabase {
  const isAndroid = typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent || '');
  const printers = Array.isArray(db.printers) ? [...db.printers] : [];
  const outlets = Array.isArray(db.outlets) ? [...db.outlets] : [];
  let changed = false;

  for (const biz of db.businesses) {
    const bizPrinters = printers.filter((p) => p.businessId === biz.id);
    if (!bizPrinters.some((p) => p.protocol === 'android_rawbt')) {
      const defaultOutletIdx = outlets.findIndex((o) => o.businessId === biz.id);
      const exactOutletIdx = outlets.findIndex((o) => o.id === biz.activeOutletId);
      const targetOutletIdx = exactOutletIdx >= 0 ? exactOutletIdx : defaultOutletIdx;
      const targetOutlet = targetOutletIdx >= 0 ? outlets[targetOutletIdx] : undefined;

      const promoteRawBt =
        isAndroid &&
        bizPrinters.length <= 1 &&
        (!bizPrinters[0] || bizPrinters[0].protocol === 'browser_print');

      if (promoteRawBt) {
        for (let i = 0; i < printers.length; i++) {
          if (printers[i].businessId === biz.id && printers[i].isPreferred) {
            printers[i] = { ...printers[i], isPreferred: false };
          }
        }
      }

      const rawbtPrinter: PrinterDevice = {
        id: generateId('prt'),
        businessId: biz.id,
        outletId: targetOutlet?.id ?? biz.activeOutletId,
        name: 'Bluetooth Printer (RawBT Bridge)',
        address: 'rawbt://paired-bluetooth',
        protocol: 'android_rawbt',
        paperWidth: 58,
        encoding: 'UTF-8',
        commandMode: 'budget_escpos',
        mtuChunkSize: 20,
        packetDelayMs: 22,
        isPreferred: promoteRawBt,
        autoReconnect: true,
        status: 'connected',
        lastConnectedAt: new Date().toISOString(),
        vendorNote:
          'Pre-configured RawBT bridge for Android Bluetooth Classic (SPP) 58mm/80mm printers.',
      };

      printers.push(rawbtPrinter);
      if (promoteRawBt && targetOutletIdx >= 0) {
        outlets[targetOutletIdx] = { ...outlets[targetOutletIdx], printerId: rawbtPrinter.id };
      }
      changed = true;
    }
  }

  return changed ? { ...db, printers, outlets } : db;
}

function loadInitialDb(): PosDatabase {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as PosDatabase;
      if (parsed && Array.isArray(parsed.businesses) && parsed.businesses.length > 0) {
        return migrateStoredPrinters(parsed);
      }
    }
  } catch {
    // Corrupted local store; fall back to fresh seed
  }
  return createSeedDatabase();
}

function loadInitialSession(db: PosDatabase): SessionState {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as SessionState;
      const user = db.users.find((u) => u.id === parsed.userId && u.active);
      const biz = db.businesses.find((b) => b.id === parsed.businessId);
      if (user && biz) {
        const outlet =
          db.outlets.find((o) => o.id === parsed.outletId && o.businessId === biz.id) ??
          db.outlets.find((o) => o.businessId === biz.id);
        return { userId: user.id, businessId: biz.id, outletId: outlet?.id ?? biz.activeOutletId };
      }
    }
  } catch {
    // ignore
  }
  const owner = db.users.find((u) => u.role === 'owner') ?? db.users[0];
  const biz = db.businesses.find((b) => b.id === owner.businessId) ?? db.businesses[0];
  return {
    userId: owner.id,
    businessId: biz.id,
    outletId: owner.outletId ?? biz.activeOutletId,
  };
}

export const PosProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [db, setDb] = useState<PosDatabase>(loadInitialDb);
  const [session, setSession] = useState<SessionState>(() => loadInitialSession(loadInitialDb()));
  const [activeNav, setActiveNav] = useState<NavSection>('billing');
  const [billingCategoryFilter, setBillingCategoryFilter] = useState<string>('all');
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem(THEME_KEY) === 'dark';
    } catch {
      return false;
    }
  });
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Active billing cart state
  const [cart, setCart] = useState<CartItem[]>([]);
  const [orderMode, setOrderMode] = useState<string>('');
  const [orderFieldValues, setOrderFieldValues] = useState<Record<string, string | boolean>>({});
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [orderDiscountType, setOrderDiscountType] = useState<DiscountType>('percent');
  const [orderDiscountValue, setOrderDiscountValue] = useState<number>(0);
  const [orderNotes, setOrderNotes] = useState<string>('');
  const [resumedOrderId, setResumedOrderId] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
    } catch {
      // Storage quota full
    }
  }, [db]);

  useEffect(() => {
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    } catch {
      // ignore
    }
  }, [session]);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem(THEME_KEY, isDark ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [isDark]);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback((text: string, tone: ToastMessage['tone'] = 'neutral') => {
    const id = generateId('tst');
    setToasts((prev) => [...prev.slice(-3), { id, tone, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const currentUser = useMemo(
    () => db.users.find((u) => u.id === session.userId) ?? db.users[0],
    [db.users, session.userId]
  );

  const currentBusiness = useMemo(() => {
    if (currentUser.role !== 'super_admin' && currentUser.businessId) {
      return db.businesses.find((b) => b.id === currentUser.businessId) ?? db.businesses[0];
    }
    return db.businesses.find((b) => b.id === session.businessId) ?? db.businesses[0];
  }, [db.businesses, currentUser, session.businessId]);

  const businessOutlets = useMemo(
    () => db.outlets.filter((o) => o.businessId === currentBusiness.id),
    [db.outlets, currentBusiness.id]
  );

  const currentOutlet = useMemo(
    () =>
      businessOutlets.find((o) => o.id === session.outletId) ??
      businessOutlets.find((o) => o.id === currentBusiness.activeOutletId) ??
      businessOutlets[0],
    [businessOutlets, session.outletId, currentBusiness.activeOutletId]
  );

  const businessConfigs = useMemo(
    () =>
      db.businessConfigs
        .filter((c) => c.businessId === currentBusiness.id)
        .sort((a, b) => b.version - a.version),
    [db.businessConfigs, currentBusiness.id]
  );

  const activeConfig = useMemo(
    () =>
      businessConfigs.find((c) => c.version === currentBusiness.activeConfigVersion) ??
      businessConfigs[0],
    [businessConfigs, currentBusiness.activeConfigVersion]
  );

  const businessCategories = useMemo(
    () =>
      db.categories
        .filter((c) => c.businessId === currentBusiness.id)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [db.categories, currentBusiness.id]
  );

  const businessProducts = useMemo(
    () =>
      db.products
        .filter((p) => p.businessId === currentBusiness.id)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [db.products, currentBusiness.id]
  );

  const businessCustomers = useMemo(
    () =>
      db.customers
        .filter((c) => c.businessId === currentBusiness.id)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [db.customers, currentBusiness.id]
  );

  const businessOrders = useMemo(
    () =>
      db.orders
        .filter((o) => o.businessId === currentBusiness.id)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [db.orders, currentBusiness.id]
  );

  const businessMovements = useMemo(
    () =>
      db.inventoryMovements
        .filter((m) => m.businessId === currentBusiness.id)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [db.inventoryMovements, currentBusiness.id]
  );

  const businessSuppliers = useMemo(
    () => db.suppliers.filter((s) => s.businessId === currentBusiness.id),
    [db.suppliers, currentBusiness.id]
  );

  const businessPurchases = useMemo(
    () =>
      db.purchases
        .filter((p) => p.businessId === currentBusiness.id)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [db.purchases, currentBusiness.id]
  );

  const businessUsers = useMemo(
    () => db.users.filter((u) => u.businessId === currentBusiness.id),
    [db.users, currentBusiness.id]
  );

  const businessReceiptTemplates = useMemo(
    () => db.receiptTemplates.filter((r) => r.businessId === currentBusiness.id),
    [db.receiptTemplates, currentBusiness.id]
  );

  const defaultReceiptTemplate = useMemo(
    () => businessReceiptTemplates.find((r) => r.isDefault) ?? businessReceiptTemplates[0],
    [businessReceiptTemplates]
  );

  const businessPrinters = useMemo(
    () => db.printers.filter((p) => p.businessId === currentBusiness.id),
    [db.printers, currentBusiness.id]
  );

  const businessPrintJobs = useMemo(
    () =>
      db.printJobs
        .filter((j) => j.businessId === currentBusiness.id)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [db.printJobs, currentBusiness.id]
  );

  const businessAuditLogs = useMemo(
    () =>
      db.auditLogs
        .filter((a) => a.businessId === currentBusiness.id || a.businessId === null)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [db.auditLogs, currentBusiness.id]
  );

  // Sync default orderMode & field defaults when switching business/config
  useEffect(() => {
    if (!activeConfig) return;
    setOrderMode((prev) =>
      prev && activeConfig.orderModes.includes(prev) ? prev : activeConfig.orderModes[0] ?? 'Standard'
    );
    setOrderFieldValues((prev) => {
      const next: Record<string, string | boolean> = {};
      for (const f of activeConfig.orderFields) {
        if (prev[f.key] !== undefined) next[f.key] = prev[f.key];
        else if (f.defaultValue !== undefined) next[f.key] = f.defaultValue;
        else next[f.key] = f.type === 'checkbox' ? false : '';
      }
      return next;
    });
  }, [activeConfig?.id]);

  const appendAudit = (
    draft: PosDatabase,
    action: string,
    entityType: string,
    entityId: string,
    details: string,
    businessId: string | null = currentBusiness.id
  ): PosDatabase => ({
    ...draft,
    auditLogs: [
      {
        id: generateId('aud'),
        businessId,
        userId: currentUser.id,
        userName: currentUser.name,
        action,
        entityType,
        entityId,
        details,
        createdAt: new Date().toISOString(),
      },
      ...draft.auditLogs.slice(0, 299),
    ],
    syncRecords:
      businessId !== null
        ? [
            {
              id: generateId('syn'),
              businessId,
              entityType,
              entityId,
              operation: action.includes('delete')
                ? 'delete'
                : action.includes('create') || action.includes('complete')
                  ? 'create'
                  : 'update',
              status: 'local_only',
              timestamp: new Date().toISOString(),
            },
            ...draft.syncRecords.slice(0, 199),
          ]
        : draft.syncRecords,
  });

  const canAccess = useCallback(
    (nav: NavSection): boolean => {
      if (nav === 'platform') return currentUser.role === 'super_admin';
      if (currentUser.role === 'super_admin' || currentUser.role === 'owner') {
        if (nav === 'ai') return db.platform.allowAiGlobally && currentBusiness.aiEnabled;
        return true;
      }
      const p = currentUser.permissions;
      switch (nav) {
        case 'billing':
        case 'orders':
          return true;
        case 'dashboard':
          return p.canViewReports;
        case 'products':
          return p.canManageProducts;
        case 'inventory':
          return p.canManageInventory;
        case 'customers':
          return p.canManageCustomers;
        case 'reports':
          return p.canViewReports;
        case 'customizer':
          return p.canCustomizeBilling;
        case 'ai':
          return db.platform.allowAiGlobally && currentBusiness.aiEnabled && p.canUseAI;
        case 'settings':
          return p.canAccessSettings;
      }
    },
    [currentUser, currentBusiness.aiEnabled, db.platform.allowAiGlobally]
  );

  // Ensure activeNav remains authorized after role change or disabling AI
  useEffect(() => {
    if (!canAccess(activeNav)) {
      setActiveNav('billing');
    }
  }, [activeNav, canAccess]);

  const clearCart = useCallback(() => {
    setCart([]);
    setSelectedCustomerId(null);
    setOrderDiscountValue(0);
    setOrderDiscountType('percent');
    setOrderNotes('');
    setResumedOrderId(null);
    if (activeConfig) {
      setOrderMode(activeConfig.orderModes[0] ?? 'Standard');
      const defaults: Record<string, string | boolean> = {};
      activeConfig.orderFields.forEach((f) => {
        defaults[f.key] = f.defaultValue ?? (f.type === 'checkbox' ? false : '');
      });
      setOrderFieldValues(defaults);
    }
  }, [activeConfig]);

  const switchUser = useCallback(
    (userId: string) => {
      const user = db.users.find((u) => u.id === userId && u.active);
      if (!user) return;
      const targetBizId =
        user.role === 'super_admin'
          ? session.businessId
          : user.businessId ?? db.businesses[0].id;
      const targetBiz = db.businesses.find((b) => b.id === targetBizId) ?? db.businesses[0];
      const targetOutletId = user.outletId ?? targetBiz.activeOutletId;
      setSession({ userId: user.id, businessId: targetBiz.id, outletId: targetOutletId });
      setCart([]);
      setResumedOrderId(null);
      setBillingCategoryFilter('all');
      if (user.role === 'cashier') setActiveNav('billing');
      notify(`Signed in as ${user.name} (${user.role.replace('_', ' ')})`);
    },
    [db.users, db.businesses, session.businessId, notify]
  );

  const verifyAndSwitchUser = useCallback(
    (emailOrId: string, pin: string) => {
      const user = db.users.find(
        (u) =>
          u.active &&
          (u.id === emailOrId || u.email.toLowerCase() === emailOrId.trim().toLowerCase())
      );
      if (!user) return { ok: false, error: 'Account not found or inactive.' };
      if (user.pin !== pin.trim()) return { ok: false, error: 'Incorrect PIN.' };
      switchUser(user.id);
      return { ok: true };
    },
    [db.users, switchUser]
  );

  const switchBusiness = useCallback(
    (businessId: string) => {
      const biz = db.businesses.find((b) => b.id === businessId);
      if (!biz) return;
      // If current user is locked to another business, switch to that business's owner so demo workspace stays seamless
      const matchingUser =
        currentUser.role === 'super_admin' || currentUser.businessId === biz.id
          ? currentUser
          : db.users.find((u) => u.businessId === biz.id && u.role === 'owner' && u.active) ?? currentUser;
      setSession({
        userId: matchingUser.id,
        businessId: biz.id,
        outletId: biz.activeOutletId,
      });
      setCart([]);
      setSelectedCustomerId(null);
      setOrderDiscountValue(0);
      setOrderNotes('');
      setResumedOrderId(null);
      setBillingCategoryFilter('all');
      notify(`Switched workspace to ${biz.name}`);
    },
    [db.businesses, db.users, currentUser, notify]
  );

  const switchOutlet = useCallback(
    (outletId: string) => {
      const outlet = businessOutlets.find((o) => o.id === outletId);
      if (!outlet) return;
      setSession((prev) => ({ ...prev, outletId: outlet.id }));
      setDb((prev) => ({
        ...prev,
        businesses: prev.businesses.map((b) =>
          b.id === currentBusiness.id ? { ...b, activeOutletId: outlet.id } : b
        ),
      }));
      notify(`Active outlet: ${outlet.name}`);
    },
    [businessOutlets, currentBusiness.id, notify]
  );

  const addToCart = useCallback(
    (
      product: Product,
      opts?: { quantity?: number; selectedVariants?: Record<string, string>; note?: string }
    ) => {
      if (!product.available) {
        notify(`${product.name} is currently unavailable.`, 'warning');
        return;
      }
      const selectedVariants = opts?.selectedVariants ?? {};
      const qty = Math.max(product.isWeightBased ? 0.01 : 1, opts?.quantity ?? 1);
      const note = (opts?.note ?? '').trim();

      let variantDelta = 0;
      for (const group of product.variants) {
        const chosen = selectedVariants[group.name];
        if (!chosen) continue;
        const parts = chosen.split(', ');
        for (const pLabel of parts) {
          const opt = group.options.find((o) => o.label === pLabel);
          if (opt) variantDelta = roundMoney(variantDelta + opt.priceDelta);
        }
      }

      const variantKey = Object.entries(selectedVariants)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => `${k}=${v}`)
        .join('|');
      const cartKey = `${product.id}::${variantKey}::${note}`;
      const unitPrice = roundMoney(Math.max(0, product.sellingPrice + variantDelta));
      const taxRate = product.taxRateOverride ?? currentBusiness.defaultTaxRate;

      setCart((prev) => {
        const existing = prev.find((i) => i.cartKey === cartKey);
        if (existing) {
          return prev.map((i) =>
            i.cartKey === cartKey ? { ...i, quantity: roundMoney(i.quantity + qty) } : i
          );
        }
        return [
          ...prev,
          {
            cartKey,
            productId: product.id,
            productName: product.name,
            categoryId: product.categoryId,
            sku: product.sku,
            unit: product.unit,
            isWeightBased: product.isWeightBased,
            isService: product.isService,
            basePrice: product.sellingPrice,
            variantDelta,
            unitPrice,
            purchasePrice: product.purchasePrice,
            quantity: roundMoney(qty),
            selectedVariants,
            note,
            discountType: 'percent',
            discountValue: 0,
            taxRate,
          },
        ];
      });
    },
    [currentBusiness.defaultTaxRate, notify]
  );

  const updateCartItem = useCallback((cartKey: string, patch: Partial<CartItem>) => {
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.cartKey !== cartKey) return item;
          const next = { ...item, ...patch };
          if (next.quantity <= 0) return null;
          next.quantity = roundMoney(next.quantity);
          return next;
        })
        .filter((x): x is CartItem => x !== null)
    );
  }, []);

  const removeCartItem = useCallback((cartKey: string) => {
    setCart((prev) => prev.filter((i) => i.cartKey !== cartKey));
  }, []);

  const holdOrDraftCart = useCallback(
    (status: 'held' | 'draft'): Order | null => {
      if (cart.length === 0) {
        notify('Add at least one item before saving.', 'warning');
        return null;
      }
      const now = new Date().toISOString();
      const totals = computeCartTotals(
        cart,
        orderDiscountType,
        orderDiscountValue,
        currentBusiness.taxInclusive
      );
      const customer = selectedCustomerId
        ? businessCustomers.find((c) => c.id === selectedCustomerId) ?? null
        : null;

      const labelValues: Record<string, string | boolean> = {};
      activeConfig.orderFields
        .filter((f) => f.visible)
        .forEach((f) => {
          const val = orderFieldValues[f.key];
          if (val !== undefined && val !== '' && val !== false) {
            labelValues[f.label] = val;
          }
        });

      const existing = resumedOrderId ? db.orders.find((o) => o.id === resumedOrderId) : null;
      const order: Order = {
        id: existing ? existing.id : generateId('ord'),
        businessId: currentBusiness.id,
        outletId: currentOutlet.id,
        outletName: currentOutlet.name,
        invoiceNumber: existing
          ? existing.invoiceNumber
          : `${status === 'held' ? 'HOLD' : 'DRFT'}-${currentBusiness.nextInvoiceNumber}`,
        configVersion: activeConfig.version,
        status,
        orderMode,
        orderFieldValues: labelValues,
        customerId: customer?.id ?? null,
        customerSnapshot: customer
          ? { name: customer.name, phone: customer.phone, email: customer.email }
          : null,
        cashierId: currentUser.id,
        cashierName: currentUser.name,
        items: totals.items,
        subtotal: totals.subtotal,
        itemDiscountTotal: totals.itemDiscountTotal,
        orderDiscountType,
        orderDiscountValue,
        orderDiscountAmount: totals.orderDiscountAmount,
        taxableAmount: totals.taxableAmount,
        taxTotal: totals.taxTotal,
        taxInclusive: currentBusiness.taxInclusive,
        grandTotal: totals.grandTotal,
        payments: [],
        amountPaid: 0,
        changeDue: 0,
        balanceDue: totals.grandTotal,
        paymentStatus: 'unpaid',
        notes: orderNotes.trim(),
        createdAt: existing ? existing.createdAt : now,
        updatedAt: now,
      };

      setDb((prev) => {
        const orders = existing
          ? prev.orders.map((o) => (o.id === existing.id ? order : o))
          : [order, ...prev.orders];
        const businesses = existing
          ? prev.businesses
          : prev.businesses.map((b) =>
              b.id === currentBusiness.id
                ? { ...b, nextInvoiceNumber: b.nextInvoiceNumber + 1 }
                : b
            );
        return appendAudit(
          { ...prev, orders, businesses },
          `order.${status}`,
          'order',
          order.id,
          `${status === 'held' ? 'Held' : 'Saved draft'} ${order.invoiceNumber}`
        );
      });

      clearCart();
      notify(
        status === 'held'
          ? `Order placed on hold (${order.invoiceNumber}).`
          : `Draft saved (${order.invoiceNumber}).`,
        'success'
      );
      return order;
    },
    [
      cart,
      orderDiscountType,
      orderDiscountValue,
      currentBusiness,
      currentOutlet,
      selectedCustomerId,
      businessCustomers,
      activeConfig,
      orderFieldValues,
      resumedOrderId,
      db.orders,
      orderMode,
      currentUser,
      orderNotes,
      clearCart,
      notify,
    ]
  );

  const resumeOrder = useCallback(
    (orderId: string) => {
      const order = businessOrders.find(
        (o) => o.id === orderId && (o.status === 'held' || o.status === 'draft')
      );
      if (!order) return;

      const restored: CartItem[] = order.items.map((item, idx) => ({
        cartKey: `${item.productId}::resumed_${idx}`,
        productId: item.productId,
        productName: item.productName,
        categoryId: item.categoryId,
        sku: item.sku,
        unit: item.unit,
        isWeightBased: item.unit === 'kg' || item.unit === 'g' || item.unit === 'ltr',
        isService: item.unit === 'hr' || item.unit === 'session',
        basePrice: item.unitPrice,
        variantDelta: 0,
        unitPrice: item.unitPrice,
        purchasePrice: item.purchasePrice,
        quantity: item.quantity,
        selectedVariants: { ...item.selectedVariants },
        note: item.note,
        discountType: item.discountType,
        discountValue: item.discountValue,
        taxRate: item.taxRate,
      }));

      setCart(restored);
      setOrderMode(order.orderMode);
      setSelectedCustomerId(order.customerId);
      setOrderDiscountType(order.orderDiscountType);
      setOrderDiscountValue(order.orderDiscountValue);
      setOrderNotes(order.notes);
      setResumedOrderId(order.id);
      const mappedFields: Record<string, string | boolean> = {};
      activeConfig.orderFields.forEach((f) => {
        mappedFields[f.key] =
          order.orderFieldValues[f.label] ?? f.defaultValue ?? (f.type === 'checkbox' ? false : '');
      });
      setOrderFieldValues(mappedFields);
      setActiveNav('billing');
      notify(`Resumed ${order.invoiceNumber}`);
    },
    [businessOrders, activeConfig.orderFields, notify]
  );

  const completeCheckout = useCallback(
    (payments: PaymentRecord[]): { ok: boolean; order?: Order; error?: string } => {
      if (cart.length === 0) {
        return { ok: false, error: 'Cart is empty.' };
      }

      // Validate mandatory custom order fields
      for (const field of activeConfig.orderFields) {
        if (field.visible && field.required) {
          const val = orderFieldValues[field.key];
          if (val === undefined || val === '' || val === false) {
            return { ok: false, error: `"${field.label}" is required before checkout.` };
          }
        }
      }

      // Enforce discount cap for employees
      if (!currentUser.permissions.canDiscount && orderDiscountValue > 0) {
        return { ok: false, error: 'Your role does not allow applying discounts.' };
      }
      if (
        orderDiscountType === 'percent' &&
        orderDiscountValue > currentUser.permissions.maxDiscountPercent
      ) {
        return {
          ok: false,
          error: `Discount exceeds your limit (${currentUser.permissions.maxDiscountPercent}%).`,
        };
      }

      const totals = computeCartTotals(
        cart,
        orderDiscountType,
        orderDiscountValue,
        currentBusiness.taxInclusive
      );

      const validPayments = payments.filter((p) => Number.isFinite(p.amount) && p.amount > 0);
      const paySummary = derivePaymentSummary(totals.grandTotal, validPayments);
      const hasCreditRecord = validPayments.some((p) => p.method === 'credit');

      if (paySummary.balanceDue > 0 && !selectedCustomerId && !hasCreditRecord) {
        return {
          ok: false,
          error: 'Record full confirmed payment, select a customer for credit balance, or mark a Pay Later line.',
        };
      }

      const now = new Date().toISOString();
      const customer = selectedCustomerId
        ? businessCustomers.find((c) => c.id === selectedCustomerId) ?? null
        : null;

      const labelValues: Record<string, string | boolean> = {};
      activeConfig.orderFields
        .filter((f) => f.visible)
        .forEach((f) => {
          const val = orderFieldValues[f.key];
          if (val !== undefined && val !== '' && val !== false) {
            labelValues[f.label] = val;
          }
        });

      const invoiceNumber = `${currentBusiness.invoicePrefix}-${currentBusiness.nextInvoiceNumber}`;
      const order: Order = {
        id: resumedOrderId ?? generateId('ord'),
        businessId: currentBusiness.id,
        outletId: currentOutlet.id,
        outletName: currentOutlet.name,
        invoiceNumber,
        configVersion: activeConfig.version,
        status: 'completed',
        orderMode,
        orderFieldValues: labelValues,
        customerId: customer?.id ?? null,
        customerSnapshot: customer
          ? { name: customer.name, phone: customer.phone, email: customer.email }
          : null,
        cashierId: currentUser.id,
        cashierName: currentUser.name,
        items: totals.items,
        subtotal: totals.subtotal,
        itemDiscountTotal: totals.itemDiscountTotal,
        orderDiscountType,
        orderDiscountValue,
        orderDiscountAmount: totals.orderDiscountAmount,
        taxableAmount: totals.taxableAmount,
        taxTotal: totals.taxTotal,
        taxInclusive: currentBusiness.taxInclusive,
        grandTotal: totals.grandTotal,
        payments: validPayments.map((p) => ({
          ...p,
          id: p.id || generateId('pay'),
          recordedAt: now,
          recordedBy: currentUser.name,
        })),
        amountPaid: paySummary.amountPaid,
        changeDue: paySummary.changeDue,
        balanceDue: paySummary.balanceDue,
        paymentStatus: paySummary.paymentStatus,
        notes: orderNotes.trim(),
        createdAt: now,
        updatedAt: now,
      };

      setDb((prev) => {
        const movements = [...prev.inventoryMovements];
        const qtyUsedByProduct = new Map<string, number>();
        for (const item of order.items) {
          qtyUsedByProduct.set(
            item.productId,
            roundMoney((qtyUsedByProduct.get(item.productId) ?? 0) + item.quantity)
          );
        }

        const products = prev.products.map((prod) => {
          const used = qtyUsedByProduct.get(prod.id);
          if (!used || !currentBusiness.trackInventory || !prod.trackStock || prod.isService) {
            return prod;
          }
          const newQty = roundMoney(Math.max(0, prod.stockQty - used));
          movements.unshift({
            id: generateId('mov'),
            businessId: currentBusiness.id,
            outletId: currentOutlet.id,
            productId: prod.id,
            productName: prod.name,
            type: 'sale',
            quantityDelta: -used,
            previousQty: prod.stockQty,
            newQty,
            reason: `Sold on ${invoiceNumber}`,
            referenceId: order.id,
            userId: currentUser.id,
            userName: currentUser.name,
            createdAt: now,
          });
          return { ...prod, stockQty: newQty, updatedAt: now };
        });

        const customers = customer
          ? prev.customers.map((c) => {
              if (c.id !== customer.id) return c;
              const earned = currentBusiness.loyaltyEnabled
                ? Math.floor(order.grandTotal * currentBusiness.loyaltyPointsPerUnit)
                : 0;
              return {
                ...c,
                totalSpent: roundMoney(c.totalSpent + order.grandTotal),
                outstandingBalance: roundMoney(c.outstandingBalance + order.balanceDue),
                orderCount: c.orderCount + 1,
                loyaltyPoints: c.loyaltyPoints + earned,
                updatedAt: now,
              };
            })
          : prev.customers;

        const orders = resumedOrderId
          ? prev.orders.map((o) => (o.id === resumedOrderId ? order : o))
          : [order, ...prev.orders];

        const businesses = prev.businesses.map((b) =>
          b.id === currentBusiness.id
            ? { ...b, nextInvoiceNumber: b.nextInvoiceNumber + 1, updatedAt: now }
            : b
        );

        return appendAudit(
          { ...prev, orders, products, inventoryMovements: movements, customers, businesses },
          'order.completed',
          'order',
          order.id,
          `Completed ${invoiceNumber} (${paySummary.paymentStatus}, ${currentBusiness.currencySymbol}${order.grandTotal.toFixed(2)})`
        );
      });

      clearCart();
      return { ok: true, order };
    },
    [
      cart,
      activeConfig,
      orderFieldValues,
      currentUser,
      orderDiscountValue,
      orderDiscountType,
      currentBusiness,
      currentOutlet,
      selectedCustomerId,
      businessCustomers,
      resumedOrderId,
      orderMode,
      orderNotes,
      clearCart,
    ]
  );

  const recordAdditionalPayment = useCallback(
    (orderId: string, payment: Omit<PaymentRecord, 'id' | 'recordedAt' | 'recordedBy'>) => {
      const target = businessOrders.find((o) => o.id === orderId && o.status === 'completed');
      if (!target || payment.amount <= 0) return;
      const now = new Date().toISOString();
      const newPay: PaymentRecord = {
        ...payment,
        id: generateId('pay'),
        recordedAt: now,
        recordedBy: currentUser.name,
      };
      const updatedPayments = [...target.payments, newPay];
      const summary = derivePaymentSummary(target.grandTotal, updatedPayments);
      const balanceReduction = roundMoney(target.balanceDue - summary.balanceDue);

      setDb((prev) =>
        appendAudit(
          {
            ...prev,
            orders: prev.orders.map((o) =>
              o.id === orderId
                ? {
                    ...o,
                    payments: updatedPayments,
                    amountPaid: summary.amountPaid,
                    changeDue: summary.changeDue,
                    balanceDue: summary.balanceDue,
                    paymentStatus: summary.paymentStatus,
                    updatedAt: now,
                  }
                : o
            ),
            customers: target.customerId
              ? prev.customers.map((c) =>
                  c.id === target.customerId
                    ? {
                        ...c,
                        outstandingBalance: roundMoney(Math.max(0, c.outstandingBalance - balanceReduction)),
                        updatedAt: now,
                      }
                    : c
                )
              : prev.customers,
          },
          'payment.recorded',
          'order',
          orderId,
          `Recorded ${currentBusiness.currencySymbol}${payment.amount.toFixed(2)} via ${payment.method} on ${target.invoiceNumber}`
        )
      );
      notify(`Payment recorded for ${target.invoiceNumber}.`, 'success');
    },
    [businessOrders, currentUser.name, currentBusiness.currencySymbol, notify]
  );

  const cancelOrder = useCallback(
    (orderId: string, reason: string) => {
      const target = businessOrders.find((o) => o.id === orderId);
      if (!target || target.status === 'cancelled' || target.status === 'refunded') return;
      if (target.status === 'completed' && !currentUser.permissions.canCancelOrder) {
        notify('Authorization required to cancel completed orders.', 'error');
        return;
      }
      const now = new Date().toISOString();
      setDb((prev) => {
        const movements = [...prev.inventoryMovements];
        let products = prev.products;
        if (target.status === 'completed' && currentBusiness.trackInventory) {
          products = prev.products.map((prod) => {
            const qty = target.items
              .filter((i) => i.productId === prod.id)
              .reduce((s, i) => s + i.quantity, 0);
            if (!qty || !prod.trackStock || prod.isService) return prod;
            const newQty = roundMoney(prod.stockQty + qty);
            movements.unshift({
              id: generateId('mov'),
              businessId: currentBusiness.id,
              outletId: target.outletId,
              productId: prod.id,
              productName: prod.name,
              type: 'refund',
              quantityDelta: qty,
              previousQty: prod.stockQty,
              newQty,
              reason: `Cancelled ${target.invoiceNumber}`,
              referenceId: target.id,
              userId: currentUser.id,
              userName: currentUser.name,
              createdAt: now,
            });
            return { ...prod, stockQty: newQty, updatedAt: now };
          });
        }

        const customers =
          target.status === 'completed' && target.customerId
            ? prev.customers.map((c) =>
                c.id === target.customerId
                  ? {
                      ...c,
                      totalSpent: roundMoney(Math.max(0, c.totalSpent - target.grandTotal)),
                      outstandingBalance: roundMoney(Math.max(0, c.outstandingBalance - target.balanceDue)),
                      orderCount: Math.max(0, c.orderCount - 1),
                      updatedAt: now,
                    }
                  : c
              )
            : prev.customers;

        return appendAudit(
          {
            ...prev,
            products,
            inventoryMovements: movements,
            customers,
            orders: prev.orders.map((o) =>
              o.id === orderId
                ? {
                    ...o,
                    status: 'cancelled',
                    cancelledReason: reason.trim() || 'Cancelled by authorized user',
                    cancelledBy: currentUser.name,
                    updatedAt: now,
                  }
                : o
            ),
          },
          'order.cancelled',
          'order',
          orderId,
          `Cancelled ${target.invoiceNumber}: ${reason.trim() || 'No reason given'}`
        );
      });
      notify(`Order ${target.invoiceNumber} cancelled.`);
    },
    [businessOrders, currentUser, currentBusiness, notify]
  );

  const refundOrder = useCallback(
    (orderId: string, reason: string) => {
      const target = businessOrders.find((o) => o.id === orderId && o.status === 'completed');
      if (!target) return;
      if (!currentUser.permissions.canRefundOrder) {
        notify('Authorization required to refund orders.', 'error');
        return;
      }
      const now = new Date().toISOString();
      setDb((prev) => {
        const movements = [...prev.inventoryMovements];
        const products = currentBusiness.trackInventory
          ? prev.products.map((prod) => {
              const qty = target.items
                .filter((i) => i.productId === prod.id)
                .reduce((s, i) => s + i.quantity, 0);
              if (!qty || !prod.trackStock || prod.isService) return prod;
              const newQty = roundMoney(prod.stockQty + qty);
              movements.unshift({
                id: generateId('mov'),
                businessId: currentBusiness.id,
                outletId: target.outletId,
                productId: prod.id,
                productName: prod.name,
                type: 'refund',
                quantityDelta: qty,
                previousQty: prod.stockQty,
                newQty,
                reason: `Refunded ${target.invoiceNumber}`,
                referenceId: target.id,
                userId: currentUser.id,
                userName: currentUser.name,
                createdAt: now,
              });
              return { ...prod, stockQty: newQty, updatedAt: now };
            })
          : prev.products;

        const customers = target.customerId
          ? prev.customers.map((c) =>
              c.id === target.customerId
                ? {
                    ...c,
                    totalSpent: roundMoney(Math.max(0, c.totalSpent - target.grandTotal)),
                    outstandingBalance: roundMoney(Math.max(0, c.outstandingBalance - target.balanceDue)),
                    updatedAt: now,
                  }
                : c
            )
          : prev.customers;

        return appendAudit(
          {
            ...prev,
            products,
            inventoryMovements: movements,
            customers,
            orders: prev.orders.map((o) =>
              o.id === orderId
                ? {
                    ...o,
                    status: 'refunded',
                    paymentStatus: 'refunded',
                    balanceDue: 0,
                    refundedReason: reason.trim() || 'Customer return',
                    refundedAt: now,
                    updatedAt: now,
                  }
                : o
            ),
          },
          'order.refunded',
          'order',
          orderId,
          `Refunded ${target.invoiceNumber}: ${reason.trim() || 'Customer return'}`
        );
      });
      notify(`Refund issued for ${target.invoiceNumber} and stock restored.`);
    },
    [businessOrders, currentUser, currentBusiness, notify]
  );

  // Printing with idempotency key to prevent accidental duplicates (never creates a second invoice)
  const printOrder = useCallback(
    async (
      order: Order,
      opts?: { printerId?: string; templateId?: string; isReprint?: boolean; allowDuplicate?: boolean }
    ) => {
      const printer =
        businessPrinters.find((p) => p.id === (opts?.printerId ?? currentOutlet.printerId)) ??
        businessPrinters.find((p) => p.isPreferred) ??
        businessPrinters[0];
      const template =
        businessReceiptTemplates.find((r) => r.id === opts?.templateId) ?? defaultReceiptTemplate;

      const baseKey = `${order.id}::${printer.id}::initial`;
      const alreadyPrinted = businessPrintJobs.find(
        (j) => j.idempotencyKey === baseKey && j.status === 'printed'
      );

      if (alreadyPrinted && !opts?.isReprint && !opts?.allowDuplicate) {
        return { ok: false, job: alreadyPrinted, duplicateBlocked: true };
      }

      const now = new Date().toISOString();
      const job: PrintJob = {
        id: generateId('job'),
        businessId: currentBusiness.id,
        orderId: order.id,
        invoiceNumber: order.invoiceNumber,
        printerId: printer.id,
        printerName: printer.name,
        protocol: printer.protocol,
        idempotencyKey: opts?.isReprint || opts?.allowDuplicate ? `${order.id}::reprint::${Date.now()}` : baseKey,
        status: 'printing',
        attempts: 1,
        isReprint: Boolean(opts?.isReprint || alreadyPrinted),
        byteLength: 0,
        createdAt: now,
        updatedAt: now,
      };

      setDb((prev) => ({ ...prev, printJobs: [job, ...prev.printJobs.slice(0, 99)] }));

      const adapter = getPrinterAdapter(printer.protocol);
      const effectiveTemplate: ReceiptTemplate = { ...template, paperWidth: printer.paperWidth };
      const result = await adapter.print(printer, order, currentBusiness, effectiveTemplate);

      const finishedJob: PrintJob = {
        ...job,
        status: result.ok ? 'printed' : 'failed',
        byteLength: result.byteLength,
        errorMessage: result.error,
        updatedAt: new Date().toISOString(),
      };

      setDb((prev) => ({
        ...prev,
        printJobs: prev.printJobs.map((j) => (j.id === job.id ? finishedJob : j)),
        printers: prev.printers.map((p) =>
          p.id === printer.id
            ? {
                ...p,
                status: result.ok ? 'connected' : 'error',
                lastConnectedAt: result.ok ? finishedJob.updatedAt : p.lastConnectedAt,
              }
            : p
        ),
      }));

      if (result.ok) {
        notify(`Sent ${order.invoiceNumber} to ${printer.name}.`, 'success');
      } else {
        notify(result.error ?? 'Print failed. Invoice remains saved safely.', 'error');
      }
      return { ok: result.ok, job: finishedJob };
    },
    [
      businessPrinters,
      businessReceiptTemplates,
      businessPrintJobs,
      currentOutlet.printerId,
      defaultReceiptTemplate,
      currentBusiness,
      notify,
    ]
  );

  const retryPrintJob = useCallback(
    async (jobId: string) => {
      const job = businessPrintJobs.find((j) => j.id === jobId);
      if (!job) return;
      const order = businessOrders.find((o) => o.id === job.orderId);
      const printer = businessPrinters.find((p) => p.id === job.printerId) ?? businessPrinters[0];
      if (!order || !printer) {
        notify('Original order or printer no longer available.', 'error');
        return;
      }
      const adapter = getPrinterAdapter(printer.protocol);
      const result = await adapter.print(printer, order, currentBusiness, {
        ...defaultReceiptTemplate,
        paperWidth: printer.paperWidth,
      });
      setDb((prev) => ({
        ...prev,
        printJobs: prev.printJobs.map((j) =>
          j.id === jobId
            ? {
                ...j,
                attempts: j.attempts + 1,
                status: result.ok ? 'printed' : 'failed',
                byteLength: result.byteLength,
                errorMessage: result.error,
                updatedAt: new Date().toISOString(),
              }
            : j
        ),
      }));
      notify(
        result.ok
          ? `Retried ${job.invoiceNumber} successfully.`
          : result.error ?? 'Retry failed.',
        result.ok ? 'success' : 'error'
      );
    },
    [businessPrintJobs, businessOrders, businessPrinters, currentBusiness, defaultReceiptTemplate, notify]
  );

  const clearCompletedPrintJobs = useCallback(() => {
    setDb((prev) => ({
      ...prev,
      printJobs: prev.printJobs.filter(
        (j) => j.businessId !== currentBusiness.id || j.status === 'failed'
      ),
    }));
  }, [currentBusiness.id]);

  const savePrinter = useCallback(
    (input: Omit<PrinterDevice, 'id' | 'businessId'> & { id?: string }) => {
      setDb((prev) => {
        const id = input.id ?? generateId('prt');
        const nextDevice: PrinterDevice = { ...input, id, businessId: currentBusiness.id };
        const base = input.isPreferred
          ? prev.printers.map((p) =>
              p.businessId === currentBusiness.id ? { ...p, isPreferred: false } : p
            )
          : prev.printers;
        const exists = base.some((p) => p.id === id);
        return {
          ...prev,
          printers: exists ? base.map((p) => (p.id === id ? nextDevice : p)) : [...base, nextDevice],
        };
      });
      notify(`Saved printer "${input.name}".`, 'success');
    },
    [currentBusiness.id, notify]
  );

  const deletePrinter = useCallback(
    (printerId: string) => {
      if (businessPrinters.length <= 1) {
        notify('Keep at least one printer profile configured.', 'warning');
        return;
      }
      setDb((prev) => ({ ...prev, printers: prev.printers.filter((p) => p.id !== printerId) }));
      notify('Printer removed.');
    },
    [businessPrinters.length, notify]
  );

  const updatePrinterStatus = useCallback((printerId: string, status: PrinterDevice['status']) => {
    setDb((prev) => ({
      ...prev,
      printers: prev.printers.map((p) =>
        p.id === printerId
          ? { ...p, status, lastConnectedAt: status === 'connected' ? new Date().toISOString() : p.lastConnectedAt }
          : p
      ),
    }));
  }, []);

  const saveCategory = useCallback(
    (cat: { id?: string; name: string; color: Category['color']; active?: boolean }) => {
      const name = cat.name.trim();
      if (!name) return;
      setDb((prev) => {
        if (cat.id) {
          return {
            ...prev,
            categories: prev.categories.map((c) =>
              c.id === cat.id ? { ...c, name, color: cat.color, active: cat.active ?? c.active } : c
            ),
          };
        }
        const created: Category = {
          id: generateId('cat'),
          businessId: currentBusiness.id,
          name,
          color: cat.color,
          sortOrder: businessCategories.length,
          active: true,
        };
        return { ...prev, categories: [...prev.categories, created] };
      });
      notify(`Saved category "${name}".`, 'success');
    },
    [currentBusiness.id, businessCategories.length, notify]
  );

  const deleteCategory = useCallback(
    (categoryId: string) => {
      const inUse = businessProducts.some((p) => p.categoryId === categoryId);
      if (inUse) {
        notify('Move or delete products in this category before removing it.', 'warning');
        return;
      }
      setDb((prev) => ({ ...prev, categories: prev.categories.filter((c) => c.id !== categoryId) }));
      if (billingCategoryFilter === categoryId) setBillingCategoryFilter('all');
      notify('Category deleted.');
    },
    [businessProducts, billingCategoryFilter, notify]
  );

  const reorderCategories = useCallback((orderedIds: string[]) => {
    const orderMap = new Map(orderedIds.map((id, idx) => [id, idx]));
    setDb((prev) => ({
      ...prev,
      categories: prev.categories.map((c) =>
        orderMap.has(c.id) ? { ...c, sortOrder: orderMap.get(c.id)! } : c
      ),
    }));
  }, []);

  const saveProduct = useCallback(
    (input: Omit<Product, 'id' | 'businessId' | 'updatedAt' | 'sortOrder'> & { id?: string }) => {
      const now = new Date().toISOString();
      setDb((prev) => {
        if (input.id) {
          return appendAudit(
            {
              ...prev,
              products: prev.products.map((p) =>
                p.id === input.id ? { ...p, ...input, id: input.id, updatedAt: now } : p
              ),
            },
            'product.updated',
            'product',
            input.id,
            `Updated product ${input.name}`
          );
        }
        const created: Product = {
          ...input,
          id: generateId('prd'),
          businessId: currentBusiness.id,
          sortOrder: businessProducts.length,
          updatedAt: now,
        };
        return appendAudit(
          { ...prev, products: [...prev.products, created] },
          'product.created',
          'product',
          created.id,
          `Added product ${created.name}`
        );
      });
      notify(`Saved "${input.name}".`, 'success');
    },
    [currentBusiness.id, businessProducts.length, notify]
  );

  const deleteProduct = useCallback(
    (productId: string) => {
      setDb((prev) => ({ ...prev, products: prev.products.filter((p) => p.id !== productId) }));
      notify('Product removed. Historical invoices remain intact.');
    },
    [notify]
  );

  const reorderProducts = useCallback((orderedIds: string[]) => {
    const orderMap = new Map(orderedIds.map((id, idx) => [id, idx]));
    setDb((prev) => ({
      ...prev,
      products: prev.products.map((p) =>
        orderMap.has(p.id) ? { ...p, sortOrder: orderMap.get(p.id)! } : p
      ),
    }));
  }, []);

  const bulkImportProducts = useCallback(
    (
      items: Array<{
        name: string;
        categoryName: string;
        sku?: string;
        barcode?: string;
        unit?: Product['unit'];
        purchasePrice: number;
        sellingPrice: number;
        stockQty: number;
        minStockLevel?: number;
        isWeightBased?: boolean;
        isService?: boolean;
      }>
    ) => {
      const valid = items.filter((i) => i.name.trim().length > 0);
      if (valid.length === 0) return 0;
      const now = new Date().toISOString();

      setDb((prev) => {
        const categories = [...prev.categories];
        const catMap = new Map(
          categories
            .filter((c) => c.businessId === currentBusiness.id)
            .map((c) => [c.name.toLowerCase(), c.id])
        );
        const colors: Category['color'][] = ['blue', 'emerald', 'amber', 'indigo', 'teal', 'slate', 'rose', 'stone'];
        const existingCount = prev.products.filter((p) => p.businessId === currentBusiness.id).length;

        const createdProducts: Product[] = valid.map((item, idx) => {
          const catLabel = item.categoryName.trim() || 'General';
          let catId = catMap.get(catLabel.toLowerCase());
          if (!catId) {
            const newCat: Category = {
              id: generateId('cat'),
              businessId: currentBusiness.id,
              name: catLabel,
              color: colors[catMap.size % colors.length],
              sortOrder: catMap.size,
              active: true,
            };
            categories.push(newCat);
            catMap.set(catLabel.toLowerCase(), newCat.id);
            catId = newCat.id;
          }
          const unit = (item.unit ?? 'pcs') as Product['unit'];
          const isService = Boolean(item.isService || unit === 'hr' || unit === 'session');
          const isWeightBased = Boolean(item.isWeightBased || unit === 'kg' || unit === 'g' || unit === 'ltr');

          return {
            id: generateId('prd'),
            businessId: currentBusiness.id,
            categoryId: catId,
            name: item.name.trim(),
            sku: item.sku?.trim() || `IMP-${existingCount + idx + 1}`,
            barcode: item.barcode?.trim() || '',
            buttonColor: colors[idx % colors.length],
            unit,
            isWeightBased,
            isService,
            purchasePrice: roundMoney(Math.max(0, item.purchasePrice || 0)),
            sellingPrice: roundMoney(Math.max(0, item.sellingPrice || 0)),
            taxRateOverride: null,
            trackStock: currentBusiness.trackInventory && !isService,
            stockQty: roundMoney(Math.max(0, item.stockQty || 0)),
            minStockLevel: roundMoney(Math.max(0, item.minStockLevel ?? 5)),
            available: true,
            variants: [],
            customAttributes: {},
            sortOrder: existingCount + idx,
            updatedAt: now,
          };
        });

        return appendAudit(
          { ...prev, categories, products: [...prev.products, ...createdProducts] },
          'product.bulk_import',
          'product',
          currentBusiness.id,
          `Imported ${createdProducts.length} products`
        );
      });
      notify(`Imported ${valid.length} products.`, 'success');
      return valid.length;
    },
    [currentBusiness, notify]
  );

  const adjustStock = useCallback(
    (
      productId: string,
      type: 'in' | 'out' | 'adjustment',
      quantity: number,
      reason: string,
      unitCost?: number
    ) => {
      const prod = businessProducts.find((p) => p.id === productId);
      if (!prod || !Number.isFinite(quantity)) return;
      const now = new Date().toISOString();
      const previousQty = prod.stockQty;
      const newQty =
        type === 'in'
          ? roundMoney(previousQty + Math.abs(quantity))
          : type === 'out'
            ? roundMoney(Math.max(0, previousQty - Math.abs(quantity)))
            : roundMoney(Math.max(0, quantity));
      const delta = roundMoney(newQty - previousQty);

      setDb((prev) =>
        appendAudit(
          {
            ...prev,
            products: prev.products.map((p) =>
              p.id === productId ? { ...p, stockQty: newQty, updatedAt: now } : p
            ),
            inventoryMovements: [
              {
                id: generateId('mov'),
                businessId: currentBusiness.id,
                outletId: currentOutlet.id,
                productId: prod.id,
                productName: prod.name,
                type,
                quantityDelta: delta,
                previousQty,
                newQty,
                unitCost,
                reason: reason.trim() || `Manual stock ${type}`,
                userId: currentUser.id,
                userName: currentUser.name,
                createdAt: now,
              },
              ...prev.inventoryMovements,
            ],
          },
          `inventory.${type}`,
          'product',
          productId,
          `${prod.name}: ${previousQty} -> ${newQty} ${prod.unit}`
        )
      );
      notify(`Stock updated for ${prod.name}: ${newQty} ${prod.unit}.`, 'success');
    },
    [businessProducts, currentBusiness.id, currentOutlet.id, currentUser, notify]
  );

  const saveSupplier = useCallback(
    (input: Omit<Supplier, 'id' | 'businessId'> & { id?: string }) => {
      setDb((prev) => {
        if (input.id) {
          return {
            ...prev,
            suppliers: prev.suppliers.map((s) => (s.id === input.id ? { ...s, ...input } : s)),
          };
        }
        return {
          ...prev,
          suppliers: [...prev.suppliers, { ...input, id: generateId('sup'), businessId: currentBusiness.id }],
        };
      });
      notify(`Saved supplier "${input.name}".`, 'success');
    },
    [currentBusiness.id, notify]
  );

  const deleteSupplier = useCallback(
    (supplierId: string) => {
      setDb((prev) => ({ ...prev, suppliers: prev.suppliers.filter((s) => s.id !== supplierId) }));
      notify('Supplier removed.');
    },
    [notify]
  );

  const recordPurchase = useCallback(
    (input: {
      supplierId: string;
      invoiceRef: string;
      notes: string;
      items: Array<{ productId: string; quantity: number; unitCost: number }>;
    }) => {
      const supplier = businessSuppliers.find((s) => s.id === input.supplierId);
      const validLines = input.items
        .filter((l) => l.quantity > 0)
        .map((l) => {
          const prod = businessProducts.find((p) => p.id === l.productId);
          return prod
            ? {
                productId: prod.id,
                productName: prod.name,
                quantity: roundMoney(l.quantity),
                unitCost: roundMoney(l.unitCost),
                lineTotal: roundMoney(l.quantity * l.unitCost),
              }
            : null;
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
      if (!supplier || validLines.length === 0) return;

      const now = new Date().toISOString();
      const totalAmount = roundMoney(validLines.reduce((s, l) => s + l.lineTotal, 0));
      const purchaseId = generateId('pur');

      setDb((prev) => {
        const movements = [...prev.inventoryMovements];
        const products = prev.products.map((p) => {
          const line = validLines.find((l) => l.productId === p.id);
          if (!line) return p;
          const newQty = roundMoney(p.stockQty + line.quantity);
          movements.unshift({
            id: generateId('mov'),
            businessId: currentBusiness.id,
            outletId: currentOutlet.id,
            productId: p.id,
            productName: p.name,
            type: 'in',
            quantityDelta: line.quantity,
            previousQty: p.stockQty,
            newQty,
            unitCost: line.unitCost,
            reason: `Purchase ${input.invoiceRef || purchaseId} (${supplier.name})`,
            referenceId: purchaseId,
            userId: currentUser.id,
            userName: currentUser.name,
            createdAt: now,
          });
          return { ...p, stockQty: newQty, purchasePrice: line.unitCost || p.purchasePrice, updatedAt: now };
        });

        return appendAudit(
          {
            ...prev,
            products,
            inventoryMovements: movements,
            purchases: [
              {
                id: purchaseId,
                businessId: currentBusiness.id,
                outletId: currentOutlet.id,
                supplierId: supplier.id,
                supplierName: supplier.name,
                invoiceRef: input.invoiceRef.trim() || `PO-${Date.now().toString().slice(-4)}`,
                items: validLines,
                totalAmount,
                notes: input.notes.trim(),
                userId: currentUser.id,
                createdAt: now,
              },
              ...prev.purchases,
            ],
          },
          'purchase.recorded',
          'purchase',
          purchaseId,
          `Recorded purchase from ${supplier.name} (${currentBusiness.currencySymbol}${totalAmount.toFixed(2)})`
        );
      });
      notify('Purchase recorded and inventory updated.', 'success');
    },
    [businessSuppliers, businessProducts, currentBusiness, currentOutlet.id, currentUser, notify]
  );

  const saveCustomer = useCallback(
    (input: { id?: string; name: string; phone: string; email: string; address: string; notes: string }): Customer => {
      const now = new Date().toISOString();
      const existing = input.id ? db.customers.find((c) => c.id === input.id) : null;
      const customer: Customer = existing
        ? { ...existing, ...input, name: input.name.trim(), updatedAt: now }
        : {
            id: generateId('cus'),
            businessId: currentBusiness.id,
            name: input.name.trim(),
            phone: input.phone.trim(),
            email: input.email.trim(),
            address: input.address.trim(),
            notes: input.notes.trim(),
            loyaltyPoints: 0,
            outstandingBalance: 0,
            totalSpent: 0,
            orderCount: 0,
            createdAt: now,
            updatedAt: now,
          };

      setDb((prev) => ({
        ...prev,
        customers: existing
          ? prev.customers.map((c) => (c.id === existing.id ? customer : c))
          : [customer, ...prev.customers],
      }));
      notify(`Saved customer "${customer.name}".`, 'success');
      return customer;
    },
    [db.customers, currentBusiness.id, notify]
  );

  const deleteCustomer = useCallback(
    (customerId: string) => {
      setDb((prev) => ({ ...prev, customers: prev.customers.filter((c) => c.id !== customerId) }));
      if (selectedCustomerId === customerId) setSelectedCustomerId(null);
      notify('Customer removed.');
    },
    [selectedCustomerId, notify]
  );

  const saveAndPublishConfig = useCallback(
    (
      draft: Omit<BusinessConfig, 'id' | 'businessId' | 'version' | 'createdAt' | 'publishedAt' | 'status'>,
      note: string
    ) => {
      const now = new Date().toISOString();
      const maxVersion = businessConfigs.reduce((m, c) => Math.max(m, c.version), 0);
      const nextVersion = maxVersion + 1;
      const nextConfig: BusinessConfig = {
        ...draft,
        id: generateId('cfg'),
        businessId: currentBusiness.id,
        version: nextVersion,
        status: 'published',
        note: note.trim() || `Published v${nextVersion}`,
        createdAt: now,
        publishedAt: now,
      };
      setDb((prev) =>
        appendAudit(
          {
            ...prev,
            businessConfigs: [nextConfig, ...prev.businessConfigs],
            businesses: prev.businesses.map((b) =>
              b.id === currentBusiness.id
                ? { ...b, activeConfigVersion: nextVersion, updatedAt: now }
                : b
            ),
          },
          'config.published',
          'business_config',
          nextConfig.id,
          `Published billing layout v${nextVersion}: ${nextConfig.note}`
        )
      );
      notify(`Published layout configuration v${nextVersion}.`, 'success');
    },
    [businessConfigs, currentBusiness.id, notify]
  );

  const revertToConfigVersion = useCallback(
    (version: number) => {
      const exists = businessConfigs.find((c) => c.version === version);
      if (!exists) return;
      setDb((prev) =>
        appendAudit(
          {
            ...prev,
            businesses: prev.businesses.map((b) =>
              b.id === currentBusiness.id ? { ...b, activeConfigVersion: version } : b
            ),
          },
          'config.reverted',
          'business_config',
          exists.id,
          `Reverted active layout to v${version}`
        )
      );
      notify(`Active billing layout set to v${version}.`, 'success');
    },
    [businessConfigs, currentBusiness.id, notify]
  );

  const saveReceiptTemplate = useCallback(
    (template: ReceiptTemplate) => {
      setDb((prev) => {
        const base = template.isDefault
          ? prev.receiptTemplates.map((r) =>
              r.businessId === currentBusiness.id ? { ...r, isDefault: false } : r
            )
          : prev.receiptTemplates;
        const exists = base.some((r) => r.id === template.id);
        return {
          ...prev,
          receiptTemplates: exists
            ? base.map((r) => (r.id === template.id ? template : r))
            : [...base, template],
        };
      });
      notify(`Saved receipt template "${template.name}".`, 'success');
    },
    [currentBusiness.id, notify]
  );

  const updateBusiness = useCallback(
    (patch: Partial<Business>) => {
      setDb((prev) => ({
        ...prev,
        businesses: prev.businesses.map((b) =>
          b.id === currentBusiness.id ? { ...b, ...patch, updatedAt: new Date().toISOString() } : b
        ),
      }));
      notify('Business settings saved.', 'success');
    },
    [currentBusiness.id, notify]
  );

  const createBusinessFromTemplateAction = useCallback(
    (params: {
      name: string;
      templateId: BusinessTypeId;
      currencySymbol: string;
      currencyCode: string;
      address: string;
      phone: string;
      gstin: string;
    }) => {
      const bundle = buildBusinessFromTemplate(params);
      const newOwner: User = {
        id: generateId('usr'),
        businessId: bundle.business.id,
        outletId: bundle.outlet.id,
        name: `${params.name.trim()} Owner`,
        email: `owner@${bundle.business.invoicePrefix.toLowerCase()}.local`,
        pin: '1234',
        role: 'owner',
        active: true,
        permissions: { ...OWNER_PERMISSIONS },
        createdAt: bundle.business.createdAt,
      };
      const newCashier: User = {
        id: generateId('usr'),
        businessId: bundle.business.id,
        outletId: bundle.outlet.id,
        name: 'Counter Cashier',
        email: `cashier@${bundle.business.invoicePrefix.toLowerCase()}.local`,
        pin: '5678',
        role: 'cashier',
        active: true,
        permissions: { ...CASHIER_PERMISSIONS },
        createdAt: bundle.business.createdAt,
      };

      setDb((prev) => ({
        ...prev,
        businesses: [...prev.businesses, bundle.business],
        outlets: [...prev.outlets, bundle.outlet],
        users: [...prev.users, newOwner, newCashier],
        businessConfigs: [...prev.businessConfigs, bundle.config],
        categories: [...prev.categories, ...bundle.categories],
        products: [...prev.products, ...bundle.products],
        receiptTemplates: [...prev.receiptTemplates, bundle.receiptTemplate],
        printers: [...prev.printers, ...bundle.printers],
      }));

      setSession({
        userId: currentUser.role === 'super_admin' ? currentUser.id : newOwner.id,
        businessId: bundle.business.id,
        outletId: bundle.outlet.id,
      });
      clearCart();
      setBillingCategoryFilter('all');
      setActiveNav('billing');
      notify(`Created "${bundle.business.name}" workspace.`, 'success');
    },
    [currentUser, clearCart, notify]
  );

  const applyTemplateToCurrentBusiness = useCallback(
    (templateId: BusinessTypeId) => {
      const bundle = buildBusinessFromTemplate({
        id: currentBusiness.id,
        name: currentBusiness.name,
        templateId,
        address: currentBusiness.address,
        phone: currentBusiness.phone,
        email: currentBusiness.email,
        gstin: currentBusiness.gstin,
        currencySymbol: currentBusiness.currencySymbol,
        currencyCode: currentBusiness.currencyCode,
        invoicePrefix: currentBusiness.invoicePrefix,
      });
      const nextVersion = businessConfigs.reduce((m, c) => Math.max(m, c.version), 0) + 1;
      const versionedConfig: BusinessConfig = {
        ...bundle.config,
        version: nextVersion,
        note: `Applied ${templateId} template`,
      };

      setDb((prev) =>
        appendAudit(
          {
            ...prev,
            businesses: prev.businesses.map((b) =>
              b.id === currentBusiness.id
                ? {
                    ...b,
                    businessType: templateId,
                    trackInventory: bundle.business.trackInventory,
                    defaultTaxRate: bundle.business.defaultTaxRate,
                    taxName: bundle.business.taxName,
                    taxInclusive: bundle.business.taxInclusive,
                    activeConfigVersion: nextVersion,
                    updatedAt: new Date().toISOString(),
                  }
                : b
            ),
            businessConfigs: [versionedConfig, ...prev.businessConfigs],
            categories: [
              ...prev.categories.filter((c) => c.businessId !== currentBusiness.id),
              ...bundle.categories,
            ],
            products: [
              ...prev.products.filter((p) => p.businessId !== currentBusiness.id),
              ...bundle.products,
            ],
            receiptTemplates: [
              ...prev.receiptTemplates.map((r) =>
                r.businessId === currentBusiness.id ? { ...r, isDefault: false } : r
              ),
              bundle.receiptTemplate,
            ],
          },
          'template.applied',
          'business',
          currentBusiness.id,
          `Applied template "${templateId}" as v${nextVersion}`
        )
      );
      clearCart();
      setBillingCategoryFilter('all');
      notify('Industry template applied. Existing invoices remain unchanged.', 'success');
    },
    [currentBusiness, businessConfigs, clearCart, notify]
  );

  const applyAiSetupProposal = useCallback(
    (proposal: AiSetupProposal, mode: 'replace' | 'merge') => {
      const now = new Date().toISOString();
      const colors: Category['color'][] = ['blue', 'emerald', 'amber', 'indigo', 'teal', 'rose', 'slate', 'stone'];
      const toColor = (raw?: string, idx = 0): Category['color'] =>
        colors.includes(raw as Category['color']) ? (raw as Category['color']) : colors[idx % colors.length];

      setDb((prev) => {
        const existingCats =
          mode === 'merge' ? prev.categories.filter((c) => c.businessId === currentBusiness.id) : [];
        const otherCats = prev.categories.filter((c) => c.businessId !== currentBusiness.id);
        const catMap = new Map(existingCats.map((c) => [c.name.toLowerCase(), c.id]));
        const nextCats = [...existingCats];

        (proposal.categories ?? []).forEach((c, idx) => {
          const nm = c.name?.trim();
          if (!nm || catMap.has(nm.toLowerCase())) return;
          const created: Category = {
            id: generateId('cat'),
            businessId: currentBusiness.id,
            name: nm,
            color: toColor(c.color, idx),
            sortOrder: nextCats.length,
            active: true,
          };
          nextCats.push(created);
          catMap.set(nm.toLowerCase(), created.id);
        });

        if (nextCats.length === 0) {
          const fallback: Category = {
            id: generateId('cat'),
            businessId: currentBusiness.id,
            name: 'General',
            color: 'slate',
            sortOrder: 0,
            active: true,
          };
          nextCats.push(fallback);
          catMap.set('general', fallback.id);
        }

        const existingProds =
          mode === 'merge' ? prev.products.filter((p) => p.businessId === currentBusiness.id) : [];
        const otherProds = prev.products.filter((p) => p.businessId !== currentBusiness.id);
        const validUnits: Product['unit'][] = ['pcs', 'kg', 'g', 'ltr', 'ml', 'box', 'hr', 'session'];

        const addedProds: Product[] = (proposal.products ?? []).map((p, idx) => {
          const cKey = (p.categoryName ?? '').trim().toLowerCase();
          const catId = catMap.get(cKey) ?? nextCats[0].id;
          const unit = validUnits.includes(p.unit as Product['unit'])
            ? (p.unit as Product['unit'])
            : 'pcs';
          const isService = Boolean(p.isService);
          return {
            id: generateId('prd'),
            businessId: currentBusiness.id,
            categoryId: catId,
            name: p.name.trim(),
            sku: `AI-${existingProds.length + idx + 1}`,
            barcode: '',
            buttonColor: toColor(undefined, idx),
            unit,
            isWeightBased: Boolean(p.isWeightBased),
            isService,
            purchasePrice: 0,
            sellingPrice: roundMoney(Math.max(0, Number(p.suggestedPrice) || 0)),
            taxRateOverride: null,
            trackStock: Boolean(proposal.trackInventory ?? currentBusiness.trackInventory) && !isService,
            stockQty: isService ? 0 : 20,
            minStockLevel: isService ? 0 : 5,
            available: true,
            variants: (p.variants ?? [])
              .filter((v) => v.name && Array.isArray(v.options) && v.options.length > 0)
              .map((v) => ({
                name: v.name,
                required: true,
                options: v.options.map((o) => ({ label: o, priceDelta: 0 })),
              })),
            customAttributes: {},
            sortOrder: existingProds.length + idx,
            updatedAt: now,
          };
        });

        const nextVersion = businessConfigs.reduce((m, c) => Math.max(m, c.version), 0) + 1;
        const layout =
          proposal.billingLayout === 'compact' || proposal.billingLayout === 'list'
            ? proposal.billingLayout
            : 'grid';
        const nextConfig: BusinessConfig = {
          ...activeConfig,
          id: generateId('cfg'),
          version: nextVersion,
          status: 'published',
          billingLayout: layout,
          orderModes:
            proposal.orderModes && proposal.orderModes.length > 0
              ? proposal.orderModes
              : activeConfig.orderModes,
          orderFields:
            proposal.orderFields && proposal.orderFields.length > 0
              ? proposal.orderFields.map((f) => ({
                  id: generateId('fld'),
                  key: f.label.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
                  label: f.label,
                  type: ['text', 'number', 'select', 'checkbox'].includes(f.type) ? f.type : 'text',
                  required: Boolean(f.required),
                  visible: true,
                  options: f.options,
                }))
              : activeConfig.orderFields,
          categoryOrder: nextCats.map((c) => c.id),
          note: `Owner-approved AI setup (${mode})`,
          createdAt: now,
          publishedAt: now,
        };

        return appendAudit(
          {
            ...prev,
            businesses: prev.businesses.map((b) =>
              b.id === currentBusiness.id
                ? {
                    ...b,
                    trackInventory: proposal.trackInventory ?? b.trackInventory,
                    defaultTaxRate:
                      typeof proposal.suggestedTaxRate === 'number'
                        ? proposal.suggestedTaxRate
                        : b.defaultTaxRate,
                    activeConfigVersion: nextVersion,
                    updatedAt: now,
                  }
                : b
            ),
            businessConfigs: [nextConfig, ...prev.businessConfigs],
            categories: [...otherCats, ...nextCats],
            products: [...otherProds, ...existingProds, ...addedProds],
            receiptTemplates: prev.receiptTemplates.map((r) =>
              r.id === defaultReceiptTemplate.id
                ? {
                    ...r,
                    footerMessage: proposal.receiptFooter || r.footerMessage,
                    returnPolicy: proposal.returnPolicy || r.returnPolicy,
                  }
                : r
            ),
            aiLogs: [
              {
                id: generateId('ail'),
                businessId: currentBusiness.id,
                userId: currentUser.id,
                feature: 'setup',
                promptSummary: `Applied AI setup (${addedProds.length} products, ${mode})`,
                approved: true,
                createdAt: now,
              },
              ...prev.aiLogs,
            ],
          },
          'ai.setup_applied',
          'business_config',
          nextConfig.id,
          `Owner approved AI setup v${nextVersion} (${mode}, ${addedProds.length} items)`
        );
      });

      clearCart();
      setBillingCategoryFilter('all');
      notify('AI configuration approved and applied.', 'success');
    },
    [currentBusiness, businessConfigs, activeConfig, defaultReceiptTemplate.id, currentUser.id, clearCart, notify]
  );

  const logAiAction = useCallback(
    (feature: AiLog['feature'], promptSummary: string, approved: boolean) => {
      setDb((prev) => ({
        ...prev,
        aiLogs: [
          {
            id: generateId('ail'),
            businessId: currentBusiness.id,
            userId: currentUser.id,
            feature,
            promptSummary: promptSummary.slice(0, 140),
            approved,
            createdAt: new Date().toISOString(),
          },
          ...prev.aiLogs.slice(0, 99),
        ],
      }));
    },
    [currentBusiness.id, currentUser.id]
  );

  const saveOutlet = useCallback(
    (input: { id?: string; name: string; address: string; phone: string; printerId?: string; active: boolean }) => {
      setDb((prev) => {
        if (input.id) {
          return {
            ...prev,
            outlets: prev.outlets.map((o) => (o.id === input.id ? { ...o, ...input } : o)),
          };
        }
        return {
          ...prev,
          outlets: [...prev.outlets, { ...input, id: generateId('out'), businessId: currentBusiness.id }],
        };
      });
      notify(`Saved outlet "${input.name}".`, 'success');
    },
    [currentBusiness.id, notify]
  );

  const saveUser = useCallback(
    (input: {
      id?: string;
      name: string;
      email: string;
      pin: string;
      role: Exclude<UserRole, 'super_admin'>;
      outletId: string;
      active: boolean;
      permissions: User['permissions'];
    }) => {
      setDb((prev) => {
        if (input.id) {
          return {
            ...prev,
            users: prev.users.map((u) => (u.id === input.id ? { ...u, ...input } : u)),
          };
        }
        return {
          ...prev,
          users: [
            ...prev.users,
            { ...input, id: generateId('usr'), businessId: currentBusiness.id, createdAt: new Date().toISOString() },
          ],
        };
      });
      notify(`Saved team member "${input.name}".`, 'success');
    },
    [currentBusiness.id, notify]
  );

  const deleteUser = useCallback(
    (userId: string) => {
      if (userId === currentUser.id) {
        notify('You cannot delete the currently signed-in account.', 'warning');
        return;
      }
      setDb((prev) => ({ ...prev, users: prev.users.filter((u) => u.id !== userId) }));
      notify('Team member removed.');
    },
    [currentUser.id, notify]
  );

  const updatePlatformSettings = useCallback(
    (patch: Partial<PosDatabase['platform']>) => {
      setDb((prev) => ({ ...prev, platform: { ...prev.platform, ...patch } }));
      notify('Platform settings saved.', 'success');
    },
    [notify]
  );

  const updateBusinessAdmin = useCallback(
    (businessId: string, patch: Partial<Pick<Business, 'plan' | 'active' | 'aiEnabled'>>) => {
      setDb((prev) => ({
        ...prev,
        businesses: prev.businesses.map((b) => (b.id === businessId ? { ...b, ...patch } : b)),
      }));
      notify('Business account updated.', 'success');
    },
    [notify]
  );

  const exportDatabase = useCallback(() => db, [db]);

  const importDatabase = useCallback(
    (incoming: PosDatabase): { ok: boolean; error?: string } => {
      if (!incoming || !Array.isArray(incoming.businesses) || incoming.businesses.length === 0) {
        return { ok: false, error: 'Backup file is missing required business data.' };
      }
      setDb(incoming);
      setSession(loadInitialSession(incoming));
      clearCart();
      notify('Backup restored successfully.', 'success');
      return { ok: true };
    },
    [clearCart, notify]
  );

  const resetDemoData = useCallback(() => {
    const fresh = createSeedDatabase();
    setDb(fresh);
    setSession(loadInitialSession(fresh));
    clearCart();
    setBillingCategoryFilter('all');
    notify('Workspace reset to default starter data.');
  }, [clearCart, notify]);

  const markLocalRecordsSynced = useCallback(() => {
    setDb((prev) => ({
      ...prev,
      syncRecords: prev.syncRecords.map((r) =>
        r.businessId === currentBusiness.id ? { ...r, status: 'synced' } : r
      ),
    }));
    notify('Local backup checkpoint marked complete.', 'success');
  }, [currentBusiness.id, notify]);

  const value: PosContextValue = {
    db,
    currentUser,
    currentBusiness,
    currentOutlet,
    activeConfig,
    defaultReceiptTemplate,
    businessOutlets,
    businessUsers,
    businessConfigs,
    businessCategories,
    businessProducts,
    businessCustomers,
    businessOrders,
    businessMovements,
    businessSuppliers,
    businessPurchases,
    businessReceiptTemplates,
    businessPrinters,
    businessPrintJobs,
    businessAuditLogs,
    activeNav,
    setActiveNav,
    billingCategoryFilter,
    setBillingCategoryFilter,
    isDark,
    toggleTheme: () => setIsDark((d) => !d),
    isOnline,
    toasts,
    notify,
    dismissToast,
    switchUser,
    verifyAndSwitchUser,
    switchBusiness,
    switchOutlet,
    canAccess,
    cart,
    orderMode,
    setOrderMode,
    orderFieldValues,
    setOrderFieldValues,
    selectedCustomerId,
    setSelectedCustomerId,
    orderDiscountType,
    setOrderDiscountType,
    orderDiscountValue,
    setOrderDiscountValue,
    orderNotes,
    setOrderNotes,
    resumedOrderId,
    addToCart,
    updateCartItem,
    removeCartItem,
    clearCart,
    holdOrDraftCart,
    resumeOrder,
    completeCheckout,
    recordAdditionalPayment,
    cancelOrder,
    refundOrder,
    printOrder,
    retryPrintJob,
    clearCompletedPrintJobs,
    savePrinter,
    deletePrinter,
    updatePrinterStatus,
    saveCategory,
    deleteCategory,
    reorderCategories,
    saveProduct,
    deleteProduct,
    reorderProducts,
    bulkImportProducts,
    adjustStock,
    saveSupplier,
    deleteSupplier,
    recordPurchase,
    saveCustomer,
    deleteCustomer,
    saveAndPublishConfig,
    revertToConfigVersion,
    saveReceiptTemplate,
    updateBusiness,
    createBusinessFromTemplate: createBusinessFromTemplateAction,
    applyTemplateToCurrentBusiness,
    applyAiSetupProposal,
    logAiAction,
    saveOutlet,
    saveUser,
    deleteUser,
    updatePlatformSettings,
    updateBusinessAdmin,
    exportDatabase,
    importDatabase,
    resetDemoData,
    markLocalRecordsSynced,
  };

  return <PosContext.Provider value={value}>{children}</PosContext.Provider>;
};

export function usePos(): PosContextValue {
  const ctx = useContext(PosContext);
  if (!ctx) throw new Error('usePos must be used within PosProvider');
  return ctx;
}
