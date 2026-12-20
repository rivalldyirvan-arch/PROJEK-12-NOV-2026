import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  MapPin,
  Plus,
  Calendar,
  Users,
  Calculator,
  FileText,
  CheckCircle2,
  Edit3,
  Trash2,
  X,
  TrendingUp,
  Printer
} from 'lucide-react';
import { formatRupiah } from '../lib/taxRules';
import {
  saveTour,
  deleteTour,
  saveTourItinerary,
  saveTourBudget,
  saveTourBooking,
  deleteTourBooking
} from '../lib/databaseService';
import {
  TOUR_STATUSES,
  COSTING_METHODS,
  BUDGET_CURRENCIES,
  calculateBudgetSummary,
  buildTourAnalytics
} from '../lib/tourCostingService';
import SearchableSelect from '../components/SearchableSelect';
import ProductQuickAddModal from '../components/ProductQuickAddModal';
import TourBookingWorkflowPanel from '../components/TourBookingWorkflowPanel';
import { useAuth } from '../lib/authContext';
import {
  computeTourClosingProfitability,
  closeTourProject,
  ensureBookingWorkflow,
  getTravelRoleCapabilities
} from '../lib/travelWorkflowService';

const formatThousandId = (val) => {
  const num = Number(val) || 0;
  return num.toLocaleString('id-ID');
};

const parseDigitsOnly = (raw) => {
  const digits = String(raw ?? '').replace(/\D/g, '');
  return digits ? Number(digits) : 0;
};

/**
 * Format angka Indonesia yang mendukung pemisah ribuan titik (16.250) sekaligus
 * desimal koma (125,50 atau 11,5) untuk input Harga Valas & Kurs.
 */
const formatFxInputDisplay = (numVal, rawDraft) => {
  if (rawDraft !== undefined && rawDraft !== null) {
    return rawDraft;
  }
  const n = Number(numVal) || 0;
  if (n === 0) return '0';
  return n.toLocaleString('id-ID', { maximumFractionDigits: 4 });
};

const parseFxInput = (rawStr) => {
  const s = String(rawStr ?? '').trim();
  if (!s) return { num: 0, display: '' };
  // Izinkan angka dan koma sebagai desimal Indonesia; titik dianggap pemisah ribuan
  const cleaned = s.replace(/\./g, '').replace(/[^0-9,]/g, '');
  const parts = cleaned.split(',');
  const intDigits = parts[0].replace(/^0+(?=\d)/, '') || '0';
  const formattedInt = (Number(intDigits) || 0).toLocaleString('id-ID');

  if (parts.length > 1) {
    const fracDigits = parts.slice(1).join('').slice(0, 4);
    const num = Number(`${intDigits}.${fracDigits || '0'}`) || 0;
    return { num, display: `${formattedInt},${fracDigits}` };
  }
  const num = Number(intDigits) || 0;
  return { num, display: formattedInt };
};

