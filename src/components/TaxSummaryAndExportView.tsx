import { useEffect, useState, type FormEvent } from 'react';
import { Download, Printer, FileSpreadsheet, FileJson, Check } from 'lucide-react';
import type { CategorySummary, MonthlySummary, Receipt, UserProfile } from '../types/receipt';
import {
  exportCategorySummaryCsv,
  exportDetailedReceiptsCsv,
  exportJsonBackup,
  exportMonthlySummaryCsv,
  formatCurrency,
} from '../lib/exportReports';
import { MonthlySummaryChart } from './MonthlySummaryChart';
import { CategoryDonutChart } from './CategoryDonutChart';

interface TaxSummaryAndExportViewProps {
  mode: 'tax-summary' | 'exports';
  year: number;
  receipts: Receipt[];
  monthlySummaries: MonthlySummary[];
  categorySummaries: CategorySummary[];
  profile: UserProfile | null;
  onUpdateProfile: (updates: {
    businessName: string;
    defaultTaxRate: number;
    currency: string;
  }) => Promise<void>;
}

export function TaxSummaryAndExportView({
  mode,
  year,
  receipts,
  monthlySummaries,
  categorySummaries,
  profile,
  onUpdateProfile,
}: TaxSummaryAndExportViewProps) {
  const [businessName, setBusinessName] = useState(profile?.businessName || '');
  const [taxRate, setTaxRate] = useState(String(profile?.defaultTaxRate ?? 25));
  const [currency, setCurrency] = useState(profile?.currency || 'USD');
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    if (!profile) return;
    setBusinessName(profile.businessName || '');
    setTaxRate(String(profile.defaultTaxRate ?? 25));
    setCurrency(profile.currency || 'USD');
  }, [profile]);

  const effectiveTaxRate = profile?.defaultTaxRate ?? 25;
  const activeCurrency = profile?.currency || 'USD';

  const totalGross = receipts.reduce((s, r) => s + r.amount, 0);
  const totalDeductible = receipts.reduce((s, r) => s + r.deductibleAmount, 0);
  const totalSalesTax = receipts.reduce((s, r) => s + r.taxAmount, 0);
  const totalSavings = totalDeductible * (effectiveTaxRate / 100);

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    setSavingPrefs(true);
    setSavedNotice(false);
    try {
      await onUpdateProfile({
        businessName: businessName.trim().slice(0, 120),
        defaultTaxRate: Math.max(0, Math.min(100, Number(taxRate) || 0)),
        currency: (currency || 'USD').trim().toUpperCase().slice(0, 10),
      });
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 3000);
    } finally {
      setSavingPrefs(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Deep-Navy Tax Readiness Banner */}
      <div className="rounded-xl clearledger-3d-hero text-white border border-slate-800 px-5 sm:px-6 py-5 no-print">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-5">
          <div>
            <div className="text-[11px] text-slate-400">{year} Gross Spend</div>
            <div className="text-xl font-semibold font-mono tabular-nums text-white mt-0.5">
              {formatCurrency(totalGross, activeCurrency)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Deductible Total</div>
            <div className="text-xl font-semibold font-mono tabular-nums text-emerald-400 mt-0.5">
              {formatCurrency(totalDeductible, activeCurrency)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Sales Tax Tracked</div>
            <div className="text-xl font-semibold font-mono tabular-nums text-slate-200 mt-0.5">
              {formatCurrency(totalSalesTax, activeCurrency)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">
              Est. Savings ({effectiveTaxRate}%)
            </div>
            <div className="text-xl font-semibold font-mono tabular-nums text-blue-400 mt-0.5">
              {formatCurrency(totalSavings, activeCurrency)}
            </div>
          </div>
        </div>
      </div>

      {/* Interactive Bar & Pie Charts for Tax Breakdown */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 sm:gap-6 items-stretch no-print">
        <div className="xl:col-span-8">
          <MonthlySummaryChart
            months={monthlySummaries}
            currency={activeCurrency}
            selectedMonth={null}
            onSelectMonth={() => {}}
          />
        </div>
        <div className="xl:col-span-4">
          <CategoryDonutChart
            year={year}
            currency={activeCurrency}
            categories={categorySummaries}
            onViewAll={() => {}}
          />
        </div>
      </div>

      {/* Export Center */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 print-break-inside-avoid">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-100">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {year} Tax Reports &amp; Cloud Exports
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Download accountant-ready spreadsheets, monthly summaries, or a full JSON backup.
            </p>
          </div>
          <div className="text-xs text-slate-500 font-mono tabular-nums">
            {receipts.length} receipts · {formatCurrency(totalDeductible, activeCurrency)} deductible
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mt-5 no-print">
          <button
            type="button"
            onClick={() => exportDetailedReceiptsCsv(receipts, year, effectiveTaxRate)}
            disabled={receipts.length === 0}
            className="flex flex-col items-start p-4 text-left bg-emerald-50/50 hover:bg-emerald-50 border border-emerald-200/80 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
          >
            <div className="flex items-center justify-between w-full mb-2">
              <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center">
                <FileSpreadsheet className="w-4 h-4" />
              </div>
              <Download className="w-4 h-4 text-emerald-600" />
            </div>
            <div className="text-sm font-semibold text-slate-900">Detailed Receipt Ledger</div>
            <div className="text-xs text-slate-600 mt-1">
              Line-by-line CSV with vendor, tax line, and notes
            </div>
          </button>

          <button
            type="button"
            onClick={() => exportCategorySummaryCsv(categorySummaries, year)}
            disabled={receipts.length === 0}
            className="flex flex-col items-start p-4 text-left bg-blue-50/50 hover:bg-blue-50 border border-blue-200/80 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
          >
            <div className="flex items-center justify-between w-full mb-2">
              <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center">
                <FileSpreadsheet className="w-4 h-4" />
              </div>
              <Download className="w-4 h-4 text-blue-600" />
            </div>
            <div className="text-sm font-semibold text-slate-900">Category Tax Summary</div>
            <div className="text-xs text-slate-600 mt-1">
              Schedule C grouped totals &amp; estimated savings CSV
            </div>
          </button>

          <button
            type="button"
            onClick={() => exportMonthlySummaryCsv(monthlySummaries, year)}
            disabled={receipts.length === 0}
            className="flex flex-col items-start p-4 text-left bg-indigo-50/50 hover:bg-indigo-50 border border-indigo-200/80 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
          >
            <div className="flex items-center justify-between w-full mb-2">
              <div className="w-8 h-8 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center">
                <FileSpreadsheet className="w-4 h-4" />
              </div>
              <Download className="w-4 h-4 text-indigo-600" />
            </div>
            <div className="text-sm font-semibold text-slate-900">Monthly Summary CSV</div>
            <div className="text-xs text-slate-600 mt-1">
              12-month gross vs. deductible rollup table
            </div>
          </button>

          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              disabled={receipts.length === 0}
              className="flex-1 flex items-center justify-between px-4 py-2.5 text-left bg-emerald-600 text-white hover:bg-emerald-700 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
            >
              <span className="text-xs font-medium whitespace-nowrap">Print / Save PDF Report</span>
              <Printer className="w-4 h-4 shrink-0" />
            </button>
            <button
              type="button"
              onClick={() => exportJsonBackup(receipts, profile, year)}
              disabled={receipts.length === 0}
              className="flex-1 flex items-center justify-between px-4 py-2.5 text-left bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
            >
              <span className="text-xs font-medium whitespace-nowrap">Export JSON Archive</span>
              <FileJson className="w-4 h-4 shrink-0 text-slate-500" />
            </button>
          </div>
        </div>
      </div>

      {/* Category Deduction Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden print-break-inside-avoid">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              {year} Deduction Summary by Tax Category
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {profile?.businessName ? `${profile.businessName} · ` : ''}
              Estimated savings modeled at {effectiveTaxRate}% marginal tax rate
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                <th className="py-2.5 px-6">Category</th>
                <th className="py-2.5 px-4">Tax Reference</th>
                <th className="py-2.5 px-4 text-right">Receipts</th>
                <th className="py-2.5 px-4 text-right">Gross Spend</th>
                <th className="py-2.5 px-4 text-right">Deductible Total</th>
                <th className="py-2.5 px-6 text-right">Est. Tax Savings</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {categorySummaries.map((cat) => (
                <tr key={cat.category} className={cat.receiptCount === 0 ? 'opacity-45' : ''}>
                  <td className="py-2.5 px-6 font-medium text-slate-900">{cat.category}</td>
                  <td className="py-2.5 px-4 text-xs text-slate-500">{cat.taxLineCode}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs text-slate-600">
                    {cat.receiptCount}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                    {formatCurrency(cat.grossAmount, activeCurrency)}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium text-emerald-700">
                    {formatCurrency(cat.deductibleAmount, activeCurrency)}
                  </td>
                  <td className="py-2.5 px-6 text-right font-mono tabular-nums text-slate-900">
                    {formatCurrency(cat.estimatedSavings, activeCurrency)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold text-sm">
                <td className="py-3 px-6 text-slate-900">Annual Total ({year})</td>
                <td className="py-3 px-4 text-xs text-slate-500">
                  Sales tax paid: {formatCurrency(totalSalesTax, activeCurrency)}
                </td>
                <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                  {receipts.length}
                </td>
                <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                  {formatCurrency(totalGross, activeCurrency)}
                </td>
                <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700">
                  {formatCurrency(totalDeductible, activeCurrency)}
                </td>
                <td className="py-3 px-6 text-right font-mono tabular-nums text-slate-900">
                  {formatCurrency(totalSavings, activeCurrency)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Monthly Rollup Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden print-break-inside-avoid">
        <div className="px-6 py-4 border-b border-slate-200">
          <h3 className="text-base font-semibold text-slate-900">{year} Monthly Ledger Totals</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                <th className="py-2.5 px-6">Month</th>
                <th className="py-2.5 px-4 text-right">Receipts</th>
                <th className="py-2.5 px-4 text-right">Gross Spend</th>
                <th className="py-2.5 px-4 text-right">Deductible</th>
                <th className="py-2.5 px-4 text-right">Non-Deductible</th>
                <th className="py-2.5 px-6 text-right">Est. Savings</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {monthlySummaries.map((m) => (
                <tr key={m.month} className={m.receiptCount === 0 ? 'opacity-45' : ''}>
                  <td className="py-2 px-6 font-medium text-slate-900">{m.label}</td>
                  <td className="py-2 px-4 text-right font-mono tabular-nums text-xs text-slate-600">
                    {m.receiptCount}
                  </td>
                  <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-700">
                    {formatCurrency(m.grossAmount, activeCurrency)}
                  </td>
                  <td className="py-2 px-4 text-right font-mono tabular-nums font-medium text-emerald-700">
                    {formatCurrency(m.deductibleAmount, activeCurrency)}
                  </td>
                  <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-500">
                    {formatCurrency(m.nonDeductibleAmount, activeCurrency)}
                  </td>
                  <td className="py-2 px-6 text-right font-mono tabular-nums text-slate-900">
                    {formatCurrency(m.estimatedSavings, activeCurrency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Tax Profile Preferences (Hidden in Print) */}
      {mode === 'tax-summary' && (
        <form
          onSubmit={handleSaveSettings}
          className="bg-white border border-slate-200 rounded-xl p-6 no-print"
        >
          <div className="flex items-center justify-between pb-4 border-b border-slate-100">
            <div>
              <h3 className="text-base font-semibold text-slate-900">Tax Report Preferences</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Synced to your cloud profile for consistent deduction calculations and exports.
              </p>
            </div>
            {savedNotice && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                <Check className="w-4 h-4" />
                Saved to cloud
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-4">
            <div>
              <label htmlFor="pref-business" className="block text-xs font-medium text-slate-700 mb-1">
                Business / Entity Name
              </label>
              <input
                id="pref-business"
                type="text"
                maxLength={120}
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                placeholder="e.g., Studio North LLC"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>

            <div>
              <label htmlFor="pref-rate" className="block text-xs font-medium text-slate-700 mb-1">
                Estimated Marginal Tax Rate (%)
              </label>
              <input
                id="pref-rate"
                type="number"
                min="0"
                max="100"
                step="0.5"
                value={taxRate}
                onChange={(e) => setTaxRate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>

            <div>
              <label htmlFor="pref-currency" className="block text-xs font-medium text-slate-700 mb-1">
                Default Currency
              </label>
              <input
                id="pref-currency"
                type="text"
                maxLength={10}
                value={currency}
                onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>
          </div>

          <div className="mt-4 flex justify-end">
            <button
              type="submit"
              disabled={savingPrefs}
              className="px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              {savingPrefs ? 'Saving...' : 'Save Preferences'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
