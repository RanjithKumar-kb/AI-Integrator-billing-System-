import {
  Business,
  Order,
  PAYMENT_METHOD_LABELS,
  PrinterCommandMode,
  PrinterDevice,
  ReceiptTemplate,
} from '../types/pos';
import {
  buildBarcodeBars,
  buildQrMatrix,
  formatDateTime,
  formatMoney,
  formatVariantSummary,
} from '../utils/billing';

export interface PrinterPrintResult {
  ok: boolean;
  byteLength: number;
  error?: string;
}

export interface PrinterDiscoveryOptions {
  extraServiceUuid?: string;
}

export interface PrinterDiscoveryResult {
  ok: boolean;
  name?: string;
  address?: string;
  detectedCommandMode?: PrinterCommandMode;
  detectedPaperWidth?: 58 | 80;
  detectedMtuChunkSize?: 20 | 60 | 100 | 180;
  detectedNote?: string;
  error?: string;
}

export interface PrinterAdapter {
  readonly protocol: PrinterDevice['protocol'];
  readonly label: string;
  isSupported(): boolean;
  discover(options?: PrinterDiscoveryOptions): Promise<PrinterDiscoveryResult>;
  print(
    device: PrinterDevice,
    order: Order,
    business: Business,
    template: ReceiptTemplate
  ): Promise<PrinterPrintResult>;
}

const ESC = 0x1b;
const GS = 0x1d;

function padRow(left: string, right: string, width: number): string {
  const cleanLeft = left.replace(/\s+/g, ' ').trim();
  const cleanRight = right.replace(/\s+/g, ' ').trim();
  const space = width - cleanLeft.length - cleanRight.length;
  if (space >= 1) return cleanLeft + ' '.repeat(space) + cleanRight;
  const maxLeft = Math.max(4, width - cleanRight.length - 1);
  return cleanLeft.slice(0, maxLeft) + ' ' + cleanRight;
}

function centerLine(text: string, width: number): string {
  const trimmed = text.trim();
  if (trimmed.length >= width) return trimmed.slice(0, width);
  const pad = Math.floor((width - trimmed.length) / 2);
  return ' '.repeat(pad) + trimmed;
}

export function resolveQrPayload(
  template: ReceiptTemplate,
  order: Order,
  business: Business
): string {
  return (template.qrPayloadTemplate || 'INV:{{invoice}}|TOTAL:{{total}}|STORE:{{store}}')
    .replaceAll('{{invoice}}', order.invoiceNumber)
    .replaceAll('{{total}}', order.grandTotal.toFixed(2))
    .replaceAll('{{store}}', business.name)
    .replaceAll('{{date}}', order.createdAt.slice(0, 10));
}

/** Builds clean plain-text lines matching 58mm (32 cols) or 80mm (48 cols) thermal paper */
export function buildThermalTextLines(
  order: Order,
  business: Business,
  template: ReceiptTemplate
): string[] {
  const cols = template.paperWidth === 58 ? 32 : 48;
  const hr = '-'.repeat(cols);
  const dbl = '='.repeat(cols);
  const lines: string[] = [];

  const align = (s: string) =>
    template.headerAlignment === 'center'
      ? centerLine(s, cols)
      : template.headerAlignment === 'right'
        ? s.trim().padStart(cols, ' ')
        : s.trim();

  lines.push(align(business.name.toUpperCase()));
  if (template.showAddress && business.address) lines.push(align(business.address));
  if (template.showPhone && business.phone) lines.push(align(`Tel: ${business.phone}`));
  if (template.showGstin && business.gstin) lines.push(align(`Tax ID: ${business.gstin}`));
  lines.push(hr);

  if (template.showInvoiceNumber) {
    lines.push(padRow(`Inv: ${order.invoiceNumber}`, order.orderMode, cols));
  }
  if (template.showDateTime) {
    lines.push(formatDateTime(order.createdAt).slice(0, cols));
  }
  if (template.showCashier) {
    lines.push(`Cashier: ${order.cashierName}`.slice(0, cols));
  }
  if (template.showCustomer && order.customerSnapshot) {
    lines.push(
      `Customer: ${order.customerSnapshot.name}${order.customerSnapshot.phone ? ` (${order.customerSnapshot.phone})` : ''}`.slice(
        0,
        cols
      )
    );
  }
  if (template.showOrderFields) {
    for (const [k, v] of Object.entries(order.orderFieldValues)) {
      if (v === '' || v === false || v === undefined) continue;
      lines.push(`${k}: ${v === true ? 'Yes' : v}`.slice(0, cols));
    }
  }

  lines.push(hr);
  lines.push(padRow('Item', 'Amount', cols));
  lines.push(hr);

  for (const item of order.items) {
    lines.push(padRow(item.productName, formatMoney(item.lineTotal, business.currencySymbol), cols));
    const qtyDetail = `  ${item.quantity} ${item.unit} x ${formatMoney(item.unitPrice, business.currencySymbol)}`;
    lines.push(qtyDetail.slice(0, cols));
    const vText = formatVariantSummary(item.selectedVariants);
    if (vText) lines.push(`  ${vText}`.slice(0, cols));
    if (template.showSku && item.sku) lines.push(`  SKU: ${item.sku}`.slice(0, cols));
    if (template.showItemDiscount && item.discountAmount > 0) {
      lines.push(`  Disc: -${formatMoney(item.discountAmount, business.currencySymbol)}`);
    }
    if (item.note) lines.push(`  Note: ${item.note}`.slice(0, cols));
  }

  lines.push(hr);
  lines.push(padRow('Subtotal', formatMoney(order.subtotal, business.currencySymbol), cols));
  const totalDisc = order.itemDiscountTotal + order.orderDiscountAmount;
  if (totalDisc > 0) {
    lines.push(padRow('Discounts', `-${formatMoney(totalDisc, business.currencySymbol)}`, cols));
  }
  if (template.showTaxBreakdown && order.taxTotal > 0) {
    lines.push(
      padRow(
        `${business.taxName}${order.taxInclusive ? ' (incl.)' : ''}`,
        formatMoney(order.taxTotal, business.currencySymbol),
        cols
      )
    );
  }
  lines.push(dbl);
  lines.push(padRow('TOTAL', formatMoney(order.grandTotal, business.currencySymbol), cols));
  lines.push(dbl);

  if (template.showPaymentDetails && order.payments.length > 0) {
    for (const p of order.payments) {
      lines.push(
        padRow(
          PAYMENT_METHOD_LABELS[p.method],
          formatMoney(p.amount, business.currencySymbol),
          cols
        )
      );
    }
    if (order.changeDue > 0) {
      lines.push(padRow('Change', formatMoney(order.changeDue, business.currencySymbol), cols));
    }
    if (order.balanceDue > 0) {
      lines.push(padRow('Balance due', formatMoney(order.balanceDue, business.currencySymbol), cols));
    }
  }

  if (template.returnPolicy || template.footerMessage || template.thankYouMessage) {
    lines.push(hr);
    if (template.returnPolicy) lines.push(centerLine(template.returnPolicy, cols));
    if (template.footerMessage) lines.push(centerLine(template.footerMessage, cols));
    if (template.thankYouMessage) lines.push(centerLine(template.thankYouMessage, cols));
  }

  return lines;
}

export const COMMAND_MODE_LABELS: Record<PrinterCommandMode, string> = {
  budget_escpos: 'Budget 58mm ESC/POS (Under ₹700 / Safe Mode)',
  pocket_cat_ble: 'Pocket / Cat Mini BLE (MX06 / GB01 / GT01)',
  standard_escpos: 'Standard ESC/POS (58mm / 80mm)',
  advanced_escpos: 'Advanced POS (Auto-Cut + Native QR + Drawer)',
  raster_escpos: 'Universal Raster Image (GS v 0 · Prints ₹ & Logos)',
};

export interface EscPosBuildOptions {
  commandMode?: PrinterCommandMode;
  cutPaper?: boolean;
  openDrawer?: boolean;
}

/** Converts Unicode symbols like ₹, —, × into safe ASCII for budget ROM printers */
function sanitizeForBudgetPrinter(text: string): string {
  return text
    .replaceAll('₹', 'Rs.')
    .replaceAll('€', 'EUR ')
    .replaceAll('£', 'GBP ')
    .replaceAll('¥', 'JPY ')
    .replaceAll('×', 'x')
    .replaceAll('—', '-')
    .replaceAll('–', '-')
    .replaceAll('•', '*')
    .replaceAll('·', '-')
    .replaceAll('“', '"')
    .replaceAll('”', '"')
    .replaceAll('’', "'")
    .replaceAll('‘', "'")
    .replace(/[^\x20-\x7E\n]/g, '?');
}

