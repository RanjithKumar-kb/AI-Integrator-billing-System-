import {
  Business,
  BusinessConfig,
  BusinessTypeId,
  Category,
  Customer,
  InventoryMovement,
  Order,
  Outlet,
  PaymentMethod,
  PosDatabase,
  PrinterDevice,
  Product,
  ReceiptTemplate,
  Supplier,
  User,
  UserPermissions,
} from '../types/pos';
import { INDUSTRY_TEMPLATES, getTemplateById } from './templates';
import { computeCartTotals, derivePaymentSummary, generateId, roundMoney } from '../utils/billing';

export const OWNER_PERMISSIONS: UserPermissions = {
  canDiscount: true,
  maxDiscountPercent: 100,
  canCancelOrder: true,
  canRefundOrder: true,
  canViewReports: true,
  canManageProducts: true,
  canManageInventory: true,
  canManageCustomers: true,
  canUseAI: true,
  canAccessSettings: true,
  canEditReceipt: true,
  canCustomizeBilling: true,
};

export const CASHIER_PERMISSIONS: UserPermissions = {
  canDiscount: true,
  maxDiscountPercent: 10,
  canCancelOrder: false,
  canRefundOrder: false,
  canViewReports: false,
  canManageProducts: false,
  canManageInventory: false,
  canManageCustomers: true,
  canUseAI: false,
  canAccessSettings: false,
  canEditReceipt: false,
  canCustomizeBilling: false,
};

function isAndroidBrowser(): boolean {
  return typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent || '');
}

export interface BuiltBusinessBundle {
  business: Business;
  outlet: Outlet;
  config: BusinessConfig;
  categories: Category[];
  products: Product[];
  receiptTemplate: ReceiptTemplate;
  printer: PrinterDevice;
  printers: PrinterDevice[];
}

