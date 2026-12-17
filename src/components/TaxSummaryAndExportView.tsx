import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Check,
  Download,
  FileJson,
  FileSpreadsheet,
  FolderArchive,
  Loader2,
  Printer,
  Users,
} from 'lucide-react';
import type {
  CategorySummary,
  MileageLogEntry,
  MonthlySummary,
  Receipt,
  UserProfile,
} from '../types/receipt';
import {
  computeCategorySummaries,
  computeMonthlySummaries,
  exportCategorySummaryCsv,
  exportDetailedReceiptsCsv,
  exportJsonBackup,
  exportMonthlySummaryCsv,
  filterMileageByPeriod,
  filterReceiptsByPeriod,
  formatCurrency,
  formatExportPeriodLabel,
  getExportableVerifiedReceipts,
  getNonSampleMileageLogs,
  getReceiptHomeGross,
  MONTH_NAMES,
} from '../lib/exportReports';
import { getCountryTaxConfig } from '../lib/countryTaxRules';
import {
  buildCpaPackageData,
  computeContractorSummaries,
  downloadCpaPackageHtml,
  downloadCpaPackageJson,
  KEPTHAT_DISCLAIMER,
} from '../lib/cpaPackage';
import { applyVehicleMethod } from '../lib/taxRules';
import { MonthlySummaryChart } from './MonthlySummaryChart';
import { CategoryDonutChart } from './CategoryDonutChart';

interface TaxSummaryAndExportViewProps {
  mode: 'tax-summary' | 'exports';
  year: number;
  receipts: Receipt[];
  mileageLogs: MileageLogEntry[];
  profile: UserProfile | null;
  onUpdateProfile: (updates: {
    businessName: string;
    defaultTaxRate: number;
    currency: string;
  }) => Promise<void>;
  onOpenInbox?: () => void;
  /** Exports live on the Report screen (with plan limits); hide the duplicates here. */
  showExports?: boolean;
  showPreferences?: boolean;
}

