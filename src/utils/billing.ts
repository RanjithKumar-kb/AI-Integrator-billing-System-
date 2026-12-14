import {
  CartItem,
  Category,
  Customer,
  DiscountType,
  Order,
  OrderItemSnapshot,
  PaymentMethod,
  PaymentRecord,
  PaymentStatus,
  Product,
} from '../types/pos';

export function generateId(prefix = 'id'): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

/** Deterministic half-up rounding to 2 decimal places */
export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatMoney(amount: number, currencySymbol = '$'): string {
  const rounded = roundMoney(amount);
  const abs = Math.abs(rounded).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return rounded < 0 ? `-${currencySymbol}${abs}` : `${currencySymbol}${abs}`;
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

export function isSameCalendarDay(aIso: string, bDate: Date): boolean {
  const a = new Date(aIso);
  return (
    a.getFullYear() === bDate.getFullYear() &&
    a.getMonth() === bDate.getMonth() &&
    a.getDate() === bDate.getDate()
  );
}

export interface ComputedTotals {
  items: OrderItemSnapshot[];
  subtotal: number;
  itemDiscountTotal: number;
  orderDiscountAmount: number;
  taxableAmount: number;
  taxTotal: number;
  taxBreakdown: Array<{ rate: number; taxable: number; tax: number }>;
  grandTotal: number;
}

/**
 * Pure deterministic invoice computation.
 * Never delegates pricing, discounts, or tax rounding to AI.
 */
export function computeCartTotals(
  cartItems: CartItem[],
  orderDiscountType: DiscountType,
  orderDiscountValue: number,
  taxInclusive: boolean
): ComputedTotals {
  const safeOrderDiscountVal = Math.max(0, Number.isFinite(orderDiscountValue) ? orderDiscountValue : 0);

  // Step 1: Gross and item-level discounts
  const preliminary = cartItems.map((item) => {
    const qty = Math.max(0, Number.isFinite(item.quantity) ? item.quantity : 0);
    const unitPrice = Math.max(0, Number.isFinite(item.unitPrice) ? item.unitPrice : 0);
    const gross = roundMoney(qty * unitPrice);
    const rawDisc = Math.max(0, Number.isFinite(item.discountValue) ? item.discountValue : 0);
    const discountAmount =
      item.discountType === 'percent'
        ? roundMoney(gross * (Math.min(100, rawDisc) / 100))
        : roundMoney(Math.min(gross, rawDisc));
    const afterItemDiscount = roundMoney(Math.max(0, gross - discountAmount));
    return { item, qty, unitPrice, gross, discountAmount, afterItemDiscount };
  });

  const subtotal = roundMoney(preliminary.reduce((sum, p) => sum + p.gross, 0));
  const itemDiscountTotal = roundMoney(preliminary.reduce((sum, p) => sum + p.discountAmount, 0));
  const netBeforeOrderDiscount = roundMoney(Math.max(0, subtotal - itemDiscountTotal));

  const orderDiscountAmount =
    orderDiscountType === 'percent'
      ? roundMoney(netBeforeOrderDiscount * (Math.min(100, safeOrderDiscountVal) / 100))
      : roundMoney(Math.min(netBeforeOrderDiscount, safeOrderDiscountVal));

  // Step 2: Allocate order discount proportionally across lines so tax breakdown matches invoice total
  let allocatedDisc = 0;
  const taxMap = new Map<number, { taxable: number; tax: number }>();

  const snapshots: OrderItemSnapshot[] = preliminary.map((p, idx) => {
    let lineOrderDisc = 0;
    if (netBeforeOrderDiscount > 0 && orderDiscountAmount > 0) {
      if (idx === preliminary.length - 1) {
        lineOrderDisc = roundMoney(orderDiscountAmount - allocatedDisc);
      } else {
        lineOrderDisc = roundMoney((p.afterItemDiscount / netBeforeOrderDiscount) * orderDiscountAmount);
        allocatedDisc = roundMoney(allocatedDisc + lineOrderDisc);
      }
    }

    const netLine = roundMoney(Math.max(0, p.afterItemDiscount - lineOrderDisc));
    const rate = Math.max(0, Number.isFinite(p.item.taxRate) ? p.item.taxRate : 0);

    let taxable = netLine;
    let taxAmount = 0;
    let lineTotal = netLine;

    if (rate > 0) {
      if (taxInclusive) {
        taxable = roundMoney(netLine / (1 + rate / 100));
        taxAmount = roundMoney(netLine - taxable);
        lineTotal = netLine;
      } else {
        taxable = netLine;
        taxAmount = roundMoney(netLine * (rate / 100));
        lineTotal = roundMoney(netLine + taxAmount);
      }
    }

    const bucket = taxMap.get(rate) ?? { taxable: 0, tax: 0 };
    bucket.taxable = roundMoney(bucket.taxable + taxable);
    bucket.tax = roundMoney(bucket.tax + taxAmount);
    taxMap.set(rate, bucket);

    return {
      id: generateId('oi'),
      productId: p.item.productId,
      productName: p.item.productName,
      categoryId: p.item.categoryId,
      sku: p.item.sku,
      unit: p.item.unit,
      unitPrice: p.unitPrice,
      purchasePrice: p.item.purchasePrice,
      quantity: p.qty,
      selectedVariants: { ...p.item.selectedVariants },
      note: p.item.note.trim(),
      discountType: p.item.discountType,
      discountValue: p.item.discountValue,
      discountAmount: p.discountAmount,
      taxRate: rate,
      taxAmount,
      lineTotal,
    };
  });

  const taxBreakdown = Array.from(taxMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([rate, vals]) => ({ rate, taxable: vals.taxable, tax: vals.tax }));

  const taxableAmount = roundMoney(taxBreakdown.reduce((sum, b) => sum + b.taxable, 0));
  const taxTotal = roundMoney(taxBreakdown.reduce((sum, b) => sum + b.tax, 0));
  const grandTotal = roundMoney(snapshots.reduce((sum, s) => sum + s.lineTotal, 0));

  return {
    items: snapshots,
    subtotal,
    itemDiscountTotal,
    orderDiscountAmount,
    taxableAmount,
    taxTotal,
    taxBreakdown,
    grandTotal,
  };
}

export function derivePaymentSummary(
  grandTotal: number,
  payments: PaymentRecord[]
): { amountPaid: number; changeDue: number; balanceDue: number; paymentStatus: PaymentStatus } {
  const confirmedNonCredit = roundMoney(
    payments
      .filter((p) => p.confirmed && p.method !== 'credit' && p.amount > 0)
      .reduce((sum, p) => sum + p.amount, 0)
  );
  const amountPaid = Math.min(grandTotal, confirmedNonCredit);
  const changeDue = roundMoney(Math.max(0, confirmedNonCredit - grandTotal));
  const balanceDue = roundMoney(Math.max(0, grandTotal - confirmedNonCredit));

  let paymentStatus: PaymentStatus = 'unpaid';
  if (grandTotal === 0 || balanceDue === 0) {
    paymentStatus = 'paid';
  } else if (confirmedNonCredit > 0) {
    paymentStatus = 'partial';
  }

  return { amountPaid, changeDue, balanceDue, paymentStatus };
}

export function formatVariantSummary(variants: Record<string, string>): string {
  const entries = Object.entries(variants).filter(([, v]) => v && v.trim() !== '');
  return entries.map(([k, v]) => `${k}: ${v}`).join(' · ');
}

export function getInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'IT';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

export function computeAnalyticsSummary(
  orders: Order[],
  products: Product[],
  categories: Category[],
  customers: Customer[],
  currencySymbol: string,
  includeProfit: boolean
) {
  const now = new Date();
  const completed = orders.filter((o) => o.status === 'completed');
  const todayOrders = completed.filter((o) => isSameCalendarDay(o.createdAt, now));

  const totalRevenue = roundMoney(completed.reduce((s, o) => s + o.grandTotal, 0));
  const todayRevenue = roundMoney(todayOrders.reduce((s, o) => s + o.grandTotal, 0));
  const totalCollected = roundMoney(completed.reduce((s, o) => s + o.amountPaid, 0));
  const cashReceived = roundMoney(
    completed.reduce(
      (s, o) =>
        s +
        o.payments
          .filter((p) => p.confirmed && p.method === 'cash')
          .reduce((ps, p) => ps + p.amount, 0) -
        o.changeDue,
      0
    )
  );
  const outstandingTotal = roundMoney(completed.reduce((s, o) => s + o.balanceDue, 0));
  const totalDiscounts = roundMoney(
    completed.reduce((s, o) => s + o.itemDiscountTotal + o.orderDiscountAmount, 0)
  );
  const totalTax = roundMoney(completed.reduce((s, o) => s + o.taxTotal, 0));
  const avgOrderValue = completed.length > 0 ? roundMoney(totalRevenue / completed.length) : 0;

  let totalCost = 0;
  const productSales = new Map<string, { name: string; qty: number; revenue: number; unit: string }>();
  const categorySales = new Map<string, { name: string; revenue: number; orders: number }>();
  const cashierSales = new Map<string, { name: string; revenue: number; orders: number }>();
  const paymentMix = new Map<PaymentMethod, number>();
  const hourCounts = new Map<number, { hour: number; orders: number; revenue: number }>();

  const catNameById = new Map(categories.map((c) => [c.id, c.name]));

  for (const order of completed) {
    const cs = cashierSales.get(order.cashierName) ?? { name: order.cashierName, revenue: 0, orders: 0 };
    cs.revenue = roundMoney(cs.revenue + order.grandTotal);
    cs.orders += 1;
    cashierSales.set(order.cashierName, cs);

    const hr = new Date(order.createdAt).getHours();
    const hb = hourCounts.get(hr) ?? { hour: hr, orders: 0, revenue: 0 };
    hb.orders += 1;
    hb.revenue = roundMoney(hb.revenue + order.grandTotal);
    hourCounts.set(hr, hb);

    for (const p of order.payments) {
      const effective = p.method === 'cash' ? Math.max(0, p.amount - order.changeDue) : p.amount;
      paymentMix.set(p.method, roundMoney((paymentMix.get(p.method) ?? 0) + effective));
    }

    const seenCats = new Set<string>();
    for (const item of order.items) {
      totalCost = roundMoney(totalCost + item.purchasePrice * item.quantity);
      const ps = productSales.get(item.productName) ?? {
        name: item.productName,
        qty: 0,
        revenue: 0,
        unit: item.unit,
      };
      ps.qty = roundMoney(ps.qty + item.quantity);
      ps.revenue = roundMoney(ps.revenue + item.lineTotal);
      productSales.set(item.productName, ps);

      const cName = catNameById.get(item.categoryId) ?? 'Uncategorized';
      const catEntry = categorySales.get(cName) ?? { name: cName, revenue: 0, orders: 0 };
      catEntry.revenue = roundMoney(catEntry.revenue + item.lineTotal);
      if (!seenCats.has(cName)) {
        catEntry.orders += 1;
        seenCats.add(cName);
      }
      categorySales.set(cName, catEntry);
    }
  }

  const netSalesExTax = roundMoney(totalRevenue - totalTax);
  const estimatedProfit = roundMoney(netSalesExTax - totalCost);

  const sortedProducts = Array.from(productSales.values()).sort((a, b) => b.revenue - a.revenue);
  const lowStockProducts = products
    .filter((p) => p.trackStock && !p.isService && p.stockQty <= p.minStockLevel)
    .map((p) => ({
      id: p.id,
      name: p.name,
      stockQty: p.stockQty,
      minStockLevel: p.minStockLevel,
      unit: p.unit,
    }));

  const slowMovingProducts = products
    .filter((p) => p.available && !productSales.has(p.name))
    .slice(0, 6)
    .map((p) => ({ name: p.name, stockQty: p.stockQty, sellingPrice: p.sellingPrice }));

  return {
    currencySymbol,
    todayRevenue,
    todayOrdersCount: todayOrders.length,
    totalRevenue,
    totalOrdersCount: completed.length,
    avgOrderValue,
    totalCollected,
    cashReceived: roundMoney(Math.max(0, cashReceived)),
    outstandingTotal,
    totalDiscounts,
    totalTax,
    ...(includeProfit ? { estimatedCostOfGoods: totalCost, estimatedProfit } : {}),
    topProducts: sortedProducts.slice(0, 8),
    slowMovingProducts,
    lowStockProducts,
    salesByCategory: Array.from(categorySales.values()).sort((a, b) => b.revenue - a.revenue),
    salesByCashier: Array.from(cashierSales.values()).sort((a, b) => b.revenue - a.revenue),
    paymentMix: Array.from(paymentMix.entries()).map(([method, amount]) => ({ method, amount })),
    peakHours: Array.from(hourCounts.values())
      .sort((a, b) => b.orders - a.orders)
      .slice(0, 4),
    customerCount: customers.length,
    topCustomers: [...customers]
      .sort((a, b) => b.totalSpent - a.totalSpent)
      .slice(0, 5)
      .map((c) => ({
        name: c.name,
        totalSpent: c.totalSpent,
        orderCount: c.orderCount,
        outstandingBalance: c.outstandingBalance,
      })),
  };
}

export function exportToCsv(filename: string, headers: string[], rows: Array<Array<string | number | boolean>>) {
  const escapeCell = (cell: string | number | boolean) => {
    const str = String(cell ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csv = [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function parseCsv(text: string): string[][] {
  const lines: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && next === '\n') i++;
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) lines.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((c) => c.length > 0)) lines.push(row);
  return lines;
}

/** Deterministic 1D barcode bar widths for receipt visual rendering */
export function buildBarcodeBars(value: string): Array<{ x: number; w: number }> {
  const input = value || '000000';
  const bars: Array<{ x: number; w: number }> = [];
  let x = 2;
  // Guard start
  bars.push({ x, w: 2 });
  x += 3;
  bars.push({ x, w: 1 });
  x += 2;
  bars.push({ x, w: 2 });
  x += 4;

  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    for (let b = 0; b < 4; b++) {
      const bit = (code >> b) & 1;
      const w = bit ? 2.4 : 1.1;
      bars.push({ x, w });
      const gap = ((code >> (b + 2)) & 1) ? 2.1 : 1.2;
      x += w + gap;
    }
  }
  // Guard end
  bars.push({ x, w: 2 });
  x += 3;
  bars.push({ x, w: 1 });
  x += 2;
  bars.push({ x, w: 2 });
  return bars;
}

/** Deterministic compact 21x21 QR-style matrix with finder patterns for thermal receipt layout preview */
export function buildQrMatrix(payload: string, size = 21): boolean[][] {
  const grid: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));

  const drawFinder = (r0: number, c0: number) => {
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 7; c++) {
        const border = r === 0 || r === 6 || c === 0 || c === 6;
        const inner = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        if (r0 + r < size && c0 + c < size) {
          grid[r0 + r][c0 + c] = border || inner;
        }
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  let hash = 2166136261;
  for (let i = 0; i < payload.length; i++) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  const inFinder = (r: number, c: number) =>
    (r < 8 && c < 8) || (r < 8 && c >= size - 8) || (r >= size - 8 && c < 8);

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (inFinder(r, c)) continue;
      if (r === 6 || c === 6) {
        grid[r][c] = (r + c) % 2 === 0;
        continue;
      }
      hash ^= (r * 31 + c * 17) & 0xff;
      hash = Math.imul(hash, 16777619);
      grid[r][c] = ((hash >>> 13) & 1) === 1;
    }
  }
  return grid;
}
