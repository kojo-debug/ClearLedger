import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CloudOff, ImageOff, Loader2, RefreshCw, Trash2 } from 'lucide-react';
import {
  CATEGORY_META,
  TAX_CATEGORIES,
  sanitizeReceiptPayload,
  type EquipmentTreatment,
  type Receipt,
  type ReceiptFormValues,
  type ReceiptStatus,
  type TaxCategory,
  type UserProfile,
  type VehicleCostType,
} from '../types/receipt';
import {
  coerceEquipmentTreatment,
  defaultBusinessUsePercent,
  equipmentTreatmentOptions,
  getEquipmentThreshold,
  getEquipmentTreatmentLabel,
  guessVehicleCostType,
  usesBusinessUsePercent,
} from '../lib/taxRules';
import {
  getCategoryTaxLine,
  getCountryDefaultDeductiblePercent,
  getCountryTaxConfig,
} from '../lib/countryTaxRules';
import { reviewIssues, type ReviewField } from '../lib/reviewChecks';
import { findPotentialDuplicates } from '../lib/cpaPackage';
import { BUSINESS_FOOD_CATEGORY, BUSINESS_FOOD_PURPOSE, isPersonalGrocery } from '../lib/groceries';
import { fetchFxRate } from '../lib/receiptCapture';
import { formatCurrency } from '../lib/exportReports';
import { getLocalReceiptImage } from '../lib/localImageStore';
import { FieldLabel, PrimaryButton, Segmented, Sheet, inputClass } from './ui';

export interface ReceiptSheetProps {
  open: boolean;
  /** Existing receipt when editing; omit to add a new one by hand. */
  receipt?: Receipt | null;
  initial: ReceiptFormValues;
  profile: UserProfile | null;
  homeCurrency: string;
  existingReceipts: Receipt[];
  hasMileageLogs: boolean;
  onClose: () => void;
  onSave: (form: ReceiptFormValues) => Promise<void>;
  onSaveSplit: (forms: ReceiptFormValues[]) => Promise<void>;
  onDelete?: (receiptId: string) => Promise<void>;
  onRetryUpload?: (receipt: Receipt) => Promise<void>;
}

type NumKey = 'amount' | 'taxAmount' | 'tipAmount' | 'exchangeRate' | 'businessUsePercent' | 'deductiblePercent';

function toNumText(n: number | undefined, fallback = ''): string {
  return n === undefined || n === null || Number.isNaN(n) ? fallback : String(n);
}

function numsFrom(initial: ReceiptFormValues): Record<NumKey, string> {
  return {
    // Always shown with cents, like every other amount in the app: 2799 shows as 2799.00.
    amount: initial.amount ? Number(initial.amount).toFixed(2) : '',
    taxAmount: toNumText(initial.taxAmount, '0'),
    tipAmount: toNumText(initial.tipAmount, '0'),
    exchangeRate: toNumText(initial.exchangeRate, '1'),
    businessUsePercent: toNumText(initial.businessUsePercent, '100'),
    deductiblePercent: toNumText(initial.deductiblePercent, '100'),
  };
}