export function TaxSummaryAndExportView({
  mode,
  year,
  receipts: rawReceipts,
  mileageLogs: rawMileageLogs,
  profile,
  onUpdateProfile,
  onOpenInbox,
  showExports = true,
  showPreferences = true,
}: TaxSummaryAndExportViewProps) {
  const country = 'US' as const;
  const countryCfg = getCountryTaxConfig(country);
  const categoryTableRef = useRef<HTMLDivElement | null>(null);

  const [exportScope, setExportScope] = useState<'yearly' | 'monthly'>('yearly');
  const [exportMonth, setExportMonth] = useState<number>(() => new Date().getMonth() + 1);
  const activeMonth = exportScope === 'monthly' ? exportMonth : null;
  const periodLabel = formatExportPeriodLabel(year, activeMonth);

  const scopedRawReceipts = useMemo(
    () => filterReceiptsByPeriod(rawReceipts, activeMonth),
    [rawReceipts, activeMonth]
  );
  const scopedRawMileage = useMemo(
    () => filterMileageByPeriod(rawMileageLogs, activeMonth),
    [rawMileageLogs, activeMonth]
  );

  // Vehicle election decides whether fuel receipts or the mileage log feed vehicle expenses (never both).
  const vehicleView = useMemo(
    () => applyVehicleMethod(scopedRawReceipts, scopedRawMileage, profile?.vehicleDeductionMethod),
    [scopedRawReceipts, scopedRawMileage, profile?.vehicleDeductionMethod]
  );
  const fullYearVehicleView = useMemo(
    () => applyVehicleMethod(rawReceipts, rawMileageLogs, profile?.vehicleDeductionMethod),
    [rawReceipts, rawMileageLogs, profile?.vehicleDeductionMethod]
  );
  const receipts: Receipt[] = vehicleView.receipts;
  const mileageLogs = vehicleView.countedMileageLogs;

  const [businessName, setBusinessName] = useState(profile?.businessName || '');
  const [taxRate, setTaxRate] = useState(String(profile?.defaultTaxRate ?? 25));
  const [currency, setCurrency] = useState(profile?.currency || 'USD');
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [buildingCpa, setBuildingCpa] = useState(false);
  const [cpaNotice, setCpaNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!profile) return;
    setBusinessName(profile.businessName || '');
    setTaxRate(String(profile.defaultTaxRate ?? 25));
    setCurrency(profile.currency || 'USD');
  }, [profile]);

  const effectiveTaxRate = profile?.defaultTaxRate ?? countryCfg.defaultTaxRate;
  const activeCurrency = profile?.currency || countryCfg.defaultCurrency;

  // Fix #2 & #7: Confirmed, non-sample entries only for exports & tax totals
  const exportableReceipts = useMemo(() => getExportableVerifiedReceipts(receipts), [receipts]);
  const nonSampleMileage = useMemo(() => getNonSampleMileageLogs(mileageLogs), [mileageLogs]);
  const excludedUnconfirmedCount = useMemo(
    () => receipts.filter((r) => !r.isSample && r.status === 'needs_review').length,
    [receipts]
  );
  const excludedSampleCount = useMemo(() => receipts.filter((r) => r.isSample).length, [receipts]);

  const categorySummaries: CategorySummary[] = useMemo(
    () =>
      computeCategorySummaries(receipts, effectiveTaxRate, {
        mileageLogs,
        excludeUnconfirmed: true,
        excludeSamples: true,
        country,
      }),
    [receipts, mileageLogs, effectiveTaxRate, country]
  );

  const monthlySummaries: MonthlySummary[] = useMemo(
    () =>
      computeMonthlySummaries(fullYearVehicleView.receipts, effectiveTaxRate, {
        mileageLogs: fullYearVehicleView.countedMileageLogs,
        excludeUnconfirmed: true,
        excludeSamples: true,
      }),
    [fullYearVehicleView, effectiveTaxRate]
  );

  const contractorSummaries = useMemo(
    () => computeContractorSummaries(receipts, countryCfg.contractorThreshold),
    [receipts, countryCfg.contractorThreshold]
  );

  const cpaPackage = useMemo(
    () =>
      buildCpaPackageData({
        receipts: rawReceipts,
        mileageLogs: rawMileageLogs,
        profile,
        year,
        month: activeMonth,
      }),
    [rawReceipts, rawMileageLogs, profile, year, activeMonth]
  );

  const mileageDeductionTotal = nonSampleMileage.reduce((s, m) => s + m.deductibleAmount, 0);
  const totalGross =
    exportableReceipts.reduce((s, r) => s + getReceiptHomeGross(r), 0) + mileageDeductionTotal;
  const totalDeductible =
    exportableReceipts.reduce((s, r) => s + r.deductibleAmount, 0) + mileageDeductionTotal;
  const totalSalesTax = exportableReceipts.reduce((s, r) => s + (r.taxAmount || 0), 0);
  const totalSavings = totalDeductible * (effectiveTaxRate / 100);

  const contractorThresholdFormatted =
    countryCfg.contractorThreshold > 0
      ? formatCurrency(countryCfg.contractorThreshold, countryCfg.defaultCurrency)
      : '';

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

  const handleDownloadCpaPackage = async () => {
    setBuildingCpa(true);
    setCpaNotice(null);
    try {
      const { embeddedImages } = await downloadCpaPackageHtml(cpaPackage);
      setCpaNotice(
        `Accountant package downloaded for ${periodLabel} (${cpaPackage.scheduleCLines.length} tax lines, ${cpaPackage.openQuestions.length} open questions, ${embeddedImages} receipt images).`
      );
    } finally {
      setBuildingCpa(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Deep-Navy Tax Summary Header */}
      <div className="rounded-xl kepthat-3d-hero text-white border border-slate-800 px-5 sm:px-6 py-5 no-print">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4 pb-3 border-b border-slate-800">
          <div className="text-xs text-slate-300">
            <span className="font-semibold text-white">{countryCfg.name}</span> · {countryCfg.formName}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setExportScope('yearly')}
              className={`px-2.5 py-1 text-xs rounded-md font-medium cursor-pointer ${
                exportScope === 'yearly' ? 'bg-white text-slate-900' : 'bg-slate-800 text-slate-300'
              }`}
            >
              Yearly ({year})
            </button>
            <button
              type="button"
              onClick={() => setExportScope('monthly')}
              className={`px-2.5 py-1 text-xs rounded-md font-medium cursor-pointer ${
                exportScope === 'monthly' ? 'bg-white text-slate-900' : 'bg-slate-800 text-slate-300'
              }`}
            >
              Monthly
            </button>
            {exportScope === 'monthly' && (
              <select
                aria-label="Export month"
                value={exportMonth}
                onChange={(e) => setExportMonth(Number(e.target.value))}
                className="px-2 py-1 text-xs rounded-md bg-slate-800 text-white border border-slate-700"
              >
                {MONTH_NAMES.map((mName, idx) => (
                  <option key={mName} value={idx + 1}>
                    {mName}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-5">
          <div>
            <div className="text-[11px] text-slate-400">{periodLabel} Confirmed Gross</div>
            <div className="text-xl font-semibold font-mono tabular-nums text-white mt-0.5">
              {formatCurrency(totalGross, activeCurrency)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Confirmed {countryCfg.formShortName} Deductible</div>
            <div className="text-xl font-semibold font-mono tabular-nums text-emerald-400 mt-0.5">
              {formatCurrency(totalDeductible, activeCurrency)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Sales Tax / VAT Tracked</div>
            <div className="text-xl font-semibold font-mono tabular-nums text-slate-200 mt-0.5">
              {formatCurrency(totalSalesTax, activeCurrency)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Est. Savings ({effectiveTaxRate}%)</div>
            <div className="text-xl font-semibold font-mono tabular-nums text-blue-400 mt-0.5">
              {formatCurrency(totalSavings, activeCurrency)}
            </div>
          </div>
        </div>
      </div>

      {/* Fix #2 & #7 Exclusion Notice */}
      {(excludedUnconfirmedCount > 0 || excludedSampleCount > 0) && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950 no-print">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <span>
              {periodLabel} export totals exclude{' '}
              {excludedUnconfirmedCount > 0 && (
                <strong>{excludedUnconfirmedCount} Needs Review receipt(s)</strong>
              )}
              {excludedUnconfirmedCount > 0 && excludedSampleCount > 0 && ' and '}
              {excludedSampleCount > 0 && <strong>{excludedSampleCount} sample demo items</strong>}.
            </span>
          </div>
          {excludedUnconfirmedCount > 0 && onOpenInbox && (
            <button
              type="button"
              onClick={onOpenInbox}
              className="font-semibold text-amber-900 underline underline-offset-2 cursor-pointer"
            >
              Confirm in Review Inbox
            </button>
          )}
        </div>
      )}

      {/* Charts */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 sm:gap-6 items-stretch no-print">
        <div className="xl:col-span-8">
          <MonthlySummaryChart
            months={monthlySummaries}
            currency={activeCurrency}
            selectedMonth={activeMonth}
            onSelectMonth={(m) => {
              if (m === null) {
                setExportScope('yearly');
              } else {
                setExportScope('monthly');
                setExportMonth(m);
              }
            }}
          />
        </div>
        <div className="xl:col-span-4">
          <CategoryDonutChart
            year={year}
            currency={activeCurrency}
            categories={categorySummaries}
            onViewAll={() =>
              categoryTableRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
            }
          />
        </div>
      </div>

      {showExports && (
        <>
          {/* Fix #16: Send to My CPA Package */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4 no-print">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
                  <FolderArchive className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Send to My Accountant · {periodLabel} Package
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Generates a single shareable file with {countryCfg.formShortName} totals by line, {cpaPackage.openQuestions.length} open questions, {countryCfg.contractorFormName} tracker, distance log, and all embedded receipt images.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={
                    buildingCpa ||
                    (exportableReceipts.length === 0 &&
                      nonSampleMileage.length === 0 &&
                      cpaPackage.excludedNeedsReview.length === 0)
                  }
                  onClick={() => void handleDownloadCpaPackage()}
                  className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer disabled:opacity-50"
                >
                  {buildingCpa ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                  Download Accountant Package (HTML + Images)
                </button>
                <button
                  type="button"
                  onClick={() => downloadCpaPackageJson(cpaPackage)}
                  className="inline-flex items-center gap-2 px-3.5 py-2.5 min-h-[44px] text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  <FileJson className="w-4 h-4" />
                  CPA JSON
                </button>
              </div>
            </div>

            {cpaNotice && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900">
                {cpaNotice}
              </div>
            )}
          </div>

          {/* Export Center */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 print-break-inside-avoid">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-100">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  {periodLabel} Spreadsheets &amp; Backup Exports
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Download {countryCfg.formShortName} grouped CSVs, confirmed receipt ledgers, or JSON backups.
                </p>
              </div>
              <div className="text-xs text-slate-500 font-mono tabular-nums">
                {exportableReceipts.length} confirmed receipts · {nonSampleMileage.length} trips
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mt-5 no-print">
              <button
                type="button"
                onClick={() =>
                  exportDetailedReceiptsCsv(receipts, year, effectiveTaxRate, {
                    month: activeMonth,
                    country,
                  })
                }
                disabled={exportableReceipts.length === 0}
                className="flex flex-col items-start p-4 text-left bg-emerald-50/50 hover:bg-emerald-50 border border-emerald-200/80 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
              >
                <div className="flex items-center justify-between w-full mb-2">
                  <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center">
                    <FileSpreadsheet className="w-4 h-4" />
                  </div>
                  <Download className="w-4 h-4 text-emerald-600" />
                </div>
                <div className="text-sm font-semibold text-slate-900">Confirmed Receipt Ledger</div>
                <div className="text-xs text-slate-600 mt-1">
                  Line-by-line CSV for {periodLabel} with purpose, tip, FX rate, and photo URL
                </div>
              </button>

              <button
                type="button"
                onClick={() =>
                  exportCategorySummaryCsv(receipts, mileageLogs, effectiveTaxRate, year, {
                    month: activeMonth,
                    country,
                  })
                }
                disabled={exportableReceipts.length === 0 && nonSampleMileage.length === 0}
                className="flex flex-col items-start p-4 text-left bg-blue-50/50 hover:bg-blue-50 border border-blue-200/80 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
              >
                <div className="flex items-center justify-between w-full mb-2">
                  <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center">
                    <FileSpreadsheet className="w-4 h-4" />
                  </div>
                  <Download className="w-4 h-4 text-blue-600" />
                </div>
                <div className="text-sm font-semibold text-slate-900">{countryCfg.formShortName} Line Summary</div>
                <div className="text-xs text-slate-600 mt-1">
                  One line per category for {periodLabel}
                </div>
              </button>

              <button
                type="button"
                onClick={() =>
                  exportMonthlySummaryCsv(
                    fullYearVehicleView.receipts,
                    fullYearVehicleView.countedMileageLogs,
                    effectiveTaxRate,
                    year,
                    { month: activeMonth }
                  )
                }
                disabled={exportableReceipts.length === 0 && nonSampleMileage.length === 0}
                className="flex flex-col items-start p-4 text-left bg-indigo-50/50 hover:bg-indigo-50 border border-indigo-200/80 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
              >
                <div className="flex items-center justify-between w-full mb-2">
                  <div className="w-8 h-8 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center">
                    <FileSpreadsheet className="w-4 h-4" />
                  </div>
                  <Download className="w-4 h-4 text-indigo-600" />
                </div>
                <div className="text-sm font-semibold text-slate-900">
                  {activeMonth ? 'Single Month Summary CSV' : 'Monthly Summary CSV'}
                </div>
                <div className="text-xs text-slate-600 mt-1">
                  {activeMonth ? `${periodLabel} gross vs. deductible rollup` : '12-month gross vs. confirmed deductible rollup'}
                </div>
              </button>

              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  disabled={exportableReceipts.length === 0 && nonSampleMileage.length === 0}
                  className="flex-1 flex items-center justify-between px-4 py-2.5 text-left bg-emerald-600 text-white hover:bg-emerald-700 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <span className="text-xs font-medium whitespace-nowrap">Print / Save PDF Summary</span>
                  <Printer className="w-4 h-4 shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    exportJsonBackup(receipts, scopedRawMileage, profile, year, {
                      month: activeMonth,
                    })
                  }
                  disabled={exportableReceipts.length === 0 && nonSampleMileage.length === 0}
                  className="flex-1 flex items-center justify-between px-4 py-2.5 text-left bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <span className="text-xs font-medium whitespace-nowrap">Export JSON Backup ({periodLabel})</span>
                  <FileJson className="w-4 h-4 shrink-0 text-slate-500" />
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Fix #13: Contractor Tracker */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden print-break-inside-avoid">
        <div className="px-5 sm:px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Users className="w-4 h-4 text-emerald-700" />
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Contractor Payee Tracker ({countryCfg.contractorFormName}
                {contractorThresholdFormatted ? ` · ${contractorThresholdFormatted}+ Threshold` : ''})
              </h3>
              <p className="text-xs text-slate-500">
                {contractorThresholdFormatted
                  ? `Flags independent contractors paid ${contractorThresholdFormatted} or more in ${periodLabel}.`
                  : `Tracks contractor payments logged in ${periodLabel}.`}
              </p>
            </div>
          </div>
        </div>

        {contractorSummaries.length === 0 ? (
          <div className="p-6 text-xs text-slate-500">
            No Contract Labor payments logged for {periodLabel}.
          </div>
        ) : (
          <>
            <div className="md:hidden divide-y divide-slate-100">
              {contractorSummaries.map((c) => (
                <div key={c.contractorName} className="p-4 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900">{c.contractorName}</span>
                    <span className="text-sm font-mono tabular-nums font-semibold text-slate-900">
                      {formatCurrency(c.totalPaid, activeCurrency)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500">{c.receiptCount} payment(s)</span>
                    <span
                      className={
                        c.requires1099Nec ? 'font-semibold text-amber-800' : 'text-slate-500'
                      }
                    >
                      {contractorThresholdFormatted
                        ? c.requires1099Nec
                          ? `${countryCfg.contractorFormName} Flag (>= ${contractorThresholdFormatted})`
                          : `Below ${contractorThresholdFormatted}`
                        : 'Recorded'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                    <th className="py-2.5 px-6">Payee Name</th>
                    <th className="py-2.5 px-4 text-right">Payments</th>
                    <th className="py-2.5 px-4 text-right">Verified</th>
                    <th className="py-2.5 px-4 text-right">Needs Review</th>
                    <th className="py-2.5 px-4 text-right">Total Paid</th>
                    <th className="py-2.5 px-6 text-right">{countryCfg.contractorFormName} Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {contractorSummaries.map((c) => (
                    <tr key={c.contractorName}>
                      <td className="py-2.5 px-6 font-medium text-slate-900">{c.contractorName}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs">
                        {c.receiptCount}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700">
                        {formatCurrency(c.verifiedTotal, activeCurrency)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-amber-700">
                        {formatCurrency(c.pendingReviewTotal, activeCurrency)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                        {formatCurrency(c.totalPaid, activeCurrency)}
                      </td>
                      <td className="py-2.5 px-6 text-right text-xs font-semibold">
                        {contractorThresholdFormatted ? (
                          c.requires1099Nec ? (
                            <span className="text-amber-800">Flagged (&gt;= {contractorThresholdFormatted})</span>
                          ) : (
                            <span className="text-slate-500 font-normal">Under threshold</span>
                          )
                        ) : (
                          <span className="text-slate-500 font-normal">Recorded</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Category Deduction Summary (Mobile Cards + Desktop Table) */}
      <div
        ref={categoryTableRef}
        className="bg-white border border-slate-200 rounded-xl overflow-hidden print-break-inside-avoid"
      >
        <div className="px-5 sm:px-6 py-4 border-b border-slate-200">
          <h3 className="text-base font-semibold text-slate-900">
            {periodLabel} {countryCfg.formShortName} Summary (Confirmed Only · One Line per Category)
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            {profile?.businessName ? `${profile.businessName} · ` : ''}
            Estimated tax effect modeled at {effectiveTaxRate}%
          </p>
        </div>

        {/* Mobile Cards */}
        <div className="md:hidden divide-y divide-slate-100">
          {categorySummaries
            .filter((c) => c.receiptCount > 0)
            .map((cat) => (
              <div key={cat.category} className="p-4 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 truncate">{cat.category}</div>
                  <div className="text-xs text-slate-500">
                    {cat.taxLineCode} · {cat.receiptCount} entries
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-sm font-mono tabular-nums font-semibold text-emerald-700">
                    {formatCurrency(cat.deductibleAmount, activeCurrency)}
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-slate-500">
                    Saves ~{formatCurrency(cat.estimatedSavings, activeCurrency)}
                  </div>
                </div>
              </div>
            ))}
        </div>

        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                <th className="py-2.5 px-6">Category</th>
                <th className="py-2.5 px-4">{countryCfg.formShortName} Line</th>
                <th className="py-2.5 px-4 text-right">Entries</th>
                <th className="py-2.5 px-4 text-right">Confirmed Gross</th>
                <th className="py-2.5 px-4 text-right">Deductible</th>
                <th className="py-2.5 px-6 text-right">Est. Savings</th>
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
                <td className="py-3 px-6 text-slate-900">Confirmed Total ({periodLabel})</td>
                <td className="py-3 px-4 text-xs text-slate-500">
                  Sales tax: {formatCurrency(totalSalesTax, activeCurrency)}
                </td>
                <td className="py-3 px-4 text-right font-mono tabular-nums">
                  {exportableReceipts.length + nonSampleMileage.length}
                </td>
                <td className="py-3 px-4 text-right font-mono tabular-nums">
                  {formatCurrency(totalGross, activeCurrency)}
                </td>
                <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700">
                  {formatCurrency(totalDeductible, activeCurrency)}
                </td>
                <td className="py-3 px-6 text-right font-mono tabular-nums">
                  {formatCurrency(totalSavings, activeCurrency)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Monthly Rollup (Mobile Cards + Desktop Table) */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden print-break-inside-avoid">
        <div className="px-5 sm:px-6 py-4 border-b border-slate-200">
          <h3 className="text-base font-semibold text-slate-900">{year} Monthly Confirmed Totals</h3>
        </div>
        <div className="md:hidden divide-y divide-slate-100">
          {monthlySummaries
            .filter((m) => m.grossAmount > 0 || m.receiptCount > 0)
            .map((m) => (
              <div key={m.month} className="p-4 flex items-center justify-between">
                <div>
                  <div className="text-sm font-medium text-slate-900">{m.label}</div>
                  <div className="text-xs text-slate-500">{m.receiptCount} confirmed</div>
                </div>
                <div className="text-right font-mono tabular-nums">
                  <div className="text-sm font-semibold text-emerald-700">
                    {formatCurrency(m.deductibleAmount, activeCurrency)}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Gross {formatCurrency(m.grossAmount, activeCurrency)}
                  </div>
                </div>
              </div>
            ))}
        </div>
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                <th className="py-2.5 px-6">Month</th>
                <th className="py-2.5 px-4 text-right">Confirmed</th>
                <th className="py-2.5 px-4 text-right">Gross Spend</th>
                <th className="py-2.5 px-4 text-right">Deductible</th>
                <th className="py-2.5 px-4 text-right">Non-Deductible</th>
                <th className="py-2.5 px-6 text-right">Est. Savings</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {monthlySummaries.map((m) => (
                <tr key={m.month} className={m.grossAmount === 0 ? 'opacity-45' : ''}>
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

      {/* Preferences */}
      {mode === 'tax-summary' && showPreferences && (
        <form
          onSubmit={handleSaveSettings}
          className="bg-white border border-slate-200 rounded-xl p-6 no-print"
        >
          <div className="flex items-center justify-between pb-4 border-b border-slate-100">
            <div>
              <h3 className="text-base font-semibold text-slate-900">Tax Report Preferences</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Synced to your cloud profile for country tax rules, currency conversions, and estimated savings.
              </p>
            </div>
            {savedNotice && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                <Check className="w-4 h-4" />
                Saved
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
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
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
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label htmlFor="pref-currency" className="block text-xs font-medium text-slate-700 mb-1">
                Home Currency
              </label>
              <input
                id="pref-currency"
                type="text"
                maxLength={10}
                value={currency}
                onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="mt-4 flex justify-end">
            <button
              type="submit"
              disabled={savingPrefs}
              className="px-4 py-2.5 min-h-[44px] text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer disabled:opacity-50"
            >
              {savingPrefs ? 'Saving...' : 'Save Preferences'}
            </button>
          </div>
        </form>
      )}

      <p className="text-[11px] text-slate-500 text-center px-2">{KEPTHAT_DISCLAIMER}</p>
    </div>
  );
}
