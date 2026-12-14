import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Printer, Search, Share2, X } from 'lucide-react';
import { usePos } from '../store/PosContext';
import { Order, OrderStatus, PAYMENT_METHOD_LABELS, PaymentMethod } from '../types/pos';
import {
  exportToCsv,
  formatDateTime,
  formatMoney,
  formatVariantSummary,
} from '../utils/billing';
import {
  downloadEscPosFile,
  prepareReceiptShareFile,
  sharePreparedReceipt,
} from '../services/printerAdapter';
import { ReceiptPreview } from './ReceiptPreview';

const STATUS_TABS: Array<{ key: 'all' | OrderStatus; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'completed', label: 'Completed' },
  { key: 'held', label: 'Held' },
  { key: 'draft', label: 'Drafts' },
  { key: 'refunded', label: 'Refunded' },
  { key: 'cancelled', label: 'Cancelled' },
];

export const OrdersView: React.FC = () => {
  const {
    currentBusiness,
    currentUser,
    businessOrders,
    businessUsers,
    businessPrinters,
    defaultReceiptTemplate,
    resumeOrder,
    recordAdditionalPayment,
    cancelOrder,
    refundOrder,
    printOrder,
    notify,
  } = usePos();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | OrderStatus>('all');
  const [cashierFilter, setCashierFilter] = useState<string>('all');
  const [dateFilter, setDateFilter] = useState<string>('');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [showReceipt, setShowReceipt] = useState(false);

  // Payment settlement form
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('cash');
  const [payRef, setPayRef] = useState('');

  // Cancel / refund inline reason prompt
  const [actionMode, setActionMode] = useState<'cancel' | 'refund' | null>(null);
  const [actionReason, setActionReason] = useState('');

  const cur = currentBusiness.currencySymbol;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return businessOrders.filter((o) => {
      if (currentUser.role === 'cashier' && !currentUser.permissions.canViewReports) {
        // Cashiers see their own bills + any open held/draft bills at the counter
        if (o.cashierId !== currentUser.id && o.status !== 'held' && o.status !== 'draft') {
          return false;
        }
      }
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (cashierFilter !== 'all' && o.cashierId !== cashierFilter) return false;
      if (dateFilter && !o.createdAt.startsWith(dateFilter)) return false;
      if (!q) return true;
      return (
        o.invoiceNumber.toLowerCase().includes(q) ||
        (o.customerSnapshot?.name.toLowerCase().includes(q) ?? false) ||
        o.cashierName.toLowerCase().includes(q) ||
        o.orderMode.toLowerCase().includes(q)
      );
    });
  }, [businessOrders, currentUser, statusFilter, cashierFilter, dateFilter, search]);

  const selectedOrder: Order | null = useMemo(
    () => businessOrders.find((o) => o.id === selectedOrderId) ?? null,
    [businessOrders, selectedOrderId]
  );

  const preferredPrinter = useMemo(
    () => businessPrinters.find((p) => p.isPreferred) ?? businessPrinters[0],
    [businessPrinters]
  );

  const preparedShareFileRef = useRef<File | null>(null);

  useEffect(() => {
    preparedShareFileRef.current = null;
    if (!selectedOrder) return;
    let cancelled = false;
    prepareReceiptShareFile(selectedOrder, currentBusiness, {
      ...defaultReceiptTemplate,
      paperWidth: preferredPrinter?.paperWidth ?? defaultReceiptTemplate.paperWidth,
    }).then((file) => {
      if (!cancelled) preparedShareFileRef.current = file;
    });
    return () => {
      cancelled = true;
    };
  }, [selectedOrder, currentBusiness, defaultReceiptTemplate, preferredPrinter]);

  const openOrder = (order: Order) => {
    setSelectedOrderId(order.id);
    setShowReceipt(false);
    setActionMode(null);
    setActionReason('');
    setPayAmount(order.balanceDue > 0 ? order.balanceDue.toFixed(2) : '');
    setPayMethod('cash');
    setPayRef('');
  };

  const handleExportCsv = () => {
    exportToCsv(
      `${currentBusiness.invoicePrefix.toLowerCase()}-orders.csv`,
      ['Invoice', 'Date', 'Mode', 'Customer', 'Cashier', 'Status', 'Payment Status', 'Subtotal', 'Discounts', 'Tax', 'Total', 'Paid', 'Balance Due'],
      filtered.map((o) => [
        o.invoiceNumber,
        o.createdAt,
        o.orderMode,
        o.customerSnapshot?.name ?? 'Guest',
        o.cashierName,
        o.status,
        o.paymentStatus,
        o.subtotal,
        o.itemDiscountTotal + o.orderDiscountAmount,
        o.taxTotal,
        o.grandTotal,
        o.amountPaid,
        o.balanceDue,
      ])
    );
  };

  return (
    <div className="mx-auto max-w-[1320px] space-y-5 p-5 lg:p-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Orders & invoices
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Immutable transaction snapshots · {filtered.length} shown
          </p>
        </div>
        <button
          type="button"
          onClick={handleExportCsv}
          disabled={filtered.length === 0}
          className="flex h-9 items-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Export CSV</span>
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search invoice number, customer, cashier..."
            className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-xs focus:border-blue-600 focus:outline-none dark:border-slate-800 dark:bg-slate-900"
          />
        </div>
        <input
          type="date"
          aria-label="Filter by date"
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value)}
          className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs dark:border-slate-800 dark:bg-slate-900"
        />
        {currentUser.role !== 'cashier' && (
          <select
            aria-label="Filter by employee"
            value={cashierFilter}
            onChange={(e) => setCashierFilter(e.target.value)}
            className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs dark:border-slate-800 dark:bg-slate-900"
          >
            <option value="all">All employees</option>
            {businessUsers.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-200/70 p-1 dark:bg-slate-800">
        {STATUS_TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setStatusFilter(t.key)}
            className={`whitespace-nowrap rounded-md px-3 py-1 text-xs font-medium transition-colors ${
              statusFilter === t.key
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        {filtered.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-500 dark:text-slate-400">
            No orders match the current filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <th className="px-4 py-3 font-medium">Invoice</th>
                  <th className="px-3 py-3 font-medium">Date</th>
                  <th className="px-3 py-3 font-medium">Customer</th>
                  <th className="px-3 py-3 font-medium">Mode</th>
                  <th className="px-3 py-3 font-medium">Cashier</th>
                  <th className="px-3 py-3 font-medium">Status</th>
                  <th className="px-3 py-3 text-right font-medium">Balance due</th>
                  <th className="px-4 py-3 text-right font-medium">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.map((order) => (
                  <tr
                    key={order.id}
                    onClick={() => openOrder(order)}
                    className="cursor-pointer transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50"
                  >
                    <td className="px-4 py-3 font-mono font-medium text-slate-900 tabular-nums dark:text-slate-100">
                      {order.invoiceNumber}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap text-slate-500 tabular-nums dark:text-slate-400">
                      {formatDateTime(order.createdAt)}
                    </td>
                    <td className="px-3 py-3 text-slate-700 dark:text-slate-300">
                      {order.customerSnapshot?.name ?? 'Guest'}
                    </td>
                    <td className="px-3 py-3 text-slate-600 dark:text-slate-400">{order.orderMode}</td>
                    <td className="px-3 py-3 text-slate-600 dark:text-slate-400">{order.cashierName}</td>
                    <td className="px-3 py-3">
                      <span
                        className={
                          order.status === 'completed' && order.paymentStatus === 'paid'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : order.status === 'held' ||
                                order.status === 'draft' ||
                                order.paymentStatus === 'partial'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-red-700 dark:text-red-400'
                        }
                      >
                        {order.status.charAt(0).toUpperCase() + order.status.slice(1)} ·{' '}
                        {order.paymentStatus}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {order.balanceDue > 0 ? formatMoney(order.balanceDue, cur) : '—'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-medium text-slate-900 tabular-nums dark:text-slate-100">
                      {formatMoney(order.grandTotal, cur)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Order Detail Drawer */}
      {selectedOrder && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/50">
          <div className="flex h-full w-full max-w-xl flex-col border-l border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
              <div>
                <h2 className="font-display text-lg font-semibold font-mono tabular-nums">
                  {selectedOrder.invoiceNumber}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {formatDateTime(selectedOrder.createdAt)} · {selectedOrder.outletName} · Config v
                  {selectedOrder.configVersion}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrderId(null)}
                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-5">
              {showReceipt ? (
                <div className="rounded-xl bg-slate-100 p-5 dark:bg-slate-950">
                  <ReceiptPreview
                    order={selectedOrder}
                    business={currentBusiness}
                    template={defaultReceiptTemplate}
                  />
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-4 text-xs">
                    <div>
                      <div className="text-slate-500 dark:text-slate-400">Customer</div>
                      <div className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
                        {selectedOrder.customerSnapshot?.name ?? 'Guest checkout'}
                      </div>
                      {selectedOrder.customerSnapshot?.phone && (
                        <div className="text-slate-500">{selectedOrder.customerSnapshot.phone}</div>
                      )}
                    </div>
                    <div>
                      <div className="text-slate-500 dark:text-slate-400">Handled by</div>
                      <div className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
                        {selectedOrder.cashierName}
                      </div>
                      <div className="text-slate-500">
                        {selectedOrder.orderMode} · {selectedOrder.status}
                      </div>
                    </div>
                    {Object.entries(selectedOrder.orderFieldValues).map(([k, v]) => (
                      <div key={k}>
                        <div className="text-slate-500 dark:text-slate-400">{k}</div>
                        <div className="mt-0.5 font-medium">{v === true ? 'Yes' : String(v)}</div>
                      </div>
                    ))}
                  </div>

                  <div>
                    <div className="mb-2 text-xs font-semibold text-slate-900 dark:text-white">
                      Line items snapshot
                    </div>
                    <div className="divide-y divide-slate-100 border-y border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                      {selectedOrder.items.map((item) => (
                        <div key={item.id} className="flex items-start justify-between py-2.5 text-xs">
                          <div>
                            <div className="font-medium text-slate-900 dark:text-slate-100">
                              {item.productName}
                            </div>
                            <div className="text-slate-500 tabular-nums dark:text-slate-400">
                              {item.quantity} {item.unit} × {formatMoney(item.unitPrice, cur)}
                              {Object.keys(item.selectedVariants).length > 0
                                ? ` · ${formatVariantSummary(item.selectedVariants)}`
                                : ''}
                            </div>
                            {item.note && (
                              <div className="text-[11px] text-slate-500">Note: {item.note}</div>
                            )}
                          </div>
                          <div className="font-mono font-medium tabular-nums">
                            {formatMoney(item.lineTotal, cur)}
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="mt-3 space-y-1 text-xs">
                      <div className="flex justify-between text-slate-500">
                        <span>Subtotal</span>
                        <span className="font-mono tabular-nums">{formatMoney(selectedOrder.subtotal, cur)}</span>
                      </div>
                      {selectedOrder.itemDiscountTotal + selectedOrder.orderDiscountAmount > 0 && (
                        <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                          <span>Discounts</span>
                          <span className="font-mono tabular-nums">
                            -{formatMoney(selectedOrder.itemDiscountTotal + selectedOrder.orderDiscountAmount, cur)}
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between text-slate-500">
                        <span>{currentBusiness.taxName}</span>
                        <span className="font-mono tabular-nums">{formatMoney(selectedOrder.taxTotal, cur)}</span>
                      </div>
                      <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-semibold dark:border-slate-800">
                        <span>Total</span>
                        <span className="font-mono tabular-nums">{formatMoney(selectedOrder.grandTotal, cur)}</span>
                      </div>
                    </div>
                  </div>

                  {/* Payments */}
                  <div>
                    <div className="mb-2 text-xs font-semibold text-slate-900 dark:text-white">
                      Payments ({selectedOrder.paymentStatus})
                    </div>
                    {selectedOrder.payments.length === 0 ? (
                      <p className="text-xs text-slate-500">No payments recorded yet.</p>
                    ) : (
                      <div className="divide-y divide-slate-100 border-y border-slate-200 text-xs dark:divide-slate-800 dark:border-slate-800">
                        {selectedOrder.payments.map((p) => (
                          <div key={p.id} className="flex items-center justify-between py-2">
                            <div>
                              <span className="font-medium">{PAYMENT_METHOD_LABELS[p.method]}</span>
                              {p.reference ? ` · ${p.reference}` : ''}
                              <div className="text-[11px] text-slate-500">
                                {formatDateTime(p.recordedAt)} · {p.recordedBy}
                              </div>
                            </div>
                            <span className="font-mono font-medium tabular-nums">
                              {formatMoney(p.amount, cur)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {selectedOrder.status === 'completed' && selectedOrder.balanceDue > 0 && (
                      <div className="mt-3 space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
                        <div className="text-xs font-medium">
                          Record balance payment ({formatMoney(selectedOrder.balanceDue, cur)} due)
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                          <select
                            value={payMethod}
                            onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                            className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900"
                          >
                            <option value="cash">Cash</option>
                            <option value="upi">UPI</option>
                            <option value="card">Card</option>
                            <option value="bank_transfer">Bank transfer</option>
                          </select>
                          <input
                            type="number"
                            step="0.01"
                            value={payAmount}
                            onChange={(e) => setPayAmount(e.target.value)}
                            className="h-8 rounded-md border border-slate-200 bg-white px-2 font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-900"
                          />
                          <input
                            type="text"
                            value={payRef}
                            onChange={(e) => setPayRef(e.target.value)}
                            placeholder="Ref #"
                            className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const amt = parseFloat(payAmount);
                            if (!Number.isFinite(amt) || amt <= 0) return;
                            recordAdditionalPayment(selectedOrder.id, {
                              method: payMethod,
                              amount: amt,
                              reference: payRef,
                              confirmed: true,
                            });
                            setPayRef('');
                          }}
                          className="h-8 rounded-md bg-blue-600 px-3 text-xs font-medium text-white hover:bg-blue-700"
                        >
                          Confirm payment received
                        </button>
                      </div>
                    )}
                  </div>

                  {selectedOrder.cancelledReason && (
                    <p className="text-xs text-red-700 dark:text-red-400">
                      Cancelled by {selectedOrder.cancelledBy}: {selectedOrder.cancelledReason}
                    </p>
                  )}
                  {selectedOrder.refundedReason && (
                    <p className="text-xs text-red-700 dark:text-red-400">
                      Refund reason: {selectedOrder.refundedReason}
                    </p>
                  )}

                  {actionMode && (
                    <div className="space-y-2 rounded-lg border border-red-200 bg-red-50 p-3 dark:border-red-900 dark:bg-red-950/40">
                      <div className="text-xs font-semibold text-red-800 dark:text-red-300">
                        {actionMode === 'refund' ? 'Confirm refund & stock restock' : 'Confirm order cancellation'}
                      </div>
                      <input
                        type="text"
                        value={actionReason}
                        onChange={(e) => setActionReason(e.target.value)}
                        placeholder="Enter reason for audit log..."
                        className="h-9 w-full rounded-md border border-red-200 bg-white px-3 text-xs dark:border-red-800 dark:bg-slate-900"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (actionMode === 'refund') refundOrder(selectedOrder.id, actionReason);
                            else cancelOrder(selectedOrder.id, actionReason);
                            setActionMode(null);
                          }}
                          className="h-8 rounded-md bg-red-600 px-3 text-xs font-medium text-white hover:bg-red-700"
                        >
                          Confirm {actionMode}
                        </button>
                        <button
                          type="button"
                          onClick={() => setActionMode(null)}
                          className="h-8 rounded-md border border-slate-200 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-900"
                        >
                          Back
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-5 py-3 dark:border-slate-800">
              <div className="flex items-center gap-2">
                {(selectedOrder.status === 'held' || selectedOrder.status === 'draft') && (
                  <button
                    type="button"
                    onClick={() => {
                      resumeOrder(selectedOrder.id);
                      setSelectedOrderId(null);
                    }}
                    className="h-9 rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white hover:bg-blue-700"
                  >
                    Resume in POS
                  </button>
                )}
                {selectedOrder.status === 'completed' && currentUser.permissions.canRefundOrder && (
                  <button
                    type="button"
                    onClick={() => setActionMode('refund')}
                    className="h-9 rounded-lg border border-slate-200 px-3 text-xs font-medium text-red-700 hover:bg-red-50 dark:border-slate-700 dark:text-red-400 dark:hover:bg-red-950/30"
                  >
                    Refund
                  </button>
                )}
                {(selectedOrder.status === 'completed' ||
                  selectedOrder.status === 'held' ||
                  selectedOrder.status === 'draft') &&
                  (selectedOrder.status !== 'completed' || currentUser.permissions.canCancelOrder) && (
                    <button
                      type="button"
                      onClick={() => setActionMode('cancel')}
                      className="h-9 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-600 hover:text-red-600 dark:border-slate-700 dark:text-slate-300"
                    >
                      Cancel
                    </button>
                  )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowReceipt((s) => !s)}
                  className="h-9 rounded-lg border border-slate-200 px-3 text-xs font-medium dark:border-slate-700"
                >
                  {showReceipt ? 'Details' : 'Preview'}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const res = await sharePreparedReceipt(
                      preparedShareFileRef.current,
                      selectedOrder,
                      currentBusiness,
                      {
                        ...defaultReceiptTemplate,
                        paperWidth: preferredPrinter?.paperWidth ?? defaultReceiptTemplate.paperWidth,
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
                  className="h-9 rounded-lg border border-slate-200 px-2.5 text-xs dark:border-slate-700"
                  title="Share receipt image to printer app"
                >
                  <Share2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const res = downloadEscPosFile(
                      selectedOrder,
                      currentBusiness,
                      {
                        ...defaultReceiptTemplate,
                        paperWidth: preferredPrinter?.paperWidth ?? defaultReceiptTemplate.paperWidth,
                      },
                      preferredPrinter?.encoding ?? 'UTF-8',
                      preferredPrinter?.commandMode ?? 'budget_escpos'
                    );
                    if (res.ok) {
                      notify(`Downloaded ${res.fileName} (${res.byteLength} bytes).`, 'success');
                    } else if (res.error) {
                      notify(res.error, 'error');
                    }
                  }}
                  className="h-9 rounded-lg border border-slate-200 px-2.5 text-xs dark:border-slate-700"
                  title="Download ESC/POS bytes"
                >
                  <Download className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => printOrder(selectedOrder, { isReprint: true })}
                  className="flex h-9 items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 text-xs font-medium text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Reprint</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
