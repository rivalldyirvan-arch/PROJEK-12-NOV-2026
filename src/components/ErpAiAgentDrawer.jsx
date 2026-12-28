import React, { useState, useEffect, useRef } from 'react';
import {
  Sparkles,
  X,
  Send,
  Settings,
  ImagePlus,
  ArrowRight,
  RotateCcw,
  FilePlus2,
  CheckCircle2,
  Loader2,
  KeyRound,
  GripHorizontal,
  ChevronDown,
  ChevronUp,
  Maximize2,
  Minimize2
} from 'lucide-react';
import {
  buildErpLiveSnapshot,
  answerWithLocalErpEngine,
  buildDraftPrPayloadFromOcr
} from '../lib/erpAiAgentService';
import { savePurchaseRequest } from '../lib/databaseService';
import { formatRupiah } from '../lib/taxRules';
import { useAuth } from '../lib/authContext';

const STORAGE_KEY_GEMINI = 'erp_ai_agent_gemini_key_v1';
const STORAGE_KEY_BTN_POS = 'erp_ai_agent_btn_pos_v1';
const STORAGE_KEY_WIN_POS = 'erp_ai_agent_win_pos_v1';
const GEMINI_DIRECT_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent';

function clampPos(x, y, elWidth, elHeight) {
  if (typeof window === 'undefined') return { x, y };
  const pad = 12;
  const maxX = Math.max(pad, window.innerWidth - elWidth - pad);
  const maxY = Math.max(pad, window.innerHeight - elHeight - pad);
  return {
    x: Math.min(Math.max(pad, x), maxX),
    y: Math.min(Math.max(pad, y), maxY)
  };
}

const QUICK_PROMPTS = [
  'Audit Arus Kas & Laporan Keuangan',
  'Ringkasan keuangan hari ini',
  'Cek saldo Kas & Bank',
  'Piutang & invoice jatuh tempo',
  'PR menunggu approval & hutang',
  'Status Tour & Booking',
  'Cek keseimbangan Neraca Saldo',
  'Ringkasan Karyawan & Payroll',
  'Posisi Pajak PPN & PPh'
];

function renderFormattedText(text) {
  const lines = String(text || '').split('\n');
  return lines.map((line, idx) => {
    const parts = line.split(/(\*\*[^*]+\*\*)/g);
    return (
      <div key={idx} className={line.trim() === '' ? 'h-2' : 'leading-relaxed'}>
        {parts.map((part, pIdx) => {
          if (part.startsWith('**') && part.endsWith('**')) {
            return (
              <strong key={pIdx} className="font-bold text-slate-900">
                {part.slice(2, -2)}
              </strong>
            );
          }
          if (part.startsWith('_') && part.endsWith('_') && part.length > 2) {
            return (
              <em key={pIdx} className="text-slate-500 text-[11px]">
                {part.slice(1, -1)}
              </em>
            );
          }
          return <span key={pIdx}>{part}</span>;
        })}
      </div>
    );
  });
}