/** Encodes receipt into raw ESC/POS binary byte buffer for compatible thermal printers */
export function buildEscPosBuffer(
  order: Order,
  business: Business,
  template: ReceiptTemplate,
  encoding: PrinterDevice['encoding'] = 'UTF-8',
  options?: EscPosBuildOptions
): Uint8Array {
  const mode: PrinterCommandMode = options?.commandMode ?? 'standard_escpos';
  const useBudgetSafeText = mode === 'budget_escpos' || encoding !== 'UTF-8';
  const bytes: number[] = [];
  const push = (...vals: number[]) => bytes.push(...vals);
  const encoder = new TextEncoder();

  const encodeText = (text: string) => {
    const normalized = useBudgetSafeText ? sanitizeForBudgetPrinter(text) : text;
    const encoded = encoder.encode(normalized);
    encoded.forEach((b) => bytes.push(b));
  };

  // Initialize printer
  push(ESC, 0x40);
  // Align left for pre-padded thermal lines
  push(ESC, 0x61, 0x00);

  const lines = buildThermalTextLines(order, business, template);
  lines.forEach((line, idx) => {
    if (idx === 0 && template.boldHeader) {
      push(ESC, 0x45, 0x01);
      encodeText(`${line}\n`);
      push(ESC, 0x45, 0x00);
    } else if (line.startsWith('TOTAL')) {
      push(ESC, 0x45, 0x01);
      encodeText(`${line}\n`);
      push(ESC, 0x45, 0x00);
    } else {
      encodeText(`${line}\n`);
    }
  });

  // Native ESC/POS QR command (Model 2) — skipped on budget printers that lack QR firmware
  if (template.showQrCode && mode !== 'budget_escpos') {
    const qrPayloadRaw = resolveQrPayload(template, order, business);
    const payload = encoder.encode(
      useBudgetSafeText ? sanitizeForBudgetPrinter(qrPayloadRaw) : qrPayloadRaw
    );
    const storeLen = payload.length + 3;
    const pL = storeLen & 0xff;
    const pH = (storeLen >> 8) & 0xff;
    push(ESC, 0x61, 0x01);
    push(GS, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00);
    push(GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, 0x05);
    push(GS, 0x28, 0x6b, pL, pH, 0x31, 0x50, 0x30, ...Array.from(payload));
    push(GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30);
    encodeText('\n');
    push(ESC, 0x61, 0x00);
  }

  // Feed paper cleanly
  push(ESC, 0x64, mode === 'budget_escpos' ? 0x03 : 0x04);

  // Only send auto-cutter command when enabled & not in budget tear-bar mode
  const shouldCut =
    options?.cutPaper !== undefined ? options.cutPaper : mode === 'advanced_escpos';
  if (shouldCut && mode !== 'budget_escpos') {
    push(GS, 0x56, 0x41, 0x10);
  }

  // Optional cash drawer kick (Pin 2) for commercial POS printers
  if (options?.openDrawer && mode === 'advanced_escpos') {
    push(ESC, 0x70, 0x00, 0x19, 0xfa);
  }

  return new Uint8Array(bytes);
}