export default function TourModule({
  tours = [],
  itineraries = [],
  budgets = [],
  bookings = [],
  productList = [],
  vendorList = [],
  customerList = [],
  coaList = [],
  purchaseRequests = [],
  salesInvoices = [],
  onRefresh,
  onNavigateTab,
  showToast
}) {
  const { currentUser } = useAuth();
  const travelCaps = useMemo(() => getTravelRoleCapabilities(currentUser), [currentUser]);
  const [selectedTourCode, setSelectedTourCode] = useState(tours[0]?.tourCode || '');
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [activeSubTab, setActiveSubTab] = useState('dashboard'); // dashboard | itinerary | budget | bookings
  const [expandedBookingId, setExpandedBookingId] = useState(null);
  const [bookingInitialStage, setBookingInitialStage] = useState('pricing');
  const [closingGuideAlert, setClosingGuideAlert] = useState(null);
  const [isTourModalOpen, setIsTourModalOpen] = useState(false);
  const [editingTour, setEditingTour] = useState(null);

  // Tour Form
  const [tourForm, setTourForm] = useState({
    tourCode: '',
    name: '',
    category: 'International',
    destination: '',
    departureDate: '',
    returnDate: '',
    durationDays: 1,
    quota: 30,
    minGo: 15,
    tourLeader: '',
    status: 'Draft'
  });

  // New Product Quick Modal (from Budget Tour)
  const [isNewProductModalOpen, setIsNewProductModalOpen] = useState(false);
  const [newProductTargetIdx, setNewProductTargetIdx] = useState(null);
  const [lastCreatedProducts, setLastCreatedProducts] = useState([]);

  // Booking Form State
  const [bookingForm, setBookingForm] = useState({
    customerName: '',
    seats: 1,
    pricePerPax: 0,
    bookingDate: new Date().toISOString().slice(0, 10),
    status: 'Confirmed'
  });

  const mergedProducts = useMemo(() => {
    const map = new Map();
    productList.forEach(p => map.set(p.id, p));
    lastCreatedProducts.forEach(p => {
      if (!map.has(p.id)) map.set(p.id, p);
    });
    return Array.from(map.values());
  }, [productList, lastCreatedProducts]);

  const analytics = useMemo(() => {
    return buildTourAnalytics({
      tours,
      budgets,
      bookings,
      purchaseRequests,
      salesInvoices,
      vendorList,
      productList: mergedProducts
    });
  }, [tours, budgets, bookings, purchaseRequests, salesInvoices, vendorList, mergedProducts]);

  const selectedTour = useMemo(
    () => tours.find(t => t.tourCode === selectedTourCode) || tours[0] || null,
    [tours, selectedTourCode]
  );

  const selectedMetrics = useMemo(
    () => analytics.tourMetrics.find(m => m.tourCode === selectedTour?.tourCode) || null,
    [analytics, selectedTour]
  );

  // Itinerary state for selected tour
  const currentItinerary = useMemo(() => {
    if (!selectedTour) return { tourCode: '', days: [] };
    return (
      itineraries.find(i => i.tourCode === selectedTour.tourCode) || {
        id: `itin-${selectedTour.tourCode}`,
        tourCode: selectedTour.tourCode,
        days: []
      }
    );
  }, [itineraries, selectedTour]);

  const [itinDraft, setItinDraft] = useState(null);
  const activeItin = itinDraft && itinDraft.tourCode === selectedTour?.tourCode ? itinDraft : currentItinerary;

  // Budget state for selected tour
  const currentBudget = useMemo(() => {
    if (!selectedTour) return { tourCode: '', status: 'Draft', paxCount: 25, targetMarginPercent: 25, lines: [] };
    return (
      budgets.find(b => b.tourCode === selectedTour.tourCode) || {
        id: `bdg-${selectedTour.tourCode}`,
        tourCode: selectedTour.tourCode,
        status: 'Draft',
        paxCount: Number(selectedTour.quota) || 25,
        targetMarginPercent: 25,
        lines: []
      }
    );
  }, [budgets, selectedTour]);

  const [budgetDraft, setBudgetDraft] = useState(null);
  const [recentlyAddedLineId, setRecentlyAddedLineId] = useState(null);
  const [fxDraftMap, setFxDraftMap] = useState({});
  const budgetRowRefs = useRef({});
  const activeBudget = budgetDraft && budgetDraft.tourCode === selectedTour?.tourCode ? budgetDraft : currentBudget;

  useEffect(() => {
    if (!recentlyAddedLineId) return;
    const frameId = requestAnimationFrame(() => {
      const targetRow = budgetRowRefs.current[recentlyAddedLineId];
      if (targetRow && typeof targetRow.scrollIntoView === 'function') {
        targetRow.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    });
    const timerId = setTimeout(() => {
      setRecentlyAddedLineId((curr) => (curr === recentlyAddedLineId ? null : curr));
    }, 1600);
    return () => {
      cancelAnimationFrame(frameId);
      clearTimeout(timerId);
    };
  }, [recentlyAddedLineId]);

  const budgetCalc = useMemo(() => {
    return calculateBudgetSummary(
      activeBudget.lines || [],
      activeBudget.paxCount || selectedTour?.quota || 25,
      activeBudget.targetMarginPercent ?? 25
    );
  }, [activeBudget, selectedTour]);

  const tourBookings = useMemo(() => {
    if (!selectedTour) return [];
    return bookings.filter(b => b.tourCode === selectedTour.tourCode);
  }, [bookings, selectedTour]);

  // Tour CRUD Handlers
  const handleOpenCreateTour = () => {
    const nextNum = String(tours.length + 1).padStart(3, '0');
    setEditingTour(null);
    setTourForm({
      tourCode: `TRV-2026-${nextNum}`,
      name: '',
      category: 'International',
      destination: '',
      departureDate: new Date().toISOString().slice(0, 10),
      returnDate: new Date().toISOString().slice(0, 10),
      durationDays: 1,
      quota: 30,
      minGo: 15,
      tourLeader: '',
      status: 'Draft'
    });
    setIsTourModalOpen(true);
  };

  const calcDurationDays = (departureDate, returnDate) => {
    if (!departureDate || !returnDate) return 1;
    const d1 = new Date(departureDate);
    const d2 = new Date(returnDate);
    const diff = Math.round((d2 - d1) / 86400000) + 1;
    return diff > 0 ? diff : 1;
  };

  const handleOpenEditTour = (tour) => {
    setEditingTour(tour);
    setTourForm({
      ...tour,
      durationDays: calcDurationDays(tour.departureDate, tour.returnDate)
    });
    setIsTourModalOpen(true);
  };

  const handleDateChange = (field, val) => {
    const updated = { ...tourForm, [field]: val };
    updated.durationDays = calcDurationDays(updated.departureDate, updated.returnDate);
    setTourForm(updated);
  };

  const handleSaveTour = async (e) => {
    e.preventDefault();
    if (!tourForm.tourCode.trim() || !tourForm.name.trim()) {
      showToast?.('Tour Code dan Nama Paket wajib diisi!', 'error');
      return;
    }
    const duplicate = tours.find(t => t.tourCode === tourForm.tourCode.trim() && t.id !== editingTour?.id);
    if (duplicate) {
      showToast?.(`Tour Code "${tourForm.tourCode}" sudah digunakan!`, 'error');
      return;
    }
    const saved = await saveTour({
      ...tourForm,
      id: editingTour?.id,
      tourCode: tourForm.tourCode.trim().toUpperCase(),
      name: tourForm.name.trim()
    });
    showToast?.(`Tour ${saved.tourCode} berhasil disimpan!`, 'success');
    setIsTourModalOpen(false);
    setSelectedTourCode(saved.tourCode);
    if (onRefresh) await onRefresh();
  };

  const handleDeleteTour = async (tour) => {
    if (!window.confirm(`Hapus Tour "${tour.tourCode} - ${tour.name}"?`)) return;
    await deleteTour(tour.id);
    showToast?.(`Tour ${tour.tourCode} dihapus.`, 'success');
    if (onRefresh) await onRefresh();
  };

  // Itinerary Handlers
  const handleAddDay = () => {
    const nextDay = (activeItin.days?.length || 0) + 1;
    setItinDraft({
      ...activeItin,
      tourCode: selectedTour.tourCode,
      days: [...(activeItin.days || []), { dayNumber: nextDay, title: '', activities: [''] }]
    });
  };

  const handleUpdateDay = (idx, field, val) => {
    const days = [...(activeItin.days || [])];
    days[idx] = { ...days[idx], [field]: val };
    setItinDraft({ ...activeItin, tourCode: selectedTour.tourCode, days });
  };

  const handleSaveItinerary = async () => {
    await saveTourItinerary(activeItin);
    setItinDraft(null);
    showToast?.(`Itinerary ${selectedTour.tourCode} disimpan!`, 'success');
    if (onRefresh) await onRefresh();
  };

  // Budget Handlers
  const handleAddBudgetLine = () => {
    const newId = `bl-${Date.now()}`;
    const newLine = {
      id: newId,
      category: 'Transport',
      productId: '',
      productName: '',
      coaCode: '5-1009',
      vendorName: '',
      notes: '',
      costingMethod: 'Per Pax',
      qty: activeBudget.paxCount || selectedTour?.quota || 25,
      nights: 1,
      currency: 'IDR',
      foreignUnitPrice: 0,
      exchangeRate: 1,
      unitPrice: 0
    };
    setBudgetDraft({
      ...activeBudget,
      tourCode: selectedTour.tourCode,
      lines: [...(activeBudget.lines || []), newLine]
    });
    setRecentlyAddedLineId(newId);
  };

  const handleBudgetLineChange = (idx, field, val) => {
    const lines = [...(activeBudget.lines || [])];
    const updatedLine = { ...lines[idx], [field]: val };
    if (field === 'costingMethod') {
      if (val === 'Per Pax') {
        updatedLine.qty = activeBudget.paxCount || selectedTour?.quota || 25;
        updatedLine.nights = 1;
      } else if (val === 'Fixed' || val === 'Per Group') {
        updatedLine.qty = 1;
        updatedLine.nights = 1;
      } else if (val === 'Per Room') {
        updatedLine.qty = Math.max(1, Number(updatedLine.qty) || 1);
        updatedLine.nights = Math.max(1, Number(updatedLine.nights) || 1);
      }
    } else if (field === 'nights') {
      updatedLine.nights = Math.max(1, Number(val) || 1);
    } else if (field === 'currency') {
      const nextCurr = String(val || 'IDR').toUpperCase();
      updatedLine.currency = nextCurr;
      if (nextCurr === 'IDR') {
        updatedLine.exchangeRate = 1;
        updatedLine.foreignUnitPrice = Number(updatedLine.unitPrice) || 0;
      } else {
        // Gunakan kurs dari baris mata uang serupa di budget ini jika sudah ada, atau default kurs referensi
        const peerWithSameCurr = lines.find(
          (l, i) => i !== idx && String(l.currency || '').toUpperCase() === nextCurr && Number(l.exchangeRate) > 0
        );
        const defaultCfg = BUDGET_CURRENCIES.find((c) => c.code === nextCurr);
        const nextRate = peerWithSameCurr
          ? Number(peerWithSameCurr.exchangeRate)
          : (defaultCfg?.defaultRate || 1);
        const prevWasIdr = String(lines[idx]?.currency || 'IDR').toUpperCase() === 'IDR';
        const nextForeign = prevWasIdr ? 0 : (Number(updatedLine.foreignUnitPrice) || 0);
        updatedLine.exchangeRate = nextRate;
        updatedLine.foreignUnitPrice = nextForeign;
        updatedLine.unitPrice = Math.round(nextForeign * nextRate);
      }
    } else if (field === 'foreignUnitPrice') {
      const fPrice = Number(val) || 0;
      const rate = Number(updatedLine.exchangeRate) || 0;
      updatedLine.foreignUnitPrice = fPrice;
      updatedLine.unitPrice = Math.round(fPrice * rate);
    } else if (field === 'exchangeRate') {
      const rate = Number(val) || 0;
      const fPrice = Number(updatedLine.foreignUnitPrice) || 0;
      updatedLine.exchangeRate = rate;
      updatedLine.unitPrice = Math.round(fPrice * rate);
    }
    lines[idx] = updatedLine;
    setBudgetDraft({ ...activeBudget, tourCode: selectedTour.tourCode, lines });
  };

  const handleSyncCurrencyRateAcrossBudget = (currencyCode, targetRate) => {
    const codeUpper = String(currencyCode || '').toUpperCase();
    const rate = Number(targetRate) || 0;
    if (!codeUpper || codeUpper === 'IDR' || rate <= 0) return;
    const lines = (activeBudget.lines || []).map((l) => {
      if (String(l.currency || 'IDR').toUpperCase() !== codeUpper) return l;
      const fPrice = Number(l.foreignUnitPrice) || 0;
      return {
        ...l,
        exchangeRate: rate,
        unitPrice: Math.round(fPrice * rate)
      };
    });
    setBudgetDraft({ ...activeBudget, tourCode: selectedTour.tourCode, lines });
    showToast?.(`Kurs ${codeUpper} (${rate.toLocaleString('id-ID')}) diterapkan ke semua baris ${codeUpper}.`, 'success');
  };

  const handleBudgetProductSelect = (idx, productId) => {
    const prod = mergedProducts.find(p => p.id === productId);
    if (!prod) return;
    const lines = [...(activeBudget.lines || [])];
    const curr = String(lines[idx]?.currency || 'IDR').toUpperCase();
    const nextUnitPrice =
      curr === 'IDR'
        ? (Number(prod.purchasePrice) || lines[idx].unitPrice || 0)
        : lines[idx].unitPrice;
    lines[idx] = {
      ...lines[idx],
      productId: prod.id,
      productName: prod.name,
      category: prod.category || lines[idx].category || 'Operasional',
      coaCode: prod.purchaseAccountCode || '5-1009',
      unitPrice: nextUnitPrice
    };
    setBudgetDraft({ ...activeBudget, tourCode: selectedTour.tourCode, lines });
  };

  const handleRemoveBudgetLine = (idx) => {
    const lines = (activeBudget.lines || []).filter((_, i) => i !== idx);
    setBudgetDraft({ ...activeBudget, tourCode: selectedTour.tourCode, lines });
  };

  const handlePaxSimulationChange = (newPax) => {
    const pax = Math.max(1, Number(newPax) || 1);
    const updatedLines = (activeBudget.lines || []).map(l =>
      l.costingMethod === 'Per Pax' ? { ...l, qty: pax } : l
    );
    setBudgetDraft({
      ...activeBudget,
      tourCode: selectedTour.tourCode,
      paxCount: pax,
      lines: updatedLines
    });
  };

  const handleSaveBudget = async (newStatus = activeBudget.status) => {
    await saveTourBudget({
      ...activeBudget,
      tourCode: selectedTour.tourCode,
      status: newStatus,
      approvedBy: newStatus === 'Approved' ? 'Direktur Keuangan' : activeBudget.approvedBy,
      approvedAt: newStatus === 'Approved' ? new Date().toISOString() : activeBudget.approvedAt
    });
    setBudgetDraft(null);
    showToast?.(
      newStatus === 'Approved'
        ? `Budget ${selectedTour.tourCode} disetujui (sebagai acuan, tanpa jurnal).`
        : `Budget ${selectedTour.tourCode} berhasil disimpan!`,
      'success'
    );
    if (onRefresh) await onRefresh();
  };

  // Quick Product Creation from Budget Tour
  const handleOpenNewProductModal = (idx) => {
    setNewProductTargetIdx(idx);
    setIsNewProductModalOpen(true);
  };

  const handleQuickProductSaved = async (savedProd) => {
    setLastCreatedProducts(prev => [savedProd, ...prev.filter(p => p.id !== savedProd.id)]);
    if (onRefresh) await onRefresh();

    if (newProductTargetIdx !== null) {
      const lines = [...(activeBudget.lines || [])];
      if (lines[newProductTargetIdx]) {
        lines[newProductTargetIdx] = {
          ...lines[newProductTargetIdx],
          productId: savedProd.id,
          productName: savedProd.name,
          category: savedProd.category || 'Operasional',
          coaCode: savedProd.purchaseAccountCode || '5-1009',
          unitPrice: Number(savedProd.purchasePrice) || 0
        };
        setBudgetDraft({ ...activeBudget, tourCode: selectedTour.tourCode, lines });
      }
    }
    showToast?.(`Produk "${savedProd.name}" disimpan ke Master Produk & Jasa dan langsung dipilih!`, 'success');
    setNewProductTargetIdx(null);
  };

  // Booking Handlers
  const handleAddBooking = async (e) => {
    e.preventDefault();
    if (!bookingForm.customerName.trim() || !selectedTour) return;
    const seats = Math.max(1, Number(bookingForm.seats) || 1);
    const price = Number(bookingForm.pricePerPax) || budgetCalc.sellingPricePerPax || 0;
    await saveTourBooking({
      ...bookingForm,
      bookingNumber: `BK-${new Date().toISOString().slice(0, 7).replace('-', '')}-${String(bookings.length + 1).padStart(3, '0')}`,
      tourCode: selectedTour.tourCode,
      seats,
      pricePerPax: price,
      totalAmount: seats * price
    });
    setBookingForm({
      customerName: '',
      seats: 1,
      pricePerPax: budgetCalc.sellingPricePerPax || 0,
      bookingDate: new Date().toISOString().slice(0, 10),
      status: 'Confirmed'
    });
    showToast?.(`Booking peserta untuk ${selectedTour.tourCode} ditambahkan!`, 'success');
    if (onRefresh) await onRefresh();
  };

  const handlePrintItinerary = () => {
    window.print();
  };

  const statusBadge = (status) => {
    const map = {
      'Draft': 'bg-slate-100 text-slate-700',
      'Published': 'bg-blue-100 text-blue-800',
      'Open Booking': 'bg-emerald-100 text-emerald-800',
      'Full Booked': 'bg-indigo-100 text-indigo-800',
      'On Going': 'bg-amber-100 text-amber-800',
      'Completed': 'bg-teal-100 text-teal-800',
      'Cancelled': 'bg-rose-100 text-rose-800'
    };
    return map[status] || 'bg-slate-100 text-slate-700';
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-emerald-50 text-emerald-600 rounded-xl border border-emerald-100">
            <MapPin className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-extrabold text-slate-800">
              Master Tour, Itinerary & Budget Costing
            </h2>
            <p className="text-xs text-slate-500">
              Pusat Project / Job Costing berbasis Tour Code untuk Tour Series, Private Trip, dan MICE
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleOpenCreateTour}
          className="px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Buat Tour Baru
        </button>
      </div>

      {/* Master Tour Selector Grid */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[11px] font-bold">
                <th className="py-3 px-4">Tour Code</th>
                <th className="py-3 px-4">Nama Paket</th>
                <th className="py-3 px-4">Kategori & Destinasi</th>
                <th className="py-3 px-4">Tanggal</th>
                <th className="py-3 px-4 text-center">Seat (Booked/Quota)</th>
                <th className="py-3 px-4 text-center">Status</th>
                <th className="py-3 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {analytics.tourMetrics.map((m) => {
                const isSelected = isDrawerOpen && selectedTour?.tourCode === m.tourCode;
                return (
                  <tr
                    key={m.tour.id}
                    onClick={() => {
                      setSelectedTourCode(m.tourCode);
                      setItinDraft(null);
                      setBudgetDraft(null);
                      setIsDrawerOpen(true);
                    }}
                    className={`cursor-pointer transition ${
                      isSelected ? 'bg-emerald-50 ring-1 ring-inset ring-emerald-300' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="py-3 px-4 font-mono font-bold text-emerald-700 whitespace-nowrap">
                      {m.tourCode}
                    </td>
                    <td className="py-3 px-4 font-bold text-slate-800">{m.name}</td>
                    <td className="py-3 px-4 text-slate-600">
                      <span className="font-semibold">{m.category}</span> • {m.tour.destination || '-'}
                    </td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                      {m.tour.departureDate} ({m.tour.durationDays}H)
                    </td>
                    <td className="py-3 px-4 text-center font-mono font-bold">
                      {m.bookedSeats} / {m.quota} ({m.occupancyPercent.toFixed(0)}%)
                    </td>
                    <td className="py-3 px-4 text-center">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${statusBadge(m.status)}`}>
                        {m.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => handleOpenEditTour(m.tour)}
                        className="p-1.5 text-slate-500 hover:text-blue-600 rounded-lg"
                        title="Edit Tour"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteTour(m.tour)}
                        className="p-1.5 text-slate-500 hover:text-rose-600 rounded-lg"
                        title="Hapus Tour"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Right Side Drawer (Slide-over Detail Panel) */}
      {isDrawerOpen && selectedTour && selectedMetrics && (
        <>
          {/* Mobile backdrop only so desktop table remains directly clickable to switch Tour Code */}
          <div
            className="fixed inset-0 z-40 bg-slate-900/50 backdrop-blur-[1px] md:hidden"
            onClick={() => setIsDrawerOpen(false)}
          />
          <aside className="fixed inset-y-0 right-0 z-50 w-full md:w-[60vw] md:min-w-[540px] max-w-[1000px] bg-white shadow-2xl border-l border-slate-200 flex flex-col overflow-hidden">
            {/* Sticky Drawer Header */}
            <div className="flex-shrink-0 px-5 pt-4 border-b border-slate-200 bg-slate-50">
              <div className="flex items-start justify-between gap-3 mb-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-xs font-extrabold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                      {selectedTour.tourCode}
                    </span>
                    <h3 className="text-sm font-extrabold text-slate-800 truncate">{selectedTour.name}</h3>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    TL: {selectedTour.tourLeader || '-'} • Min Go: {selectedTour.minGo} Pax • {selectedTour.departureDate} ({selectedTour.durationDays}H)
                  </p>
                </div>

                <div className="flex items-center gap-1.5 flex-shrink-0">
                  <button
                    type="button"
                    onClick={() => handleOpenEditTour(selectedTour)}
                    className="px-2.5 py-1.5 text-[11px] font-bold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition flex items-center gap-1 cursor-pointer"
                    title="Edit Informasi Tour"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Edit Info</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsDrawerOpen(false)}
                    className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 rounded-lg transition cursor-pointer"
                    title="Tutup Panel"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {/* Sub-Tab Bar */}
              <div className="flex items-center gap-1 overflow-x-auto">
                {[
                  { id: 'dashboard', label: 'Dashboard Tour', icon: TrendingUp },
                  { id: 'itinerary', label: 'Itinerary', icon: FileText },
                  { id: 'budget', label: 'Budget Tour (Costing)', icon: Calculator },
                  { id: 'bookings', label: 'Booking Peserta', icon: Users }
                ].map(tab => {
                  const Icon = tab.icon;
                  const active = activeSubTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveSubTab(tab.id)}
                      className={`px-3.5 py-2 text-xs font-bold rounded-t-xl border-b-2 flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                        active
                          ? 'border-emerald-600 text-emerald-700 bg-white'
                          : 'border-transparent text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Independently Scrollable Drawer Body */}
            <div className="flex-1 overflow-y-auto min-h-0 p-5">
            {/* TAB 1: DASHBOARD TOUR */}
            {activeSubTab === 'dashboard' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-700 uppercase">Seat Occupancy</span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${statusBadge(selectedMetrics.status)}`}>
                      {selectedMetrics.status}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                      <div className="text-[10px] text-slate-500">Quota</div>
                      <div className="text-base font-extrabold text-slate-800">{selectedMetrics.quota}</div>
                    </div>
                    <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                      <div className="text-[10px] text-slate-500">Booked</div>
                      <div className="text-base font-extrabold text-emerald-700">{selectedMetrics.bookedSeats}</div>
                    </div>
                    <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                      <div className="text-[10px] text-slate-500">Available</div>
                      <div className="text-base font-extrabold text-amber-600">{selectedMetrics.availableSeats}</div>
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between text-xs font-semibold mb-1">
                      <span>Progress Keterisian Seat</span>
                      <span>{selectedMetrics.occupancyPercent.toFixed(1)}%</span>
                    </div>
                    <div className="w-full h-2.5 bg-slate-200 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-emerald-600 rounded-full transition-all"
                        style={{ width: `${selectedMetrics.occupancyPercent}%` }}
                      />
                    </div>
                  </div>
                </div>

                <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2.5">
                  <span className="text-xs font-bold text-slate-700 uppercase block">Dashboard Keuangan Tour</span>
                  <div className="grid grid-cols-2 gap-2.5 text-xs">
                    <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                      <div className="text-[10px] text-slate-500">Budget Acuan</div>
                      <div className="font-mono font-bold text-slate-800">{formatRupiah(selectedMetrics.budgetCost)}</div>
                    </div>
                    <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                      <div className="text-[10px] text-slate-500">Actual Cost (PR Disetujui)</div>
                      <div className="font-mono font-bold text-rose-700">{formatRupiah(selectedMetrics.actualCost)}</div>
                    </div>
                    <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                      <div className="text-[10px] text-slate-500">Revenue (Invoice / Booking)</div>
                      <div className="font-mono font-bold text-blue-700">{formatRupiah(selectedMetrics.revenue)}</div>
                    </div>
                    <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                      <div className="text-[10px] text-slate-500">Profit & Margin</div>
                      <div className={`font-mono font-extrabold ${selectedMetrics.profit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {formatRupiah(selectedMetrics.profit)} ({selectedMetrics.marginPercent.toFixed(1)}%)
                      </div>
                    </div>
                  </div>
                </div>

                {/* MODULE 8: TOUR CLOSING & ACTUAL PROFITABILITY */}
                {(() => {
                  const closing = computeTourClosingProfitability({
                    tour: selectedTour,
                    budget: activeBudget,
                    bookings,
                    purchaseRequests
                  });
                  return (
                    <div className="md:col-span-2 p-4 rounded-xl border border-indigo-200 bg-indigo-50/40 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-extrabold text-indigo-900 uppercase">
                            Tour Closing & Profitabilitas Aktual (PSAK 72)
                          </div>
                          <div className="text-[11px] text-slate-500">
                            Pendapatan Diakui (Revenue Recognition) vs HPP Aktual ({closing.validPurchaseCount} PR Disetujui/Lunas)
                          </div>
                        </div>
                        {closing.isClosed ? (
                          <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-slate-800 text-white">
                            ✓ Tour Closed
                          </span>
                        ) : travelCaps.canCloseTour && (
                          <button
                            type="button"
                            onClick={async () => {
                              // Cek apakah masih ada booking ber-invoice/DP yang pendapatannya belum diakui (PSAK 72)
                              const activeTourBookings = (bookings || []).filter(
                                bk => bk.tourCode === selectedTour.tourCode && bk.status !== 'Cancelled'
                              );
                              const unrecognizedBookings = activeTourBookings.filter(bk => {
                                const nb = ensureBookingWorkflow(bk);
                                const hasLiability = Boolean(
                                  nb.salesInvoiceId || Number(nb.advancePaidAmount || 0) > 0 || Number(nb.totalPaidAmount || 0) > 0
                                );
                                const contractVal = Number(nb.pricing.finalTotal || 0);
                                const recognized = Number(nb.recognizedRevenueAmount || 0);
                                return hasLiability && contractVal > 0 && recognized < contractVal - 0.01;
                              });

                              if (unrecognizedBookings.length > 0) {
                                const firstBk = unrecognizedBookings[0];
                                const labels = unrecognizedBookings
                                  .map(bk => `${bk.bookingNumber} (${bk.customerName})`)
                                  .join(', ');
                                setClosingGuideAlert({
                                  count: unrecognizedBookings.length,
                                  bookingLabels: labels
                                });
                                setBookingInitialStage('completion');
                                setExpandedBookingId(firstBk.id);
                                setActiveSubTab('bookings');
                                showToast?.(
                                  `Tour belum dapat di-Close: ${unrecognizedBookings.length} booking belum diakui pendapatannya. Anda diarahkan langsung ke Booking Peserta → 5. Completion & Revenue.`,
                                  'info'
                                );
                                return;
                              }

                              if (!window.confirm(`Tutup (Close) project tour ${selectedTour.tourCode}? Pastikan seluruh pendapatan sudah diakui dan biaya aktual sudah tercatat.`)) return;
                              try {
                                await closeTourProject({ tour: selectedTour, bookings, currentUser });
                                setClosingGuideAlert(null);
                                showToast?.(`Tour ${selectedTour.tourCode} berhasil di-Close!`, 'success');
                                if (onRefresh) await onRefresh();
                              } catch (err) {
                                showToast?.(err?.message || 'Gagal melakukan Tour Closing', 'error');
                              }
                            }}
                            className="px-3 py-1.5 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg cursor-pointer"
                          >
                            Close Tour Project
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                        <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                          <div className="text-[10px] text-slate-500">Pendapatan Diakui</div>
                          <div className="font-mono font-extrabold text-blue-700">{formatRupiah(closing.recognizedRevenue)}</div>
                          <div className="text-[10px] text-slate-400">Final Sales: {formatRupiah(closing.finalSalesTotal)}</div>
                        </div>
                        <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                          <div className="text-[10px] text-slate-500">HPP Aktual vs Budget</div>
                          <div className="font-mono font-extrabold text-rose-700">{formatRupiah(closing.actualHpp)}</div>
                          <div className="text-[10px] text-slate-400">
                            Selisih: {closing.costVariance > 0 ? '+' : ''}{formatRupiah(closing.costVariance)}
                          </div>
                        </div>
                        <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                          <div className="text-[10px] text-slate-500">Actual Gross Profit</div>
                          <div className={`font-mono font-extrabold ${closing.actualGrossProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                            {formatRupiah(closing.actualGrossProfit)}
                          </div>
                          <div className="text-[10px] text-emerald-700 font-semibold">
                            GP Margin: {closing.actualGrossProfitMargin}%
                          </div>
                        </div>
                        <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                          <div className="text-[10px] text-slate-500">Total Diskon & Margin</div>
                          <div className="font-mono font-bold text-amber-700">{formatRupiah(closing.totalDiscount)}</div>
                          <div className="text-[10px] text-slate-500">
                            Margin: {closing.marginBeforeDiscount}% → {closing.marginAfterDiscount}%
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}

            {/* TAB 2: ITINERARY */}
            {activeSubTab === 'itinerary' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <p className="text-xs text-slate-500">
                    Satu sumber data itinerary untuk PDF, Brosur, Proposal, dan Quotation.
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handlePrintItinerary}
                      className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg flex items-center gap-1.5 cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" /> Cetak / PDF Brosur
                    </button>
                    <button
                      type="button"
                      onClick={handleAddDay}
                      className="px-3 py-1.5 text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg cursor-pointer"
                    >
                      + Tambah Hari
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveItinerary}
                      className="px-4 py-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer"
                    >
                      Simpan Itinerary
                    </button>
                  </div>
                </div>

                {(activeItin.days || []).length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-400 border border-dashed border-slate-300 rounded-xl">
                    Belum ada itinerary. Klik "+ Tambah Hari" untuk menyusun jadwal perjalanan.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {activeItin.days.map((day, idx) => (
                      <div key={idx} className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2">
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-1 text-xs font-extrabold bg-emerald-600 text-white rounded-lg">
                            Day {day.dayNumber}
                          </span>
                          <input
                            type="text"
                            placeholder="Contoh: Jakarta – Kunming"
                            value={day.title}
                            onChange={(e) => handleUpdateDay(idx, 'title', e.target.value)}
                            className="flex-1 px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-bold"
                          />
                        </div>
                        <textarea
                          rows={3}
                          placeholder="Daftar aktivitas (satu baris per aktivitas, misal: Check In Hotel, Dinner)"
                          value={(day.activities || []).join('\n')}
                          onChange={(e) => handleUpdateDay(idx, 'activities', e.target.value.split('\n'))}
                          className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB 3: BUDGET TOUR (TOUR COSTING) */}
            {activeSubTab === 'budget' && (
              <div className="space-y-4">
                {/* Costing Controls & Real-time Pax Simulator */}
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                      Simulasi Jumlah Peserta (Pax)
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={activeBudget.paxCount}
                      onChange={(e) => handlePaxSimulationChange(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-mono font-bold"
                    />
                    <span className="text-[10px] text-slate-400">
                      Ubah jumlah peserta untuk simulasi Sharing & Fixed Cost real-time
                    </span>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                      Target Margin (%)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      value={activeBudget.targetMarginPercent}
                      onChange={(e) =>
                        setBudgetDraft({
                          ...activeBudget,
                          tourCode: selectedTour.tourCode,
                          targetMarginPercent: Number(e.target.value) || 0
                        })
                      }
                      className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-mono font-bold"
                    />
                  </div>
                  <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                    <div className="text-[10px] text-slate-500">Modal / Pax</div>
                    <div className="text-sm font-extrabold font-mono text-slate-800">
                      {formatRupiah(budgetCalc.modalPerPax)}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      Total Modal: {formatRupiah(budgetCalc.totalBudgetCost)}
                    </div>
                  </div>
                  <div className="bg-emerald-50 p-2.5 rounded-lg border border-emerald-200">
                    <div className="text-[10px] text-emerald-700 font-bold">Harga Jual / Pax</div>
                    <div className="text-sm font-extrabold font-mono text-emerald-800">
                      {formatRupiah(budgetCalc.sellingPricePerPax)}
                    </div>
                    <div className="text-[10px] text-emerald-700 font-semibold">
                      Profit/Pax: {formatRupiah(budgetCalc.profitPerPax)} • Total Profit: {formatRupiah(budgetCalc.projectedProfit)}
                    </div>
                  </div>
                </div>

                {/* Budget Lines Table */}
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-slate-700">Rincian Komponen Biaya Tour</span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      activeBudget.status === 'Approved' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                    }`}>
                      Status Budget: {activeBudget.status}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddBudgetLine}
                    className="px-3 py-1.5 text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg cursor-pointer"
                  >
                    + Tambah Biaya
                  </button>
                </div>

                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-[11px] font-bold uppercase">
                        <th className="py-2.5 px-3 min-w-[200px]">Produk / Jasa (Master)</th>
                        <th className="py-2.5 px-3 min-w-[150px]">Vendor</th>
                        <th className="py-2.5 px-3 min-w-[170px]">Keterangan</th>
                        <th className="py-2.5 px-3 min-w-[115px]">Metode Costing</th>
                        <th className="py-2.5 px-2.5 w-20 text-center">Qty</th>
                        <th className="py-2.5 px-2.5 w-16 text-center">Malam</th>
                        <th className="py-2.5 px-2.5 min-w-[92px] text-center">Mata Uang</th>
                        <th className="py-2.5 px-2.5 min-w-[110px] text-right">Harga Valas</th>
                        <th className="py-2.5 px-2.5 min-w-[105px] text-right">Kurs (IDR)</th>
                        <th className="py-2.5 px-3 min-w-[135px] text-right">Harga Satuan (IDR)</th>
                        <th className="py-2.5 px-3 text-right">Subtotal</th>
                        <th className="py-2.5 px-3 text-right">Modal/Pax</th>
                        <th className="py-2.5 px-2 w-9"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {budgetCalc.computedLines.map((line, idx) => {
                        const isRoom = line.costingMethod === 'Per Room';
                        const isNewlyAdded = Boolean(line.id && line.id === recentlyAddedLineId);
                        const currCode = String(line.currency || 'IDR').toUpperCase();
                        const isForeign = currCode !== 'IDR';
                        const rowKey = line.id || String(idx);
                        const hasDifferentSameCurrRate =
                          isForeign &&
                          budgetCalc.computedLines.some(
                            (other, oIdx) =>
                              oIdx !== idx &&
                              String(other.currency || 'IDR').toUpperCase() === currCode &&
                              Math.abs((Number(other.exchangeRate) || 0) - (Number(line.exchangeRate) || 0)) > 0.0001
                          );

                        return (
                        <tr
                          key={line.id || idx}
                          ref={(el) => {
                            if (line.id) {
                              if (el) budgetRowRefs.current[line.id] = el;
                              else delete budgetRowRefs.current[line.id];
                            }
                          }}
                          className={`transition-colors duration-500 ${
                            isNewlyAdded ? 'bg-emerald-50 ring-1 ring-inset ring-emerald-300' : 'hover:bg-slate-50/60'
                          }`}
                        >
                          <td className="py-2 px-3 min-w-[200px]">
                            <SearchableSelect
                              value={line.productId || ''}
                              onChange={(val) => handleBudgetProductSelect(idx, val)}
                              options={mergedProducts
                                .filter(p => p.isActive !== false)
                                .map(p => ({
                                  value: p.id,
                                  label: p.name,
                                  code: p.code,
                                  subtitle: ''
                                }))}
                              placeholder={line.productName || 'Pilih Produk/Jasa...'}
                              searchPlaceholder="Cari kode atau nama produk..."
                              size="sm"
                              actionPosition="bottom"
                              actionOption={{
                                label: '➕ Tambah Produk / Jasa Baru',
                                onSelect: () => handleOpenNewProductModal(idx)
                              }}
                            />
                          </td>
                          <td className="py-2 px-3 min-w-[150px]">
                            <SearchableSelect
                              value={line.vendorName || ''}
                              onChange={(val) => handleBudgetLineChange(idx, 'vendorName', val)}
                              options={vendorList.map(v => ({
                                value: v.name,
                                label: v.name,
                                code: v.code
                              }))}
                              placeholder={line.vendorName || 'Pilih Vendor...'}
                              size="sm"
                            />
                          </td>
                          <td className="py-2 px-3 min-w-[180px]">
                            <input
                              type="text"
                              value={line.notes ?? line.description ?? ''}
                              onChange={(e) => handleBudgetLineChange(idx, 'notes', e.target.value)}
                              placeholder="Catatan / keterangan..."
                              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-500"
                            />
                          </td>
                          <td className="py-2 px-3">
                            <select
                              value={line.costingMethod}
                              onChange={(e) => handleBudgetLineChange(idx, 'costingMethod', e.target.value)}
                              className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-semibold"
                            >
                              {COSTING_METHODS.map(m => (
                                <option key={m.value} value={m.value}>{m.value}</option>
                              ))}
                            </select>
                          </td>
                          <td className="py-2 px-2.5 text-center">
                            <input
                              type="number"
                              min="1"
                              value={line.qty}
                              onChange={(e) => handleBudgetLineChange(idx, 'qty', Number(e.target.value) || 0)}
                              title={isRoom ? 'Qty (Kamar)' : 'Qty'}
                              className="w-16 px-2 py-1 text-xs border border-slate-300 rounded text-center font-mono font-bold"
                            />
                            {isRoom && (
                              <div className="text-[9px] text-indigo-600 font-semibold mt-0.5">Kamar</div>
                            )}
                          </td>
                          <td className="py-2 px-2.5 text-center">
                            {isRoom ? (
                              <>
                                <input
                                  type="number"
                                  min="1"
                                  value={line.nights || 1}
                                  onChange={(e) => handleBudgetLineChange(idx, 'nights', Number(e.target.value) || 1)}
                                  title="Lama Menginap (Malam)"
                                  className="w-14 px-2 py-1 text-xs border border-indigo-300 bg-indigo-50/40 rounded text-center font-mono font-bold text-indigo-900"
                                />
                                <div className="text-[9px] text-indigo-600 font-semibold mt-0.5">Malam</div>
                              </>
                            ) : (
                              <span
                                className="inline-block px-2 py-1 text-xs text-slate-300 font-mono select-none"
                                title="Input Malam hanya aktif untuk metode Per Room"
                              >
                                –
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-2.5 text-center">
                            <select
                              value={currCode}
                              onChange={(e) => {
                                setFxDraftMap((prev) => {
                                  const next = { ...prev };
                                  delete next[`${rowKey}-fx`];
                                  delete next[`${rowKey}-rate`];
                                  return next;
                                });
                                handleBudgetLineChange(idx, 'currency', e.target.value);
                              }}
                              title="Pilih Mata Uang Komponen Biaya"
                              className={`w-full px-2 py-1.5 text-xs border rounded-lg font-mono font-bold ${
                                isForeign
                                  ? 'bg-amber-50 border-amber-300 text-amber-900'
                                  : 'bg-white border-slate-300 text-slate-700'
                              }`}
                            >
                              {BUDGET_CURRENCIES.map((c) => (
                                <option key={c.code} value={c.code}>
                                  {c.code}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-2 px-2.5 text-right">
                            {isForeign ? (
                              <>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={formatFxInputDisplay(line.foreignUnitPrice, fxDraftMap[`${rowKey}-fx`])}
                                  onFocus={(e) => e.target.select()}
                                  onChange={(e) => {
                                    const parsed = parseFxInput(e.target.value);
                                    setFxDraftMap((prev) => ({ ...prev, [`${rowKey}-fx`]: parsed.display }));
                                    handleBudgetLineChange(idx, 'foreignUnitPrice', parsed.num);
                                  }}
                                  onBlur={() =>
                                    setFxDraftMap((prev) => {
                                      const next = { ...prev };
                                      delete next[`${rowKey}-fx`];
                                      return next;
                                    })
                                  }
                                  placeholder="0"
                                  title={`Harga Satuan dalam ${currCode} (gunakan koma untuk desimal, mis. 125,5)`}
                                  className="w-24 px-2 py-1 text-xs border border-amber-300 bg-amber-50/40 rounded text-right font-mono font-bold text-amber-950"
                                />
                                <div className="text-[9px] text-amber-700 font-semibold mt-0.5">
                                  {isRoom ? `${currCode} / Malam` : currCode}
                                </div>
                              </>
                            ) : (
                              <span
                                className="inline-block px-2 py-1 text-xs text-slate-300 font-mono select-none"
                                title="Aktif jika memilih mata uang asing (USD, CNY, EUR, dll.)"
                              >
                                –
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-2.5 text-right">
                            {isForeign ? (
                              <>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={formatFxInputDisplay(line.exchangeRate, fxDraftMap[`${rowKey}-rate`])}
                                  onFocus={(e) => e.target.select()}
                                  onChange={(e) => {
                                    const parsed = parseFxInput(e.target.value);
                                    setFxDraftMap((prev) => ({ ...prev, [`${rowKey}-rate`]: parsed.display }));
                                    handleBudgetLineChange(idx, 'exchangeRate', parsed.num);
                                  }}
                                  onBlur={() =>
                                    setFxDraftMap((prev) => {
                                      const next = { ...prev };
                                      delete next[`${rowKey}-rate`];
                                      return next;
                                    })
                                  }
                                  placeholder="Kurs"
                                  title={`Kurs 1 ${currCode} ke Rupiah (IDR)`}
                                  className="w-24 px-2 py-1 text-xs border border-amber-300 bg-white rounded text-right font-mono font-bold text-slate-800"
                                />
                                {hasDifferentSameCurrRate ? (
                                  <button
                                    type="button"
                                    onClick={() => handleSyncCurrencyRateAcrossBudget(currCode, line.exchangeRate)}
                                    className="block ml-auto text-[9px] font-bold text-indigo-600 hover:underline mt-0.5 cursor-pointer"
                                    title={`Terapkan kurs ${formatFxInputDisplay(line.exchangeRate)} ke semua baris ${currCode}`}
                                  >
                                    Samakan {currCode}
                                  </button>
                                ) : (
                                  <div className="text-[9px] text-slate-400 font-mono mt-0.5">
                                    1 {currCode} → Rp
                                  </div>
                                )}
                              </>
                            ) : (
                              <span className="inline-block px-2 py-1 text-xs text-slate-300 font-mono select-none">
                                1
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-right">
                            {isForeign ? (
                              <div
                                title={`Dihitung otomatis: ${formatFxInputDisplay(line.foreignUnitPrice)} ${currCode} × Rp ${formatFxInputDisplay(line.exchangeRate)}`}
                              >
                                <div className="w-32 ml-auto px-2 py-1 text-xs border border-emerald-200 bg-emerald-50/70 rounded text-right font-mono font-extrabold text-emerald-900 select-all">
                                  {formatThousandId(line.unitPrice)}
                                </div>
                                <div className="text-[9px] text-emerald-700 font-semibold mt-0.5">
                                  {isRoom ? 'Otomatis / Malam' : 'Otomatis (Valas × Kurs)'}
                                </div>
                              </div>
                            ) : (
                              <>
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  value={formatThousandId(line.unitPrice)}
                                  onFocus={(e) => e.target.select()}
                                  onChange={(e) => handleBudgetLineChange(idx, 'unitPrice', parseDigitsOnly(e.target.value))}
                                  title={isRoom ? 'Harga / Malam (IDR)' : 'Harga Satuan (IDR)'}
                                  className="w-32 px-2 py-1 text-xs border border-slate-300 rounded text-right font-mono font-bold"
                                />
                                {isRoom && (
                                  <div className="text-[9px] text-indigo-600 font-semibold mt-0.5">Harga / Malam</div>
                                )}
                              </>
                            )}
                          </td>
                          <td className="py-2 px-3 text-right font-mono font-bold text-slate-800 whitespace-nowrap">
                            {formatRupiah(line.lineTotal)}
                          </td>
                          <td className="py-2 px-3 text-right font-mono text-emerald-700 font-semibold whitespace-nowrap">
                            {formatRupiah(line.lineModalPerPax)}
                          </td>
                          <td className="py-2 px-2">
                            <button
                              type="button"
                              onClick={() => handleRemoveBudgetLine(idx)}
                              className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <button
                    type="button"
                    onClick={handleAddBudgetLine}
                    className="px-3.5 py-2 text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-xl cursor-pointer flex items-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Tambah Biaya
                  </button>
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => handleSaveBudget('Draft')}
                      className="px-4 py-2 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer"
                    >
                      Simpan Draft Budget
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSaveBudget('Approved')}
                      className="px-5 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl flex items-center gap-1.5 cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      Approve Budget (Acuan PR/PO)
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 4: BOOKING PESERTA */}
            {activeSubTab === 'bookings' && (
              <div className="space-y-4">
                <form onSubmit={handleAddBooking} className="grid grid-cols-1 sm:grid-cols-5 gap-3 bg-slate-50 p-4 rounded-xl border border-slate-200 items-end">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                      Nama Customer / Peserta *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Contoh: PT Maju Jaya / Bpk. Andi"
                      value={bookingForm.customerName}
                      onChange={(e) => setBookingForm({ ...bookingForm, customerName: e.target.value })}
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Jumlah Seat</label>
                    <input
                      type="number"
                      min="1"
                      value={bookingForm.seats}
                      onChange={(e) => setBookingForm({ ...bookingForm, seats: Number(e.target.value) || 1 })}
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg font-mono font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Harga / Pax</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={formatThousandId(bookingForm.pricePerPax || budgetCalc.sellingPricePerPax)}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => setBookingForm({ ...bookingForm, pricePerPax: parseDigitsOnly(e.target.value) })}
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg font-mono font-bold text-right"
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer"
                  >
                    + Tambah Booking
                  </button>
                </form>

                {/* Notifikasi Panduan Pengakuan Pendapatan saat diarahkan dari Close Tour Project */}
                {closingGuideAlert && (
                  <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950 flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="font-extrabold text-amber-900">
                        ⚠️ Pengakuan Pendapatan Wajib Diselesaikan Sebelum Close Tour Project (PSAK 72)
                      </div>
                      <div className="text-[11px] leading-relaxed">
                        Masih ada <strong>{closingGuideAlert.count} booking</strong> yang pendapatannya belum diakui: <strong>{closingGuideAlert.bookingLabels}</strong>. Silakan isi <strong>Tanggal Selesai</strong> pada tab <strong>5. Completion &amp; Revenue</strong> di bawah ini lalu klik <strong>Verifikasi &amp; Akui Pendapatan</strong>. Setelah selesai, Anda dapat kembali ke <strong>Dashboard Tour</strong> untuk klik <strong>Close Tour Project</strong>.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setClosingGuideAlert(null)}
                      title="Tutup informasi"
                      className="p-1 rounded-lg text-amber-700 hover:bg-amber-200/60 flex-shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {/* Notifikasi Manager jika ada pengajuan diskon Pending Approval */}
                {tourBookings.some(b => b.discountStatus === 'Pending Approval') && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-900 flex items-center justify-between gap-2">
                    <div>
                      <strong>🔔 Pengajuan Diskon Menunggu Persetujuan Manager:</strong> Terdapat{' '}
                      <strong>{tourBookings.filter(b => b.discountStatus === 'Pending Approval').length}</strong> booking yang memerlukan review & approval diskon sebelum Proforma/Invoice dapat diterbitkan.
                    </div>
                  </div>
                )}

                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-[11px] font-bold uppercase">
                        <th className="py-2.5 px-3">No. Booking</th>
                        <th className="py-2.5 px-3">Customer</th>
                        <th className="py-2.5 px-2 text-center">Seat</th>
                        <th className="py-2.5 px-3 text-right">Harga/Pax</th>
                        <th className="py-2.5 px-3 text-right">Total</th>
                        <th className="py-2.5 px-3 text-center">Status & Workflow</th>
                        <th className="py-2.5 px-3 text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {tourBookings.map(b => {
                        const isExpanded = expandedBookingId === b.id;
                        return (
                          <React.Fragment key={b.id}>
                            <tr className={isExpanded ? 'bg-indigo-50/40' : 'hover:bg-slate-50/60'}>
                              <td className="py-2.5 px-3 font-mono font-bold text-slate-700">{b.bookingNumber}</td>
                              <td className="py-2.5 px-3 font-semibold text-slate-800">{b.customerName}</td>
                              <td className="py-2.5 px-2 text-center font-mono font-bold">{b.seats}</td>
                              <td className="py-2.5 px-3 text-right font-mono">{formatRupiah(b.pricePerPax)}</td>
                              <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-700">{formatRupiah(b.totalAmount)}</td>
                              <td className="py-2.5 px-3 text-center">
                                <div className="flex flex-wrap items-center justify-center gap-1">
                                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                    b.status === 'Cancelled' ? 'bg-rose-100 text-rose-800' : 'bg-emerald-100 text-emerald-800'
                                  }`}>
                                    {b.status}
                                  </span>
                                  {b.discountStatus === 'Pending Approval' && (
                                    <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-bold">
                                      Diskon Pending
                                    </span>
                                  )}
                                  {b.salesInvoiceNumber && (
                                    <span className="px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 text-[9px] font-mono font-bold">
                                      {b.salesInvoiceNumber}
                                    </span>
                                  )}
                                  {b.completionStatus === 'Completed' && (
                                    <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[9px] font-bold">
                                      Revenue Diakui
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setExpandedBookingId(isExpanded ? null : b.id)}
                                    className={`px-2.5 py-1 text-[11px] font-bold rounded-lg transition cursor-pointer ${
                                      isExpanded
                                        ? 'bg-indigo-600 text-white'
                                        : 'bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200'
                                    }`}
                                  >
                                    {isExpanded ? 'Tutup Workflow' : 'Workflow & Pricing'}
                                  </button>
                                  {!b.salesInvoiceId && !b.salesOrderId && (
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        await deleteTourBooking(b.id);
                                        if (onRefresh) await onRefresh();
                                      }}
                                      title="Hapus booking operasional (belum dikonversi)"
                                      className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                            {isExpanded && (
                              <tr>
                                <td colSpan={7} className="px-3 pb-3 bg-white">
                                  <TourBookingWorkflowPanel
                                    booking={b}
                                    tour={selectedTour}
                                    estimatedModalPerPax={budgetCalc.modalPerPax}
                                    baseSellingPricePerPax={budgetCalc.sellingPricePerPax}
                                    customerList={customerList}
                                    salesInvoices={salesInvoices}
                                    coaList={coaList}
                                    allBookings={bookings}
                                    currentUser={currentUser}
                                    initialStage={bookingInitialStage}
                                    onRefresh={onRefresh}
                                    onNavigateTab={onNavigateTab}
                                    showToast={showToast}
                                  />
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
            </div>
          </aside>
        </>
      )}

      {/* Modal Create / Edit Tour */}
      {isTourModalOpen && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-3 overflow-hidden">
          <div className="bg-white rounded-2xl w-[95vw] max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl border border-slate-200">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between flex-shrink-0">
              <h3 className="text-sm font-extrabold text-slate-800">
                {editingTour ? 'Edit Master Tour' : 'Buat Master Tour Baru'}
              </h3>
              <button type="button" onClick={() => setIsTourModalOpen(false)} className="p-1 text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveTour} className="flex-1 flex flex-col min-h-0 overflow-hidden">
              <div className="p-5 space-y-4 flex-1 overflow-y-auto min-h-0 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 uppercase mb-1">Tour Code (Project ID) *</label>
                    <input
                      type="text"
                      required
                      placeholder="Contoh: CNY-TEJO-1111-2026"
                      value={tourForm.tourCode}
                      onChange={(e) => setTourForm({ ...tourForm, tourCode: e.target.value.toUpperCase() })}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono font-bold"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 uppercase mb-1">Kategori *</label>
                    <div className="grid grid-cols-2 gap-2">
                      {['Domestik', 'International'].map(cat => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setTourForm({ ...tourForm, category: cat })}
                          className={`py-2 rounded-lg border font-bold cursor-pointer ${
                            tourForm.category === cat ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-700 border-slate-300'
                          }`}
                        >
                          {cat}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 uppercase mb-1">Nama Paket Tour *</label>
                  <input
                    type="text"
                    required
                    placeholder="Contoh: Wonderful Yunnan 10D8N"
                    value={tourForm.name}
                    onChange={(e) => setTourForm({ ...tourForm, name: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-semibold"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 uppercase mb-1">Destinasi</label>
                    <input
                      type="text"
                      value={tourForm.destination}
                      onChange={(e) => setTourForm({ ...tourForm, destination: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 uppercase mb-1">Tgl Berangkat</label>
                    <input
                      type="date"
                      value={tourForm.departureDate}
                      onChange={(e) => handleDateChange('departureDate', e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 uppercase mb-1">Tgl Pulang</label>
                    <input
                      type="date"
                      value={tourForm.returnDate}
                      onChange={(e) => handleDateChange('returnDate', e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 uppercase mb-1">Durasi (Hari)</label>
                    <input
                      type="number"
                      value={tourForm.durationDays}
                      disabled
                      readOnly
                      title="Dihitung otomatis dari Tanggal Berangkat dan Tanggal Pulang"
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono font-bold bg-slate-100 text-slate-600 cursor-not-allowed"
                    />
                    <span className="text-[10px] text-slate-400">Otomatis dari tgl berangkat & pulang</span>
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 uppercase mb-1">Kuota Seat</label>
                    <input
                      type="number"
                      min="1"
                      value={tourForm.quota}
                      onChange={(e) => setTourForm({ ...tourForm, quota: Number(e.target.value) || 0 })}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono font-bold"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 uppercase mb-1">Minimum Go</label>
                    <input
                      type="number"
                      min="1"
                      value={tourForm.minGo}
                      onChange={(e) => setTourForm({ ...tourForm, minGo: Number(e.target.value) || 0 })}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono font-bold"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 uppercase mb-1">Status</label>
                    <select
                      value={tourForm.status}
                      onChange={(e) => setTourForm({ ...tourForm, status: e.target.value })}
                      className="w-full px-2.5 py-2 border border-slate-300 rounded-lg font-bold"
                    >
                      {TOUR_STATUSES.map(st => <option key={st} value={st}>{st}</option>)}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 uppercase mb-1">Tour Leader</label>
                  <input
                    type="text"
                    value={tourForm.tourLeader}
                    onChange={(e) => setTourForm({ ...tourForm, tourLeader: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex-shrink-0 flex justify-end gap-2">
                <button type="button" onClick={() => setIsTourModalOpen(false)} className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-200 rounded-xl">
                  Batal
                </button>
                <button type="submit" className="px-5 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl cursor-pointer">
                  Simpan Tour
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Tambah Produk/Jasa Baru (Shared Quick-Add Component) */}
      <ProductQuickAddModal
        isOpen={isNewProductModalOpen}
        onClose={() => {
          setIsNewProductModalOpen(false);
          setNewProductTargetIdx(null);
        }}
        onSaved={handleQuickProductSaved}
        productList={mergedProducts}
        coaList={coaList}
        defaultUnit="Pax"
        defaultProductType="Jasa"
        defaultCoaCode="5-1009"
        showToast={showToast}
      />
    </div>
  );
}
