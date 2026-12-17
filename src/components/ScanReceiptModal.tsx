import { useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from 'react';
import { Upload, Camera, FileText, Loader2, X, CheckCircle2, AlertCircle } from 'lucide-react';
import { auth } from '../lib/firebase';
import { getCategoryVisual } from '../lib/categoryStyles';
import { getPlanById } from '../lib/pricingPlans';
import {
  CATEGORY_META,
  TAX_CATEGORIES,
  type OcrConfidence,
  type PlanTier,
  type ReceiptFormValues,
  type ReceiptStatus,
  type TaxCategory,
} from '../types/receipt';
import { ExtractedReceiptPreview } from './ExtractedReceiptPreview';

interface ScanReceiptModalProps {
  isOpen: boolean;
  defaultCurrency: string;
  planTier: PlanTier;
  scansUsedThisMonth: number;
  onClose: () => void;
  onSaveReceipt: (form: ReceiptFormValues, localImageDataUrl: string | null) => Promise<void>;
  onOcrScanSuccess: () => Promise<void>;
  onUpgradePlan: () => void;
}

async function compressReceiptImage(file: File): Promise<{ base64: string; mimeType: string }> {
  // PDFs cannot be drawn to canvas; pass through directly
  if (file.type === 'application/pdf') {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve({ base64: String(reader.result), mimeType: 'application/pdf' });
      reader.onerror = () => reject(new Error('Failed to read PDF file.'));
      reader.readAsDataURL(file);
    });
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 1600;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({ base64: String(reader.result), mimeType: file.type || 'image/jpeg' });
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const compressed = canvas.toDataURL('image/jpeg', 0.85);
        resolve({ base64: compressed, mimeType: 'image/jpeg' });
      };
      img.onerror = () => {
        // Fallback for HEIC or formats browser canvas can't decode directly
        resolve({ base64: String(reader.result), mimeType: file.type || 'image/jpeg' });
      };
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error('Failed to read receipt image.'));
    reader.readAsDataURL(file);
  });
}