function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  if (typeof Image === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    if (!src.startsWith('data:') && !src.startsWith('blob:')) {
      img.crossOrigin = 'anonymous';
    }
    const timer = setTimeout(() => resolve(null), 1200);
    img.onload = () => {
      clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.trim().split(/\s+/);
  if (!words[0]) return [''];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i++) {
    const next = `${current} ${words[i]}`;
    if (ctx.measureText(next).width <= maxWidth) {
      current = next;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

/**
 * Renders the receipt onto a crisp high-contrast monochrome HTML5 Canvas
 * at 384px (58mm) or 576px (80mm) width for universal raster printing & mobile image sharing.
 */
export async function renderReceiptToCanvas(
  order: Order,
  business: Business,
  template: ReceiptTemplate
): Promise<HTMLCanvasElement> {
  const width = template.paperWidth === 58 ? 384 : 576;
  const padX = template.paperWidth === 58 ? 12 : 18;
  const contentW = width - padX * 2;
  const scale = template.paperWidth === 58 ? 1 : 1.18;
  const baseFontSize = Math.round(
    (template.fontSize === 'sm' ? 18 : template.fontSize === 'lg' ? 23 : 20) * scale
  );
  const smallFontSize = Math.max(15, baseFontSize - 3);
  const titleFontSize = Math.round(baseFontSize * 1.28);
  const lineH = Math.round(baseFontSize * 1.32);
  const smallLineH = Math.round(smallFontSize * 1.28);
  const totalDisc = order.itemDiscountTotal + order.orderDiscountAmount;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = 100;
  const measureCtx = canvas.getContext('2d');
  if (!measureCtx) return canvas;

  const logoImg =
    template.logoPlacement === 'top' && business.logoDataUrl
      ? await loadImageElement(business.logoDataUrl)
      : null;

  const drawPass = (ctx: CanvasRenderingContext2D, paint: boolean): number => {
    let y = 16;

    const setFont = (size: number, bold = false) => {
      ctx.font = `${bold ? '700' : '500'} ${size}px "DM Sans", system-ui, -apple-system, sans-serif`;
      ctx.fillStyle = '#000000';
      ctx.textBaseline = 'top';
    };

    const drawAligned = (text: string, size: number, bold: boolean, lh: number) => {
      setFont(size, bold);
      const wrapped = wrapCanvasText(ctx, text, contentW);
      for (const line of wrapped) {
        if (paint) {
          const metrics = ctx.measureText(line);
          let x = padX;
          if (template.headerAlignment === 'center') {
            x = Math.max(padX, (width - metrics.width) / 2);
          } else if (template.headerAlignment === 'right') {
            x = Math.max(padX, width - padX - metrics.width);
          }
          ctx.fillText(line, x, y);
        }
        y += lh;
      }
    };

    const drawRow = (left: string, right: string, size: number, bold: boolean, lh: number) => {
      setFont(size, bold);
      const rightW = ctx.measureText(right).width;
      const maxLeftW = Math.max(80, contentW - rightW - 12);
      const leftLines = wrapCanvasText(ctx, left, maxLeftW);
      leftLines.forEach((line, idx) => {
        if (paint) {
          ctx.fillText(line, padX, y);
          if (idx === 0) {
            ctx.fillText(right, width - padX - rightW, y);
          }
        }
        y += lh;
      });
    };

    const drawHr = (thick = false) => {
      y += 6;
      if (paint) {
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = thick ? 3 : 2;
        if (!thick) ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(padX, y);
        ctx.lineTo(width - padX, y);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      y += 10;
    };

    if (logoImg) {
      const maxLogoH = 64;
      const maxLogoW = contentW * 0.65;
      const ratio = Math.min(maxLogoW / logoImg.width, maxLogoH / logoImg.height, 1);
      const lw = Math.round(logoImg.width * ratio);
      const lh = Math.round(logoImg.height * ratio);
      if (paint) {
        try {
          ctx.drawImage(logoImg, Math.round((width - lw) / 2), y, lw, lh);
        } catch {
          // Ignore tainted/unreadable external logo image
        }
      }
      y += lh + 10;
    }

    drawAligned(business.name, titleFontSize, template.boldHeader, Math.round(titleFontSize * 1.25));
    if (template.showAddress && business.address) {
      drawAligned(business.address, smallFontSize, false, smallLineH);
    }
    if (template.showPhone && business.phone) {
      drawAligned(`Tel: ${business.phone}`, smallFontSize, false, smallLineH);
    }
    if (template.showGstin && business.gstin) {
      drawAligned(`Tax ID: ${business.gstin}`, smallFontSize, false, smallLineH);
    }

    drawHr(false);

    if (template.showInvoiceNumber) {
      drawRow(`Inv: ${order.invoiceNumber}`, order.orderMode, smallFontSize, true, smallLineH);
    }
    if (template.showDateTime) {
      drawRow(formatDateTime(order.createdAt), '', smallFontSize, false, smallLineH);
    }
    if (template.showCashier) {
      drawRow(`Cashier: ${order.cashierName}`, '', smallFontSize, false, smallLineH);
    }
    if (template.showCustomer && order.customerSnapshot) {
      drawRow(
        `Customer: ${order.customerSnapshot.name}${
          order.customerSnapshot.phone ? ` (${order.customerSnapshot.phone})` : ''
        }`,
        '',
        smallFontSize,
        false,
        smallLineH
      );
    }
    if (template.showOrderFields) {
      for (const [k, v] of Object.entries(order.orderFieldValues)) {
        if (v === '' || v === false || v === undefined) continue;
        drawRow(`${k}:`, v === true ? 'Yes' : String(v), smallFontSize, false, smallLineH);
      }
    }

    drawHr(false);
    drawRow('ITEM', 'AMOUNT', smallFontSize, true, smallLineH);
    drawHr(false);

    for (const item of order.items) {
      drawRow(
        item.productName,
        formatMoney(item.lineTotal, business.currencySymbol),
        baseFontSize,
        true,
        lineH
      );
      drawRow(
        `  ${item.quantity} ${item.unit} x ${formatMoney(item.unitPrice, business.currencySymbol)}`,
        '',
        smallFontSize,
        false,
        smallLineH
      );
      const variants = formatVariantSummary(item.selectedVariants);
      if (variants) drawRow(`  ${variants}`, '', smallFontSize, false, smallLineH);
      if (template.showSku && item.sku) {
        drawRow(`  SKU: ${item.sku}`, '', smallFontSize, false, smallLineH);
      }
      if (template.showItemDiscount && item.discountAmount > 0) {
        drawRow(
          `  Discount: -${formatMoney(item.discountAmount, business.currencySymbol)}`,
          '',
          smallFontSize,
          false,
          smallLineH
        );
      }
      if (item.note) {
        drawRow(`  Note: ${item.note}`, '', smallFontSize, false, smallLineH);
      }
      y += 4;
    }

    drawHr(false);
    drawRow('Subtotal', formatMoney(order.subtotal, business.currencySymbol), smallFontSize, false, smallLineH);
    if (totalDisc > 0) {
      drawRow(
        'Discounts',
        `-${formatMoney(totalDisc, business.currencySymbol)}`,
        smallFontSize,
        false,
        smallLineH
      );
    }
    if (template.showTaxBreakdown && order.taxTotal > 0) {
      drawRow(
        `${business.taxName}${order.taxInclusive ? ' (incl.)' : ''}`,
        formatMoney(order.taxTotal, business.currencySymbol),
        smallFontSize,
        false,
        smallLineH
      );
    }

    drawHr(true);
    drawRow(
      'TOTAL',
      formatMoney(order.grandTotal, business.currencySymbol),
      Math.round(baseFontSize * 1.18),
      true,
      Math.round(lineH * 1.2)
    );
    drawHr(true);

    if (template.showPaymentDetails && order.payments.length > 0) {
      for (const p of order.payments) {
        drawRow(
          PAYMENT_METHOD_LABELS[p.method],
          formatMoney(p.amount, business.currencySymbol),
          smallFontSize,
          false,
          smallLineH
        );
      }
      if (order.changeDue > 0) {
        drawRow('Change due', formatMoney(order.changeDue, business.currencySymbol), smallFontSize, false, smallLineH);
      }
      if (order.balanceDue > 0) {
        drawRow('Balance due', formatMoney(order.balanceDue, business.currencySymbol), smallFontSize, true, smallLineH);
      }
    }

    if (template.showQrCode) {
      const matrix = buildQrMatrix(resolveQrPayload(template, order, business));
      const cell = template.paperWidth === 58 ? 4 : 5;
      const qrDim = matrix.length * cell;
      y += 10;
      if (paint) {
        const startX = Math.round((width - qrDim) / 2);
        ctx.fillStyle = '#000000';
        matrix.forEach((row, r) =>
          row.forEach((on, c) => {
            if (on) ctx.fillRect(startX + c * cell, y + r * cell, cell, cell);
          })
        );
      }
      y += qrDim + 6;
      if (template.qrLabel) {
        setFont(smallFontSize - 2, false);
        const lblW = ctx.measureText(template.qrLabel).width;
        if (paint) ctx.fillText(template.qrLabel, Math.max(padX, (width - lblW) / 2), y);
        y += smallLineH;
      }
    }

    if (template.showBarcode) {
      const bars = buildBarcodeBars(order.invoiceNumber);
      const last = bars[bars.length - 1];
      const rawW = last ? last.x + last.w + 2 : 120;
      const barScale = Math.min(2.2, contentW / rawW);
      const totalBarW = Math.round(rawW * barScale);
      const barH = 44;
      y += 8;
      if (paint) {
        const startX = Math.round((width - totalBarW) / 2);
        ctx.fillStyle = '#000000';
        bars.forEach((b) => {
          ctx.fillRect(
            startX + Math.round(b.x * barScale),
            y,
            Math.max(1, Math.round(b.w * barScale)),
            barH
          );
        });
      }
      y += barH + 4;
      setFont(smallFontSize - 2, false);
      const invW = ctx.measureText(order.invoiceNumber).width;
      if (paint) ctx.fillText(order.invoiceNumber, Math.max(padX, (width - invW) / 2), y);
      y += smallLineH;
    }

    if (template.returnPolicy || template.footerMessage || template.thankYouMessage) {
      drawHr(false);
      const drawFooterCenter = (text: string, bold: boolean) => {
        setFont(smallFontSize, bold);
        for (const line of wrapCanvasText(ctx, text, contentW)) {
          if (paint) {
            const w = ctx.measureText(line).width;
            ctx.fillText(line, Math.max(padX, (width - w) / 2), y);
          }
          y += smallLineH;
        }
      };
      if (template.returnPolicy) drawFooterCenter(template.returnPolicy, false);
      if (template.footerMessage) drawFooterCenter(template.footerMessage, false);
      if (template.thankYouMessage) drawFooterCenter(template.thankYouMessage, true);
    }

    return y + 24;
  };

  const totalHeight = Math.min(4096, Math.max(200, drawPass(measureCtx, false)));
  canvas.height = totalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, totalHeight);
  drawPass(ctx, true);
  return canvas;
}

/** Converts a rendered receipt canvas into ESC/POS GS v 0 raster bit-image bytes */
export function buildRasterEscPosBuffer(
  canvas: HTMLCanvasElement,
  options?: { cutPaper?: boolean; openDrawer?: boolean; density?: PrinterDevice['density'] }
): Uint8Array {
  const ctx = canvas.getContext('2d');
  if (!ctx) return new Uint8Array([ESC, 0x40]);

  const width = canvas.width;
  const height = canvas.height;
  const bytesPerRow = Math.ceil(width / 8);
  const threshold = options?.density === 'dark' ? 195 : options?.density === 'light' ? 125 : 165;
  const imgData = ctx.getImageData(0, 0, width, height).data;

  const bytes: number[] = [ESC, 0x40];
  const xL = bytesPerRow & 0xff;
  const xH = (bytesPerRow >> 8) & 0xff;
  const bandHeight = 200;

  for (let startY = 0; startY < height; startY += bandHeight) {
    const rows = Math.min(bandHeight, height - startY);
    const yL = rows & 0xff;
    const yH = (rows >> 8) & 0xff;
    bytes.push(GS, 0x76, 0x30, 0x00, xL, xH, yL, yH);

    for (let y = startY; y < startY + rows; y++) {
      for (let bx = 0; bx < bytesPerRow; bx++) {
        let byte = 0;
        for (let bit = 0; bit < 8; bit++) {
          const x = bx * 8 + bit;
          if (x < width) {
            const idx = (y * width + x) * 4;
            const lum = imgData[idx] * 0.299 + imgData[idx + 1] * 0.587 + imgData[idx + 2] * 0.114;
            if (lum < threshold) {
              byte |= 0x80 >> bit;
            }
          }
        }
        bytes.push(byte);
      }
    }
  }

  bytes.push(ESC, 0x64, 0x04);
  if (options?.cutPaper) {
    bytes.push(GS, 0x56, 0x41, 0x10);
  }
  if (options?.openDrawer) {
    bytes.push(ESC, 0x70, 0x00, 0x19, 0xfa);
  }
  return new Uint8Array(bytes);
}

const CAT_CRC8_TABLE = [
  0x00, 0x07, 0x0e, 0x09, 0x1c, 0x1b, 0x12, 0x15, 0x38, 0x3f, 0x36, 0x31, 0x24, 0x23, 0x2a, 0x2d,
  0x70, 0x77, 0x7e, 0x79, 0x6c, 0x6b, 0x62, 0x65, 0x48, 0x4f, 0x46, 0x41, 0x54, 0x53, 0x5a, 0x5d,
  0xe0, 0xe7, 0xee, 0xe9, 0xfc, 0xfb, 0xf2, 0xf5, 0xd8, 0xdf, 0xd6, 0xd1, 0xc4, 0xc3, 0xca, 0xcd,
  0x90, 0x97, 0x9e, 0x99, 0x8c, 0x8b, 0x82, 0x85, 0xa8, 0xaf, 0xa6, 0xa1, 0xb4, 0xb3, 0xba, 0xbd,
  0xc7, 0xc0, 0xc9, 0xce, 0xdb, 0xdc, 0xd5, 0xd2, 0xff, 0xf8, 0xf1, 0xf6, 0xe3, 0xe4, 0xed, 0xea,
  0xb7, 0xb0, 0xb9, 0xbe, 0xab, 0xac, 0xa5, 0xa2, 0x8f, 0x88, 0x81, 0x86, 0x93, 0x94, 0x9d, 0x9a,
  0x27, 0x20, 0x29, 0x2e, 0x3b, 0x3c, 0x35, 0x32, 0x1f, 0x18, 0x11, 0x16, 0x03, 0x04, 0x0d, 0x0a,
  0x57, 0x50, 0x59, 0x5e, 0x4b, 0x4c, 0x45, 0x42, 0x6f, 0x68, 0x61, 0x66, 0x73, 0x74, 0x7d, 0x7a,
  0x89, 0x8e, 0x87, 0x80, 0x95, 0x92, 0x9b, 0x9c, 0xb1, 0xb6, 0xbf, 0xb8, 0xad, 0xaa, 0xa3, 0xa4,
  0xf9, 0xfe, 0xf7, 0xf0, 0xe5, 0xe2, 0xeb, 0xec, 0xc1, 0xc6, 0xcf, 0xc8, 0xdd, 0xda, 0xd3, 0xd4,
  0x69, 0x6e, 0x67, 0x60, 0x75, 0x72, 0x7b, 0x7c, 0x51, 0x56, 0x5f, 0x58, 0x4d, 0x4a, 0x43, 0x44,
  0x19, 0x1e, 0x17, 0x10, 0x05, 0x02, 0x0b, 0x0c, 0x21, 0x26, 0x2f, 0x28, 0x3d, 0x3a, 0x33, 0x34,
  0x4e, 0x49, 0x40, 0x47, 0x52, 0x55, 0x5c, 0x5b, 0x76, 0x71, 0x78, 0x7f, 0x6a, 0x6d, 0x64, 0x63,
  0x3e, 0x39, 0x30, 0x37, 0x22, 0x25, 0x2c, 0x2b, 0x06, 0x01, 0x08, 0x0f, 0x1a, 0x1d, 0x14, 0x13,
  0xae, 0xa9, 0xa0, 0xa7, 0xb2, 0xb5, 0xbc, 0xbb, 0x96, 0x91, 0x98, 0x9f, 0x8a, 0x8d, 0x84, 0x83,
  0xde, 0xd9, 0xd0, 0xd7, 0xc2, 0xc5, 0xcc, 0xcb, 0xe6, 0xe1, 0xe8, 0xef, 0xfa, 0xfd, 0xf4, 0xf3,
];

function catPacket(cmd: number, payload: number[]): number[] {
  let crc = 0;
  for (const b of payload) {
    crc = CAT_CRC8_TABLE[(crc ^ b) & 0xff];
  }
  return [
    0x51,
    0x78,
    cmd,
    0x00,
    payload.length & 0xff,
    (payload.length >> 8) & 0xff,
    ...payload,
    crc,
    0xff,
  ];
}

/** Builds packet stream for budget pocket/cat BLE thermal printers (MX06/MX09/MX10/GB01/GT01) */
export function buildPocketCatBleBuffer(
  canvas: HTMLCanvasElement,
  density: PrinterDevice['density'] = 'normal'
): Uint8Array {
  const ctx = canvas.getContext('2d');
  if (!ctx) return new Uint8Array([]);
  const width = Math.min(384, canvas.width);
  const height = canvas.height;
  const imgData = ctx.getImageData(0, 0, canvas.width, height).data;
  const threshold = density === 'dark' ? 195 : density === 'light' ? 125 : 165;
  const energy = density === 'dark' ? [0x00, 0x50] : density === 'light' ? [0x00, 0x22] : [0x00, 0x38];

  const out: number[] = [];
  // Quality/speed, thermal energy, lattice start, drawing mode (image)
  out.push(...catPacket(0xbd, [0x23]));
  out.push(...catPacket(0xaf, energy));
  out.push(...catPacket(0xa6, [0xaa, 0x55, 0x17, 0x38, 0x44, 0x5f, 0x5f, 0x5f, 0x44, 0x38, 0x2c]));
  out.push(...catPacket(0xbe, [0x00]));
  out.push(...catPacket(0xa1, [0x14, 0x00]));

  for (let y = 0; y < height; y++) {
    const rowBytes = new Array<number>(48).fill(0);
    for (let x = 0; x < width; x++) {
      const idx = (y * canvas.width + x) * 4;
      const lum = imgData[idx] * 0.299 + imgData[idx + 1] * 0.587 + imgData[idx + 2] * 0.114;
      if (lum < threshold) {
        rowBytes[x >> 3] |= 1 << (x & 7);
      }
    }
    out.push(...catPacket(0xa2, rowBytes));
  }

  // Feed out receipt past tear bar & end lattice
  out.push(...catPacket(0xa1, [0x58, 0x00]));
  out.push(...catPacket(0xa6, [0xaa, 0x55, 0x17, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x17]));
  return new Uint8Array(out);
}

/** Builds the exact binary print buffer matching the printer's commandMode */
export async function buildPrinterPayloadBuffer(
  device: PrinterDevice,
  order: Order,
  business: Business,
  template: ReceiptTemplate
): Promise<Uint8Array> {
  const mode: PrinterCommandMode = device.commandMode ?? 'budget_escpos';
  if (mode === 'pocket_cat_ble') {
    const canvas = await renderReceiptToCanvas(order, business, {
      ...template,
      paperWidth: 58,
    });
    return buildPocketCatBleBuffer(canvas, device.density);
  }
  if (mode === 'raster_escpos') {
    const canvas = await renderReceiptToCanvas(order, business, template);
    return buildRasterEscPosBuffer(canvas, {
      cutPaper: device.cutPaper,
      openDrawer: device.openDrawer,
      density: device.density,
    });
  }
  return buildEscPosBuffer(order, business, template, device.encoding, {
    commandMode: mode,
    cutPaper: device.cutPaper,
    openDrawer: device.openDrawer,
  });
}

function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function buildPrintableReceiptHtml(
  order: Order,
  business: Business,
  template: ReceiptTemplate
): string {
  const widthMm = template.paperWidth === 58 ? 58 : 80;
  const fontPx = template.fontSize === 'sm' ? 10 : template.fontSize === 'lg' ? 13 : 11;
  const totalDisc = order.itemDiscountTotal + order.orderDiscountAmount;

  const qrSvg = template.showQrCode
    ? (() => {
        const matrix = buildQrMatrix(resolveQrPayload(template, order, business));
        const cell = 3;
        const dim = matrix.length * cell;
        const rects: string[] = [];
        matrix.forEach((row, r) =>
          row.forEach((on, c) => {
            if (on) rects.push(`<rect x="${c * cell}" y="${r * cell}" width="${cell}" height="${cell}" fill="#000" />`);
          })
        );
        return `<div style="text-align:center;margin-top:8px;">
          <svg width="${dim}" height="${dim}" viewBox="0 0 ${dim} ${dim}" xmlns="http://www.w3.org/2000/svg">${rects.join('')}</svg>
          ${template.qrLabel ? `<div style="font-size:9px;margin-top:2px;">${escapeHtml(template.qrLabel)}</div>` : ''}
        </div>`;
      })()
    : '';

  const barcodeSvg = template.showBarcode
    ? (() => {
        const bars = buildBarcodeBars(order.invoiceNumber);
        const last = bars[bars.length - 1];
        const width = last ? Math.ceil(last.x + last.w + 2) : 120;
        const rects = bars
          .map((b) => `<rect x="${b.x}" y="0" width="${b.w}" height="28" fill="#000" />`)
          .join('');
        return `<div style="text-align:center;margin-top:8px;">
          <svg width="100%" height="28" viewBox="0 0 ${width} 28" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg">${rects}</svg>
          <div style="font-size:9px;letter-spacing:1px;">${escapeHtml(order.invoiceNumber)}</div>
        </div>`;
      })()
    : '';

  const orderFieldRows = template.showOrderFields
    ? Object.entries(order.orderFieldValues)
        .filter(([, v]) => v !== '' && v !== false && v !== undefined)
        .map(
          ([k, v]) =>
            `<div class="row"><span>${escapeHtml(k)}</span><span>${escapeHtml(v === true ? 'Yes' : String(v))}</span></div>`
        )
        .join('')
    : '';

  const itemRows = order.items
    .map((item) => {
      const variants = formatVariantSummary(item.selectedVariants);
      return `<div style="margin:4px 0;">
        <div class="row"><strong>${escapeHtml(item.productName)}</strong><span>${escapeHtml(
        formatMoney(item.lineTotal, business.currencySymbol)
      )}</span></div>
        <div class="muted">${item.quantity} ${escapeHtml(item.unit)} &times; ${escapeHtml(
        formatMoney(item.unitPrice, business.currencySymbol)
      )}</div>
        ${variants ? `<div class="muted">${escapeHtml(variants)}</div>` : ''}
        ${template.showSku && item.sku ? `<div class="muted">SKU: ${escapeHtml(item.sku)}</div>` : ''}
        ${
          template.showItemDiscount && item.discountAmount > 0
            ? `<div class="muted">Discount: -${escapeHtml(formatMoney(item.discountAmount, business.currencySymbol))}</div>`
            : ''
        }
        ${item.note ? `<div class="muted">Note: ${escapeHtml(item.note)}</div>` : ''}
      </div>`;
    })
    .join('');

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Receipt ${escapeHtml(order.invoiceNumber)}</title>
  <style>
    @page { size: ${widthMm}mm auto; margin: 2mm; }
    body {
      font-family: 'Courier New', Courier, monospace;
      width: ${widthMm - 4}mm;
      margin: 0 auto;
      padding: 6px 2px;
      color: #000;
      font-size: ${fontPx}px;
      line-height: 1.35;
    }
    .header { text-align: ${template.headerAlignment}; }
    .store { font-size: ${fontPx + 3}px; font-weight: ${template.boldHeader ? '700' : '500'}; }
    .hr { border-top: 1px dashed #000; margin: 6px 0; }
    .dbl { border-top: 2px solid #000; margin: 6px 0; }
    .row { display: flex; justify-content: space-between; gap: 8px; }
    .total { font-size: ${fontPx + 2}px; font-weight: 700; }
    .muted { font-size: ${Math.max(8, fontPx - 1)}px; color: #222; }
    .footer { text-align: center; margin-top: 6px; font-size: ${Math.max(8, fontPx - 1)}px; }
  </style>
</head>
<body>
  <div class="header">
    ${
      template.logoPlacement === 'top' && business.logoDataUrl
        ? `<img src="${business.logoDataUrl}" alt="" style="max-height:36px;max-width:70%;margin:0 auto 4px;display:block;object-fit:contain;" />`
        : ''
    }
    <div class="store">${escapeHtml(business.name)}</div>
    ${template.showAddress && business.address ? `<div>${escapeHtml(business.address)}</div>` : ''}
    ${template.showPhone && business.phone ? `<div>Tel: ${escapeHtml(business.phone)}</div>` : ''}
    ${template.showGstin && business.gstin ? `<div>Tax ID: ${escapeHtml(business.gstin)}</div>` : ''}
  </div>
  <div class="hr"></div>
  ${
    template.showInvoiceNumber
      ? `<div class="row"><span>Invoice: ${escapeHtml(order.invoiceNumber)}</span><span>${escapeHtml(order.orderMode)}</span></div>`
      : ''
  }
  ${template.showDateTime ? `<div class="muted">${escapeHtml(formatDateTime(order.createdAt))}</div>` : ''}
  ${template.showCashier ? `<div class="muted">Cashier: ${escapeHtml(order.cashierName)}</div>` : ''}
  ${
    template.showCustomer && order.customerSnapshot
      ? `<div class="muted">Customer: ${escapeHtml(order.customerSnapshot.name)}${
          order.customerSnapshot.phone ? ` (${escapeHtml(order.customerSnapshot.phone)})` : ''
        }</div>`
      : ''
  }
  ${orderFieldRows}
  <div class="hr"></div>
  ${itemRows}
  <div class="hr"></div>
  <div class="row"><span>Subtotal</span><span>${escapeHtml(formatMoney(order.subtotal, business.currencySymbol))}</span></div>
  ${
    totalDisc > 0
      ? `<div class="row"><span>Discounts</span><span>-${escapeHtml(formatMoney(totalDisc, business.currencySymbol))}</span></div>`
      : ''
  }
  ${
    template.showTaxBreakdown && order.taxTotal > 0
      ? `<div class="row"><span>${escapeHtml(business.taxName)}${order.taxInclusive ? ' (incl.)' : ''}</span><span>${escapeHtml(formatMoney(order.taxTotal, business.currencySymbol))}</span></div>`
      : ''
  }
  <div class="dbl"></div>
  <div class="row total"><span>TOTAL</span><span>${escapeHtml(formatMoney(order.grandTotal, business.currencySymbol))}</span></div>
  <div class="dbl"></div>
  ${
    template.showPaymentDetails
      ? order.payments
          .map(
            (p) =>
              `<div class="row"><span>${escapeHtml(PAYMENT_METHOD_LABELS[p.method])}</span><span>${escapeHtml(formatMoney(p.amount, business.currencySymbol))}</span></div>`
          )
          .join('') +
        (order.changeDue > 0
          ? `<div class="row"><span>Change due</span><span>${escapeHtml(formatMoney(order.changeDue, business.currencySymbol))}</span></div>`
          : '') +
        (order.balanceDue > 0
          ? `<div class="row"><span>Balance due</span><span>${escapeHtml(formatMoney(order.balanceDue, business.currencySymbol))}</span></div>`
          : '')
      : ''
  }
  ${qrSvg}
  ${barcodeSvg}
  <div class="hr"></div>
  <div class="footer">
    ${template.returnPolicy ? `<div>${escapeHtml(template.returnPolicy)}</div>` : ''}
    ${template.footerMessage ? `<div style="margin-top:2px;">${escapeHtml(template.footerMessage)}</div>` : ''}
    ${template.thankYouMessage ? `<div style="margin-top:4px;font-weight:700;">${escapeHtml(template.thankYouMessage)}</div>` : ''}
  </div>
</body>
</html>`;
}

// Comprehensive BLE GATT service UUIDs covering budget (<₹700) to commercial ESC/POS & pocket printers
const KNOWN_BLE_PRINTER_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb', // Standard Thermal BLE Printer Service
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2', // Star / Generic BLE Thermal UART
  '49535343-fe7d-4ae5-8fa9-9fafd205e455', // ISSC Transparent UART
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e', // Nordic UART Service (NUS)
  'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f', // Thermal Printer Serial Service
  '38eb4a80-c570-11e3-9507-0002a5d5c51b', // Gprinter / Xprinter BLE Service
  '0000ae30-0000-1000-8000-00805f9b34fb', // Cat / Pocket Mini BLE Printer (MX06/GB01/GT01)
  '0000ae3a-0000-1000-8000-00805f9b34fb', // Cat / Pocket Mini BLE Variant
  '0000af30-0000-1000-8000-00805f9b34fb', // Pocket Mini Thermal Variant
  '0000ff00-0000-1000-8000-00805f9b34fb', // Budget 58mm BLE Printer (ZJ/MTP/RPP/PT)
  '0000ff01-0000-1000-8000-00805f9b34fb', // Budget 58mm BLE Variant
  '0000ff10-0000-1000-8000-00805f9b34fb', // Budget BLE UART Variant
  '0000ff80-0000-1000-8000-00805f9b34fb', // Budget BLE Thermal Variant
  '0000fff0-0000-1000-8000-00805f9b34fb', // Generic Chinese BLE UART (FFF0)
  '0000ffe0-0000-1000-8000-00805f9b34fb', // HM-10 / Jieli / Beken BLE UART (FFE0)
  '0000ffe5-0000-1000-8000-00805f9b34fb', // BLE Write UART (FFE5)
  '0000fee7-0000-1000-8000-00805f9b34fb', // Budget BLE Module (FEE7)
  '0000fee9-0000-1000-8000-00805f9b34fb', // Budget BLE Module (FEE9)
  '0000fee0-0000-1000-8000-00805f9b34fb', // Generic BLE UART (FEE0)
  '00001101-0000-1000-8000-00805f9b34fb', // Dual-mode SPP UUID
  '00000001-0000-1000-8000-00805f9b34fb', // Vendor Serial Service
  '00001800-0000-1000-8000-00805f9b34fb', // Generic Access
  '00001801-0000-1000-8000-00805f9b34fb', // Generic Attribute
  '0000180a-0000-1000-8000-00805f9b34fb', // Device Information
  '0000180f-0000-1000-8000-00805f9b34fb', // Battery Service
];

// Prioritized print-data characteristic UUIDs so we never accidentally write to a config/OTA characteristic
const PREFERRED_WRITE_CHAR_UUIDS = [
  '00002af1-0000-1000-8000-00805f9b34fb', // Standard BLE Printer Write
  'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f',
  '0000ae01-0000-1000-8000-00805f9b34fb', // Cat / Pocket Printer Write Data
  '0000ff02-0000-1000-8000-00805f9b34fb', // Budget 58mm Printer Write (FF02)
  '0000fff2-0000-1000-8000-00805f9b34fb', // Generic BLE UART Write (FFF2)
  '0000ffe1-0000-1000-8000-00805f9b34fb', // HM-10 / Jieli Write (FFE1)
  '0000ffe9-0000-1000-8000-00805f9b34fb', // FFE9 Write
  '49535343-8841-43f4-a8d4-ecbe34729bb3', // ISSC TX Write
  '6e400002-b5a3-f393-e0a9-e50e24dcca9e', // Nordic UART RX (Write)
  '38eb4a81-c570-11e3-9507-0002a5d5c51b', // Gprinter / Xprinter Write
];

type WebBluetoothCharacteristic = {
  uuid?: string;
  properties: { write?: boolean; writeWithoutResponse?: boolean };
  writeValue: (data: BufferSource) => Promise<void>;
  writeValueWithoutResponse?: (data: BufferSource) => Promise<void>;
};

type WebBluetoothService = {
  uuid?: string;
  getCharacteristics: () => Promise<WebBluetoothCharacteristic[]>;
};

type WebBluetoothDevice = {
  id: string;
  name?: string;
  addEventListener?: (type: string, listener: () => void) => void;
  gatt?: {
    connected?: boolean;
    connect: () => Promise<{
      getPrimaryServices: () => Promise<WebBluetoothService[]>;
      disconnect: () => void;
    }>;
    disconnect: () => void;
  };
};

type NavigatorWithHardware = Navigator & {
  bluetooth?: {
    getAvailability?: () => Promise<boolean>;
    getDevices?: () => Promise<WebBluetoothDevice[]>;
    requestDevice: (opts: {
      acceptAllDevices?: boolean;
      optionalServices?: string[];
    }) => Promise<WebBluetoothDevice>;
  };
  serial?: {
    requestPort: () => Promise<{
      open: (opts: { baudRate: number }) => Promise<void>;
      close: () => Promise<void>;
      writable?: WritableStream<Uint8Array>;
      getInfo?: () => { usbVendorId?: number; usbProductId?: number };
    }>;
  };
};

const pairedBleDevices = new Map<string, WebBluetoothDevice>();
let activeBleDevice: WebBluetoothDevice | null = null;
let activeSerialPort: Awaited<ReturnType<NonNullable<NavigatorWithHardware['serial']>['requestPort']>> | null =
  null;

function normalizeBleUuid(raw?: string): string[] {
  const clean = (raw ?? '').trim().toLowerCase();
  if (!clean) return [];
  if (/^[0-9a-f]{4}$/.test(clean)) {
    return [`0000${clean}-0000-1000-8000-00805f9b34fb`];
  }
  if (/^0x[0-9a-f]{4}$/.test(clean)) {
    return [`0000${clean.slice(2)}-0000-1000-8000-00805f9b34fb`];
  }
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(clean)) {
    return [clean];
  }
  return [];
}

function formatBluetoothError(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback;
  const msg = err.message || fallback;
  const lower = msg.toLowerCase();
  if (lower.includes('permissions policy') || lower.includes('disallowed')) {
    return 'Bluetooth scanning is blocked inside an embedded preview frame. Open this app directly in Chrome or Edge over HTTPS to scan nearby Bluetooth devices.';
  }
  if (err.name === 'NotFoundError' || lower.includes('cancelled') || lower.includes('canceled')) {
    return 'No BLE printer selected or scan cancelled. If your under-₹700 printer only appears in Phone Bluetooth Settings (not here), it uses Bluetooth Classic (SPP): add the "Android Bluetooth Classic (RawBT)" or "Mobile Share to Printer App" profile below.';
  }
  if (err.name === 'SecurityError') {
    return 'Web Bluetooth requires a secure HTTPS connection (or http://localhost) triggered directly by a tap in Chrome or Edge.';
  }
  return msg;
}

interface MatchedBleTarget {
  serviceUuid: string;
  charUuid: string;
  characteristic: WebBluetoothCharacteristic;
}

async function selectBestWriteCharacteristic(
  services: WebBluetoothService[]
): Promise<MatchedBleTarget | null> {
  const candidates: Array<{
    score: number;
    serviceUuid: string;
    charUuid: string;
    characteristic: WebBluetoothCharacteristic;
  }> = [];

  for (const service of services) {
    const sUuid = (service.uuid ?? '').toLowerCase();
    // Skip generic access/attribute/device-info/battery services if print services exist
    const isGenericMetaService =
      sUuid.startsWith('00001800') ||
      sUuid.startsWith('00001801') ||
      sUuid.startsWith('0000180a') ||
      sUuid.startsWith('0000180f');

    const chars = await service.getCharacteristics().catch(() => [] as WebBluetoothCharacteristic[]);
    for (const ch of chars) {
      if (!ch.properties.writeWithoutResponse && !ch.properties.write) continue;
      const cUuid = (ch.uuid ?? '').toLowerCase();
      let score = isGenericMetaService ? 1 : 20;
      const prefIdx = PREFERRED_WRITE_CHAR_UUIDS.indexOf(cUuid);
      if (prefIdx !== -1) {
        score += 100 - prefIdx;
      } else if (
        cUuid.includes('ae01') ||
        cUuid.includes('ff02') ||
        cUuid.includes('fff2') ||
        cUuid.includes('ffe1') ||
        cUuid.includes('2af1')
      ) {
        score += 75;
      } else if (ch.properties.writeWithoutResponse) {
        score += 10;
      }
      candidates.push({
        score,
        serviceUuid: sUuid || 'unknown',
        charUuid: cUuid || 'unknown',
        characteristic: ch,
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates[0] ?? null;
}

function classifyBlePrinter(
  deviceName: string,
  target: MatchedBleTarget | null
): {
  commandMode: PrinterCommandMode;
  paperWidth: 58 | 80;
  mtuChunkSize: 20 | 60 | 100 | 180;
  note: string;
} {
  const upper = deviceName.toUpperCase();
  const sUuid = target?.serviceUuid ?? '';
  const cUuid = target?.charUuid ?? '';

  const isCatPocket =
    sUuid.includes('ae30') ||
    sUuid.includes('ae3a') ||
    sUuid.includes('af30') ||
    cUuid.includes('ae01') ||
    /^(MX\d|GB\d|GT\d|YT\d|CAT|FUNPRINT|IPRINT|WALKPRINT|LX-D|YHK)/i.test(upper);

  if (isCatPocket) {
    return {
      commandMode: 'pocket_cat_ble',
      paperWidth: 58,
      mtuChunkSize: 20,
      note: `Auto-detected Pocket/Cat BLE bitmap printer (${cUuid.slice(4, 8) || 'BLE'}) · 20-byte safe packets.`,
    };
  }

  const isAdvanced = /(EPSON|STAR|TM-M|TM-T|TM-P|XP-80|GP-80|SUNMI|POS-80|80MM|BIXOLON|CITIZEN)/i.test(
    upper
  );
  if (isAdvanced) {
    return {
      commandMode: 'advanced_escpos',
      paperWidth: 80,
      mtuChunkSize: 100,
      note: `Auto-detected Advanced POS BLE printer (${sUuid.slice(4, 8) || 'GATT'}) · Native QR & cutter enabled.`,
    };
  }

  const isNamedBudget =
    /(MTP|PT-?210|RPP|ZJ-?58|580\d|BT-?58|MINI|INNER|PRINTER|POS-?58|58MM|GP-?58|XP-?58)/i.test(
      upper
    ) ||
    sUuid.includes('ff00') ||
    sUuid.includes('ffe0') ||
    sUuid.includes('fff0') ||
    sUuid.includes('fee7');

  return {
    commandMode: 'budget_escpos',
    paperWidth: 58,
    mtuChunkSize: 20,
    note: isNamedBudget
      ? `Auto-detected Budget 58mm BLE printer (${sUuid.slice(4, 8) || 'GATT'}) · 20-byte safe MTU mode.`
      : `Connected via BLE GATT (${sUuid.slice(4, 8) || 'custom'}) in 20-byte safe compatibility mode. Switch to Standard/Advanced/Raster in Configure if needed.`,
  };
}

async function resolveBleDevice(address: string): Promise<WebBluetoothDevice | null> {
  const cached = pairedBleDevices.get(address);
  if (cached) return cached;

  const bt = typeof navigator !== 'undefined' ? (navigator as NavigatorWithHardware).bluetooth : undefined;
  if (bt?.getDevices) {
    try {
      const authorized = await bt.getDevices();
      const matched = authorized.find((d) => d.id === address);
      if (matched) {
        pairedBleDevices.set(matched.id, matched);
        activeBleDevice = matched;
        return matched;
      }
    } catch {
      // Ignore if browser restricts getDevices()
    }
  }
  return activeBleDevice;
}

export async function listAuthorizedBluetoothDevices(): Promise<Array<{ id: string; name: string }>> {
  const bt = typeof navigator !== 'undefined' ? (navigator as NavigatorWithHardware).bluetooth : undefined;
  if (!bt?.getDevices) return [];
  try {
    const devices = await bt.getDevices();
    return devices.map((d) => {
      pairedBleDevices.set(d.id, d);
      return { id: d.id, name: d.name || 'BLE Thermal Printer' };
    });
  } catch {
    return [];
  }
}

async function writeBleChunks(
  characteristic: WebBluetoothCharacteristic,
  buffer: Uint8Array,
  chunkSize: number,
  delayMs: number
): Promise<void> {
  const preferNoResp =
    Boolean(characteristic.properties.writeWithoutResponse) &&
    Boolean(characteristic.writeValueWithoutResponse);

  const sendPacket = async (chunk: Uint8Array, useNoResp: boolean) => {
    const packet = new Uint8Array(chunk);
    if (useNoResp && characteristic.writeValueWithoutResponse) {
      await characteristic.writeValueWithoutResponse(packet);
    } else if (characteristic.properties.write) {
      await characteristic.writeValue(packet);
    } else if (characteristic.writeValueWithoutResponse) {
      await characteristic.writeValueWithoutResponse(packet);
    } else {
      await characteristic.writeValue(packet);
    }
  };

  let activeNoResp = preferNoResp;
  for (let offset = 0; offset < buffer.length; offset += chunkSize) {
    const chunk = buffer.slice(offset, offset + chunkSize);
    try {
      await sendPacket(chunk, activeNoResp);
    } catch (err) {
      // Fallback between writeWithoutResponse <-> writeWithResponse on first packet failure
      if (offset === 0 && characteristic.properties.write && characteristic.properties.writeWithoutResponse) {
        activeNoResp = !activeNoResp;
        await sendPacket(chunk, activeNoResp);
      } else {
        throw err;
      }
    }
    if (offset + chunkSize < buffer.length && delayMs > 0) {
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
}

export const browserPrintAdapter: PrinterAdapter = {
  protocol: 'browser_print',
  label: 'System Thermal / PDF Print',
  isSupported: () => typeof window !== 'undefined' && typeof document !== 'undefined',
  async discover() {
    return {
      ok: true,
      name: 'System Thermal / PDF Dialog',
      address: 'local://system-print',
    };
  },
  async print(_device, order, business, template) {
    try {
      const html = buildPrintableReceiptHtml(order, business, template);
      const iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      iframe.setAttribute('aria-hidden', 'true');
      document.body.appendChild(iframe);

      const doc = iframe.contentWindow?.document;
      if (!doc || !iframe.contentWindow) {
        document.body.removeChild(iframe);
        return { ok: false, byteLength: 0, error: 'Unable to open print frame in this browser.' };
      }

      doc.open();
      doc.write(html);
      doc.close();

      await new Promise<void>((resolve) => {
        setTimeout(() => {
          try {
            iframe.contentWindow?.focus();
            iframe.contentWindow?.print();
          } finally {
            setTimeout(() => {
              if (document.body.contains(iframe)) document.body.removeChild(iframe);
              resolve();
            }, 400);
          }
        }, 120);
      });

      return { ok: true, byteLength: new TextEncoder().encode(html).length };
    } catch (err) {
      return {
        ok: false,
        byteLength: 0,
        error: err instanceof Error ? err.message : 'Browser print failed.',
      };
    }
  },
};

export const webBluetoothEscPosAdapter: PrinterAdapter = {
  protocol: 'escpos_ble',
  label: 'Bluetooth BLE (Budget to Advanced)',
  isSupported: () =>
    typeof navigator !== 'undefined' && Boolean((navigator as NavigatorWithHardware).bluetooth),
  async discover(options) {
    const bt = (navigator as NavigatorWithHardware).bluetooth;
    if (!bt) {
      const originHint =
        typeof window !== 'undefined' && !window.isSecureContext
          ? ` This page (${window.location.origin}) is not a secure context — open http://localhost:3000 or HTTPS.`
          : '';
      return {
        ok: false,
        error: `Web Bluetooth is unavailable in this browser.${originHint} Use Chrome, Edge, or Opera on Android/Desktop — or use "Android Classic Bluetooth (RawBT)" or "Mobile Share to Printer App".`,
      };
    }
    if (typeof window !== 'undefined' && !window.isSecureContext) {
      return {
        ok: false,
        error: `Live Bluetooth scanning requires http://localhost or HTTPS (currently ${window.location.origin}).`,
      };
    }
    try {
      const extraUuids = normalizeBleUuid(options?.extraServiceUuid);
      const optionalServices = Array.from(new Set([...extraUuids, ...KNOWN_BLE_PRINTER_SERVICES]));

      // Must call requestDevice directly in the user click handler without prior await
      const device = await bt.requestDevice({
        acceptAllDevices: true,
        optionalServices,
      });

      pairedBleDevices.set(device.id, device);
      activeBleDevice = device;

      device.addEventListener?.('gattserverdisconnected', () => {
        if (activeBleDevice?.id === device.id) {
          activeBleDevice = device;
        }
      });

      let matchedTarget: MatchedBleTarget | null = null;
      if (device.gatt) {
        let server;
        try {
          server = await device.gatt.connect();
        } catch {
          await new Promise((r) => setTimeout(r, 450));
          server = await device.gatt.connect();
        }
        try {
          const services = await server.getPrimaryServices();
          matchedTarget = await selectBestWriteCharacteristic(services);
        } catch {
          // Some dual-mode printers reject GATT service listing on Classic-only profiles
        }
      }

      const deviceName = device.name || 'Bluetooth Thermal Printer';
      if (!matchedTarget) {
        return {
          ok: true,
          name: deviceName,
          address: device.id,
          detectedCommandMode: 'budget_escpos',
          detectedPaperWidth: 58,
          detectedMtuChunkSize: 20,
          detectedNote:
            'Paired via BLE, but no writable GATT print service was exposed. If Test Print fails, this printer uses Bluetooth Classic (SPP) — add "Android Classic Bluetooth (RawBT)" or "Mobile Share to Printer App".',
        };
      }

      const detected = classifyBlePrinter(deviceName, matchedTarget);
      return {
        ok: true,
        name: deviceName,
        address: device.id,
        detectedCommandMode: detected.commandMode,
        detectedPaperWidth: detected.paperWidth,
        detectedMtuChunkSize: detected.mtuChunkSize,
        detectedNote: detected.note,
      };
    } catch (err) {
      return {
        ok: false,
        error: formatBluetoothError(err, 'Bluetooth scan failed or was cancelled.'),
      };
    }
  },
  async print(device, order, business, template) {
    const buffer = await buildPrinterPayloadBuffer(device, order, business, template);
    if (!webBluetoothEscPosAdapter.isSupported()) {
      return {
        ok: false,
        byteLength: buffer.length,
        error:
          'Web Bluetooth is not supported in this browser. Switch to Android Classic Bluetooth (RawBT), Mobile Share to Printer App, or System Print.',
      };
    }

    const bleDevice = await resolveBleDevice(device.address);
    if (!bleDevice || !bleDevice.gatt) {
      return {
        ok: false,
        byteLength: buffer.length,
        error: `Printer "${device.name}" is not connected in this browser session. Open Settings > Printers and tap Scan & connect.`,
      };
    }

    try {
      const server = await bleDevice.gatt.connect();
      const services = await server.getPrimaryServices();
      const target = await selectBestWriteCharacteristic(services);
      if (!target) {
        return {
          ok: false,
          byteLength: buffer.length,
          error:
            'This Bluetooth device does not expose a writable BLE print characteristic (likely Bluetooth Classic SPP). Pair it in Phone Bluetooth Settings and use "Android Classic Bluetooth (RawBT)" or "Mobile Share to Printer App".',
        };
      }

      const initialChunk =
        device.mtuChunkSize ??
        (device.commandMode === 'advanced_escpos'
          ? 100
          : device.commandMode === 'standard_escpos'
            ? 60
            : 20);
      const initialDelay =
        device.packetDelayMs ?? (device.commandMode === 'advanced_escpos' ? 8 : 22);

      try {
        await writeBleChunks(target.characteristic, buffer, initialChunk, initialDelay);
        return { ok: true, byteLength: buffer.length };
      } catch (firstErr) {
        if (initialChunk > 20) {
          // Automatic fallback to 20-byte safe BLE packets for budget printers
          await writeBleChunks(target.characteristic, buffer, 20, 25);
          return { ok: true, byteLength: buffer.length };
        }
        throw firstErr;
      }
    } catch (err) {
      return {
        ok: false,
        byteLength: buffer.length,
        error: formatBluetoothError(err, 'Bluetooth ESC/POS print write failed.'),
      };
    }
  },
};

function triggerBlobDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    if (document.body.contains(link)) document.body.removeChild(link);
  }, 1500);
  // Delay revoking blob URL so Android Chrome, iOS Safari, and PWAs finish reading it
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 30_000);
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function sendViaRawBtWebSocket(wsUrl: string, b64: string): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const ws = new WebSocket(wsUrl);
      const timer = setTimeout(() => {
        try {
          ws.close();
        } catch {
          // ignore
        }
        resolve(false);
      }, 800);
      ws.onopen = () => {
        clearTimeout(timer);
        ws.send(b64);
        setTimeout(() => {
          try {
            ws.close();
          } catch {
            // ignore
          }
          resolve(true);
        }, 120);
      };
      ws.onerror = () => {
        clearTimeout(timer);
        resolve(false);
      };
    } catch {
      resolve(false);
    }
  });
}

