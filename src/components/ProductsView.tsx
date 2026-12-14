import React, { useMemo, useRef, useState } from 'react';
import { Download, Pencil, Plus, Search, Trash2, Upload, X } from 'lucide-react';
import { usePos } from '../store/PosContext';
import {
  Product,
  ProductUnit,
  SWATCH_STYLES,
  SwatchColor,
  VariantGroup,
} from '../types/pos';
import { exportToCsv, formatMoney, parseCsv } from '../utils/billing';
import { ProductMediaTile } from './ProductMediaTile';

const UNITS: ProductUnit[] = ['pcs', 'kg', 'g', 'ltr', 'ml', 'box', 'hr', 'session'];
const SWATCHES = Object.keys(SWATCH_STYLES) as SwatchColor[];

export const ProductsView: React.FC = () => {
  const {
    currentBusiness,
    businessCategories,
    businessProducts,
    businessSuppliers,
    saveCategory,
    deleteCategory,
    saveProduct,
    deleteProduct,
    bulkImportProducts,
    notify,
  } = usePos();

  const [tab, setTab] = useState<'products' | 'categories'>('products');
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');

  // Category editor
  const [catName, setCatName] = useState('');
  const [catColor, setCatColor] = useState<SwatchColor>('blue');
  const [editingCatId, setEditingCatId] = useState<string | null>(null);

  // Product modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [sku, setSku] = useState('');
  const [barcode, setBarcode] = useState('');
  const [imageUrl, setImageUrl] = useState<string | undefined>(undefined);
  const [buttonColor, setButtonColor] = useState<SwatchColor>('blue');
  const [unit, setUnit] = useState<ProductUnit>('pcs');
  const [isWeightBased, setIsWeightBased] = useState(false);
  const [isService, setIsService] = useState(false);
  const [purchasePrice, setPurchasePrice] = useState('0');
  const [sellingPrice, setSellingPrice] = useState('0');
  const [taxOverride, setTaxOverride] = useState('');
  const [trackStock, setTrackStock] = useState(true);
  const [stockQty, setStockQty] = useState('0');
  const [minStockLevel, setMinStockLevel] = useState('5');
  const [supplierId, setSupplierId] = useState('');
  const [available, setAvailable] = useState(true);
  const [variants, setVariants] = useState<VariantGroup[]>([]);

  const csvInputRef = useRef<HTMLInputElement | null>(null);
  const imgInputRef = useRef<HTMLInputElement | null>(null);

  const cur = currentBusiness.currencySymbol;
  const catById = useMemo(
    () => new Map(businessCategories.map((c) => [c.id, c.name])),
    [businessCategories]
  );

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return businessProducts.filter((p) => {
      if (catFilter !== 'all' && p.categoryId !== catFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q)
      );
    });
  }, [businessProducts, catFilter, search]);

  const openNewProduct = () => {
    setEditingId(null);
    setName('');
    setCategoryId(businessCategories[0]?.id ?? '');
    setSku('');
    setBarcode('');
    setImageUrl(undefined);
    setButtonColor('blue');
    setUnit('pcs');
    setIsWeightBased(false);
    setIsService(!currentBusiness.trackInventory);
    setPurchasePrice('0');
    setSellingPrice('');
    setTaxOverride('');
    setTrackStock(currentBusiness.trackInventory);
    setStockQty('0');
    setMinStockLevel('5');
    setSupplierId('');
    setAvailable(true);
    setVariants([]);
    setModalOpen(true);
  };

  const openEditProduct = (p: Product) => {
    setEditingId(p.id);
    setName(p.name);
    setCategoryId(p.categoryId);
    setSku(p.sku);
    setBarcode(p.barcode);
    setImageUrl(p.imageUrl);
    setButtonColor(p.buttonColor);
    setUnit(p.unit);
    setIsWeightBased(p.isWeightBased);
    setIsService(p.isService);
    setPurchasePrice(String(p.purchasePrice));
    setSellingPrice(String(p.sellingPrice));
    setTaxOverride(p.taxRateOverride === null ? '' : String(p.taxRateOverride));
    setTrackStock(p.trackStock);
    setStockQty(String(p.stockQty));
    setMinStockLevel(String(p.minStockLevel));
    setSupplierId(p.supplierId ?? '');
    setAvailable(p.available);
    setVariants(p.variants.map((v) => ({ ...v, options: v.options.map((o) => ({ ...o })) })));
    setModalOpen(true);
  };

  const handleImageFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1_500_000) {
      notify('Choose an image smaller than 1.5 MB for offline storage.', 'warning');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setImageUrl(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleSaveProduct = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const cleanVariants = variants
      .filter((v) => v.name.trim() && v.options.some((o) => o.label.trim()))
      .map((v) => ({
        ...v,
        name: v.name.trim(),
        options: v.options
          .filter((o) => o.label.trim())
          .map((o) => ({ label: o.label.trim(), priceDelta: Number(o.priceDelta) || 0 })),
      }));

    saveProduct({
      id: editingId ?? undefined,
      categoryId: categoryId || businessCategories[0]?.id || '',
      name: name.trim(),
      sku: sku.trim(),
      barcode: barcode.trim(),
      imageUrl,
      buttonColor,
      unit,
      isWeightBased,
      isService,
      purchasePrice: Math.max(0, parseFloat(purchasePrice) || 0),
      sellingPrice: Math.max(0, parseFloat(sellingPrice) || 0),
      taxRateOverride: taxOverride.trim() === '' ? null : Math.max(0, parseFloat(taxOverride) || 0),
      trackStock: trackStock && !isService,
      stockQty: Math.max(0, parseFloat(stockQty) || 0),
      minStockLevel: Math.max(0, parseFloat(minStockLevel) || 0),
      supplierId: supplierId || undefined,
      available,
      variants: cleanVariants,
      customAttributes: {},
    });
    setModalOpen(false);
  };

  const handleCsvUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const rows = parseCsv(String(reader.result ?? ''));
      if (rows.length < 2) {
        notify('CSV must include a header row and at least one product row.', 'warning');
        return;
      }
      const headers = rows[0].map((h) => h.toLowerCase());
      const col = (keys: string[]) => headers.findIndex((h) => keys.some((k) => h.includes(k)));
      const nameIdx = col(['name', 'product', 'item']);
      if (nameIdx === -1) {
        notify('CSV header must contain a "name" column.', 'error');
        return;
      }
      const catIdx = col(['category']);
      const skuIdx = col(['sku']);
      const barIdx = col(['barcode']);
      const unitIdx = col(['unit']);
      const costIdx = col(['purchase', 'cost']);
      const priceIdx = col(['selling', 'price']);
      const stockIdx = col(['stock', 'qty', 'quantity']);
      const minIdx = col(['min']);

      const mapped = rows.slice(1).map((r) => ({
        name: r[nameIdx] ?? '',
        categoryName: catIdx >= 0 ? r[catIdx] : 'General',
        sku: skuIdx >= 0 ? r[skuIdx] : '',
        barcode: barIdx >= 0 ? r[barIdx] : '',
        unit: (unitIdx >= 0 && UNITS.includes(r[unitIdx] as ProductUnit)
          ? r[unitIdx]
          : 'pcs') as ProductUnit,
        purchasePrice: costIdx >= 0 ? parseFloat(r[costIdx]) || 0 : 0,
        sellingPrice: priceIdx >= 0 ? parseFloat(r[priceIdx]) || 0 : 0,
        stockQty: stockIdx >= 0 ? parseFloat(r[stockIdx]) || 0 : 0,
        minStockLevel: minIdx >= 0 ? parseFloat(r[minIdx]) || 5 : 5,
      }));
      bulkImportProducts(mapped);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleExportCsv = () => {
    exportToCsv(
      `${currentBusiness.invoicePrefix.toLowerCase()}-products.csv`,
      ['name', 'category', 'sku', 'barcode', 'unit', 'purchasePrice', 'sellingPrice', 'stockQty', 'minStockLevel'],
      businessProducts.map((p) => [
        p.name,
        catById.get(p.categoryId) ?? 'General',
        p.sku,
        p.barcode,
        p.unit,
        p.purchasePrice,
        p.sellingPrice,
        p.stockQty,
        p.minStockLevel,
      ])
    );
  };

  const handleCategorySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!catName.trim()) return;
    saveCategory({ id: editingCatId ?? undefined, name: catName, color: catColor });
    setCatName('');
    setEditingCatId(null);
  };

  return (
    <div className="mx-auto max-w-[1320px] space-y-5 p-5 lg:p-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Products & categories
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {businessProducts.length} items across {businessCategories.length} categories
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={csvInputRef}
            type="file"
            accept=".csv,text/csv"
            onChange={handleCsvUpload}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => csvInputRef.current?.click()}
            className="flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Import CSV</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={openNewProduct}
            className="flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" />
            <span>Add product</span>
          </button>
        </div>
      </div>

      <div className="inline-flex items-center gap-1 rounded-lg bg-slate-200/70 p-1 dark:bg-slate-800">
        <button
          type="button"
          onClick={() => setTab('products')}
          className={`rounded-md px-3.5 py-1.5 text-xs font-medium ${
            tab === 'products'
              ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          Products ({businessProducts.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('categories')}
          className={`rounded-md px-3.5 py-1.5 text-xs font-medium ${
            tab === 'categories'
              ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          Categories ({businessCategories.length})
        </button>
      </div>

      {tab === 'products' ? (
        <>
          <div className="flex flex-wrap gap-2">
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by name, SKU, or barcode..."
                className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-xs focus:border-blue-600 focus:outline-none dark:border-slate-800 dark:bg-slate-900"
              />
            </div>
            <select
              value={catFilter}
              onChange={(e) => setCatFilter(e.target.value)}
              className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs dark:border-slate-800 dark:bg-slate-900"
            >
              <option value="all">All categories</option>
              {businessCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            {filteredProducts.length === 0 ? (
              <div className="p-12 text-center">
                <p className="text-sm text-slate-600 dark:text-slate-400">No products found.</p>
                <button
                  type="button"
                  onClick={openNewProduct}
                  className="mt-3 h-9 rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  Add first product
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                      <th className="px-4 py-3 font-medium">Product</th>
                      <th className="px-3 py-3 font-medium">Category</th>
                      <th className="px-3 py-3 font-medium">SKU</th>
                      <th className="px-3 py-3 text-right font-medium">Cost</th>
                      <th className="px-3 py-3 text-right font-medium">Price</th>
                      <th className="px-3 py-3 text-right font-medium">Stock</th>
                      <th className="px-3 py-3 font-medium">Status</th>
                      <th className="px-4 py-3 text-right font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredProducts.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-3">
                            <ProductMediaTile
                              name={p.name}
                              imageUrl={p.imageUrl}
                              color={p.buttonColor}
                              compact
                              className="h-9 w-9 shrink-0 rounded-md"
                            />
                            <div className="min-w-0">
                              <div className="font-medium text-slate-900 dark:text-slate-100">
                                {p.name}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                {p.unit}
                                {p.variants.length > 0
                                  ? ` · ${p.variants.map((v) => v.name).join(', ')}`
                                  : ''}
                                {p.isWeightBased ? ' · Weighted' : ''}
                                {p.isService ? ' · Service' : ''}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-slate-600 dark:text-slate-400">
                          {catById.get(p.categoryId) ?? '—'}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-slate-500">{p.sku || '—'}</td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-500">
                          {formatMoney(p.purchasePrice, cur)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-medium tabular-nums">
                          {formatMoney(p.sellingPrice, cur)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                          {currentBusiness.trackInventory && p.trackStock && !p.isService
                            ? `${p.stockQty} ${p.unit}`
                            : 'Not tracked'}
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={
                              p.available
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-slate-500'
                            }
                          >
                            {p.available ? 'Active' : 'Hidden'}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => openEditProduct(p)}
                              className="p-1 text-slate-500 hover:text-blue-600"
                              aria-label={`Edit ${p.name}`}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteProduct(p.id)}
                              className="p-1 text-slate-400 hover:text-red-600"
                              aria-label={`Delete ${p.name}`}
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
        </>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <form
            onSubmit={handleCategorySubmit}
            className="h-fit space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
          >
            <h2 className="text-sm font-semibold">
              {editingCatId ? 'Edit category' : 'New category'}
            </h2>
            <div>
              <label className="mb-1 block text-xs text-slate-600 dark:text-slate-400">Name</label>
              <input
                required
                type="text"
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                placeholder="e.g. Footwear, Beverages"
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-600 dark:text-slate-400">Colour accent</label>
              <select
                value={catColor}
                onChange={(e) => setCatColor(e.target.value as SwatchColor)}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                {SWATCHES.map((s) => (
                  <option key={s} value={s}>
                    {SWATCH_STYLES[s].label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex gap-2">
              <button
                type="submit"
                className="h-9 rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-700"
              >
                {editingCatId ? 'Update' : 'Add category'}
              </button>
              {editingCatId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingCatId(null);
                    setCatName('');
                  }}
                  className="h-9 rounded-lg border border-slate-200 px-3 text-xs dark:border-slate-700"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>

          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white lg:col-span-2 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
            {businessCategories.map((c) => {
              const count = businessProducts.filter((p) => p.categoryId === c.id).length;
              return (
                <div key={c.id} className="flex items-center justify-between px-5 py-3.5 text-sm">
                  <div>
                    <div className="font-medium text-slate-900 dark:text-slate-100">{c.name}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {count} product{count === 1 ? '' : 's'} · {SWATCH_STYLES[c.color]?.label}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingCatId(c.id);
                        setCatName(c.name);
                        setCatColor(c.color);
                      }}
                      className="p-1.5 text-slate-500 hover:text-blue-600"
                      aria-label={`Edit ${c.name}`}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteCategory(c.id)}
                      className="p-1.5 text-slate-400 hover:text-red-600"
                      aria-label={`Delete ${c.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Add / Edit Product Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form
            onSubmit={handleSaveProduct}
            className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
              <h3 className="font-display text-base font-semibold">
                {editingId ? 'Edit product' : 'Add product or service'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-slate-600 dark:text-slate-400">Name *</label>
                  <input
                    required
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-600 dark:text-slate-400">Category</label>
                  <select
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 dark:border-slate-700 dark:bg-slate-950"
                  >
                    {businessCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-slate-600 dark:text-slate-400">Unit</label>
                  <select
                    value={unit}
                    onChange={(e) => {
                      const next = e.target.value as ProductUnit;
                      setUnit(next);
                      setIsWeightBased(next === 'kg' || next === 'g' || next === 'ltr' || next === 'ml');
                      if (next === 'hr' || next === 'session') setIsService(true);
                    }}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 dark:border-slate-700 dark:bg-slate-950"
                  >
                    {UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-slate-600 dark:text-slate-400">SKU</label>
                  <input
                    type="text"
                    value={sku}
                    onChange={(e) => setSku(e.target.value)}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-600 dark:text-slate-400">Barcode</label>
                  <input
                    type="text"
                    value={barcode}
                    onChange={(e) => setBarcode(e.target.value)}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-600 dark:text-slate-400">
                    Selling price ({cur}) *
                  </label>
                  <input
                    required
                    type="number"
                    step="0.01"
                    min="0"
                    value={sellingPrice}
                    onChange={(e) => setSellingPrice(e.target.value)}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-600 dark:text-slate-400">
                    Purchase cost ({cur})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={purchasePrice}
                    onChange={(e) => setPurchasePrice(e.target.value)}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-600 dark:text-slate-400">
                    Tax rate override % (blank = default {currentBusiness.defaultTaxRate}%)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={taxOverride}
                    onChange={(e) => setTaxOverride(e.target.value)}
                    placeholder={String(currentBusiness.defaultTaxRate)}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-600 dark:text-slate-400">Button colour</label>
                  <select
                    value={buttonColor}
                    onChange={(e) => setButtonColor(e.target.value as SwatchColor)}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 dark:border-slate-700 dark:bg-slate-950"
                  >
                    {SWATCHES.map((s) => (
                      <option key={s} value={s}>
                        {SWATCH_STYLES[s].label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap gap-4 border-y border-slate-200 py-3 dark:border-slate-800">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={available}
                    onChange={(e) => setAvailable(e.target.checked)}
                  />
                  Available on POS
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={isWeightBased}
                    onChange={(e) => setIsWeightBased(e.target.checked)}
                  />
                  Weight / decimal entry
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={isService}
                    onChange={(e) => {
                      setIsService(e.target.checked);
                      if (e.target.checked) setTrackStock(false);
                    }}
                  />
                  Service item
                </label>
                {!isService && (
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={trackStock}
                      onChange={(e) => setTrackStock(e.target.checked)}
                    />
                    Track inventory
                  </label>
                )}
              </div>

              {trackStock && !isService && (
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="mb-1 block text-slate-600 dark:text-slate-400">Stock qty</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={stockQty}
                      onChange={(e) => setStockQty(e.target.value)}
                      className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-slate-600 dark:text-slate-400">Min alert level</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={minStockLevel}
                      onChange={(e) => setMinStockLevel(e.target.value)}
                      className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-slate-600 dark:text-slate-400">Supplier</label>
                    <select
                      value={supplierId}
                      onChange={(e) => setSupplierId(e.target.value)}
                      className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 dark:border-slate-700 dark:bg-slate-950"
                    >
                      <option value="">None</option>
                      {businessSuppliers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              {/* Image Upload */}
              <div>
                <div className="mb-1.5 text-slate-600 dark:text-slate-400">Product image (optional)</div>
                <div className="flex items-center gap-3">
                  <ProductMediaTile
                    name={name || 'Item'}
                    imageUrl={imageUrl}
                    color={buttonColor}
                    className="h-14 w-14 shrink-0 rounded-lg"
                  />
                  <input
                    ref={imgInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleImageFile}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => imgInputRef.current?.click()}
                    className="h-8 rounded-md border border-slate-200 px-3 font-medium hover:bg-slate-50 dark:border-slate-700"
                  >
                    Upload photo
                  </button>
                  {imageUrl && (
                    <button
                      type="button"
                      onClick={() => setImageUrl(undefined)}
                      className="text-slate-500 hover:text-red-600"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>

              {/* Variants */}
              <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-semibold text-slate-900 dark:text-white">
                    Variant option groups
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setVariants((prev) => [
                        ...prev,
                        { name: '', required: true, options: [{ label: '', priceDelta: 0 }] },
                      ])
                    }
                    className="text-blue-600 hover:underline dark:text-blue-400"
                  >
                    + Add group
                  </button>
                </div>
                <div className="space-y-3">
                  {variants.map((group, gIdx) => (
                    <div
                      key={gIdx}
                      className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/60 p-3 dark:border-slate-800 dark:bg-slate-950"
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={group.name}
                          onChange={(e) =>
                            setVariants((prev) =>
                              prev.map((g, i) => (i === gIdx ? { ...g, name: e.target.value } : g))
                            )
                          }
                          placeholder="Group name (e.g. Size, Colour)"
                          className="h-8 flex-1 rounded-md border border-slate-200 bg-white px-2.5 dark:border-slate-700 dark:bg-slate-900"
                        />
                        <label className="flex items-center gap-1 text-[11px]">
                          <input
                            type="checkbox"
                            checked={Boolean(group.multiSelect)}
                            onChange={(e) =>
                              setVariants((prev) =>
                                prev.map((g, i) =>
                                  i === gIdx ? { ...g, multiSelect: e.target.checked } : g
                                )
                              )
                            }
                          />
                          Multi
                        </label>
                        <button
                          type="button"
                          onClick={() => setVariants((prev) => prev.filter((_, i) => i !== gIdx))}
                          className="text-slate-400 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="space-y-1.5">
                        {group.options.map((opt, oIdx) => (
                          <div key={oIdx} className="flex items-center gap-2">
                            <input
                              type="text"
                              value={opt.label}
                              onChange={(e) =>
                                setVariants((prev) =>
                                  prev.map((g, i) =>
                                    i === gIdx
                                      ? {
                                          ...g,
                                          options: g.options.map((o, j) =>
                                            j === oIdx ? { ...o, label: e.target.value } : o
                                          ),
                                        }
                                      : g
                                  )
                                )
                              }
                              placeholder="Option (e.g. Large)"
                              className="h-8 flex-1 rounded-md border border-slate-200 bg-white px-2.5 dark:border-slate-700 dark:bg-slate-900"
                            />
                            <input
                              type="number"
                              step="0.01"
                              value={opt.priceDelta}
                              onChange={(e) =>
                                setVariants((prev) =>
                                  prev.map((g, i) =>
                                    i === gIdx
                                      ? {
                                          ...g,
                                          options: g.options.map((o, j) =>
                                            j === oIdx
                                              ? { ...o, priceDelta: parseFloat(e.target.value) || 0 }
                                              : o
                                          ),
                                        }
                                      : g
                                  )
                                )
                              }
                              placeholder="+0"
                              title="Price difference"
                              className="h-8 w-24 rounded-md border border-slate-200 bg-white px-2 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-900"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setVariants((prev) =>
                                  prev.map((g, i) =>
                                    i === gIdx
                                      ? { ...g, options: g.options.filter((_, j) => j !== oIdx) }
                                      : g
                                  )
                                )
                              }
                              className="text-slate-400 hover:text-red-600"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                        <button
                          type="button"
                          onClick={() =>
                            setVariants((prev) =>
                              prev.map((g, i) =>
                                i === gIdx
                                  ? { ...g, options: [...g.options, { label: '', priceDelta: 0 }] }
                                  : g
                              )
                            )
                          }
                          className="text-[11px] font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400"
                        >
                          + Add option
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="h-9 rounded-lg border border-slate-200 px-4 text-xs font-medium dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-9 rounded-lg bg-blue-600 px-5 text-xs font-semibold text-white hover:bg-blue-700"
              >
                Save product
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
