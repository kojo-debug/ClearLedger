import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { AlertTriangle, Check, CloudOff, ImageOff, Pencil } from 'lucide-react';
import {
  CATEGORY_META,
  TAX_CATEGORIES,
  sanitizeReceiptPayload,
  type Receipt,
  type ReceiptFormValues,
  type TaxCategory,
  type UserProfile,
} from '../types/receipt';
import {
  coerceEquipmentTreatment,
  defaultBusinessUsePercent,
  guessVehicleCostType,
} from '../lib/taxRules';
import { getCategoryTaxLine, getCountryDefaultDeductiblePercent } from '../lib/countryTaxRules';
import { reviewIssues, type ReviewField } from '../lib/reviewChecks';
import { findPotentialDuplicates } from '../lib/cpaPackage';
import { formatCurrency } from '../lib/exportReports';
import { getLocalReceiptImage } from '../lib/localImageStore';
import { FieldLabel, inputClass } from './ui';

interface ReviewScreenProps {
  receipts: Receipt[];
  allReceipts: Receipt[];
  profile: UserProfile | null;
  homeCurrency: string;
  onConfirm: (receipt: Receipt, form: ReceiptFormValues) => Promise<void>;
  onEdit: (receipt: Receipt) => void;
  onScan: () => void;
}

export function receiptToForm(r: Receipt): ReceiptFormValues {
  return {
    vendor: r.vendor,
    date: r.date,
    amount: r.amount,
    taxAmount: r.taxAmount,
    tipAmount: r.tipAmount,
    tipIncludedInTotal: r.tipIncludedInTotal !== false,
    currency: r.currency,
    exchangeRate: r.exchangeRate,
    homeCurrency: r.homeCurrency,
    category: r.category,
    deductiblePercent: r.deductiblePercent,
    businessUsePercent: r.businessUsePercent ?? 100,
    status: r.status,
    paymentMethod: r.paymentMethod,
    receiptNumber: r.receiptNumber,
    businessPurpose: r.businessPurpose,
    mealAttendees: r.mealAttendees,
    contractorName: r.contractorName,
    equipmentTreatment: r.equipmentTreatment,
    inServiceDate: r.inServiceDate,
    vehicleCostType: r.vehicleCostType,
    notes: r.notes,
    lineItemsSummary: r.lineItemsSummary,
    ocrConfidence: r.ocrConfidence,
    hasLocalImage: r.hasLocalImage,
    cloudImageUrl: r.cloudImageUrl,
    cloudImagePath: r.cloudImagePath,
    cloudImageSynced: r.cloudImageSynced,
    isSample: r.isSample,
  };
}

