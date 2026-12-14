import { useMemo, useState } from 'react';
import { CheckCircle2, Clock, Plus, Search, ArrowUpDown, Image as ImageIcon } from 'lucide-react';
import { TAX_CATEGORIES, type Receipt, type ReceiptStatus } from '../types/receipt';
import { formatCurrency } from '../lib/exportReports';

interface ReceiptsLedgerViewProps {
  year: number;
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
        if (categoryFilter !== 'all' && r.category !== categoryFilter) return false;
        if (statusFilter !== 'all' && r.status !== statusFilter) return false;
        if (q) {
          const hay = `${r.vendor} ${r.category} ${r.notes} ${r.receiptNumber} ${r.lineItemsSummary}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        let cmp = 0;
        if (sortField === 'date') cmp = a.date.localeCompare(b.date);
        else if (sortField === 'vendor') cmp = a.vendor.localeCompare(b.vendor);
        else if (sortField === 'amount') cmp = a.amount - b.amount;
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

  const filteredGross = filtered.reduce((s, r) => s + r.amount, 0);
  const filteredDeductible = filtered.reduce((s, r) => s + r.deductibleAmount, 0);

  return (
    <div className="space-y-4">
      {/* Filter & Search Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-full sm:w-fit overflow-x-auto">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'verified', label: 'Verified' },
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
                placeholder="Search vendor, notes, #..."
                aria-label="Search receipts"
                className="w-full pl-9 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>

            <select
              value={selectedMonth === null ? 'all' : String(selectedMonth)}
              onChange={(e) =>
                onSelectMonth(e.target.value === 'all' ? null : Number(e.target.value))
              }
              aria-label="Filter by month"
              className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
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
              className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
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
            <span>Gross: {formatCurrency(filteredGross)}</span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span className="text-emerald-700 font-medium">
              Deductible: {formatCurrency(filteredDeductible)}
            </span>
          </div>
        </div>
      </div>

      {/* Responsive Ledger Container */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-12 text-center">
            <p className="text-sm font-medium text-slate-900">No matching receipts found</p>
            <p className="text-xs text-slate-500 mt-1">
              Try clearing your search filters or scan a new receipt for {year}.
            </p>
            <button
              type="button"
              onClick={onOpenScanModal}
              className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Scan Receipt
            </button>
          </div>
        ) : (
          <>
            {/* Mobile Stacked Cards (< sm) */}
            <div className="sm:hidden divide-y divide-slate-100">
              {filtered.map((r) => (
                <div
                  key={r.id}
                  onClick={() => onSelectReceipt(r)}
                  className="p-4 hover:bg-slate-50 flex items-start justify-between gap-3 cursor-pointer"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-medium text-slate-900 truncate">{r.vendor}</span>
                      {r.hasLocalImage && (
                        <ImageIcon className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      )}
                    </div>
                    <div className="text-xs text-slate-500 truncate">
                      <span className="font-mono tabular-nums">{r.date}</span> · {r.category}
                    </div>
                    <div className="text-xs">
                      {r.status === 'verified' ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Verified
                        </span>
                      ) : r.status === 'needs_review' ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void onQuickVerify(r);
                          }}
                          className="inline-flex items-center gap-1 text-amber-700 font-medium underline underline-offset-2"
                        >
                          <Clock className="w-3.5 h-3.5" />
                          Approve
                        </button>
                      ) : (
                        <span className="text-slate-500">Non-deductible</span>
                      )}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-sm font-mono tabular-nums font-semibold text-slate-900">
                      {formatCurrency(r.deductibleAmount, r.currency)}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-500">
                      of {formatCurrency(r.amount, r.currency)}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Data Table (>= sm) */}
            <div className="hidden sm:block overflow-x-auto">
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
                        Vendor &amp; Notes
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
                  {filtered.map((r) => (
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
                          {r.hasLocalImage && (
                            <ImageIcon
                              className="w-3.5 h-3.5 text-slate-400 shrink-0"
                              aria-label="Has local receipt photo"
                            />
                          )}
                        </div>
                        {(r.notes || r.lineItemsSummary) && (
                          <div className="text-xs text-slate-500 truncate">
                            {r.notes || r.lineItemsSummary}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-700 whitespace-nowrap">
                        {r.category}
                      </td>
                      <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                        {r.status === 'verified' ? (
                          <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Verified
                          </span>
                        ) : r.status === 'needs_review' ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void onQuickVerify(r);
                            }}
                            title="Click to mark as Verified"
                            className="inline-flex items-center gap-1.5 text-amber-700 font-medium hover:text-amber-900 underline underline-offset-2 cursor-pointer"
                          >
                            <Clock className="w-3.5 h-3.5" />
                            Approve
                          </button>
                        ) : (
                          <span className="text-slate-500">Non-deductible</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {formatCurrency(r.amount, r.currency)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs text-slate-500 whitespace-nowrap">
                        {r.deductiblePercent}%
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {formatCurrency(r.deductibleAmount, r.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