function invokeRawBtUri(b64: string) {
  const link = document.createElement('a');
  link.href = `rawbt:base64,${b64}`;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    if (document.body.contains(link)) document.body.removeChild(link);
  }, 1000);
}

/**
 * Android Bluetooth Classic (SPP) Bridge via RawBT (`rawbt:base64,...` or optional RawBT WebSocket).
 * Works with paired ₹500-₹700 Bluetooth Classic mini thermal printers on Android mobile.
 */
export const androidRawBtAdapter: PrinterAdapter = {
  protocol: 'android_rawbt',
  label: 'Android Classic Bluetooth (RawBT Bridge)',
  isSupported: () =>
    typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent || ''),
  async discover() {
    return {
      ok: true,
      name: 'Bluetooth Printer (RawBT)',
      address: 'rawbt://paired-bluetooth',
      detectedCommandMode: 'budget_escpos',
      detectedPaperWidth: 58,
      detectedNote:
        'Connected to Android RawBT bridge for paired 58mm/80mm Bluetooth thermal printers.',
    };
  },
  async print(device, order, business, template) {
    const mode = device.commandMode ?? 'budget_escpos';
    const isSyncTextMode =
      mode === 'budget_escpos' || mode === 'standard_escpos' || mode === 'advanced_escpos';

    let buffer = isSyncTextMode
      ? buildEscPosBuffer(order, business, template, device.encoding, {
          commandMode: mode,
          cutPaper: device.cutPaper,
          openDrawer: device.openDrawer,
        })
      : await buildPrinterPayloadBuffer(device, order, business, template);

    let b64 = uint8ToBase64(buffer);
    // Keep RawBT URI payload comfortably below Android Intent binder size caps
    if (b64.length > 60_000) {
      buffer = buildEscPosBuffer(order, business, template, device.encoding, {
        commandMode: 'budget_escpos',
      });
      b64 = uint8ToBase64(buffer);
    }

    const wsBridge = device.bridgeUrl?.trim();
    if (wsBridge && (wsBridge.startsWith('ws://') || wsBridge.startsWith('wss://'))) {
      const sentWs = await sendViaRawBtWebSocket(wsBridge, b64);
      if (sentWs) {
        return { ok: true, byteLength: buffer.length };
      }
    }

    const isAndroid =
      typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent || '');
    if (!isAndroid) {
      return {
        ok: false,
        byteLength: buffer.length,
        error:
          'RawBT Bridge only runs on Android phones. On this device, choose System Thermal / PDF Print, Scan Bluetooth (BLE), or Desktop COM port.',
      };
    }

    try {
      invokeRawBtUri(b64);
      return { ok: true, byteLength: buffer.length };
    } catch (err) {
      return {
        ok: false,
        byteLength: buffer.length,
        error:
          err instanceof Error
            ? err.message
            : 'Could not open RawBT on Android. Make sure RawBT is installed and your Bluetooth printer is selected inside RawBT.',
      };
    }
  },
};

