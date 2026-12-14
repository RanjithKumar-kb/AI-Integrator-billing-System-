import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bluetooth,
  Download,
  Loader2,
  Plus,
  Printer,
  RefreshCw,
  Share2,
  SlidersHorizontal,
  Trash2,
  Upload,
} from 'lucide-react';
import { usePos } from '../store/PosContext';
import { INDUSTRY_TEMPLATES } from '../data/templates';
import { CASHIER_PERMISSIONS, OWNER_PERMISSIONS } from '../data/seed';
import {
  BusinessTypeId,
  Order,
  PosDatabase,
  PrinterCommandMode,
  PrinterDevice,
  PrinterProtocol,
  ReceiptTemplate,
  UserPermissions,
} from '../types/pos';
import { downloadJson, formatDateTime } from '../utils/billing';
import {
  COMMAND_MODE_LABELS,
  disconnectHardwareSession,
  downloadEscPosFile,
  getPrinterAdapter,
} from '../services/printerAdapter';
import { ReceiptPreview } from './ReceiptPreview';

type SettingsTab = 'general' | 'templates' | 'receipt' | 'printers' | 'team' | 'backup';

const CURRENCIES = [
  { code: 'USD', symbol: '$', label: 'USD ($)' },
  { code: 'INR', symbol: '₹', label: 'INR (₹)' },
  { code: 'EUR', symbol: '€', label: 'EUR (€)' },
  { code: 'GBP', symbol: '£', label: 'GBP (£)' },
  { code: 'AED', symbol: 'د.إ', label: 'AED (د.إ)' },
  { code: 'SGD', symbol: 'S$', label: 'SGD (S$)' },
  { code: 'AUD', symbol: 'A$', label: 'AUD (A$)' },
  { code: 'CAD', symbol: 'C$', label: 'CAD (C$)' },
];

const PROTOCOL_OPTIONS: Array<{ value: PrinterProtocol; label: string; note: string }> = [
  {
    value: 'escpos_ble',
    label: 'Bluetooth BLE (Budget to Advanced)',
    note: 'Live Web Bluetooth scan & print for BLE 58mm/80mm thermal and pocket/cat (MX06/GB01) printers in Chrome/Edge.',
  },
  {
    value: 'android_rawbt',
    label: 'Android Classic Bluetooth (RawBT Bridge)',
    note: 'Prints via RawBT to any paired ₹500–₹700 Bluetooth Classic (SPP) printer on Android mobile.',
  },
  {
    value: 'mobile_share',
    label: 'Mobile Share to Printer App (PNG)',
    note: 'Shares a crisp receipt image directly to FunPrint, iPrint, PeriPage, WalkPrint, Phomemo, or RawBT on Android & iOS.',
  },
  {
    value: 'browser_print',
    label: 'System Thermal / PDF Print',
    note: 'Works offline in every browser with OS-installed 58mm/80mm printers (including OS-paired Bluetooth) or Save as PDF.',
  },
  {
    value: 'usb_serial',
    label: 'USB / Bluetooth Classic COM (Desktop)',
    note: 'Direct ESC/POS output via desktop Chrome/Edge Web Serial (USB thermal or OS-paired Bluetooth COM port).',
  },
  {
    value: 'escpos_spp_bridge',
    label: 'Bluetooth Classic SPP (HTTP Bridge)',
    note: 'Posts raw ESC/POS bytes to a local Android/desktop HTTP print bridge URL.',
  },
  {
    value: 'wifi_network',
    label: 'Wi-Fi Raw TCP 9100 / LAN Bridge',
    note: 'Posts ESC/POS bytes to a store LAN print bridge server for commercial receipt printers.',
  },
];

const COMMAND_MODE_OPTIONS: Array<{ value: PrinterCommandMode; label: string }> = [
  { value: 'budget_escpos', label: COMMAND_MODE_LABELS.budget_escpos },
  { value: 'pocket_cat_ble', label: COMMAND_MODE_LABELS.pocket_cat_ble },
  { value: 'standard_escpos', label: COMMAND_MODE_LABELS.standard_escpos },
  { value: 'advanced_escpos', label: COMMAND_MODE_LABELS.advanced_escpos },
  { value: 'raster_escpos', label: COMMAND_MODE_LABELS.raster_escpos },
];

