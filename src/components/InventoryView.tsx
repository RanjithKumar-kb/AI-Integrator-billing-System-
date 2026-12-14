import React, { useMemo, useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { usePos } from '../store/PosContext';
import { formatDateTime, formatMoney } from '../utils/billing';

export const InventoryView: React.FC = () => {
  const {
    currentBusiness,
    businessProducts,
    businessMovements,
    businessSuppliers,
    businessPurchases,
    updateBusiness,
    adjustStock,
    saveSupplier,
    deleteSupplier,
    recordPurchase,
  } = usePos();

  const [tab, setTab] = useState<'levels' | 'movements' | 'suppliers'>('levels');
  const [lowOnly, setLowOnly] = useState(false);

  // Stock adjustment modal
  const [adjustProdId, setAdjustProdId] = useState<string | null>(null);
  const [adjustType, setAdjustType] = useState<'in' | 'out' | 'adjustment'>('in');
  const [adjustQty, setAdjustQty] = useState('10');
  const [adjustReason, setAdjustReason] = useState('');

  // Supplier form
  const [supName, setSupName] = useState('');
  const [supContact, setSupContact] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supEmail, setSupEmail] = useState('');

  // Purchase modal
  const [purchaseOpen, setPurchaseOpen] = useState(false);
  const [purSupplierId, setPurSupplierId] = useState('');
  const [purRef, setPurRef] = useState('');
  const [purLines, setPurLines] = useState<Array<{ productId: string; quantity: string; unitCost: string }>>([]);

  const cur = currentBusiness.currencySymbol;
  const trackedProducts = useMemo(
    () =>
      businessProducts.filter((p) => {
        if (!p.trackStock || p.isService) return false;
        if (lowOnly && p.stockQty > p.minStockLevel) return false;
        return true;
      }),
    [businessProducts, lowOnly]
  );

  const lowCount = businessProducts.filter(
    (p) => p.trackStock && !p.isService && p.stockQty <= p.minStockLevel
  ).length;

  const adjustProduct = businessProducts.find((p) => p.id === adjustProdId) ?? null;

  const openPurchaseModal = () => {
    setPurSupplierId(businessSuppliers[0]?.id ?? '');
    setPurRef('');
    const first = businessProducts.find((p) => !p.isService);
    setPurLines(
      first
        ? [{ productId: first.id, quantity: '10', unitCost: String(first.purchasePrice) }]
        : []
    );
    setPurchaseOpen(true);
  };

  return (
    <div className="mx-auto max-w-[1320px] space-y-5 p-5 lg:p-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Inventory & suppliers
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {currentBusiness.trackInventory
              ? `${trackedProducts.length} tracked item${trackedProducts.length === 1 ? '' : 's'} · ${lowCount} at or below minimum`
              : 'Inventory tracking is turned off for this business'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => updateBusiness({ trackInventory: !currentBusiness.trackInventory })}
            className="h-9 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
          >
            {currentBusiness.trackInventory ? 'Disable tracking' : 'Enable tracking'}
          </button>
          {currentBusiness.trackInventory && businessSuppliers.length > 0 && (
            <button
              type="button"
              onClick={openPurchaseModal}
              className="flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" />
              <span>Record purchase</span>
            </button>
          )}
        </div>
      </div>

      {!currentBusiness.trackInventory ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900">
          <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
            Service / non-stock mode is active
          </p>
          <p className="mx-auto mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
            Ideal for salons, restaurants, and consulting teams that bill without counting physical units. Enable tracking above at any time.
          </p>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 rounded-lg bg-slate-200/70 p-1 dark:bg-slate-800">
              {(
                [
                  ['levels', 'Stock levels'],
                  ['movements', `Movements (${businessMovements.length})`],
                  ['suppliers', `Suppliers & purchases (${businessSuppliers.length})`],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setTab(k)}
                  className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium ${
                    tab === k
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {tab === 'levels' && (
              <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={lowOnly}
                  onChange={(e) => setLowOnly(e.target.checked)}
                />
                Show low stock only ({lowCount})
              </label>
            )}
          </div>

          {tab === 'levels' && (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                      <th className="px-4 py-3 font-medium">Product</th>
                      <th className="px-3 py-3 font-medium">SKU</th>
                      <th className="px-3 py-3 text-right font-medium">On hand</th>
                      <th className="px-3 py-3 text-right font-medium">Minimum</th>
                      <th className="px-3 py-3 text-right font-medium">Stock value</th>
                      <th className="px-3 py-3 font-medium">Status</th>
                      <th className="px-4 py-3 text-right font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {trackedProducts.map((p) => {
                      const out = p.stockQty === 0;
                      const low = !out && p.stockQty <= p.minStockLevel;
                      return (
                        <tr key={p.id}>
                          <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">
                            {p.name}
                          </td>
                          <td className="px-3 py-3 font-mono text-slate-500">{p.sku || '—'}</td>
                          <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums">
                            {p.stockQty} {p.unit}
                          </td>
                          <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-500">
                            {p.minStockLevel} {p.unit}
                          </td>
                          <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            {formatMoney(p.stockQty * p.purchasePrice, cur)}
                          </td>
                          <td className="px-3 py-3">
                            <span
                              className={
                                out
                                  ? 'font-medium text-red-700 dark:text-red-400'
                                  : low
                                    ? 'font-medium text-amber-700 dark:text-amber-400'
                                    : 'text-emerald-700 dark:text-emerald-400'
                              }
                            >
                              {out ? 'Out of stock' : low ? 'Low stock' : 'In stock'}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                setAdjustProdId(p.id);
                                setAdjustType('in');
                                setAdjustQty('10');
                                setAdjustReason('');
                              }}
                              className="font-medium text-blue-600 hover:underline dark:text-blue-400"
                            >
                              Adjust
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'movements' && (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              {businessMovements.length === 0 ? (
                <div className="p-10 text-center text-xs text-slate-500">
                  No stock movements recorded yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                        <th className="px-4 py-3 font-medium">Date</th>
                        <th className="px-3 py-3 font-medium">Product</th>
                        <th className="px-3 py-3 font-medium">Type</th>
                        <th className="px-3 py-3 text-right font-medium">Change</th>
                        <th className="px-3 py-3 text-right font-medium">Balance</th>
                        <th className="px-3 py-3 font-medium">Reason</th>
                        <th className="px-4 py-3 font-medium">By</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {businessMovements.slice(0, 80).map((m) => (
                        <tr key={m.id}>
                          <td className="px-4 py-2.5 whitespace-nowrap text-slate-500 tabular-nums">
                            {formatDateTime(m.createdAt)}
                          </td>
                          <td className="px-3 py-2.5 font-medium">{m.productName}</td>
                          <td className="px-3 py-2.5 capitalize text-slate-600 dark:text-slate-400">
                            {m.type}
                          </td>
                          <td
                            className={`px-3 py-2.5 text-right font-mono font-medium tabular-nums ${
                              m.quantityDelta >= 0
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-red-700 dark:text-red-400'
                            }`}
                          >
                            {m.quantityDelta >= 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">{m.newQty}</td>
                          <td className="px-3 py-2.5 text-slate-600 dark:text-slate-400">{m.reason}</td>
                          <td className="px-4 py-2.5 text-slate-500">{m.userName}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {tab === 'suppliers' && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!supName.trim()) return;
                  saveSupplier({
                    name: supName.trim(),
                    contactPerson: supContact.trim(),
                    phone: supPhone.trim(),
                    email: supEmail.trim(),
                    address: '',
                    notes: '',
                  });
                  setSupName('');
                  setSupContact('');
                  setSupPhone('');
                  setSupEmail('');
                }}
                className="h-fit space-y-3 rounded-xl border border-slate-200 bg-white p-5 text-xs dark:border-slate-800 dark:bg-slate-900"
              >
                <h2 className="text-sm font-semibold">Add supplier</h2>
                <input
                  required
                  type="text"
                  value={supName}
                  onChange={(e) => setSupName(e.target.value)}
                  placeholder="Company name *"
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  type="text"
                  value={supContact}
                  onChange={(e) => setSupContact(e.target.value)}
                  placeholder="Contact person"
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  type="tel"
                  value={supPhone}
                  onChange={(e) => setSupPhone(e.target.value)}
                  placeholder="Phone number"
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  type="email"
                  value={supEmail}
                  onChange={(e) => setSupEmail(e.target.value)}
                  placeholder="Email address"
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 dark:border-slate-700 dark:bg-slate-950"
                />
                <button
                  type="submit"
                  className="h-9 rounded-lg bg-blue-600 px-4 font-semibold text-white hover:bg-blue-700"
                >
                  Save supplier
                </button>
              </form>

              <div className="space-y-6 lg:col-span-2">
                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
                  {businessSuppliers.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-500">No suppliers added yet.</div>
                  ) : (
                    businessSuppliers.map((s) => (
                      <div key={s.id} className="flex items-start justify-between px-5 py-3.5 text-xs">
                        <div>
                          <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                            {s.name}
                          </div>
                          <div className="mt-0.5 text-slate-500 dark:text-slate-400">
                            {[s.contactPerson, s.phone, s.email].filter(Boolean).join(' · ') || 'No contact info'}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => deleteSupplier(s.id)}
                          className="p-1 text-slate-400 hover:text-red-600"
                          aria-label={`Delete ${s.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>

                {businessPurchases.length > 0 && (
                  <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                    <div className="border-b border-slate-200 px-5 py-3 text-sm font-semibold dark:border-slate-800">
                      Purchase history
                    </div>
                    <div className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
                      {businessPurchases.map((pur) => (
                        <div key={pur.id} className="flex items-center justify-between px-5 py-3">
                          <div>
                            <div className="font-medium">
                              {pur.invoiceRef} · {pur.supplierName}
                            </div>
                            <div className="text-slate-500">
                              {pur.items.length} item{pur.items.length === 1 ? '' : 's'} ·{' '}
                              {formatDateTime(pur.createdAt)}
                            </div>
                          </div>
                          <div className="font-mono font-semibold tabular-nums">
                            {formatMoney(pur.totalAmount, cur)}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* Adjust Stock Modal */}
      {adjustProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              adjustStock(adjustProduct.id, adjustType, parseFloat(adjustQty) || 0, adjustReason);
              setAdjustProdId(null);
            }}
            className="w-full max-w-sm space-y-4 rounded-xl border border-slate-200 bg-white p-5 text-xs dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-display text-base font-semibold">{adjustProduct.name}</h3>
                <p className="text-slate-500 tabular-nums">
                  Current stock: {adjustProduct.stockQty} {adjustProduct.unit}
                </p>
              </div>
              <button type="button" onClick={() => setAdjustProdId(null)} className="text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  ['in', 'Stock in'],
                  ['out', 'Stock out'],
                  ['adjustment', 'Set exact'],
                ] as const
              ).map(([t, label]) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setAdjustType(t)}
                  className={`h-9 rounded-lg border font-medium ${
                    adjustType === t
                      ? 'border-blue-600 bg-blue-600 text-white'
                      : 'border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div>
              <label className="mb-1 block text-slate-600 dark:text-slate-400">
                Quantity ({adjustProduct.unit})
              </label>
              <input
                required
                type="number"
                step="0.01"
                min="0"
                value={adjustQty}
                onChange={(e) => setAdjustQty(e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-1 block text-slate-600 dark:text-slate-400">Reason</label>
              <input
                type="text"
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
                placeholder="Restock delivery, damaged item, audit count..."
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAdjustProdId(null)}
                className="h-9 rounded-lg border border-slate-200 px-3.5 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-9 rounded-lg bg-blue-600 px-4 font-semibold text-white hover:bg-blue-700"
              >
                Apply
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Record Purchase Modal */}
      {purchaseOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              recordPurchase({
                supplierId: purSupplierId,
                invoiceRef: purRef,
                notes: '',
                items: purLines.map((l) => ({
                  productId: l.productId,
                  quantity: parseFloat(l.quantity) || 0,
                  unitCost: parseFloat(l.unitCost) || 0,
                })),
              });
              setPurchaseOpen(false);
            }}
            className="w-full max-w-lg space-y-4 rounded-xl border border-slate-200 bg-white p-5 text-xs dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold">Record supplier purchase</h3>
              <button type="button" onClick={() => setPurchaseOpen(false)} className="text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-slate-600 dark:text-slate-400">Supplier</label>
                <select
                  value={purSupplierId}
                  onChange={(e) => setPurSupplierId(e.target.value)}
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 dark:border-slate-700 dark:bg-slate-950"
                >
                  {businessSuppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-slate-600 dark:text-slate-400">Supplier invoice #</label>
                <input
                  type="text"
                  value={purRef}
                  onChange={(e) => setPurRef(e.target.value)}
                  placeholder="INV-2026-01"
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>
            <div className="space-y-2">
              {purLines.map((line, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2">
                  <select
                    value={line.productId}
                    onChange={(e) => {
                      const prod = businessProducts.find((p) => p.id === e.target.value);
                      setPurLines((prev) =>
                        prev.map((l, i) =>
                          i === idx
                            ? {
                                ...l,
                                productId: e.target.value,
                                unitCost: prod ? String(prod.purchasePrice) : l.unitCost,
                              }
                            : l
                        )
                      );
                    }}
                    className="col-span-6 h-8 rounded-md border border-slate-200 bg-white px-2 dark:border-slate-700 dark:bg-slate-950"
                  >
                    {businessProducts
                      .filter((p) => !p.isService)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                  </select>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={line.quantity}
                    onChange={(e) =>
                      setPurLines((prev) =>
                        prev.map((l, i) => (i === idx ? { ...l, quantity: e.target.value } : l))
                      )
                    }
                    placeholder="Qty"
                    className="col-span-2 h-8 rounded-md border border-slate-200 bg-white px-2 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                  />
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={line.unitCost}
                    onChange={(e) =>
                      setPurLines((prev) =>
                        prev.map((l, i) => (i === idx ? { ...l, unitCost: e.target.value } : l))
                      )
                    }
                    placeholder="Cost"
                    className="col-span-3 h-8 rounded-md border border-slate-200 bg-white px-2 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                  />
                  <button
                    type="button"
                    onClick={() => setPurLines((prev) => prev.filter((_, i) => i !== idx))}
                    className="col-span-1 flex items-center justify-center text-slate-400 hover:text-red-600"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() => {
                  const first = businessProducts.find((p) => !p.isService);
                  if (first) {
                    setPurLines((prev) => [
                      ...prev,
                      { productId: first.id, quantity: '5', unitCost: String(first.purchasePrice) },
                    ]);
                  }
                }}
                className="font-medium text-blue-600 hover:underline dark:text-blue-400"
              >
                + Add line
              </button>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPurchaseOpen(false)}
                className="h-9 rounded-lg border border-slate-200 px-3.5 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-9 rounded-lg bg-blue-600 px-4 font-semibold text-white hover:bg-blue-700"
              >
                Save & add stock
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