export function buildBusinessFromTemplate(params: {
  id?: string;
  name: string;
  templateId: BusinessTypeId;
  address?: string;
  phone?: string;
  email?: string;
  gstin?: string;
  currencySymbol?: string;
  currencyCode?: string;
  invoicePrefix?: string;
  outletName?: string;
}): BuiltBusinessBundle {
  const tpl = getTemplateById(params.templateId);
  const now = new Date().toISOString();
  const businessId = params.id ?? generateId('biz');
  const outletId = generateId('out');
  const isAndroid = isAndroidBrowser();
  const rawbtPrinterId = generateId('prt');
  const systemPrinterId = generateId('prt');
  const printerId = isAndroid ? rawbtPrinterId : systemPrinterId;

  const categories: Category[] = tpl.categories.map((c, idx) => ({
    id: generateId('cat'),
    businessId,
    name: c.name,
    color: c.color,
    sortOrder: idx,
    active: true,
  }));

  const catIdByName = new Map(categories.map((c) => [c.name, c.id]));

  const products: Product[] = tpl.products.map((p, idx) => ({
    id: generateId('prd'),
    businessId,
    categoryId: catIdByName.get(p.category) ?? categories[0].id,
    name: p.name,
    sku: p.sku,
    barcode: p.barcode ?? '',
    imageUrl: p.imageUrl,
    buttonColor: p.buttonColor,
    unit: p.unit,
    isWeightBased: Boolean(p.isWeightBased),
    isService: Boolean(p.isService),
    purchasePrice: p.purchasePrice,
    sellingPrice: p.sellingPrice,
    taxRateOverride: null,
    trackStock: tpl.trackInventory && !p.isService,
    stockQty: p.stockQty,
    minStockLevel: p.minStockLevel,
    available: true,
    variants: p.variants ?? [],
    customAttributes: p.customAttributes ?? {},
    sortOrder: idx,
    updatedAt: now,
  }));

  const config: BusinessConfig = {
    id: generateId('cfg'),
    businessId,
    version: 1,
    status: 'published',
    billingLayout: tpl.billingLayout,
    columns: tpl.columns,
    buttonSize: 'md',
    showImages: params.templateId === 'clothing',
    showStock: tpl.trackInventory,
    showSku: false,
    categoryPosition: 'top',
    orderModes: [...tpl.orderModes],
    orderFields: tpl.orderFields.map((f) => ({ ...f, id: generateId('fld') })),
    categoryOrder: categories.map((c) => c.id),
    note: `Initial published layout from ${tpl.name} template`,
    publishedAt: now,
    createdAt: now,
  };

  const prefix =
    params.invoicePrefix ??
    params.name
      .replace(/[^A-Za-z]/g, '')
      .slice(0, 3)
      .toUpperCase()
      .padEnd(2, 'X');

  const business: Business = {
    id: businessId,
    name: params.name,
    businessType: tpl.id,
    address: params.address ?? '412 Mercer Avenue, Suite 100',
    phone: params.phone ?? '+1 (555) 234-8910',
    email: params.email ?? 'desk@store.local',
    gstin: params.gstin ?? '',
    currencySymbol: params.currencySymbol ?? '$',
    currencyCode: params.currencyCode ?? 'USD',
    taxName: tpl.taxName,
    defaultTaxRate: tpl.defaultTaxRate,
    taxInclusive: tpl.taxInclusive,
    invoicePrefix: prefix,
    nextInvoiceNumber: 1001,
    trackInventory: tpl.trackInventory,
    loyaltyEnabled: true,
    loyaltyPointsPerUnit: 1,
    aiEnabled: true,
    plan: 'Local Free',
    active: true,
    activeConfigVersion: 1,
    activeOutletId: outletId,
    createdAt: now,
    updatedAt: now,
  };

  const outlet: Outlet = {
    id: outletId,
    businessId,
    name: params.outletName ?? 'Main Counter',
    address: business.address,
    phone: business.phone,
    printerId,
    active: true,
  };

  const receiptTemplate: ReceiptTemplate = {
    id: generateId('rcp'),
    businessId,
    name: `${tpl.name} Thermal 80mm`,
    paperWidth: 80,
    isDefault: true,
    headerAlignment: 'center',
    fontSize: 'md',
    boldHeader: true,
    logoPlacement: 'top',
    showAddress: true,
    showPhone: true,
    showGstin: Boolean(business.gstin),
    showInvoiceNumber: true,
    showDateTime: true,
    showCashier: true,
    showCustomer: true,
    showOrderFields: true,
    showSku: false,
    showItemDiscount: true,
    showTaxBreakdown: true,
    showPaymentDetails: true,
    showQrCode: true,
    qrLabel: 'Scan for invoice reference',
    qrPayloadTemplate: 'INV:{{invoice}}|TOTAL:{{total}}|STORE:{{store}}',
    showBarcode: true,
    returnPolicy: tpl.returnPolicy,
    footerMessage: tpl.receiptFooter,
    thankYouMessage: tpl.thankYouMessage,
  };

  const rawbtPrinter: PrinterDevice = {
    id: rawbtPrinterId,
    businessId,
    outletId,
    name: 'Bluetooth Printer (RawBT Bridge)',
    address: 'rawbt://paired-bluetooth',
    protocol: 'android_rawbt',
    paperWidth: 58,
    encoding: 'UTF-8',
    commandMode: 'budget_escpos',
    mtuChunkSize: 20,
    packetDelayMs: 22,
    isPreferred: isAndroid,
    autoReconnect: true,
    status: 'connected',
    lastConnectedAt: now,
    vendorNote: 'Pre-configured RawBT bridge for Android Bluetooth Classic (SPP) 58mm/80mm printers.',
  };

  const systemPrinter: PrinterDevice = {
    id: systemPrinterId,
    businessId,
    outletId,
    name: 'System Thermal / PDF Print',
    address: 'local://system-print',
    protocol: 'browser_print',
    paperWidth: 80,
    encoding: 'UTF-8',
    commandMode: 'standard_escpos',
    isPreferred: !isAndroid,
    autoReconnect: true,
    status: 'connected',
    lastConnectedAt: now,
    vendorNote: 'Prints to any OS-installed 58mm/80mm thermal printer or saves as PDF.',
  };

  const preferredPrinter = isAndroid ? rawbtPrinter : systemPrinter;
  const printers = isAndroid ? [rawbtPrinter, systemPrinter] : [systemPrinter, rawbtPrinter];

  return {
    business,
    outlet,
    config,
    categories,
    products,
    receiptTemplate,
    printer: preferredPrinter,
    printers,
  };
}

