import { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  CheckCircle2,
  Clock,
  Cloud,
  Image as ImageIcon,
  Plus,
  Search,
} from 'lucide-react';
import {
  TAX_CATEGORIES,
  normalizeTaxCategory,
  type Receipt,
  type ReceiptStatus,
} from '../types/receipt';
import { getCategoryVisual } from '../lib/categoryStyles';
import { getCategoryTaxLine, type TaxCountryCode } from '../lib/countryTaxRules';
import { reportingCategory } from '../lib/taxRules';
import { formatCurrency, getReceiptHomeGross } from '../lib/exportReports';
import { KEPTHAT_DISCLAIMER } from '../lib/cpaPackage';

interface ReceiptsLedgerViewProps {
  year: number;
  country?: TaxCountryCode;
  currency: string;
  receipts: Receipt[];
  selectedMonth: number | null;
  onSelectMonth: (month: number | null) => void;
  onSelectReceipt: (receipt: Receipt) => void;
  onQuickVerify: (receipt: Receipt) => Promise<void>;
  onOpenScanModal: () => void;
}

const MONTH_OPTIONS = [
  { value: 1, label: 'January' },
  { value: 2, label: 'February' },
  { value: 3, label: 'March' },
  { value: 4, label: 'April' },
  { value: 5, label: 'May' },
  { value: 6, label: 'June' },
  { value: 7, label: 'July' },
  { value: 8, label: 'August' },
  { value: 9, label: 'September' },
  { value: 10, label: 'October' },
  { value: 11, label: 'November' },
  { value: 12, label: 'December' },
];

type SortField = 'date' | 'vendor' | 'amount' | 'deductibleAmount';