export async function renderReceiptPngBlob(
  order: Order,
  business: Business,
  template: ReceiptTemplate
): Promise<Blob> {
  const canvas = await renderReceiptToCanvas(order, business, template);
  return new Promise<Blob>((resolve, reject) => {
    const fallbackFromDataUrl = () => {
      try {
        const dataUrl = canvas.toDataURL('image/png');
        const parts = dataUrl.split(',');
        const bin = atob(parts[1] || '');
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        resolve(new Blob([bytes], { type: 'image/png' }));
      } catch {
        reject(new Error('Failed to generate receipt PNG image.'));
      }
    };

    if (typeof canvas.toBlob !== 'function') {
      fallbackFromDataUrl();
      return;
    }

    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else fallbackFromDataUrl();
      },
      'image/png',
      1
    );
  });
}

export async function prepareReceiptShareFile(
  order: Order,
  business: Business,
  template: ReceiptTemplate
): Promise<File | null> {
  try {
    const blob = await renderReceiptPngBlob(order, business, template);
    return new File([blob], `${order.invoiceNumber}-receipt.png`, { type: 'image/png' });
  } catch {
    return null;
  }
}

export async function sharePreparedReceipt(
  preparedFile: File | null,
  order: Order,
  business: Business,
  template: ReceiptTemplate
): Promise<{ ok: boolean; shared: boolean; fileName: string; byteLength: number; error?: string }> {
  const fileName = `${order.invoiceNumber}-receipt.png`;
  try {
    // 1. If a pre-rendered File is already cached, invoke navigator.share SYNCHRONOUSLY
    // so Android Chrome / iOS Safari never drops user-gesture activation before the share sheet opens.
    if (preparedFile && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      const canShareFiles =
        !navigator.canShare || navigator.canShare({ files: [preparedFile] });
      if (canShareFiles) {
        try {
          await navigator.share({
            title: `Receipt ${order.invoiceNumber}`,
            files: [preparedFile],
          });
          return { ok: true, shared: true, fileName, byteLength: preparedFile.size };
        } catch (shareErr) {
          if (shareErr instanceof Error && shareErr.name === 'AbortError') {
            return {
              ok: false,
              shared: false,
              fileName,
              byteLength: 0,
              error: 'Share sheet cancelled.',
            };
          }
          // Fall through to PNG download fallback if browser/iframe blocks navigator.share
        }
      }
    }

    // 2. Render PNG if not yet cached
    const file =
      preparedFile ??
      new File([await renderReceiptPngBlob(order, business, template)], fileName, {
        type: 'image/png',
      });

    if (!preparedFile && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      const canShareFiles = !navigator.canShare || navigator.canShare({ files: [file] });
      if (canShareFiles) {
        try {
          await navigator.share({
            title: `Receipt ${order.invoiceNumber}`,
            files: [file],
          });
          return { ok: true, shared: true, fileName, byteLength: file.size };
        } catch (shareErr) {
          if (shareErr instanceof Error && shareErr.name === 'AbortError') {
            return {
              ok: false,
              shared: false,
              fileName,
              byteLength: 0,
              error: 'Share sheet cancelled.',
            };
          }
        }
      }
    }

    // 3. Universal fallback: download crisp PNG receipt cleanly
    triggerBlobDownload(file, fileName);
    return { ok: true, shared: false, fileName, byteLength: file.size };
  } catch (err) {
    return {
      ok: false,
      shared: false,
      fileName,
      byteLength: 0,
      error: err instanceof Error ? err.message : 'Unable to export receipt image.',
    };
  }
}

