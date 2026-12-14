import React, { useMemo, useRef, useState } from 'react';
import { Check, Loader2, Mic, MicOff, Send, Trash2, Upload } from 'lucide-react';
import { AiSetupProposal, usePos } from '../store/PosContext';
import { NavSection, ProductUnit } from '../types/pos';
import { computeAnalyticsSummary, formatMoney } from '../utils/billing';

type AiTab = 'chat' | 'setup' | 'ocr' | 'insights';

interface ExtractedRow {
  name: string;
  categoryName: string;
  sku: string;
  unit: string;
  quantity: number;
  purchasePrice: number;
  sellingPrice: number;
  verificationNote: string;
}

interface InsightsResult {
  executiveSummary?: string;
  highlights?: Array<{ title: string; detail: string; category: string }>;
  restockRecommendations?: Array<{
    productName: string;
    currentStock: number;
    suggestedOrderQty: number;
    reason: string;
  }>;
  forecastDisclaimer?: string;
  nextSevenDaysEstimate?: {
    lowEstimate: string;
    expectedEstimate: string;
    highEstimate: string;
    basis: string;
  };
}

interface ParsedVoiceCommand {
  action: 'add_to_cart' | 'filter_category' | 'navigate' | 'ask_assistant' | 'unknown';
  summary: string;
  productId?: string;
  quantity?: number;
  note?: string;
  categoryId?: string;
  navigateTo?: NavSection;
  question?: string;
}

const VALID_UNITS: ProductUnit[] = ['pcs', 'kg', 'g', 'ltr', 'ml', 'box', 'hr', 'session'];

