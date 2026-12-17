import { Calendar, CreditCard, FileText, Hash, ShieldCheck } from 'lucide-react';
import { formatCurrency } from '../lib/exportReports';
import {
  getCategoryVisual,
  getConfidenceMeta,
  getStatusLabel,
} from '../lib/categoryStyles';
import {
  CATEGORY_META,
  type OcrConfidence,
  type ReceiptStatus,
  type TaxCategory,
} from '../types/receipt';

interface ExtractedReceiptPreviewProps {
  vendor: string;
  date: string;
  amount: number;
  taxAmount: number;
  currency: string;
  category: TaxCategory;
  deductiblePercent: number;
  status: ReceiptStatus;
  paymentMethod: string;
  receiptNumber: string;
  lineItemsSummary: string;
  notes: string;
  ocrConfidence: OcrConfidence;
}

export function ExtractedReceiptPreview({
  vendor,
  date,
  amount,
  taxAmount,
  currency,
  category,
  deductiblePercent,
  status,
  paymentMethod,
  receiptNumber,
  lineItemsSummary,
  notes,
  ocrConfidence,
}: ExtractedReceiptPreviewProps) {
  const safeAmount = Number.isFinite(amount) && amount >= 0 ? amount : 0;
  const safeTax = Number.isFinite(taxAmount) && taxAmount >= 0 ? taxAmount : 0;
  const effectivePct =
    status === 'non_deductible'
      ? 0
      : Math.max(0, Math.min(100, Math.round(Number(deductiblePercent) || 0)));
  const deductibleAmount = (safeAmount * effectivePct) / 100;

  const visual = getCategoryVisual(category);
  const CategoryIcon = visual.icon;
  const meta = CATEGORY_META[category];
  const confidenceMeta = getConfidenceMeta(ocrConfidence);
  const statusMeta = getStatusLabel(status);

  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      {/* Category color accent bar across top */}
      <div className={`h-1.5 w-full ${visual.topBarClass}`} />

      {/* Dark Header Band: Merchant, Date & Confidence */}
      <div className="clearledger-3d-hero text-white px-4 py-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[11px] font-medium">
              <span className={confidenceMeta.colorClass}>{confidenceMeta.label}</span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className={statusMeta.textClass}>{statusMeta.label}</span>
            </div>
            <h3 className="text-base font-semibold text-white truncate mt-0.5">
              {vendor.trim() || 'Merchant Name'}
            </h3>
          </div>

          <div className="text-right shrink-0">
            <div className="text-[11px] text-slate-400">Deductible</div>
            <div className="text-lg font-semibold font-mono tabular-nums text-emerald-400">
              {formatCurrency(deductibleAmount, currency || 'USD')}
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
                {category}
              </div>
              <div className="text-[11px] text-slate-600 truncate">
                {meta.taxLineCode}
              </div>
            </div>
          </div>

          <div className="text-right shrink-0">
            <div className="text-xs font-mono tabular-nums font-semibold text-slate-900">
              {effectivePct}% eligible
            </div>
            <div className="w-20 h-1.5 bg-white/80 border border-slate-200/80 rounded-full overflow-hidden mt-1 ml-auto">
              <div
                className={`h-full ${effectivePct >= 75 ? 'bg-emerald-500' : effectivePct > 0 ? 'bg-amber-500' : 'bg-slate-400'}`}
                style={{ width: `${effectivePct}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* 3-Metric Receipt Totals */}
      <div className="grid grid-cols-3 divide-x divide-slate-100 border-b border-dashed border-slate-200 bg-white">
        <div className="px-3.5 py-2.5">
          <div className="text-[10px] text-slate-500">Total Paid</div>
          <div className="text-xs font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
            {formatCurrency(safeAmount, currency || 'USD')}
          </div>
        </div>
        <div className="px-3.5 py-2.5">
          <div className="text-[10px] text-slate-500">Sales Tax</div>
          <div className="text-xs font-semibold font-mono tabular-nums text-blue-700 mt-0.5">
            {formatCurrency(safeTax, currency || 'USD')}
          </div>
        </div>
        <div className="px-3.5 py-2.5">
          <div className="text-[10px] text-slate-500">Write-Off</div>
          <div className="text-xs font-semibold font-mono tabular-nums text-emerald-700 mt-0.5">
            {formatCurrency(deductibleAmount, currency || 'USD')}
          </div>
        </div>
      </div>

      {/* Extracted Line Items & Deduction Memo */}
      {(lineItemsSummary || notes) && (
        <div className="px-4 py-3 bg-slate-50/70 space-y-2 text-xs">
          {lineItemsSummary && (
            <div className="flex items-start gap-2">
              <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
              <div className="text-slate-700 leading-relaxed">{lineItemsSummary}</div>
            </div>
          )}
          {notes && (
            <div className="flex items-start gap-2">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
              <div className="text-slate-600 leading-relaxed">{notes}</div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
