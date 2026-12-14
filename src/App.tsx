import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  Boxes,
  Clock,
  LayoutDashboard,
  Menu,
  MessageSquare,
  Moon,
  Package,
  ReceiptText,
  Settings,
  Shield,
  ShoppingCart,
  Sliders,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { PosProvider, usePos } from './store/PosContext';
import { NavSection } from './types/pos';
import { BillingView } from './components/BillingView';
import { DashboardView } from './components/DashboardView';
import { OrdersView } from './components/OrdersView';
import { ProductsView } from './components/ProductsView';
import { InventoryView } from './components/InventoryView';
import { CustomersView } from './components/CustomersView';
import { ReportsView } from './components/ReportsView';
import { CustomizerView } from './components/CustomizerView';
import { AiAssistantView } from './components/AiAssistantView';
import { SettingsView } from './components/SettingsView';
import { PlatformAdminView } from './components/PlatformAdminView';

const NAV_ITEMS: Array<{ key: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { key: 'billing', label: 'Billing', icon: ShoppingCart },
  { key: 'orders', label: 'Orders', icon: ReceiptText },
  { key: 'products', label: 'Products', icon: Package },
  { key: 'inventory', label: 'Inventory', icon: Boxes },
  { key: 'customers', label: 'Customers', icon: Users },
  { key: 'reports', label: 'Reports', icon: BarChart3 },
  { key: 'customizer', label: 'Customizer', icon: Sliders },
  { key: 'ai', label: 'AI Assistant', icon: MessageSquare },
  { key: 'settings', label: 'Settings', icon: Settings },
  { key: 'platform', label: 'Platform', icon: Shield },
];

