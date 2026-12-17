import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from 'react';
import {
  Upload,
  Camera,
  FileText,
  Loader2,
  X,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Globe,
  Split,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import { getCategoryVisual } from '../lib/categoryStyles';
import { getPlanById } from '../lib/pricingPlans';
import { findPotentialDuplicates } from '../lib/cpaPackage';
import {
  CATEGORY_META,
  TAX_CATEGORIES,
  normalizeTaxCategory,
  type EquipmentTreatment,
  type OcrConfidence,
  type PlanTier,
  type Receipt,
  type ReceiptFormValues,
  type ReceiptStatus,
  type TaxCategory,
  type VehicleDeductionMethod,
} from '../types/receipt';
import { ExtractedReceiptPreview } from './ExtractedReceiptPreview';

interface ScanReceiptModalProps {
  isOpen: boolean;
  defaultCurrency: string;
  planTier: PlanTier;
  scansUsedThisMonth: number;
  existingReceipts: Receipt[];
  vehicleDeductionMethod?: VehicleDeductionMethod;
  onUpdateVehicleMethod?: (method: VehicleDeductionMethod) => Promise<void>;
  onClose: () => void;
  onSaveReceipt: (form: ReceiptFormValues, localImageDataUrl: string | null) => Promise<void>;
  onSaveSplitReceipts?: (forms: ReceiptFormValues[], localImageDataUrl: string | null) => Promise<void>;
  onOcrScanSuccess: () => Promise<void>;
  onUpgradePlan: () => void;
}

export async function compressReceiptImage(file: File): Promise<{ base64: string; mimeType: string }> {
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
  existingReceipts,
  vehicleDeductionMethod = 'unset',
  onUpdateVehicleMethod,
  onClose,
  onSaveReceipt,
  onSaveSplitReceipts,
  onOcrScanSuccess,
  onUpgradePlan,
}: ScanReceiptModalProps) {
  const activePlan = getPlanById(planTier);
  const quotaReached = scansUsedThisMonth >= activePlan.ocrLimitPerMonth;
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  const todayIso = new Date().toISOString().slice(0, 10);
  const homeCurrency = (defaultCurrency || 'USD').toUpperCase();

  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [uploadDataUrl, setUploadDataUrl] = useState<string | null>(null);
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
  const [tipAmount, setTipAmount] = useState('0');
  const [currency, setCurrency] = useState(homeCurrency);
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
  const [inServiceDate, setInServiceDate] = useState(todayIso);
  const [lineItemsSummary, setLineItemsSummary] = useState('');
  const [notes, setNotes] = useState('');
  const [ocrConfidence, setOcrConfidence] = useState<OcrConfidence>('manual');

  // Fix #9: Hotel Bill Splitter
  const [splitHotelEnabled, setSplitHotelEnabled] = useState(false);
  const [hotelLodgingAmount, setHotelLodgingAmount] = useState('');
  const [hotelMealsAmount, setHotelMealsAmount] = useState('0');
  const [hotelIncidentalsAmount, setHotelIncidentalsAmount] = useState('0');
  const [hotelMealAttendees, setHotelMealAttendees] = useState('');

  // Fix #15: Live FX lookup when foreign currency differs from homeCurrency
  const fetchFxRate = async (fromCurrency: string, forDate: string) => {
    const clean = fromCurrency.trim().toUpperCase();
    if (!clean || clean === homeCurrency || clean.length !== 3) {
      setExchangeRate('1');
      return;
    }
    setIsFetchingFx(true);
    try {
      const resp = await fetch(
        `/api/fx-rate?from=${encodeURIComponent(clean)}&to=${encodeURIComponent(homeCurrency)}&date=${encodeURIComponent(forDate)}`
      );
      if (resp.ok) {
        const data = (await resp.json()) as { rate?: number };
        if (typeof data.rate === 'number' && data.rate > 0) {
          setExchangeRate(data.rate.toFixed(4));
        }
      }
    } catch {
      // keep manual rate if network unavailable
    } finally {
      setIsFetchingFx(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    setCurrency(homeCurrency);
    setExchangeRate('1');
  }, [isOpen, homeCurrency]);

  const numericAmount = Number(amount) || 0;
  const numericRate =
    currency.trim().toUpperCase() === homeCurrency ? 1 : Math.max(0.0001, Number(exchangeRate) || 1);
  const homeConvertedAmount = Math.round(numericAmount * numericRate * 100) / 100;

  // Fix #15: Real-time duplicate detector
  const duplicateMatches = useMemo(() => {
    if (!vendor.trim() && numericAmount <= 0) return [];
    return findPotentialDuplicates(
      {
        vendor,
        date,
        amount: numericAmount,
        receiptNumber,
      },
      existingReceipts
    );
  }, [vendor, date, numericAmount, receiptNumber, existingReceipts]);

  if (!isOpen) return null;

  const activeCategoryVisual = getCategoryVisual(category);
  const ActiveCategoryIcon = activeCategoryVisual.icon;
  const showReceiptCard = scanCompleted || vendor.trim().length > 0 || numericAmount > 0;
  const isEquipmentOver2500 = category === 'Equipment & Hardware' && homeConvertedAmount > 2500;
  const isMeals = category === 'Business Meals';
  const isContractor = category === 'Contract Labor (1099)';
  const isHomeOffice = category === 'Home Office & Utilities';
  const isVehicle = category === 'Vehicle & Mileage';
  const isTravel = category === 'Travel & Lodging';

  const resetForm = () => {
    setPreviewDataUrl(null);
    setUploadDataUrl(null);
    setPreviewIsPdf(false);
    setIsScanning(false);
    setScanError(null);
    setScanCompleted(false);
    setVendor('');
    setDate(todayIso);
    setAmount('');
    setTaxAmount('0');
    setTipAmount('0');
    setCurrency(homeCurrency);
    setExchangeRate('1');
    setCategory('Office Supplies');
    setDeductiblePercent('100');
    setBusinessUsePercent('100');
    setStatus('needs_review');
    setPaymentMethod('');
    setReceiptNumber('');
    setBusinessPurpose('');
    setMealAttendees('');
    setContractorName('');
    setEquipmentTreatment('none');
    setInServiceDate(todayIso);
    setLineItemsSummary('');
    setNotes('');
    setOcrConfidence('manual');
    setSplitHotelEnabled(false);
    setHotelLodgingAmount('');
    setHotelMealsAmount('0');
    setHotelIncidentalsAmount('0');
    setHotelMealAttendees('');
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
      setUploadDataUrl(base64);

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

      const nextVendor = payload.vendor || '';
      const nextDate = payload.date || todayIso;
      const nextCurrency = (payload.currency || homeCurrency).toUpperCase();

      setVendor(nextVendor);
      setDate(nextDate);
      setAmount(payload.amount !== undefined ? String(payload.amount) : '');
      setTaxAmount(payload.taxAmount !== undefined ? String(payload.taxAmount) : '0');
      setTipAmount(payload.tipAmount !== undefined ? String(payload.tipAmount) : '0');
      setCurrency(nextCurrency);
      if (nextCurrency !== homeCurrency) {
        void fetchFxRate(nextCurrency, nextDate);
      } else {
        setExchangeRate('1');
      }

      const matchedCat = normalizeTaxCategory(payload.category);
      setCategory(matchedCat);
      const pct = Number.isFinite(Number(payload.deductiblePercent))
        ? String(payload.deductiblePercent)
        : String(CATEGORY_META[matchedCat].defaultDeductiblePercent);
      setDeductiblePercent(matchedCat === 'Entertainment' ? '0' : pct);
      setBusinessUsePercent(matchedCat === 'Entertainment' ? '0' : '100');

      const conf: OcrConfidence = ['high', 'medium', 'low'].includes(payload.confidence)
        ? payload.confidence
        : 'medium';
      setOcrConfidence(conf);

      // Fix #2: Every AI scan defaults to Needs Review so unconfirmed scans stay out of exports.
      setStatus(matchedCat === 'Entertainment' ? 'non_deductible' : 'needs_review');
      setPaymentMethod(payload.paymentMethod || '');
      setReceiptNumber(payload.receiptNumber || '');
      setBusinessPurpose(payload.businessPurpose || payload.notes || '');
      setMealAttendees(payload.mealAttendees || '');
      setContractorName(payload.contractorName || (matchedCat === 'Contract Labor (1099)' ? nextVendor : ''));
      setInServiceDate(nextDate);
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
    if (file) void processFile(file);
    e.target.value = '';
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void processFile(file);
  };

  const handleCategoryChange = (nextCategory: TaxCategory) => {
    setCategory(nextCategory);
    if (nextCategory === 'Entertainment') {
      setStatus('non_deductible');
      setDeductiblePercent('0');
      setBusinessUsePercent('0');
    } else {
      if (status === 'non_deductible') {
        setStatus('needs_review');
      }
      const defPct = CATEGORY_META[nextCategory].defaultDeductiblePercent;
      const busPct = Number(businessUsePercent) || 100;
      setDeductiblePercent(
        nextCategory === 'Home Office & Utilities' || nextCategory === 'Vehicle & Mileage'
          ? String(busPct)
          : String(defPct)
      );
    }
    if (nextCategory === 'Contract Labor (1099)' && !contractorName.trim() && vendor.trim()) {
      setContractorName(vendor.trim());
    }
    if (nextCategory !== 'Travel & Lodging') {
      setSplitHotelEnabled(false);
    } else if (!hotelLodgingAmount && amount) {
      setHotelLodgingAmount(amount);
    }
  };

  const handleBusinessUseChange = (nextVal: string) => {
    setBusinessUsePercent(nextVal);
    const clamped = Math.max(0, Math.min(100, Math.round(Number(nextVal) || 0)));
    if (category === 'Home Office & Utilities' || category === 'Vehicle & Mileage' || category === 'Equipment & Hardware') {
      setDeductiblePercent(String(clamped));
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

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!vendor.trim()) {
      setScanError('Please enter a vendor or merchant name.');
      return;
    }
    if (!businessPurpose.trim()) {
      setScanError('Please enter the business purpose for this expense.');
      return;
    }
    if (isMeals && !mealAttendees.trim()) {
      setScanError('Please list who attended this business meal (e.g., client name or prospect).');
      return;
    }
    if (isEquipmentOver2500 && equipmentTreatment === 'none') {
      setScanError('Equipment over $2,500 requires selecting $2,500 De Minimis Safe Harbor or Depreciation.');
      return;
    }
    if (isEquipmentOver2500 && !inServiceDate) {
      setScanError('Please enter the date this equipment was placed in service.');
      return;
    }

    // Fix #9: Hotel Bill Splitter
    if (isTravel && splitHotelEnabled && onSaveSplitReceipts) {
      const lodging = Math.max(0, Number(hotelLodgingAmount) || 0);
      const meals = Math.max(0, Number(hotelMealsAmount) || 0);
      const incidentals = Math.max(0, Number(hotelIncidentalsAmount) || 0);
      const splitTotal = Math.round((lodging + meals + incidentals) * 100) / 100;
      if (splitTotal <= 0) {
        setScanError('Enter at least one non-zero split line for the hotel bill.');
        return;
      }
      if (meals > 0 && !hotelMealAttendees.trim() && !mealAttendees.trim()) {
        setScanError('Please enter meal attendees for the split hotel meal portion.');
        return;
      }

      const splitForms: ReceiptFormValues[] = [];
      if (lodging > 0) {
        splitForms.push({
          vendor: `${vendor.trim()} (Lodging)`,
          date,
          amount: lodging,
          taxAmount: Number(taxAmount) || 0,
          tipAmount: 0,
          currency,
          exchangeRate: numericRate,
          homeCurrency,
          category: 'Travel & Lodging',
          deductiblePercent: 100,
          businessUsePercent: 100,
          status,
          paymentMethod,
          receiptNumber,
          businessPurpose: businessPurpose.trim(),
          notes: notes.trim(),
          lineItemsSummary: `Hotel room & occupancy charges (split from ${formatCurrencyShort(splitTotal, currency)})`,
          ocrConfidence,
          hasLocalImage: Boolean(uploadDataUrl),
        });
      }
      if (meals > 0) {
        splitForms.push({
          vendor: `${vendor.trim()} (Hotel Meals)`,
          date,
          amount: meals,
          taxAmount: 0,
          tipAmount: Number(tipAmount) || 0,
          currency,
          exchangeRate: numericRate,
          homeCurrency,
          category: 'Business Meals',
          deductiblePercent: 50,
          businessUsePercent: 100,
          status,
          paymentMethod,
          receiptNumber,
          businessPurpose: businessPurpose.trim(),
          mealAttendees: (hotelMealAttendees || mealAttendees).trim(),
          notes: 'Split hotel dining/room service (50% deductible)',
          lineItemsSummary: 'Hotel restaurant / room service meals',
          ocrConfidence,
          hasLocalImage: Boolean(uploadDataUrl),
        });
      }
      if (incidentals > 0) {
        splitForms.push({
          vendor: `${vendor.trim()} (Personal / Entertainment)`,
          date,
          amount: incidentals,
          taxAmount: 0,
          tipAmount: 0,
          currency,
          exchangeRate: numericRate,
          homeCurrency,
          category: 'Entertainment',
          deductiblePercent: 0,
          businessUsePercent: 0,
          status: 'non_deductible',
          paymentMethod,
          receiptNumber,
          businessPurpose: 'Non-deductible hotel incidentals / entertainment split',
          notes: 'Excluded from deductions',
          lineItemsSummary: 'Hotel incidentals, spa, or pay-per-view',
          ocrConfidence,
          hasLocalImage: Boolean(uploadDataUrl),
        });
      }

      setIsSaving(true);
      setScanError(null);
      try {
        await onSaveSplitReceipts(splitForms, uploadDataUrl);
        resetForm();
        onClose();
      } catch (err: unknown) {
        setScanError(err instanceof Error ? err.message : 'Failed to save split hotel bill.');
      } finally {
        setIsSaving(false);
      }
      return;
    }

    setIsSaving(true);
    setScanError(null);
    try {
      await onSaveReceipt(
        {
          vendor: vendor.trim(),
          date,
          amount: numericAmount,
          taxAmount: Number(taxAmount) || 0,
          tipAmount: Number(tipAmount) || 0,
          currency: currency.trim().toUpperCase() || homeCurrency,
          exchangeRate: numericRate,
          homeCurrency,
          category,
          deductiblePercent: Number(deductiblePercent) || 0,
          businessUsePercent: Number(businessUsePercent) || 100,
          status,
          paymentMethod,
          receiptNumber,
          businessPurpose: businessPurpose.trim(),
          mealAttendees: mealAttendees.trim(),
          contractorName: isContractor ? (contractorName.trim() || vendor.trim()) : contractorName.trim(),
          equipmentTreatment: isEquipmentOver2500 ? equipmentTreatment : 'none',
          inServiceDate: isEquipmentOver2500 ? inServiceDate : '',
          notes: notes.trim(),
          lineItemsSummary,
          ocrConfidence,
          hasLocalImage: Boolean(uploadDataUrl),
        },
        uploadDataUrl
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
      className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="scan-receipt-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-5xl max-h-[94vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-4 sm:px-6 py-4 border-b border-slate-200">
          <div>
            <h2 id="scan-receipt-title" className="text-lg font-semibold text-slate-900">
              Scan or Add Receipt
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              AI scans default to Needs Review until you confirm them. Photos back up to Cloud Storage.
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close modal"
            className="p-2 min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left column */}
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
                      Extracting vendor, tip, tax, and category...
                    </div>
                  </div>
                ) : previewDataUrl ? (
                  <div className="flex flex-col gap-3">
                    <div className="relative bg-white border border-slate-200 rounded-lg overflow-hidden max-h-64 flex items-center justify-center">
                      <img
                        src={previewDataUrl}
                        alt="Uploaded receipt preview"
                        className="max-h-64 w-auto object-contain"
                        referrerPolicy="no-referrer"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                    >
                      Replace Photo
                    </button>
                  </div>
                ) : previewIsPdf ? (
                  <div className="py-8 flex flex-col items-center gap-3">
                    <FileText className="w-8 h-8 text-slate-700" />
                    <span className="text-sm font-medium text-slate-900">PDF Receipt Ready</span>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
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
                      <p className="text-sm font-medium text-slate-900">Drop receipt image or PDF</p>
                      <p className="text-xs text-slate-500 mt-1">
                        JPG, PNG, WebP, HEIC, or PDF up to 10 MB
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2 mt-1">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="px-4 py-2.5 min-h-[44px] text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
                      >
                        Choose File
                      </button>
                      <button
                        type="button"
                        onClick={() => cameraInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                      >
                        <Camera className="w-4 h-4" />
                        Camera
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
                <div className="flex items-start gap-2.5 p-3.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-950">
                  <CheckCircle2 className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold">OCR complete · Marked Needs Review</span>
                    <p className="text-amber-900 mt-0.5">
                      Suggested category: <strong className={activeCategoryVisual.accentText}>{category}</strong>. Add business purpose and confirm before exporting.
                    </p>
                  </div>
                </div>
              )}

              {duplicateMatches.length > 0 && (
                <div className="flex items-start gap-2.5 p-3.5 bg-amber-50 border border-amber-300 rounded-lg text-xs text-amber-950">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold">Possible Duplicate Detected</span>
                    <p className="mt-0.5">
                      {duplicateMatches[0].existingReceipt.vendor}: {duplicateMatches[0].reason}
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
                <ExtractedReceiptPreview
                  vendor={vendor}
                  date={date}
                  amount={numericAmount}
                  taxAmount={Number(taxAmount) || 0}
                  tipAmount={Number(tipAmount) || 0}
                  currency={currency || homeCurrency}
                  homeCurrency={homeCurrency}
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
                  ocrConfidence={ocrConfidence}
                  cloudImageSynced={Boolean(uploadDataUrl)}
                />
              )}
            </div>

            {/* Right column */}
            <form id="receipt-scan-form" onSubmit={handleSubmit} className="lg:col-span-7 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label htmlFor="scan-vendor" className="block text-xs font-medium text-slate-700 mb-1">
                    Vendor / Merchant Name <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="scan-vendor"
                    type="text"
                    required
                    maxLength={140}
                    value={vendor}
                    onChange={(e) => {
                      setVendor(e.target.value);
                      if (isContractor && !contractorName) {
                        setContractorName(e.target.value);
                      }
                    }}
                    placeholder="e.g., Staples, Delta Air Lines, Blue Ribbon Bistro"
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
                    onChange={(e) => {
                      setDate(e.target.value);
                      if (currency !== homeCurrency) {
                        void fetchFxRate(currency, e.target.value);
                      }
                    }}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="col-span-2">
                    <label htmlFor="scan-amount" className="block text-xs font-medium text-slate-700 mb-1">
                      Total Paid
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
                      maxLength={3}
                      value={currency}
                      onChange={(e) => {
                        const val = e.target.value.toUpperCase();
                        setCurrency(val);
                        if (val.length === 3) void fetchFxRate(val, date);
                      }}
                      className="w-full px-2.5 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                    />
                  </div>
                </div>

                {/* Foreign Currency FX Box */}
                {currency.trim().toUpperCase() !== homeCurrency && (
                  <div className="sm:col-span-2 p-3 rounded-lg bg-blue-50 border border-blue-200 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-xs text-blue-950">
                      <Globe className="w-4 h-4 text-blue-700 shrink-0" />
                      <span>
                        FX Conversion to {homeCurrency}:{' '}
                        <strong className="font-mono tabular-nums">
                          {homeConvertedAmount.toFixed(2)} {homeCurrency}
                        </strong>
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <label htmlFor="scan-fx-rate" className="text-[11px] text-blue-900">
                        Rate:
                      </label>
                      <input
                        id="scan-fx-rate"
                        type="number"
                        step="0.0001"
                        min="0.0001"
                        value={exchangeRate}
                        onChange={(e) => setExchangeRate(e.target.value)}
                        className="w-24 px-2 py-1 text-xs font-mono bg-white border border-blue-300 rounded"
                      />
                      <button
                        type="button"
                        onClick={() => void fetchFxRate(currency, date)}
                        disabled={isFetchingFx}
                        className="px-2.5 py-1 text-[11px] font-semibold text-blue-900 bg-white border border-blue-300 rounded hover:bg-blue-100 cursor-pointer"
                      >
                        {isFetchingFx ? 'Fetching...' : 'Live Rate'}
                      </button>
                    </div>
                  </div>
                )}

                <div>
                  <label htmlFor="scan-category" className="block text-xs font-medium text-slate-700 mb-1">
                    Tax Category (Schedule C)
                  </label>
                  <select
                    id="scan-category"
                    value={category}
                    onChange={(e) => handleCategoryChange(e.target.value as TaxCategory)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                  >
                    {TAX_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat} ({CATEGORY_META[cat].taxLineCode})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="scan-status" className="block text-xs font-medium text-slate-700 mb-1">
                    Review Status
                  </label>
                  <select
                    id="scan-status"
                    value={status}
                    onChange={(e) => handleStatusChange(e.target.value as ReceiptStatus)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                  >
                    <option value="needs_review">Needs Review (Excluded from exports)</option>
                    <option value="verified">Confirmed Deductible</option>
                    <option value="non_deductible">Non-Deductible (0%)</option>
                  </select>
                </div>

                <div className="grid grid-cols-3 gap-2 sm:col-span-2">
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
                      className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label htmlFor="scan-tip" className="block text-xs font-medium text-slate-700 mb-1">
                      Tip Amount
                    </label>
                    <input
                      id="scan-tip"
                      type="number"
                      step="0.01"
                      min="0"
                      value={tipAmount}
                      onChange={(e) => setTipAmount(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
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
                      className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                {/* Fix #8: Business Purpose (Required on every receipt) */}
                <div className="sm:col-span-2">
                  <label htmlFor="scan-purpose" className="block text-xs font-medium text-slate-700 mb-1">
                    Business Purpose <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="scan-purpose"
                    type="text"
                    required
                    maxLength={300}
                    value={businessPurpose}
                    onChange={(e) => setBusinessPurpose(e.target.value)}
                    placeholder="Why was this expense necessary for your business?"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                </div>

                {/* Fix #8: Meal Attendees required for Business Meals */}
                {isMeals && (
                  <div className="sm:col-span-2 p-3 rounded-lg bg-amber-50 border border-amber-200 space-y-2">
                    <label htmlFor="scan-attendees" className="block text-xs font-semibold text-amber-950">
                      Meal Attendees &amp; Relationship (50% Limit) <span className="text-red-600">*</span>
                    </label>
                    <input
                      id="scan-attendees"
                      type="text"
                      required
                      maxLength={240}
                      value={mealAttendees}
                      onChange={(e) => setMealAttendees(e.target.value)}
                      placeholder="e.g., Alex Rivera (Acme Corp Client)"
                      className="w-full px-3 py-2 text-sm bg-white border border-amber-300 rounded-lg"
                    />
                  </div>
                )}

                {/* Fix #13: Contractor Payee for Contract Labor (1099) */}
                {isContractor && (
                  <div className="sm:col-span-2 p-3 rounded-lg bg-emerald-50 border border-emerald-200 space-y-1.5">
                    <label htmlFor="scan-contractor" className="block text-xs font-semibold text-emerald-950">
                      1099-NEC Contractor Payee Name (Tracked toward $2,000 threshold)
                    </label>
                    <input
                      id="scan-contractor"
                      type="text"
                      maxLength={140}
                      value={contractorName}
                      onChange={(e) => setContractorName(e.target.value)}
                      placeholder={vendor || 'Contractor legal / DBA name'}
                      className="w-full px-3 py-2 text-sm bg-white border border-emerald-300 rounded-lg"
                    />
                  </div>
                )}

                {/* Fix #10: Equipment > $2,500 */}
                {isEquipmentOver2500 && (
                  <div className="sm:col-span-2 p-3.5 rounded-lg bg-indigo-50 border border-indigo-200 space-y-3">
                    <div className="text-xs font-semibold text-indigo-950">
                      Equipment over $2,500 detected — Choose CPA Tax Treatment
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label htmlFor="scan-equip-rule" className="block text-[11px] font-medium text-indigo-900 mb-1">
                          Rule *
                        </label>
                        <select
                          id="scan-equip-rule"
                          value={equipmentTreatment}
                          onChange={(e) => setEquipmentTreatment(e.target.value as EquipmentTreatment)}
                          className="w-full px-2.5 py-2 text-xs bg-white border border-indigo-300 rounded-lg"
                        >
                          <option value="none">Select treatment...</option>
                          <option value="de_minimis">Expense ($2,500 De Minimis Safe Harbor)</option>
                          <option value="depreciate">Depreciate (Sec. 179 / MACRS)</option>
                        </select>
                      </div>
                      <div>
                        <label htmlFor="scan-in-service" className="block text-[11px] font-medium text-indigo-900 mb-1">
                          In-Service Date *
                        </label>
                        <input
                          id="scan-in-service"
                          type="date"
                          value={inServiceDate}
                          onChange={(e) => setInServiceDate(e.target.value)}
                          className="w-full px-2.5 py-2 text-xs font-mono bg-white border border-indigo-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label htmlFor="scan-equip-bus" className="block text-[11px] font-medium text-indigo-900 mb-1">
                          Business-Use %
                        </label>
                        <input
                          id="scan-equip-bus"
                          type="number"
                          min="0"
                          max="100"
                          value={businessUsePercent}
                          onChange={(e) => handleBusinessUseChange(e.target.value)}
                          className="w-full px-2.5 py-2 text-xs font-mono bg-white border border-indigo-300 rounded-lg"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* Fix #12: Home Office Line 30 Business Use % */}
                {isHomeOffice && (
                  <div className="sm:col-span-2 p-3 rounded-lg bg-cyan-50 border border-cyan-200 flex items-center justify-between gap-4">
                    <div className="text-xs text-cyan-950">
                      <span className="font-semibold">Schedule C Line 30 Business-Use %</span>
                      <p className="text-[11px] text-cyan-800">Only your business share of home office utilities is deductible.</p>
                    </div>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      value={businessUsePercent}
                      onChange={(e) => handleBusinessUseChange(e.target.value)}
                      className="w-24 px-2.5 py-1.5 text-sm font-mono bg-white border border-cyan-300 rounded-lg"
                    />
                  </div>
                )}

                {/* Fix #11: Vehicle One-Time Method Prompt + Business Use % */}
                {isVehicle && (
                  <div className="sm:col-span-2 p-3.5 rounded-lg bg-orange-50 border border-orange-200 space-y-2.5">
                    {vehicleDeductionMethod === 'unset' && onUpdateVehicleMethod ? (
                      <div>
                        <div className="text-xs font-semibold text-orange-950">
                          One-Time Vehicle Question: How do you claim vehicle expenses on Schedule C?
                        </div>
                        <div className="flex flex-wrap gap-2 mt-2">
                          <button
                            type="button"
                            onClick={() => void onUpdateVehicleMethod('mileage')}
                            className="px-3 py-1.5 text-xs font-medium bg-white border border-orange-300 rounded-lg hover:bg-orange-100 cursor-pointer"
                          >
                            Standard Mileage Rate (72.5¢ / 76¢ in 2026)
                          </button>
                          <button
                            type="button"
                            onClick={() => void onUpdateVehicleMethod('actual')}
                            className="px-3 py-1.5 text-xs font-medium bg-white border border-orange-300 rounded-lg hover:bg-orange-100 cursor-pointer"
                          >
                            Actual Costs (Fuel, Repairs, Insurance)
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="text-xs text-orange-950">
                        Vehicle election:{' '}
                        <strong className="capitalize">
                          {vehicleDeductionMethod === 'mileage'
                            ? 'Standard Mileage Rate (keep fuel receipts for records only)'
                            : 'Actual Vehicle Expenses'}
                        </strong>
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-xs text-orange-900">Vehicle Business-Use %</span>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        value={businessUsePercent}
                        onChange={(e) => handleBusinessUseChange(e.target.value)}
                        className="w-24 px-2.5 py-1.5 text-sm font-mono bg-white border border-orange-300 rounded-lg"
                      />
                    </div>
                  </div>
                )}

                {/* Fix #9: Hotel Bill Splitter */}
                {isTravel && onSaveSplitReceipts && (
                  <div className="sm:col-span-2 p-3.5 rounded-lg bg-sky-50 border border-sky-200 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-semibold text-sky-950">
                        <Split className="w-4 h-4 text-sky-700" />
                        <span>Hotel Bill Splitter (Lodging vs. 50% Meals vs. 0% Incidentals)</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const next = !splitHotelEnabled;
                          setSplitHotelEnabled(next);
                          if (next && !hotelLodgingAmount && amount) {
                            setHotelLodgingAmount(amount);
                          }
                        }}
                        className="px-2.5 py-1 text-[11px] font-semibold bg-white border border-sky-300 text-sky-900 rounded cursor-pointer"
                      >
                        {splitHotelEnabled ? 'Cancel Split' : 'Split Hotel Folio'}
                      </button>
                    </div>

                    {splitHotelEnabled && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                        <div>
                          <label className="block text-[11px] text-sky-900 mb-1">
                            Room &amp; Lodging (100%)
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={hotelLodgingAmount}
                            onChange={(e) => setHotelLodgingAmount(e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-sky-300 rounded"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-sky-900 mb-1">
                            Room Meals (50%)
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={hotelMealsAmount}
                            onChange={(e) => setHotelMealsAmount(e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-sky-300 rounded"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-sky-900 mb-1">
                            Incidentals / Spa (0%)
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={hotelIncidentalsAmount}
                            onChange={(e) => setHotelIncidentalsAmount(e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-sky-300 rounded"
                          />
                        </div>
                        {Number(hotelMealsAmount) > 0 && (
                          <div className="sm:col-span-3">
                            <input
                              type="text"
                              value={hotelMealAttendees}
                              onChange={(e) => setHotelMealAttendees(e.target.value)}
                              placeholder="Hotel meal attendees (e.g., Solo travel dinner or Client name) *"
                              className="w-full px-2.5 py-1.5 text-xs bg-white border border-sky-300 rounded"
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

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
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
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
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Schedule C Line
                  </label>
                  <div
                    className={`px-3 py-2 text-xs rounded-lg border flex items-center gap-2 ${activeCategoryVisual.surfaceTint} ${activeCategoryVisual.borderTint} ${activeCategoryVisual.accentText}`}
                  >
                    <ActiveCategoryIcon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate font-medium">{CATEGORY_META[category].taxLineCode}</span>
                  </div>
                </div>

                <div>
                  <label htmlFor="scan-items" className="block text-xs font-medium text-slate-700 mb-1">
                    Line Items Summary
                  </label>
                  <input
                    id="scan-items"
                    type="text"
                    maxLength={400}
                    value={lineItemsSummary}
                    onChange={(e) => setLineItemsSummary(e.target.value)}
                    placeholder="Key items or services"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="scan-notes" className="block text-xs font-medium text-slate-700 mb-1">
                    Additional CPA Memo (Optional)
                  </label>
                  <textarea
                    id="scan-notes"
                    rows={2}
                    maxLength={500}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Extra notes for your bookkeeper or CPA"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
            </form>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-4 border-t border-slate-200 bg-slate-50">
          <div className="text-xs text-slate-500 font-mono tabular-nums">
            Deductible ({homeCurrency}):{' '}
            <span className="font-semibold text-slate-900">
              {homeCurrency}{' '}
              {(
                (homeConvertedAmount *
                  (status === 'non_deductible' || category === 'Entertainment'
                    ? 0
                    : Number(deductiblePercent) || 0)) /
                100
              ).toFixed(2)}
            </span>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleClose}
              disabled={isScanning || isSaving}
              className="px-4 py-2.5 min-h-[44px] text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="receipt-scan-form"
              disabled={isScanning || isSaving}
              className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer disabled:opacity-50"
            >
              {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
              {isTravel && splitHotelEnabled ? 'Save Split Hotel Entries' : 'Save to Cloud Ledger'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function formatCurrencyShort(val: number, cur: string): string {
  return `${(cur || 'USD').toUpperCase()} ${val.toFixed(2)}`;
}