export async function shareReceiptImage(
  order: Order,
  business: Business,
  template: ReceiptTemplate
): Promise<{ ok: boolean; shared: boolean; fileName: string; byteLength: number; error?: string }> {
  return sharePreparedReceipt(null, order, business, template);
}

/**
 * Shares a rendered 58mm/80mm thermal PNG image to any installed printer app
 * (FunPrint, iPrint, WalkPrint, PeriPage, Phomemo, RawBT, Bluetooth Print) on Android or iOS.
 */
export const mobileSharePrintAdapter: PrinterAdapter = {
  protocol: 'mobile_share',
  label: 'Mobile Share to Printer App (PNG)',
  isSupported: () => typeof window !== 'undefined' && typeof document !== 'undefined',
  async discover() {
    return {
      ok: true,
      name: 'Mobile Printer App Share',
      address: 'share://receipt-image',
      detectedPaperWidth: 58,
      detectedNote:
        'Shares a crisp thermal receipt PNG directly to FunPrint, iPrint, PeriPage, WalkPrint, Phomemo, or RawBT on Android & iOS.',
    };
  },
  async print(_device, order, business, template) {
    const res = await shareReceiptImage(order, business, template);
    return { ok: res.ok, byteLength: res.byteLength, error: res.error };
  },
};

