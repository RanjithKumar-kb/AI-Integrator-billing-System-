import React, { useMemo, useState } from 'react';
import { Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { usePos } from '../store/PosContext';
import { Customer } from '../types/pos';
import { formatDateTime, formatMoney } from '../utils/billing';

export const CustomersView: React.FC = () => {
  const { currentBusiness, businessCustomers, businessOrders, saveCustomer, deleteCustomer } =
    usePos();
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');

  const cur = currentBusiness.currencySymbol;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return businessCustomers.filter(
      (c) =>
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q)
    );
  }, [businessCustomers, search]);

  const selectedCustomer = businessCustomers.find((c) => c.id === selectedId) ?? null;
  const customerOrders = useMemo(
    () =>
      selectedCustomer
        ? businessOrders.filter((o) => o.customerId === selectedCustomer.id)
        : [],
    [selectedCustomer, businessOrders]
  );

  const openModal = (cust?: Customer) => {
    setEditing(cust ?? null);
    setName(cust?.name ?? '');
    setPhone(cust?.phone ?? '');
    setEmail(cust?.email ?? '');
    setAddress(cust?.address ?? '');
    setNotes(cust?.notes ?? '');
    setModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    saveCustomer({ id: editing?.id, name, phone, email, address, notes });
    setModalOpen(false);
  };

  return (
    <div className="mx-auto max-w-[1320px] space-y-5 p-5 lg:p-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Customers
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {businessCustomers.length} saved profile{businessCustomers.length === 1 ? '' : 's'} · Guest checkout always available
          </p>
        </div>
        <button
          type="button"
          onClick={() => openModal()}
          className="flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white hover:bg-blue-700"
        >
          <Plus className="h-4 w-4" />
          <span>Add customer</span>
        </button>
      </div>

      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name, phone, or email..."
          className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-xs focus:border-blue-600 focus:outline-none dark:border-slate-800 dark:bg-slate-900"
        />
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        {filtered.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-500">No customers found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <th className="px-4 py-3 font-medium">Customer</th>
                  <th className="px-3 py-3 font-medium">Phone</th>
                  <th className="px-3 py-3 text-right font-medium">Orders</th>
                  {currentBusiness.loyaltyEnabled && (
                    <th className="px-3 py-3 text-right font-medium">Points</th>
                  )}
                  <th className="px-3 py-3 text-right font-medium">Outstanding</th>
                  <th className="px-3 py-3 text-right font-medium">Total spent</th>
                  <th className="px-4 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => setSelectedId(c.id)}
                    className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40"
                  >
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900 dark:text-slate-100">{c.name}</div>
                      {c.email && <div className="text-[11px] text-slate-500">{c.email}</div>}
                    </td>
                    <td className="px-3 py-3 text-slate-600 tabular-nums dark:text-slate-400">
                      {c.phone || '—'}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums">{c.orderCount}</td>
                    {currentBusiness.loyaltyEnabled && (
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {c.loyaltyPoints}
                      </td>
                    )}
                    <td
                      className={`px-3 py-3 text-right font-mono tabular-nums ${
                        c.outstandingBalance > 0
                          ? 'font-medium text-amber-700 dark:text-amber-400'
                          : 'text-slate-500'
                      }`}
                    >
                      {c.outstandingBalance > 0 ? formatMoney(c.outstandingBalance, cur) : '—'}
                    </td>
                    <td className="px-3 py-3 text-right font-mono font-medium tabular-nums">
                      {formatMoney(c.totalSpent, cur)}
                    </td>
                    <td
                      className="px-4 py-3 text-right"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openModal(c)}
                          className="p-1 text-slate-500 hover:text-blue-600"
                          aria-label={`Edit ${c.name}`}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteCustomer(c.id)}
                          className="p-1 text-slate-400 hover:text-red-600"
                          aria-label={`Delete ${c.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Customer Purchase History Drawer */}
      {selectedCustomer && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/50">
          <div className="flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
              <div>
                <h2 className="font-display text-lg font-semibold">{selectedCustomer.name}</h2>
                <p className="text-xs text-slate-500">
                  {[selectedCustomer.phone, selectedCustomer.email].filter(Boolean).join(' · ') || 'No contact info'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
              <div className="grid grid-cols-3 divide-x divide-slate-200 border-b border-slate-200 pb-4 dark:divide-slate-800 dark:border-slate-800">
                <div className="pr-2">
                  <div className="text-slate-500">Spent</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
                    {formatMoney(selectedCustomer.totalSpent, cur)}
                  </div>
                </div>
                <div className="px-2">
                  <div className="text-slate-500">Balance</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
                    {formatMoney(selectedCustomer.outstandingBalance, cur)}
                  </div>
                </div>
                <div className="pl-2">
                  <div className="text-slate-500">Points</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
                    {selectedCustomer.loyaltyPoints}
                  </div>
                </div>
              </div>
              {selectedCustomer.address && (
                <div>
                  <div className="text-slate-500">Address</div>
                  <div className="mt-0.5">{selectedCustomer.address}</div>
                </div>
              )}
              {selectedCustomer.notes && (
                <div>
                  <div className="text-slate-500">Notes</div>
                  <div className="mt-0.5">{selectedCustomer.notes}</div>
                </div>
              )}
              <div>
                <div className="mb-2 font-semibold text-slate-900 dark:text-white">
                  Order history ({customerOrders.length})
                </div>
                {customerOrders.length === 0 ? (
                  <p className="text-slate-500">No invoices associated yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100 border-t border-slate-100 dark:divide-slate-800 dark:border-slate-800">
                    {customerOrders.map((o) => (
                      <div key={o.id} className="flex items-center justify-between py-2.5">
                        <div>
                          <div className="font-mono font-medium">{o.invoiceNumber}</div>
                          <div className="text-[11px] text-slate-500">
                            {formatDateTime(o.createdAt)} · {o.paymentStatus}
                          </div>
                        </div>
                        <div className="font-mono font-medium tabular-nums">
                          {formatMoney(o.grandTotal, cur)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-md space-y-3 rounded-xl border border-slate-200 bg-white p-5 text-xs dark:border-slate-800 dark:bg-slate-900"
          >
            <h3 className="font-display text-base font-semibold">
              {editing ? 'Edit customer' : 'Add customer'}
            </h3>
            <input
              required
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Full name *"
              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Phone number"
              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 dark:border-slate-700 dark:bg-slate-950"
            />
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email address"
              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 dark:border-slate-700 dark:bg-slate-950"
            />
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Address"
              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 dark:border-slate-700 dark:bg-slate-950"
            />
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Preferences or credit notes"
              className="w-full rounded-lg border border-slate-200 bg-white p-2.5 dark:border-slate-700 dark:bg-slate-950"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="h-9 rounded-lg border border-slate-200 px-3.5 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-9 rounded-lg bg-blue-600 px-4 font-semibold text-white hover:bg-blue-700"
              >
                Save
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