export const SettingsView: React.FC = () => {
  const {
    db,
    currentBusiness,
    currentOutlet,
    currentUser,
    defaultReceiptTemplate,
    businessOutlets,
    businessUsers,
    businessPrinters,
    businessPrintJobs,
    businessOrders,
    businessAuditLogs,
    updateBusiness,
    createBusinessFromTemplate,
    applyTemplateToCurrentBusiness,
    switchBusiness,
    saveReceiptTemplate,
    savePrinter,
    deletePrinter,
    updatePrinterStatus,
    printOrder,
    retryPrintJob,
    clearCompletedPrintJobs,
    saveOutlet,
    saveUser,
    deleteUser,
    exportDatabase,
    importDatabase,
    resetDemoData,
    markLocalRecordsSynced,
    notify,
  } = usePos();

  const [tab, setTab] = useState<SettingsTab>('general');

  // General form
  const [bizName, setBizName] = useState(currentBusiness.name);
  const [address, setAddress] = useState(currentBusiness.address);
  const [phone, setPhone] = useState(currentBusiness.phone);
  const [email, setEmail] = useState(currentBusiness.email);
  const [gstin, setGstin] = useState(currentBusiness.gstin);
  const [currencyCode, setCurrencyCode] = useState(currentBusiness.currencyCode);
  const [currencySymbol, setCurrencySymbol] = useState(currentBusiness.currencySymbol);
  const [taxName, setTaxName] = useState(currentBusiness.taxName);
  const [defaultTaxRate, setDefaultTaxRate] = useState(String(currentBusiness.defaultTaxRate));
  const [taxInclusive, setTaxInclusive] = useState(currentBusiness.taxInclusive);
  const [invoicePrefix, setInvoicePrefix] = useState(currentBusiness.invoicePrefix);
  const [nextInvoiceNumber, setNextInvoiceNumber] = useState(String(currentBusiness.nextInvoiceNumber));
  const [trackInventory, setTrackInventory] = useState(currentBusiness.trackInventory);
  const [loyaltyEnabled, setLoyaltyEnabled] = useState(currentBusiness.loyaltyEnabled);
  const [aiEnabled, setAiEnabled] = useState(currentBusiness.aiEnabled);
  const [logoDataUrl, setLogoDataUrl] = useState<string | undefined>(currentBusiness.logoDataUrl);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  // New business modal inline state
  const [newBizName, setNewBizName] = useState('');
  const [newBizTemplate, setNewBizTemplate] = useState<BusinessTypeId>('restaurant');
  const [confirmApplyTpl, setConfirmApplyTpl] = useState<BusinessTypeId | null>(null);

  // Receipt designer draft
  const [receiptDraft, setReceiptDraft] = useState<ReceiptTemplate>(defaultReceiptTemplate);

  // Printer add / scan state
  const [prtName, setPrtName] = useState('');
  const [prtProtocol, setPrtProtocol] = useState<PrinterProtocol>('escpos_ble');
  const [prtCommandMode, setPrtCommandMode] = useState<PrinterCommandMode>('budget_escpos');
  const [prtWidth, setPrtWidth] = useState<58 | 80>(58);
  const [prtEncoding, setPrtEncoding] = useState<PrinterDevice['encoding']>('UTF-8');
  const [prtAddress, setPrtAddress] = useState('');
  const [customBleUuid, setCustomBleUuid] = useState('');
  const [editingPrinterId, setEditingPrinterId] = useState<string | null>(null);
  const [scanMessage, setScanMessage] = useState('');
  const [scanningProtocol, setScanningProtocol] = useState<'escpos_ble' | 'usb_serial' | null>(null);

  // Outlet form
  const [outletName, setOutletName] = useState('');
  const [outletAddress, setOutletAddress] = useState('');

  // Team member form
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [empName, setEmpName] = useState('');
  const [empEmail, setEmpEmail] = useState('');
  const [empPin, setEmpPin] = useState('1234');
  const [empRole, setEmpRole] = useState<'owner' | 'cashier'>('cashier');
  const [empOutletId, setEmpOutletId] = useState(currentOutlet.id);
  const [empPerms, setEmpPerms] = useState<UserPermissions>({ ...CASHIER_PERMISSIONS });

  // Backup state
  const [confirmReset, setConfirmReset] = useState(false);
  const backupInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setBizName(currentBusiness.name);
    setAddress(currentBusiness.address);
    setPhone(currentBusiness.phone);
    setEmail(currentBusiness.email);
    setGstin(currentBusiness.gstin);
    setCurrencyCode(currentBusiness.currencyCode);
    setCurrencySymbol(currentBusiness.currencySymbol);
    setTaxName(currentBusiness.taxName);
    setDefaultTaxRate(String(currentBusiness.defaultTaxRate));
    setTaxInclusive(currentBusiness.taxInclusive);
    setInvoicePrefix(currentBusiness.invoicePrefix);
    setNextInvoiceNumber(String(currentBusiness.nextInvoiceNumber));
    setTrackInventory(currentBusiness.trackInventory);
    setLoyaltyEnabled(currentBusiness.loyaltyEnabled);
    setAiEnabled(currentBusiness.aiEnabled);
    setLogoDataUrl(currentBusiness.logoDataUrl);
  }, [currentBusiness]);

  useEffect(() => {
    setReceiptDraft(defaultReceiptTemplate);
  }, [defaultReceiptTemplate.id]);

  const sampleOrderForPreview: Order = useMemo(() => {
    if (businessOrders[0]) return businessOrders[0];
    return {
      id: 'sample_preview',
      businessId: currentBusiness.id,
      outletId: currentOutlet.id,
      outletName: currentOutlet.name,
      invoiceNumber: `${currentBusiness.invoicePrefix}-${currentBusiness.nextInvoiceNumber}`,
      configVersion: currentBusiness.activeConfigVersion,
      status: 'completed',
      orderMode: 'Counter',
      orderFieldValues: { Reference: 'Sample test' },
      customerId: null,
      customerSnapshot: { name: 'Walk-in Guest', phone: '' },
      cashierId: currentUser.id,
      cashierName: currentUser.name,
      items: [
        {
          id: 'si_1',
          productId: 'p1',
          productName: 'Sample Item A',
          categoryId: 'c1',
          sku: 'SM-01',
          unit: 'pcs',
          unitPrice: 25,
          purchasePrice: 12,
          quantity: 2,
          selectedVariants: { Size: 'M' },
          note: '',
          discountType: 'percent',
          discountValue: 0,
          discountAmount: 0,
          taxRate: currentBusiness.defaultTaxRate,
          taxAmount: 2.5,
          lineTotal: 52.5,
        },
      ],
      subtotal: 50,
      itemDiscountTotal: 0,
      orderDiscountType: 'percent',
      orderDiscountValue: 0,
      orderDiscountAmount: 0,
      taxableAmount: 50,
      taxTotal: 2.5,
      taxInclusive: currentBusiness.taxInclusive,
      grandTotal: 52.5,
      payments: [
        {
          id: 'sp_1',
          method: 'cash',
          amount: 60,
          reference: '',
          recordedAt: new Date().toISOString(),
          recordedBy: currentUser.name,
          confirmed: true,
        },
      ],
      amountPaid: 52.5,
      changeDue: 7.5,
      balanceDue: 0,
      paymentStatus: 'paid',
      notes: '',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  }, [businessOrders, currentBusiness, currentOutlet, currentUser]);

  const handleSaveGeneral = (e: React.FormEvent) => {
    e.preventDefault();
    updateBusiness({
      name: bizName.trim() || currentBusiness.name,
      address: address.trim(),
      phone: phone.trim(),
      email: email.trim(),
      gstin: gstin.trim(),
      currencyCode,
      currencySymbol,
      taxName: taxName.trim() || 'Tax',
      defaultTaxRate: Math.max(0, parseFloat(defaultTaxRate) || 0),
      taxInclusive,
      invoicePrefix: invoicePrefix.trim().toUpperCase() || 'INV',
      nextInvoiceNumber: Math.max(1, parseInt(nextInvoiceNumber, 10) || 1001),
      trackInventory,
      loyaltyEnabled,
      aiEnabled,
      logoDataUrl,
    });
  };

  const handleLogoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 800_000) {
      notify('Logo image should be smaller than 800 KB.', 'warning');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setLogoDataUrl(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleHardwareScan = async (
    protocol: 'escpos_ble' | 'usb_serial',
    existingPrinter?: PrinterDevice
  ) => {
    setScanMessage('');
    setScanningProtocol(protocol);
    try {
      const adapter = getPrinterAdapter(protocol);
      const res = await adapter.discover(
        protocol === 'escpos_ble' && customBleUuid.trim()
          ? { extraServiceUuid: customBleUuid.trim() }
          : undefined
      );
      if (!res.ok) {
        setScanMessage(res.error ?? 'Device scan did not succeed.');
        return;
      }
      const matched =
        existingPrinter ??
        businessPrinters.find((p) => p.protocol === protocol && p.address === res.address);
      savePrinter({
        id: matched?.id,
        outletId: matched?.outletId ?? currentOutlet.id,
        name: res.name || matched?.name || 'Bluetooth Thermal Printer',
        address: res.address || matched?.address || 'paired',
        protocol,
        paperWidth: matched?.paperWidth ?? res.detectedPaperWidth ?? prtWidth,
        encoding: matched?.encoding ?? prtEncoding,
        commandMode: matched?.commandMode ?? res.detectedCommandMode ?? 'budget_escpos',
        mtuChunkSize: matched?.mtuChunkSize ?? res.detectedMtuChunkSize ?? 20,
        packetDelayMs: matched?.packetDelayMs ?? (res.detectedMtuChunkSize === 100 ? 8 : 22),
        baudRate: matched?.baudRate ?? 9600,
        cutPaper: matched?.cutPaper ?? (res.detectedCommandMode === 'advanced_escpos'),
        openDrawer: matched?.openDrawer ?? false,
        density: matched?.density ?? 'normal',
        isPreferred: true,
        autoReconnect: true,
        status: 'connected',
        lastConnectedAt: new Date().toISOString(),
        vendorNote:
          res.detectedNote ??
          (protocol === 'escpos_ble'
            ? 'Connected via live Web Bluetooth GATT session.'
            : 'Connected via USB / Serial port session.'),
      });
      setScanMessage(`Connected to "${res.name}" (${res.detectedNote ?? 'Ready to test print'}).`);
    } finally {
      setScanningProtocol(null);
    }
  };

  const handleQuickMobilePreset = async (protocol: 'android_rawbt' | 'mobile_share') => {
    setScanMessage('');
    const adapter = getPrinterAdapter(protocol);
    const res = await adapter.discover();
    const existing = businessPrinters.find((p) => p.protocol === protocol);
    savePrinter({
      id: existing?.id,
      outletId: existing?.outletId ?? currentOutlet.id,
      name: res.name || (protocol === 'android_rawbt' ? 'Bluetooth Classic (RawBT)' : 'Mobile Printer App Share'),
      address: res.address || `${protocol}://default`,
      protocol,
      paperWidth: existing?.paperWidth ?? 58,
      encoding: existing?.encoding ?? 'UTF-8',
      commandMode: existing?.commandMode ?? 'budget_escpos',
      mtuChunkSize: 20,
      isPreferred: true,
      autoReconnect: true,
      status: 'connected',
      lastConnectedAt: new Date().toISOString(),
      vendorNote: res.detectedNote ?? PROTOCOL_OPTIONS.find((o) => o.value === protocol)?.note ?? '',
    });
    setScanMessage(`Ready: "${res.name}" set as default printer. Tap Test print to verify.`);
  };

  const pendingSyncCount = db.syncRecords.filter(
    (r) => r.businessId === currentBusiness.id && r.status !== 'synced'
  ).length;

  const availableTemplates = INDUSTRY_TEMPLATES.filter((t) =>
    db.platform.enabledTemplates.includes(t.id)
  );

  return (
    <div className="mx-auto max-w-[1320px] space-y-5 p-5 lg:p-7">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
          Settings
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Business identity, templates, thermal receipt design, printers, team permissions, and local backups.
        </p>
      </div>

      <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-200/70 p-1 dark:bg-slate-800">
        {(
          [
            ['general', 'General & tax'],
            ['templates', 'Templates & stores'],
            ['receipt', 'Receipt designer'],
            ['printers', 'Printers & queue'],
            ['team', 'Outlets & team'],
            ['backup', 'Backup & audit'],
          ] as Array<[SettingsTab, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`whitespace-nowrap rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors ${
              tab === key
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* 1. General & Tax */}
      {tab === 'general' && (
        <form
          onSubmit={handleSaveGeneral}
          className="max-w-3xl space-y-5 rounded-xl border border-slate-200 bg-white p-6 text-xs dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-center gap-4">
            <div className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950">
              {logoDataUrl ? (
                <img src={logoDataUrl} alt="Logo" className="h-full w-full object-contain p-1" />
              ) : (
                <span className="font-display text-lg font-semibold text-slate-400">
                  {bizName.slice(0, 2).toUpperCase()}
                </span>
              )}
            </div>
            <div className="space-y-1.5">
              <div className="font-medium text-slate-900 dark:text-white">Business logo</div>
              <input
                ref={logoInputRef}
                type="file"
                accept="image/*"
                onChange={handleLogoFile}
                className="hidden"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => logoInputRef.current?.click()}
                  className="h-8 rounded-md border border-slate-200 px-3 font-medium hover:bg-slate-50 dark:border-slate-700"
                >
                  Upload logo
                </button>
                {logoDataUrl && (
                  <button
                    type="button"
                    onClick={() => setLogoDataUrl(undefined)}
                    className="text-slate-500 hover:text-red-600"
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-slate-600 dark:text-slate-400">Business name *</label>
              <input
                required
                value={bizName}
                onChange={(e) => setBizName(e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-slate-600 dark:text-slate-400">Address</label>
              <input
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-1 block text-slate-600 dark:text-slate-400">Phone</label>
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-1 block text-slate-600 dark:text-slate-400">Email</label>
              <input
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-1 block text-slate-600 dark:text-slate-400">GSTIN / Tax ID</label>
              <input
                value={gstin}
                onChange={(e) => setGstin(e.target.value)}
                placeholder="Optional compliance ID"
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-1 block text-slate-600 dark:text-slate-400">Currency</label>
              <select
                value={currencyCode}
                onChange={(e) => {
                  const found = CURRENCIES.find((c) => c.code === e.target.value);
                  if (found) {
                    setCurrencyCode(found.code);
                    setCurrencySymbol(found.symbol);
                  }
                }}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 dark:border-slate-700 dark:bg-slate-950"
              >
                {CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-slate-600 dark:text-slate-400">Tax label</label>
              <input
                value={taxName}
                onChange={(e) => setTaxName(e.target.value)}
                placeholder="GST, VAT, Sales Tax"
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-1 block text-slate-600 dark:text-slate-400">Default tax rate (%)</label>
              <input
                type="number"
                step="0.1"
                min="0"
                value={defaultTaxRate}
                onChange={(e) => setDefaultTaxRate(e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-1 block text-slate-600 dark:text-slate-400">Invoice prefix</label>
              <input
                value={invoicePrefix}
                onChange={(e) => setInvoicePrefix(e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono uppercase dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-1 block text-slate-600 dark:text-slate-400">Next invoice number</label>
              <input
                type="number"
                min="1"
                value={nextInvoiceNumber}
                onChange={(e) => setNextInvoiceNumber(e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          </div>

          <div className="space-y-2.5 border-t border-slate-200 pt-4 dark:border-slate-800">
            <label className="flex cursor-pointer items-center justify-between py-1">
              <span>Prices already include tax (tax-inclusive calculation)</span>
              <input
                type="checkbox"
                checked={taxInclusive}
                onChange={(e) => setTaxInclusive(e.target.checked)}
              />
            </label>
            <label className="flex cursor-pointer items-center justify-between py-1">
              <span>Track physical inventory quantities</span>
              <input
                type="checkbox"
                checked={trackInventory}
                onChange={(e) => setTrackInventory(e.target.checked)}
              />
            </label>
            <label className="flex cursor-pointer items-center justify-between py-1">
              <span>Enable customer loyalty points</span>
              <input
                type="checkbox"
                checked={loyaltyEnabled}
                onChange={(e) => setLoyaltyEnabled(e.target.checked)}
              />
            </label>
            <label className="flex cursor-pointer items-center justify-between py-1">
              <span>Enable optional AI assistant features for this business</span>
              <input
                type="checkbox"
                checked={aiEnabled}
                onChange={(e) => setAiEnabled(e.target.checked)}
              />
            </label>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              className="h-10 rounded-lg bg-blue-600 px-5 text-xs font-semibold text-white hover:bg-blue-700"
            >
              Save changes
            </button>
          </div>
        </form>
      )}

      {/* 2. Templates & Multi-Business */}
      {tab === 'templates' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newBizName.trim()) return;
                createBusinessFromTemplate({
                  name: newBizName.trim(),
                  templateId: newBizTemplate,
                  currencySymbol,
                  currencyCode,
                  address: '',
                  phone: '',
                  gstin: '',
                });
                setNewBizName('');
              }}
              className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 text-xs dark:border-slate-800 dark:bg-slate-900"
            >
              <h2 className="font-display text-sm font-semibold">Create new business workspace</h2>
              <p className="text-slate-500">
                Each business keeps completely isolated products, orders, customers, receipts, and printers.
              </p>
              <input
                required
                type="text"
                value={newBizName}
                onChange={(e) => setNewBizName(e.target.value)}
                placeholder="Business name (e.g. Harbor Salon, Apex Electronics)"
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
              <select
                value={newBizTemplate}
                onChange={(e) => setNewBizTemplate(e.target.value as BusinessTypeId)}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 dark:border-slate-700 dark:bg-slate-950"
              >
                {availableTemplates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="h-9 rounded-lg bg-blue-600 px-4 font-semibold text-white hover:bg-blue-700"
              >
                Create workspace
              </button>
            </form>

            <div className="rounded-xl border border-slate-200 bg-white p-5 text-xs dark:border-slate-800 dark:bg-slate-900">
              <h2 className="font-display text-sm font-semibold">
                Your businesses ({db.businesses.length})
              </h2>
              <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
                {db.businesses.map((biz) => {
                  const active = biz.id === currentBusiness.id;
                  return (
                    <div key={biz.id} className="flex items-center justify-between py-2.5">
                      <div>
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {biz.name}
                        </div>
                        <div className="text-[11px] capitalize text-slate-500">
                          {biz.businessType.replace('_', ' ')} · {biz.currencyCode}
                        </div>
                      </div>
                      {active ? (
                        <span className="font-medium text-emerald-700 dark:text-emerald-400">
                          Active
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => switchBusiness(biz.id)}
                          className="font-medium text-blue-600 hover:underline dark:text-blue-400"
                        >
                          Switch
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Industry templates ({availableTemplates.length})
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Apply a starter template to <strong>{currentBusiness.name}</strong>. Replaces current catalog and publishes a new layout version; past invoices stay preserved.
            </p>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {availableTemplates.map((tpl) => {
                const isConfirming = confirmApplyTpl === tpl.id;
                return (
                  <div
                    key={tpl.id}
                    className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div>
                      <div className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                        {tpl.name}
                      </div>
                      <p className="mt-1 leading-relaxed text-slate-600 dark:text-slate-400">
                        {tpl.summary}
                      </p>
                      <p className="mt-2 text-[11px] text-slate-500">
                        {tpl.categories.length} categories · {tpl.billingLayout} ·{' '}
                        {tpl.trackInventory ? 'Stock on' : 'Stock off'}
                      </p>
                    </div>
                    <div className="mt-4">
                      {isConfirming ? (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              applyTemplateToCurrentBusiness(tpl.id);
                              setConfirmApplyTpl(null);
                            }}
                            className="h-8 rounded-md bg-blue-600 px-3 font-medium text-white hover:bg-blue-700"
                          >
                            Confirm replace
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmApplyTpl(null)}
                            className="h-8 rounded-md border border-slate-200 px-2.5 dark:border-slate-700"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmApplyTpl(tpl.id)}
                          className="h-8 rounded-md border border-slate-200 px-3 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          Apply to current store
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* 3. Receipt Designer */}
      {tab === 'receipt' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 text-xs lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <div className="mb-1 text-slate-600 dark:text-slate-400">Paper width</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {([58, 80] as const).map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => setReceiptDraft((d) => ({ ...d, paperWidth: w }))}
                      className={`h-9 rounded-lg border font-mono ${
                        receiptDraft.paperWidth === w
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {w}mm
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div className="mb-1 text-slate-600 dark:text-slate-400">Header alignment</div>
                <select
                  value={receiptDraft.headerAlignment}
                  onChange={(e) =>
                    setReceiptDraft((d) => ({
                      ...d,
                      headerAlignment: e.target.value as ReceiptTemplate['headerAlignment'],
                    }))
                  }
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="left">Left</option>
                  <option value="center">Center</option>
                  <option value="right">Right</option>
                </select>
              </div>
              <div>
                <div className="mb-1 text-slate-600 dark:text-slate-400">Font size</div>
                <select
                  value={receiptDraft.fontSize}
                  onChange={(e) =>
                    setReceiptDraft((d) => ({
                      ...d,
                      fontSize: e.target.value as ReceiptTemplate['fontSize'],
                    }))
                  }
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="sm">Compact</option>
                  <option value="md">Standard</option>
                  <option value="lg">Large</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-x-6 gap-y-2 border-y border-slate-200 py-4 dark:border-slate-800">
              {(
                [
                  ['boldHeader', 'Bold business title'],
                  ['showAddress', 'Store address'],
                  ['showPhone', 'Phone number'],
                  ['showGstin', 'GSTIN / Tax ID'],
                  ['showInvoiceNumber', 'Invoice # & mode'],
                  ['showDateTime', 'Date & time'],
                  ['showCashier', 'Cashier name'],
                  ['showCustomer', 'Customer details'],
                  ['showOrderFields', 'Custom order fields'],
                  ['showSku', 'Item SKU codes'],
                  ['showItemDiscount', 'Item discounts'],
                  ['showTaxBreakdown', 'Tax breakdown'],
                  ['showPaymentDetails', 'Payment details'],
                  ['showQrCode', 'QR code'],
                  ['showBarcode', 'Invoice barcode'],
                ] as Array<[keyof ReceiptTemplate, string]>
              ).map(([key, label]) => (
                <label key={key} className="flex cursor-pointer items-center justify-between py-0.5">
                  <span>{label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(receiptDraft[key])}
                    onChange={(e) =>
                      setReceiptDraft((d) => ({ ...d, [key]: e.target.checked }))
                    }
                  />
                </label>
              ))}
              <label className="flex cursor-pointer items-center justify-between py-0.5">
                <span>Show top logo</span>
                <input
                  type="checkbox"
                  checked={receiptDraft.logoPlacement === 'top'}
                  onChange={(e) =>
                    setReceiptDraft((d) => ({
                      ...d,
                      logoPlacement: e.target.checked ? 'top' : 'none',
                    }))
                  }
                />
              </label>
            </div>

            <div className="space-y-3">
              {receiptDraft.showQrCode && (
                <div>
                  <label className="mb-1 block text-slate-600 dark:text-slate-400">
                    QR data template (supports {'{{invoice}}'}, {'{{total}}'}, {'{{store}}'})
                  </label>
                  <input
                    value={receiptDraft.qrPayloadTemplate}
                    onChange={(e) =>
                      setReceiptDraft((d) => ({ ...d, qrPayloadTemplate: e.target.value }))
                    }
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              )}
              <div>
                <label className="mb-1 block text-slate-600 dark:text-slate-400">Return policy</label>
                <input
                  value={receiptDraft.returnPolicy}
                  onChange={(e) => setReceiptDraft((d) => ({ ...d, returnPolicy: e.target.value }))}
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="mb-1 block text-slate-600 dark:text-slate-400">Footer note</label>
                <input
                  value={receiptDraft.footerMessage}
                  onChange={(e) => setReceiptDraft((d) => ({ ...d, footerMessage: e.target.value }))}
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="mb-1 block text-slate-600 dark:text-slate-400">Thank-you message</label>
                <input
                  value={receiptDraft.thankYouMessage}
                  onChange={(e) =>
                    setReceiptDraft((d) => ({ ...d, thankYouMessage: e.target.value }))
                  }
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  const res = downloadEscPosFile(sampleOrderForPreview, currentBusiness, receiptDraft);
                  if (res.ok) {
                    notify(`Downloaded ${res.fileName} (${res.byteLength} bytes).`, 'success');
                  } else if (res.error) {
                    notify(res.error, 'error');
                  }
                }}
                className="flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 font-medium dark:border-slate-700"
              >
                <Download className="h-3.5 w-3.5" />
                <span>ESC/POS sample</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  saveReceiptTemplate({ ...receiptDraft, isDefault: true });
                  printOrder(sampleOrderForPreview, { isReprint: true });
                }}
                className="flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 font-medium dark:border-slate-700"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>Save & test print</span>
              </button>
              <button
                type="button"
                onClick={() => saveReceiptTemplate({ ...receiptDraft, isDefault: true })}
                className="h-9 rounded-lg bg-blue-600 px-4 font-semibold text-white hover:bg-blue-700"
              >
                Save template
              </button>
            </div>
          </div>

          <div className="flex flex-col items-center justify-start rounded-xl border border-slate-200 bg-slate-100 p-6 lg:col-span-5 dark:border-slate-800 dark:bg-slate-950">
            <div className="mb-3 text-xs text-slate-500">
              Live {receiptDraft.paperWidth}mm preview
            </div>
            <ReceiptPreview
              order={sampleOrderForPreview}
              business={currentBusiness}
              template={receiptDraft}
            />
          </div>
        </div>
      )}

      {/* 4. Printers & Queue */}
      {tab === 'printers' && (
        <div className="space-y-6 text-xs">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="font-display text-sm font-semibold">Connect any Bluetooth printer</h2>
              <p className="text-slate-500">
                Supports budget under-₹700 mini/pocket printers (BLE, Cat/MX06, Classic SPP) as well as commercial 58mm/80mm POS printers.
              </p>
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  disabled={scanningProtocol !== null}
                  onClick={() => handleHardwareScan('escpos_ble')}
                  className="flex h-9 items-center justify-center gap-2 rounded-lg bg-blue-600 px-3 font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                >
                  {scanningProtocol === 'escpos_ble' ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Bluetooth className="h-4 w-4" />
                  )}
                  <span>
                    {scanningProtocol === 'escpos_ble'
                      ? 'Scanning Bluetooth…'
                      : 'Scan Bluetooth (BLE)'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickMobilePreset('android_rawbt')}
                  className="flex h-9 items-center justify-center gap-2 rounded-lg border border-blue-200 bg-blue-50/70 px-3 font-medium text-blue-700 hover:bg-blue-100/70 dark:border-blue-900/70 dark:bg-blue-950/40 dark:text-blue-300 dark:hover:bg-blue-950/70"
                >
                  <Bluetooth className="h-4 w-4" />
                  <span>Mobile Classic Bluetooth (RawBT)</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickMobilePreset('mobile_share')}
                  className="flex h-9 items-center justify-center gap-2 rounded-lg border border-slate-200 px-3 font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                >
                  <Share2 className="h-4 w-4" />
                  <span>Share to Phone Printer App (PNG)</span>
                </button>
                <button
                  type="button"
                  disabled={scanningProtocol !== null}
                  onClick={() => handleHardwareScan('usb_serial')}
                  className="flex h-9 items-center justify-center gap-2 rounded-lg border border-slate-200 px-3 font-medium hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:hover:bg-slate-800"
                >
                  {scanningProtocol === 'usb_serial' ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Printer className="h-4 w-4" />
                  )}
                  <span>
                    {scanningProtocol === 'usb_serial'
                      ? 'Selecting port…'
                      : 'Desktop USB / Bluetooth COM port'}
                  </span>
                </button>
              </div>
              <details className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                <summary className="cursor-pointer font-medium text-slate-700 dark:text-slate-300">
                  Budget under-₹700 printer guide &amp; custom BLE UUID
                </summary>
                <div className="mt-2 space-y-2">
                  <ul className="list-disc space-y-1 pl-4">
                    <li>
                      <strong>Not listed in Scan Bluetooth (BLE)?</strong> Many budget ₹500–₹700 printers (MTP-II, PT-210, RPP02N, ZJ-5802) use <strong>Bluetooth Classic (SPP)</strong>. Pair the printer in your phone&apos;s Bluetooth settings, install <strong>RawBT</strong> (free on Android), and tap <strong>Mobile Classic Bluetooth (RawBT)</strong> above.
                    </li>
                    <li>
                      <strong>Pocket / Cat / FunPrint / iPrint / PeriPage printers:</strong> try <strong>Scan Bluetooth (BLE)</strong> first (MX06/GB01/GT01 auto-select), or tap <strong>Share to Phone Printer App (PNG)</strong> to send a crisp receipt image straight to FunPrint / iPrint / PeriPage / WalkPrint on Android or iPhone.
                    </li>
                    <li>
                      <strong>Prints garbage characters or cuts mid-bill:</strong> open <strong>Configure</strong> on the printer card and set mode to <strong>Budget 58mm ESC/POS</strong> (20-byte packets) or <strong>Universal Raster Image</strong>.
                    </li>
                  </ul>
                  <div>
                    <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                      Optional custom BLE Service UUID (4-char hex or full UUID)
                    </label>
                    <input
                      value={customBleUuid}
                      onChange={(e) => setCustomBleUuid(e.target.value)}
                      placeholder="e.g. ff00 or 0000ae30-0000-1000-8000-00805f9b34fb"
                      className="h-8 w-full rounded-md border border-slate-200 bg-white px-2.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                </div>
              </details>
              {scanMessage && (
                <p className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
                  {scanMessage}
                </p>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!prtName.trim()) return;
                  savePrinter({
                    outletId: currentOutlet.id,
                    name: prtName.trim(),
                    address: prtAddress.trim() || `${prtProtocol}://manual`,
                    protocol: prtProtocol,
                    paperWidth: prtWidth,
                    encoding: prtEncoding,
                    commandMode: prtCommandMode,
                    mtuChunkSize: prtCommandMode === 'advanced_escpos' ? 100 : 20,
                    packetDelayMs: prtCommandMode === 'advanced_escpos' ? 8 : 22,
                    baudRate: 9600,
                    cutPaper: prtCommandMode === 'advanced_escpos',
                    openDrawer: false,
                    density: 'normal',
                    isPreferred: false,
                    autoReconnect: true,
                    status:
                      prtProtocol === 'browser_print' ||
                      prtProtocol === 'android_rawbt' ||
                      prtProtocol === 'mobile_share'
                        ? 'connected'
                        : 'disconnected',
                    vendorNote:
                      PROTOCOL_OPTIONS.find((o) => o.value === prtProtocol)?.note ?? '',
                  });
                  setPrtName('');
                  setPrtAddress('');
                }}
                className="space-y-2.5 border-t border-slate-200 pt-4 dark:border-slate-800"
              >
                <div className="font-semibold">Add manual profile</div>
                <input
                  required
                  value={prtName}
                  onChange={(e) => setPrtName(e.target.value)}
                  placeholder="Printer label (e.g. Counter 58mm)"
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 dark:border-slate-700 dark:bg-slate-950"
                />
                <select
                  value={prtProtocol}
                  onChange={(e) => setPrtProtocol(e.target.value as PrinterProtocol)}
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 dark:border-slate-700 dark:bg-slate-950"
                >
                  {PROTOCOL_OPTIONS.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </select>
                <select
                  value={prtCommandMode}
                  onChange={(e) => setPrtCommandMode(e.target.value as PrinterCommandMode)}
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 dark:border-slate-700 dark:bg-slate-950"
                >
                  {COMMAND_MODE_OPTIONS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={prtWidth}
                    onChange={(e) => setPrtWidth(Number(e.target.value) as 58 | 80)}
                    className="h-9 rounded-lg border border-slate-200 bg-white px-2 dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value={58}>58mm (32 cols)</option>
                    <option value={80}>80mm (48 cols)</option>
                  </select>
                  <select
                    value={prtEncoding}
                    onChange={(e) => setPrtEncoding(e.target.value as PrinterDevice['encoding'])}
                    className="h-9 rounded-lg border border-slate-200 bg-white px-2 dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="UTF-8">UTF-8</option>
                    <option value="CP437">CP437</option>
                    <option value="PC858">PC858</option>
                    <option value="GB18030">GB18030</option>
                  </select>
                </div>
                <input
                  value={prtAddress}
                  onChange={(e) => setPrtAddress(e.target.value)}
                  placeholder="MAC address or IP:9100 (optional)"
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono dark:border-slate-700 dark:bg-slate-950"
                />
                <button
                  type="submit"
                  className="h-9 rounded-lg border border-slate-300 px-3.5 font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                >
                  Save profile
                </button>
              </form>
            </div>

            <div className="space-y-6 lg:col-span-2">
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
                <div className="px-5 py-3.5 font-display text-sm font-semibold">
                  Configured printers ({businessPrinters.length})
                </div>
                {businessPrinters.map((p) => {
                  const isEditing = editingPrinterId === p.id;
                  const activeMode = p.commandMode ?? 'budget_escpos';
                  return (
                    <div key={p.id} className="space-y-3 px-5 py-3.5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {p.name}
                            {p.isPreferred ? ' · Default' : ''}
                          </div>
                          <div className="mt-0.5 text-slate-500">
                            {getPrinterAdapter(p.protocol).label} · {p.paperWidth}mm ·{' '}
                            {COMMAND_MODE_LABELS[activeMode].split(' (')[0]} ·{' '}
                            <span
                              className={
                                p.status === 'connected'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : p.status === 'error'
                                    ? 'text-red-700 dark:text-red-400'
                                    : 'text-slate-500'
                              }
                            >
                              {p.status}
                            </span>
                          </div>
                          {p.vendorNote && (
                            <div className="mt-0.5 text-[11px] text-slate-500">{p.vendorNote}</div>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {!p.isPreferred && (
                            <button
                              type="button"
                              onClick={() => savePrinter({ ...p, isPreferred: true })}
                              className="h-8 rounded-md border border-slate-200 px-2.5 hover:bg-slate-50 dark:border-slate-700"
                            >
                              Set default
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setEditingPrinterId(isEditing ? null : p.id)}
                            className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 px-2.5 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                          >
                            <SlidersHorizontal className="h-3 w-3" />
                            <span>{isEditing ? 'Close' : 'Configure'}</span>
                          </button>
                          {p.status !== 'connected' &&
                            (p.protocol === 'escpos_ble' || p.protocol === 'usb_serial') && (
                              <button
                                type="button"
                                disabled={scanningProtocol !== null}
                                onClick={() =>
                                  handleHardwareScan(p.protocol as 'escpos_ble' | 'usb_serial', p)
                                }
                                className="h-8 rounded-md border border-blue-200 px-2.5 font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-60 dark:border-blue-900 dark:text-blue-300 dark:hover:bg-blue-950/40"
                              >
                                {p.protocol === 'escpos_ble' ? 'Scan & connect' : 'Connect port'}
                              </button>
                            )}
                          {p.status === 'connected' && p.protocol === 'escpos_ble' && (
                            <button
                              type="button"
                              disabled={scanningProtocol !== null}
                              onClick={() => handleHardwareScan('escpos_ble', p)}
                              className="h-8 rounded-md border border-slate-200 px-2.5 hover:bg-slate-50 dark:border-slate-700"
                            >
                              Re-pair
                            </button>
                          )}
                          {p.status === 'connected' &&
                            (p.protocol === 'escpos_ble' || p.protocol === 'usb_serial') && (
                              <button
                                type="button"
                                onClick={() => {
                                  disconnectHardwareSession(p.protocol, p.address);
                                  updatePrinterStatus(p.id, 'disconnected');
                                }}
                                className="h-8 rounded-md border border-slate-200 px-2.5 dark:border-slate-700"
                              >
                                Disconnect
                              </button>
                            )}
                          <button
                            type="button"
                            onClick={() =>
                              printOrder(sampleOrderForPreview, { printerId: p.id, isReprint: true })
                            }
                            className="h-8 rounded-md bg-slate-900 px-3 font-medium text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900"
                          >
                            Test print
                          </button>
                          {businessPrinters.length > 1 && (
                            <button
                              type="button"
                              onClick={() => deletePrinter(p.id)}
                              className="p-1.5 text-slate-400 hover:text-red-600"
                              aria-label={`Remove ${p.name}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {isEditing && (
                        <div className="grid grid-cols-1 gap-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-3 dark:border-slate-800 dark:bg-slate-950/60">
                          <div>
                            <label className="mb-1 block text-[11px] text-slate-500">
                              Connection protocol
                            </label>
                            <select
                              value={p.protocol}
                              onChange={(e) =>
                                savePrinter({
                                  ...p,
                                  protocol: e.target.value as PrinterProtocol,
                                })
                              }
                              className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900"
                            >
                              {PROTOCOL_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="mb-1 block text-[11px] text-slate-500">
                              Printer command mode
                            </label>
                            <select
                              value={activeMode}
                              onChange={(e) =>
                                savePrinter({
                                  ...p,
                                  commandMode: e.target.value as PrinterCommandMode,
                                })
                              }
                              className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900"
                            >
                              {COMMAND_MODE_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="mb-1 block text-[11px] text-slate-500">
                              Paper width &amp; encoding
                            </label>
                            <div className="grid grid-cols-2 gap-1.5">
                              <select
                                value={p.paperWidth}
                                onChange={(e) =>
                                  savePrinter({
                                    ...p,
                                    paperWidth: Number(e.target.value) as 58 | 80,
                                  })
                                }
                                className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900"
                              >
                                <option value={58}>58mm</option>
                                <option value={80}>80mm</option>
                              </select>
                              <select
                                value={p.encoding}
                                onChange={(e) =>
                                  savePrinter({
                                    ...p,
                                    encoding: e.target.value as PrinterDevice['encoding'],
                                  })
                                }
                                className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900"
                              >
                                <option value="UTF-8">UTF-8</option>
                                <option value="CP437">CP437</option>
                                <option value="PC858">PC858</option>
                                <option value="GB18030">GB18030</option>
                              </select>
                            </div>
                          </div>

                          {p.protocol === 'escpos_ble' && (
                            <>
                              <div>
                                <label className="mb-1 block text-[11px] text-slate-500">
                                  BLE packet size (MTU)
                                </label>
                                <select
                                  value={p.mtuChunkSize ?? 20}
                                  onChange={(e) =>
                                    savePrinter({
                                      ...p,
                                      mtuChunkSize: Number(e.target.value) as 20 | 60 | 100 | 180,
                                    })
                                  }
                                  className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900"
                                >
                                  <option value={20}>20 bytes (Budget / Under-₹700 Safe)</option>
                                  <option value={60}>60 bytes (Balanced)</option>
                                  <option value={100}>100 bytes (Fast Commercial)</option>
                                  <option value={180}>180 bytes (High-Speed BLE)</option>
                                </select>
                              </div>
                              <div>
                                <label className="mb-1 block text-[11px] text-slate-500">
                                  Packet delay (ms)
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  max={100}
                                  value={p.packetDelayMs ?? 22}
                                  onChange={(e) =>
                                    savePrinter({
                                      ...p,
                                      packetDelayMs: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                                    })
                                  }
                                  className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900"
                                />
                              </div>
                            </>
                          )}

                          {p.protocol === 'usb_serial' && (
                            <div>
                              <label className="mb-1 block text-[11px] text-slate-500">
                                Serial baud rate
                              </label>
                              <select
                                value={p.baudRate ?? 9600}
                                onChange={(e) =>
                                  savePrinter({
                                    ...p,
                                    baudRate: Number(e.target.value) as 9600 | 19200 | 38400 | 115200,
                                  })
                                }
                                className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900"
                              >
                                <option value={9600}>9600 (Budget / Bluetooth SPP)</option>
                                <option value={19200}>19200</option>
                                <option value={38400}>38400</option>
                                <option value={115200}>115200 (High-Speed USB)</option>
                              </select>
                            </div>
                          )}

                          <div>
                            <label className="mb-1 block text-[11px] text-slate-500">
                              Print darkness (Raster / Pocket)
                            </label>
                            <select
                              value={p.density ?? 'normal'}
                              onChange={(e) =>
                                savePrinter({
                                  ...p,
                                  density: e.target.value as PrinterDevice['density'],
                                })
                              }
                              className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900"
                            >
                              <option value="light">Light</option>
                              <option value="normal">Normal</option>
                              <option value="dark">Dark (Recommended for budget paper)</option>
                            </select>
                          </div>

                          {(p.protocol === 'wifi_network' || p.protocol === 'escpos_spp_bridge') && (
                            <div className="sm:col-span-2">
                              <label className="mb-1 block text-[11px] text-slate-500">
                                Local / LAN HTTP Print Bridge URL
                              </label>
                              <input
                                value={p.bridgeUrl ?? ''}
                                onChange={(e) =>
                                  savePrinter({ ...p, bridgeUrl: e.target.value })
                                }
                                placeholder="http://127.0.0.1:9100/print"
                                className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                              />
                            </div>
                          )}

                          <div className="flex flex-wrap items-center gap-4 sm:col-span-3">
                            <label className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                              <input
                                type="checkbox"
                                checked={Boolean(p.cutPaper)}
                                onChange={(e) =>
                                  savePrinter({ ...p, cutPaper: e.target.checked })
                                }
                              />
                              Auto-cut paper (commercial printers)
                            </label>
                            <label className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                              <input
                                type="checkbox"
                                checked={Boolean(p.openDrawer)}
                                onChange={(e) =>
                                  savePrinter({ ...p, openDrawer: e.target.checked })
                                }
                              />
                              Kick cash drawer after print
                            </label>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                  <span className="font-display text-sm font-semibold">
                    Print queue ({businessPrintJobs.length})
                  </span>
                  {businessPrintJobs.length > 0 && (
                    <button
                      type="button"
                      onClick={clearCompletedPrintJobs}
                      className="text-slate-500 hover:text-slate-900 dark:hover:text-slate-200"
                    >
                      Clear printed
                    </button>
                  )}
                </div>
                {businessPrintJobs.length === 0 ? (
                  <div className="p-8 text-center text-slate-500">
                    No print jobs sent yet. Failed jobs remain queued here for safe retry without duplicating invoices.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {businessPrintJobs.slice(0, 20).map((job) => (
                      <div key={job.id} className="flex items-start justify-between gap-3 px-5 py-3">
                        <div>
                          <div className="font-mono font-medium">
                            {job.invoiceNumber}
                            {job.isReprint ? ' (reprint)' : ''} · {job.printerName}
                          </div>
                          <div className="mt-0.5 text-slate-500">
                            <span
                              className={
                                job.status === 'printed'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : job.status === 'failed'
                                    ? 'font-medium text-red-700 dark:text-red-400'
                                    : 'text-amber-700'
                              }
                            >
                              {job.status}
                            </span>{' '}
                            · Attempt {job.attempts} · {job.byteLength} bytes ·{' '}
                            {formatDateTime(job.updatedAt)}
                          </div>
                          {job.errorMessage && (
                            <div className="mt-0.5 text-[11px] text-red-700 dark:text-red-400">
                              {job.errorMessage}
                            </div>
                          )}
                        </div>
                        {job.status === 'failed' && (
                          <button
                            type="button"
                            onClick={() => retryPrintJob(job.id)}
                            className="flex h-8 shrink-0 items-center gap-1 rounded-md border border-slate-300 px-2.5 font-medium hover:bg-slate-50 dark:border-slate-700"
                          >
                            <RefreshCw className="h-3 w-3" />
                            <span>Retry</span>
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 5. Outlets & Team RBAC */}
      {tab === 'team' && (
        <div className="space-y-6 text-xs">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!empName.trim() || !empEmail.trim()) return;
                saveUser({
                  id: editingUserId ?? undefined,
                  name: empName.trim(),
                  email: empEmail.trim(),
                  pin: empPin.trim() || '1234',
                  role: empRole,
                  outletId: empOutletId || currentOutlet.id,
                  active: true,
                  permissions: empRole === 'owner' ? { ...OWNER_PERMISSIONS } : empPerms,
                });
                setEditingUserId(null);
                setEmpName('');
                setEmpEmail('');
                setEmpPin('1234');
                setEmpRole('cashier');
                setEmpPerms({ ...CASHIER_PERMISSIONS });
              }}
              className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
            >
              <h2 className="font-display text-sm font-semibold">
                {editingUserId ? 'Edit employee' : 'Add employee'}
              </h2>
              <input
                required
                value={empName}
                onChange={(e) => setEmpName(e.target.value)}
                placeholder="Full name *"
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 dark:border-slate-700 dark:bg-slate-950"
              />
              <input
                required
                type="email"
                value={empEmail}
                onChange={(e) => setEmpEmail(e.target.value)}
                placeholder="Email *"
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 dark:border-slate-700 dark:bg-slate-950"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={empRole}
                  onChange={(e) => {
                    const r = e.target.value as 'owner' | 'cashier';
                    setEmpRole(r);
                    setEmpPerms(r === 'owner' ? { ...OWNER_PERMISSIONS } : { ...CASHIER_PERMISSIONS });
                  }}
                  className="h-9 rounded-lg border border-slate-200 bg-white px-2 dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="cashier">Cashier / Employee</option>
                  <option value="owner">Owner / Admin</option>
                </select>
                <input
                  required
                  value={empPin}
                  onChange={(e) => setEmpPin(e.target.value)}
                  placeholder="PIN (e.g. 5678)"
                  className="h-9 rounded-lg border border-slate-200 bg-white px-3 font-mono dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <select
                value={empOutletId}
                onChange={(e) => setEmpOutletId(e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 dark:border-slate-700 dark:bg-slate-950"
              >
                {businessOutlets.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>

              {empRole === 'cashier' && (
                <div className="space-y-1.5 border-t border-slate-200 pt-3 dark:border-slate-800">
                  <div className="font-medium text-slate-700 dark:text-slate-300">
                    Cashier permissions
                  </div>
                  {(
                    [
                      ['canDiscount', 'Apply discounts'],
                      ['canCancelOrder', 'Cancel completed orders'],
                      ['canRefundOrder', 'Issue refunds'],
                      ['canManageCustomers', 'Manage customers'],
                      ['canManageProducts', 'Manage products'],
                      ['canManageInventory', 'Manage inventory'],
                      ['canViewReports', 'View reports & dashboard'],
                      ['canCustomizeBilling', 'Customize POS screen'],
                      ['canUseAI', 'Use AI assistant'],
                      ['canAccessSettings', 'Access settings'],
                    ] as Array<[keyof UserPermissions, string]>
                  ).map(([k, label]) => (
                    <label key={k} className="flex cursor-pointer items-center justify-between py-0.5">
                      <span>{label}</span>
                      <input
                        type="checkbox"
                        checked={Boolean(empPerms[k])}
                        onChange={(e) =>
                          setEmpPerms((p) => ({ ...p, [k]: e.target.checked }))
                        }
                      />
                    </label>
                  ))}
                  {empPerms.canDiscount && (
                    <div className="flex items-center justify-between pt-1">
                      <span>Max discount (%)</span>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        value={empPerms.maxDiscountPercent}
                        onChange={(e) =>
                          setEmpPerms((p) => ({
                            ...p,
                            maxDiscountPercent: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                          }))
                        }
                        className="h-7 w-16 rounded border border-slate-200 bg-white px-2 text-right font-mono dark:border-slate-700 dark:bg-slate-950"
                      />
                    </div>
                  )}
                </div>
              )}

              <button
                type="submit"
                className="h-9 rounded-lg bg-blue-600 px-4 font-semibold text-white hover:bg-blue-700"
              >
                {editingUserId ? 'Update member' : 'Add member'}
              </button>
            </form>

            <div className="space-y-6 lg:col-span-2">
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
                <div className="px-5 py-3.5 font-display text-sm font-semibold">
                  Team accounts ({businessUsers.length})
                </div>
                {businessUsers.map((u) => (
                  <div key={u.id} className="flex items-center justify-between gap-3 px-5 py-3">
                    <div>
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {u.name}
                      </div>
                      <div className="text-slate-500">
                        {u.email} · <span className="capitalize">{u.role}</span> · PIN{' '}
                        <span className="font-mono">{u.pin}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingUserId(u.id);
                          setEmpName(u.name);
                          setEmpEmail(u.email);
                          setEmpPin(u.pin);
                          setEmpRole(u.role === 'owner' ? 'owner' : 'cashier');
                          setEmpOutletId(u.outletId ?? currentOutlet.id);
                          setEmpPerms({ ...u.permissions });
                        }}
                        className="font-medium text-blue-600 hover:underline dark:text-blue-400"
                      >
                        Edit
                      </button>
                      {u.id !== currentUser.id && (
                        <button
                          type="button"
                          onClick={() => deleteUser(u.id)}
                          className="text-slate-400 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h2 className="font-display text-sm font-semibold">
                  Outlets & counters ({businessOutlets.length})
                </h2>
                <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
                  {businessOutlets.map((o) => (
                    <div key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                      <div>
                        <div className="font-medium">{o.name}</div>
                        <div className="text-slate-500">{o.address || 'No address set'}</div>
                      </div>
                      <select
                        aria-label={`Default printer for ${o.name}`}
                        value={o.printerId ?? ''}
                        onChange={(e) => saveOutlet({ ...o, printerId: e.target.value })}
                        className="h-8 rounded border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                      >
                        {businessPrinters.map((p) => (
                          <option key={p.id} value={p.id}>
                            Printer: {p.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!outletName.trim()) return;
                    saveOutlet({
                      name: outletName.trim(),
                      address: outletAddress.trim(),
                      phone: currentBusiness.phone,
                      printerId: businessPrinters[0]?.id,
                      active: true,
                    });
                    setOutletName('');
                    setOutletAddress('');
                  }}
                  className="mt-3 flex flex-wrap gap-2 border-t border-slate-200 pt-3 dark:border-slate-800"
                >
                  <input
                    required
                    value={outletName}
                    onChange={(e) => setOutletName(e.target.value)}
                    placeholder="New outlet name"
                    className="h-8 flex-1 rounded-md border border-slate-200 bg-white px-2.5 dark:border-slate-700 dark:bg-slate-950"
                  />
                  <input
                    value={outletAddress}
                    onChange={(e) => setOutletAddress(e.target.value)}
                    placeholder="Address"
                    className="h-8 flex-1 rounded-md border border-slate-200 bg-white px-2.5 dark:border-slate-700 dark:bg-slate-950"
                  />
                  <button
                    type="submit"
                    className="flex h-8 items-center gap-1 rounded-md bg-slate-900 px-3 font-medium text-white dark:bg-white dark:text-slate-900"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add</span>
                  </button>
                </form>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 6. Backup & Audit Log */}
      {tab === 'backup' && (
        <div className="space-y-6 text-xs">
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="font-display text-sm font-semibold">Offline storage & JSON backup</h2>
            <p className="mt-1 text-slate-500">
              All businesses, products, invoices, configurations, and stock movements are stored locally on this device. {pendingSyncCount} local change{pendingSyncCount === 1 ? '' : 's'} recorded since last backup export.
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  downloadJson(
                    `tillcraft-backup-${new Date().toISOString().slice(0, 10)}.json`,
                    exportDatabase()
                  );
                  markLocalRecordsSynced();
                }}
                className="flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-4 font-semibold text-white hover:bg-blue-700"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download full JSON backup</span>
              </button>
              <input
                ref={backupInputRef}
                type="file"
                accept="application/json"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = () => {
                    try {
                      const parsed = JSON.parse(String(reader.result ?? '')) as PosDatabase;
                      const res = importDatabase(parsed);
                      if (!res.ok) notify(res.error ?? 'Restore failed.', 'error');
                    } catch {
                      notify('Invalid JSON backup file.', 'error');
                    }
                  };
                  reader.readAsText(file);
                  e.target.value = '';
                }}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => backupInputRef.current?.click()}
                className="flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3.5 font-medium hover:bg-slate-50 dark:border-slate-700"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Restore backup</span>
              </button>
              {confirmReset ? (
                <button
                  type="button"
                  onClick={() => {
                    resetDemoData();
                    setConfirmReset(false);
                  }}
                  className="h-9 rounded-lg bg-red-600 px-3.5 font-medium text-white hover:bg-red-700"
                >
                  Confirm reset all data
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmReset(true)}
                  className="h-9 rounded-lg border border-slate-200 px-3.5 text-red-700 hover:bg-red-50 dark:border-slate-700 dark:text-red-400"
                >
                  Reset starter data
                </button>
              )}
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="border-b border-slate-200 px-5 py-3.5 font-display text-sm font-semibold dark:border-slate-800">
              Audit log ({businessAuditLogs.length})
            </div>
            <div className="max-h-80 overflow-y-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-slate-100 text-slate-500 dark:border-slate-800">
                    <th className="px-5 py-2 font-medium">Time</th>
                    <th className="px-3 py-2 font-medium">User</th>
                    <th className="px-3 py-2 font-medium">Event</th>
                    <th className="px-5 py-2 font-medium">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {businessAuditLogs.slice(0, 60).map((log) => (
                    <tr key={log.id}>
                      <td className="px-5 py-2 whitespace-nowrap text-slate-500 tabular-nums">
                        {formatDateTime(log.createdAt)}
                      </td>
                      <td className="px-3 py-2 font-medium">{log.userName}</td>
                      <td className="px-3 py-2 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                        {log.action}
                      </td>
                      <td className="px-5 py-2 text-slate-600 dark:text-slate-400">{log.details}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
