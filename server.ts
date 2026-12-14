import 'dotenv/config';
import express, { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MODEL_NAME = 'gemini-4-hydrogen';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('MISSING_API_KEY');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function handleAiError(res: Response, err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  console.error('[AI API Error]', message);

  if (message === 'MISSING_API_KEY') {
    return res.status(503).json({
      error: 'AI service key is not configured in Settings > Secrets. Standard offline POS billing continues unaffected.',
    });
  }
  if (message.includes('API_KEY_INVALID') || message.includes('PERMISSION_DENIED') || message.includes('403')) {
    return res.status(403).json({
      error: 'The configured API key was rejected. Please verify it in Settings > Secrets.',
    });
  }
  if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
    return res.status(429).json({
      error: 'AI request quota has been reached temporarily. Please wait a moment or check your billing plan in Settings > Secrets.',
    });
  }
  if (message.includes('NOT_FOUND') || message.includes('404')) {
    return res.status(404).json({
      error: `The requested model (${MODEL_NAME}) is currently unavailable.`,
    });
  }
  return res.status(502).json({
    error: 'Unable to complete the AI request right now. Please try again.',
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '12mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  // 1. AI Business Setup Assistant
  app.post('/api/ai/setup', async (req: Request, res: Response) => {
    try {
      const { description, currencySymbol = '$' } = req.body as {
        description?: string;
        currencySymbol?: string;
      };
      if (!description || typeof description !== 'string' || description.trim().length < 3) {
        return res.status(400).json({ error: 'Please provide a brief description of your business.' });
      }

      const ai = getAiClient();
      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: `Design a practical, ready-to-review POS configuration for this business description: "${description.trim()}". Use currency symbol "${currencySymbol}" for suggested editable starter prices (clearly draft estimates the owner will confirm). Include 4 to 6 concise categories, 8 to 12 realistic tap-to-bill products with variants where appropriate, 1 to 3 order modes, up to 3 useful custom order fields, receipt formatting guidance, inventory tracking recommendation, and 3 useful reports.`,
        config: {
          systemInstruction:
            'You are a POS configuration specialist. Produce clean, practical retail/hospitality/service catalog structures suitable for fast tap-to-bill screens. Never include placeholder gibberish. Keep names concise so they fit neatly on touch buttons.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              suggestedName: { type: Type.STRING },
              businessType: { type: Type.STRING },
              summary: { type: Type.STRING },
              billingLayout: { type: Type.STRING, description: 'grid, compact, or list' },
              trackInventory: { type: Type.BOOLEAN },
              suggestedTaxRate: { type: Type.NUMBER },
              orderModes: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              orderFields: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    label: { type: Type.STRING },
                    type: { type: Type.STRING, description: 'text, number, select, or checkbox' },
                    required: { type: Type.BOOLEAN },
                    options: { type: Type.ARRAY, items: { type: Type.STRING } },
                  },
                },
              },
              categories: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    color: { type: Type.STRING, description: 'slate, blue, emerald, amber, rose, or indigo' },
                  },
                },
              },
              products: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    categoryName: { type: Type.STRING },
                    suggestedPrice: { type: Type.NUMBER },
                    unit: { type: Type.STRING, description: 'pcs, kg, g, ltr, ml, box, hr, or session' },
                    isWeightBased: { type: Type.BOOLEAN },
                    isService: { type: Type.BOOLEAN },
                    variants: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          name: { type: Type.STRING },
                          options: { type: Type.ARRAY, items: { type: Type.STRING } },
                        },
                      },
                    },
                  },
                },
              },
              receiptFooter: { type: Type.STRING },
              returnPolicy: { type: Type.STRING },
              recommendedReports: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json({ proposal: parsed });
    } catch (err) {
      handleAiError(res, err);
    }
  });

  // 2. AI Product & Invoice OCR Recognition
  app.post('/api/ai/ocr', async (req: Request, res: Response) => {
    try {
      const { imageBase64, mimeType, rawText, existingCategories = [] } = req.body as {
        imageBase64?: string;
        mimeType?: string;
        rawText?: string;
        existingCategories?: string[];
      };

      if (!imageBase64 && (!rawText || !rawText.trim())) {
        return res.status(400).json({ error: 'Upload an invoice/product list image or paste text to extract items.' });
      }

      const ai = getAiClient();
      const promptText = `Extract all line items / products from the provided supplier invoice, handwritten list, or catalog sheet. Existing categories in this business: ${existingCategories.join(', ') || 'General'}. Match to an existing category name when sensible, otherwise suggest a concise category name. Never invent prices that are not present—use 0 when missing and add a short note for owner verification.`;

      const parts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }> = [];
      if (imageBase64) {
        const cleaned = imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64;
        parts.push({
          inlineData: {
            mimeType: mimeType || 'image/jpeg',
            data: cleaned,
          },
        });
      }
      if (rawText && rawText.trim()) {
        parts.push({ text: `Source text:\n${rawText.trim()}` });
      }
      parts.push({ text: promptText });

      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: { parts },
        config: {
          systemInstruction:
            'You are a careful retail document OCR extractor. Extract factual product entries only. Do not fabricate prices or SKUs; leave SKU empty string and price 0 if illegible, and flag uncertainty in the note field.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              supplierName: { type: Type.STRING },
              invoiceRef: { type: Type.STRING },
              notes: { type: Type.STRING },
              items: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    categoryName: { type: Type.STRING },
                    sku: { type: Type.STRING },
                    unit: { type: Type.STRING },
                    quantity: { type: Type.NUMBER },
                    purchasePrice: { type: Type.NUMBER },
                    sellingPrice: { type: Type.NUMBER },
                    verificationNote: { type: Type.STRING },
                  },
                },
              },
            },
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json({ extraction: parsed });
    } catch (err) {
      handleAiError(res, err);
    }
  });

  // 3. AI Sales Analytics & Demand Forecasting
  app.post('/api/ai/insights', async (req: Request, res: Response) => {
    try {
      const { businessSummary } = req.body as { businessSummary?: Record<string, unknown> };
      if (!businessSummary) {
        return res.status(400).json({ error: 'Missing business analytics context.' });
      }

      const ai = getAiClient();
      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: `Analyze this pre-computed deterministic POS business dataset and generate concise, grounded operational insights and conservative demand estimates. Remember to frame every forecast strictly as an estimate based on limited recent history, never as a guarantee. Never recompute conflicting totals—quote the provided figures accurately.\n\nDataset JSON:\n${JSON.stringify(businessSummary)}`,
        config: {
          systemInstruction:
            'You are an experienced retail operations analyst. Write plain, direct, quantified prose grounded solely in the supplied numbers. Avoid hype or invented statistics.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              executiveSummary: { type: Type.STRING },
              highlights: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    detail: { type: Type.STRING },
                    category: { type: Type.STRING, description: 'sales, inventory, timing, or customers' },
                  },
                },
              },
              restockRecommendations: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    productName: { type: Type.STRING },
                    currentStock: { type: Type.NUMBER },
                    suggestedOrderQty: { type: Type.NUMBER },
                    reason: { type: Type.STRING },
                  },
                },
              },
              forecastDisclaimer: { type: Type.STRING },
              nextSevenDaysEstimate: {
                type: Type.OBJECT,
                properties: {
                  lowEstimate: { type: Type.STRING },
                  expectedEstimate: { type: Type.STRING },
                  highEstimate: { type: Type.STRING },
                  basis: { type: Type.STRING },
                },
              },
            },
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json({ insights: parsed });
    } catch (err) {
      handleAiError(res, err);
    }
  });

  // 4. AI Business Assistant Chat
  app.post('/api/ai/chat', async (req: Request, res: Response) => {
    try {
      const { messages, businessContext, userRole } = req.body as {
        messages?: Array<{ role: 'user' | 'assistant'; text: string }>;
        businessContext?: Record<string, unknown>;
        userRole?: string;
      };

      if (!Array.isArray(messages) || messages.length === 0) {
        return res.status(400).json({ error: 'Please enter a question.' });
      }

      const ai = getAiClient();
      const historyText = messages
        .slice(-12)
        .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.text}`)
        .join('\n');

      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: `Authorized user role: ${userRole || 'cashier'}.\nAuthorized deterministic business snapshot:\n${JSON.stringify(businessContext ?? {})}\n\nConversation:\n${historyText}\n\nReply concisely as Assistant.`,
        config: {
          systemInstruction:
            'You are the Tillcraft business assistant. Answer strictly using the authorized pre-computed numbers provided. If a cashier asks for profit margins, owner-only revenue, or restricted data that was omitted from the snapshot, politely state that access requires owner permission. Never fabricate prices, invoices, or totals, and state clearly that you cannot modify financial records directly without user confirmation. Keep answers concise, clear, and scannable.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });

      res.json({ reply: response.text ?? 'I could not generate a response for that question.' });
    } catch (err) {
      handleAiError(res, err);
    }
  });

  // 5. AI Voice Command Parser (strictly matched against existing catalog IDs)
  app.post('/api/ai/voice-command', async (req: Request, res: Response) => {
    try {
      const { transcript, catalog = [], categories = [] } = req.body as {
        transcript?: string;
        catalog?: Array<{ id: string; name: string; sellingPrice: number; unit: string }>;
        categories?: Array<{ id: string; name: string }>;
      };

      if (!transcript || !transcript.trim()) {
        return res.status(400).json({ error: 'No command text received.' });
      }

      const ai = getAiClient();
      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: `Parse this POS voice command: "${transcript.trim()}".\nAvailable products (use EXACT productId only, never invent IDs or prices): ${JSON.stringify(catalog.slice(0, 120))}\nAvailable categories: ${JSON.stringify(categories.slice(0, 40))}`,
        config: {
          systemInstruction:
            'Translate a spoken POS command into a single proposed action that the user will confirm before execution. Supported actions: "add_to_cart", "filter_category", "navigate", "ask_assistant", "unknown". Allowed navigate targets: "dashboard", "billing", "orders", "products", "inventory", "customers", "reports", "customizer", "ai", "settings". Never invent product IDs or prices.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              action: { type: Type.STRING },
              summary: { type: Type.STRING },
              productId: { type: Type.STRING },
              quantity: { type: Type.NUMBER },
              note: { type: Type.STRING },
              categoryId: { type: Type.STRING },
              navigateTo: { type: Type.STRING },
              question: { type: Type.STRING },
            },
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json({ command: parsed });
    } catch (err) {
      handleAiError(res, err);
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });

    // Vite 8 middleware mode still injects /@vite/client (for CSS injection),
    // which attempts to open a WebSocket to port 24678 even when hmr/ws are false.
    app.get('/@vite/client', (_req: Request, res: Response) => {
      res.type('application/javascript; charset=utf-8').send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  }
  if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, window.location.origin);
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export class ErrorOverlay {}
`);
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get(/.*/, (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Tillcraft server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
