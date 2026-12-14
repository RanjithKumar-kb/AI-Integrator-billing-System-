import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Clock,
  Download,
  Minus,
  Plus,
  Printer,
  Search,
  Share2,
  ShoppingBag,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { usePos } from '../store/PosContext';
import {
  DiscountType,
  Order,
  PAYMENT_METHOD_LABELS,
  PaymentMethod,
  PaymentRecord,
  Product,
  SWATCH_STYLES,
} from '../types/pos';
import {
  computeCartTotals,
  derivePaymentSummary,
  formatDateTime,
  formatMoney,
  formatVariantSummary,
  generateId,
  roundMoney,
} from '../utils/billing';
import {
  downloadEscPosFile,
  prepareReceiptShareFile,
  sharePreparedReceipt,
} from '../services/printerAdapter';
import { ProductMediaTile } from './ProductMediaTile';
import { ReceiptPreview } from './ReceiptPreview';

const WEIGHT_PRESETS = [0.25, 0.5, 1, 1.5, 2, 5];
const PAYMENT_METHODS: PaymentMethod[] = ['cash', 'upi', 'card', 'bank_transfer', 'credit'];

export const BillingView: React.FC<{
  showHeldDrawer: boolean;
  setShowHeldDrawer: (open: boolean) => void;
}> = ({ showHeldDrawer, setShowHeldDrawer }) => {
  const {
    currentBusiness,
    currentOutlet,
    currentUser,
    activeConfig,
    defaultReceiptTemplate,
    businessCategories,
    businessProducts,
    businessCustomers,
    businessOrders,
    businessPrinters,
    billingCategoryFilter,
    setBillingCategoryFilter,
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
    cancelOrder,
    completeCheckout,
    printOrder,
    saveCustomer,
    notify,
  } = usePos();

  const [search, setSearch] = useState('');
  const [selectedProductForModal, setSelectedProductForModal] = useState<Product | null>(null);
  const [modalVariants, setModalVariants] = useState<Record<string, string>>({});
  const [modalQty, setModalQty] = useState<string>('1');
  const [modalNote, setModalNote] = useState<string>('');
  const [expandedCartKey, setExpandedCartKey] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);

  // Quick customer add modal
  const [showNewCustomer, setShowNewCustomer] = useState(false);
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('');

  // Checkout modal state
  const [showCheckout, setShowCheckout] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');
  const [paymentLines, setPaymentLines] = useState<PaymentRecord[]>([]);
  const [draftMethod, setDraftMethod] = useState<PaymentMethod>('cash');
  const [draftAmount, setDraftAmount] = useState<string>('');
  const [draftRef, setDraftRef] = useState<string>('');
  const [draftConfirmed, setDraftConfirmed] = useState<boolean>(true);

  // Completed order receipt modal
  const [completedOrder, setCompletedOrder] = useState<Order | null>(null);
  const [selectedPrinterId, setSelectedPrinterId] = useState<string>(
    currentOutlet.printerId ?? businessPrinters[0]?.id ?? ''
  );
  const [isPrinting, setIsPrinting] = useState(false);
  const [duplicatePrompt, setDuplicatePrompt] = useState(false);
  const preparedShareFileRef = useRef<File | null>(null);

  // Optional camera barcode scanner modal
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerError, setScannerError] = useState('');
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const selectedReceiptPrinter = useMemo(
    () => businessPrinters.find((p) => p.id === selectedPrinterId) ?? businessPrinters[0],
    [businessPrinters, selectedPrinterId]
  );

  useEffect(() => {
    preparedShareFileRef.current = null;
    if (!completedOrder) return;
    let cancelled = false;
    prepareReceiptShareFile(completedOrder, currentBusiness, {
      ...defaultReceiptTemplate,
      paperWidth: selectedReceiptPrinter?.paperWidth ?? defaultReceiptTemplate.paperWidth,
    }).then((file) => {
      if (!cancelled) preparedShareFileRef.current = file;
    });
    return () => {
      cancelled = true;
    };
  }, [completedOrder, currentBusiness, defaultReceiptTemplate, selectedReceiptPrinter]);

  const cur = currentBusiness.currencySymbol;

  const activeCategories = useMemo(
    () => businessCategories.filter((c) => c.active),
    [businessCategories]
  );

  const visibleProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return businessProducts.filter((p) => {
      if (billingCategoryFilter !== 'all' && p.categoryId !== billingCategoryFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q)
      );
    });
  }, [businessProducts, billingCategoryFilter, search]);

  const heldOrders = useMemo(
    () => businessOrders.filter((o) => o.status === 'held' || o.status === 'draft'),
    [businessOrders]
  );

  const totals = useMemo(
    () =>
      computeCartTotals(
        cart,
        orderDiscountType,
        orderDiscountValue,
        currentBusiness.taxInclusive
      ),
    [cart, orderDiscountType, orderDiscountValue, currentBusiness.taxInclusive]
  );

  const checkoutPaySummary = useMemo(
    () => derivePaymentSummary(totals.grandTotal, paymentLines),
    [totals.grandTotal, paymentLines]
  );

  const openProductSelector = (product: Product) => {
    if (!product.available) {
      notify(`${product.name} is marked unavailable.`, 'warning');
      return;
    }
    const defaults: Record<string, string> = {};
    product.variants.forEach((group) => {
      if (group.required && group.options[0]) {
        defaults[group.name] = group.options[0].label;
      }
    });
    setModalVariants(defaults);
    setModalQty(product.isWeightBased ? '1' : '1');
    setModalNote('');
    setSelectedProductForModal(product);
  };

  const handleProductTap = (product: Product) => {
    if (product.variants.length > 0 || product.isWeightBased) {
      openProductSelector(product);
      return;
    }
    addToCart(product, { quantity: 1 });
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    const q = search.trim().toLowerCase();
    if (!q) return;
    const exact = businessProducts.find(
      (p) =>
        (p.barcode && p.barcode.toLowerCase() === q) ||
        (p.sku && p.sku.toLowerCase() === q)
    );
    if (exact) {
      handleProductTap(exact);
      setSearch('');
      notify(`Added ${exact.name}`);
    }
  };

  const confirmModalAdd = () => {
    if (!selectedProductForModal) return;
    const parsedQty = parseFloat(modalQty);
    if (!Number.isFinite(parsedQty) || parsedQty <= 0) {
      notify('Enter a valid quantity greater than zero.', 'warning');
      return;
    }
    addToCart(selectedProductForModal, {
      quantity: parsedQty,
      selectedVariants: modalVariants,
      note: modalNote,
    });
    setSelectedProductForModal(null);
  };

  const openCheckoutModal = () => {
    if (cart.length === 0) return;
    setCheckoutError('');
    setPaymentLines([]);
    setDraftMethod('cash');
    setDraftAmount(totals.grandTotal.toFixed(2));
    setDraftRef('');
    setDraftConfirmed(true);
    setShowCheckout(true);
  };

  const addPaymentLine = (overrideMethod?: PaymentMethod, overrideAmount?: number) => {
    const method = overrideMethod ?? draftMethod;
    const amt = roundMoney(overrideAmount ?? parseFloat(draftAmount));
    if (!Number.isFinite(amt) || amt <= 0) {
      setCheckoutError('Enter a payment amount greater than zero.');
      return;
    }
    if (method !== 'credit' && !draftConfirmed) {
      setCheckoutError('Confirm that this payment was actually received before recording it.');
      return;
    }
    const line: PaymentRecord = {
      id: generateId('pay'),
      method,
      amount: amt,
      reference: draftRef.trim(),
      recordedAt: new Date().toISOString(),
      recordedBy: currentUser.name,
      confirmed: method === 'credit' ? false : draftConfirmed,
    };
    const next = [...paymentLines, line];
    setPaymentLines(next);
    const nextSummary = derivePaymentSummary(totals.grandTotal, next);
    setDraftAmount(nextSummary.balanceDue > 0 ? nextSummary.balanceDue.toFixed(2) : '');
    setDraftRef('');
    setCheckoutError('');
  };

  const finalizeOrder = () => {
    let linesToSubmit = paymentLines;
    // If no line added yet and cashier clicks Complete directly with a valid confirmed amount entered
    if (linesToSubmit.length === 0) {
      const amt = roundMoney(parseFloat(draftAmount));
      if (Number.isFinite(amt) && amt > 0) {
        if (draftMethod !== 'credit' && !draftConfirmed) {
          setCheckoutError('Confirm payment receipt before completing the bill.');
          return;
        }
        linesToSubmit = [
          {
            id: generateId('pay'),
            method: draftMethod,
            amount: amt,
            reference: draftRef.trim(),
            recordedAt: new Date().toISOString(),
            recordedBy: currentUser.name,
            confirmed: draftMethod === 'credit' ? false : draftConfirmed,
          },
        ];
      }
    }

    const result = completeCheckout(linesToSubmit);
    if (!result.ok || !result.order) {
      setCheckoutError(result.error ?? 'Unable to complete checkout.');
      return;
    }
    setShowCheckout(false);
    setMobileCartOpen(false);
    setDuplicatePrompt(false);
    setSelectedPrinterId(currentOutlet.printerId ?? businessPrinters[0]?.id ?? '');
    setCompletedOrder(result.order);
    notify(`Invoice ${result.order.invoiceNumber} saved.`, 'success');
  };

  const triggerPrint = async (allowDuplicate = false) => {
    if (!completedOrder || isPrinting) return;
    setIsPrinting(true);
    try {
      const res = await printOrder(completedOrder, {
        printerId: selectedPrinterId,
        allowDuplicate,
        isReprint: allowDuplicate,
      });
      if (res.duplicateBlocked) {
        setDuplicatePrompt(true);
      } else {
        setDuplicatePrompt(false);
      }
    } finally {
      setIsPrinting(false);
    }
  };

  const handleQuickCustomerSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!custName.trim()) return;
    const created = saveCustomer({
      name: custName,
      phone: custPhone,
      email: '',
      address: '',
      notes: '',
    });
    setSelectedCustomerId(created.id);
    setCustName('');
    setCustPhone('');
    setShowNewCustomer(false);
  };

  // Camera barcode detector effect
  useEffect(() => {
    if (!scannerOpen) return;
    let cancelled = false;
    let stream: MediaStream | null = null;
    let timer: number | null = null;

    const start = async () => {
      setScannerError('');
      const BarcodeDetectorCtor = (
        window as unknown as {
          BarcodeDetector?: new (opts?: { formats?: string[] }) => {
            detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue: string }>>;
          };
        }
      ).BarcodeDetector;

      if (!navigator.mediaDevices?.getUserMedia) {
        setScannerError('Camera access is not supported in this browser.');
        return;
      }

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        if (!BarcodeDetectorCtor) {
          setScannerError(
            'Live barcode decoding is unavailable in this browser. Type or scan with a USB/Bluetooth keyboard scanner into the search field.'
          );
          return;
        }
        const detector = new BarcodeDetectorCtor({
          formats: ['ean_13', 'ean_8', 'code_128', 'upc_a', 'upc_e', 'qr_code'],
        });
        timer = window.setInterval(async () => {
          if (!videoRef.current || videoRef.current.readyState < 2) return;
          try {
            const codes = await detector.detect(videoRef.current);
            if (codes[0]?.rawValue) {
              const code = codes[0].rawValue.trim();
              const match = businessProducts.find(
                (p) => p.barcode === code || p.sku.toLowerCase() === code.toLowerCase()
              );
              setScannerOpen(false);
              if (match) {
                handleProductTap(match);
                notify(`Scanned ${match.name}`, 'success');
              } else {
                setSearch(code);
                notify(`No exact product matched barcode "${code}".`, 'warning');
              }
            }
          } catch {
            // ignore transient frame read errors
          }
        }, 450);
      } catch (err) {
        setScannerError(
          err instanceof Error ? err.message : 'Unable to access camera. Check browser permissions.'
        );
      }
    };

    start();
    return () => {
      cancelled = true;
      if (timer) window.clearInterval(timer);
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [scannerOpen, businessProducts]);

  const gridColsClass =
    activeConfig.billingLayout === 'list'
      ? 'grid-cols-1'
      : activeConfig.columns === 2
        ? 'grid-cols-2'
        : activeConfig.columns === 3
          ? 'grid-cols-2 sm:grid-cols-3'
          : 'grid-cols-2 sm:grid-cols-3 xl:grid-cols-4';

  const modalUnitPrice = useMemo(() => {
    if (!selectedProductForModal) return 0;
    let delta = 0;
    selectedProductForModal.variants.forEach((group) => {
      const val = modalVariants[group.name];
      if (!val) return;
      val.split(', ').forEach((label) => {
        const opt = group.options.find((o) => o.label === label);
        if (opt) delta += opt.priceDelta;
      });
    });
    return roundMoney(selectedProductForModal.sellingPrice + delta);
  }, [selectedProductForModal, modalVariants]);

  const visibleOrderFields = activeConfig.orderFields.filter((f) => f.visible);
  const totalCartUnits = roundMoney(cart.reduce((s, i) => s + (i.isWeightBased ? 1 : i.quantity), 0));

  const cartPanelContent = (
    <div className="flex h-full flex-col bg-white dark:bg-slate-900">
      {/* Order Mode & Resumed indicator */}
      <div className="border-b border-slate-200 px-4 py-3 dark:border-slate-800">
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-1 flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
            {activeConfig.orderModes.map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setOrderMode(mode)}
                className={`flex-1 whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  orderMode === mode
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setMobileCartOpen(false)}
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden dark:hover:bg-slate-800"
            aria-label="Close bill panel"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Customer picker */}
        <div className="mt-2.5 flex items-center gap-2">
          <select
            aria-label="Select customer"
            value={selectedCustomerId ?? ''}
            onChange={(e) => setSelectedCustomerId(e.target.value || null)}
            className="h-9 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-800 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          >
            <option value="">Guest checkout</option>
            {businessCustomers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.phone ? ` · ${c.phone}` : ''}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setShowNewCustomer(true)}
            title="Add new customer"
            className="flex h-9 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <UserPlus className="h-3.5 w-3.5" />
            <span>New</span>
          </button>
        </div>

        {/* Dynamic custom order fields from BusinessConfig */}
        {visibleOrderFields.length > 0 && (
          <div className="mt-2.5 grid grid-cols-2 gap-2">
            {visibleOrderFields.map((field) => {
              const val = orderFieldValues[field.key];
              if (field.type === 'checkbox') {
                return (
                  <label
                    key={field.id}
                    className="col-span-2 flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(val)}
                      onChange={(e) =>
                        setOrderFieldValues((prev) => ({ ...prev, [field.key]: e.target.checked }))
                      }
                      className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                    />
                    <span>
                      {field.label}
                      {field.required ? ' *' : ''}
                    </span>
                  </label>
                );
              }
              return (
                <div key={field.id} className={visibleOrderFields.length === 1 ? 'col-span-2' : ''}>
                  <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {field.label}
                    {field.required ? ' *' : ''}
                  </label>
                  {field.type === 'select' ? (
                    <select
                      value={String(val ?? '')}
                      onChange={(e) =>
                        setOrderFieldValues((prev) => ({ ...prev, [field.key]: e.target.value }))
                      }
                      className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-800 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    >
                      <option value="">Select...</option>
                      {(field.options ?? []).map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type={field.type === 'number' ? 'number' : 'text'}
                      value={String(val ?? '')}
                      placeholder={field.placeholder ?? ''}
                      onChange={(e) =>
                        setOrderFieldValues((prev) => ({ ...prev, [field.key]: e.target.value }))
                      }
                      className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-800 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}

        {resumedOrderId && (
          <div className="mt-2 text-[11px] font-medium text-amber-700 dark:text-amber-400">
            Editing resumed order · Complete checkout to issue final invoice
          </div>
        )}
      </div>

      {/* Cart lines */}
      <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
        {cart.length === 0 ? (
          <div className="flex h-full min-h-[220px] flex-col items-center justify-center px-6 text-center">
            <ShoppingBag className="h-7 w-7 text-slate-300 dark:text-slate-700" />
            <p className="mt-3 text-sm font-medium text-slate-700 dark:text-slate-300">
              Current bill is empty
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Tap products on the left to add items immediately.
            </p>
          </div>
        ) : (
          cart.map((item, idx) => {
            const snap = totals.items[idx];
            const variantText = formatVariantSummary(item.selectedVariants);
            const isExpanded = expandedCartKey === item.cartKey;
            const step = item.isWeightBased ? 0.25 : 1;
            return (
              <div key={item.cartKey} className="px-4 py-3">
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setExpandedCartKey(isExpanded ? null : item.cartKey)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                      {item.productName}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                      {formatMoney(item.unitPrice, cur)} / {item.unit}
                      {variantText ? ` · ${variantText}` : ''}
                    </div>
                    {item.note && (
                      <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        Note: {item.note}
                      </div>
                    )}
                    {snap && snap.discountAmount > 0 && (
                      <div className="mt-0.5 text-[11px] text-emerald-700 tabular-nums dark:text-emerald-400">
                        Line discount -{formatMoney(snap.discountAmount, cur)}
                      </div>
                    )}
                  </button>
                  <div className="shrink-0 text-right font-mono text-sm font-medium text-slate-900 tabular-nums dark:text-slate-100">
                    {formatMoney(snap?.lineTotal ?? item.unitPrice * item.quantity, cur)}
                  </div>
                </div>

                <div className="mt-2 flex items-center justify-between gap-2">
                  <div className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-700">
                    <button
                      type="button"
                      onClick={() => updateCartItem(item.cartKey, { quantity: item.quantity - step })}
                      className="flex h-8 w-8 items-center justify-center text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                      aria-label="Decrease quantity"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <input
                      type="number"
                      step={item.isWeightBased ? '0.05' : '1'}
                      min="0"
                      aria-label="Quantity"
                      value={item.quantity}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        if (Number.isFinite(v) && v > 0) {
                          updateCartItem(item.cartKey, { quantity: v });
                        }
                      }}
                      className="h-8 w-14 border-x border-slate-200 bg-transparent text-center font-mono text-xs font-medium text-slate-900 tabular-nums focus:outline-none dark:border-slate-700 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={() => updateCartItem(item.cartKey, { quantity: item.quantity + step })}
                      className="flex h-8 w-8 items-center justify-center text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                      aria-label="Increase quantity"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setExpandedCartKey(isExpanded ? null : item.cartKey)}
                      className="text-xs text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                    >
                      {isExpanded ? 'Done' : 'Note / disc'}
                    </button>
                    <button
                      type="button"
                      onClick={() => removeCartItem(item.cartKey)}
                      className="p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                      aria-label={`Remove ${item.productName}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="mt-2.5 space-y-2 border-t border-slate-100 pt-2.5 dark:border-slate-800">
                    <input
                      type="text"
                      value={item.note}
                      onChange={(e) => updateCartItem(item.cartKey, { note: e.target.value })}
                      placeholder="Item instruction or note..."
                      className="h-8 w-full rounded-md border border-slate-200 bg-white px-2.5 text-xs focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
                    />
                    {currentUser.permissions.canDiscount && (
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">Discount</span>
                        <select
                          value={item.discountType}
                          onChange={(e) =>
                            updateCartItem(item.cartKey, {
                              discountType: e.target.value as DiscountType,
                            })
                          }
                          className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                        >
                          <option value="percent">%</option>
                          <option value="fixed">{cur}</option>
                        </select>
                        <input
                          type="number"
                          min="0"
                          max={item.discountType === 'percent' ? currentUser.permissions.maxDiscountPercent : undefined}
                          value={item.discountValue || ''}
                          placeholder="0"
                          onChange={(e) => {
                            const raw = Math.max(0, parseFloat(e.target.value) || 0);
                            const capped =
                              item.discountType === 'percent'
                                ? Math.min(currentUser.permissions.maxDiscountPercent, raw)
                                : raw;
                            updateCartItem(item.cartKey, { discountValue: capped });
                          }}
                          className="h-8 w-20 rounded-md border border-slate-200 bg-white px-2 font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-950"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Discount + Totals + Actions */}
      <div className="border-t border-slate-200 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-950/60">
        {currentUser.permissions.canDiscount && cart.length > 0 && (
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <span className="text-xs text-slate-600 dark:text-slate-400">Bill discount</span>
            <div className="flex items-center gap-1.5">
              <select
                aria-label="Order discount type"
                value={orderDiscountType}
                onChange={(e) => setOrderDiscountType(e.target.value as DiscountType)}
                className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900"
              >
                <option value="percent">%</option>
                <option value="fixed">{cur}</option>
              </select>
              <input
                type="number"
                min="0"
                max={orderDiscountType === 'percent' ? currentUser.permissions.maxDiscountPercent : undefined}
                value={orderDiscountValue || ''}
                placeholder="0"
                onChange={(e) => {
                  const raw = Math.max(0, parseFloat(e.target.value) || 0);
                  setOrderDiscountValue(
                    orderDiscountType === 'percent'
                      ? Math.min(currentUser.permissions.maxDiscountPercent, raw)
                      : raw
                  );
                }}
                className="h-8 w-20 rounded-md border border-slate-200 bg-white px-2 text-right font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
          </div>
        )}

        <div className="space-y-1 text-xs">
          <div className="flex justify-between text-slate-600 dark:text-slate-400">
            <span>Subtotal ({totalCartUnits})</span>
            <span className="font-mono tabular-nums">{formatMoney(totals.subtotal, cur)}</span>
          </div>
          {totals.itemDiscountTotal + totals.orderDiscountAmount > 0 && (
            <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
              <span>Discounts</span>
              <span className="font-mono tabular-nums">
                -{formatMoney(totals.itemDiscountTotal + totals.orderDiscountAmount, cur)}
              </span>
            </div>
          )}
          <div className="flex justify-between text-slate-600 dark:text-slate-400">
            <span>
              {currentBusiness.taxName}
              {currentBusiness.taxInclusive ? ' (included)' : ''}
            </span>
            <span className="font-mono tabular-nums">{formatMoney(totals.taxTotal, cur)}</span>
          </div>
          <div className="flex items-baseline justify-between border-t border-slate-200 pt-2 text-slate-900 dark:border-slate-800 dark:text-white">
            <span className="font-display text-sm font-semibold">Total</span>
            <span className="font-mono text-xl font-semibold tabular-nums">
              {formatMoney(totals.grandTotal, cur)}
            </span>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-3 gap-2">
          <button
            type="button"
            disabled={cart.length === 0}
            onClick={() => holdOrDraftCart('held')}
            className="h-9 whitespace-nowrap rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Hold
          </button>
          <button
            type="button"
            disabled={cart.length === 0}
            onClick={() => holdOrDraftCart('draft')}
            className="h-9 whitespace-nowrap rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Draft
          </button>
          {confirmClear ? (
            <button
              type="button"
              onClick={() => {
                clearCart();
                setConfirmClear(false);
              }}
              onMouseLeave={() => setConfirmClear(false)}
              className="h-9 whitespace-nowrap rounded-lg bg-red-600 text-xs font-medium text-white hover:bg-red-700"
            >
              Confirm?
            </button>
          ) : (
            <button
              type="button"
              disabled={cart.length === 0}
              onClick={() => setConfirmClear(true)}
              className="h-9 whitespace-nowrap rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 transition-colors hover:text-red-600 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:text-red-400"
            >
              Clear
            </button>
          )}
        </div>

        <button
          type="button"
          disabled={cart.length === 0}
          onClick={openCheckoutModal}
          className="mt-2 flex h-11 w-full items-center justify-center whitespace-nowrap rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:bg-slate-300 disabled:text-slate-500 dark:disabled:bg-slate-800 dark:disabled:text-slate-500"
        >
          Charge {formatMoney(totals.grandTotal, cur)}
        </button>
      </div>
    </div>
  );

  const categoryButtons = (
    <div
      className={
        activeConfig.categoryPosition === 'left'
          ? 'flex w-36 shrink-0 flex-col gap-1 overflow-y-auto border-r border-slate-200 pr-3 dark:border-slate-800'
          : 'flex items-center gap-1.5 overflow-x-auto pb-1'
      }
    >
      <button
        type="button"
        onClick={() => setBillingCategoryFilter('all')}
        className={`h-9 shrink-0 whitespace-nowrap rounded-lg px-3.5 text-xs font-medium transition-colors ${
          activeConfig.categoryPosition === 'left' ? 'text-left' : ''
        } ${
          billingCategoryFilter === 'all'
            ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
            : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
        }`}
      >
        All items
      </button>
      {activeCategories.map((cat) => {
        const active = billingCategoryFilter === cat.id;
        return (
          <button
            key={cat.id}
            type="button"
            onClick={() => setBillingCategoryFilter(cat.id)}
            className={`h-9 shrink-0 whitespace-nowrap rounded-lg px-3.5 text-xs font-medium transition-colors ${
              activeConfig.categoryPosition === 'left' ? 'truncate text-left' : ''
            } ${
              active
                ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            {cat.name}
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="flex h-[calc(100vh-3.5rem)] overflow-hidden">
      {/* Left: Touch Catalog Canvas */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden p-4 lg:p-5">
        {/* Search & scanner bar */}
        <div className="mb-3 flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={handleSearchKeyDown}
              placeholder="Search item, SKU, or scan barcode and press Enter..."
              className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-8 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                aria-label="Clear search"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setScannerOpen(true)}
            className="flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Camera className="h-4 w-4" />
            <span className="hidden sm:inline">Scan</span>
          </button>
        </div>

        {/* Category + Product layout */}
        <div
          className={`flex min-h-0 flex-1 gap-3 ${
            activeConfig.categoryPosition === 'left' ? 'flex-row' : 'flex-col'
          }`}
        >
          {categoryButtons}

          <div className="min-h-0 flex-1 overflow-y-auto pb-20 lg:pb-2">
            {visibleProducts.length === 0 ? (
              <div className="flex h-56 flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 text-center dark:border-slate-700">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  No matching items
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Clear your search filter or switch to another category.
                </p>
              </div>
            ) : (
              <div className={`grid gap-3 ${gridColsClass}`}>
                {visibleProducts.map((product) => {
                  const isLowStock =
                    currentBusiness.trackInventory &&
                    product.trackStock &&
                    !product.isService &&
                    product.stockQty <= product.minStockLevel;
                  const swatch = SWATCH_STYLES[product.buttonColor] ?? SWATCH_STYLES.slate;
                  const padClass =
                    activeConfig.buttonSize === 'sm'
                      ? 'p-2.5'
                      : activeConfig.buttonSize === 'lg'
                        ? 'p-4'
                        : 'p-3';

                  if (activeConfig.billingLayout === 'list') {
                    return (
                      <button
                        key={product.id}
                        type="button"
                        onClick={() => handleProductTap(product)}
                        disabled={!product.available}
                        className={`flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white text-left transition-colors hover:border-blue-500 active:scale-[0.995] disabled:opacity-45 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-blue-500 ${padClass}`}
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <ProductMediaTile
                            name={product.name}
                            imageUrl={product.imageUrl}
                            color={product.buttonColor}
                            showImage={activeConfig.showImages}
                            compact
                            className="h-11 w-11 shrink-0 rounded-md"
                          />
                          <div className="min-w-0">
                            <div className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                              {product.name}
                            </div>
                            <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                              {product.variants.length > 0
                                ? `${product.variants.length} option group${product.variants.length > 1 ? 's' : ''}`
                                : product.isWeightBased
                                  ? `By ${product.unit}`
                                  : product.isService
                                    ? 'Service'
                                    : product.unit}
                              {activeConfig.showSku && product.sku ? ` · ${product.sku}` : ''}
                              {activeConfig.showStock && currentBusiness.trackInventory && product.trackStock && !product.isService
                                ? ` · ${product.stockQty} left`
                                : ''}
                            </div>
                          </div>
                        </div>
                        <div className="shrink-0 font-mono text-sm font-semibold text-slate-900 tabular-nums dark:text-white">
                          {formatMoney(product.sellingPrice, cur)}
                        </div>
                      </button>
                    );
                  }

                  if (activeConfig.billingLayout === 'compact') {
                    return (
                      <button
                        key={product.id}
                        type="button"
                        onClick={() => handleProductTap(product)}
                        disabled={!product.available}
                        className={`relative flex min-h-[84px] flex-col justify-between overflow-hidden rounded-lg border border-slate-200 bg-white text-left transition-colors hover:border-blue-500 active:scale-[0.985] disabled:opacity-45 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-blue-500 ${padClass}`}
                      >
                        <span aria-hidden="true" className={`absolute inset-x-0 top-0 h-1 ${swatch.bar}`} />
                        <div className="line-clamp-2 pt-0.5 text-sm font-medium leading-snug text-slate-900 dark:text-slate-100">
                          {product.name}
                        </div>
                        <div className="mt-2 flex items-baseline justify-between gap-1">
                          <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums dark:text-white">
                            {formatMoney(product.sellingPrice, cur)}
                            {product.isWeightBased ? (
                              <span className="font-sans text-[11px] font-normal text-slate-500">
                                /{product.unit}
                              </span>
                            ) : null}
                          </span>
                          {activeConfig.showStock && currentBusiness.trackInventory && product.trackStock && !product.isService && (
                            <span
                              className={`text-[11px] tabular-nums ${
                                isLowStock
                                  ? 'font-medium text-amber-700 dark:text-amber-400'
                                  : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {product.stockQty}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  }

                  return (
                    <button
                      key={product.id}
                      type="button"
                      onClick={() => handleProductTap(product)}
                      disabled={!product.available}
                      className="group flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white text-left transition-colors hover:border-blue-500 active:scale-[0.99] disabled:opacity-45 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-blue-500"
                    >
                      <ProductMediaTile
                        name={product.name}
                        imageUrl={product.imageUrl}
                        color={product.buttonColor}
                        showImage={activeConfig.showImages}
                        className={`w-full ${
                          activeConfig.buttonSize === 'sm'
                            ? 'h-20'
                            : activeConfig.buttonSize === 'lg'
                              ? 'h-36'
                              : 'h-28'
                        }`}
                      />
                      <div className={`flex flex-1 flex-col justify-between ${padClass}`}>
                        <div>
                          <div className="line-clamp-2 text-sm font-medium leading-snug text-slate-900 dark:text-slate-100">
                            {product.name}
                          </div>
                          {(product.variants.length > 0 || (activeConfig.showSku && product.sku)) && (
                            <div className="mt-1 truncate text-[11px] text-slate-500 dark:text-slate-400">
                              {product.variants.map((v) => v.name).join(' / ')}
                              {activeConfig.showSku && product.sku
                                ? `${product.variants.length > 0 ? ' · ' : ''}${product.sku}`
                                : ''}
                            </div>
                          )}
                        </div>
                        <div className="mt-2.5 flex items-baseline justify-between gap-2">
                          <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums dark:text-white">
                            {formatMoney(product.sellingPrice, cur)}
                            {product.isWeightBased ? (
                              <span className="font-sans text-[11px] font-normal text-slate-500">
                                /{product.unit}
                              </span>
                            ) : null}
                          </span>
                          {activeConfig.showStock &&
                            currentBusiness.trackInventory &&
                            product.trackStock &&
                            !product.isService && (
                              <span
                                className={`text-[11px] tabular-nums ${
                                  product.stockQty === 0
                                    ? 'font-medium text-red-700 dark:text-red-400'
                                    : isLowStock
                                      ? 'font-medium text-amber-700 dark:text-amber-400'
                                      : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                {product.stockQty} {product.unit}
                              </span>
                            )}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Desktop Right Cart Pane */}
      <aside className="hidden w-[370px] shrink-0 border-l border-slate-200 lg:block xl:w-[400px] dark:border-slate-800">
        {cartPanelContent}
      </aside>

      {/* Mobile Floating Charge Bar (compact, well under 15% viewport height) */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white px-4 py-2.5 lg:hidden dark:border-slate-800 dark:bg-slate-900">
        <button
          type="button"
          onClick={() => setMobileCartOpen(true)}
          className="flex h-11 w-full items-center justify-between rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white"
        >
          <span>View bill · {totalCartUnits} item{totalCartUnits === 1 ? '' : 's'}</span>
          <span className="font-mono tabular-nums">{formatMoney(totals.grandTotal, cur)}</span>
        </button>
      </div>

      {/* Mobile Cart Drawer */}
      {mobileCartOpen && (
        <div className="fixed inset-0 z-40 flex justify-end bg-slate-950/50 lg:hidden">
          <div className="h-full w-full max-w-md">{cartPanelContent}</div>
        </div>
      )}

      {/* Variant / Weight Selection Modal */}
      {selectedProductForModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                  {selectedProductForModal.name}
                </h3>
                <p className="mt-0.5 font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
                  {formatMoney(modalUnitPrice, cur)} / {selectedProductForModal.unit}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedProductForModal(null)}
                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              {selectedProductForModal.variants.map((group) => (
                <div key={group.name}>
                  <div className="mb-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                    {group.name}
                    {group.multiSelect ? ' (select multiple)' : ''}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {group.options.map((opt) => {
                      const current = modalVariants[group.name] ?? '';
                      const selectedList = current ? current.split(', ') : [];
                      const isSelected = selectedList.includes(opt.label);
                      return (
                        <button
                          key={opt.label}
                          type="button"
                          onClick={() => {
                            if (group.multiSelect) {
                              const next = isSelected
                                ? selectedList.filter((x) => x !== opt.label)
                                : [...selectedList, opt.label];
                              setModalVariants((prev) => ({
                                ...prev,
                                [group.name]: next.join(', '),
                              }));
                            } else {
                              setModalVariants((prev) => ({ ...prev, [group.name]: opt.label }));
                            }
                          }}
                          className={`min-h-[40px] whitespace-nowrap rounded-lg border px-3.5 text-xs font-medium transition-colors ${
                            isSelected
                              ? 'border-blue-600 bg-blue-600 text-white'
                              : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200'
                          }`}
                        >
                          {opt.label}
                          {opt.priceDelta !== 0
                            ? ` (${opt.priceDelta > 0 ? '+' : ''}${formatMoney(opt.priceDelta, cur)})`
                            : ''}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}

              <div>
                <div className="mb-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                  {selectedProductForModal.isWeightBased
                    ? `Weight (${selectedProductForModal.unit})`
                    : 'Quantity'}
                </div>
                {selectedProductForModal.isWeightBased && (
                  <div className="mb-2 grid grid-cols-6 gap-1.5">
                    {WEIGHT_PRESETS.map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => setModalQty(String(w))}
                        className={`h-9 rounded-md border font-mono text-xs tabular-nums ${
                          parseFloat(modalQty) === w
                            ? 'border-blue-600 bg-blue-600 text-white'
                            : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
                        }`}
                      >
                        {w}
                      </button>
                    ))}
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const step = selectedProductForModal.isWeightBased ? 0.25 : 1;
                      const next = Math.max(step, roundMoney((parseFloat(modalQty) || step) - step));
                      setModalQty(String(next));
                    }}
                    className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700"
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                  <input
                    type="number"
                    step={selectedProductForModal.isWeightBased ? '0.05' : '1'}
                    min="0.01"
                    value={modalQty}
                    onChange={(e) => setModalQty(e.target.value)}
                    className="h-10 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-center font-mono text-sm font-semibold tabular-nums focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const step = selectedProductForModal.isWeightBased ? 0.25 : 1;
                      const next = roundMoney((parseFloat(modalQty) || 0) + step);
                      setModalQty(String(next));
                    }}
                    className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Special note (optional)
                </label>
                <input
                  type="text"
                  value={modalNote}
                  onChange={(e) => setModalNote(e.target.value)}
                  placeholder="Alteration cuff, no spice, box note..."
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setSelectedProductForModal(null)}
                className="h-10 rounded-lg border border-slate-200 px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmModalAdd}
                className="h-10 rounded-lg bg-blue-600 px-5 text-sm font-semibold text-white hover:bg-blue-700"
              >
                Add · {formatMoney(modalUnitPrice * Math.max(0, parseFloat(modalQty) || 0), cur)}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Checkout / Split Payment Modal */}
      {showCheckout && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                  Record payment
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Support full, partial, credit, or split payments across methods.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCheckout(false)}
                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-3 divide-x divide-slate-200 border-y border-slate-200 py-3 dark:divide-slate-800 dark:border-slate-800">
              <div className="pr-3">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Invoice total</div>
                <div className="mt-0.5 font-mono text-lg font-semibold text-slate-900 tabular-nums dark:text-white">
                  {formatMoney(totals.grandTotal, cur)}
                </div>
              </div>
              <div className="px-3">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Confirmed paid</div>
                <div className="mt-0.5 font-mono text-lg font-semibold text-emerald-700 tabular-nums dark:text-emerald-400">
                  {formatMoney(checkoutPaySummary.amountPaid, cur)}
                </div>
              </div>
              <div className="pl-3">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {checkoutPaySummary.changeDue > 0 ? 'Change due' : 'Balance due'}
                </div>
                <div className="mt-0.5 font-mono text-lg font-semibold text-slate-900 tabular-nums dark:text-white">
                  {formatMoney(
                    checkoutPaySummary.changeDue > 0
                      ? checkoutPaySummary.changeDue
                      : checkoutPaySummary.balanceDue,
                    cur
                  )}
                </div>
              </div>
            </div>

            <div className="mt-4 space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {PAYMENT_METHODS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setDraftMethod(m)}
                    className={`h-9 whitespace-nowrap rounded-lg border px-3 text-xs font-medium transition-colors ${
                      draftMethod === m
                        ? 'border-blue-600 bg-blue-600 text-white'
                        : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
                    }`}
                  >
                    {PAYMENT_METHOD_LABELS[m]}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-xs text-slate-600 dark:text-slate-400">
                    Amount ({cur})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={draftAmount}
                    onChange={(e) => setDraftAmount(e.target.value)}
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-sm font-medium tabular-nums focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-600 dark:text-slate-400">
                    Reference / UTR (optional)
                  </label>
                  <input
                    type="text"
                    value={draftRef}
                    onChange={(e) => setDraftRef(e.target.value)}
                    placeholder={draftMethod === 'cash' ? 'Optional drawer note' : 'Approval / txn ID'}
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              </div>

              {draftMethod === 'cash' && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setDraftAmount(checkoutPaySummary.balanceDue.toFixed(2))}
                    className="h-8 rounded-md border border-slate-200 px-2.5 font-mono text-xs hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    Exact
                  </button>
                  {[10, 20, 50, 100].map((bill) => (
                    <button
                      key={bill}
                      type="button"
                      onClick={() =>
                        setDraftAmount(
                          String(
                            Math.ceil((checkoutPaySummary.balanceDue || totals.grandTotal) / bill) *
                              bill
                          )
                        )
                      }
                      className="h-8 rounded-md border border-slate-200 px-2.5 font-mono text-xs tabular-nums hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                    >
                      {cur}
                      {Math.ceil((checkoutPaySummary.balanceDue || totals.grandTotal) / bill) * bill}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex items-center justify-between gap-2">
                {draftMethod !== 'credit' ? (
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={draftConfirmed}
                      onChange={(e) => setDraftConfirmed(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-blue-600"
                    />
                    <span>Payment manually confirmed received</span>
                  </label>
                ) : (
                  <span className="text-xs text-amber-700 dark:text-amber-400">
                    Recorded as unpaid credit balance due.
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => addPaymentLine()}
                  className="h-8 shrink-0 whitespace-nowrap rounded-md border border-slate-300 px-3 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-slate-800"
                >
                  + Add split line
                </button>
              </div>

              {paymentLines.length > 0 && (
                <div className="divide-y divide-slate-100 border-t border-slate-200 pt-2 dark:divide-slate-800 dark:border-slate-800">
                  {paymentLines.map((line) => (
                    <div key={line.id} className="flex items-center justify-between py-1.5 text-xs">
                      <span className="text-slate-700 dark:text-slate-300">
                        {PAYMENT_METHOD_LABELS[line.method]}
                        {line.reference ? ` · ${line.reference}` : ''}
                        {line.method === 'credit' ? ' · Unpaid' : ' · Confirmed'}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-medium tabular-nums">
                          {formatMoney(line.amount, cur)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setPaymentLines((prev) => prev.filter((p) => p.id !== line.id))}
                          className="text-slate-400 hover:text-red-600"
                          aria-label="Remove payment line"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs text-slate-600 dark:text-slate-400">
                  Order notes (optional)
                </label>
                <input
                  type="text"
                  value={orderNotes}
                  onChange={(e) => setOrderNotes(e.target.value)}
                  placeholder="Optional invoice note..."
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              {checkoutError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300">
                  {checkoutError}
                </div>
              )}
            </div>

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCheckout(false)}
                className="h-10 rounded-lg border border-slate-200 px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Back
              </button>
              <button
                type="button"
                onClick={finalizeOrder}
                className="h-10 whitespace-nowrap rounded-lg bg-blue-600 px-5 text-sm font-semibold text-white hover:bg-blue-700"
              >
                Complete & Save Invoice
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Invoice Saved & Thermal Receipt Print Modal */}
      {completedOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-y-auto rounded-xl border border-slate-200 bg-white md:flex-row md:overflow-hidden dark:border-slate-800 dark:bg-slate-900">
            <div className="flex-1 overflow-y-auto bg-slate-100 p-5 dark:bg-slate-950">
              <ReceiptPreview
                order={completedOrder}
                business={currentBusiness}
                template={{
                  ...defaultReceiptTemplate,
                  paperWidth:
                    selectedReceiptPrinter?.paperWidth ?? defaultReceiptTemplate.paperWidth,
                }}
              />
            </div>
            <div className="flex w-full shrink-0 flex-col justify-between p-5 md:w-64">
              <div>
                <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
                  <Check className="h-4 w-4" />
                  <span className="text-xs font-semibold">Invoice saved locally</span>
                </div>
                <h3 className="mt-1 font-display text-lg font-semibold text-slate-900 tabular-nums dark:text-white">
                  {completedOrder.invoiceNumber}
                </h3>
                <p className="mt-1 font-mono text-sm text-slate-600 tabular-nums dark:text-slate-400">
                  {formatMoney(completedOrder.grandTotal, cur)} · {completedOrder.paymentStatus}
                </p>
                {completedOrder.changeDue > 0 && (
                  <p className="mt-2 text-xs font-medium text-slate-800 tabular-nums dark:text-slate-200">
                    Return change: {formatMoney(completedOrder.changeDue, cur)}
                  </p>
                )}

                <div className="mt-4">
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Printer
                  </label>
                  <select
                    value={selectedPrinterId}
                    onChange={(e) => setSelectedPrinterId(e.target.value)}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    {businessPrinters.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.paperWidth}mm)
                      </option>
                    ))}
                  </select>
                  {selectedReceiptPrinter?.protocol === 'android_rawbt' && (
                    <p className="mt-2 rounded-lg border border-blue-200 bg-blue-50/70 p-2 text-[11px] leading-relaxed text-blue-800 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-200">
                      RawBT bridge is connected by default for Android Bluetooth Classic printers.{' '}
                      <a
                        href="https://play.google.com/store/apps/details?id=ru.a402d.rawbtprinter"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-semibold underline"
                      >
                        Get RawBT service
                      </a>{' '}
                      once on your phone, or use Settings → Printers → Scan Bluetooth (BLE) for BLE printers with no second app.
                    </p>
                  )}
                </div>

                {duplicatePrompt && (
                  <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-300">
                    This invoice was already printed. Confirm to print a duplicate copy without creating a new bill.
                    <button
                      type="button"
                      onClick={() => triggerPrint(true)}
                      className="mt-2 block font-semibold underline"
                    >
                      Print duplicate copy
                    </button>
                  </div>
                )}
              </div>

              <div className="mt-5 space-y-2">
                <button
                  type="button"
                  disabled={isPrinting}
                  onClick={() => triggerPrint(false)}
                  className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-blue-600 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  <Printer className="h-4 w-4" />
                  <span>{isPrinting ? 'Sending...' : 'Print receipt'}</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const res = await sharePreparedReceipt(
                      preparedShareFileRef.current,
                      completedOrder,
                      currentBusiness,
                      {
                        ...defaultReceiptTemplate,
                        paperWidth:
                          selectedReceiptPrinter?.paperWidth ?? defaultReceiptTemplate.paperWidth,
                      }
                    );
                    if (res.ok) {
                      notify(
                        res.shared
                          ? `Shared ${res.fileName} to printer app.`
                          : `Saved ${res.fileName} — open it in your printer app (RawBT / FunPrint / iPrint).`,
                        'success'
                      );
                    } else if (res.error && res.error !== 'Share sheet cancelled.') {
                      notify(res.error, 'warning');
                    }
                  }}
                  className="flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  <span>Share to printer app (PNG)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const res = downloadEscPosFile(
                      completedOrder,
                      currentBusiness,
                      {
                        ...defaultReceiptTemplate,
                        paperWidth:
                          selectedReceiptPrinter?.paperWidth ?? defaultReceiptTemplate.paperWidth,
                      },
                      selectedReceiptPrinter?.encoding ?? 'UTF-8',
                      selectedReceiptPrinter?.commandMode ?? 'budget_escpos'
                    );
                    if (res.ok) {
                      notify(`Downloaded ${res.fileName} (${res.byteLength} bytes).`, 'success');
                    } else if (res.error) {
                      notify(res.error, 'error');
                    }
                  }}
                  className="flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download ESC/POS file</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCompletedOrder(null)}
                  className="h-9 w-full rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Start new bill
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Held & Draft Orders Drawer */}
      {showHeldDrawer && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/50">
          <div className="flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
              <h3 className="font-display text-base font-semibold">Held & draft orders</h3>
              <button
                type="button"
                onClick={() => setShowHeldDrawer(false)}
                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
              {heldOrders.length === 0 ? (
                <div className="flex h-48 flex-col items-center justify-center px-6 text-center">
                  <Clock className="h-6 w-6 text-slate-300 dark:text-slate-700" />
                  <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                    No held or draft orders right now.
                  </p>
                </div>
              ) : (
                heldOrders.map((order) => (
                  <div key={order.id} className="p-4">
                    <div className="flex items-start justify-between">
                      <div>
                        <div className="font-mono text-sm font-semibold tabular-nums">
                          {order.invoiceNumber}
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          {order.status === 'held' ? 'Held' : 'Draft'} · {order.orderMode} ·{' '}
                          {order.items.length} line{order.items.length === 1 ? '' : 's'}
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          {order.customerSnapshot?.name ?? 'Guest'} · {formatDateTime(order.createdAt)}
                        </div>
                      </div>
                      <div className="font-mono text-sm font-semibold tabular-nums">
                        {formatMoney(order.grandTotal, cur)}
                      </div>
                    </div>
                    <div className="mt-3 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          resumeOrder(order.id);
                          setShowHeldDrawer(false);
                        }}
                        className="h-8 rounded-md bg-blue-600 px-3 text-xs font-medium text-white hover:bg-blue-700"
                      >
                        Resume bill
                      </button>
                      <button
                        type="button"
                        onClick={() => cancelOrder(order.id, 'Discarded held bill')}
                        className="h-8 rounded-md border border-slate-200 px-3 text-xs text-slate-600 hover:text-red-600 dark:border-slate-700 dark:text-slate-300"
                      >
                        Discard
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Quick Customer Modal */}
      {showNewCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form
            onSubmit={handleQuickCustomerSave}
            className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
          >
            <h3 className="font-display text-base font-semibold">Quick add customer</h3>
            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs text-slate-600 dark:text-slate-400">Name *</label>
                <input
                  required
                  autoFocus
                  type="text"
                  value={custName}
                  onChange={(e) => setCustName(e.target.value)}
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-600 dark:text-slate-400">Phone</label>
                <input
                  type="tel"
                  value={custPhone}
                  onChange={(e) => setCustPhone(e.target.value)}
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNewCustomer(false)}
                className="h-9 rounded-lg border border-slate-200 px-3.5 text-xs font-medium dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-9 rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-700"
              >
                Save & attach
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Camera Barcode Scanner Modal */}
      {scannerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold">Camera barcode scanner</h3>
              <button
                type="button"
                onClick={() => setScannerOpen(false)}
                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-3 overflow-hidden rounded-lg bg-slate-950">
              <video ref={videoRef} playsInline muted className="aspect-video w-full object-cover" />
            </div>
            {scannerError ? (
              <p className="mt-3 text-xs text-amber-700 dark:text-amber-400">{scannerError}</p>
            ) : (
              <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                Hold an EAN, UPC, Code 128, or QR label steadily in front of the camera.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