export function ReceiptsLedgerView({
  year,
  country,
  currency,
  receipts,
  selectedMonth,
  onSelectMonth,
  onSelectReceipt,
  onQuickVerify,
  onOpenScanModal,
}: ReceiptsLedgerViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | ReceiptStatus>('all');
  const [sortField, setSortField] = useState<SortField>('date');
  const [sortAsc, setSortAsc] = useState(false);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return receipts
      .filter((r) => {
        if (selectedMonth !== null && r.month !== selectedMonth) return false;
        if (categoryFilter !== 'all' && normalizeTaxCategory(r.category) !== categoryFilter) {
          return false;
        }
        if (statusFilter !== 'all' && r.status !== statusFilter) return false;
        if (q) {
          const hay =
            `${r.vendor} ${r.category} ${r.businessPurpose || ''} ${r.mealAttendees || ''} ${r.contractorName || ''} ${r.notes} ${r.receiptNumber} ${r.lineItemsSummary}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        let cmp = 0;
        if (sortField === 'date') cmp = a.date.localeCompare(b.date);
        else if (sortField === 'vendor') cmp = a.vendor.localeCompare(b.vendor);
        else if (sortField === 'amount') cmp = getReceiptHomeGross(a) - getReceiptHomeGross(b);
        else if (sortField === 'deductibleAmount') cmp = a.deductibleAmount - b.deductibleAmount;
        return sortAsc ? cmp : -cmp;
      });
  }, [receipts, selectedMonth, categoryFilter, statusFilter, searchQuery, sortField, sortAsc]);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortAsc(!sortAsc);
    } else {
      setSortField(field);
      setSortAsc(false);
    }
  };

  const filteredGross = filtered.reduce((s, r) => s + getReceiptHomeGross(r), 0);
  const filteredDeductible = filtered.reduce((s, r) => s + r.deductibleAmount, 0);
  const verifiedInScope = filtered.filter((r) => r.status === 'verified').length;
  const reviewInScope = filtered.filter((r) => r.status === 'needs_review').length;

  return (
    <div className="space-y-4">
      <div className="rounded-xl kepthat-3d-hero text-white border border-slate-800 px-5 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="grid grid-cols-2 sm:flex sm:items-center gap-6">
          <div>
            <div className="text-[11px] text-slate-400">Filtered Receipts</div>
            <div className="text-lg font-semibold font-mono tabular-nums text-white">
              {filtered.length}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Confirmed</div>
            <div className="text-lg font-semibold font-mono tabular-nums text-emerald-400">
              {verifiedInScope}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Needs Review</div>
            <div className="text-lg font-semibold font-mono tabular-nums text-amber-400">
              {reviewInScope}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Deductible Total</div>
            <div className="text-lg font-semibold font-mono tabular-nums text-blue-400">
              {formatCurrency(filteredDeductible, currency)}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenScanModal}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          Add Receipt
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-full sm:w-fit overflow-x-auto">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'verified', label: 'Confirmed' },
                { id: 'needs_review', label: 'Needs Review' },
                { id: 'non_deductible', label: 'Non-Deductible' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  statusFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative min-w-48 flex-1 sm:flex-initial">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search vendor, purpose, attendee..."
                aria-label="Search receipts"
                className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <select
              value={selectedMonth === null ? 'all' : String(selectedMonth)}
              onChange={(e) =>
                onSelectMonth(e.target.value === 'all' ? null : Number(e.target.value))
              }
              aria-label="Filter by month"
              className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
            >
              <option value="all">All Months ({year})</option>
              {MONTH_OPTIONS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filter by category"
              className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
            >
              <option value="all">All Categories</option>
              {TAX_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs text-slate-500">
          <div className="font-mono tabular-nums">
            Showing {filtered.length} of {receipts.length} receipts in {year}
          </div>
          <div className="flex items-center gap-4 font-mono tabular-nums">
            <span>Gross: {formatCurrency(filteredGross, currency)}</span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span className="text-emerald-700 font-medium">
              Deductible: {formatCurrency(filteredDeductible, currency)}
            </span>
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-12 text-center">
            <p className="text-sm font-medium text-slate-900">No matching receipts found</p>
            <p className="text-xs text-slate-500 mt-1">
              Clear your filters or scan a receipt for {year}.
            </p>
            <button
              type="button"
              onClick={onOpenScanModal}
              className="mt-4 inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Scan Receipt
            </button>
          </div>
        ) : (
          <>
            {/* Mobile Cards (< md) */}
            <div className="md:hidden divide-y divide-slate-100">
              {filtered.map((r) => {
                const cat = normalizeTaxCategory(r.category);
                const visual = getCategoryVisual(cat);
                const CategoryIcon = visual.icon;
                return (
                  <div
                    key={r.id}
                    onClick={() => onSelectReceipt(r)}
                    className="p-4 hover:bg-slate-50 flex items-start justify-between gap-3 cursor-pointer"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-lg ${visual.iconBg} ${visual.iconText} border ${visual.borderTint} flex items-center justify-center shrink-0 mt-0.5`}
                      >
                        <CategoryIcon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-medium text-slate-900 truncate">
                            {r.vendor}
                          </span>
                          {r.cloudImageSynced ? (
                            <Cloud className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          ) : r.hasLocalImage ? (
                            <ImageIcon className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          ) : null}
                        </div>
                        <div className="text-xs text-slate-500 truncate">
                          <span className="font-mono tabular-nums">{r.date}</span>
                          <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
                          <span className={`font-medium ${visual.accentText}`}>{cat}</span>
                          {r.isSample ? ' · Sample' : ''}
                        </div>
                        {r.businessPurpose && (
                          <div className="text-xs text-slate-600 truncate">{r.businessPurpose}</div>
                        )}
                        <div className="text-xs pt-0.5">
                          {r.status === 'verified' ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Confirmed
                            </span>
                          ) : r.status === 'needs_review' ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void onQuickVerify(r);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md font-medium"
                            >
                              <Clock className="w-3.5 h-3.5" />
                              Confirm
                            </button>
                          ) : (
                            <span className="text-slate-500">Non-deductible</span>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div
                        className={`text-sm font-mono tabular-nums font-semibold ${
                          r.deductibleAmount > 0 ? 'text-emerald-700' : 'text-slate-400'
                        }`}
                      >
                        {formatCurrency(r.deductibleAmount, currency)}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-500">
                        of {formatCurrency(getReceiptHomeGross(r), currency)}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table (>= md) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                    <th className="py-2.5 px-4">
                      <button
                        type="button"
                        onClick={() => toggleSort('date')}
                        className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                      >
                        Date
                        <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-2.5 px-4">
                      <button
                        type="button"
                        onClick={() => toggleSort('vendor')}
                        className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                      >
                        Vendor &amp; Business Purpose
                        <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-2.5 px-4">Category</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => toggleSort('amount')}
                        className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer ml-auto"
                      >
                        Total
                        <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-2.5 px-4 text-right">Ded. %</th>
                    <th className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => toggleSort('deductibleAmount')}
                        className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer ml-auto"
                      >
                        Deductible
                        <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filtered.map((r) => {
                    const cat = normalizeTaxCategory(r.category);
                    const visual = getCategoryVisual(cat);
                    const CategoryIcon = visual.icon;
                    return (
                      <tr
                        key={r.id}
                        onClick={() => onSelectReceipt(r)}
                        className="hover:bg-slate-50 transition-colors cursor-pointer"
                      >
                        <td className="py-2.5 px-4 font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                          {r.date}
                        </td>
                        <td className="py-2.5 px-4 max-w-72">
                          <div className="flex items-center gap-1.5">
                            <span className="font-medium text-slate-900 truncate">{r.vendor}</span>
                            {r.isSample && (
                              <span className="text-[10px] font-semibold text-amber-700">
                                Sample
                              </span>
                            )}
                            {r.cloudImageSynced ? (
                              <Cloud className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            ) : r.hasLocalImage ? (
                              <ImageIcon className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            ) : null}
                          </div>
                          {(r.businessPurpose || r.notes || r.lineItemsSummary) && (
                            <div className="text-xs text-slate-500 truncate">
                              {r.businessPurpose || r.notes || r.lineItemsSummary}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <span
                              className={`w-6 h-6 rounded-md ${visual.iconBg} ${visual.iconText} border ${visual.borderTint} inline-flex items-center justify-center shrink-0`}
                            >
                              <CategoryIcon className="w-3.5 h-3.5" />
                            </span>
                            <div>
                              <div className={`font-medium ${visual.accentText}`}>{cat}</div>
                              <div className="text-[10px] text-slate-400">
                                {getCategoryTaxLine(reportingCategory(r), country, r.equipmentTreatment).code}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                          {r.status === 'verified' ? (
                            <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Confirmed
                            </span>
                          ) : r.status === 'needs_review' ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void onQuickVerify(r);
                              }}
                              className="inline-flex items-center gap-1.5 text-amber-700 font-medium hover:text-amber-900 underline underline-offset-2 cursor-pointer"
                            >
                              <Clock className="w-3.5 h-3.5" />
                              Confirm
                            </button>
                          ) : (
                            <span className="text-slate-500">Non-deductible</span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {formatCurrency(getReceiptHomeGross(r), currency)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs font-medium whitespace-nowrap">
                          {r.deductiblePercent}%
                        </td>
                        <td
                          className={`py-2.5 px-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                            r.deductibleAmount > 0 ? 'text-emerald-700' : 'text-slate-400'
                          }`}
                        >
                          {formatCurrency(r.deductibleAmount, currency)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      <p className="text-[11px] text-slate-500 text-center">{KEPTHAT_DISCLAIMER}</p>
    </div>
  );
}