export default function ErpAiAgentDrawer({
  erpData,
  vendorList = [],
  productList = [],
  purchaseRequests = [],
  currentUser = null,
  onNavigateTab,
  onRefresh,
  showToast
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [showSettings, setShowSettings] = useState(false);

  // Draggable positions (persisted in localStorage)
  const [btnPos, setBtnPos] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY_BTN_POS) || 'null');
      if (saved && typeof saved.x === 'number' && typeof saved.y === 'number') {
        return clampPos(saved.x, saved.y, 180, 48);
      }
    } catch {
      // ignore
    }
    if (typeof window !== 'undefined') {
      return { x: Math.max(16, window.innerWidth - 196), y: Math.max(16, window.innerHeight - 68) };
    }
    return { x: 24, y: 24 };
  });

  const [winPos, setWinPos] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY_WIN_POS) || 'null');
      if (saved && typeof saved.x === 'number' && typeof saved.y === 'number') {
        return clampPos(saved.x, saved.y, 440, 560);
      }
    } catch {
      // ignore
    }
    if (typeof window !== 'undefined') {
      return { x: Math.max(16, window.innerWidth - 460), y: Math.max(20, window.innerHeight - 610) };
    }
    return { x: 24, y: 24 };
  });

  const dragRef = useRef({ active: false, target: null, startX: 0, startY: 0, origX: 0, origY: 0, moved: false });
  const winBoxRef = useRef(null);

  useEffect(() => {
    const handlePointerMove = (e) => {
      const d = dragRef.current;
      if (!d.active) return;
      const dx = e.clientX - d.startX;
      const dy = e.clientY - d.startY;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
        d.moved = true;
      }
      if (!d.moved) return;

      if (d.target === 'button') {
        const next = clampPos(d.origX + dx, d.origY + dy, 185, 48);
        setBtnPos(next);
      } else if (d.target === 'window') {
        const rect = winBoxRef.current?.getBoundingClientRect();
        const w = rect?.width || (isExpanded ? 740 : 440);
        const h = rect?.height || (isCollapsed ? 58 : 580);
        const next = clampPos(d.origX + dx, d.origY + dy, w, h);
        setWinPos(next);
      }
    };

    const handlePointerUp = () => {
      const d = dragRef.current;
      if (!d.active) return;
      const wasTarget = d.target;
      const wasMoved = d.moved;
      d.active = false;
      d.target = null;

      if (wasMoved) {
        try {
          if (wasTarget === 'button') {
            setBtnPos(curr => {
              localStorage.setItem(STORAGE_KEY_BTN_POS, JSON.stringify(curr));
              return curr;
            });
          } else if (wasTarget === 'window') {
            setWinPos(curr => {
              localStorage.setItem(STORAGE_KEY_WIN_POS, JSON.stringify(curr));
              return curr;
            });
          }
        } catch {
          // ignore
        }
      }
    };

    const handleResize = () => {
      setBtnPos(curr => clampPos(curr.x, curr.y, 185, 48));
      setWinPos(curr => clampPos(curr.x, curr.y, isExpanded ? 740 : 440, isCollapsed ? 58 : 580));
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('resize', handleResize);
    };
  }, [isCollapsed, isExpanded]);

  const startDrag = (target, e) => {
    // Jangan mulai drag jika klik berasal dari tombol aksi di dalam header
    if (target === 'window' && e.target.closest('button')) return;
    e.preventDefault();
    const orig = target === 'button' ? btnPos : winPos;
    dragRef.current = {
      active: true,
      target,
      startX: e.clientX,
      startY: e.clientY,
      origX: orig.x,
      origY: orig.y,
      moved: false
    };
  };

  const handleToggleExpand = () => {
    setIsCollapsed(false);
    setIsExpanded(prev => {
      const next = !prev;
      const nextW = next ? Math.min(760, window.innerWidth - 24) : 440;
      const nextH = next ? Math.min(window.innerHeight - 36, 760) : 580;
      setWinPos(curr => clampPos(curr.x, curr.y, nextW, nextH));
      return next;
    });
  };
  const { getAccessToken } = useAuth();
  const [serverGeminiConfigured, setServerGeminiConfigured] = useState(false);
  const [customApiKey, setCustomApiKey] = useState(() => {
    try {
      return localStorage.getItem(STORAGE_KEY_GEMINI) || '';
    } catch {
      return '';
    }
  });
  const [apiKeyDraft, setApiKeyDraft] = useState(customApiKey);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [savingDraftId, setSavingDraftId] = useState(null);
  const [messages, setMessages] = useState([
    {
      id: 'welcome',
      role: 'assistant',
      mode: 'smart-erp',
      text:
        'Halo! Saya **AI Agent Finance & Travel ERP** Anda.\n' +
        'Saya terhubung langsung ke data live **Kas/Bank, Penjualan, Pembelian, Tour, Payroll, Pajak, & Jurnal Umum**.\n\n' +
        'Pilih pertanyaan cepat di bawah, ketik pertanyaan bebas, atau **upload foto nota/invoice** untuk membuat **Draft Pengajuan Pembelian (PR)** otomatis.',
      actions: [
        { label: 'Ringkasan Keuangan', prompt: 'Ringkasan keuangan hari ini' },
        { label: 'Cek Neraca Saldo', prompt: 'Cek keseimbangan Neraca Saldo' }
      ]
    }
  ]);

  const endRef = useRef(null);
  const fileInputRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return;
    getAccessToken().then((token) => {
      if (!token) return;
      fetch('/api/ai-agent', {
        headers: { Authorization: `Bearer ${token}` }
      })
        .then(r => (r.ok ? r.json() : null))
        .then(d => {
          if (d?.configured) setServerGeminiConfigured(true);
        })
        .catch(() => {});
    });
  }, [isOpen, getAccessToken]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isOpen]);

  const isGeminiActive = serverGeminiConfigured || Boolean(customApiKey.trim());

  const handleSaveApiKey = (e) => {
    e.preventDefault();
    const trimmed = apiKeyDraft.trim();
    setCustomApiKey(trimmed);
    try {
      if (trimmed) localStorage.setItem(STORAGE_KEY_GEMINI, trimmed);
      else localStorage.removeItem(STORAGE_KEY_GEMINI);
    } catch {
      // ignore storage errors
    }
    setShowSettings(false);
    showToast?.(
      trimmed ? 'Gemini API Key tersimpan. Mode Gemini AI Pro aktif!' : 'API Key dihapus. Menggunakan Mode Smart ERP lokal.',
      'success'
    );
  };

  const callGeminiDirectChat = async (userText, snapshot, history) => {
    const systemInstruction =
      'Anda adalah AI Finance, Tax & Travel ERP Agent berbahasa Indonesia. ' +
      'Jawab ringkas, profesional, berbasis poin, dan SELALU gunakan angka persis dari DATA ERP REAL-TIME berikut tanpa mengarang angka:\n' +
      JSON.stringify(snapshot);
    const resp = await fetch(`${GEMINI_DIRECT_ENDPOINT}?key=${encodeURIComponent(customApiKey.trim())}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemInstruction }] },
        contents: [
          ...history.slice(-6).map(h => ({
            role: h.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: String(h.text || '') }]
          })),
          { role: 'user', parts: [{ text: userText }] }
        ],
        generationConfig: { temperature: 0.2, maxOutputTokens: 1024 }
      })
    });
    const data = await resp.json();
    if (!resp.ok) throw new Error(data?.error?.message || 'Gagal menghubungi Gemini API');
    return data?.candidates?.[0]?.content?.parts?.map(p => p.text).filter(Boolean).join('\n') || '';
  };

  const handleSend = async (overrideText) => {
    const text = String(overrideText ?? input).trim();
    if (!text || isLoading) return;
    setInput('');

    const userMsg = { id: `u-${Date.now()}`, role: 'user', text };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setIsLoading(true);

    try {
      // Selalu siapkan snapshot live & jawaban deterministik sebagai fallback + tombol aksi
      const localResult = answerWithLocalErpEngine(text, erpData);
      const snapshot = buildErpLiveSnapshot(erpData);

      if (isGeminiActive) {
        try {
          const token = await getAccessToken();
          const resp = await fetch('/api/ai-agent', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(token ? { Authorization: `Bearer ${token}` } : {})
            },
            body: JSON.stringify({
              mode: 'chat',
              message: text,
              history: nextHistory.slice(-6).map(m => ({ role: m.role, text: m.text })),
              erpSnapshot: snapshot
            })
          });

          if (resp.ok) {
            const data = await resp.json();
            if (data?.text) {
              setMessages(prev => [
                ...prev,
                {
                  id: `a-${Date.now()}`,
                  role: 'assistant',
                  mode: 'gemini-pro',
                  text: data.text,
                  actions: localResult.actions
                }
              ]);
              return;
            }
          } else if (resp.status === 404 && customApiKey.trim()) {
            // Vite dev localhost tidak menjalankan /api/* -> panggil Gemini langsung
            const directText = await callGeminiDirectChat(text, snapshot, nextHistory);
            if (directText) {
              setMessages(prev => [
                ...prev,
                {
                  id: `a-${Date.now()}`,
                  role: 'assistant',
                  mode: 'gemini-pro',
                  text: directText,
                  actions: localResult.actions
                }
              ]);
              return;
            }
          }
        } catch (err) {
          console.warn('Gemini AI fallback ke Smart ERP Engine:', err?.message);
        }
      }

      // Mode Smart ERP Lokal (instan, 100% akurat tanpa biaya API)
      setMessages(prev => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          mode: 'smart-erp',
          text: localResult.text,
          actions: localResult.actions
        }
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleUploadReceipt = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showToast?.('Pilih file gambar nota/invoice (JPG, PNG, WebP).', 'error');
      return;
    }
    if (!isGeminiActive) {
      setShowSettings(true);
      showToast?.('Fitur OCR Foto Nota membutuhkan Gemini API Key (gratis di Google AI Studio).', 'info');
      return;
    }

    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result || '');
      const base64 = dataUrl.split(',')[1] || '';
      const userMsg = {
        id: `u-ocr-${Date.now()}`,
        role: 'user',
        text: `📷 Memindai nota/invoice: **${file.name}**`
      };
      setMessages(prev => [...prev, userMsg]);
      setIsLoading(true);

      try {
        let extracted = null;
        const token = await getAccessToken();
        const resp = await fetch('/api/ai-agent', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {})
          },
          body: JSON.stringify({
            mode: 'ocr_receipt',
            imageBase64: base64,
            mimeType: file.type
          })
        });

        if (resp.ok) {
          const data = await resp.json();
          extracted = data.extracted;
        } else if (resp.status === 404 && customApiKey.trim()) {
          // Localhost direct Gemini Vision call
          const ocrPrompt =
            'Ekstrak data nota/invoice pembelian ini ke JSON SAJA tanpa markdown: ' +
            '{"vendorName":"","invoiceNumber":"","invoiceDate":"YYYY-MM-DD","title":"","totalAmount":0,"items":[{"description":"","qty":1,"unitPrice":0,"ppnRate":0}],"notes":""}';
          const gResp = await fetch(`${GEMINI_DIRECT_ENDPOINT}?key=${encodeURIComponent(customApiKey.trim())}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [
                {
                  role: 'user',
                  parts: [
                    { text: ocrPrompt },
                    { inline_data: { mime_type: file.type, data: base64 } }
                  ]
                }
              ],
              generationConfig: { temperature: 0.1, responseMimeType: 'application/json' }
            })
          });
          const gData = await gResp.json();
          if (!gResp.ok) throw new Error(gData?.error?.message || 'Gagal OCR Gemini');
          const rawText = gData?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
          extracted = JSON.parse(rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim());
        } else {
          const errData = await resp.json().catch(() => ({}));
          throw new Error(errData.error || 'Gagal memindai nota.');
        }

        const prDraft = buildDraftPrPayloadFromOcr(extracted, {
          vendorList,
          productList,
          purchaseRequests,
          currentUser
        });

        setMessages(prev => [
          ...prev,
          {
            id: `a-ocr-${Date.now()}`,
            role: 'assistant',
            mode: 'gemini-pro',
            text:
              `✅ **Nota berhasil dipindai oleh AI OCR!**\n` +
              `• **Vendor**: ${prDraft.vendorName}\n` +
              `• **Tanggal**: ${prDraft.requestDate}\n` +
              `• **Judul**: ${prDraft.title}\n` +
              `• **Total Estimasi**: ${formatRupiah(prDraft.totalPayable)} (${prDraft.items.length} item)\n\n` +
              `Klik tombol di bawah untuk menyimpannya sebagai **Draft Pengajuan Pembelian (PR)** (aman, belum diposting ke jurnal sampai Anda klik Approve).`,
            ocrDraft: prDraft,
            ocrSaved: false
          }
        ]);
      } catch (err) {
        setMessages(prev => [
          ...prev,
          {
            id: `a-err-${Date.now()}`,
            role: 'assistant',
            mode: 'smart-erp',
            text: `⚠️ Gagal memindai nota: ${err?.message || 'Terjadi kesalahan.'}`
          }
        ]);
      } finally {
        setIsLoading(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveOcrDraftPr = async (msgId, prDraft) => {
    setSavingDraftId(msgId);
    try {
      await savePurchaseRequest(prDraft);
      setMessages(prev =>
        prev.map(m => (m.id === msgId ? { ...m, ocrSaved: true } : m))
      );
      showToast?.(`Draft ${prDraft.requestNumber} berhasil dibuat dari hasil OCR AI!`, 'success');
      await onRefresh?.();
    } catch (err) {
      showToast?.(err?.message || 'Gagal menyimpan Draft PR.', 'error');
    } finally {
      setSavingDraftId(null);
    }
  };

  const handleResetChat = () => {
    setMessages(prev => prev.slice(0, 1));
  };

  return (
    <>
      {/* Draggable Floating Launcher Button */}
      {!isOpen && (
        <button
          type="button"
          onPointerDown={e => startDrag('button', e)}
          onClick={() => {
            if (dragRef.current.moved) {
              dragRef.current.moved = false;
              return;
            }
            setIsOpen(true);
            setIsCollapsed(false);
            setWinPos(curr => clampPos(curr.x, curr.y, isExpanded ? 740 : 440, 580));
          }}
          style={{ left: `${btnPos.x}px`, top: `${btnPos.y}px` }}
          title="Klik untuk buka AI Agent ERP • Seret untuk memindahkan posisi"
          className="fixed z-[65] flex items-center gap-2 px-4 py-3 rounded-full bg-gradient-to-r from-indigo-600 via-violet-600 to-emerald-600 text-white shadow-xl hover:shadow-2xl transition-shadow text-xs font-extrabold border border-white/20 cursor-grab active:cursor-grabbing select-none touch-none"
        >
          <GripHorizontal className="w-3.5 h-3.5 text-white/70" />
          <Sparkles className="w-4 h-4 animate-pulse" />
          <span>AI Agent ERP</span>
          <span className="px-1.5 py-0.5 rounded-full bg-white/20 text-[10px] font-bold">
            {isGeminiActive ? 'Gemini' : 'Live'}
          </span>
        </button>
      )}

      {/* Draggable, Collapsible & Expandable Floating Window */}
      {isOpen && (
        <div
          ref={winBoxRef}
          style={{
            left: `${winPos.x}px`,
            top: `${winPos.y}px`,
            width: isCollapsed
              ? '340px'
              : isExpanded
                ? 'min(760px, calc(100vw - 24px))'
                : 'min(440px, calc(100vw - 24px))',
            height: isCollapsed
              ? 'auto'
              : isExpanded
                ? 'min(85vh, calc(100vh - 28px))'
                : 'min(590px, calc(100vh - 28px))'
          }}
          className="fixed z-[75] bg-white rounded-2xl shadow-2xl border border-slate-300/90 flex flex-col overflow-hidden"
        >
          {/* Draggable Sticky Header */}
          <div
            onPointerDown={e => startDrag('window', e)}
            title="Seret header ini untuk memindahkan posisi jendela AI Agent"
            className="px-3.5 py-3 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white flex items-center justify-between gap-2 shrink-0 cursor-grab active:cursor-grabbing select-none touch-none"
          >
            <div className="flex items-center gap-2 min-w-0">
              <GripHorizontal className="w-4 h-4 text-slate-400 shrink-0" />
              <div className="p-1.5 rounded-lg bg-indigo-500/20 border border-indigo-400/30 shrink-0">
                <Sparkles className="w-3.5 h-3.5 text-emerald-300" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h3 className="text-xs font-extrabold truncate">AI Agent ERP</h3>
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold shrink-0 ${
                      isGeminiActive
                        ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/30'
                        : 'bg-sky-500/25 text-sky-200 border border-sky-400/30'
                    }`}
                  >
                    {isGeminiActive ? 'Gemini Pro' : 'Live'}
                  </span>
                </div>
                {!isCollapsed && (
                  <p className="text-[10px] text-slate-300 truncate">
                    Seret header untuk geser • Terhubung real-time ke ERP
                  </p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-0.5 shrink-0">
              {!isCollapsed && (
                <>
                  <button
                    type="button"
                    onClick={() => setShowSettings(s => !s)}
                    title="Pengaturan Gemini API Key"
                    className={`p-1.5 rounded-lg transition-colors ${showSettings ? 'bg-white/20 text-white' : 'text-slate-300 hover:bg-white/10'}`}
                  >
                    <Settings className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleResetChat}
                    title="Bersihkan percakapan"
                    className="p-1.5 rounded-lg text-slate-300 hover:bg-white/10 transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleToggleExpand}
                    title={isExpanded ? 'Kecilkan ukuran jendela' : 'Perbesar (Expand) jendela'}
                    className="p-1.5 rounded-lg text-slate-300 hover:bg-white/10 transition-colors"
                  >
                    {isExpanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setIsCollapsed(c => !c)}
                title={isCollapsed ? 'Buka kembali (Expand)' : 'Lipat (Collapse)'}
                className="p-1.5 rounded-lg text-slate-300 hover:bg-white/10 transition-colors"
              >
                {isCollapsed ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                title="Tutup ke tombol floating"
                className="p-1.5 rounded-lg text-slate-300 hover:bg-rose-500/30 hover:text-white transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {!isCollapsed && (
            <>
              {/* Optional Settings Panel */}
              {showSettings && (
                <form
                  onSubmit={handleSaveApiKey}
                  className="p-4 bg-indigo-50/70 border-b border-indigo-200 space-y-2.5 text-xs shrink-0"
                >
                  <div className="flex items-center gap-1.5 font-bold text-indigo-950">
                    <KeyRound className="w-3.5 h-3.5 text-indigo-600" />
                    <span>Konfigurasi Mode Gemini AI Pro (Chat Bebas &amp; OCR Foto Nota)</span>
                  </div>
                  {serverGeminiConfigured ? (
                    <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px]">
                      ✅ <strong>GEMINI_API_KEY</strong> sudah aktif di Vercel Environment Variables untuk seluruh tim.
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-600 leading-relaxed">
                      Tanpa API Key, <strong>Mode Smart ERP Live</strong> tetap aktif 100% gratis. Untuk mengaktifkan analisis bebas &amp; <strong>OCR Foto Nota → Draft PR</strong>, masukkan Gemini API Key dari Google AI Studio di bawah ini (atau simpan sebagai <code className="px-1 bg-white rounded">GEMINI_API_KEY</code> di Vercel Env agar aktif untuk seluruh tim).
                    </p>
                  )}
                  <div className="flex gap-2">
                    <input
                      type="password"
                      value={apiKeyDraft}
                      onChange={e => setApiKeyDraft(e.target.value)}
                      placeholder="AIzaSy... (opsional)"
                      className="flex-1 px-3 py-1.5 rounded-lg border border-indigo-200 bg-white text-xs font-mono"
                    />
                    <button
                      type="submit"
                      className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-bold"
                    >
                      Simpan
                    </button>
                  </div>
                </form>
              )}

              {/* Quick Prompt Chips */}
              <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex gap-1.5 overflow-x-auto shrink-0">
                {QUICK_PROMPTS.map(qp => (
                  <button
                    key={qp}
                    type="button"
                    disabled={isLoading}
                    onClick={() => handleSend(qp)}
                    className="px-2.5 py-1 rounded-full bg-white border border-slate-200 hover:border-indigo-400 hover:text-indigo-700 text-[11px] font-semibold text-slate-700 whitespace-nowrap transition-colors shadow-2xs"
                  >
                    {qp}
                  </button>
                ))}
              </div>

              {/* Messages Area */}
              <div className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-slate-50/40">
                {messages.map(msg => (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-xs shadow-2xs ${
                        msg.role === 'user'
                          ? 'bg-indigo-600 text-white rounded-br-sm'
                          : 'bg-white border border-slate-200 text-slate-700 rounded-bl-sm'
                      }`}
                    >
                      {msg.role === 'user' ? (
                        <div className="leading-relaxed">{msg.text}</div>
                      ) : (
                        <div className="space-y-0.5">{renderFormattedText(msg.text)}</div>
                      )}

                      {/* OCR Draft PR Action Card */}
                      {msg.ocrDraft && (
                        <div className="mt-3 pt-2.5 border-t border-slate-200 flex items-center justify-between gap-2">
                          {msg.ocrSaved ? (
                            <div className="flex items-center gap-1.5 text-emerald-700 font-bold text-[11px]">
                              <CheckCircle2 className="w-4 h-4" />
                              <span>Tersimpan sebagai Draft ({msg.ocrDraft.requestNumber})</span>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={savingDraftId === msg.id}
                              onClick={() => handleSaveOcrDraftPr(msg.id, msg.ocrDraft)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px]"
                            >
                              <FilePlus2 className="w-3.5 h-3.5" />
                              <span>{savingDraftId === msg.id ? 'Menyimpan...' : 'Simpan sebagai Draft PR'}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              onNavigateTab?.('purchases');
                              setIsCollapsed(true);
                            }}
                            className="text-[11px] font-bold text-indigo-600 hover:underline"
                          >
                            Buka Modul PR →
                          </button>
                        </div>
                      )}

                      {/* Quick Navigation / Follow-up Actions */}
                      {Array.isArray(msg.actions) && msg.actions.length > 0 && (
                        <div className="mt-2.5 pt-2 border-t border-slate-100 flex flex-wrap gap-1.5">
                          {msg.actions.map((act, aIdx) => (
                            <button
                              key={aIdx}
                              type="button"
                              onClick={() => {
                                if (act.prompt) {
                                  handleSend(act.prompt);
                                } else if (act.tab) {
                                  onNavigateTab?.(act.tab);
                                }
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold text-[11px] transition-colors"
                            >
                              <span>{act.label}</span>
                              <ArrowRight className="w-3 h-3" />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ))}

                {isLoading && (
                  <div className="flex items-center gap-2 text-xs text-slate-500 px-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600" />
                    <span>AI Agent sedang menganalisis data ERP real-time...</span>
                  </div>
                )}
                <div ref={endRef} />
              </div>

              {/* Input Bar */}
              <form
                onSubmit={e => {
                  e.preventDefault();
                  handleSend();
                }}
                className="p-3 bg-white border-t border-slate-200 flex items-center gap-2 shrink-0"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleUploadReceipt}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isLoading}
                  title="Upload foto nota/invoice untuk buat Draft PR otomatis (OCR AI)"
                  className="p-2.5 rounded-xl border border-slate-200 text-slate-600 hover:border-indigo-400 hover:text-indigo-700 hover:bg-indigo-50 transition-colors"
                >
                  <ImagePlus className="w-4 h-4" />
                </button>
                <input
                  type="text"
                  value={input}
                  onChange={e => setInput(e.target.value)}
                  placeholder="Tanya saldo kas, piutang, PR, tour, pajak..."
                  className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:border-indigo-500 text-xs"
                />
                <button
                  type="submit"
                  disabled={isLoading || !input.trim()}
                  className="p-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white transition-colors"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </>
          )}
        </div>
      )}
    </>
  );
}