export const webSerialEscPosAdapter: PrinterAdapter = {
  protocol: 'usb_serial',
  label: 'USB / Bluetooth Classic COM (Desktop)',
  isSupported: () =>
    typeof navigator !== 'undefined' && Boolean((navigator as NavigatorWithHardware).serial),
  async discover() {
    const serial = (navigator as NavigatorWithHardware).serial;
    if (!serial) {
      return {
        ok: false,
        error:
          'Web Serial COM port selection is only available on desktop Chrome/Edge. On mobile, use "Scan Bluetooth (BLE)", "Android Classic Bluetooth (RawBT)", or "Mobile Share to Printer App".',
      };
    }
    try {
      const port = await serial.requestPort();
      activeSerialPort = port;
      const info = port.getInfo?.();
      return {
        ok: true,
        name: info?.usbVendorId
          ? `USB / COM Printer (${info.usbVendorId.toString(16)}:${(info.usbProductId ?? 0).toString(16)})`
          : 'Serial / Bluetooth COM Printer',
        address: `serial://${info?.usbVendorId ?? 'port'}`,
        detectedCommandMode: 'budget_escpos',
        detectedPaperWidth: 58,
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Serial port selection cancelled.',
      };
    }
  },
  async print(device, order, business, template) {
    const buffer = await buildPrinterPayloadBuffer(device, order, business, template);
    if (!activeSerialPort) {
      return {
        ok: false,
        byteLength: buffer.length,
        error: `Serial port for "${device.name}" is not connected in this session. Pair it in Settings > Printers.`,
      };
    }
    try {
      if (!activeSerialPort.writable) {
        await activeSerialPort.open({ baudRate: device.baudRate ?? 9600 });
      }
      const writer = activeSerialPort.writable?.getWriter();
      if (!writer) {
        return { ok: false, byteLength: buffer.length, error: 'Serial port stream is not writable.' };
      }
      const chunkSize = 256;
      for (let offset = 0; offset < buffer.length; offset += chunkSize) {
        await writer.write(buffer.slice(offset, offset + chunkSize));
      }
      writer.releaseLock();
      return { ok: true, byteLength: buffer.length };
    } catch (err) {
      return {
        ok: false,
        byteLength: buffer.length,
        error: err instanceof Error ? err.message : 'USB/Serial print failed.',
      };
    }
  },
};