export function ReviewScreen({ receipts, allReceipts, profile, homeCurrency, onConfirm, onEdit, onScan }: ReviewScreenProps) {
  const [justConfirmed, setJustConfirmed] = useState<string[]>([]);
  const queue = useMemo(
    () =>
      receipts
        .filter((r) => r.status === 'needs_review')
        .sort((a, b) => Number(a.isSample) - Number(b.isSample) || b.date.localeCompare(a.date)),
    [receipts]
  );

  return (
    <div className="pb-6">
      <header className="pt-5 pb-4">
        <h1 className="text-[28px] font-extrabold tracking-tight leading-none" style={{ fontStretch: '110%' }}>
          {queue.length === 0 ? 'All scans saved' : 'Unreadable scans'}
        </h1>
        <p className="text-[15px] text-ink-soft mt-2 leading-snug">
          {queue.length === 0
            ? 'Every readable receipt you scan is automatically extracted and saved straight into your tax reports.'
            : `${queue.length} photo${queue.length > 1 ? 's' : ''} couldn’t be read completely. Add the store or total below—all readable scans save automatically.`}
        </p>
      </header>

      {justConfirmed.length > 0 && (
        <p className="mb-3 text-[14px] font-semibold text-carbon" role="status">
          {justConfirmed.length} saved to report
        </p>
      )}

      {queue.length === 0 ? (
        <div className="slip rounded-t-2xl px-5 pt-6 text-center">
          <p className="text-[17px] font-bold">Zero manual review needed</p>
          <p className="text-[14px] text-ink-soft mt-1.5 mb-4">Only blurry or unreadable receipts land here.</p>
          <button
            type="button"
            onClick={onScan}
            className="min-h-[48px] px-5 rounded-full bg-carbon text-white font-semibold text-[15px]"
          >
            Scan receipts
          </button>
        </div>
      ) : (
        <ul className="space-y-4">
          {queue.map((r) => (
            <li key={r.id}>
              <ReviewSlip
                receipt={r}
                allReceipts={allReceipts}
                profile={profile}
                homeCurrency={homeCurrency}
                onEdit={() => onEdit(r)}
                onConfirm={async (form) => {
                  await onConfirm(r, form);
                  setJustConfirmed((prev) => [...prev, r.id]);
                }}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ReviewSlip({
  receipt,
  allReceipts,
  profile,
  homeCurrency,
  onEdit,
  onConfirm,
}: {
  receipt: Receipt;
  allReceipts: Receipt[];
  profile: UserProfile | null;
  homeCurrency: string;
  onEdit: () => void;
  onConfirm: (form: ReceiptFormValues) => Promise<void>;
}) {
  const [draft, setDraft] = useState<ReceiptFormValues>(() => receiptToForm(receipt));
  const [thumb, setThumb] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [stamped, setStamped] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setDraft(receiptToForm(receipt)), [receipt]);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const local = receipt.hasLocalImage ? await getLocalReceiptImage(receipt.id) : null;
      if (!cancelled) setThumb(local || receipt.cloudImageUrl || null);
    })();
    return () => {
      cancelled = true;
    };
  }, [receipt.id, receipt.hasLocalImage, receipt.cloudImageUrl]);

  const country = profile?.country;
  const preview = useMemo(() => sanitizeReceiptPayload('preview', draft, country), [draft, country]);
  const issues = reviewIssues(
    { ...draft, convertedAmount: preview.convertedAmount, equipmentTreatment: preview.equipmentTreatment },
    country
  );
  const flag = (f: ReviewField) => issues.find((i) => i.field === f)?.message ?? false;
  const blocking = issues.filter((i) => i.blocking);
  const dupes = useMemo(
    () =>
      findPotentialDuplicates(
        { id: receipt.id, vendor: receipt.vendor, date: receipt.date, amount: receipt.amount, receiptNumber: receipt.receiptNumber },
        allReceipts
      ),
    [receipt, allReceipts]
  );

  const set = <K extends keyof ReceiptFormValues>(k: K, v: ReceiptFormValues[K]) => setDraft((d) => ({ ...d, [k]: v }));

  const changeCategory = (category: TaxCategory) =>
    setDraft((d) => ({
      ...d,
      category,
      businessUsePercent: defaultBusinessUsePercent(category, profile),
      deductiblePercent:
        category === 'Entertainment' || category === 'Business Meals'
          ? getCountryDefaultDeductiblePercent(category, country)
          : CATEGORY_META[category].defaultDeductiblePercent,
      status: category === 'Entertainment' ? 'non_deductible' : 'needs_review',
      equipmentTreatment: category === 'Equipment & Hardware' ? coerceEquipmentTreatment(d.equipmentTreatment, preview.convertedAmount, country) : 'none',
      inServiceDate: category === 'Equipment & Hardware' ? d.inServiceDate || d.date : '',
      vehicleCostType: category === 'Vehicle & Mileage' ? d.vehicleCostType || guessVehicleCostType(d.vendor, d.lineItemsSummary, d.notes) : undefined,
    }));

  const vendorUnknown = flag('vendor');
  const amountUnknown = !(draft.amount > 0);

  return (
    <article className="slip rounded-t-2xl px-4 pt-4" aria-label={`Receipt from ${draft.vendor}`}>
      {stamped && (
        <div
          aria-hidden="true"
          className="absolute right-4 top-6 z-10 px-3 py-1 border-[3px] border-carbon text-carbon rounded-md font-extrabold text-[18px] animate-stamp"
          style={{ fontStretch: '120%' }}
        >
          CONFIRMED
        </div>
      )}
      <div className="flex gap-3.5">
        <button
          type="button"
          onClick={onEdit}
          aria-label="Open full receipt"
          className="w-[64px] h-[82px] rounded-md bg-paper border border-rule overflow-hidden shrink-0 flex items-center justify-center"
        >
          {thumb && !thumb.startsWith('data:application/pdf') ? (
            <img src={thumb} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
          ) : thumb ? (
            <span className="text-[11px] font-semibold text-muted">PDF</span>
          ) : (
            <ImageOff className="w-5 h-5 text-muted" />
          )}
        </button>
        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-2">
            <p className="text-[17px] font-bold leading-tight truncate">
              <span className={vendorUnknown ? 'hl' : ''}>{vendorUnknown ? 'Who was this?' : draft.vendor}</span>
            </p>
            <p className="amount-wide text-[19px] leading-tight shrink-0">
              <span className={flag('amount') ? 'hl' : ''}>
                {amountUnknown ? '$ ?' : formatCurrency(draft.amount, draft.currency)}
              </span>
            </p>
          </div>
          <p className="text-[14px] text-ink-soft mt-1">
            <span className={flag('date') ? 'hl' : ''}>
              {new Date(`${draft.date}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
            </span>
            {receipt.isSample && <span className="ml-2 text-muted">Sample</span>}
          </p>
          <p className="text-[13px] text-muted mt-1 flex items-center gap-1.5">
            {receipt.hasLocalImage && !receipt.cloudImageSynced && (
              <span className="inline-flex items-center gap-1 text-dupe-ink font-semibold">
                <CloudOff className="w-3.5 h-3.5" /> Not backed up
              </span>
            )}
            {receipt.ocrConfidence !== 'manual' && !(receipt.hasLocalImage && !receipt.cloudImageSynced) && 'Read by AI scan'}
          </p>
        </div>
      </div>

      {dupes.length > 0 && (
        <p className="mt-3 rounded-lg bg-dupe text-dupe-ink px-3 py-2 text-[13px] font-medium flex gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-px" /> Possible duplicate: {dupes[0].reason}
        </p>
      )}

      <div className="dashed-rule my-4" />

      <div className="space-y-3.5">
        {(vendorUnknown || amountUnknown) && (
          <div className="grid grid-cols-[1.4fr_1fr] gap-2.5">
            <QuickField id={`v-${receipt.id}`} label="Paid to" flagged={vendorUnknown}>
              <input
                id={`v-${receipt.id}`}
                className={inputClass}
                value={vendorUnknown ? '' : draft.vendor}
                onChange={(e) => set('vendor', e.target.value)}
              />
            </QuickField>
            <QuickField id={`a-${receipt.id}`} label="Total" flagged={amountUnknown ? 'Needed' : false}>
              <input
                id={`a-${receipt.id}`}
                inputMode="decimal"
                className={`${inputClass} amount-wide`}
                value={draft.amount ? String(draft.amount) : ''}
                onChange={(e) => set('amount', Number(e.target.value) || 0)}
              />
            </QuickField>
          </div>
        )}

        <QuickField id={`c-${receipt.id}`} label="Kind of expense" hint={getCategoryTaxLine(draft.category, country, preview.equipmentTreatment).code}>
          <select id={`c-${receipt.id}`} className={inputClass} value={draft.category} onChange={(e) => changeCategory(e.target.value as TaxCategory)}>
            {TAX_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </QuickField>
      </div>

      {error && (
        <p role="alert" className="mt-3 text-[14px] font-medium text-dupe-ink">
          {error}
        </p>
      )}

      <div className="mt-4 flex items-center gap-2.5">
        <button
          type="button"
          onClick={onEdit}
          className="min-h-[52px] px-4 rounded-2xl border-[1.5px] border-ink/15 font-semibold text-[15px] flex items-center gap-2"
        >
          <Pencil className="w-4 h-4" /> Details
        </button>
        <button
          type="button"
          disabled={busy || blocking.length > 0}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              setStamped(true);
              await new Promise((res) => setTimeout(res, 300));
              await onConfirm({ ...draft, status: 'verified' });
            } catch (err) {
              setStamped(false);
              setError(err instanceof Error ? err.message : 'Could not save. Try again.');
            } finally {
              setBusy(false);
            }
          }}
          className="flex-1 min-h-[52px] rounded-2xl bg-carbon text-white font-semibold text-[16px] flex items-center justify-center gap-2 disabled:bg-ink/10 disabled:text-ink-soft"
        >
          {blocking.length > 0 ? (
            'Add store & total above'
          ) : (
            <>
              <Check className="w-5 h-5" /> Save to report
            </>
          )}
        </button>
      </div>
    </article>
  );
}

function QuickField({
  id,
  label,
  flagged,
  hint,
  children,
}: {
  id: string;
  label: string;
  flagged?: string | false;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div>
      <FieldLabel htmlFor={id} flagged={flagged} hint={hint}>
        {label}
      </FieldLabel>
      {children}
    </div>
  );
}
