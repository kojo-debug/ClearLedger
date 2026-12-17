import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  X,
  Trash2,
  Loader2,
  Image as ImageIcon,
  Cloud,
  UploadCloud,
  Globe,
  AlertTriangle,
} from 'lucide-react';
import {
  CATEGORY_META,
  TAX_CATEGORIES,
  normalizeTaxCategory,
  type EquipmentTreatment,
  type Receipt,
  type ReceiptFormValues,
  type ReceiptStatus,
  type TaxCategory,
} from '../types/receipt';
import { getCategoryVisual } from '../lib/categoryStyles';
import { getLocalReceiptImage } from '../lib/localImageStore';
import { formatCurrency } from '../lib/exportReports';
import { findPotentialDuplicates } from '../lib/cpaPackage';
import { ExtractedReceiptPreview } from './ExtractedReceiptPreview';

interface ReceiptDetailDrawerProps {
  receipt: Receipt | null;
  allReceipts: Receipt[];
  homeCurrency: string;
  onClose: () => void;
  onUpdateReceipt: (receiptId: string, form: ReceiptFormValues) => Promise<void>;
  onDeleteReceipt: (receiptId: string) => Promise<void>;
  onRetryCloudUpload?: (receipt: Receipt) => Promise<void>;
}

export function ReceiptDetailDrawer({
  receipt,
  allReceipts,
  homeCurrency,
  onClose,
  onUpdateReceipt,
  onDeleteReceipt,
  onRetryCloudUpload,
}: ReceiptDetailDrawerProps) {
  const [vendor, setVendor] = useState('');
  const [date, setDate] = useState('');
  const [amount, setAmount] = useState('0');
  const [taxAmount, setTaxAmount] = useState('0');
  const [tipAmount, setTipAmount] = useState('0');
  const [currency, setCurrency] = useState('USD');
  const [exchangeRate, setExchangeRate] = useState('1');
  const [isFetchingFx, setIsFetchingFx] = useState(false);
  const [category, setCategory] = useState<TaxCategory>('Office Supplies');
  const [deductiblePercent, setDeductiblePercent] = useState('100');
  const [businessUsePercent, setBusinessUsePercent] = useState('100');
  const [status, setStatus] = useState<ReceiptStatus>('needs_review');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [receiptNumber, setReceiptNumber] = useState('');
  const [businessPurpose, setBusinessPurpose] = useState('');
  const [mealAttendees, setMealAttendees] = useState('');
  const [contractorName, setContractorName] = useState('');
  const [equipmentTreatment, setEquipmentTreatment] = useState<EquipmentTreatment>('none');
  const [inServiceDate, setInServiceDate] = useState('');
  const [lineItemsSummary, setLineItemsSummary] = useState('');
  const [notes, setNotes] = useState('');

  const [localImage, setLocalImage] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isSyncingCloud, setIsSyncingCloud] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!receipt) return;
    const normCat = normalizeTaxCategory(receipt.category);
    setVendor(receipt.vendor);
    setDate(receipt.date);
    setAmount(String(receipt.amount));
    setTaxAmount(String(receipt.taxAmount || 0));
    setTipAmount(String(receipt.tipAmount || 0));
    setCurrency(receipt.currency || homeCurrency);
    setExchangeRate(String(receipt.exchangeRate || 1));
    setCategory(normCat);
    setDeductiblePercent(String(receipt.deductiblePercent));
    setBusinessUsePercent(String(receipt.businessUsePercent ?? 100));
    setStatus(receipt.status);
    setPaymentMethod(receipt.paymentMethod || '');
    setReceiptNumber(receipt.receiptNumber || '');
    setBusinessPurpose(receipt.businessPurpose || receipt.notes || '');
    setMealAttendees(receipt.mealAttendees || '');
    setContractorName(receipt.contractorName || '');
    setEquipmentTreatment(receipt.equipmentTreatment || 'none');
    setInServiceDate(receipt.inServiceDate || receipt.date);
    setLineItemsSummary(receipt.lineItemsSummary || '');
    setNotes(receipt.notes || '');
    setConfirmDelete(false);
    setErrorMsg(null);
    setLocalImage(null);

    if (receipt.hasLocalImage) {
      void getLocalReceiptImage(receipt.id).then((img) => setLocalImage(img));
    }
  }, [receipt, homeCurrency]);

  const duplicateMatches = useMemo(() => {
    if (!receipt) return [];
    return findPotentialDuplicates(
      {
        id: receipt.id,
        vendor,
        date,
        amount: Number(amount) || 0,
        receiptNumber,
      },
      allReceipts
    );
  }, [receipt, vendor, date, amount, receiptNumber, allReceipts]);

  if (!receipt) return null;

  const categoryVisual = getCategoryVisual(category);
  const CategoryIcon = categoryVisual.icon;
  const normHome = (homeCurrency || 'USD').toUpperCase();
  const normOrig = (currency || normHome).toUpperCase();
  const numericRate = normOrig === normHome ? 1 : Math.max(0.0001, Number(exchangeRate) || 1);
  const convertedAmount = Math.round((Number(amount) || 0) * numericRate * 100) / 100;
  const isEquipmentOver2500 = category === 'Equipment & Hardware' && convertedAmount > 2500;
  const displayPhotoUrl = receipt.cloudImageUrl || localImage;

  const fetchFx = async () => {
    if (normOrig === normHome || normOrig.length !== 3) {
      setExchangeRate('1');
      return;
    }
    setIsFetchingFx(true);
    try {
      const resp = await fetch(
        `/api/fx-rate?from=${encodeURIComponent(normOrig)}&to=${encodeURIComponent(normHome)}&date=${encodeURIComponent(date)}`
      );
      if (resp.ok) {
        const data = (await resp.json()) as { rate?: number };
        if (typeof data.rate === 'number' && data.rate > 0) {
          setExchangeRate(data.rate.toFixed(4));
        }
      }
    } finally {
      setIsFetchingFx(false);
    }
  };

  const handleCategoryChange = (nextCategory: TaxCategory) => {
    setCategory(nextCategory);
    if (nextCategory === 'Entertainment') {
      setStatus('non_deductible');
      setDeductiblePercent('0');
      setBusinessUsePercent('0');
    } else if (status !== 'non_deductible') {
      const busPct = Number(businessUsePercent) || 100;
      setDeductiblePercent(
        nextCategory === 'Home Office & Utilities' || nextCategory === 'Vehicle & Mileage'
          ? String(busPct)
          : String(CATEGORY_META[nextCategory].defaultDeductiblePercent)
      );
    }
  };

  const handleStatusChange = (nextStatus: ReceiptStatus) => {
    setStatus(nextStatus);
    if (nextStatus === 'non_deductible' || category === 'Entertainment') {
      setDeductiblePercent('0');
    } else if (deductiblePercent === '0') {
      setDeductiblePercent(String(CATEGORY_META[category].defaultDeductiblePercent));
    }
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!businessPurpose.trim()) {
      setErrorMsg('Business purpose is required.');
      return;
    }
    if (category === 'Business Meals' && !mealAttendees.trim()) {
      setErrorMsg('Meal attendees are required for Business Meals.');
      return;
    }
    if (isEquipmentOver2500 && equipmentTreatment === 'none') {
      setErrorMsg('Select $2,500 De Minimis or Depreciation for equipment over $2,500.');
      return;
    }

    setIsSaving(true);
    setErrorMsg(null);
    try {
      await onUpdateReceipt(receipt.id, {
        vendor,
        date,
        amount: Number(amount) || 0,
        taxAmount: Number(taxAmount) || 0,
        tipAmount: Number(tipAmount) || 0,
        currency: normOrig,
        exchangeRate: numericRate,
        homeCurrency: normHome,
        category,
        deductiblePercent: Number(deductiblePercent) || 0,
        businessUsePercent: Number(businessUsePercent) || 100,
        status,
        paymentMethod,
        receiptNumber,
        businessPurpose: businessPurpose.trim(),
        mealAttendees: mealAttendees.trim(),
        contractorName: contractorName.trim(),
        equipmentTreatment: isEquipmentOver2500 ? equipmentTreatment : 'none',
        inServiceDate: isEquipmentOver2500 ? inServiceDate : '',
        notes,
        lineItemsSummary,
        ocrConfidence: receipt.ocrConfidence,
        hasLocalImage: receipt.hasLocalImage,
        cloudImageUrl: receipt.cloudImageUrl,
        cloudImagePath: receipt.cloudImagePath,
        cloudImageSynced: receipt.cloudImageSynced,
        isSample: receipt.isSample,
      });
      onClose();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update receipt.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    setIsDeleting(true);
    setErrorMsg(null);
    try {
      await onDeleteReceipt(receipt.id);
      onClose();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete receipt.');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleRetrySync = async () => {
    if (!onRetryCloudUpload) return;
    setIsSyncingCloud(true);
    setErrorMsg(null);
    try {
      await onRetryCloudUpload(receipt);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Cloud backup failed.');
    } finally {
      setIsSyncingCloud(false);
    }
  };

  const calculatedDeductible =
    Math.round(
      convertedAmount *
        ((status === 'non_deductible' || category === 'Entertainment'
          ? 0
          : Number(deductiblePercent) || 0) /
          100) *
        100
    ) / 100;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="drawer-receipt-title"
    >
      <div className="w-full max-w-xl bg-white h-full border-l border-slate-200 flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-slate-200">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-9 h-9 rounded-lg ${categoryVisual.iconBg} ${categoryVisual.iconText} border ${categoryVisual.borderTint} flex items-center justify-center shrink-0`}
            >
              <CategoryIcon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 id="drawer-receipt-title" className="text-base font-semibold text-slate-900 truncate">
                {receipt.vendor}
              </h2>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-0.5">
                <span className="font-mono tabular-nums">{receipt.date}</span>
                <span aria-hidden="true">·</span>
                <span className={`font-medium ${categoryVisual.accentText}`}>
                  {CATEGORY_META[category]?.taxLineCode}
                </span>
                {receipt.isSample && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-amber-700 font-medium">Sample (Never Exported)</span>
                  </>
                )}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close details"
            className="p-2 min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
          {displayPhotoUrl ? (
            <div className="border border-slate-200 rounded-lg bg-slate-50 p-3 space-y-2">
              <div className="flex justify-center">
                {receipt.cloudImagePath?.endsWith('.pdf') ? (
                  <a
                    href={receipt.cloudImageUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs font-medium text-blue-700 underline py-4"
                  >
                    Open Stored PDF Receipt
                  </a>
                ) : (
                  <img
                    src={displayPhotoUrl}
                    alt={`Receipt from ${receipt.vendor}`}
                    className="max-h-60 object-contain rounded"
                    referrerPolicy="no-referrer"
                  />
                )}
              </div>
              <div className="flex items-center justify-between text-[11px] text-slate-600 pt-2 border-t border-slate-200">
                <span className="inline-flex items-center gap-1.5">
                  <Cloud className={`w-3.5 h-3.5 ${receipt.cloudImageSynced ? 'text-emerald-600' : 'text-slate-400'}`} />
                  {receipt.cloudImageSynced ? 'Backed up in Firebase Storage' : 'Saved on this device only'}
                </span>
                {!receipt.cloudImageSynced && localImage && onRetryCloudUpload && (
                  <button
                    type="button"
                    onClick={() => void handleRetrySync()}
                    disabled={isSyncingCloud}
                    className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:text-emerald-600 cursor-pointer"
                  >
                    <UploadCloud className="w-3.5 h-3.5" />
                    {isSyncingCloud ? 'Syncing...' : 'Back up to Cloud'}
                  </button>
                )}
              </div>
            </div>
          ) : receipt.hasLocalImage ? (
            <div className="flex items-center gap-2 text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
              <ImageIcon className="w-4 h-4 text-slate-400 shrink-0" />
              <span>Original photo was saved on the capture device before cloud backup was enabled.</span>
            </div>
          ) : null}

          {duplicateMatches.length > 0 && (
            <div className="flex items-start gap-2.5 p-3 bg-amber-50 border border-amber-300 rounded-lg text-xs text-amber-950">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold">Potential Duplicate:</span>{' '}
                {duplicateMatches[0].existingReceipt.vendor} ({duplicateMatches[0].reason})
              </div>
            </div>
          )}

          <ExtractedReceiptPreview
            vendor={vendor}
            date={date}
            amount={Number(amount) || 0}
            taxAmount={Number(taxAmount) || 0}
            tipAmount={Number(tipAmount) || 0}
            currency={normOrig}
            homeCurrency={normHome}
            exchangeRate={numericRate}
            category={category}
            deductiblePercent={Number(deductiblePercent) || 0}
            businessUsePercent={Number(businessUsePercent) || 100}
            status={status}
            paymentMethod={paymentMethod}
            receiptNumber={receiptNumber}
            businessPurpose={businessPurpose}
            mealAttendees={mealAttendees}
            contractorName={contractorName}
            equipmentTreatment={equipmentTreatment}
            inServiceDate={inServiceDate}
            lineItemsSummary={lineItemsSummary}
            notes={notes}
            ocrConfidence={receipt.ocrConfidence}
            cloudImageSynced={receipt.cloudImageSynced}
            isSample={receipt.isSample}
          />

          {errorMsg && (
            <div className="p-3 text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg">
              {errorMsg}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="edit-vendor" className="block text-xs font-medium text-slate-700 mb-1">
                Vendor Name
              </label>
              <input
                id="edit-vendor"
                type="text"
                required
                maxLength={140}
                value={vendor}
                onChange={(e) => setVendor(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label htmlFor="edit-date" className="block text-xs font-medium text-slate-700 mb-1">
                Date
              </label>
              <input
                id="edit-date"
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label htmlFor="edit-status" className="block text-xs font-medium text-slate-700 mb-1">
                Review Status
              </label>
              <select
                id="edit-status"
                value={status}
                onChange={(e) => handleStatusChange(e.target.value as ReceiptStatus)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                <option value="verified">Confirmed Deductible</option>
                <option value="needs_review">Needs Review (Excluded from exports)</option>
                <option value="non_deductible">Non-Deductible (0%)</option>
              </select>
            </div>

            <div>
              <label htmlFor="edit-amount" className="block text-xs font-medium text-slate-700 mb-1">
                Total Paid ({normOrig})
              </label>
              <input
                id="edit-amount"
                type="number"
                step="0.01"
                min="0"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="edit-currency" className="block text-xs font-medium text-slate-700 mb-1">
                  Currency
                </label>
                <input
                  id="edit-currency"
                  type="text"
                  maxLength={3}
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                  className="w-full px-2.5 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="edit-tip" className="block text-xs font-medium text-slate-700 mb-1">
                  Tip
                </label>
                <input
                  id="edit-tip"
                  type="number"
                  step="0.01"
                  min="0"
                  value={tipAmount}
                  onChange={(e) => setTipAmount(e.target.value)}
                  className="w-full px-2.5 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            {normOrig !== normHome && (
              <div className="sm:col-span-2 p-2.5 bg-blue-50 border border-blue-200 rounded-lg flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 text-blue-900">
                  <Globe className="w-3.5 h-3.5 text-blue-700" />
                  Rate to {normHome}:
                </span>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    step="0.0001"
                    min="0.0001"
                    value={exchangeRate}
                    onChange={(e) => setExchangeRate(e.target.value)}
                    className="w-24 px-2 py-1 text-xs font-mono bg-white border border-blue-300 rounded"
                  />
                  <button
                    type="button"
                    onClick={() => void fetchFx()}
                    disabled={isFetchingFx}
                    className="px-2 py-1 text-[11px] font-semibold bg-white border border-blue-300 rounded cursor-pointer"
                  >
                    {isFetchingFx ? '...' : 'Live FX'}
                  </button>
                </div>
              </div>
            )}

            <div>
              <label htmlFor="edit-tax" className="block text-xs font-medium text-slate-700 mb-1">
                Sales Tax ({normOrig})
              </label>
              <input
                id="edit-tax"
                type="number"
                step="0.01"
                min="0"
                value={taxAmount}
                onChange={(e) => setTaxAmount(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label htmlFor="edit-category" className="block text-xs font-medium text-slate-700 mb-1">
                Tax Category
              </label>
              <select
                id="edit-category"
                value={category}
                onChange={(e) => handleCategoryChange(e.target.value as TaxCategory)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                {TAX_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="edit-deductible" className="block text-xs font-medium text-slate-700 mb-1">
                Deductible %
              </label>
              <input
                id="edit-deductible"
                type="number"
                min="0"
                max="100"
                step="1"
                value={deductiblePercent}
                onChange={(e) => setDeductiblePercent(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label htmlFor="edit-bus-use" className="block text-xs font-medium text-slate-700 mb-1">
                Business-Use %
              </label>
              <input
                id="edit-bus-use"
                type="number"
                min="0"
                max="100"
                step="1"
                value={businessUsePercent}
                onChange={(e) => {
                  setBusinessUsePercent(e.target.value);
                  if (category === 'Home Office & Utilities' || category === 'Vehicle & Mileage') {
                    setDeductiblePercent(e.target.value);
                  }
                }}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="edit-purpose" className="block text-xs font-medium text-slate-700 mb-1">
                Business Purpose <span className="text-red-600">*</span>
              </label>
              <input
                id="edit-purpose"
                type="text"
                required
                maxLength={300}
                value={businessPurpose}
                onChange={(e) => setBusinessPurpose(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </div>

            {category === 'Business Meals' && (
              <div className="sm:col-span-2">
                <label htmlFor="edit-attendees" className="block text-xs font-medium text-slate-700 mb-1">
                  Meal Attendees <span className="text-red-600">*</span>
                </label>
                <input
                  id="edit-attendees"
                  type="text"
                  required
                  maxLength={240}
                  value={mealAttendees}
                  onChange={(e) => setMealAttendees(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-amber-300 rounded-lg"
                />
              </div>
            )}

            {category === 'Contract Labor (1099)' && (
              <div className="sm:col-span-2">
                <label htmlFor="edit-contractor" className="block text-xs font-medium text-slate-700 mb-1">
                  1099-NEC Contractor Payee Name
                </label>
                <input
                  id="edit-contractor"
                  type="text"
                  maxLength={140}
                  value={contractorName}
                  onChange={(e) => setContractorName(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-emerald-300 rounded-lg"
                />
              </div>
            )}

            {isEquipmentOver2500 && (
              <>
                <div>
                  <label htmlFor="edit-equip" className="block text-xs font-medium text-slate-700 mb-1">
                    Equipment (&gt;$2,500) Rule
                  </label>
                  <select
                    id="edit-equip"
                    value={equipmentTreatment}
                    onChange={(e) => setEquipmentTreatment(e.target.value as EquipmentTreatment)}
                    className="w-full px-3 py-2 text-sm bg-white border border-indigo-300 rounded-lg"
                  >
                    <option value="none">Select treatment...</option>
                    <option value="de_minimis">$2,500 De Minimis Safe Harbor</option>
                    <option value="depreciate">Depreciate (Sec. 179 / MACRS)</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="edit-in-service" className="block text-xs font-medium text-slate-700 mb-1">
                    In-Service Date
                  </label>
                  <input
                    id="edit-in-service"
                    type="date"
                    value={inServiceDate}
                    onChange={(e) => setInServiceDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-indigo-300 rounded-lg"
                  />
                </div>
              </>
            )}

            <div>
              <label htmlFor="edit-payment" className="block text-xs font-medium text-slate-700 mb-1">
                Payment Method
              </label>
              <input
                id="edit-payment"
                type="text"
                maxLength={50}
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label htmlFor="edit-ref" className="block text-xs font-medium text-slate-700 mb-1">
                Receipt / Invoice #
              </label>
              <input
                id="edit-ref"
                type="text"
                maxLength={60}
                value={receiptNumber}
                onChange={(e) => setReceiptNumber(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="edit-items" className="block text-xs font-medium text-slate-700 mb-1">
                Line Items Summary
              </label>
              <input
                id="edit-items"
                type="text"
                maxLength={400}
                value={lineItemsSummary}
                onChange={(e) => setLineItemsSummary(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="edit-notes" className="block text-xs font-medium text-slate-700 mb-1">
                CPA Notes
              </label>
              <textarea
                id="edit-notes"
                rows={2}
                maxLength={500}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
            <span>Calculated Deductible ({normHome})</span>
            <span className="text-sm font-mono tabular-nums font-semibold text-emerald-700">
              {formatCurrency(calculatedDeductible, normHome)}
            </span>
          </div>

          <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2.5 min-h-[44px] text-xs font-medium text-red-700 hover:bg-red-50 rounded-lg cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                Delete
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={isDeleting}
                  className="px-3 py-2 min-h-[44px] text-xs font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 cursor-pointer"
                >
                  {isDeleting ? 'Deleting...' : 'Confirm Delete'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="px-2.5 py-2 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 min-h-[44px] text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                Save Changes
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
