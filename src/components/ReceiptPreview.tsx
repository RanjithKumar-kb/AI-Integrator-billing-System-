import React, { useMemo } from 'react';
import { Business, Order, PAYMENT_METHOD_LABELS, ReceiptTemplate } from '../types/pos';
import {
  buildBarcodeBars,
  buildQrMatrix,
  formatDateTime,
  formatMoney,
  formatVariantSummary,
} from '../utils/billing';
import { resolveQrPayload } from '../services/printerAdapter';

interface ReceiptPreviewProps {
  order: Order;
  business: Business;
  template: ReceiptTemplate;
  className?: string;
}

export const ReceiptPreview: React.FC<ReceiptPreviewProps> = ({
  order,
  business,
  template,
  className = '',
}) => {
  const widthClass = template.paperWidth === 58 ? 'w-[248px]' : 'w-[320px]';
  const textSizeClass =
    template.fontSize === 'sm'
      ? 'text-[10px]'
      : template.fontSize === 'lg'
        ? 'text-[13px]'
        : 'text-[11px]';
  const alignClass =
    template.headerAlignment === 'left'
      ? 'text-left'
      : template.headerAlignment === 'right'
        ? 'text-right'
        : 'text-center';

  const qrMatrix = useMemo(
    () => (template.showQrCode ? buildQrMatrix(resolveQrPayload(template, order, business)) : []),
    [template, order, business]
  );

  const barcodeBars = useMemo(
    () => (template.showBarcode ? buildBarcodeBars(order.invoiceNumber) : []),
    [template.showBarcode, order.invoiceNumber]
  );

  const barcodeWidth = useMemo(() => {
    const last = barcodeBars[barcodeBars.length - 1];
    return last ? Math.ceil(last.x + last.w + 2) : 140;
  }, [barcodeBars]);

  const totalDiscounts = order.itemDiscountTotal + order.orderDiscountAmount;
  const fieldEntries = Object.entries(order.orderFieldValues).filter(
    ([, v]) => v !== '' && v !== false && v !== undefined
  );

  return (
    <div
      className={`${widthClass} ${textSizeClass} mx-auto border border-slate-300 bg-white p-4 font-mono leading-snug text-slate-900 tabular-nums shadow-sm ${className}`}
    >
      <div className={alignClass}>
        {template.logoPlacement === 'top' && business.logoDataUrl && (
          <img
            src={business.logoDataUrl}
            alt={business.name}
            referrerPolicy="no-referrer"
            className={`mb-2 max-h-10 max-w-[140px] object-contain ${
              template.headerAlignment === 'center'
                ? 'mx-auto'
                : template.headerAlignment === 'right'
                  ? 'ml-auto'
                  : ''
            }`}
          />
        )}
        <div
          className={`text-[1.25em] tracking-tight ${
            template.boldHeader ? 'font-semibold' : 'font-normal'
          }`}
        >
          {business.name}
        </div>
        {template.showAddress && business.address && (
          <div className="mt-0.5 text-[0.92em] text-slate-700">{business.address}</div>
        )}
        {template.showPhone && business.phone && (
          <div className="text-[0.92em] text-slate-700">Tel: {business.phone}</div>
        )}
        {template.showGstin && business.gstin && (
          <div className="text-[0.92em] text-slate-700">Tax ID: {business.gstin}</div>
        )}
      </div>

      <div className="my-2.5 border-t border-dashed border-slate-400" />

      <div className="space-y-0.5 text-[0.92em] text-slate-800">
        {template.showInvoiceNumber && (
          <div className="flex justify-between gap-2">
            <span className="font-medium">Inv: {order.invoiceNumber}</span>
            <span>{order.orderMode}</span>
          </div>
        )}
        {template.showDateTime && <div>{formatDateTime(order.createdAt)}</div>}
        {template.showCashier && <div>Cashier: {order.cashierName}</div>}
        {template.showCustomer && order.customerSnapshot && (
          <div>
            Customer: {order.customerSnapshot.name}
            {order.customerSnapshot.phone ? ` · ${order.customerSnapshot.phone}` : ''}
          </div>
        )}
        {template.showOrderFields &&
          fieldEntries.map(([key, val]) => (
            <div key={key} className="flex justify-between gap-2">
              <span>{key}</span>
              <span>{val === true ? 'Yes' : String(val)}</span>
            </div>
          ))}
      </div>

      <div className="my-2.5 border-t border-dashed border-slate-400" />

      <div className="flex justify-between text-[0.9em] font-medium text-slate-700">
        <span>Item</span>
        <span>Amount</span>
      </div>
      <div className="my-1.5 border-t border-dashed border-slate-300" />

      <div className="space-y-2">
        {order.items.map((item) => {
          const variantLine = formatVariantSummary(item.selectedVariants);
          return (
            <div key={item.id}>
              <div className="flex justify-between gap-2">
                <span className="font-medium text-slate-900">{item.productName}</span>
                <span className="shrink-0">
                  {formatMoney(item.lineTotal, business.currencySymbol)}
                </span>
              </div>
              <div className="text-[0.9em] text-slate-600">
                {item.quantity} {item.unit} × {formatMoney(item.unitPrice, business.currencySymbol)}
              </div>
              {variantLine && <div className="text-[0.88em] text-slate-600">{variantLine}</div>}
              {template.showSku && item.sku && (
                <div className="text-[0.85em] text-slate-500">SKU: {item.sku}</div>
              )}
              {template.showItemDiscount && item.discountAmount > 0 && (
                <div className="text-[0.88em] text-slate-600">
                  Discount: -{formatMoney(item.discountAmount, business.currencySymbol)}
                </div>
              )}
              {item.note && <div className="text-[0.88em] italic text-slate-600">Note: {item.note}</div>}
            </div>
          );
        })}
      </div>

      <div className="my-2.5 border-t border-dashed border-slate-400" />

      <div className="space-y-1">
        <div className="flex justify-between">
          <span>Subtotal</span>
          <span>{formatMoney(order.subtotal, business.currencySymbol)}</span>
        </div>
        {totalDiscounts > 0 && (
          <div className="flex justify-between">
            <span>Discounts</span>
            <span>-{formatMoney(totalDiscounts, business.currencySymbol)}</span>
          </div>
        )}
        {template.showTaxBreakdown && order.taxTotal > 0 && (
          <div className="flex justify-between">
            <span>
              {business.taxName}
              {order.taxInclusive ? ' (incl.)' : ''}
            </span>
            <span>{formatMoney(order.taxTotal, business.currencySymbol)}</span>
          </div>
        )}
      </div>

      <div className="my-2 border-t-2 border-slate-900" />
      <div className="flex justify-between text-[1.18em] font-semibold">
        <span>Total</span>
        <span>{formatMoney(order.grandTotal, business.currencySymbol)}</span>
      </div>
      <div className="my-2 border-t-2 border-slate-900" />

      {template.showPaymentDetails && order.payments.length > 0 && (
        <div className="space-y-0.5 text-[0.92em]">
          {order.payments.map((p) => (
            <div key={p.id} className="flex justify-between">
              <span>{PAYMENT_METHOD_LABELS[p.method]}</span>
              <span>{formatMoney(p.amount, business.currencySymbol)}</span>
            </div>
          ))}
          {order.changeDue > 0 && (
            <div className="flex justify-between text-slate-700">
              <span>Change due</span>
              <span>{formatMoney(order.changeDue, business.currencySymbol)}</span>
            </div>
          )}
          {order.balanceDue > 0 && (
            <div className="flex justify-between font-semibold text-slate-900">
              <span>Balance due</span>
              <span>{formatMoney(order.balanceDue, business.currencySymbol)}</span>
            </div>
          )}
        </div>
      )}

      {template.showQrCode && qrMatrix.length > 0 && (
        <div className="mt-3 flex flex-col items-center">
          <svg
            width={84}
            height={84}
            viewBox={`0 0 ${qrMatrix.length} ${qrMatrix.length}`}
            aria-label="Invoice QR code"
          >
            {qrMatrix.map((row, r) =>
              row.map((on, c) =>
                on ? <rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#0f172a" /> : null
              )
            )}
          </svg>
          {template.qrLabel && (
            <div className="mt-1 text-[0.82em] text-slate-600">{template.qrLabel}</div>
          )}
        </div>
      )}

      {template.showBarcode && barcodeBars.length > 0 && (
        <div className="mt-3 flex flex-col items-center">
          <svg
            className="h-7 w-full max-w-[200px]"
            viewBox={`0 0 ${barcodeWidth} 28`}
            preserveAspectRatio="xMidYMid meet"
            aria-label={`Barcode ${order.invoiceNumber}`}
          >
            {barcodeBars.map((b, i) => (
              <rect key={i} x={b.x} y={0} width={b.w} height={28} fill="#0f172a" />
            ))}
          </svg>
          <div className="mt-0.5 text-[0.82em] tracking-widest text-slate-700">
            {order.invoiceNumber}
          </div>
        </div>
      )}

      {(template.returnPolicy || template.footerMessage || template.thankYouMessage) && (
        <>
          <div className="my-2.5 border-t border-dashed border-slate-400" />
          <div className="space-y-1 text-center text-[0.86em] text-slate-700">
            {template.returnPolicy && <div>{template.returnPolicy}</div>}
            {template.footerMessage && <div>{template.footerMessage}</div>}
            {template.thankYouMessage && (
              <div className="pt-0.5 font-semibold text-slate-900">{template.thankYouMessage}</div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
