import React from 'react';
import { usePos } from '../store/PosContext';
import { INDUSTRY_TEMPLATES } from '../data/templates';
import { Business } from '../types/pos';
import { formatMoney } from '../utils/billing';

const PLANS: Business['plan'][] = ['Local Free', 'Starter', 'Growth', 'Multi-Outlet'];

export const PlatformAdminView: React.FC = () => {
  const { db, switchBusiness, updatePlatformSettings, updateBusinessAdmin } = usePos();

  const totalOrders = db.orders.filter((o) => o.status === 'completed').length;
  const totalVolume = db.orders
    .filter((o) => o.status === 'completed')
    .reduce((s, o) => s + o.grandTotal, 0);

  return (
    <div className="mx-auto max-w-[1320px] space-y-6 p-5 lg:p-7">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
          Platform administration
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Super Admin controls for tenant businesses, plans, industry templates, and AI availability.
        </p>
      </div>

      <div className="grid grid-cols-2 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white sm:grid-cols-4 sm:divide-y-0 sm:divide-x dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
        <div className="p-5">
          <div className="text-xs text-slate-500">Businesses</div>
          <div className="mt-1 font-mono text-2xl font-semibold tabular-nums">
            {db.businesses.length}
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs text-slate-500">Users</div>
          <div className="mt-1 font-mono text-2xl font-semibold tabular-nums">{db.users.length}</div>
        </div>
        <div className="p-5">
          <div className="text-xs text-slate-500">Completed invoices</div>
          <div className="mt-1 font-mono text-2xl font-semibold tabular-nums">{totalOrders}</div>
        </div>
        <div className="p-5">
          <div className="text-xs text-slate-500">Gross volume</div>
          <div className="mt-1 font-mono text-2xl font-semibold tabular-nums">
            {formatMoney(totalVolume, '$')}
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-200 px-5 py-3.5 font-display text-sm font-semibold dark:border-slate-800">
          Business accounts
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                <th className="px-5 py-2.5 font-medium">Business</th>
                <th className="px-3 py-2.5 font-medium">Industry</th>
                <th className="px-3 py-2.5 text-right font-medium">Products</th>
                <th className="px-3 py-2.5 text-right font-medium">Orders</th>
                <th className="px-3 py-2.5 font-medium">Plan</th>
                <th className="px-3 py-2.5 font-medium">AI enabled</th>
                <th className="px-5 py-2.5 text-right font-medium">Workspace</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {db.businesses.map((biz) => (
                <tr key={biz.id}>
                  <td className="px-5 py-3 font-medium text-slate-900 dark:text-slate-100">
                    {biz.name}
                  </td>
                  <td className="px-3 py-3 capitalize text-slate-500">
                    {biz.businessType.replace('_', ' ')}
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums">
                    {db.products.filter((p) => p.businessId === biz.id).length}
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums">
                    {db.orders.filter((o) => o.businessId === biz.id).length}
                  </td>
                  <td className="px-3 py-3">
                    <select
                      value={biz.plan}
                      onChange={(e) =>
                        updateBusinessAdmin(biz.id, { plan: e.target.value as Business['plan'] })
                      }
                      className="h-8 rounded border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                    >
                      {PLANS.map((pl) => (
                        <option key={pl} value={pl}>
                          {pl}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-3 py-3">
                    <input
                      type="checkbox"
                      checked={biz.aiEnabled}
                      onChange={(e) => updateBusinessAdmin(biz.id, { aiEnabled: e.target.checked })}
                      aria-label={`Toggle AI for ${biz.name}`}
                    />
                  </td>
                  <td className="px-5 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => switchBusiness(biz.id)}
                      className="font-medium text-blue-600 hover:underline dark:text-blue-400"
                    >
                      Open
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5 text-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
          <div>
            <h2 className="font-display text-sm font-semibold">Global AI feature flag</h2>
            <p className="text-slate-500">Allow business owners to enable optional AI tools.</p>
          </div>
          <input
            type="checkbox"
            checked={db.platform.allowAiGlobally}
            onChange={(e) => updatePlatformSettings({ allowAiGlobally: e.target.checked })}
            className="h-4 w-4"
          />
        </div>

        <h3 className="mt-4 mb-2 font-display text-sm font-semibold">Available industry templates</h3>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {INDUSTRY_TEMPLATES.map((tpl) => {
            const enabled = db.platform.enabledTemplates.includes(tpl.id);
            return (
              <label
                key={tpl.id}
                className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-200 px-3 py-2.5 dark:border-slate-800"
              >
                <span className="font-medium">{tpl.name}</span>
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) => {
                    const next = e.target.checked
                      ? [...db.platform.enabledTemplates, tpl.id]
                      : db.platform.enabledTemplates.filter((id) => id !== tpl.id);
                    updatePlatformSettings({ enabledTemplates: next });
                  }}
                />
              </label>
            );
          })}
        </div>
      </div>
    </div>
  );
};
