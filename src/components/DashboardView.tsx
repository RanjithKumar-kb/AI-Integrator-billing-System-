import React, { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight } from 'lucide-react';
import { usePos } from '../store/PosContext';
import {
  computeAnalyticsSummary,
  formatDateTime,
  formatMoney,
  formatShortDate,
  isSameCalendarDay,
  roundMoney,
} from '../utils/billing';

export const DashboardView: React.FC = () => {
  const {
    currentBusiness,
    businessOrders,
    businessProducts,
    businessCategories,
    businessCustomers,
    setActiveNav,
    isDark,
  } = usePos();

  const cur = currentBusiness.currencySymbol;

  const summary = useMemo(
    () =>
      computeAnalyticsSummary(
        businessOrders,
        businessProducts,
        businessCategories,
        businessCustomers,
        cur,
        true
      ),
    [businessOrders, businessProducts, businessCategories, businessCustomers, cur]
  );

  const dailySeries = useMemo(() => {
    const completed = businessOrders.filter((o) => o.status === 'completed');
    const days: Array<{ label: string; revenue: number; orders: number }> = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const dayOrders = completed.filter((o) => isSameCalendarDay(o.createdAt, d));
      days.push({
        label: formatShortDate(d.toISOString()),
        revenue: roundMoney(dayOrders.reduce((s, o) => s + o.grandTotal, 0)),
        orders: dayOrders.length,
      });
    }
    return days;
  }, [businessOrders]);

  const recentOrders = businessOrders.slice(0, 6);

  return (
    <div className="mx-auto max-w-[1320px] space-y-6 p-5 lg:p-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            {currentBusiness.name}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {businessProducts.length} items · Layout v{currentBusiness.activeConfigVersion} ·{' '}
            {summary.totalOrdersCount} completed invoice{summary.totalOrdersCount === 1 ? '' : 's'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setActiveNav('billing')}
          className="flex h-10 items-center gap-2 whitespace-nowrap rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-blue-700"
        >
          <span>Open billing counter</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>

      {/* 4-column flat KPI strip separated by hairline borders */}
      <div className="grid grid-cols-1 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white sm:grid-cols-2 sm:divide-y-0 sm:divide-x lg:grid-cols-4 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Today's sales</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums dark:text-white">
            {formatMoney(summary.todayRevenue, cur)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums dark:text-slate-400">
            {summary.todayOrdersCount} bill{summary.todayOrdersCount === 1 ? '' : 's'} today
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Collected payments</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums dark:text-white">
            {formatMoney(summary.totalCollected, cur)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums dark:text-slate-400">
            Of {formatMoney(summary.totalRevenue, cur)} total billed
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Outstanding balance</div>
          <div
            className={`mt-2 font-mono text-2xl font-semibold tabular-nums ${
              summary.outstandingTotal > 0
                ? 'text-amber-700 dark:text-amber-400'
                : 'text-slate-900 dark:text-white'
            }`}
          >
            {formatMoney(summary.outstandingTotal, cur)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums dark:text-slate-400">
            Avg bill {formatMoney(summary.avgOrderValue, cur)}
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Estimated profit</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-emerald-700 tabular-nums dark:text-emerald-400">
            {formatMoney(summary.estimatedProfit ?? 0, cur)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums dark:text-slate-400">
            Excludes {formatMoney(summary.totalTax, cur)} {currentBusiness.taxName}
          </div>
        </div>
      </div>

      {/* 14-day sales bar chart */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Revenue over the last 14 days
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Completed invoices in {currentBusiness.currencyCode}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveNav('reports')}
            className="whitespace-nowrap text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
          >
            Full reports
          </button>
        </div>
        <div className="mt-4 h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={dailySeries} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke={isDark ? '#1e293b' : '#e2e8f0'}
              />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11, fill: isDark ? '#94a3b8' : '#64748b' }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tick={{ fontSize: 11, fill: isDark ? '#94a3b8' : '#64748b' }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(v) => `${cur}${v}`}
              />
              <Tooltip
                cursor={{ fill: isDark ? 'rgba(148,163,184,0.08)' : 'rgba(15,23,42,0.04)' }}
                contentStyle={{
                  backgroundColor: isDark ? '#0f172a' : '#ffffff',
                  borderColor: isDark ? '#1e293b' : '#e2e8f0',
                  borderRadius: '8px',
                  fontSize: '12px',
                  color: isDark ? '#f8fafc' : '#0f172a',
                }}
                formatter={(val: unknown) => [formatMoney(Number(val) || 0, cur), 'Revenue']}
              />
              <Bar dataKey="revenue" fill="#2563EB" radius={[4, 4, 0, 0]} maxBarSize={36} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Bottom 2-column split */}
      <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-3">
        <div className="flex flex-col rounded-xl border border-slate-200 bg-white lg:col-span-2 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Recent orders
            </h2>
            <button
              type="button"
              onClick={() => setActiveNav('orders')}
              className="whitespace-nowrap text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
            >
              View all
            </button>
          </div>
          {recentOrders.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center p-10 text-center text-sm text-slate-500">
              No invoices created yet for this business.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="px-5 py-2.5 font-medium">Invoice</th>
                    <th className="px-3 py-2.5 font-medium">Customer</th>
                    <th className="px-3 py-2.5 font-medium">Status</th>
                    <th className="px-3 py-2.5 font-medium">Date</th>
                    <th className="px-5 py-2.5 text-right font-medium">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {recentOrders.map((order) => (
                    <tr
                      key={order.id}
                      onClick={() => setActiveNav('orders')}
                      className="cursor-pointer transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50"
                    >
                      <td className="px-5 py-3 font-mono font-medium text-slate-900 tabular-nums dark:text-slate-100">
                        {order.invoiceNumber}
                      </td>
                      <td className="px-3 py-3 text-slate-700 dark:text-slate-300">
                        {order.customerSnapshot?.name ?? 'Guest'}
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className={
                            order.status === 'completed' && order.paymentStatus === 'paid'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : order.status === 'held' || order.paymentStatus === 'partial'
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-red-700 dark:text-red-400'
                          }
                        >
                          {order.status === 'completed'
                            ? order.paymentStatus === 'paid'
                              ? 'Paid'
                              : order.paymentStatus === 'partial'
                                ? 'Partial'
                                : 'Unpaid'
                            : order.status.charAt(0).toUpperCase() + order.status.slice(1)}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-slate-500 tabular-nums dark:text-slate-400">
                        {formatDateTime(order.createdAt)}
                      </td>
                      <td className="px-5 py-3 text-right font-mono font-medium text-slate-900 tabular-nums dark:text-slate-100">
                        {formatMoney(order.grandTotal, cur)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="flex flex-col rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              {currentBusiness.trackInventory ? 'Low stock' : 'Top items'}
            </h2>
            <button
              type="button"
              onClick={() => setActiveNav(currentBusiness.trackInventory ? 'inventory' : 'reports')}
              className="whitespace-nowrap text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
            >
              {currentBusiness.trackInventory ? 'Manage' : 'Details'}
            </button>
          </div>
          <div className="flex-1 divide-y divide-slate-100 dark:divide-slate-800">
            {currentBusiness.trackInventory ? (
              summary.lowStockProducts.length === 0 ? (
                <div className="p-6 text-xs text-slate-500 dark:text-slate-400">
                  All tracked items are currently above minimum stock thresholds.
                </div>
              ) : (
                summary.lowStockProducts.slice(0, 6).map((item) => (
                  <div key={item.id} className="flex items-center justify-between px-5 py-3 text-xs">
                    <div className="min-w-0 pr-2">
                      <div className="truncate font-medium text-slate-900 dark:text-slate-100">
                        {item.name}
                      </div>
                      <div className="mt-0.5 text-slate-500 tabular-nums dark:text-slate-400">
                        Min level {item.minStockLevel} {item.unit}
                      </div>
                    </div>
                    <div
                      className={`shrink-0 font-mono font-semibold tabular-nums ${
                        item.stockQty === 0
                          ? 'text-red-700 dark:text-red-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {item.stockQty} {item.unit}
                    </div>
                  </div>
                ))
              )
            ) : summary.topProducts.length === 0 ? (
              <div className="p-6 text-xs text-slate-500 dark:text-slate-400">
                Top-selling items will appear once bills are completed.
              </div>
            ) : (
              summary.topProducts.slice(0, 6).map((item) => (
                <div key={item.name} className="flex items-center justify-between px-5 py-3 text-xs">
                  <div className="min-w-0 pr-2">
                    <div className="truncate font-medium text-slate-900 dark:text-slate-100">
                      {item.name}
                    </div>
                    <div className="mt-0.5 text-slate-500 tabular-nums dark:text-slate-400">
                      {item.qty} {item.unit} sold
                    </div>
                  </div>
                  <div className="shrink-0 font-mono font-medium text-slate-900 tabular-nums dark:text-slate-100">
                    {formatMoney(item.revenue, cur)}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
