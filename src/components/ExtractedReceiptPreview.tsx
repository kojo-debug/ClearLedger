import {
  Calendar,
  Cloud,
  CreditCard,
  FileText,
  Globe,
  HardDrive,
  Hash,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { formatCurrency } from '../lib/exportReports';
import {
  getCategoryVisual,
  getConfidenceMeta,
  getStatusLabel,
} from '../lib/categoryStyles';
import {
  CATEGORY_META,
  normalizeTaxCategory,
  type EquipmentTreatment,
  type OcrConfidence,
  type ReceiptStatus,
  type TaxCategory,
} from '../types/receipt';

interface ExtractedReceiptPreviewProps {
  vendor: string;
  date: string;
  amount: number;
  taxAmount: number;
  tipAmount?: number;
  currency: string;
  homeCurrency?: string;
  exchangeRate?: number;
  category: TaxCategory;
  deductiblePercent: number;
  businessUsePercent?: number;
  status: ReceiptStatus;
  paymentMethod: string;
  receiptNumber: string;
  businessPurpose?: string;
  mealAttendees?: string;
  contractorName?: string;
  equipmentTreatment?: EquipmentTreatment;
  inServiceDate?: string;
  lineItemsSummary: string;
  notes: string;
  ocrConfidence: OcrConfidence;
  cloudImageSynced?: boolean;
  isSample?: boolean;
}

export function ExtractedReceiptPreview({
  vendor,
  date,
  amount,
  taxAmount,
  tipAmount = 0,
  currency,
  homeCurrency = 'USD',
  exchangeRate = 1,
  category,
  deductiblePercent,
  businessUsePercent = 100,
  status,
  paymentMethod,
  receiptNumber,
  businessPurpose = '',
  mealAttendees = '',
  contractorName = '',
  equipmentTreatment = 'none',
  inServiceDate = '',
  lineItemsSummary,
  notes,
  ocrConfidence,
  cloudImageSynced = false,
  isSample = false,
}: ExtractedReceiptPreviewProps) {
  const safeAmount = Number.isFinite(amount) && amount >= 0 ? amount : 0;
  const safeTax = Number.isFinite(taxAmount) && taxAmount >= 0 ? taxAmount : 0;
  const safeTip = Number.isFinite(tipAmount) && tipAmount >= 0 ? tipAmount : 0;
  const normHome = (homeCurrency || 'USD').toUpperCase();
  const normOrig = (currency || 'USD').toUpperCase();
  const safeRate =
    normOrig === normHome
      ? 1
      : Number.isFinite(exchangeRate) && exchangeRate > 0
        ? exchangeRate
        : 1;
  const convertedAmount = Math.round(safeAmount * safeRate * 100) / 100;

  const normalizedCat = normalizeTaxCategory(category);
  const effectivePct =
    status === 'non_deductible' || normalizedCat === 'Entertainment'
      ? 0
      : Math.max(0, Math.min(100, Math.round(Number(deductiblePercent) || 0)));
  const deductibleAmount = Math.round(convertedAmount * (effectivePct / 100) * 100) / 100;

  const visual = getCategoryVisual(normalizedCat);
  const CategoryIcon = visual.icon;
  const meta = CATEGORY_META[normalizedCat];
  const confidenceMeta = getConfidenceMeta(ocrConfidence);
  const statusMeta = getStatusLabel(status);

  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      <div className={`h-1.5 w-full ${visual.topBarClass}`} />

      <div className="kepthat-3d-hero text-white px-4 py-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium">
              <span className={confidenceMeta.colorClass}>{confidenceMeta.label}</span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className={statusMeta.textClass}>{statusMeta.label}</span>
              {isSample && (
                <>
                  <span className="text-slate-600" aria-hidden="true">·</span>
                  <span className="text-amber-300">Sample Data (Never Exported)</span>
                </>
              )}
            </div>
            <h3 className="text-base font-semibold text-white truncate mt-0.5">
              {vendor.trim() || 'Merchant Name'}
            </h3>
          </div>

          <div className="text-right shrink-0">
            <div className="text-[11px] text-slate-400">
              {status === 'needs_review' ? 'Pending Write-Off' : 'Deductible'}
            </div>
            <div
              className={`text-lg font-semibold font-mono tabular-nums ${
                status === 'needs_review' ? 'text-amber-300' : 'text-emerald-400'
              }`}
            >
              {formatCurrency(deductibleAmount, normHome)}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-300 mt-2.5 pt-2.5 border-t border-slate-800/80">
          <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
            <Calendar className="w-3.5 h-3.5 text-slate-400" />
            {date || 'YYYY-MM-DD'}
          </span>
          {paymentMethod && (
            <span className="inline-flex items-center gap-1.5">
              <CreditCard className="w-3.5 h-3.5 text-slate-400" />
              {paymentMethod}
            </span>
          )}
          {receiptNumber && (
            <span className="inline-flex items-center gap-1.5 font-mono">
              <Hash className="w-3.5 h-3.5 text-slate-400" />
              {receiptNumber}
            </span>
          )}
          <span className="inline-flex items-center gap-1 text-slate-300">
            {cloudImageSynced ? (
              <>
                <Cloud className="w-3.5 h-3.5 text-emerald-400" />
                <span className="text-emerald-300">Cloud Photo Synced</span>
              </>
            ) : (
              <>
                <HardDrive className="w-3.5 h-3.5 text-slate-400" />
                <span>No Cloud Photo</span>
              </>
            )}
          </span>
        </div>
      </div>

      {/* Category & Tax Line Highlight Row */}
      <div className={`px-4 py-3 border-b ${visual.borderTint} ${visual.surfaceTint}`}>
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`w-8 h-8 rounded-lg ${visual.iconBg} ${visual.iconText} border ${visual.borderTint} flex items-center justify-center shrink-0`}
            >
              <CategoryIcon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className={`text-xs font-semibold truncate ${visual.accentText}`}>
                {normalizedCat}
              </div>
              <div className="text-[11px] text-slate-600 truncate">{meta.taxLineCode}</div>
            </div>
          </div>

          <div className="text-right shrink-0">
            <div className="text-xs font-mono tabular-nums font-semibold text-slate-900">
              {effectivePct}% deductible
              {businessUsePercent < 100 ? ` · ${businessUsePercent}% bus. use` : ''}
            </div>
            <div className="w-24 h-1.5 bg-white/80 border border-slate-200/80 rounded-full overflow-hidden mt-1 ml-auto">
              <div
                className={`h-full ${effectivePct >= 75 ? 'bg-emerald-500' : effectivePct > 0 ? 'bg-amber-500' : 'bg-slate-400'}`}
                style={{ width: `${effectivePct}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* 4-Metric Receipt Totals */}
      <div className="grid grid-cols-2 sm:grid-cols-4 divide-x divide-slate-100 border-b border-dashed border-slate-200 bg-white">
        <div className="px-3.5 py-2.5">
          <div className="text-[10px] text-slate-500">Total Paid</div>
          <div className="text-xs font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
            {formatCurrency(safeAmount, normOrig)}
          </div>
        </div>
        <div className="px-3.5 py-2.5">
          <div className="text-[10px] text-slate-500">Sales Tax</div>
          <div className="text-xs font-semibold font-mono tabular-nums text-blue-700 mt-0.5">
            {formatCurrency(safeTax, normOrig)}
          </div>
        </div>
        <div className="px-3.5 py-2.5">
          <div className="text-[10px] text-slate-500">Tip</div>
          <div className="text-xs font-semibold font-mono tabular-nums text-slate-700 mt-0.5">
            {formatCurrency(safeTip, normOrig)}
          </div>
        </div>
        <div className="px-3.5 py-2.5">
          <div className="text-[10px] text-slate-500">Write-Off ({normHome})</div>
          <div className="text-xs font-semibold font-mono tabular-nums text-emerald-700 mt-0.5">
            {formatCurrency(deductibleAmount, normHome)}
          </div>
        </div>
      </div>

      {normOrig !== normHome && (
        <div className="px-4 py-2 bg-blue-50/70 border-b border-blue-100 flex items-center justify-between text-[11px] text-blue-900">
          <span className="inline-flex items-center gap-1.5">
            <Globe className="w-3.5 h-3.5 text-blue-600" />
            FX Converted ({normOrig} &rarr; {normHome} @ {safeRate.toFixed(4)})
          </span>
          <span className="font-mono tabular-nums font-semibold">
            {formatCurrency(convertedAmount, normHome)}
          </span>
        </div>
      )}

      {(businessPurpose || mealAttendees || contractorName || equipmentTreatment !== 'none' || lineItemsSummary || notes) && (
        <div className="px-4 py-3 bg-slate-50/70 space-y-1.5 text-xs">
          {businessPurpose && (
            <div className="flex items-start gap-2">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
              <div className="text-slate-800 leading-relaxed">
                <span className="font-medium">Purpose:</span> {businessPurpose}
              </div>
            </div>
          )}
          {mealAttendees && (
            <div className="flex items-start gap-2">
              <Users className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
              <div className="text-slate-700 leading-relaxed">
                <span className="font-medium">Attendees:</span> {mealAttendees}
              </div>
            </div>
          )}
          {contractorName && normalizedCat === 'Contract Labor (1099)' && (
            <div className="text-slate-700 leading-relaxed">
              <span className="font-medium">1099 Payee:</span> {contractorName}
            </div>
          )}
          {equipmentTreatment !== 'none' && normalizedCat === 'Equipment & Hardware' && (
            <div className="text-indigo-800 leading-relaxed font-medium">
              Equipment Rule: {equipmentTreatment === 'de_minimis' ? '$2,500 De Minimis Safe Harbor' : 'Section 179 / MACRS Depreciation'}
              {inServiceDate ? ` · In-service ${inServiceDate}` : ''}
            </div>
          )}
          {lineItemsSummary && (
            <div className="flex items-start gap-2">
              <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
              <div className="text-slate-700 leading-relaxed">{lineItemsSummary}</div>
            </div>
          )}
          {notes && notes !== businessPurpose && (
            <div className="text-slate-600 leading-relaxed pl-5">{notes}</div>
          )}
        </div>
      )}
    </div>
  );
}