function makeSeedOrders(
  bundle: BuiltBusinessBundle,
  customers: Customer[],
  cashiers: Array<{ id: string; name: string }>
): Order[] {
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  const hourMs = 60 * 60 * 1000;
  const methods: PaymentMethod[] = ['card', 'upi', 'cash', 'card', 'upi', 'bank_transfer'];

  const specs: Array<{
    daysAgo: number;
    hourOffset: number;
    picks: Array<{ idx: number; qty: number; variants?: Record<string, string> }>;
    customerIdx: number | null;
    cashierIdx: number;
    methodIdx: number;
    orderDiscPct?: number;
    partialRatio?: number;
    status?: 'completed' | 'held';
    orderMode?: string;
    orderFields?: Record<string, string | boolean>;
  }> = [
    { daysAgo: 0, hourOffset: 1, picks: [{ idx: 0, qty: 2, variants: { Size: 'M', Colour: 'Sky Blue' } }, { idx: 8, qty: 1, variants: { Colour: 'Black' } }], customerIdx: 0, cashierIdx: 1, methodIdx: 0 },
    { daysAgo: 0, hourOffset: 3, picks: [{ idx: 3, qty: 1, variants: { Size: '42' } }, { idx: 9, qty: 1 }], customerIdx: 1, cashierIdx: 0, methodIdx: 1 },
    { daysAgo: 0, hourOffset: 4, picks: [{ idx: 1, qty: 3, variants: { Size: 'L', Colour: 'White' } }], customerIdx: null, cashierIdx: 1, methodIdx: 2, orderDiscPct: 5 },
    { daysAgo: 0, hourOffset: 2, picks: [{ idx: 2, qty: 1, variants: { Waist: '32', Fit: 'Slim' } }, { idx: 4, qty: 1, variants: { Size: 'L', Colour: 'Sand' } }], customerIdx: 2, cashierIdx: 1, methodIdx: 0, status: 'held', orderMode: 'Alteration', orderFields: { salesperson: 'Nadia' } },
    { daysAgo: 1, hourOffset: 2, picks: [{ idx: 2, qty: 2, variants: { Waist: '32', Fit: 'Straight' } }, { idx: 0, qty: 1, variants: { Size: 'L', Colour: 'White' } }], customerIdx: 2, cashierIdx: 0, methodIdx: 1 },
    { daysAgo: 1, hourOffset: 5, picks: [{ idx: 5, qty: 2, variants: { Waist: '34', Colour: 'Khaki' } }], customerIdx: 3, cashierIdx: 1, methodIdx: 2, partialRatio: 0.5 },
    { daysAgo: 2, hourOffset: 1, picks: [{ idx: 4, qty: 2, variants: { Size: 'M', Colour: 'Navy' } }, { idx: 1, qty: 2, variants: { Size: 'M', Colour: 'Black' } }], customerIdx: 0, cashierIdx: 1, methodIdx: 3 },
    { daysAgo: 3, hourOffset: 4, picks: [{ idx: 7, qty: 1, variants: { Waist: '32' } }, { idx: 0, qty: 1, variants: { Size: 'M', Colour: 'Charcoal' } }], customerIdx: 1, cashierIdx: 0, methodIdx: 5 },
    { daysAgo: 4, hourOffset: 3, picks: [{ idx: 3, qty: 2, variants: { Size: '43' } }], customerIdx: null, cashierIdx: 1, methodIdx: 0 },
    { daysAgo: 5, hourOffset: 2, picks: [{ idx: 6, qty: 2, variants: { Size: 'L', Colour: 'Forest' } }, { idx: 9, qty: 2 }], customerIdx: 3, cashierIdx: 0, methodIdx: 4 },
    { daysAgo: 6, hourOffset: 5, picks: [{ idx: 2, qty: 1, variants: { Waist: '30', Fit: 'Slim' } }, { idx: 5, qty: 1, variants: { Waist: '30', Colour: 'Slate' } }], customerIdx: 2, cashierIdx: 1, methodIdx: 2 },
    { daysAgo: 8, hourOffset: 2, picks: [{ idx: 0, qty: 3, variants: { Size: 'XL', Colour: 'White' } }], customerIdx: 0, cashierIdx: 0, methodIdx: 1, orderDiscPct: 10 },
    { daysAgo: 10, hourOffset: 4, picks: [{ idx: 3, qty: 1, variants: { Size: '41' } }, { idx: 8, qty: 1, variants: { Colour: 'Espresso' } }], customerIdx: null, cashierIdx: 1, methodIdx: 0 },
    { daysAgo: 12, hourOffset: 1, picks: [{ idx: 1, qty: 4, variants: { Size: 'M', Colour: 'Heather' } }, { idx: 6, qty: 1, variants: { Size: 'M', Colour: 'Navy' } }], customerIdx: 1, cashierIdx: 1, methodIdx: 2 },
  ];

  let invoiceSeq = 1001;
  const orders: Order[] = [];

  for (const spec of specs) {
    const createdAt = new Date(now - spec.daysAgo * dayMs - spec.hourOffset * hourMs).toISOString();
    const cartItems = spec.picks
      .map((pick) => {
        const prod = bundle.products[pick.idx];
        if (!prod) return null;
        return {
          cartKey: `${prod.id}_${pick.idx}`,
          productId: prod.id,
          productName: prod.name,
          categoryId: prod.categoryId,
          sku: prod.sku,
          unit: prod.unit,
          isWeightBased: prod.isWeightBased,
          isService: prod.isService,
          basePrice: prod.sellingPrice,
          variantDelta: 0,
          unitPrice: prod.sellingPrice,
          purchasePrice: prod.purchasePrice,
          quantity: pick.qty,
          selectedVariants: pick.variants ?? {},
          note: '',
          discountType: 'percent' as const,
          discountValue: 0,
          taxRate: prod.taxRateOverride ?? bundle.business.defaultTaxRate,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const totals = computeCartTotals(
      cartItems,
      'percent',
      spec.orderDiscPct ?? 0,
      bundle.business.taxInclusive
    );
    const cashier = cashiers[spec.cashierIdx] ?? cashiers[0];
    const customer = spec.customerIdx !== null ? customers[spec.customerIdx] : null;
    const isHeld = spec.status === 'held';
    const method = methods[spec.methodIdx % methods.length];
    const paidAmt = isHeld
      ? 0
      : spec.partialRatio
        ? roundMoney(totals.grandTotal * spec.partialRatio)
        : totals.grandTotal;

    const payments = isHeld
      ? []
      : [
          {
            id: generateId('pay'),
            method,
            amount: paidAmt,
            reference: method === 'cash' ? '' : `REF-${invoiceSeq}`,
            recordedAt: createdAt,
            recordedBy: cashier.name,
            confirmed: true,
          },
        ];

    const paySummary = derivePaymentSummary(totals.grandTotal, payments);

    orders.push({
      id: generateId('ord'),
      businessId: bundle.business.id,
      outletId: bundle.outlet.id,
      outletName: bundle.outlet.name,
      invoiceNumber: `${bundle.business.invoicePrefix}-${invoiceSeq++}`,
      configVersion: 1,
      status: isHeld ? 'held' : 'completed',
      orderMode: spec.orderMode ?? bundle.config.orderModes[0],
      orderFieldValues: spec.orderFields ?? {},
      customerId: customer?.id ?? null,
      customerSnapshot: customer
        ? { name: customer.name, phone: customer.phone, email: customer.email }
        : null,
      cashierId: cashier.id,
      cashierName: cashier.name,
      items: totals.items,
      subtotal: totals.subtotal,
      itemDiscountTotal: totals.itemDiscountTotal,
      orderDiscountType: 'percent',
      orderDiscountValue: spec.orderDiscPct ?? 0,
      orderDiscountAmount: totals.orderDiscountAmount,
      taxableAmount: totals.taxableAmount,
      taxTotal: totals.taxTotal,
      taxInclusive: bundle.business.taxInclusive,
      grandTotal: totals.grandTotal,
      payments,
      amountPaid: paySummary.amountPaid,
      changeDue: paySummary.changeDue,
      balanceDue: paySummary.balanceDue,
      paymentStatus: paySummary.paymentStatus,
      notes: '',
      createdAt,
      updatedAt: createdAt,
    });
  }

  bundle.business.nextInvoiceNumber = invoiceSeq;

  // Roll up customer balances & spend from completed orders
  for (const cust of customers) {
    const custOrders = orders.filter((o) => o.customerId === cust.id && o.status === 'completed');
    cust.orderCount = custOrders.length;
    cust.totalSpent = roundMoney(custOrders.reduce((s, o) => s + o.grandTotal, 0));
    cust.outstandingBalance = roundMoney(custOrders.reduce((s, o) => s + o.balanceDue, 0));
    cust.loyaltyPoints = Math.floor(cust.totalSpent * bundle.business.loyaltyPointsPerUnit);
  }

  return orders.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function createSeedDatabase(): PosDatabase {
  const now = new Date().toISOString();

  const clothing = buildBusinessFromTemplate({
    id: 'biz_alder',
    name: 'Alder & Loom',
    templateId: 'clothing',
    address: '218 Mercer Street, Portland, OR',
    phone: '+1 (503) 555-0148',
    email: 'hello@alderloom.example',
    gstin: 'TAX-OR-884120',
    currencySymbol: '$',
    currencyCode: 'USD',
    invoicePrefix: 'AL',
    outletName: 'Flagship Floor',
  });

  const restaurant = buildBusinessFromTemplate({
    id: 'biz_kaya',
    name: 'Kaya Bistro',
    templateId: 'restaurant',
    address: '84 Hawthorne Blvd, Portland, OR',
    phone: '+1 (503) 555-0192',
    email: 'kitchen@kayabistro.example',
    gstin: 'TAX-OR-772904',
    currencySymbol: '$',
    currencyCode: 'USD',
    invoicePrefix: 'KB',
    outletName: 'Main Dining',
  });

  const grocery = buildBusinessFromTemplate({
    id: 'biz_cedar',
    name: 'Cedar Market',
    templateId: 'grocery',
    address: '509 Division Street, Portland, OR',
    phone: '+1 (503) 555-0174',
    email: 'counter@cedarmarket.example',
    currencySymbol: '$',
    currencyCode: 'USD',
    invoicePrefix: 'CM',
    outletName: 'Lane 1',
  });

  const secondClothingOutlet: Outlet = {
    id: 'out_alder_east',
    businessId: clothing.business.id,
    name: 'Eastside Studio',
    address: '1420 SE Stark St, Portland, OR',
    phone: '+1 (503) 555-0166',
    printerId: clothing.printer.id,
    active: true,
  };

  const users: User[] = [
    {
      id: 'usr_super',
      businessId: null,
      outletId: null,
      name: 'Ranjith Kumar',
      email: 'admin@tillcraft.local',
      pin: '0000',
      role: 'super_admin',
      active: true,
      permissions: { ...OWNER_PERMISSIONS },
      createdAt: now,
    },
    {
      id: 'usr_owner',
      businessId: clothing.business.id,
      outletId: clothing.outlet.id,
      name: 'Hannah Brooks',
      email: 'hannah@alderloom.example',
      pin: '1234',
      role: 'owner',
      active: true,
      permissions: { ...OWNER_PERMISSIONS },
      createdAt: now,
    },
    {
      id: 'usr_cashier',
      businessId: clothing.business.id,
      outletId: clothing.outlet.id,
      name: 'Nadia Patel',
      email: 'nadia@alderloom.example',
      pin: '5678',
      role: 'cashier',
      active: true,
      permissions: { ...CASHIER_PERMISSIONS },
      createdAt: now,
    },
    {
      id: 'usr_kaya_owner',
      businessId: restaurant.business.id,
      outletId: restaurant.outlet.id,
      name: 'Marco Silva',
      email: 'marco@kayabistro.example',
      pin: '2222',
      role: 'owner',
      active: true,
      permissions: { ...OWNER_PERMISSIONS },
      createdAt: now,
    },
    {
      id: 'usr_cedar_owner',
      businessId: grocery.business.id,
      outletId: grocery.outlet.id,
      name: 'Claire Okafor',
      email: 'claire@cedarmarket.example',
      pin: '3333',
      role: 'owner',
      active: true,
      permissions: { ...OWNER_PERMISSIONS },
      createdAt: now,
    },
  ];

  const customers: Customer[] = [
    {
      id: 'cus_1',
      businessId: clothing.business.id,
      name: 'Elena Morales',
      phone: '+1 (503) 555-0112',
      email: 'elena.m@example.com',
      address: '912 NW Glisan St',
      notes: 'Prefers linen and medium shirts.',
      loyaltyPoints: 0,
      outstandingBalance: 0,
      totalSpent: 0,
      orderCount: 0,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'cus_2',
      businessId: clothing.business.id,
      name: 'David Chen',
      phone: '+1 (503) 555-0129',
      email: 'dchen@example.com',
      address: '304 SW Yamhill St',
      notes: 'Shoe size EU 42.',
      loyaltyPoints: 0,
      outstandingBalance: 0,
      totalSpent: 0,
      orderCount: 0,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'cus_3',
      businessId: clothing.business.id,
      name: 'Priya Nair',
      phone: '+1 (503) 555-0137',
      email: 'priya.nair@example.com',
      address: '721 NE Alberta St',
      notes: 'Regular alteration customer.',
      loyaltyPoints: 0,
      outstandingBalance: 0,
      totalSpent: 0,
      orderCount: 0,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'cus_4',
      businessId: clothing.business.id,
      name: 'Samuel Reid',
      phone: '+1 (503) 555-0183',
      email: 'sreid@example.com',
      address: '1550 SE Belmont St',
      notes: 'Approved for split credit payments.',
      loyaltyPoints: 0,
      outstandingBalance: 0,
      totalSpent: 0,
      orderCount: 0,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const suppliers: Supplier[] = [
    {
      id: 'sup_1',
      businessId: clothing.business.id,
      name: 'Northmill Textiles Co.',
      contactPerson: 'Arthur Hayes',
      phone: '+1 (206) 555-0190',
      email: 'orders@northmill.example',
      address: 'Seattle Industrial Way, Bldg C',
      notes: 'Lead time 5 business days for cotton shirting.',
    },
    {
      id: 'sup_2',
      businessId: clothing.business.id,
      name: 'Pacific Leather Goods',
      contactPerson: 'Sofia Alvarez',
      phone: '+1 (415) 555-0151',
      email: 'wholesale@pacificleather.example',
      address: 'Oakland Port Commons',
      notes: 'Minimum 6 pairs per footwear restock.',
    },
  ];

  const orders = makeSeedOrders(clothing, customers, [
    { id: 'usr_owner', name: 'Hannah Brooks' },
    { id: 'usr_cashier', name: 'Nadia Patel' },
  ]);

  const inventoryMovements: InventoryMovement[] = clothing.products.slice(0, 4).map((p) => ({
    id: generateId('mov'),
    businessId: clothing.business.id,
    outletId: clothing.outlet.id,
    productId: p.id,
    productName: p.name,
    type: 'in',
    quantityDelta: p.stockQty,
    previousQty: 0,
    newQty: p.stockQty,
    unitCost: p.purchasePrice,
    reason: 'Opening stock count',
    userId: 'usr_owner',
    userName: 'Hannah Brooks',
    createdAt: new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString(),
  }));

  return {
    schemaVersion: 1,
    platform: {
      platformName: 'Tillcraft',
      enabledTemplates: INDUSTRY_TEMPLATES.map((t) => t.id),
      allowAiGlobally: true,
      allowSelfRegistration: true,
    },
    businesses: [clothing.business, restaurant.business, grocery.business],
    outlets: [clothing.outlet, secondClothingOutlet, restaurant.outlet, grocery.outlet],
    users,
    businessConfigs: [clothing.config, restaurant.config, grocery.config],
    categories: [...clothing.categories, ...restaurant.categories, ...grocery.categories],
    products: [...clothing.products, ...restaurant.products, ...grocery.products],
    inventoryMovements,
    suppliers,
    purchases: [],
    customers,
    orders,
    receiptTemplates: [clothing.receiptTemplate, restaurant.receiptTemplate, grocery.receiptTemplate],
    printers: [...clothing.printers, ...restaurant.printers, ...grocery.printers],
    printJobs: [],
    auditLogs: [
      {
        id: generateId('aud'),
        businessId: clothing.business.id,
        userId: 'usr_owner',
        userName: 'Hannah Brooks',
        action: 'config.published',
        entityType: 'business_config',
        entityId: clothing.config.id,
        details: 'Published v1 Clothing & Fashion billing layout',
        createdAt: now,
      },
    ],
    aiLogs: [],
    syncRecords: [],
  };
}