export const bridgeNetworkAdapter = (
  protocol: 'escpos_spp_bridge' | 'wifi_network',
  label: string,
  fallbackReason: string
): PrinterAdapter => ({
  protocol,
  label,
  isSupported: () => true,
  async discover() {
    return { ok: false, error: fallbackReason };
  },
  async print(device, order, business, template) {
    const buffer = await buildPrinterPayloadBuffer(device, order, business, template);
    const url = device.bridgeUrl?.trim();
    if (!url) {
      return { ok: false, byteLength: buffer.length, error: fallbackReason };
    }
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          'X-Printer-Address': device.address,
          'X-Paper-Width': String(device.paperWidth),
        },
        body: buffer.buffer as ArrayBuffer,
      });
      if (!response.ok) {
        return {
          ok: false,
          byteLength: buffer.length,
          error: `Bridge server responded with HTTP ${response.status}.`,
        };
      }
      return { ok: true, byteLength: buffer.length };
    } catch (err) {
      return {
        ok: false,
        byteLength: buffer.length,
        error:
          err instanceof Error
            ? `Local print bridge unreachable (${err.message}).`
            : 'Local print bridge unreachable.',
      };
    }
  },
});

export function getPrinterAdapter(protocol: PrinterDevice['protocol']): PrinterAdapter {
  switch (protocol) {
    case 'browser_print':
      return browserPrintAdapter;
    case 'escpos_ble':
      return webBluetoothEscPosAdapter;
    case 'android_rawbt':
      return androidRawBtAdapter;
    case 'mobile_share':
      return mobileSharePrintAdapter;
    case 'usb_serial':
      return webSerialEscPosAdapter;
    case 'escpos_spp_bridge':
      return bridgeNetworkAdapter(
        'escpos_spp_bridge',
        'Bluetooth Classic SPP (Native Bridge)',
        'No bridge URL configured. On Android mobile, switch protocol to "Android Classic Bluetooth (RawBT)" or "Mobile Share to Printer App", or set a local HTTP Bridge URL in Configure.'
      );
    case 'wifi_network':
      return bridgeNetworkAdapter(
        'wifi_network',
        'Wi-Fi Raw TCP 9100 / LAN Bridge',
        'Set a local LAN HTTP Print Bridge URL in Configure (or download the ESC/POS file / use System Print).'
      );
  }
}

export function disconnectHardwareSession(protocol: PrinterDevice['protocol'], address?: string) {
  if (protocol === 'escpos_ble') {
    const target = address ? pairedBleDevices.get(address) : activeBleDevice;
    if (target?.gatt?.connected) {
      try {
        target.gatt.disconnect();
      } catch {
        // Ignore disconnect errors on dropped links
      }
    }
    if (address) {
      pairedBleDevices.delete(address);
    } else {
      pairedBleDevices.clear();
    }
    if (!address || activeBleDevice?.id === address) {
      activeBleDevice = null;
    }
  }
  if (protocol === 'usb_serial' && activeSerialPort) {
    activeSerialPort.close().catch(() => {});
    activeSerialPort = null;
  }
}

export function downloadEscPosFile(
  order: Order,
  business: Business,
  template: ReceiptTemplate,
  encoding: PrinterDevice['encoding'] = 'UTF-8',
  commandMode: PrinterCommandMode = 'budget_escpos'
): { ok: boolean; fileName: string; byteLength: number; error?: string } {
  const fileName = `${order.invoiceNumber}.escpos`;
  try {
    const safeMode: PrinterCommandMode =
      commandMode === 'pocket_cat_ble' || commandMode === 'raster_escpos'
        ? 'budget_escpos'
        : commandMode;
    const bytes = buildEscPosBuffer(order, business, template, encoding, { commandMode: safeMode });
    const blob = new Blob([new Uint8Array(bytes)], { type: 'application/octet-stream' });
    triggerBlobDownload(blob, fileName);
    return { ok: true, fileName, byteLength: bytes.length };
  } catch (err) {
    return {
      ok: false,
      fileName,
      byteLength: 0,
      error: err instanceof Error ? err.message : 'Unable to generate ESC/POS file.',
    };
  }
}
