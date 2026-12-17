import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Cloud,
  FileSearch,
  Inbox,
} from 'lucide-react';
import { formatCurrency, getReceiptHomeGross } from '../lib/exportReports';
import { getCategoryVisual } from '../lib/categoryStyles';
import { findPotentialDuplicates, KEPTHAT_DISCLAIMER } from '../lib/cpaPackage';
import {
  CATEGORY_META,
  normalizeTaxCategory,
  type EquipmentTreatment,
  type Receipt,
  type ReceiptFormValues,
} from '../types/receipt';

interface ReviewInboxViewProps {
  year: number;
  currency: string;
  receipts: Receipt[];
  onQuickVerify: (receipt: Receipt) => Promise<void>;
  onUpdateReceipt: (receiptId: string, form: ReceiptFormValues) => Promise<void>;
  onSelectReceipt: (receipt: Receipt) => void;
  onOpenQuickCapture: () => void;
}

export function ReviewInboxView({
  year,
  currency,
  receipts,
  onQuickVerify,
  onUpdateReceipt,
  onSelectReceipt,
  onOpenQuickCapture,
}: ReviewInboxViewProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [draftPurposes, setDraftPurposes] = useState<Record<string, string>>({});
  const [draftAttendees, setDraftAttendees] = useState<Record<string, string>>({});
  const [draftEquipRule, setDraftEquipRule] = useState<Record<string, EquipmentTreatment>>({});
  const [inlineError, setInlineError] = useState<string | null>(null);

  const reviewQueue = useMemo(
    () => receipts.filter((r) => !r.isSample && r.status === 'needs_review'),
    [receipts]
  );

  const handleConfirm = async (r: Receipt) => {
    const cat = normalizeTaxCategory(r.category);
    const purpose = (draftPurposes[r.id] ?? r.businessPurpose ?? r.notes ?? '').trim();
    const attendees = (draftAttendees[r.id] ?? r.mealAttendees ?? '').trim();
    const equipRule = draftEquipRule[r.id] ?? r.equipmentTreatment ?? 'none';
    const gross = getReceiptHomeGross(r);

    if (!purpose) {
      setInlineError(`Enter a business purpose for ${r.vendor} before confirming.`);
      return;
    }
    if (cat === 'Business Meals' && !attendees) {
      setInlineError(`Add meal attendees for ${r.vendor} before confirming.`);
      return;
    }
    if (cat === 'Equipment & Hardware' && gross > 2500 && equipRule === 'none') {
      setInlineError(`Select $2,500 De Minimis or Depreciation for ${r.vendor}.`);
      return;
    }

    setInlineError(null);
    setBusyId(r.id);
    try {
      if (
        purpose !== r.businessPurpose ||
        attendees !== r.mealAttendees ||
        equipRule !== r.equipmentTreatment
      ) {
        await onUpdateReceipt(r.id, {
          vendor: r.vendor,
          date: r.date,
          amount: r.amount,
          taxAmount: r.taxAmount,
          tipAmount: r.tipAmount,
          currency: r.currency,
          exchangeRate: r.exchangeRate,
          homeCurrency: r.homeCurrency,
          category: cat,
          deductiblePercent: r.deductiblePercent,
          businessUsePercent: r.businessUsePercent,
          status: 'verified',
          paymentMethod: r.paymentMethod,
          receiptNumber: r.receiptNumber,
          businessPurpose: purpose,
          mealAttendees: attendees,
          contractorName: r.contractorName,
          equipmentTreatment: equipRule,
          inServiceDate: r.inServiceDate || r.date,
          notes: r.notes,
          lineItemsSummary: r.lineItemsSummary,
          ocrConfidence: r.ocrConfidence,
          hasLocalImage: r.hasLocalImage,
          cloudImageUrl: r.cloudImageUrl,
          cloudImagePath: r.cloudImagePath,
          cloudImageSynced: r.cloudImageSynced,
          isSample: r.isSample,
        });
      } else {
        await onQuickVerify(r);
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkNonDeductible = async (r: Receipt) => {
    setBusyId(r.id);
    setInlineError(null);
    try {
      await onUpdateReceipt(r.id, {
        vendor: r.vendor,
        date: r.date,
        amount: r.amount,
        taxAmount: r.taxAmount,
        tipAmount: r.tipAmount,
        currency: r.currency,
        exchangeRate: r.exchangeRate,
        homeCurrency: r.homeCurrency,
        category: normalizeTaxCategory(r.category),
        deductiblePercent: 0,
        businessUsePercent: r.businessUsePercent,
        status: 'non_deductible',
        paymentMethod: r.paymentMethod,
        receiptNumber: r.receiptNumber,
        businessPurpose: r.businessPurpose || 'Marked personal / non-deductible',
        mealAttendees: r.mealAttendees,
        contractorName: r.contractorName,
        equipmentTreatment: r.equipmentTreatment,
        inServiceDate: r.inServiceDate,
        notes: r.notes,
        lineItemsSummary: r.lineItemsSummary,
        ocrConfidence: r.ocrConfidence,
        hasLocalImage: r.hasLocalImage,
        cloudImageUrl: r.cloudImageUrl,
        cloudImagePath: r.cloudImagePath,
        cloudImageSynced: r.cloudImageSynced,
        isSample: r.isSample,
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">
            {year} Review Inbox ({reviewQueue.length})
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            AI scans land here as Needs Review and stay out of CPA &amp; CSV export totals until confirmed.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenQuickCapture}
          className="px-4 py-2.5 min-h-[44px] text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer"
        >
          Quick Capture Receipt
        </button>
      </div>

      {inlineError && (
        <div className="p-3.5 bg-red-50 border border-red-200 rounded-xl text-xs text-red-900">
          {inlineError}
        </div>
      )}

      {reviewQueue.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
          <Inbox className="w-8 h-8 text-emerald-600 mx-auto" />
          <div className="text-sm font-semibold text-slate-900">Review Inbox Clear</div>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            All {year} non-sample receipts have been reviewed. Confirmed receipts are included in your Schedule C totals and CPA package.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {reviewQueue.map((r) => {
            const cat = normalizeTaxCategory(r.category);
            const visual = getCategoryVisual(cat);
            const Icon = visual.icon;
            const gross = getReceiptHomeGross(r);
            const isEquipmentOver2500 = cat === 'Equipment & Hardware' && gross > 2500;
            const dups = findPotentialDuplicates(
              {
                id: r.id,
                vendor: r.vendor,
                date: r.date,
                amount: r.amount,
                receiptNumber: r.receiptNumber,
              },
              receipts
            );
            const purposeVal = draftPurposes[r.id] ?? r.businessPurpose ?? r.notes ?? '';
            const attendeeVal = draftAttendees[r.id] ?? r.mealAttendees ?? '';
            const equipVal = draftEquipRule[r.id] ?? r.equipmentTreatment ?? 'none';

            return (
              <div
                key={r.id}
                className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-lg ${visual.iconBg} ${visual.iconText} border ${visual.borderTint} flex items-center justify-center shrink-0`}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 truncate">
                          {r.vendor}
                        </div>
                        <div className="text-xs text-slate-500">
                          <span className="font-mono tabular-nums">{r.date}</span> · {cat} (
                          {CATEGORY_META[cat].taxLineCode})
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-sm font-mono tabular-nums font-semibold text-slate-900">
                        {formatCurrency(gross, currency)}
                      </div>
                      {r.cloudImageSynced && (
                        <div className="inline-flex items-center gap-1 text-[10px] text-emerald-700 mt-0.5">
                          <Cloud className="w-3 h-3" /> Cloud photo
                        </div>
                      )}
                    </div>
                  </div>

                  {dups.length > 0 && (
                    <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-300 text-xs text-amber-950 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                      <span>Duplicate alert: {dups[0].reason}</span>
                    </div>
                  )}

                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-1">
                      Business Purpose *
                    </label>
                    <input
                      type="text"
                      value={purposeVal}
                      onChange={(e) =>
                        setDraftPurposes((prev) => ({ ...prev, [r.id]: e.target.value }))
                      }
                      placeholder="Explain business purpose..."
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                    />
                  </div>

                  {cat === 'Business Meals' && (
                    <div>
                      <label className="block text-[11px] font-medium text-amber-950 mb-1">
                        Meal Attendees (Required for 50% deduction) *
                      </label>
                      <input
                        type="text"
                        value={attendeeVal}
                        onChange={(e) =>
                          setDraftAttendees((prev) => ({ ...prev, [r.id]: e.target.value }))
                        }
                        placeholder="Client or partner names"
                        className="w-full px-3 py-2 text-xs bg-white border border-amber-300 rounded-lg"
                      />
                    </div>
                  )}

                  {isEquipmentOver2500 && (
                    <div>
                      <label className="block text-[11px] font-medium text-indigo-950 mb-1">
                        Equipment Over $2,500 Treatment *
                      </label>
                      <select
                        value={equipVal}
                        onChange={(e) =>
                          setDraftEquipRule((prev) => ({
                            ...prev,
                            [r.id]: e.target.value as EquipmentTreatment,
                          }))
                        }
                        className="w-full px-3 py-2 text-xs bg-white border border-indigo-300 rounded-lg"
                      >
                        <option value="none">Select De Minimis vs. Depreciate...</option>
                        <option value="de_minimis">$2,500 De Minimis Safe Harbor</option>
                        <option value="depreciate">Depreciate (Sec. 179 / MACRS)</option>
                      </select>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    disabled={busyId === r.id}
                    onClick={() => void handleConfirm(r)}
                    className="flex-1 min-h-[44px] px-3 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Confirm Deductible
                  </button>
                  <button
                    type="button"
                    disabled={busyId === r.id}
                    onClick={() => void handleMarkNonDeductible(r)}
                    className="min-h-[44px] px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Ban className="w-3.5 h-3.5" />
                    Personal (0%)
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectReceipt(r)}
                    className="min-h-[44px] px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                  >
                    <FileSearch className="w-3.5 h-3.5" />
                    Edit
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <p className="text-[11px] text-slate-500 text-center">{KEPTHAT_DISCLAIMER}</p>
    </div>
  );
}
