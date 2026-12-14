import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download, Printer } from 'lucide-react';
import { usePos } from '../store/PosContext';
import { PAYMENT_METHOD_LABELS } from '../types/pos';
import {
  computeAnalyticsSummary,
  exportToCsv,
  formatMoney,
  formatShortDate,
  isSameCalendarDay,
  roundMoney,
} from '../utils/billing';

type RangeKey = 'today' | '7d' | '30d' | 'year' | 'all';
const PIE_COLORS = ['#2563EB', '#0F172A', '#059669', '#D97706', '#64748B'];

export const ReportsView: React.FC = () => {
  const {
    currentBusiness,
    businessOrders,
    businessProducts,
    businessCategories,
    businessCustomers,
    isDark,
  } = usePos();

  const [range, setRange] = useState<RangeKey>('30d');
  const [productFilter, setProductFilter] = useState<string>('all');
  const cur = currentBusiness.currencySymbol;

  const scopedOrders = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const dayMs = 24 * 60 * 60 * 1000;

    return businessOrders.filter((o) => {
      const ts = new Date(o.createdAt).getTime();
      if (range === 'today' && !isSameCalendarDay(o.createdAt, now)) return false;
      if (range === '7d' && ts < startOfToday - 6 * dayMs) return false;
      if (range === '30d' && ts < startOfToday - 29 * dayMs) return false;
      if (range === 'year' && new Date(o.createdAt).getFullYear() !== now.getFullYear()) return false;
      if (productFilter !== 'all' && !o.items.some((i) => i.productId === productFilter)) {
        return false;
      }
      return true;
    });
  }, [businessOrders, range, productFilter]);

  const summary = useMemo(
    () =>
      computeAnalyticsSummary(
        scopedOrders,
        businessProducts,
        businessCategories,
        businessCustomers,
        cur,
        true
      ),
    [scopedOrders, businessProducts, businessCategories, businessCustomers, cur]
  );

  const trendData = useMemo(() => {
    const completed = scopedOrders.filter((o) => o.status === 'completed');
    const byDay = new Map<string, { sortKey: string; label: string; revenue: number; collected: number }>();
    for (const o of completed) {
      const sortKey = o.createdAt.slice(0, 10);
      const entry = byDay.get(sortKey) ?? {
        sortKey,
        label: formatShortDate(o.createdAt),
        revenue: 0,
        collected: 0,
      };
      entry.revenue = roundMoney(entry.revenue + o.grandTotal);
      entry.collected = roundMoney(entry.collected + o.amountPaid);
      byDay.set(sortKey, entry);
    }
    return Array.from(byDay.values()).sort((a, b) => a.sortKey.localeCompare(b.sortKey));
  }, [scopedOrders]);

  const pieData = useMemo(
    () =>
      summary.paymentMix
        .filter((m) => m.amount > 0)
        .map((m) => ({ name: PAYMENT_METHOD_LABELS[m.method], value: m.amount })),
    [summary.paymentMix]
  );

  const handleExportCsv = () => {
    exportToCsv(
      `${currentBusiness.invoicePrefix.toLowerCase()}-report-${range}.csv`,
      ['Metric', 'Value'],
      [
        ['Range', range],
        ['Completed Orders', summary.totalOrdersCount],
        ['Total Billed Revenue', summary.totalRevenue],
        ['Collected Payments', summary.totalCollected],
        ['Cash Received (net of change)', summary.cashReceived],
        ['Outstanding Balance', summary.outstandingTotal],
        ['Total Discounts', summary.totalDiscounts],
        ['Tax Collected', summary.totalTax],
        ['Estimated Cost of Goods', summary.estimatedCostOfGoods ?? 0],
        ['Estimated Profit (ex-tax)', summary.estimatedProfit ?? 0],
        ['Average Order Value', summary.avgOrderValue],
      ]
    );
  };

  const handlePrintPdf = () => {
    const html = `<!doctype html><html><head><meta charset="utf-8" /><title>${currentBusiness.name} Sales Report</title>
      <style>
        body { font-family: system-ui, sans-serif; color: #0f172a; padding: 28px; font-size: 12px; }
        h1 { margin: 0; font-size: 20px; }
        .sub { color: #64748b; margin-top: 4px; }
        table { width: 100%; border-collapse: collapse; margin-top: 18px; }
        th, td { border-bottom: 1px solid #e2e8f0; padding: 7px 6px; text-align: left; }
        th:last-child, td:last-child { text-align: right; font-family: monospace; }
      </style></head><body>
      <h1>${currentBusiness.name} — Sales Report</h1>
      <div class="sub">Period: ${range.toUpperCase()} · Generated ${new Date().toLocaleString()}</div>
      <table>
        <thead><tr><th>Metric</th><th>Amount</th></tr></thead>
        <tbody>
          <tr><td>Total billed revenue (${summary.totalOrdersCount} orders)</td><td>${formatMoney(summary.totalRevenue, cur)}</td></tr>
          <tr><td>Collected payments</td><td>${formatMoney(summary.totalCollected, cur)}</td></tr>
          <tr><td>Cash received (net)</td><td>${formatMoney(summary.cashReceived, cur)}</td></tr>
          <tr><td>Outstanding balance</td><td>${formatMoney(summary.outstandingTotal, cur)}</td></tr>
          <tr><td>Discounts granted</td><td>${formatMoney(summary.totalDiscounts, cur)}</td></tr>
          <tr><td>${currentBusiness.taxName} collected</td><td>${formatMoney(summary.totalTax, cur)}</td></tr>
          <tr><td>Estimated profit (excluding tax)</td><td>${formatMoney(summary.estimatedProfit ?? 0, cur)}</td></tr>
          <tr><td>Average order value</td><td>${formatMoney(summary.avgOrderValue, cur)}</td></tr>
        </tbody>
      </table>
      <h3>Top Products</h3>
      <table>
        <thead><tr><th>Product</th><th>Qty</th><th>Revenue</th></tr></thead>
        <tbody>
          ${summary.topProducts.map((p) => `<tr><td>${p.name}</td><td>${p.qty} ${p.unit}</td><td>${formatMoney(p.revenue, cur)}</td></tr>`).join('')}
        </tbody>
      </table>
    </body></html>`;
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);
    const doc = iframe.contentWindow?.document;
    if (doc && iframe.contentWindow) {
      doc.open();
      doc.write(html);
      doc.close();
      setTimeout(() => {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        setTimeout(() => document.body.removeChild(iframe), 400);
      }, 100);
    }
  };

  const tooltipStyle = {
    backgroundColor: isDark ? '#0f172a' : '#ffffff',
    borderColor: isDark ? '#1e293b' : '#e2e8f0',
    borderRadius: '8px',
    fontSize: '12px',
    color: isDark ? '#f8fafc' : '#0f172a',
  };

  return (
    <div className="mx-auto max-w-[1320px] space-y-6 p-5 lg:p-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Reports & analytics
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Deterministic figures separating billed revenue, collected cash, receivables, tax, and estimated margin.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={handlePrintPdf}
            className="flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-3.5 text-xs font-medium text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Print / PDF</span>
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-200/70 p-1 dark:bg-slate-800">
          {(
            [
              ['today', 'Today'],
              ['7d', '7 days'],
              ['30d', '30 days'],
              ['year', 'This year'],
              ['all', 'All time'],
            ] as Array<[RangeKey, string]>
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setRange(k)}
              className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium ${
                range === k
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <select
          aria-label="Filter by product"
          value={productFilter}
          onChange={(e) => setProductFilter(e.target.value)}
          className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs dark:border-slate-800 dark:bg-slate-900"
        >
          <option value="all">All products</option>
          {businessProducts.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>

      {/* Metrics grid */}
      <div className="grid grid-cols-2 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white lg:grid-cols-4 lg:divide-x dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
        {[
          { label: 'Billed revenue', val: formatMoney(summary.totalRevenue, cur), sub: `${summary.totalOrdersCount} completed orders` },
          { label: 'Collected payments', val: formatMoney(summary.totalCollected, cur), sub: `Cash received ${formatMoney(summary.cashReceived, cur)}` },
          { label: 'Outstanding balance', val: formatMoney(summary.outstandingTotal, cur), sub: 'Credit / partial invoices' },
          { label: 'Estimated profit', val: formatMoney(summary.estimatedProfit ?? 0, cur), sub: `COGS ${formatMoney(summary.estimatedCostOfGoods ?? 0, cur)}` },
          { label: 'Average order value', val: formatMoney(summary.avgOrderValue, cur), sub: 'Per completed invoice' },
          { label: `${currentBusiness.taxName} collected`, val: formatMoney(summary.totalTax, cur), sub: currentBusiness.taxInclusive ? 'Tax-inclusive pricing' : 'Tax-exclusive pricing' },
          { label: 'Discounts granted', val: formatMoney(summary.totalDiscounts, cur), sub: 'Item + bill discounts' },
          { label: 'Low-stock alerts', val: String(summary.lowStockProducts.length), sub: currentBusiness.trackInventory ? 'At or below minimum' : 'Tracking disabled' },
        ].map((m) => (
          <div key={m.label} className="p-4 lg:p-5">
            <div className="text-xs text-slate-500 dark:text-slate-400">{m.label}</div>
            <div className="mt-1.5 font-mono text-xl font-semibold text-slate-900 tabular-nums dark:text-white">
              {m.val}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
              {m.sub}
            </div>
          </div>
        ))}
      </div>

      {/* Line chart: Revenue vs Collected */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="font-display text-base font-semibold">Revenue vs. collected payments</h2>
        {trendData.length === 0 ? (
          <div className="flex h-56 items-center justify-center text-xs text-slate-500">
            No completed orders in this date range.
          </div>
        ) : (
          <div className="mt-4 h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={trendData} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={isDark ? '#1e293b' : '#e2e8f0'} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: isDark ? '#94a3b8' : '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: isDark ? '#94a3b8' : '#64748b' }} axisLine={false} tickLine={false} tickFormatter={(v) => `${cur}${v}`} />
                <Tooltip contentStyle={tooltipStyle} formatter={(v: unknown) => formatMoney(Number(v) || 0, cur)} />
                <Line type="monotone" dataKey="revenue" name="Billed revenue" stroke="#2563EB" strokeWidth={2} dot={{ r: 3 }} />
                <Line type="monotone" dataKey="collected" name="Collected" stroke="#059669" strokeWidth={2} dot={{ r: 3 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Category Bar + Payment Pie */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="font-display text-base font-semibold">Sales by category</h2>
          {summary.salesByCategory.length === 0 ? (
            <div className="flex h-56 items-center justify-center text-xs text-slate-500">No data available.</div>
          ) : (
            <div className="mt-4 h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={summary.salesByCategory} layout="vertical" margin={{ left: 10, right: 16 }}>
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke={isDark ? '#1e293b' : '#e2e8f0'} />
                  <XAxis type="number" tick={{ fontSize: 11, fill: isDark ? '#94a3b8' : '#64748b' }} axisLine={false} tickLine={false} />
                  <YAxis type="category" dataKey="name" width={95} tick={{ fontSize: 11, fill: isDark ? '#cbd5e1' : '#334155' }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={tooltipStyle} formatter={(v: unknown) => [formatMoney(Number(v) || 0, cur), 'Revenue']} />
                  <Bar dataKey="revenue" fill="#2563EB" radius={[0, 4, 4, 0]} maxBarSize={24} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="font-display text-base font-semibold">Payment methods</h2>
          {pieData.length === 0 ? (
            <div className="flex h-56 items-center justify-center text-xs text-slate-500">No payments recorded.</div>
          ) : (
            <div className="mt-4 flex flex-col items-center gap-4 sm:flex-row">
              <div className="h-56 w-56 shrink-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={pieData} dataKey="value" nameKey="name" innerRadius={52} outerRadius={82} paddingAngle={2}>
                      {pieData.map((_, i) => (
                        <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip contentStyle={tooltipStyle} formatter={(v: unknown) => formatMoney(Number(v) || 0, cur)} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="flex-1 divide-y divide-slate-100 text-xs dark:divide-slate-800">
                {pieData.map((item, i) => (
                  <div key={item.name} className="flex items-center justify-between gap-4 py-2">
                    <div className="flex items-center gap-2">
                      <span className="h-2.5 w-2.5 rounded-xs" style={{ backgroundColor: PIE_COLORS[i % PIE_COLORS.length] }} />
                      <span>{item.name}</span>
                    </div>
                    <span className="font-mono font-medium tabular-nums">{formatMoney(item.value, cur)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Top products + Sales by employee */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="border-b border-slate-200 px-5 py-3.5 font-display text-sm font-semibold dark:border-slate-800">
            Best-selling products
          </div>
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-100 text-slate-500 dark:border-slate-800">
                <th className="px-5 py-2.5 font-medium">Product</th>
                <th className="px-3 py-2.5 text-right font-medium">Qty sold</th>
                <th className="px-5 py-2.5 text-right font-medium">Revenue</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {summary.topProducts.length === 0 ? (
                <tr>
                  <td colSpan={3} className="px-5 py-6 text-center text-slate-500">
                    No sales in this range.
                  </td>
                </tr>
              ) : (
                summary.topProducts.map((p) => (
                  <tr key={p.name}>
                    <td className="px-5 py-2.5 font-medium">{p.name}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {p.qty} {p.unit}
                    </td>
                    <td className="px-5 py-2.5 text-right font-mono font-medium tabular-nums">
                      {formatMoney(p.revenue, cur)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="border-b border-slate-200 px-5 py-3.5 font-display text-sm font-semibold dark:border-slate-800">
            Sales by employee
          </div>
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-100 text-slate-500 dark:border-slate-800">
                <th className="px-5 py-2.5 font-medium">Employee</th>
                <th className="px-3 py-2.5 text-right font-medium">Orders</th>
                <th className="px-5 py-2.5 text-right font-medium">Revenue</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {summary.salesByCashier.length === 0 ? (
                <tr>
                  <td colSpan={3} className="px-5 py-6 text-center text-slate-500">
                    No sales in this range.
                  </td>
                </tr>
              ) : (
                summary.salesByCashier.map((e) => (
                  <tr key={e.name}>
                    <td className="px-5 py-2.5 font-medium">{e.name}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {e.orders}
                    </td>
                    <td className="px-5 py-2.5 text-right font-mono font-medium tabular-nums">
                      {formatMoney(e.revenue, cur)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
