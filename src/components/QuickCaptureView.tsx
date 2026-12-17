import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Camera,
  CheckCircle2,
  Loader2,
  Plus,
  Upload,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import { getPlanById } from '../lib/pricingPlans';
import { findPotentialDuplicates, KEPTHAT_DISCLAIMER } from '../lib/cpaPackage';
import { compressReceiptImage } from './ScanReceiptModal';
import {
  CATEGORY_META,
  TAX_CATEGORIES,
  normalizeTaxCategory,
  type EquipmentTreatment,
  type OcrConfidence,
  type PlanTier,
  type Receipt,
  type ReceiptFormValues,
  type TaxCategory,
} from '../types/receipt';

interface QuickCaptureViewProps {
  defaultCurrency: string;
  planTier: PlanTier;
  scansUsedThisMonth: number;
  existingReceipts: Receipt[];
  onSaveReceipt: (form: ReceiptFormValues, localImageDataUrl: string | null) => Promise<void>;
  onOcrScanSuccess: () => Promise<void>;
  onOpenInbox: () => void;
  onUpgradePlan: () => void;
}

export function QuickCaptureView({
  defaultCurrency,
  planTier,
  scansUsedThisMonth,
  existingReceipts,
  onSaveReceipt,
  onOcrScanSuccess,
  onOpenInbox,
  onUpgradePlan,
}: QuickCaptureViewProps) {
  const homeCurrency = (defaultCurrency || 'USD').toUpperCase();
  const activePlan = getPlanById(planTier);
  const quotaReached = scansUsedThisMonth >= activePlan.ocrLimitPerMonth;
  const todayIso = new Date().toISOString().slice(0, 10);

  const cameraRef = useRef<HTMLInputElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [uploadDataUrl, setUploadDataUrl] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const [vendor, setVendor] = useState('');
  const [date, setDate] = useState(todayIso);
  const [amount, setAmount] = useState('');
  const [tipAmount, setTipAmount] = useState('0');
  const [taxAmount, setTaxAmount] = useState('0');
  const [currency, setCurrency] = useState(homeCurrency);
  const [exchangeRate, setExchangeRate] = useState('1');
  const [category, setCategory] = useState<TaxCategory>('Office Supplies');
  const [businessUsePercent, setBusinessUsePercent] = useState('100');
  const [businessPurpose, setBusinessPurpose] = useState('');
  const [mealAttendees, setMealAttendees] = useState('');
  const [contractorName, setContractorName] = useState('');
  const [equipmentTreatment, setEquipmentTreatment] = useState<EquipmentTreatment>('none');
  const [inServiceDate, setInServiceDate] = useState(todayIso);
  const [receiptNumber, setReceiptNumber] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [lineItemsSummary, setLineItemsSummary] = useState('');
  const [ocrConfidence, setOcrConfidence] = useState<OcrConfidence>('manual');

  const numericAmount = Number(amount) || 0;
  const numericRate =
    currency.toUpperCase() === homeCurrency ? 1 : Math.max(0.0001, Number(exchangeRate) || 1);
  const convertedAmount = Math.round(numericAmount * numericRate * 100) / 100;
  const duplicates =
    vendor.trim() || numericAmount > 0
      ? findPotentialDuplicates({ vendor, date, amount: numericAmount, receiptNumber }, existingReceipts)
      : [];
  const isOver2500Equip = category === 'Equipment & Hardware' && convertedAmount > 2500;

  const resetCapture = () => {
    setPhotoDataUrl(null);
    setUploadDataUrl(null);
    setShowForm(false);
    setVendor('');
    setDate(todayIso);
    setAmount('');
    setTipAmount('0');
    setTaxAmount('0');
    setCurrency(homeCurrency);
    setExchangeRate('1');
    setCategory('Office Supplies');
    setBusinessUsePercent('100');
    setBusinessPurpose('');
    setMealAttendees('');
    setContractorName('');
    setEquipmentTreatment('none');
    setInServiceDate(todayIso);
    setReceiptNumber('');
    setPaymentMethod('');
    setLineItemsSummary('');
    setOcrConfidence('manual');
  };

  const handleCaptureFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg(null);
    setSavedNotice(null);

    if (quotaReached) {
      setErrorMsg(
        `Monthly OCR scan limit (${activePlan.ocrLimitPerMonth}) reached on ${activePlan.name}. Enter manually below or upgrade.`
      );
      setShowForm(true);
      return;
    }

    setIsScanning(true);
    try {
      const { base64, mimeType } = await compressReceiptImage(file);
      setUploadDataUrl(base64);
      setPhotoDataUrl(mimeType === 'application/pdf' ? null : base64);

      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) throw new Error('Please sign in again.');

      const resp = await fetch('/api/scan-receipt', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          imageBase64: base64,
          mimeType,
          planTier,
          clientMonthlyCount: scansUsedThisMonth,
        }),
      });
      const payload = await resp.json();
      if (!resp.ok) throw new Error(payload?.error || 'OCR scan failed.');

      const cat = normalizeTaxCategory(payload.category);
      const origCur = (payload.currency || homeCurrency).toUpperCase();
      const nextDate = payload.date || todayIso;

      setVendor(payload.vendor || '');
      setDate(nextDate);
      setAmount(payload.amount !== undefined ? String(payload.amount) : '');
      setTaxAmount(payload.taxAmount !== undefined ? String(payload.taxAmount) : '0');
      setTipAmount(payload.tipAmount !== undefined ? String(payload.tipAmount) : '0');
      setCurrency(origCur);
      setCategory(cat);
      setBusinessPurpose(payload.businessPurpose || payload.notes || '');
      setMealAttendees(payload.mealAttendees || '');
      setContractorName(payload.contractorName || '');
      setReceiptNumber(payload.receiptNumber || '');
      setPaymentMethod(payload.paymentMethod || '');
      setLineItemsSummary(payload.lineItemsSummary || '');
      setInServiceDate(nextDate);
      setOcrConfidence(
        ['high', 'medium', 'low'].includes(payload.confidence) ? payload.confidence : 'medium'
      );

      if (origCur !== homeCurrency) {
        const fxResp = await fetch(
          `/api/fx-rate?from=${encodeURIComponent(origCur)}&to=${encodeURIComponent(homeCurrency)}&date=${encodeURIComponent(nextDate)}`
        );
        if (fxResp.ok) {
          const fx = (await fxResp.json()) as { rate?: number };
          if (typeof fx.rate === 'number' && fx.rate > 0) {
            setExchangeRate(fx.rate.toFixed(4));
          }
        }
      }

      setShowForm(true);
      await onOcrScanSuccess();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to scan receipt.');
      setShowForm(true);
    } finally {
      setIsScanning(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!vendor.trim()) {
      setErrorMsg('Vendor name is required.');
      return;
    }
    if (!businessPurpose.trim()) {
      setErrorMsg('Business purpose is required on every receipt.');
      return;
    }
    if (category === 'Business Meals' && !mealAttendees.trim()) {
      setErrorMsg('List meal attendees for Business Meals.');
      return;
    }
    if (isOver2500Equip && equipmentTreatment === 'none') {
      setErrorMsg('Select De Minimis vs. Depreciation for equipment over $2,500.');
      return;
    }

    setIsSaving(true);
    setErrorMsg(null);
    try {
      const basePct = CATEGORY_META[category].defaultDeductiblePercent;
      const busPct = Math.max(0, Math.min(100, Number(businessUsePercent) || 100));
      const dedPct =
        category === 'Entertainment'
          ? 0
          : category === 'Home Office & Utilities' || category === 'Vehicle & Mileage'
            ? busPct
            : basePct;

      await onSaveReceipt(
        {
          vendor: vendor.trim(),
          date,
          amount: numericAmount,
          taxAmount: Number(taxAmount) || 0,
          tipAmount: Number(tipAmount) || 0,
          currency: currency.toUpperCase(),
          exchangeRate: numericRate,
          homeCurrency,
          category,
          deductiblePercent: dedPct,
          businessUsePercent: busPct,
          status: category === 'Entertainment' ? 'non_deductible' : 'needs_review',
          paymentMethod,
          receiptNumber,
          businessPurpose: businessPurpose.trim(),
          mealAttendees: mealAttendees.trim(),
          contractorName:
            category === 'Contract Labor (1099)' ? contractorName.trim() || vendor.trim() : '',
          equipmentTreatment: isOver2500Equip ? equipmentTreatment : 'none',
          inServiceDate: isOver2500Equip ? inServiceDate : '',
          notes: '',
          lineItemsSummary,
          ocrConfidence,
          hasLocalImage: Boolean(uploadDataUrl),
        },
        uploadDataUrl
      );
      setSavedNotice(`${vendor.trim()} saved to Review Inbox & backed up to Cloud Storage.`);
      resetCapture();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save receipt.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="max-w-xl mx-auto space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Quick Capture</h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Snap a receipt on the go. Every scan backs up to Cloud Storage and queues in your Review Inbox.
          </p>
        </div>

        <input
          ref={cameraRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleCaptureFile}
          className="hidden"
        />
        <input
          ref={fileRef}
          type="file"
          accept="image/*,application/pdf"
          onChange={handleCaptureFile}
          className="hidden"
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            disabled={isScanning}
            onClick={() => cameraRef.current?.click()}
            className="w-full min-h-[56px] px-4 py-3.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-semibold text-sm flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-50"
          >
            {isScanning ? <Loader2 className="w-5 h-5 animate-spin" /> : <Camera className="w-5 h-5" />}
            {isScanning ? 'Scanning Receipt...' : 'Snap Receipt Photo'}
          </button>

          <button
            type="button"
            disabled={isScanning}
            onClick={() => fileRef.current?.click()}
            className="w-full min-h-[56px] px-4 py-3.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-semibold text-sm flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-50"
          >
            <Upload className="w-5 h-5" />
            Choose Photo / PDF
          </button>
        </div>

        <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
          <span>
            {activePlan.name}:{' '}
            <strong className="font-mono tabular-nums text-slate-800">
              {scansUsedThisMonth}/{activePlan.ocrLimitPerMonth}
            </strong>{' '}
            scans used
          </span>
          <div className="flex items-center gap-3">
            {planTier !== 'business' && (
              <button
                type="button"
                onClick={onUpgradePlan}
                className="font-semibold text-emerald-700 cursor-pointer"
              >
                Upgrade
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowForm((v) => !v)}
              className="inline-flex items-center gap-1 font-medium text-slate-700 hover:text-slate-900 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {showForm ? 'Hide Form' : 'Manual Entry'}
            </button>
          </div>
        </div>
      </div>

      {savedNotice && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 flex items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-emerald-950">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <span>{savedNotice}</span>
          </div>
          <button
            type="button"
            onClick={onOpenInbox}
            className="px-3 py-2 min-h-[40px] text-xs font-semibold text-emerald-900 bg-white border border-emerald-300 rounded-lg shrink-0 cursor-pointer"
          >
            Review Inbox
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-start gap-2.5 text-xs text-red-900">
          <AlertCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {showForm && (
        <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          {photoDataUrl && (
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-2 flex justify-center">
              <img
                src={photoDataUrl}
                alt="Captured receipt"
                className="max-h-48 object-contain rounded"
                referrerPolicy="no-referrer"
              />
            </div>
          )}

          {duplicates.length > 0 && (
            <div className="p-3 bg-amber-50 border border-amber-300 rounded-lg text-xs text-amber-950 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <span>Possible duplicate: {duplicates[0].existingReceipt.vendor} ({duplicates[0].reason})</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Vendor *</label>
              <input
                type="text"
                required
                value={vendor}
                onChange={(e) => setVendor(e.target.value)}
                placeholder="Merchant name"
                className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Date</label>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3 py-2.5 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Total</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Tip</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={tipAmount}
                  onChange={(e) => setTipAmount(e.target.value)}
                  className="w-full px-2.5 py-2.5 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as TaxCategory)}
                className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {TAX_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c} ({CATEGORY_META[c].taxLineCode})
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Business Purpose *
              </label>
              <input
                type="text"
                required
                value={businessPurpose}
                onChange={(e) => setBusinessPurpose(e.target.value)}
                placeholder="Client meeting, software deliverable, etc."
                className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            {category === 'Business Meals' && (
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-amber-950 mb-1">
                  Meal Attendees (50% deductible) *
                </label>
                <input
                  type="text"
                  required
                  value={mealAttendees}
                  onChange={(e) => setMealAttendees(e.target.value)}
                  placeholder="Names & relationship"
                  className="w-full px-3 py-2.5 text-sm border border-amber-300 rounded-lg"
                />
              </div>
            )}

            {isOver2500Equip && (
              <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3 bg-indigo-50 border border-indigo-200 rounded-lg">
                <select
                  value={equipmentTreatment}
                  onChange={(e) => setEquipmentTreatment(e.target.value as EquipmentTreatment)}
                  className="px-2.5 py-2 text-xs bg-white border border-indigo-300 rounded-lg"
                >
                  <option value="none">Select &gt;$2,500 rule...</option>
                  <option value="de_minimis">$2,500 De Minimis Safe Harbor</option>
                  <option value="depreciate">Depreciate (Sec. 179 / MACRS)</option>
                </select>
                <input
                  type="date"
                  value={inServiceDate}
                  onChange={(e) => setInServiceDate(e.target.value)}
                  className="px-2.5 py-2 text-xs font-mono bg-white border border-indigo-300 rounded-lg"
                />
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={isSaving}
            className="w-full min-h-[48px] py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm rounded-xl flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
            Save as Needs Review
          </button>
        </form>
      )}

      <p className="text-[11px] text-slate-500 text-center px-2">{KEPTHAT_DISCLAIMER}</p>
    </div>
  );
}
