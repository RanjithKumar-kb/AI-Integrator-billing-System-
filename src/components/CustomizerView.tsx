import React, { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, GripVertical, Plus, RotateCcw, Save, Trash2 } from 'lucide-react';
import { usePos } from '../store/PosContext';
import {
  BillingLayoutMode,
  ButtonSize,
  CustomFieldType,
  CustomOrderField,
  SWATCH_STYLES,
  SwatchColor,
} from '../types/pos';
import { formatDateTime, formatMoney, generateId } from '../utils/billing';
import { ProductMediaTile } from './ProductMediaTile';

type CustomizerTab = 'layout' | 'fields' | 'order' | 'json';
const SWATCH_KEYS = Object.keys(SWATCH_STYLES) as SwatchColor[];

export const CustomizerView: React.FC = () => {
  const {
    currentBusiness,
    activeConfig,
    businessConfigs,
    businessCategories,
    businessProducts,
    saveAndPublishConfig,
    revertToConfigVersion,
    reorderCategories,
    reorderProducts,
    saveProduct,
    notify,
  } = usePos();

  const [tab, setTab] = useState<CustomizerTab>('layout');
  const [billingLayout, setBillingLayout] = useState<BillingLayoutMode>(activeConfig.billingLayout);
  const [columns, setColumns] = useState<2 | 3 | 4>(activeConfig.columns);
  const [buttonSize, setButtonSize] = useState<ButtonSize>(activeConfig.buttonSize);
  const [showImages, setShowImages] = useState<boolean>(activeConfig.showImages);
  const [showStock, setShowStock] = useState<boolean>(activeConfig.showStock);
  const [showSku, setShowSku] = useState<boolean>(activeConfig.showSku);
  const [categoryPosition, setCategoryPosition] = useState<'top' | 'left'>(
    activeConfig.categoryPosition
  );
  const [orderModes, setOrderModes] = useState<string[]>(activeConfig.orderModes);
  const [newMode, setNewMode] = useState('');
  const [orderFields, setOrderFields] = useState<CustomOrderField[]>(activeConfig.orderFields);
  const [publishNote, setPublishNote] = useState('');

  // New custom field draft
  const [fieldLabel, setFieldLabel] = useState('');
  const [fieldType, setFieldType] = useState<CustomFieldType>('text');
  const [fieldRequired, setFieldRequired] = useState(false);
  const [fieldOptions, setFieldOptions] = useState('');

  // Drag state
  const [dragCatId, setDragCatId] = useState<string | null>(null);
  const [dragProdId, setDragProdId] = useState<string | null>(null);

  // JSON editor
  const [jsonText, setJsonText] = useState('');
  const [jsonError, setJsonError] = useState('');

  useEffect(() => {
    setBillingLayout(activeConfig.billingLayout);
    setColumns(activeConfig.columns);
    setButtonSize(activeConfig.buttonSize);
    setShowImages(activeConfig.showImages);
    setShowStock(activeConfig.showStock);
    setShowSku(activeConfig.showSku);
    setCategoryPosition(activeConfig.categoryPosition);
    setOrderModes(activeConfig.orderModes);
    setOrderFields(activeConfig.orderFields);
  }, [activeConfig.id]);

  useEffect(() => {
    const schemaObj = {
      businessType: currentBusiness.businessType,
      version: activeConfig.version,
      billingLayout,
      columns,
      buttonSize,
      categoryPosition,
      showImages,
      showStock,
      showSku,
      orderModes,
      orderFields: orderFields.map((f) => ({
        key: f.key,
        label: f.label,
        type: f.type,
        required: f.required,
        visible: f.visible,
        ...(f.options && f.options.length > 0 ? { options: f.options } : {}),
      })),
    };
    setJsonText(JSON.stringify(schemaObj, null, 2));
    setJsonError('');
  }, [
    currentBusiness.businessType,
    activeConfig.version,
    billingLayout,
    columns,
    buttonSize,
    categoryPosition,
    showImages,
    showStock,
    showSku,
    orderModes,
    orderFields,
  ]);

  const handlePublish = () => {
    const resolvedNote = publishNote.trim() || `Updated ${billingLayout} layout (${columns} cols)`;
    saveAndPublishConfig(
      {
        billingLayout,
        columns,
        buttonSize,
        showImages,
        showStock,
        showSku,
        categoryPosition,
        orderModes: orderModes.length > 0 ? orderModes : ['Standard'],
        orderFields,
        categoryOrder: businessCategories.map((c) => c.id),
        note: resolvedNote,
      },
      resolvedNote
    );
    setPublishNote('');
  };

  const addOrderMode = () => {
    const trimmed = newMode.trim();
    if (!trimmed || orderModes.includes(trimmed)) return;
    setOrderModes((prev) => [...prev, trimmed]);
    setNewMode('');
  };

  const addCustomField = (e: React.FormEvent) => {
    e.preventDefault();
    const label = fieldLabel.trim();
    if (!label) return;
    const key = label.toLowerCase().replace(/[^a-z0-9]+/g, '_');
    const options =
      fieldType === 'select'
        ? fieldOptions
            .split(',')
            .map((o) => o.trim())
            .filter(Boolean)
        : undefined;
    setOrderFields((prev) => [
      ...prev,
      {
        id: generateId('fld'),
        key,
        label,
        type: fieldType,
        required: fieldRequired,
        visible: true,
        options,
      },
    ]);
    setFieldLabel('');
    setFieldOptions('');
    setFieldRequired(false);
  };

  const moveItem = (ids: string[], fromId: string, toId: string): string[] => {
    const fromIdx = ids.indexOf(fromId);
    const toIdx = ids.indexOf(toId);
    if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return ids;
    const copy = [...ids];
    const [moved] = copy.splice(fromIdx, 1);
    copy.splice(toIdx, 0, moved);
    return copy;
  };

  const applyJsonDraft = () => {
    try {
      const parsed = JSON.parse(jsonText);
      if (['grid', 'compact', 'list'].includes(parsed.billingLayout)) {
        setBillingLayout(parsed.billingLayout);
      }
      if ([2, 3, 4].includes(parsed.columns)) setColumns(parsed.columns);
      if (['sm', 'md', 'lg'].includes(parsed.buttonSize)) setButtonSize(parsed.buttonSize);
      if (['top', 'left'].includes(parsed.categoryPosition)) {
        setCategoryPosition(parsed.categoryPosition);
      }
      if (typeof parsed.showImages === 'boolean') setShowImages(parsed.showImages);
      if (typeof parsed.showStock === 'boolean') setShowStock(parsed.showStock);
      if (typeof parsed.showSku === 'boolean') setShowSku(parsed.showSku);
      if (Array.isArray(parsed.orderModes) && parsed.orderModes.length > 0) {
        setOrderModes(parsed.orderModes.map(String));
      }
      if (Array.isArray(parsed.orderFields)) {
        setOrderFields(
          parsed.orderFields.map((f: Partial<CustomOrderField>) => ({
            id: generateId('fld'),
            key: String(f.key || f.label || 'field').toLowerCase().replace(/[^a-z0-9]+/g, '_'),
            label: String(f.label || 'Field'),
            type: ['text', 'number', 'select', 'checkbox'].includes(String(f.type))
              ? (f.type as CustomFieldType)
              : 'text',
            required: Boolean(f.required),
            visible: f.visible !== false,
            options: Array.isArray(f.options) ? f.options.map(String) : undefined,
          }))
        );
      }
      setJsonError('');
      notify('JSON configuration loaded into preview. Click Publish to apply.', 'success');
    } catch (err) {
      setJsonError(err instanceof Error ? err.message : 'Invalid JSON syntax.');
    }
  };

  const previewGridCols =
    billingLayout === 'list'
      ? 'grid-cols-1'
      : columns === 2
        ? 'grid-cols-2'
        : columns === 3
          ? 'grid-cols-3'
          : 'grid-cols-4';

  return (
    <div className="mx-auto max-w-[1400px] p-5 lg:p-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Billing screen customizer
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Configure the JSON-driven employee POS layout for {currentBusiness.name}. Active version: v
            {activeConfig.version}.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={publishNote}
            onChange={(e) => setPublishNote(e.target.value)}
            placeholder="Version note (optional)"
            className="h-10 w-52 rounded-lg border border-slate-200 bg-white px-3 text-xs focus:border-blue-600 focus:outline-none dark:border-slate-800 dark:bg-slate-900"
          />
          <button
            type="button"
            onClick={handlePublish}
            className="flex h-10 items-center gap-2 whitespace-nowrap rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700"
          >
            <Save className="h-4 w-4" />
            <span>Publish v{Math.max(...businessConfigs.map((c) => c.version), 0) + 1}</span>
          </button>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="mt-5 inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-200/70 p-1 dark:bg-slate-800">
        {(
          [
            ['layout', 'Layout & modes'],
            ['fields', 'Custom fields'],
            ['order', 'Buttons & order'],
            ['json', 'JSON & versions'],
          ] as Array<[CustomizerTab, string]>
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

      <div className="mt-5 grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Controls Column */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 xl:col-span-5 dark:border-slate-800 dark:bg-slate-900">
          {tab === 'layout' && (
            <div className="space-y-5">
              <div>
                <div className="mb-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                  Product layout style
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(['grid', 'compact', 'list'] as BillingLayoutMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setBillingLayout(mode)}
                      className={`h-10 rounded-lg border text-xs font-medium capitalize ${
                        billingLayout === mode
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>

              {billingLayout !== 'list' && (
                <div>
                  <div className="mb-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                    Desktop columns
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {([2, 3, 4] as const).map((col) => (
                      <button
                        key={col}
                        type="button"
                        onClick={() => setColumns(col)}
                        className={`h-10 rounded-lg border font-mono text-xs font-medium ${
                          columns === col
                            ? 'border-blue-600 bg-blue-600 text-white'
                            : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                        }`}
                      >
                        {col} cols
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <div className="mb-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                    Button density
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['sm', 'md', 'lg'] as ButtonSize[]).map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => setButtonSize(sz)}
                        className={`h-9 rounded-lg border text-xs font-medium uppercase ${
                          buttonSize === sz
                            ? 'border-blue-600 bg-blue-600 text-white'
                            : 'border-slate-200 text-slate-700 dark:border-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {sz}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="mb-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                    Category bar
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(['top', 'left'] as const).map((pos) => (
                      <button
                        key={pos}
                        type="button"
                        onClick={() => setCategoryPosition(pos)}
                        className={`h-9 rounded-lg border text-xs font-medium capitalize ${
                          categoryPosition === pos
                            ? 'border-blue-600 bg-blue-600 text-white'
                            : 'border-slate-200 text-slate-700 dark:border-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {pos}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="space-y-2.5 border-t border-slate-200 pt-4 dark:border-slate-800">
                <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Button metadata visibility
                </div>
                {(
                  [
                    ['Show product images', showImages, setShowImages],
                    ['Show remaining stock counts', showStock, setShowStock],
                    ['Show SKU codes on buttons', showSku, setShowSku],
                  ] as Array<[string, boolean, (v: boolean) => void]>
                ).map(([label, checked, setter]) => (
                  <label key={label} className="flex cursor-pointer items-center justify-between py-1 text-xs">
                    <span className="text-slate-700 dark:text-slate-300">{label}</span>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => setter(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-blue-600"
                    />
                  </label>
                ))}
              </div>

              <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
                <div className="mb-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                  Order workflow modes
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {orderModes.map((mode) => (
                    <div key={mode} className="flex items-center justify-between py-2 text-xs">
                      <span>{mode}</span>
                      <button
                        type="button"
                        disabled={orderModes.length <= 1}
                        onClick={() => setOrderModes((prev) => prev.filter((m) => m !== mode))}
                        className="text-slate-400 hover:text-red-600 disabled:opacity-30"
                        aria-label={`Remove ${mode}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
                <div className="mt-2 flex gap-2">
                  <input
                    type="text"
                    value={newMode}
                    onChange={(e) => setNewMode(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && addOrderMode()}
                    placeholder="e.g. Delivery, Repair, Pickup"
                    className="h-9 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                  <button
                    type="button"
                    onClick={addOrderMode}
                    className="h-9 rounded-lg border border-slate-200 px-3 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    Add
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === 'fields' && (
            <div className="space-y-5">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Active checkout fields
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Capture table numbers, IMEI serials, doctor names, or delivery flags directly on the bill.
                </p>
                <div className="mt-3 divide-y divide-slate-100 border-t border-slate-100 dark:divide-slate-800 dark:border-slate-800">
                  {orderFields.length === 0 ? (
                    <p className="py-4 text-xs text-slate-500">No custom fields configured yet.</p>
                  ) : (
                    orderFields.map((field) => (
                      <div key={field.id} className="flex items-center justify-between gap-2 py-2.5 text-xs">
                        <div className="min-w-0">
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {field.label}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {field.type}
                            {field.options?.length ? ` · ${field.options.join(', ')}` : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          <label className="flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-400">
                            <input
                              type="checkbox"
                              checked={field.visible}
                              onChange={(e) =>
                                setOrderFields((prev) =>
                                  prev.map((f) =>
                                    f.id === field.id ? { ...f, visible: e.target.checked } : f
                                  )
                                )
                              }
                            />
                            Show
                          </label>
                          <label className="flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-400">
                            <input
                              type="checkbox"
                              checked={field.required}
                              onChange={(e) =>
                                setOrderFields((prev) =>
                                  prev.map((f) =>
                                    f.id === field.id ? { ...f, required: e.target.checked } : f
                                  )
                                )
                              }
                            />
                            Req
                          </label>
                          <button
                            type="button"
                            onClick={() =>
                              setOrderFields((prev) => prev.filter((f) => f.id !== field.id))
                            }
                            className="text-slate-400 hover:text-red-600"
                            aria-label={`Delete ${field.label}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <form onSubmit={addCustomField} className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
                <div className="text-xs font-semibold text-slate-900 dark:text-white">
                  Add custom field
                </div>
                <input
                  required
                  type="text"
                  value={fieldLabel}
                  onChange={(e) => setFieldLabel(e.target.value)}
                  placeholder="Field label (e.g. Table number, IMEI)"
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
                <div className="flex items-center gap-3">
                  <select
                    value={fieldType}
                    onChange={(e) => setFieldType(e.target.value as CustomFieldType)}
                    className="h-9 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="text">Text input</option>
                    <option value="number">Number input</option>
                    <option value="select">Dropdown select</option>
                    <option value="checkbox">Checkbox toggle</option>
                  </select>
                  <label className="flex items-center gap-1.5 text-xs">
                    <input
                      type="checkbox"
                      checked={fieldRequired}
                      onChange={(e) => setFieldRequired(e.target.checked)}
                    />
                    Mandatory
                  </label>
                </div>
                {fieldType === 'select' && (
                  <input
                    type="text"
                    value={fieldOptions}
                    onChange={(e) => setFieldOptions(e.target.value)}
                    placeholder="Comma-separated options (e.g. Mild, Medium, Hot)"
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                )}
                <button
                  type="submit"
                  className="flex h-9 items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 text-xs font-medium text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add field to draft</span>
                </button>
              </form>
            </div>
          )}

          {tab === 'order' && (
            <div className="space-y-5">
              <div>
                <div className="mb-2 text-xs font-semibold text-slate-900 dark:text-white">
                  Category tab order (drag to reorder)
                </div>
                <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                  {businessCategories.map((cat, idx) => (
                    <div
                      key={cat.id}
                      draggable
                      onDragStart={() => setDragCatId(cat.id)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        if (dragCatId) {
                          reorderCategories(
                            moveItem(
                              businessCategories.map((c) => c.id),
                              dragCatId,
                              cat.id
                            )
                          );
                          setDragCatId(null);
                        }
                      }}
                      className="flex cursor-grab items-center justify-between px-3 py-2 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/50"
                    >
                      <div className="flex items-center gap-2">
                        <GripVertical className="h-3.5 w-3.5 text-slate-400" />
                        <span className="font-medium">{cat.name}</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() =>
                            reorderCategories(
                              moveItem(
                                businessCategories.map((c) => c.id),
                                cat.id,
                                businessCategories[idx - 1].id
                              )
                            )
                          }
                          className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30"
                          aria-label="Move up"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === businessCategories.length - 1}
                          onClick={() =>
                            reorderCategories(
                              moveItem(
                                businessCategories.map((c) => c.id),
                                cat.id,
                                businessCategories[idx + 1].id
                              )
                            )
                          }
                          className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30"
                          aria-label="Move down"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-2 text-xs font-semibold text-slate-900 dark:text-white">
                  Product button order & colour
                </div>
                <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                  {businessProducts.map((prod) => (
                    <div
                      key={prod.id}
                      draggable
                      onDragStart={() => setDragProdId(prod.id)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        if (dragProdId) {
                          reorderProducts(
                            moveItem(
                              businessProducts.map((p) => p.id),
                              dragProdId,
                              prod.id
                            )
                          );
                          setDragProdId(null);
                        }
                      }}
                      className="flex cursor-grab items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/50"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <GripVertical className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        <span className="truncate">{prod.name}</span>
                      </div>
                      <select
                        aria-label={`Button colour for ${prod.name}`}
                        value={prod.buttonColor}
                        onChange={(e) => {
                          const { id, businessId: _b, updatedAt: _u, sortOrder: _s, ...rest } = prod;
                          saveProduct({ ...rest, id, buttonColor: e.target.value as SwatchColor });
                        }}
                        className="h-7 rounded border border-slate-200 bg-white px-1.5 text-[11px] dark:border-slate-700 dark:bg-slate-950"
                      >
                        {SWATCH_KEYS.map((k) => (
                          <option key={k} value={k}>
                            {SWATCH_STYLES[k].label}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'json' && (
            <div className="space-y-4">
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-900 dark:text-white">
                    Configuration JSON
                  </span>
                  <button
                    type="button"
                    onClick={applyJsonDraft}
                    className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
                  >
                    Apply to preview
                  </button>
                </div>
                <textarea
                  rows={13}
                  value={jsonText}
                  onChange={(e) => setJsonText(e.target.value)}
                  spellCheck={false}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] leading-relaxed text-slate-800 focus:border-blue-600 focus:outline-none dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200"
                />
                {jsonError && (
                  <p className="mt-1 text-xs text-red-600 dark:text-red-400">{jsonError}</p>
                )}
              </div>

              <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
                <div className="mb-2 text-xs font-semibold text-slate-900 dark:text-white">
                  Published versions
                </div>
                <div className="max-h-48 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
                  {businessConfigs.map((cfg) => {
                    const isActive = cfg.version === currentBusiness.activeConfigVersion;
                    return (
                      <div key={cfg.id} className="flex items-center justify-between gap-2 py-2 text-xs">
                        <div className="min-w-0">
                          <div className="font-mono font-medium">
                            v{cfg.version}
                            {isActive ? ' · Active' : ''}
                          </div>
                          <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                            {cfg.note} · {formatDateTime(cfg.createdAt)}
                          </div>
                        </div>
                        {!isActive && (
                          <button
                            type="button"
                            onClick={() => revertToConfigVersion(cfg.version)}
                            className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>Activate</span>
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Live Employee Billing Preview */}
        <div className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-[#F6F7F9] xl:col-span-7 dark:border-slate-800 dark:bg-slate-950">
          <div className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-900">
            <span className="font-medium text-slate-800 dark:text-slate-200">
              Live cashier screen preview
            </span>
            <span className="text-slate-500 dark:text-slate-400">
              {billingLayout} · {billingLayout === 'list' ? '1 col' : `${columns} cols`} · {buttonSize.toUpperCase()}
            </span>
          </div>

          <div className="grid flex-1 grid-cols-1 lg:grid-cols-3">
            <div
              className={`flex gap-3 p-4 lg:col-span-2 ${
                categoryPosition === 'left' ? 'flex-row' : 'flex-col'
              }`}
            >
              <div
                className={
                  categoryPosition === 'left'
                    ? 'flex w-24 shrink-0 flex-col gap-1'
                    : 'flex items-center gap-1 overflow-x-auto'
                }
              >
                <span className="shrink-0 whitespace-nowrap rounded-md bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-white dark:bg-white dark:text-slate-900">
                  All
                </span>
                {businessCategories.slice(0, 4).map((c) => (
                  <span
                    key={c.id}
                    className="shrink-0 truncate whitespace-nowrap rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
                  >
                    {c.name}
                  </span>
                ))}
              </div>
              <div className={`grid flex-1 gap-2 ${previewGridCols} content-start`}>
                {businessProducts.slice(0, 8).map((p) => {
                  const swatch = SWATCH_STYLES[p.buttonColor] ?? SWATCH_STYLES.slate;
                  if (billingLayout === 'list') {
                    return (
                      <div
                        key={p.id}
                        className="flex items-center justify-between rounded-md border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900"
                      >
                        <span className="truncate font-medium">{p.name}</span>
                        <span className="font-mono tabular-nums">
                          {formatMoney(p.sellingPrice, currentBusiness.currencySymbol)}
                        </span>
                      </div>
                    );
                  }
                  if (billingLayout === 'compact') {
                    return (
                      <div
                        key={p.id}
                        className="relative overflow-hidden rounded-md border border-slate-200 bg-white p-2 text-[11px] dark:border-slate-800 dark:bg-slate-900"
                      >
                        <span className={`absolute inset-x-0 top-0 h-0.5 ${swatch.bar}`} />
                        <div className="truncate font-medium">{p.name}</div>
                        <div className="mt-1 font-mono text-slate-600 tabular-nums dark:text-slate-400">
                          {formatMoney(p.sellingPrice, currentBusiness.currencySymbol)}
                        </div>
                      </div>
                    );
                  }
                  return (
                    <div
                      key={p.id}
                      className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
                    >
                      <ProductMediaTile
                        name={p.name}
                        imageUrl={p.imageUrl}
                        color={p.buttonColor}
                        showImage={showImages}
                        compact
                        className={buttonSize === 'sm' ? 'h-10' : buttonSize === 'lg' ? 'h-20' : 'h-14'}
                      />
                      <div className="p-2 text-[11px]">
                        <div className="truncate font-medium">{p.name}</div>
                        {showSku && p.sku && (
                          <div className="truncate text-[10px] text-slate-400">{p.sku}</div>
                        )}
                        <div className="mt-0.5 flex items-center justify-between font-mono text-[10px] tabular-nums text-slate-600 dark:text-slate-400">
                          <span>{formatMoney(p.sellingPrice, currentBusiness.currencySymbol)}</span>
                          {showStock && p.trackStock && !p.isService && <span>{p.stockQty}</span>}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="border-t border-slate-200 bg-white p-3 lg:border-t-0 lg:border-l dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap gap-1 rounded-md bg-slate-100 p-0.5 text-[10px] dark:bg-slate-800">
                {orderModes.map((m, i) => (
                  <span
                    key={m}
                    className={`flex-1 truncate rounded px-1.5 py-1 text-center font-medium ${
                      i === 0 ? 'bg-white text-slate-900 dark:bg-slate-950 dark:text-white' : 'text-slate-500'
                    }`}
                  >
                    {m}
                  </span>
                ))}
              </div>
              {orderFields.filter((f) => f.visible).length > 0 && (
                <div className="mt-3 space-y-2">
                  {orderFields
                    .filter((f) => f.visible)
                    .map((f) => (
                      <div key={f.id} className="text-[11px]">
                        <div className="text-slate-500 dark:text-slate-400">
                          {f.label}
                          {f.required ? ' *' : ''}
                        </div>
                        <div className="mt-0.5 h-6 rounded border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950" />
                      </div>
                    ))}
                </div>
              )}
              <div className="mt-6 border-t border-slate-100 pt-3 dark:border-slate-800">
                <div className="h-8 rounded-md bg-blue-600 text-center text-xs leading-8 font-semibold text-white">
                  Charge
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