export const AiAssistantView: React.FC = () => {
  const {
    currentBusiness,
    currentUser,
    businessOrders,
    businessProducts,
    businessCategories,
    businessCustomers,
    isOnline,
    applyAiSetupProposal,
    bulkImportProducts,
    addToCart,
    setActiveNav,
    setBillingCategoryFilter,
    logAiAction,
    notify,
  } = usePos();

  const [tab, setTab] = useState<AiTab>('chat');
  const cur = currentBusiness.currencySymbol;
  const includeProfit = currentUser.role !== 'cashier' || currentUser.permissions.canViewReports;

  const businessContext = useMemo(
    () =>
      computeAnalyticsSummary(
        businessOrders,
        businessProducts,
        businessCategories,
        businessCustomers,
        cur,
        includeProfit
      ),
    [businessOrders, businessProducts, businessCategories, businessCustomers, cur, includeProfit]
  );

  // Chat state
  const [messages, setMessages] = useState<Array<{ role: 'user' | 'assistant'; text: string }>>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState('');

  // Voice command state
  const [listening, setListening] = useState(false);
  const [pendingVoiceCmd, setPendingVoiceCmd] = useState<ParsedVoiceCommand | null>(null);

  // Setup assistant state
  const [setupPrompt, setSetupPrompt] = useState('');
  const [setupLoading, setSetupLoading] = useState(false);
  const [setupError, setSetupError] = useState('');
  const [proposal, setProposal] = useState<AiSetupProposal | null>(null);

  // OCR state
  const [ocrText, setOcrText] = useState('');
  const [ocrImage, setOcrImage] = useState<{ dataUrl: string; mimeType: string; name: string } | null>(null);
  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrError, setOcrError] = useState('');
  const [ocrMeta, setOcrMeta] = useState<{ supplierName?: string; invoiceRef?: string; notes?: string }>({});
  const [ocrRows, setOcrRows] = useState<ExtractedRow[]>([]);
  const fileRef = useRef<HTMLInputElement | null>(null);

  // Insights state
  const [insights, setInsights] = useState<InsightsResult | null>(null);
  const [insightsLoading, setInsightsLoading] = useState(false);
  const [insightsError, setInsightsError] = useState('');

  const sendChat = async (textOverride?: string) => {
    const text = (textOverride ?? chatInput).trim();
    if (!text || chatLoading) return;
    const nextMessages = [...messages, { role: 'user' as const, text }];
    setMessages(nextMessages);
    setChatInput('');
    setChatError('');
    setChatLoading(true);
    try {
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: nextMessages,
          businessContext,
          userRole: currentUser.role,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Request failed.');
      setMessages([...nextMessages, { role: 'assistant', text: data.reply }]);
      logAiAction('chat', text, true);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Unable to reach AI assistant.');
    } finally {
      setChatLoading(false);
    }
  };

  const parseVoiceTranscript = async (transcript: string) => {
    setChatError('');
    setChatLoading(true);
    try {
      const res = await fetch('/api/ai/voice-command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transcript,
          catalog: businessProducts.map((p) => ({
            id: p.id,
            name: p.name,
            sellingPrice: p.sellingPrice,
            unit: p.unit,
          })),
          categories: businessCategories.map((c) => ({ id: c.id, name: c.name })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Voice parsing failed.');
      setPendingVoiceCmd(data.command as ParsedVoiceCommand);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Could not parse voice command.');
    } finally {
      setChatLoading(false);
    }
  };

  const toggleVoiceCapture = () => {
    type SpeechRec = {
      lang: string;
      interimResults: boolean;
      maxAlternatives: number;
      onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      onerror: () => void;
      onend: () => void;
      start: () => void;
    };
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRec;
      webkitSpeechRecognition?: new () => SpeechRec;
    };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) {
      setChatError('Browser speech recognition is unavailable here. Type a command or question below.');
      return;
    }
    const recognition = new Ctor();
    recognition.lang = 'en-US';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    setListening(true);
    recognition.onresult = (event) => {
      const spoken = event.results[0]?.[0]?.transcript;
      if (spoken) {
        setChatInput(spoken);
        parseVoiceTranscript(spoken);
      }
    };
    recognition.onerror = () => {
      setListening(false);
      setChatError('Microphone capture failed or permission was denied.');
    };
    recognition.onend = () => setListening(false);
    recognition.start();
  };

  const confirmVoiceAction = () => {
    if (!pendingVoiceCmd) return;
    if (pendingVoiceCmd.action === 'add_to_cart' && pendingVoiceCmd.productId) {
      const prod = businessProducts.find((p) => p.id === pendingVoiceCmd.productId);
      if (prod) {
        addToCart(prod, { quantity: pendingVoiceCmd.quantity || 1, note: pendingVoiceCmd.note });
        logAiAction('voice', pendingVoiceCmd.summary, true);
        notify(`Added ${pendingVoiceCmd.quantity || 1} × ${prod.name} to bill.`, 'success');
        setActiveNav('billing');
      } else {
        notify('Matched product was not found in the active catalog.', 'warning');
      }
    } else if (pendingVoiceCmd.action === 'filter_category' && pendingVoiceCmd.categoryId) {
      setBillingCategoryFilter(pendingVoiceCmd.categoryId);
      setActiveNav('billing');
    } else if (pendingVoiceCmd.action === 'navigate' && pendingVoiceCmd.navigateTo) {
      setActiveNav(pendingVoiceCmd.navigateTo);
    } else if (pendingVoiceCmd.action === 'ask_assistant' && pendingVoiceCmd.question) {
      sendChat(pendingVoiceCmd.question);
    }
    setPendingVoiceCmd(null);
  };

  const runSetupAssistant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!setupPrompt.trim()) return;
    setSetupLoading(true);
    setSetupError('');
    try {
      const res = await fetch('/api/ai/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ description: setupPrompt, currencySymbol: cur }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to generate proposal.');
      setProposal(data.proposal as AiSetupProposal);
    } catch (err) {
      setSetupError(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setSetupLoading(false);
    }
  };

  const handleOcrFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setOcrImage({ dataUrl: reader.result, mimeType: file.type || 'image/jpeg', name: file.name });
      }
    };
    reader.readAsDataURL(file);
  };

  const runOcr = async () => {
    if (!ocrImage && !ocrText.trim()) return;
    setOcrLoading(true);
    setOcrError('');
    try {
      const res = await fetch('/api/ai/ocr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: ocrImage?.dataUrl,
          mimeType: ocrImage?.mimeType,
          rawText: ocrText,
          existingCategories: businessCategories.map((c) => c.name),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Extraction failed.');
      const ext = data.extraction ?? {};
      setOcrMeta({ supplierName: ext.supplierName, invoiceRef: ext.invoiceRef, notes: ext.notes });
      setOcrRows(Array.isArray(ext.items) ? ext.items : []);
    } catch (err) {
      setOcrError(err instanceof Error ? err.message : 'Extraction failed.');
    } finally {
      setOcrLoading(false);
    }
  };

  const runInsights = async () => {
    setInsightsLoading(true);
    setInsightsError('');
    try {
      const res = await fetch('/api/ai/insights', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ businessSummary: businessContext }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to analyze sales.');
      setInsights(data.insights as InsightsResult);
      logAiAction('analytics', 'Generated sales insights and 7-day estimate', true);
    } catch (err) {
      setInsightsError(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setInsightsLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1240px] space-y-5 p-5 lg:p-7">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
          AI assistant
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Optional tools for setup, invoice extraction, analytics, and quick questions. Final prices, taxes, and invoices are always calculated deterministically by the POS.
        </p>
      </div>

      {!isOnline && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-300">
          You are currently offline. AI endpoints require an internet connection; billing, inventory, and printing remain available offline.
        </div>
      )}

      <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-200/70 p-1 dark:bg-slate-800">
        {(
          [
            ['chat', 'Business chat & voice'],
            ['setup', 'Setup assistant'],
            ['ocr', 'Invoice & list OCR'],
            ['insights', 'Insights & forecast'],
          ] as Array<[AiTab, string]>
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`whitespace-nowrap rounded-md px-3.5 py-1.5 text-xs font-medium ${
              tab === k
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Chat & Voice Tab */}
      {tab === 'chat' && (
        <div className="flex h-[560px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex-1 space-y-4 overflow-y-auto p-5">
            {messages.length === 0 ? (
              <div className="mx-auto max-w-lg py-10 text-center">
                <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                  Ask about {currentBusiness.name}'s recorded data
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Responses are grounded strictly in pre-computed totals authorized for your role ({currentUser.role.replace('_', ' ')}).
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  {[
                    'What were my sales today?',
                    'Which products sold the most?',
                    'Which items need restocking?',
                    'Show my highest-selling category.',
                  ].map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => sendChat(q)}
                      className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((m, i) => (
                <div
                  key={i}
                  className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[80%] whitespace-pre-wrap rounded-xl px-4 py-2.5 text-sm leading-relaxed ${
                      m.role === 'user'
                        ? 'bg-blue-600 text-white'
                        : 'border border-slate-200 bg-slate-50 text-slate-900 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100'
                    }`}
                  >
                    {m.text}
                  </div>
                </div>
              ))
            )}
            {chatLoading && (
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Thinking...</span>
              </div>
            )}
          </div>

          {pendingVoiceCmd && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-4 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-950">
              <span>
                Proposed action: <strong>{pendingVoiceCmd.summary}</strong>
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={confirmVoiceAction}
                  className="h-7 rounded-md bg-blue-600 px-3 font-medium text-white hover:bg-blue-700"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setPendingVoiceCmd(null)}
                  className="h-7 rounded-md border border-slate-200 px-2.5 dark:border-slate-700"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {chatError && (
            <div className="border-t border-red-200 bg-red-50 px-4 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300">
              {chatError}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendChat();
            }}
            className="flex items-center gap-2 border-t border-slate-200 p-3 dark:border-slate-800"
          >
            <button
              type="button"
              onClick={toggleVoiceCapture}
              title="Speak a POS command"
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${
                listening
                  ? 'border-red-500 bg-red-50 text-red-600 dark:bg-red-950/40'
                  : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
              aria-label="Voice command"
            >
              {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder='Ask a question or speak a command like "Add two Oxford shirts"...'
              className="h-10 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-sm focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
            />
            <button
              type="submit"
              disabled={!chatInput.trim() || chatLoading}
              className="flex h-10 items-center gap-1.5 whitespace-nowrap rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-40"
            >
              <Send className="h-3.5 w-3.5" />
              <span>Send</span>
            </button>
          </form>
        </div>
      )}

      {/* AI Business Setup Tab */}
      {tab === 'setup' && (
        <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <form onSubmit={runSetupAssistant} className="space-y-3">
            <label className="block text-sm font-medium text-slate-900 dark:text-white">
              Describe your business in plain language
            </label>
            <textarea
              rows={3}
              value={setupPrompt}
              onChange={(e) => setSetupPrompt(e.target.value)}
              placeholder="Example: I run a specialty coffee bar and bakery selling espresso drinks with milk options, whole bean bags by weight, and pastries for dine-in and takeaway."
              className="w-full rounded-lg border border-slate-200 bg-white p-3 text-sm focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
            />
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-slate-500">
                Nothing is changed until you review and approve the suggested configuration.
              </span>
              <button
                type="submit"
                disabled={setupLoading || !setupPrompt.trim()}
                className="flex h-9 items-center gap-2 whitespace-nowrap rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-40"
              >
                {setupLoading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Generate draft setup</span>
              </button>
            </div>
          </form>

          {setupError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300">
              {setupError}
            </div>
          )}

          {proposal && (
            <div className="space-y-4 border-t border-slate-200 pt-5 text-xs dark:border-slate-800">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    Draft: {proposal.suggestedName || currentBusiness.name}
                  </h2>
                  <p className="mt-0.5 text-slate-600 dark:text-slate-400">{proposal.summary}</p>
                  <p className="mt-1 text-slate-500">
                    Layout: {proposal.billingLayout} · Inventory:{' '}
                    {proposal.trackInventory ? 'Enabled' : 'Disabled'} · Draft tax:{' '}
                    {proposal.suggestedTaxRate ?? 0}% · Modes: {(proposal.orderModes ?? []).join(', ')}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      applyAiSetupProposal(proposal, 'merge');
                      setProposal(null);
                    }}
                    className="h-9 whitespace-nowrap rounded-lg border border-slate-300 px-3.5 font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    Approve & merge
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      applyAiSetupProposal(proposal, 'replace');
                      setProposal(null);
                    }}
                    className="flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-blue-600 px-3.5 font-semibold text-white hover:bg-blue-700"
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>Approve & replace catalog</span>
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                <table className="w-full text-left">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                      <th className="px-3 py-2 font-medium">Suggested item</th>
                      <th className="px-3 py-2 font-medium">Category</th>
                      <th className="px-3 py-2 font-medium">Unit</th>
                      <th className="px-3 py-2 font-medium">Variants</th>
                      <th className="px-3 py-2 text-right font-medium">Editable draft price</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {(proposal.products ?? []).map((p, i) => (
                      <tr key={i}>
                        <td className="px-3 py-2 font-medium">{p.name}</td>
                        <td className="px-3 py-2 text-slate-500">{p.categoryName}</td>
                        <td className="px-3 py-2 text-slate-500">{p.unit || 'pcs'}</td>
                        <td className="px-3 py-2 text-slate-500">
                          {(p.variants ?? []).map((v) => `${v.name}: ${v.options.join('/')}`).join(' · ') || '—'}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <input
                            type="number"
                            step="0.01"
                            value={p.suggestedPrice}
                            onChange={(e) => {
                              const nextVal = parseFloat(e.target.value) || 0;
                              setProposal((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      products: (prev.products ?? []).map((item, idx) =>
                                        idx === i ? { ...item, suggestedPrice: nextVal } : item
                                      ),
                                    }
                                  : null
                              );
                            }}
                            className="h-7 w-20 rounded border border-slate-200 bg-white px-2 text-right font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {(proposal.recommendedReports ?? []).length > 0 && (
                <div className="text-slate-600 dark:text-slate-400">
                  Recommended reports: {proposal.recommendedReports?.join(' · ')}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Invoice / List OCR Tab */}
      {tab === 'ocr' && (
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 text-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <div className="mb-1.5 font-medium text-slate-800 dark:text-slate-200">
                Upload supplier invoice or product sheet photo
              </div>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                onChange={handleOcrFile}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="flex h-32 w-full flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 text-slate-600 hover:border-blue-500 hover:text-blue-600 dark:border-slate-700 dark:text-slate-400"
              >
                <Upload className="h-5 w-5" />
                <span className="mt-2 font-medium">
                  {ocrImage ? ocrImage.name : 'Choose JPG, PNG, or WebP image'}
                </span>
              </button>
            </div>
            <div>
              <div className="mb-1.5 font-medium text-slate-800 dark:text-slate-200">
                Or paste supplier bill / price list text
              </div>
              <textarea
                rows={5}
                value={ocrText}
                onChange={(e) => setOcrText(e.target.value)}
                placeholder={'Cotton Canvas Tote - 25 pcs @ $6.50 cost (sell $16)\nBrass Keyring - 40 pcs @ $3.00 cost (sell $9)'}
                className="h-32 w-full rounded-lg border border-slate-200 bg-white p-3 text-xs focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={ocrLoading || (!ocrImage && !ocrText.trim())}
              onClick={runOcr}
              className="flex h-9 items-center gap-2 rounded-lg bg-blue-600 px-4 font-semibold text-white hover:bg-blue-700 disabled:opacity-40"
            >
              {ocrLoading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Extract items for review</span>
            </button>
          </div>

          {ocrError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300">
              {ocrError}
            </div>
          )}

          {ocrRows.length > 0 && (
            <div className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-semibold">
                    Verify extracted rows ({ocrRows.length})
                  </span>
                  {ocrMeta.supplierName ? ` · ${ocrMeta.supplierName}` : ''}
                  {ocrMeta.invoiceRef ? ` · ${ocrMeta.invoiceRef}` : ''}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const count = bulkImportProducts(
                      ocrRows.map((r) => ({
                        name: r.name,
                        categoryName: r.categoryName || 'General',
                        sku: r.sku,
                        unit: (VALID_UNITS.includes(r.unit as ProductUnit) ? r.unit : 'pcs') as ProductUnit,
                        purchasePrice: Number(r.purchasePrice) || 0,
                        sellingPrice: Number(r.sellingPrice) || 0,
                        stockQty: Number(r.quantity) || 0,
                      }))
                    );
                    if (count > 0) {
                      logAiAction('ocr', `Imported ${count} verified OCR rows`, true);
                      setOcrRows([]);
                      setOcrText('');
                      setOcrImage(null);
                    }
                  }}
                  className="h-9 rounded-lg bg-blue-600 px-4 font-semibold text-white hover:bg-blue-700"
                >
                  Import verified rows
                </button>
              </div>
              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                <table className="w-full text-left">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                      <th className="px-2 py-2">Name</th>
                      <th className="px-2 py-2">Category</th>
                      <th className="px-2 py-2">Qty</th>
                      <th className="px-2 py-2">Cost ({cur})</th>
                      <th className="px-2 py-2">Sell ({cur})</th>
                      <th className="px-2 py-2">Note</th>
                      <th className="px-2 py-2" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {ocrRows.map((row, idx) => (
                      <tr key={idx}>
                        <td className="p-1.5">
                          <input
                            value={row.name}
                            onChange={(e) =>
                              setOcrRows((prev) =>
                                prev.map((r, i) => (i === idx ? { ...r, name: e.target.value } : r))
                              )
                            }
                            className="h-8 w-44 rounded border border-slate-200 bg-transparent px-2 dark:border-slate-700"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            value={row.categoryName}
                            onChange={(e) =>
                              setOcrRows((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, categoryName: e.target.value } : r
                                )
                              )
                            }
                            className="h-8 w-28 rounded border border-slate-200 bg-transparent px-2 dark:border-slate-700"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="number"
                            value={row.quantity}
                            onChange={(e) =>
                              setOcrRows((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, quantity: parseFloat(e.target.value) || 0 } : r
                                )
                              )
                            }
                            className="h-8 w-16 rounded border border-slate-200 bg-transparent px-2 font-mono tabular-nums dark:border-slate-700"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="number"
                            step="0.01"
                            value={row.purchasePrice}
                            onChange={(e) =>
                              setOcrRows((prev) =>
                                prev.map((r, i) =>
                                  i === idx
                                    ? { ...r, purchasePrice: parseFloat(e.target.value) || 0 }
                                    : r
                                )
                              )
                            }
                            className="h-8 w-20 rounded border border-slate-200 bg-transparent px-2 font-mono tabular-nums dark:border-slate-700"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="number"
                            step="0.01"
                            value={row.sellingPrice}
                            onChange={(e) =>
                              setOcrRows((prev) =>
                                prev.map((r, i) =>
                                  i === idx
                                    ? { ...r, sellingPrice: parseFloat(e.target.value) || 0 }
                                    : r
                                )
                              )
                            }
                            className="h-8 w-20 rounded border border-slate-200 bg-transparent px-2 font-mono tabular-nums dark:border-slate-700"
                          />
                        </td>
                        <td className="p-1.5 text-[11px] text-slate-500">
                          {row.verificationNote || '—'}
                        </td>
                        <td className="p-1.5">
                          <button
                            type="button"
                            onClick={() => setOcrRows((prev) => prev.filter((_, i) => i !== idx))}
                            className="text-slate-400 hover:text-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Insights & Forecasting Tab */}
      {tab === 'insights' && (
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold">
                Sales insights & 7-day demand estimate
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Analyzes {businessContext.totalOrdersCount} completed orders ({formatMoney(businessContext.totalRevenue, cur)} total revenue).
              </p>
            </div>
            <button
              type="button"
              disabled={insightsLoading}
              onClick={runInsights}
              className="flex h-9 items-center gap-2 whitespace-nowrap rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-40"
            >
              {insightsLoading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{insights ? 'Refresh analysis' : 'Generate insights'}</span>
            </button>
          </div>

          {insightsError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300">
              {insightsError}
            </div>
          )}

          {insights && (
            <div className="space-y-5 border-t border-slate-200 pt-5 dark:border-slate-800">
              {insights.executiveSummary && (
                <p className="text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                  {insights.executiveSummary}
                </p>
              )}

              {insights.nextSevenDaysEstimate && (
                <div className="grid grid-cols-1 divide-y divide-slate-200 rounded-lg border border-slate-200 sm:grid-cols-3 sm:divide-y-0 sm:divide-x dark:divide-slate-800 dark:border-slate-800">
                  <div className="p-4">
                    <div className="text-xs text-slate-500">Conservative 7-day estimate</div>
                    <div className="mt-1 font-mono text-lg font-semibold tabular-nums">
                      {insights.nextSevenDaysEstimate.lowEstimate}
                    </div>
                  </div>
                  <div className="p-4">
                    <div className="text-xs text-slate-500">Expected 7-day estimate</div>
                    <div className="mt-1 font-mono text-lg font-semibold text-blue-600 tabular-nums dark:text-blue-400">
                      {insights.nextSevenDaysEstimate.expectedEstimate}
                    </div>
                  </div>
                  <div className="p-4">
                    <div className="text-xs text-slate-500">Upper 7-day estimate</div>
                    <div className="mt-1 font-mono text-lg font-semibold tabular-nums">
                      {insights.nextSevenDaysEstimate.highEstimate}
                    </div>
                  </div>
                </div>
              )}
              {insights.forecastDisclaimer && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Estimate notice: {insights.forecastDisclaimer}
                </p>
              )}

              {(insights.highlights ?? []).length > 0 && (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {insights.highlights?.map((h, i) => (
                    <div key={i} className="border-t border-slate-200 pt-3 dark:border-slate-800">
                      <div className="text-xs text-slate-500 capitalize">{h.category}</div>
                      <div className="mt-0.5 text-sm font-semibold text-slate-900 dark:text-white">
                        {h.title}
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                        {h.detail}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {(insights.restockRecommendations ?? []).length > 0 && (
                <div>
                  <h3 className="mb-2 text-xs font-semibold text-slate-900 dark:text-white">
                    Suggested restock watchlist
                  </h3>
                  <div className="divide-y divide-slate-100 border-y border-slate-200 text-xs dark:divide-slate-800 dark:border-slate-800">
                    {insights.restockRecommendations?.map((r, i) => (
                      <div key={i} className="flex items-center justify-between gap-4 py-2.5">
                        <div>
                          <div className="font-medium">{r.productName}</div>
                          <div className="text-slate-500">{r.reason}</div>
                        </div>
                        <div className="shrink-0 text-right font-mono tabular-nums">
                          <div>On hand: {r.currentStock}</div>
                          <div className="text-blue-600 dark:text-blue-400">
                            Order ~{r.suggestedOrderQty}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