export function ReceiptSheet({
  open,
  receipt,
  initial,
  profile,
  homeCurrency,
  existingReceipts,
  hasMileageLogs,
  onClose,
  onSave,
  onSaveSplit,
  onDelete,
  onRetryUpload,
}: ReceiptSheetProps) {
  const [draft, setDraft] = useState<ReceiptFormValues>(initial);
  const [nums, setNums] = useState<Record<NumKey, string>>(() => numsFrom(initial));
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [split, setSplit] = useState({ on: false, lodging: '', meals: '', incidentals: '', attendees: '' });

  useEffect(() => {
    if (!open) return;
    setDraft(initial);
    setNums(numsFrom(initial));
    setError(null);
    setConfirmDelete(false);
    setDeleting(false);
    setShowMore(false);
    setSplit({ on: false, lodging: initial.amount ? String(initial.amount) : '', meals: '', incidentals: '', attendees: '' });
  }, [open, initial]);

  useEffect(() => {
    let cancelled = false;
    setImageUrl(null);
    if (!open || !receipt) return;
    (async () => {
      const local = receipt.hasLocalImage ? await getLocalReceiptImage(receipt.id) : null;
      if (!cancelled) setImageUrl(local || receipt.cloudImageUrl || null);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, receipt]);

  const form: ReceiptFormValues = useMemo(
    () => ({
      ...draft,
      amount: Number(nums.amount) || 0,
      taxAmount: Number(nums.taxAmount) || 0,
      tipAmount: Number(nums.tipAmount) || 0,
      exchangeRate: draft.currency === homeCurrency ? 1 : Number(nums.exchangeRate) || 1,
      businessUsePercent: Math.max(0, Math.min(100, Math.round(Number(nums.businessUsePercent) || 0))),
      deductiblePercent: Math.max(0, Math.min(100, Math.round(Number(nums.deductiblePercent) || 0))),
      homeCurrency,
    }),
    [draft, nums, homeCurrency]
  );

  const country = profile?.country;
  const countryCfg = getCountryTaxConfig(country);
  const equipmentThreshold = getEquipmentThreshold(country);

  // The same function that saves the receipt computes the preview, so they can never disagree.
  const preview = useMemo(() => sanitizeReceiptPayload('preview', form, country), [form, country]);
  const issues = useMemo(
    () =>
      reviewIssues(
        { ...form, convertedAmount: preview.convertedAmount, equipmentTreatment: preview.equipmentTreatment },
        country
      ),
    [form, preview, country]
  );
  const flag = (field: ReviewField): string | false => issues.find((i) => i.field === field)?.message ?? false;
  const blocking = issues.filter((i) => i.blocking);

  const duplicates = useMemo(
    () =>
      form.vendor.trim() || form.amount > 0
        ? findPotentialDuplicates(
            { id: receipt?.id, vendor: form.vendor, date: form.date, amount: form.amount, receiptNumber: form.receiptNumber },
            existingReceipts
          )
        : [],
    [form.vendor, form.date, form.amount, form.receiptNumber, existingReceipts, receipt?.id]
  );

  const chosenMethod = profile?.vehicleDeductionMethod;
  const vehicleMethod =
    chosenMethod === 'mileage' || chosenMethod === 'actual' ? chosenMethod : hasMileageLogs ? 'mileage' : 'actual';

  if (!open) return null;

  const set = <K extends keyof ReceiptFormValues>(key: K, value: ReceiptFormValues[K]) =>
    setDraft((prev) => ({ ...prev, [key]: value }));
  const amountSymbol = formatCurrency(0, draft.currency || homeCurrency).replace(/[\d.,\s]+/g, '') || '$';
  const setNum = (key: NumKey, value: string) => setNums((prev) => ({ ...prev, [key]: value }));

  const changeCategory = (category: TaxCategory) => {
    const converted = preview.convertedAmount;
    setDraft((prev) => ({
      ...prev,
      category,
      status: category === 'Entertainment' ? 'non_deductible' : prev.status === 'non_deductible' ? 'needs_review' : prev.status,
      equipmentTreatment:
        category === 'Equipment & Hardware' ? coerceEquipmentTreatment(prev.equipmentTreatment, converted, country) : 'none',
      inServiceDate: category === 'Equipment & Hardware' ? prev.inServiceDate || prev.date : '',
      vehicleCostType:
        category === 'Vehicle & Mileage'
          ? prev.vehicleCostType || guessVehicleCostType(prev.vendor, prev.lineItemsSummary, prev.notes)
          : undefined,
      contractorName:
        category === 'Contract Labor (1099)' ? prev.contractorName || prev.vendor : prev.contractorName,
    }));
    setNums((prev) => ({
      ...prev,
      businessUsePercent: String(defaultBusinessUsePercent(category, profile)),
      deductiblePercent: String(
        category === 'Entertainment' || category === 'Business Meals'
          ? getCountryDefaultDeductiblePercent(category, country)
          : CATEGORY_META[category].defaultDeductiblePercent
      ),
    }));
  };

  const changeCurrency = async (raw: string) => {
    const currency = raw.trim().toUpperCase().slice(0, 3);
    set('currency', currency);
    if (currency.length === 3 && currency !== homeCurrency) {
      const rate = await fetchFxRate(currency, homeCurrency, form.date);
      if (rate) setNum('exchangeRate', rate.toFixed(4));
    } else if (currency === homeCurrency) {
      setNum('exchangeRate', '1');
    }
  };

  const save = async (status: ReceiptStatus, changes: Partial<ReceiptFormValues> = {}) => {
    setError(null);
    const final: ReceiptFormValues = { ...form, ...changes, status };
    if (status === 'verified' && blocking.length > 0) {
      setError(blocking[0].message);
      return;
    }
    setSaving(true);
    try {
      if (form.category === 'Travel & Lodging' && split.on) {
        const forms = buildHotelSplit(final, split, countryCfg.mealsDeductiblePercent);
        if (!forms) {
          setError('Enter at least one amount to split, and who was at any meals.');
          setSaving(false);
          return;
        }
        await onSaveSplit(forms);
      } else {
        await onSave(final);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save this receipt.');
    } finally {
      setSaving(false);
    }
  };

  const isEquipment = form.category === 'Equipment & Hardware';
  const isMeals = form.category === 'Business Meals';
  const isVehicle = form.category === 'Vehicle & Mileage';
  const isTravel = form.category === 'Travel & Lodging';
  const isContractor = form.category === 'Contract Labor (1099)';
  const showBusinessUse = usesBusinessUsePercent(form.category);
  const showDeductiblePct = !showBusinessUse && form.category !== 'Entertainment';
  const foreign = form.currency !== homeCurrency;
  const notBackedUp = receipt && receipt.hasLocalImage && !receipt.cloudImageSynced;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={receipt ? 'Edit receipt' : 'Add a receipt'}
      footer={
        <div className="space-y-2.5">
          {error && (
            <p role="alert" className="text-[14px] font-medium text-dupe-ink">
              {error}
            </p>
          )}
          <div className="flex items-center justify-between text-[14px]">
            <span className="text-ink-soft">Counts toward deductions</span>
            <span className="amount-wide text-[17px]">{formatCurrency(preview.deductibleAmount, homeCurrency)}</span>
          </div>
          {receipt && onDelete ? (
            <div className="grid grid-cols-[auto_1fr] gap-2.5">
              <button
                type="button"
                disabled={saving || deleting}
                onClick={async () => {
                  if (!confirmDelete) {
                    setConfirmDelete(true);
                    return;
                  }
                  setDeleting(true);
                  setError(null);
                  try {
                    await onDelete(receipt.id);
                    onClose();
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Could not delete this receipt.');
                    setConfirmDelete(false);
                  } finally {
                    setDeleting(false);
                  }
                }}
                className={`min-h-[54px] px-4 rounded-2xl border-[1.5px] flex items-center justify-center gap-2 font-semibold text-[15px] transition-colors cursor-pointer disabled:opacity-50 ${
                  confirmDelete
                    ? 'bg-dupe-ink border-dupe-ink text-white'
                    : 'border-dupe-ink/25 bg-dupe/40 text-dupe-ink hover:bg-dupe/70'
                }`}
              >
                {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                <span>{confirmDelete ? 'Confirm delete' : 'Delete'}</span>
              </button>
              <PrimaryButton
                disabled={saving || deleting}
                onClick={() => void save(form.status === 'non_deductible' ? 'non_deductible' : 'verified')}
              >
                {saving ? <Loader2 className="w-5 h-5 animate-spin" /> : 'Save changes'}
              </PrimaryButton>
            </div>
          ) : (
            <PrimaryButton
              disabled={saving}
              onClick={() => void save(form.status === 'non_deductible' ? 'non_deductible' : 'verified')}
            >
              {saving ? <Loader2 className="w-5 h-5 animate-spin" /> : 'Save receipt'}
            </PrimaryButton>
          )}
        </div>
      }
    >
      <div className="space-y-5 pt-1">
        {receipt && form.category === 'Business Meals' && !receipt.isSample && (
          <div className="flex items-center justify-between gap-3 rounded-xl bg-slip border border-rule px-3.5 py-2.5">
            <p className="text-[14px] leading-snug text-ink-soft">
              {form.status === 'non_deductible' ? (
                <>Saved as a <span className="font-semibold text-ink">personal meal</span>, so it doesn’t count.</>
              ) : (
                <>Counted as a <span className="font-semibold text-ink">business meal</span> at {form.deductiblePercent}%.</>
              )}
            </p>
            <button
              type="button"
              disabled={saving}
              onClick={() => void save(form.status === 'non_deductible' ? 'verified' : 'non_deductible')}
              className="shrink-0 min-h-[44px] px-3.5 rounded-xl border-[1.5px] border-rule bg-paper text-[14px] font-semibold text-carbon hover:bg-carbon-wash transition-colors cursor-pointer disabled:opacity-60"
            >
              {form.status === 'non_deductible' ? 'This was for business' : 'This was personal'}
            </button>
          </div>
        )}
        {receipt && isPersonalGrocery(form) && (
          <div className="rounded-xl bg-carbon-wash px-3.5 py-3 space-y-2.5">
            <p className="text-[14px] leading-snug text-carbon-deep">
              <span className="font-semibold">Saved as personal groceries.</span> Food for yourself or your home
              isn’t deductible. If you bought it for your business, for example as a caterer or for a rental, it counts.
            </p>
            <button
              type="button"
              disabled={saving}
              onClick={() =>
                void save('verified', {
                  category: BUSINESS_FOOD_CATEGORY,
                  businessPurpose: BUSINESS_FOOD_PURPOSE,
                  deductiblePercent: CATEGORY_META[BUSINESS_FOOD_CATEGORY].defaultDeductiblePercent,
                  businessUsePercent: defaultBusinessUsePercent(BUSINESS_FOOD_CATEGORY, profile),
                })
              }
              className="w-full min-h-[48px] rounded-xl bg-carbon hover:bg-carbon-deep text-white font-semibold text-[15px] transition-colors cursor-pointer disabled:opacity-60"
            >
              This was for my business
            </button>
            <p className="text-[12px] text-ink-soft leading-snug">
              Future receipts from {form.vendor || 'this store'} will count as business food too. You can change any of them back.
            </p>
          </div>
        )}
        {receipt && (
          <div className="flex gap-3 items-start">
            <div className="w-[76px] h-[96px] rounded-lg bg-slip border border-rule overflow-hidden shrink-0 flex items-center justify-center">
              {imageUrl ? (
                imageUrl.startsWith('data:application/pdf') ? (
                  <span className="text-[12px] font-semibold text-muted">PDF</span>
                ) : (
                  <a href={imageUrl} target="_blank" rel="noopener noreferrer" aria-label="Open the receipt photo">
                    <img src={imageUrl} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                  </a>
                )
              ) : (
                <ImageOff className="w-5 h-5 text-muted" aria-label="No photo" />
              )}
            </div>
            <div className="text-[13px] text-ink-soft space-y-1.5 pt-0.5">
              {receipt.isSample && <p className="font-semibold text-ink">Sample receipt. It never goes into exports.</p>}
              {notBackedUp ? (
                <div className="space-y-1.5">
                  <p className="flex items-center gap-1.5 font-semibold text-dupe-ink">
                    <CloudOff className="w-4 h-4" /> Photo is only on this phone
                  </p>
                  {onRetryUpload && (
                    <button
                      type="button"
                      disabled={retrying}
                      onClick={async () => {
                        setRetrying(true);
                        try {
                          await onRetryUpload(receipt);
                        } catch (err) {
                          setError(err instanceof Error ? err.message : 'Backup failed. Try again on Wi-Fi.');
                        } finally {
                          setRetrying(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-full bg-ink text-white text-[13px] font-semibold"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${retrying ? 'animate-spin' : ''}`} /> Back up now
                    </button>
                  )}
                </div>
              ) : receipt.cloudImageSynced ? (
                <p>Photo backed up to your account.</p>
              ) : (
                <p>No photo attached.</p>
              )}
            </div>
          </div>
        )}

        {duplicates.length > 0 && (
          <div className="rounded-xl bg-dupe text-dupe-ink px-3.5 py-3 text-[14px] flex gap-2.5">
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">This may be a duplicate</p>
              <p className="mt-0.5">{duplicates[0].reason}.</p>
            </div>
          </div>
        )}

        <div>
          <FieldLabel htmlFor="rs-vendor" flagged={flag('vendor')}>
            Paid to
          </FieldLabel>
          <input
            id="rs-vendor"
            className={inputClass}
            value={draft.vendor === 'Unreadable receipt' || draft.vendor === 'Receipt photo' ? '' : draft.vendor}
            placeholder="Store, person or company"
            autoComplete="off"
            onChange={(e) => set('vendor', e.target.value)}
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <FieldLabel htmlFor="rs-amount" flagged={flag('amount') ? 'Check' : false}>
              Total paid
            </FieldLabel>
            <div className="relative">
              {/* The currency symbol sits in front of the number so the field reads like a price. */}
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 amount-wide text-[18px] text-muted pointer-events-none" aria-hidden="true">
                {amountSymbol}
              </span>
              <input
                id="rs-amount"
                className={`${inputClass} amount-wide text-[18px]`}
                style={{ paddingLeft: `calc(22px + ${amountSymbol.length}ch)` }}
                inputMode="decimal"
                placeholder="0.00"
                value={nums.amount}
                onChange={(e) => setNum('amount', e.target.value)}
                onBlur={() => {
                  const n = Number(nums.amount.replace(/,/g, ''));
                  if (nums.amount.trim() && Number.isFinite(n)) setNum('amount', n.toFixed(2));
                }}
              />
            </div>
          </div>
          <div>
            <FieldLabel htmlFor="rs-date" flagged={flag('date') ? 'Check' : false}>
              Date
            </FieldLabel>
            <input
              id="rs-date"
              type="date"
              className={inputClass}
              value={draft.date}
              onChange={(e) => set('date', e.target.value)}
            />
          </div>
        </div>

        <div>
          <FieldLabel htmlFor="rs-category" hint={getCategoryTaxLine(form.category, country, preview.equipmentTreatment).code}>
            What kind of expense
          </FieldLabel>
          <select
            id="rs-category"
            className={inputClass}
            value={form.category}
            onChange={(e) => changeCategory(e.target.value as TaxCategory)}
          >
            {TAX_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <p className="text-[13px] text-muted mt-1.5 leading-snug">{CATEGORY_META[form.category].guidance}</p>
        </div>

        <div>
          <FieldLabel htmlFor="rs-purpose" flagged={flag('businessPurpose')}>
            What it was for
          </FieldLabel>
          <input
            id="rs-purpose"
            className={inputClass}
            value={draft.businessPurpose || ''}
            placeholder="e.g. Printer ink for client proposals"
            onChange={(e) => set('businessPurpose', e.target.value)}
          />
        </div>

        {isMeals && (
          <div>
            <FieldLabel htmlFor="rs-attendees" flagged={flag('mealAttendees')}>
              Who was there
            </FieldLabel>
            <input
              id="rs-attendees"
              className={inputClass}
              value={draft.mealAttendees || ''}
              placeholder="e.g. Dana Ruiz, client at Northwind"
              onChange={(e) => set('mealAttendees', e.target.value)}
            />
            <p className="text-[13px] text-muted mt-1.5">{countryCfg.mealsNote}</p>
          </div>
        )}

        {isContractor && (
          <div>
            <FieldLabel
              htmlFor="rs-contractor"
              hint={
                countryCfg.contractorThreshold > 0
                  ? `${countryCfg.contractorFormName} at ${countryCfg.contractorThreshold.toLocaleString()}+`
                  : countryCfg.contractorFormName
              }
            >
              Contractor name
            </FieldLabel>
            <input
              id="rs-contractor"
              className={inputClass}
              value={draft.contractorName || ''}
              onChange={(e) => set('contractorName', e.target.value)}
            />
          </div>
        )}

        {isVehicle && (
          <div>
            <FieldLabel htmlFor="rs-vehicle" flagged={flag('vehicleCostType')}>
              Vehicle cost
            </FieldLabel>
            <Segmented<VehicleCostType>
              name="Vehicle cost"
              value={draft.vehicleCostType || 'operating'}
              onChange={(v) => set('vehicleCostType', v)}
              options={[
                { value: 'operating', label: 'Fuel, repairs, insurance' },
                { value: 'parking_tolls', label: 'Parking or tolls' },
              ]}
            />
            <p className="text-[13px] text-muted mt-1.5 leading-snug">
              {vehicleMethod === 'mileage'
                ? (draft.vehicleCostType || 'operating') === 'operating'
                  ? `You use the ${countryCfg.distanceUnit === 'km' ? 'standard distance rate' : 'standard mileage rate'}, so this is kept for records but not deducted. The rate already covers it.`
                  : 'Parking and tolls are deducted on top of the distance rate.'
                : 'Actual expenses: deducted at your business-use %.'}
            </p>
          </div>
        )}

        {isEquipment && (
          <div className="space-y-3">
            <div>
              <FieldLabel htmlFor="rs-equipment" flagged={flag('equipmentTreatment')}>
                How to deduct it
              </FieldLabel>
              <select
                id="rs-equipment"
                className={inputClass}
                value={preview.equipmentTreatment}
                onChange={(e) => set('equipmentTreatment', e.target.value as EquipmentTreatment)}
              >
                {preview.equipmentTreatment === 'none' && <option value="none">Choose one</option>}
                {equipmentTreatmentOptions(preview.convertedAmount, country).map((t) => (
                  <option key={t} value={t}>
                    {getEquipmentTreatmentLabel(t, country)}
                  </option>
                ))}
              </select>
              <p className="text-[13px] text-muted mt-1.5 leading-snug">
                {preview.convertedAmount > equipmentThreshold
                  ? countryCfg.equipmentAboveThresholdNote
                  : preview.equipmentTreatment === 'de_minimis'
                    ? countryCfg.equipmentBelowThresholdNote
                    : `${countryCfg.formShortName} capital equipment treatment.`}
              </p>
            </div>
            {preview.equipmentTreatment !== 'de_minimis' && preview.equipmentTreatment !== 'none' && (
              <div>
                <FieldLabel htmlFor="rs-inservice" flagged={flag('inServiceDate')}>
                  First used for work on
                </FieldLabel>
                <input
                  id="rs-inservice"
                  type="date"
                  className={inputClass}
                  value={draft.inServiceDate || ''}
                  onChange={(e) => set('inServiceDate', e.target.value)}
                />
              </div>
            )}
          </div>
        )}

        {showBusinessUse && (
          <div>
            <FieldLabel
              htmlFor="rs-business-use"
              hint={
                form.category === 'Home Office & Utilities'
                  ? `Your home office default is ${profile?.homeOfficeBusinessUsePercent ?? 25}%`
                  : undefined
              }
            >
              Business use
            </FieldLabel>
            <div className="flex items-center gap-3">
              <input
                id="rs-business-use"
                type="range"
                min={0}
                max={100}
                step={5}
                value={Number(nums.businessUsePercent) || 0}
                onChange={(e) => setNum('businessUsePercent', e.target.value)}
                className="flex-1 accent-carbon h-11"
              />
              <span className="amount-wide w-14 text-right text-[17px]">{Number(nums.businessUsePercent) || 0}%</span>
            </div>
          </div>
        )}

        {isTravel && (
          <div className="rounded-2xl border-[1.5px] border-rule bg-slip p-3.5 space-y-3">
            <label className="flex items-center justify-between gap-3 min-h-[40px]">
              <span className="text-[15px] font-semibold">Split this hotel bill</span>
              <input
                type="checkbox"
                className="w-6 h-6 accent-carbon"
                checked={split.on}
                onChange={(e) => setSplit((s) => ({ ...s, on: e.target.checked }))}
              />
            </label>
            {split.on && (
              <>
                <p className="text-[13px] text-muted leading-snug">
                  Room charges are 100% deductible, meals {countryCfg.mealsDeductiblePercent}%, and personal extras (spa, movies) 0%.
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ['lodging', 'Room'],
                      ['meals', 'Meals'],
                      ['incidentals', 'Personal'],
                    ] as const
                  ).map(([key, label]) => (
                    <div key={key}>
                      <label htmlFor={`rs-split-${key}`} className="text-[13px] font-semibold text-ink-soft">
                        {label}
                      </label>
                      <input
                        id={`rs-split-${key}`}
                        inputMode="decimal"
                        className={`${inputClass} mt-1 px-2.5`}
                        value={split[key]}
                        placeholder="0"
                        onChange={(e) => setSplit((s) => ({ ...s, [key]: e.target.value }))}
                      />
                    </div>
                  ))}
                </div>
                {Number(split.meals) > 0 && (
                  <input
                    aria-label="Who was at the hotel meals"
                    className={inputClass}
                    placeholder="Who was at the meals"
                    value={split.attendees}
                    onChange={(e) => setSplit((s) => ({ ...s, attendees: e.target.value }))}
                  />
                )}
              </>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={() => setShowMore((v) => !v)}
          aria-expanded={showMore}
          className="w-full min-h-[44px] text-left text-[15px] font-semibold text-carbon"
        >
          {showMore ? 'Hide tax, tip and other details' : 'Tax, tip, currency and other details'}
        </button>

        {showMore && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <FieldLabel htmlFor="rs-tax">Sales tax</FieldLabel>
                <input id="rs-tax" className={inputClass} inputMode="decimal" value={nums.taxAmount} onChange={(e) => setNum('taxAmount', e.target.value)} />
              </div>
              <div>
                <FieldLabel htmlFor="rs-tip">Tip</FieldLabel>
                <input id="rs-tip" className={inputClass} inputMode="decimal" value={nums.tipAmount} onChange={(e) => setNum('tipAmount', e.target.value)} />
              </div>
            </div>
            {Number(nums.tipAmount) > 0 && (
              <div>
                <p className="text-[13px] font-semibold text-ink-soft mb-1.5">Is the tip already in the total?</p>
                <Segmented<'yes' | 'no'>
                  name="Tip in total"
                  value={draft.tipIncludedInTotal === false ? 'no' : 'yes'}
                  onChange={(v) => set('tipIncludedInTotal', v === 'yes')}
                  options={[
                    { value: 'yes', label: 'Yes, included' },
                    { value: 'no', label: 'No, add it' },
                  ]}
                />
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <FieldLabel htmlFor="rs-currency">Currency</FieldLabel>
                <input
                  id="rs-currency"
                  className={`${inputClass} uppercase`}
                  maxLength={3}
                  value={draft.currency}
                  onChange={(e) => void changeCurrency(e.target.value)}
                />
              </div>
              {foreign && (
                <div>
                  <FieldLabel htmlFor="rs-rate" hint={`to ${homeCurrency}`}>
                    Rate
                  </FieldLabel>
                  <input id="rs-rate" className={inputClass} inputMode="decimal" value={nums.exchangeRate} onChange={(e) => setNum('exchangeRate', e.target.value)} />
                </div>
              )}
            </div>
            {showDeductiblePct && (
              <div>
                <FieldLabel
                  htmlFor="rs-ded"
                  hint={`Usually ${
                    form.category === 'Business Meals' || form.category === 'Entertainment'
                      ? getCountryDefaultDeductiblePercent(form.category, country)
                      : CATEGORY_META[form.category].defaultDeductiblePercent
                  }%`}
                >
                  Deductible share
                </FieldLabel>
                <input id="rs-ded" className={inputClass} inputMode="numeric" value={nums.deductiblePercent} onChange={(e) => setNum('deductiblePercent', e.target.value)} />
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <FieldLabel htmlFor="rs-payment">Paid with</FieldLabel>
                <input id="rs-payment" className={inputClass} value={draft.paymentMethod} placeholder="Visa 4242" onChange={(e) => set('paymentMethod', e.target.value)} />
              </div>
              <div>
                <FieldLabel htmlFor="rs-number">Receipt number</FieldLabel>
                <input id="rs-number" className={inputClass} value={draft.receiptNumber} onChange={(e) => set('receiptNumber', e.target.value)} />
              </div>
            </div>
            <div>
              <FieldLabel htmlFor="rs-notes">Notes</FieldLabel>
              <textarea id="rs-notes" rows={2} className={`${inputClass} py-3`} value={draft.notes} onChange={(e) => set('notes', e.target.value)} />
            </div>
            <label className="flex items-center justify-between gap-3 min-h-[48px] rounded-xl bg-slip border-[1.5px] border-rule px-3.5">
              <span className="text-[15px] font-semibold">Not deductible (personal)</span>
              <input
                type="checkbox"
                className="w-6 h-6 accent-carbon"
                checked={draft.status === 'non_deductible'}
                onChange={(e) => set('status', e.target.checked ? 'non_deductible' : 'needs_review')}
              />
            </label>
          </div>
        )}
      </div>
    </Sheet>
  );
}

function buildHotelSplit(
  base: ReceiptFormValues,
  split: { lodging: string; meals: string; incidentals: string; attendees: string },
  mealsDeductiblePercent = 50
): ReceiptFormValues[] | null {
  const lodging = Math.max(0, Number(split.lodging) || 0);
  const meals = Math.max(0, Number(split.meals) || 0);
  const incidentals = Math.max(0, Number(split.incidentals) || 0);
  if (lodging + meals + incidentals <= 0) return null;
  const attendees = (split.attendees || base.mealAttendees || '').trim();
  if (meals > 0 && !attendees) return null;
  const vendor = base.vendor.trim() || 'Hotel';
  const forms: ReceiptFormValues[] = [];
  if (lodging > 0) {
    forms.push({ ...base, vendor: `${vendor} (room)`, amount: lodging, tipAmount: 0, category: 'Travel & Lodging', deductiblePercent: 100 });
  }
  if (meals > 0) {
    forms.push({
      ...base,
      vendor: `${vendor} (meals)`,
      amount: meals,
      taxAmount: 0,
      category: 'Business Meals',
      deductiblePercent: mealsDeductiblePercent,
      mealAttendees: attendees,
    });
  }
  if (incidentals > 0) {
    forms.push({
      ...base,
      vendor: `${vendor} (personal)`,
      amount: incidentals,
      taxAmount: 0,
      tipAmount: 0,
      category: 'Entertainment',
      deductiblePercent: 0,
      businessUsePercent: 0,
      status: 'non_deductible',
    });
  }
  return forms;
}