export function ScanReceiptModal({
  isOpen,
  defaultCurrency,
  planTier,
  scansUsedThisMonth,
  onClose,
  onSaveReceipt,
  onOcrScanSuccess,
  onUpgradePlan,
}: ScanReceiptModalProps) {
  const activePlan = getPlanById(planTier);
  const quotaReached = scansUsedThisMonth >= activePlan.ocrLimitPerMonth;
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  const todayIso = new Date().toISOString().slice(0, 10);

  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [previewIsPdf, setPreviewIsPdf] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanCompleted, setScanCompleted] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const [vendor, setVendor] = useState('');
  const [date, setDate] = useState(todayIso);
  const [amount, setAmount] = useState('');
  const [taxAmount, setTaxAmount] = useState('0');
  const [currency, setCurrency] = useState(defaultCurrency || 'USD');
  const [category, setCategory] = useState<TaxCategory>('Office Supplies');
  const [deductiblePercent, setDeductiblePercent] = useState('100');
  const [status, setStatus] = useState<ReceiptStatus>('verified');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [receiptNumber, setReceiptNumber] = useState('');
  const [lineItemsSummary, setLineItemsSummary] = useState('');
  const [notes, setNotes] = useState('');
  const [ocrConfidence, setOcrConfidence] = useState<OcrConfidence>('manual');

  if (!isOpen) return null;

  const activeCategoryVisual = getCategoryVisual(category);
  const ActiveCategoryIcon = activeCategoryVisual.icon;
  const showReceiptCard = scanCompleted || vendor.trim().length > 0 || Number(amount) > 0;

  const resetForm = () => {
    setPreviewDataUrl(null);
    setPreviewIsPdf(false);
    setIsScanning(false);
    setScanError(null);
    setScanCompleted(false);
    setVendor('');
    setDate(todayIso);
    setAmount('');
    setTaxAmount('0');
    setCurrency(defaultCurrency || 'USD');
    setCategory('Office Supplies');
    setDeductiblePercent('100');
    setStatus('verified');
    setPaymentMethod('');
    setReceiptNumber('');
    setLineItemsSummary('');
    setNotes('');
    setOcrConfidence('manual');
  };

  const handleClose = () => {
    if (isScanning || isSaving) return;
    resetForm();
    onClose();
  };

  const processFile = async (file: File) => {
    setScanError(null);
    setScanCompleted(false);

    if (quotaReached) {
      setScanError(
        `You have used all ${activePlan.ocrLimitPerMonth} AI OCR scans included in ${activePlan.name} this month. Upgrade your plan or enter the receipt manually.`
      );
      return;
    }

    setIsScanning(true);

    try {
      const { base64, mimeType } = await compressReceiptImage(file);
      setPreviewIsPdf(mimeType === 'application/pdf');
      setPreviewDataUrl(mimeType === 'application/pdf' ? null : base64);

      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) {
        throw new Error('Please sign in again before scanning receipts.');
      }

      const response = await fetch('/api/scan-receipt', {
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

      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload?.error || 'Receipt OCR scan failed.');
      }

      setVendor(payload.vendor || '');
      setDate(payload.date || todayIso);
      setAmount(payload.amount !== undefined ? String(payload.amount) : '');
      setTaxAmount(payload.taxAmount !== undefined ? String(payload.taxAmount) : '0');
      setCurrency(payload.currency || defaultCurrency || 'USD');

      const matchedCat: TaxCategory = (TAX_CATEGORIES as readonly string[]).includes(payload.category)
        ? payload.category
        : 'Other Business Expense';
      setCategory(matchedCat);

      const pct = Number.isFinite(Number(payload.deductiblePercent))
        ? String(payload.deductiblePercent)
        : String(CATEGORY_META[matchedCat].defaultDeductiblePercent);
      setDeductiblePercent(pct);

      const conf: OcrConfidence = ['high', 'medium', 'low'].includes(payload.confidence)
        ? payload.confidence
        : 'medium';
      setOcrConfidence(conf);
      setStatus(conf === 'low' ? 'needs_review' : 'verified');
      setPaymentMethod(payload.paymentMethod || '');
      setReceiptNumber(payload.receiptNumber || '');
      setLineItemsSummary(payload.lineItemsSummary || '');
      setNotes(payload.notes || '');
      setScanCompleted(true);
      await onOcrScanSuccess();
    } catch (err: unknown) {
      setScanError(
        err instanceof Error
          ? err.message
          : 'Could not scan receipt automatically. You can enter the details manually below.'
      );
    } finally {
      setIsScanning(false);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void processFile(file);
    }
    e.target.value = '';
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void processFile(file);
    }
  };

  const handleCategoryChange = (nextCategory: TaxCategory) => {
    setCategory(nextCategory);
    if (status !== 'non_deductible') {
      setDeductiblePercent(String(CATEGORY_META[nextCategory].defaultDeductiblePercent));
    }
  };

  const handleStatusChange = (nextStatus: ReceiptStatus) => {
    setStatus(nextStatus);
    if (nextStatus === 'non_deductible') {
      setDeductiblePercent('0');
    } else if (deductiblePercent === '0') {
      setDeductiblePercent(String(CATEGORY_META[category].defaultDeductiblePercent));
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!vendor.trim()) {
      setScanError('Please enter a vendor or merchant name.');
      return;
    }

    setIsSaving(true);
    setScanError(null);
    try {
      await onSaveReceipt(
        {
          vendor: vendor.trim(),
          date,
          amount: Number(amount) || 0,
          taxAmount: Number(taxAmount) || 0,
          currency: currency || 'USD',
          category,
          deductiblePercent: Number(deductiblePercent) || 0,
          status,
          paymentMethod,
          receiptNumber,
          notes,
          lineItemsSummary,
          ocrConfidence,
          hasLocalImage: Boolean(previewDataUrl),
        },
        previewDataUrl
      );
      resetForm();
      onClose();
    } catch (err: unknown) {
      setScanError(err instanceof Error ? err.message : 'Failed to save receipt.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="scan-receipt-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <h2 id="scan-receipt-title" className="text-lg font-semibold text-slate-900">
              Scan or Add Receipt
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Upload a receipt photo for automatic OCR extraction, or log details manually.
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close modal"
            className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left column: Upload & Preview */}
            <div className="lg:col-span-5 flex flex-col gap-4">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                className={`border border-dashed rounded-xl p-5 text-center transition-colors ${
                  isDragging
                    ? 'border-slate-900 bg-slate-100'
                    : 'border-slate-300 bg-slate-50 hover:border-slate-400'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*,application/pdf"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handleFileChange}
                  className="hidden"
                />

                {isScanning ? (
                  <div className="py-10 flex flex-col items-center gap-3">
                    <Loader2 className="w-7 h-7 text-slate-900 animate-spin" />
                    <div className="text-sm font-medium text-slate-900">
                      Extracting vendor, date, and totals...
                    </div>
                    <p className="text-xs text-slate-500">
                      Matching tax deduction category automatically
                    </p>
                  </div>
                ) : previewDataUrl ? (
                  <div className="flex flex-col gap-3">
                    <div className="relative bg-white border border-slate-200 rounded-lg overflow-hidden max-h-72 flex items-center justify-center">
                      <img
                        src={previewDataUrl}
                        alt="Uploaded receipt preview"
                        className="max-h-72 w-auto object-contain"
                        referrerPolicy="no-referrer"
                      />
                    </div>
                    <div className="flex items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Replace Photo
                      </button>
                    </div>
                  </div>
                ) : previewIsPdf ? (
                  <div className="py-8 flex flex-col items-center gap-3">
                    <FileText className="w-8 h-8 text-slate-700" />
                    <span className="text-sm font-medium text-slate-900">PDF Receipt Scanned</span>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Scan Another File
                    </button>
                  </div>
                ) : (
                  <div className="py-6 flex flex-col items-center gap-3">
                    <div className="w-10 h-10 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-700">
                      <Upload className="w-5 h-5" />
                    </div>
                    <div>
                      <p className="text-sm font-medium text-slate-900">
                        Drop receipt image or PDF here
                      </p>
                      <p className="text-xs text-slate-500 mt-1">
                        JPG, PNG, WebP, HEIC, or PDF up to 10 MB
                      </p>
                    </div>
                    <div className="flex items-center gap-2 mt-1">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Choose File
                      </button>
                      <button
                        type="button"
                        onClick={() => cameraInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        Use Camera
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between text-[11px] text-slate-500 px-1">
                <span>
                  {activePlan.name} ·{' '}
                  <span className="font-mono tabular-nums font-medium text-slate-700">
                    {scansUsedThisMonth} / {activePlan.ocrLimitPerMonth}
                  </span>{' '}
                  OCR scans used
                </span>
                {planTier !== 'business' && (
                  <button
                    type="button"
                    onClick={() => {
                      handleClose();
                      onUpgradePlan();
                    }}
                    className="font-semibold text-emerald-700 hover:text-emerald-600 cursor-pointer"
                  >
                    Upgrade limit
                  </button>
                )}
              </div>

              {scanCompleted && (
                <div className="flex items-start gap-2.5 p-3.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold">OCR extraction complete</span>
                    <span className="mx-1.5 text-emerald-600">·</span>
                    <span className="capitalize">{ocrConfidence} confidence</span>
                    <p className="text-emerald-800 mt-0.5">
                      Categorized under <strong className={activeCategoryVisual.accentText}>{category}</strong>. Review the live receipt slip below or edit fields on the right.
                    </p>
                  </div>
                </div>
              )}

              {scanError && (
                <div className="flex items-start justify-between gap-2.5 p-3.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-900">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                    <span>{scanError}</span>
                  </div>
                  {quotaReached && (
                    <button
                      type="button"
                      onClick={() => {
                        handleClose();
                        onUpgradePlan();
                      }}
                      className="font-semibold text-red-900 underline underline-offset-2 shrink-0 cursor-pointer"
                    >
                      View Plans
                    </button>
                  )}
                </div>
              )}

              {showReceiptCard && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-slate-500 px-0.5">
                    Structured Receipt Slip Preview
                  </div>
                  <ExtractedReceiptPreview
                    vendor={vendor}
                    date={date}
                    amount={Number(amount) || 0}
                    taxAmount={Number(taxAmount) || 0}
                    currency={currency || 'USD'}
                    category={category}
                    deductiblePercent={Number(deductiblePercent) || 0}
                    status={status}
                    paymentMethod={paymentMethod}
                    receiptNumber={receiptNumber}
                    lineItemsSummary={lineItemsSummary}
                    notes={notes}
                    ocrConfidence={ocrConfidence}
                  />
                </div>
              )}
            </div>

            {/* Right column: Structured Form */}
            <form id="receipt-scan-form" onSubmit={handleSubmit} className="lg:col-span-7 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label htmlFor="scan-vendor" className="block text-xs font-medium text-slate-700 mb-1">
                    Vendor / Merchant Name
                  </label>
                  <input
                    id="scan-vendor"
                    type="text"
                    required
                    maxLength={140}
                    value={vendor}
                    onChange={(e) => setVendor(e.target.value)}
                    placeholder="e.g., Staples, Delta Air Lines, Figma"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                </div>

                <div>
                  <label htmlFor="scan-date" className="block text-xs font-medium text-slate-700 mb-1">
                    Receipt Date
                  </label>
                  <input
                    id="scan-date"
                    type="date"
                    required
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="col-span-2">
                    <label htmlFor="scan-amount" className="block text-xs font-medium text-slate-700 mb-1">
                      Total Amount
                    </label>
                    <input
                      id="scan-amount"
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      placeholder="0.00"
                      className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                    />
                  </div>
                  <div>
                    <label htmlFor="scan-currency" className="block text-xs font-medium text-slate-700 mb-1">
                      Currency
                    </label>
                    <input
                      id="scan-currency"
                      type="text"
                      maxLength={10}
                      value={currency}
                      onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                      className="w-full px-2.5 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="scan-category" className="block text-xs font-medium text-slate-700 mb-1">
                    Tax Category
                  </label>
                  <select
                    id="scan-category"
                    value={category}
                    onChange={(e) => handleCategoryChange(e.target.value as TaxCategory)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                  >
                    {TAX_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="scan-tax" className="block text-xs font-medium text-slate-700 mb-1">
                      Sales Tax
                    </label>
                    <input
                      id="scan-tax"
                      type="number"
                      step="0.01"
                      min="0"
                      value={taxAmount}
                      onChange={(e) => setTaxAmount(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                    />
                  </div>
                  <div>
                    <label htmlFor="scan-deductible" className="block text-xs font-medium text-slate-700 mb-1">
                      Deductible %
                    </label>
                    <input
                      id="scan-deductible"
                      type="number"
                      min="0"
                      max="100"
                      step="1"
                      value={deductiblePercent}
                      onChange={(e) => setDeductiblePercent(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="scan-status" className="block text-xs font-medium text-slate-700 mb-1">
                    Verification Status
                  </label>
                  <select
                    id="scan-status"
                    value={status}
                    onChange={(e) => handleStatusChange(e.target.value as ReceiptStatus)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                  >
                    <option value="verified">Verified Deductible</option>
                    <option value="needs_review">Needs Review</option>
                    <option value="non_deductible">Non-Deductible</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="scan-payment" className="block text-xs font-medium text-slate-700 mb-1">
                    Payment Method
                  </label>
                  <input
                    id="scan-payment"
                    type="text"
                    maxLength={50}
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    placeholder="e.g., Visa •••• 4812"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                </div>

                <div>
                  <label htmlFor="scan-ref" className="block text-xs font-medium text-slate-700 mb-1">
                    Receipt / Invoice #
                  </label>
                  <input
                    id="scan-ref"
                    type="text"
                    maxLength={60}
                    value={receiptNumber}
                    onChange={(e) => setReceiptNumber(e.target.value)}
                    placeholder="Optional reference number"
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tax Line Reference
                  </label>
                  <div
                    className={`px-3 py-2 text-xs rounded-lg border flex items-center gap-2 ${activeCategoryVisual.surfaceTint} ${activeCategoryVisual.borderTint} ${activeCategoryVisual.accentText}`}
                  >
                    <ActiveCategoryIcon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate font-medium">{CATEGORY_META[category].taxLineCode}</span>
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="scan-items" className="block text-xs font-medium text-slate-700 mb-1">
                    Extracted Line Items Summary
                  </label>
                  <input
                    id="scan-items"
                    type="text"
                    maxLength={400}
                    value={lineItemsSummary}
                    onChange={(e) => setLineItemsSummary(e.target.value)}
                    placeholder="Key items or services listed on receipt"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="scan-notes" className="block text-xs font-medium text-slate-700 mb-1">
                    Business Purpose &amp; Deduction Notes
                  </label>
                  <textarea
                    id="scan-notes"
                    rows={2}
                    maxLength={500}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Brief note explaining the business purpose for tax records"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                </div>
              </div>
            </form>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-6 py-4 border-t border-slate-200 bg-slate-50">
          <div className="text-xs text-slate-500 font-mono tabular-nums">
            Deductible Total:{' '}
            <span className="font-semibold text-slate-900">
              {currency || 'USD'}{' '}
              {(
                ((Number(amount) || 0) *
                  (status === 'non_deductible' ? 0 : Number(deductiblePercent) || 0)) /
                100
              ).toFixed(2)}
            </span>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleClose}
              disabled={isScanning || isSaving}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="receipt-scan-form"
              disabled={isScanning || isSaving}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
              Save to Cloud Ledger
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