const WorkspaceShell: React.FC = () => {
  const {
    db,
    currentUser,
    currentBusiness,
    currentOutlet,
    businessOutlets,
    businessOrders,
    activeNav,
    setActiveNav,
    canAccess,
    switchBusiness,
    switchOutlet,
    switchUser,
    verifyAndSwitchUser,
    isDark,
    toggleTheme,
    isOnline,
    toasts,
    dismissToast,
  } = usePos();

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [showHeldDrawer, setShowHeldDrawer] = useState(false);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPin, setLoginPin] = useState('');
  const [loginError, setLoginError] = useState('');

  const visibleNav = useMemo(() => NAV_ITEMS.filter((item) => canAccess(item.key)), [canAccess]);
  const currentNavLabel = NAV_ITEMS.find((n) => n.key === activeNav)?.label ?? 'Billing';
  const heldCount = useMemo(
    () => businessOrders.filter((o) => o.status === 'held' || o.status === 'draft').length,
    [businessOrders]
  );

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white dark:bg-slate-900">
      <div className="flex h-14 items-center justify-between border-b border-slate-200 px-5 dark:border-slate-800">
        <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap dark:text-white">
          Tillcraft
        </span>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          className="rounded-md p-1 text-slate-400 hover:bg-slate-100 md:hidden dark:hover:bg-slate-800"
          aria-label="Close navigation"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Business & Outlet selectors */}
      <div className="space-y-2 border-b border-slate-200 px-3.5 py-3 dark:border-slate-800">
        {currentUser.role !== 'cashier' ? (
          <select
            aria-label="Switch business"
            value={currentBusiness.id}
            onChange={(e) => switchBusiness(e.target.value)}
            className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          >
            {db.businesses.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        ) : (
          <div className="truncate px-1 text-xs font-semibold text-slate-900 dark:text-white">
            {currentBusiness.name}
          </div>
        )}

        {businessOutlets.length > 1 && (
          <select
            aria-label="Switch outlet"
            value={currentOutlet.id}
            onChange={(e) => switchOutlet(e.target.value)}
            className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-[11px] text-slate-600 focus:border-blue-600 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
          >
            {businessOutlets.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Navigation */}
      <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-3" aria-label="Main navigation">
        {visibleNav.map((item) => {
          const Icon = item.icon;
          const active = activeNav === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                setActiveNav(item.key);
                setMobileNavOpen(false);
              }}
              className={`flex h-9 w-full items-center gap-2.5 whitespace-nowrap rounded-lg px-3 text-xs font-medium transition-colors ${
                active
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Bottom account switcher & theme */}
      <div className="flex items-center justify-between gap-2 border-t border-slate-200 px-3.5 py-3 dark:border-slate-800">
        <button
          type="button"
          onClick={() => {
            setLoginError('');
            setLoginEmail('');
            setLoginPin('');
            setAccountModalOpen(true);
          }}
          className="min-w-0 flex-1 rounded-lg px-1.5 py-1 text-left transition-colors hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <div className="truncate text-xs font-medium text-slate-900 dark:text-slate-100">
            {currentUser.name}
          </div>
          <div className="truncate text-[11px] capitalize text-slate-500 dark:text-slate-400">
            {currentUser.role.replace('_', ' ')} · Switch
          </div>
        </button>
        <button
          type="button"
          onClick={toggleTheme}
          title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          {isDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#F6F7F9] text-slate-900 dark:bg-[#0B1120] dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden w-60 shrink-0 border-r border-slate-200 md:block dark:border-slate-800">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 flex bg-slate-950/50 md:hidden">
          <div className="h-full w-64 border-r border-slate-200 dark:border-slate-800">
            {sidebarContent}
          </div>
          <button
            type="button"
            className="flex-1"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Dismiss navigation overlay"
          />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-8 border-b border-slate-200 bg-white px-4 lg:px-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100 md:hidden dark:text-slate-300 dark:hover:bg-slate-800"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="hidden truncate text-slate-500 sm:inline dark:text-slate-400">
                {currentOutlet.name}
              </span>
              <span aria-hidden="true" className="hidden text-slate-300 sm:inline dark:text-slate-700">
                /
              </span>
              <span className="truncate font-medium text-slate-900 dark:text-white">
                {currentNavLabel}
              </span>
              {!isOnline && (
                <span className="shrink-0 whitespace-nowrap text-xs font-medium text-amber-700 dark:text-amber-400">
                  · Offline
                </span>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {activeNav === 'billing' ? (
              <button
                type="button"
                onClick={() => setShowHeldDrawer(true)}
                className="flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Clock className="h-3.5 w-3.5" />
                <span>Held ({heldCount})</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setActiveNav('billing')}
                className="h-9 shrink-0 whitespace-nowrap rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white hover:bg-blue-700"
              >
                New bill
              </button>
            )}
          </div>
        </header>

        <main className="min-w-0 flex-1">
          {activeNav === 'billing' && (
            <BillingView
              showHeldDrawer={showHeldDrawer}
              setShowHeldDrawer={setShowHeldDrawer}
            />
          )}
          {activeNav === 'dashboard' && <DashboardView />}
          {activeNav === 'orders' && <OrdersView />}
          {activeNav === 'products' && <ProductsView />}
          {activeNav === 'inventory' && <InventoryView />}
          {activeNav === 'customers' && <CustomersView />}
          {activeNav === 'reports' && <ReportsView />}
          {activeNav === 'customizer' && <CustomizerView />}
          {activeNav === 'ai' && <AiAssistantView />}
          {activeNav === 'settings' && <SettingsView />}
          {activeNav === 'platform' && <PlatformAdminView />}
        </main>
      </div>

      {/* Role & PIN Account Switcher Modal */}
      {accountModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-md space-y-5 rounded-xl border border-slate-200 bg-white p-5 text-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="font-display text-base font-semibold">Switch account</h2>
                <p className="mt-0.5 text-slate-500">
                  Navigation and permissions update immediately for each role.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAccountModalOpen(false)}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="divide-y divide-slate-100 border-y border-slate-200 dark:divide-slate-800 dark:border-slate-800">
              {db.users
                .filter((u) => u.active && (u.businessId === null || u.businessId === currentBusiness.id))
                .map((u) => {
                  const isCurrent = u.id === currentUser.id;
                  return (
                    <div key={u.id} className="flex items-center justify-between py-2.5">
                      <div>
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {u.name}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          <span className="capitalize">{u.role.replace('_', ' ')}</span> · {u.email} · PIN{' '}
                          <span className="font-mono">{u.pin}</span>
                        </div>
                      </div>
                      {isCurrent ? (
                        <span className="font-medium text-emerald-700 dark:text-emerald-400">
                          Current
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            switchUser(u.id);
                            setAccountModalOpen(false);
                          }}
                          className="h-8 rounded-md border border-slate-200 px-3 font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                        >
                          Sign in
                        </button>
                      )}
                    </div>
                  );
                })}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const res = verifyAndSwitchUser(loginEmail, loginPin);
                if (!res.ok) {
                  setLoginError(res.error ?? 'Sign-in failed.');
                  return;
                }
                setAccountModalOpen(false);
              }}
              className="space-y-2.5"
            >
              <div className="font-medium text-slate-700 dark:text-slate-300">
                Or sign in with email & PIN
              </div>
              <div className="grid grid-cols-3 gap-2">
                <input
                  required
                  type="email"
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  placeholder="Email"
                  className="col-span-2 h-9 rounded-lg border border-slate-200 bg-white px-2.5 dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  required
                  type="password"
                  value={loginPin}
                  onChange={(e) => setLoginPin(e.target.value)}
                  placeholder="PIN"
                  className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 font-mono dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              {loginError && <p className="text-red-600 dark:text-red-400">{loginError}</p>}
              <button
                type="submit"
                className="h-9 w-full rounded-lg bg-slate-900 font-medium text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900"
              >
                Verify & switch
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Toast stack */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed right-4 bottom-16 z-50 flex flex-col gap-2 lg:bottom-4"
        >
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`flex items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-xs font-medium shadow-md ${
                t.tone === 'error'
                  ? 'border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200'
                  : t.tone === 'warning'
                    ? 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200'
                    : t.tone === 'success'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200'
                      : 'border-slate-200 bg-white text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100'
              }`}
            >
              <span>{t.text}</span>
              <button
                type="button"
                onClick={() => dismissToast(t.id)}
                className="opacity-60 hover:opacity-100"
                aria-label="Dismiss notification"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default function App() {
  return (
    <PosProvider>
      <WorkspaceShell />
    </PosProvider>
  );
}
