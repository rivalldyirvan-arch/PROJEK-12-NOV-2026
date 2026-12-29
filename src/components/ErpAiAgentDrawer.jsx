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

const STORAGE_KEY_BTN_POS = 'erp_ai_agent_btn_pos_v1';
const STORAGE_KEY_WIN_POS = 'erp_ai_agent_win_pos_v1';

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

function renderInline(line, keyPrefix = '') {
  const parts = String(line || '').split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g);
  return parts.map((part, pIdx) => {
    const key = `${keyPrefix}-${pIdx}`;
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={key} className="font-semibold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={key} className="italic text-slate-700">
          {part.slice(1, -1)}
        </em>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code key={key} className="px-1 py-0.5 rounded bg-slate-100 text-slate-800 font-mono text-[10.5px] whitespace-nowrap">
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('_') && part.endsWith('_') && part.length > 2) {
      return (
        <em key={key} className="text-slate-500 text-[11px]">
          {part.slice(1, -1)}
        </em>
      );
    }
    return <span key={key}>{part}</span>;
  });
}

function renderFormattedText(text) {
  const lines = String(text || '').split('\n');
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // Tabel Markdown (| a | b |)
    if (trimmed.startsWith('|') && trimmed.endsWith('|') && i + 1 < lines.length && /^\|[\s:|-]+\|$/.test(lines[i + 1].trim())) {
      const parseRow = (row) => row.trim().slice(1, -1).split('|').map((c) => c.trim());
      const headers = parseRow(lines[i]);
      const rows = [];
      i += 2;
      while (i < lines.length && lines[i].trim().startsWith('|') && lines[i].trim().endsWith('|')) {
        rows.push(parseRow(lines[i]));
        i += 1;
      }
      blocks.push(
        <div key={`tbl-${i}`} className="my-2 overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-[11px] border-collapse">
            <thead className="bg-slate-50 border-b border-slate-200">
              <tr>
                {headers.map((h, hIdx) => (
                  <th key={hIdx} className="px-2 py-1.5 text-left font-semibold text-slate-700 whitespace-nowrap">
                    {renderInline(h, `th-${i}-${hIdx}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r, rIdx) => (
                <tr key={rIdx} className="hover:bg-slate-50/70">
                  {r.map((cell, cIdx) => (
                    <td key={cIdx} className="px-2 py-1.5 text-slate-700 whitespace-nowrap tabular-nums">
                      {renderInline(cell, `td-${i}-${rIdx}-${cIdx}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    if (trimmed === '') {
      blocks.push(<div key={`sp-${i}`} className="h-1.5" />);
    } else if (/^#{1,3}\s+/.test(trimmed)) {
      blocks.push(
        <div key={`hd-${i}`} className="pt-1 pb-0.5 text-[12px] font-bold text-slate-900">
          {renderInline(trimmed.replace(/^#{1,3}\s+/, ''), `hd-${i}`)}
        </div>
      );
    } else if (/^(\*|-|•)\s+/.test(trimmed)) {
      const content = trimmed.replace(/^(\*|-|•)\s+/, '');
      blocks.push(
        <div key={`li-${i}`} className="flex items-start gap-1.5 pl-1 leading-relaxed">
          <span className="text-slate-400 mt-[1px] shrink-0">•</span>
          <span className="min-w-0 flex-1">{renderInline(content, `li-${i}`)}</span>
        </div>
      );
    } else {
      blocks.push(
        <div key={`p-${i}`} className="leading-relaxed">
          {renderInline(line, `p-${i}`)}
        </div>
      );
    }
    i += 1;
  }

  return blocks;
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
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [loadingStatus, setLoadingStatus] = useState('AI Agent sedang menganalisis data ERP real-time...');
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

  // Hapus sisa customApiKey lama dari localStorage jika pernah tersimpan (Revisi #9)
  useEffect(() => {
    try {
      localStorage.removeItem('erp_ai_agent_gemini_key_v1');
    } catch {
      // ignore
    }
  }, []);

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
  }, [messages, isOpen, isLoading, loadingStatus]);

  const isGeminiActive = serverGeminiConfigured;

  const handleSend = async (overrideText) => {
    const text = String(overrideText ?? input).trim();
    if (!text || isLoading) return;
    setInput('');

    const userMsg = { id: `u-${Date.now()}`, role: 'user', text };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setIsLoading(true);
    setLoadingStatus('AI Agent sedang menganalisis data ERP real-time...');

    const retryDelaysMs = [3000, 5000, 8000, 12000, 15000];
    const isBusyResponse = (status, data) =>
      status === 503 ||
      data?.code === 'AI_BUSY' ||
      /high demand|overloaded|server ai sedang ramai/i.test(String(data?.error || ''));

    try {
      const token = await getAccessToken();
      if (!token) {
        setMessages(prev => [
          ...prev,
          {
            id: `a-err-${Date.now()}`,
            role: 'assistant',
            mode: 'error',
            text: 'Sesi login tidak ditemukan. Silakan login kembali untuk menggunakan AI Agent.'
          }
        ]);
        return;
      }

      let resp = null;
      let data = {};

      for (let attempt = 0; attempt <= retryDelaysMs.length; attempt++) {
        resp = await fetch('/api/ai-agent', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({
            mode: 'chat',
            message: text,
            history: nextHistory.slice(-6).map(m => ({ role: m.role, text: m.text }))
          })
        });

        data = await resp.json().catch(() => ({}));
        if (resp.ok && data?.text) {
          break;
        }

        if (isBusyResponse(resp.status, data) && attempt < retryDelaysMs.length) {
          setLoadingStatus(`Mohon menunggu, server AI sedang ramai... (mencoba otomatis ${attempt + 1}/${retryDelaysMs.length})`);
          await new Promise((resolve) => setTimeout(resolve, retryDelaysMs[attempt]));
          continue;
        }

        break;
      }

      if (!resp?.ok || !data?.text) {
        const busyFinal = isBusyResponse(resp?.status, data);
        setMessages(prev => [
          ...prev,
          {
            id: `a-err-${Date.now()}`,
            role: 'assistant',
            mode: 'error',
            text: busyFinal
              ? 'Mohon menunggu sebentar, server AI masih sangat ramai setelah beberapa percobaan otomatis. Silakan kirim ulang beberapa saat lagi.'
              : `Gagal memproses permintaan di server (${resp?.status}): ${data?.error || 'Server AI tidak merespons. Periksa ALLOWED_ORIGINS dan GEMINI_API_KEY di environment server.'}`
          }
        ]);
        return;
      }

      setMessages(prev => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          mode: 'gemini-pro',
          text: data.text,
          actions: Array.isArray(data.clarification?.options)
            ? data.clarification.options.map((opt) => ({ label: opt, prompt: opt }))
            : [],
          pendingDraft: data.pendingDraft || null,
          draftStatus: data.pendingDraft ? 'pending' : null,
          draftResult: null
        }
      ]);
    } catch (err) {
      setMessages(prev => [
        ...prev,
        {
          id: `a-err-${Date.now()}`,
          role: 'assistant',
          mode: 'error',
          text: `Tidak dapat menghubungi server AI (/api/ai-agent): ${err?.message || 'Error jaringan'}`
        }
      ]);
    } finally {
      setIsLoading(false);
      setLoadingStatus('AI Agent sedang menganalisis data ERP real-time...');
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
      showToast?.('Fitur OCR Foto Nota membutuhkan GEMINI_API_KEY di server.', 'info');
      return;
    }

    const consented = window.confirm(
      'PERINGATAN PRIVASI (UU PDP):\n\n' +
      'Fitur OCR akan mengirim gambar ini ke layanan AI server untuk ekstraksi nota pembelian.\n' +
      'JANGAN unggah KTP, paspor, SIM, atau dokumen identitas pribadi lainnya.\n\n' +
      'Apakah Anda memastikan gambar ini HANYA nota/invoice pembelian dan menyetujui pengiriman untuk OCR?'
    );
    if (!consented) {
      showToast?.('Unggah OCR dibatalkan.', 'info');
      return;
    }

    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result || '');
      const base64 = dataUrl.split(',')[1] || '';
      const userMsg = {
        id: `u-ocr-${Date.now()}`,
        role: 'user',
        text: `Memindai nota/invoice: **${file.name}**`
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
            ocrConsentConfirmed: true,
            imageBase64: base64,
            mimeType: file.type
          })
        });

        if (resp.ok) {
          const data = await resp.json();
          extracted = data.extracted;
        } else {
          const errData = await resp.json().catch(() => ({}));
          throw new Error(errData.error || 'OCR membutuhkan GEMINI_API_KEY di server.');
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

  const handleDraftDecision = async (msgId, draftId, decision) => {
    setSavingDraftId(msgId);
    try {
      const token = await getAccessToken();
      if (!token) {
        showToast?.('Sesi login tidak ditemukan. Silakan login kembali.', 'error');
        return;
      }
      const resp = await fetch('/api/ai-agent-confirm', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ draftId, decision })
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.ok) {
        showToast?.(data?.error || 'Gagal memproses draf AI Agent.', 'error');
        return;
      }
      const nextStatus = decision === 'confirm' ? 'confirmed' : 'cancelled';
      setMessages(prev =>
        prev.map(m => (m.id === msgId ? { ...m, draftStatus: nextStatus, draftResult: data.result || null } : m))
      );
      if (decision === 'confirm') {
        showToast?.(`Draft PR ${data.result?.requestNumber || ''} berhasil dibuat (belum disetujui).`, 'success');
        await onRefresh?.();
      } else {
        showToast?.('Draf PR dibatalkan.', 'success');
      }
    } catch (err) {
      showToast?.(err?.message || 'Error jaringan saat memproses draf.', 'error');
    } finally {
      setSavingDraftId(null);
    }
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
              {/* Server-managed AI status panel (tanpa API key di browser) */}
              {showSettings && (
                <div className="p-4 bg-slate-50 border-b border-slate-200 space-y-2 text-xs shrink-0">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                    <KeyRound className="w-3.5 h-3.5 text-slate-500" />
                    <span>Keamanan AI Agent (Dikelola Server)</span>
                  </div>
                  {serverGeminiConfigured ? (
                    <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px]">
                      GEMINI_API_KEY aktif di server. Data dibaca lewat tool terotentikasi JWT &amp; disamarkan (tanpa PII).
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-600 leading-relaxed">
                      Kunci API tidak disimpan di browser demi keamanan. Atur <code className="px-1 bg-white border border-slate-200 rounded">GEMINI_API_KEY</code> hanya di Environment Variables server.
                    </p>
                  )}
                </div>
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

                      {/* Tahap 2: Pending Draft Action Card (Konfirmasi / Batal via endpoint terpisah) */}
                      {msg.pendingDraft && (
                        <div className="mt-3 pt-2.5 border-t border-slate-200 space-y-2">
                          <div className="text-[11px] text-slate-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-2">
                            <div className="font-semibold text-amber-900">{msg.pendingDraft.summary}</div>
                            {msg.draftStatus === 'pending' && msg.pendingDraft.expiresAt && (
                              <div className="text-[10px] text-amber-700 mt-0.5">
                                Berlaku sampai {new Date(msg.pendingDraft.expiresAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })} WIB • Hanya pembuat draf yang dapat mengonfirmasi.
                              </div>
                            )}
                          </div>
                          {msg.draftStatus === 'confirmed' ? (
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 text-emerald-700 font-semibold text-[11px]">
                                <CheckCircle2 className="w-4 h-4 shrink-0" />
                                <span>Draft PR dibuat: {msg.draftResult?.requestNumber || '-'} (Status: Draft)</span>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  onNavigateTab?.('purchases');
                                  setIsOpen(false);
                                }}
                                className="text-[11px] font-semibold text-indigo-700 hover:underline whitespace-nowrap"
                              >
                                Buka PR →
                              </button>
                            </div>
                          ) : msg.draftStatus === 'cancelled' ? (
                            <div className="text-[11px] font-medium text-slate-500">
                              Draf ini sudah dibatalkan. Tidak ada data yang berubah.
                            </div>
                          ) : (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={savingDraftId === msg.id}
                                onClick={() => handleDraftDecision(msg.id, msg.pendingDraft.id, 'confirm')}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold text-[11px]"
                              >
                                <FilePlus2 className="w-3.5 h-3.5" />
                                <span>{savingDraftId === msg.id ? 'Memproses...' : 'Konfirmasi Buat Draft PR'}</span>
                              </button>
                              <button
                                type="button"
                                disabled={savingDraftId === msg.id}
                                onClick={() => handleDraftDecision(msg.id, msg.pendingDraft.id, 'cancel')}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-700 font-semibold text-[11px]"
                              >
                                Batal
                              </button>
                            </div>
                          )}
                        </div>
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
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600 shrink-0" />
                    <span>{loadingStatus}</span>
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
