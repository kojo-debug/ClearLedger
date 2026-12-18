import { useEffect, useMemo, useState } from 'react';
import {
  ChevronRight,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  Lock,
  Printer,
  Send,
} from 'lucide-react';
import type { MileageLogEntry, PlanTier, Receipt, UserProfile } from '../types/receipt';
import {
  computeCategorySummaries,
  exportCategorySummaryCsv,
  exportDetailedReceiptsCsv,
  exportJsonBackup,
  exportMonthlySummaryCsv,
  exportPeriodSummaryReportHtml,
  filterMileageByPeriod,
  filterReceiptsByPeriod,
  formatCurrency,
  formatExportPeriodLabel,
  getExportableVerifiedReceipts,
  MONTH_NAMES,
} from '../lib/exportReports';
import { getCountryTaxConfig, normalizeCountryCode } from '../lib/countryTaxRules';
import { buildCpaPackageData, KEPTHAT_DISCLAIMER, shareOrDownloadCpaPackage } from '../lib/cpaPackage';
import { applyVehicleMethod } from '../lib/taxRules';
import { planAllows, requiredPlanFor, type PaidFeature } from '../lib/pricingPlans';
import { ExpenseAnalysisPanel } from './ExpenseAnalysisPanel';
import { BigMoney, SampleNotice, Segmented } from './ui';

export type ReportSubView = 'summary' | 'analysis';

interface ReportScreenProps {
  year: number;
  years?: number[];
  onChangeYear?: (y: number) => void;
  receipts: Receipt[];
  mileageLogs: MileageLogEntry[];
  profile: UserProfile | null;
  planTier: PlanTier;
  initialSubView?: ReportSubView;
  onSubViewChange?: (view: ReportSubView) => void;
  onOpenReview: () => void;
  onOpenPlans: () => void;
  onOpenDetails: () => void;
  onOpenMileage?: () => void;
  onOpenSettings?: () => void;
}

type ExportScope = 'yearly' | 'monthly';

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function ReportScreen({
  year,
  years,
  onChangeYear,
  receipts,
  mileageLogs,
  profile,
  planTier,
  initialSubView = 'summary',
  onSubViewChange,
  onOpenReview,
  onOpenPlans,
  onOpenDetails,
  onOpenMileage,
  onOpenSettings,
}: ReportScreenProps) {
  const [subView, setSubView] = useState<ReportSubView>(initialSubView);
  const [exportScope, setExportScope] = useState<ExportScope>('yearly');
  const [selectedMonth, setSelectedMonth] = useState<number>(() => new Date().getMonth() + 1);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setSubView(initialSubView);
  }, [initialSubView]);

  const changeSubView = (next: ReportSubView) => {
    setSubView(next);
    onSubViewChange?.(next);
  };

  const country = normalizeCountryCode(profile?.country);
  const countryCfg = getCountryTaxConfig(country);
  const taxRate = profile?.defaultTaxRate ?? countryCfg.defaultTaxRate;
  const currency = profile?.currency || countryCfg.defaultCurrency;

  const activeMonth = exportScope === 'monthly' ? selectedMonth : null;
  const periodLabel = formatExportPeriodLabel(year, activeMonth);
  // Shown on screen: "2026" or "May 2026", never "2026 (Full year)".
  const shortLabel = activeMonth ? periodLabel : String(year);
  // Sample receipts never go into reports, so say so instead of showing an unexplained $0.
  const onlySamples = receipts.length > 0 && receipts.every((r) => r.isSample);

  const monthCounts = useMemo(() => {
    const counts = new Array<number>(12).fill(0);
    for (const r of receipts) {
      if (r.isSample) continue;
      if (r.month >= 1 && r.month <= 12) counts[r.month - 1] += 1;
    }
    return counts;
  }, [receipts]);

  const scopedReceipts = useMemo(() => filterReceiptsByPeriod(receipts, activeMonth), [receipts, activeMonth]);
  const scopedMileage = useMemo(() => filterMileageByPeriod(mileageLogs, activeMonth), [mileageLogs, activeMonth]);

  const vehicle = useMemo(
    () => applyVehicleMethod(scopedReceipts, scopedMileage, profile?.vehicleDeductionMethod),
    [scopedReceipts, scopedMileage, profile?.vehicleDeductionMethod]
  );
  const pkg = useMemo(
    () => buildCpaPackageData({ receipts, mileageLogs, profile, year, month: activeMonth }),
    [receipts, mileageLogs, profile, year, activeMonth]
  );
  const lines = useMemo(
    () =>
      computeCategorySummaries(vehicle.receipts, taxRate, {
        mileageLogs: vehicle.countedMileageLogs,
        excludeUnconfirmed: true,
        excludeSamples: true,
        country,
      }).filter((l) => l.receiptCount > 0),
    [vehicle, taxRate, country]
  );
  const confirmedCount = getExportableVerifiedReceipts(scopedReceipts).length;
  const waiting = pkg.excludedNeedsReview.length;

  const sendToAccountant = async () => {
    if (!planAllows(planTier, 'cpa_package')) {
      onOpenPlans();
      return;
    }
    setSending(true);
    setNotice(null);
    try {
      const result = await shareOrDownloadCpaPackage(pkg);
      if (result.method === 'downloaded') {
        setNotice(`Saved ${shortLabel} pack to downloads with ${result.embeddedImages} receipt photos. Attach it to an email to your accountant.`);
      } else if (result.method === 'shared') {
        setNotice(`Sent ${shortLabel} pack with ${result.embeddedImages} receipt photos.`);
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Could not build the file. Try again.');
    } finally {
      setSending(false);
    }
  };

  const files: Array<{
    key: string;
    title: string;
    detail: string;
    icon: typeof FileSpreadsheet;
    accentClass: string;
    feature?: PaidFeature;
    run: () => void;
  }> = [
    {
      key: 'html-report',
      title: `Tax report for ${shortLabel}`,
      detail: 'Ready to print or email',
      icon: FileText,
      accentClass: 'bg-sage-wash text-sage-deep',
      run: () => {
        exportPeriodSummaryReportHtml(vehicle.receipts, vehicle.countedMileageLogs, profile, year, {
          month: activeMonth,
          country,
        });
        setNotice(`Downloaded ${shortLabel} report.`);
      },
    },
    {
      key: 'ledger',
      title: 'Receipt spreadsheet',
      detail: 'One row per receipt, for Excel',
      icon: FileSpreadsheet,
      accentClass: 'bg-carbon-wash text-carbon',
      run: () => {
        exportDetailedReceiptsCsv(vehicle.receipts, year, taxRate, { month: activeMonth, country });
        setNotice(`Downloaded ${shortLabel} receipt CSV.`);
      },
    },
    {
      key: 'lines',
      title: `${countryCfg.formShortName} line totals`,
      detail: 'One row per tax line, for Excel',
      icon: FileSpreadsheet,
      accentClass: 'bg-teal-wash text-teal',
      run: () => {
        exportCategorySummaryCsv(vehicle.receipts, vehicle.countedMileageLogs, taxRate, year, {
          month: activeMonth,
          country,
        });
        setNotice(`Downloaded ${shortLabel} tax line CSV.`);
      },
    },
    {
      key: 'months',
      title: activeMonth ? `${MONTH_NAMES[activeMonth - 1]} totals` : 'Month by month totals',
      detail: activeMonth ? 'Spent and deductible, for Excel' : 'All 12 months side by side, for Excel',
      icon: FileSpreadsheet,
      accentClass: 'bg-sage-wash text-sage-deep',
      run: () => {
        exportMonthlySummaryCsv(
          receipts,
          applyVehicleMethod(receipts, mileageLogs, profile?.vehicleDeductionMethod).countedMileageLogs,
          taxRate,
          year,
          { month: activeMonth }
        );
        setNotice(`Downloaded ${shortLabel} monthly summary CSV.`);
      },
    },
    {
      key: 'json',
      title: 'Full backup',
      detail: 'Every receipt and trip, to keep',
      icon: Download,
      accentClass: 'bg-slate-100 text-ink-soft',
      feature: 'json_backup',
      run: () => exportJsonBackup(vehicle.receipts, scopedMileage, profile, year, { month: activeMonth }),
    },
  ];

  const canSend = planAllows(planTier, 'cpa_package');

  const periodControl = (
    <div className="space-y-2 no-print" aria-label="Report period" role="group">
      <Segmented<ExportScope>
        name="Period"
        value={exportScope}
        onChange={setExportScope}
        options={[
          { value: 'yearly', label: `All of ${year}` },
          { value: 'monthly', label: 'One month' },
        ]}
      />
      {exportScope === 'monthly' && (
        <div className="grid grid-cols-6 gap-1.5 pt-0.5" role="group" aria-label="Choose month">
          {SHORT_MONTHS.map((short, idx) => {
            const m = idx + 1;
            const active = m === selectedMonth;
            const count = monthCounts[idx];
            return (
              <button
                key={short}
                type="button"
                onClick={() => setSelectedMonth(m)}
                aria-pressed={active}
                className={`min-h-[44px] rounded-xl text-[12px] font-semibold flex flex-col items-center justify-center transition-colors cursor-pointer ${
                  active
                    ? 'bg-carbon text-white'
                    : count > 0
                      ? 'bg-carbon-wash/60 text-ink hover:bg-carbon-wash'
                      : 'bg-paper text-muted hover:text-ink'
                }`}
              >
                <span>{short}</span>
                {count > 0 && (
                  <span className={`text-[10px] figures leading-none mt-0.5 ${active ? 'text-white/85' : 'text-carbon'}`}>
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );

  return (
    <div className="pb-8">
      <header className="pt-5 pb-3 flex items-center justify-between gap-3">
        <div>
          <h1 className="text-[28px] font-extrabold tracking-tight leading-none" style={{ fontStretch: '110%' }}>
            {activeMonth ? periodLabel : `${year} report`}
          </h1>
          <p className="text-[13px] text-muted mt-1.5">
            For your {countryCfg.formShortName} ({countryCfg.name})
          </p>
        </div>
        {years && years.length > 1 && onChangeYear && (
          <select
            aria-label="Tax year"
            value={year}
            onChange={(e) => onChangeYear(Number(e.target.value))}
            className="min-h-[44px] px-3 rounded-full bg-slip border border-rule text-[15px] font-semibold figures"
          >
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        )}
      </header>

      {/* Summary vs. spending. One light switch; the period choice sits with what it changes. */}
      <div className="mb-3 no-print">
        <Segmented<ReportSubView>
          name="Report view"
          value={subView}
          onChange={changeSubView}
          options={[
            { value: 'summary', label: 'Summary' },
            { value: 'analysis', label: 'Spending' },
          ]}
        />
      </div>

      {onlySamples && (
        <SampleNotice>
          {subView === 'analysis'
            ? 'Showing your sample receipts. Your real spending shows here once you confirm your own receipts.'
            : 'Sample receipts never go into reports, so these totals start at $0. Confirm your own receipts to fill them in.'}
        </SampleNotice>
      )}

      {subView === 'analysis' && <div className="mt-3">{periodControl}</div>}

      {subView === 'analysis' ? (
        <ExpenseAnalysisPanel
          year={year}
          selectedMonth={activeMonth}
          receipts={receipts}
          mileageLogs={mileageLogs}
          profile={profile}
          onSelectMonth={(m) => {
            if (m === null) {
              setExportScope('yearly');
            } else {
              setExportScope('monthly');
              setSelectedMonth(m);
            }
          }}
          onOpenReview={onOpenReview}
          onOpenMileage={onOpenMileage}
          onOpenSettings={onOpenSettings}
        />
      ) : (
        <>
          <section className="slip rounded-t-2xl px-5 pt-5 mt-3" aria-labelledby="report-total">
            <p id="report-total" className="text-[14px] font-semibold text-ink-soft">
              {countryCfg.formShortName} deductions in {shortLabel}
            </p>
            <p className="mt-1 text-[clamp(38px,12vw,52px)]">
              <BigMoney value={pkg.totalConfirmedDeductible} currency={currency} />
            </p>
            <dl className="mt-4 grid grid-cols-3 gap-2 text-[13px]">
              <div>
                <dt className="text-muted">Confirmed</dt>
                <dd className="amount-wide text-[18px]">{confirmedCount}</dd>
              </div>
              <div>
                <dt className="text-muted">Distance</dt>
                <dd className="amount-wide text-[18px]">{formatCurrency(pkg.mileageTotalDeduction, currency).replace(/\.\d\d$/, '')}</dd>
              </div>
              <div>
                <dt className="text-muted">Est. tax saved</dt>
                <dd className="amount-wide text-[18px] text-sage-deep">{formatCurrency(pkg.estimatedTaxSavings, currency).replace(/\.\d\d$/, '')}</dd>
              </div>
            </dl>

            {waiting > 0 && (
              <button type="button" onClick={onOpenReview} className="mt-4 w-full text-left text-[14px] leading-snug no-print cursor-pointer">
                <span className="hl font-semibold">{waiting} unconfirmed receipt{waiting > 1 ? 's are' : ' is'} left out.</span>{' '}
                <span className="text-carbon font-semibold">Check them</span>
              </button>
            )}

            <div className="mt-5 grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2.5 no-print">
              <button
                type="button"
                onClick={() => void sendToAccountant()}
                disabled={sending}
                className="w-full min-h-[54px] px-4 rounded-2xl bg-carbon hover:bg-carbon-deep text-white text-[16px] font-semibold flex items-center justify-center gap-2 disabled:opacity-60 transition-colors cursor-pointer"
              >
                {sending ? <Loader2 className="w-5 h-5 animate-spin" /> : canSend ? <Send className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
                {sending ? 'Building your file…' : `Send ${activeMonth ? MONTH_NAMES[activeMonth - 1] : year} to my accountant`}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="min-h-[54px] px-4 rounded-2xl border-[1.5px] border-rule bg-paper hover:bg-carbon-wash/40 text-ink text-[15px] font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <Printer className="w-4 h-4 text-carbon" />
                Print / PDF
              </button>
            </div>
            <p className="text-[13px] text-muted mt-2 leading-snug no-print">
              {canSend
                ? `One file for ${shortLabel} with your ${countryCfg.formShortName} line totals, ${pkg.openQuestions.length} open question${pkg.openQuestions.length === 1 ? '' : 's'} and every receipt photo.`
                : `Sending one file with every photo comes with ${requiredPlanFor('cpa_package').name}. You can still download the ${shortLabel} report below.`}
            </p>
            {notice && (
              <p role="status" className="mt-2 text-[14px] font-semibold text-sage-deep">
                {notice}
              </p>
            )}
          </section>

          <section className="mt-7 no-print" aria-labelledby="files-heading">
            <h2 id="files-heading" className="text-[17px] font-bold mb-2">
              Reports to download
            </h2>
            <div className="mb-3">{periodControl}</div>
            <ul className="bg-slip rounded-2xl border border-rule divide-y divide-rule">
              {files.map((f) => {
                const locked = f.feature ? !planAllows(planTier, f.feature) : false;
                const Icon = f.icon;
                return (
                  <li key={f.key}>
                    <button
                      type="button"
                      onClick={() => (locked ? onOpenPlans() : f.run())}
                      className="w-full min-h-[64px] px-4 py-3 flex items-center gap-3 text-left hover:bg-paper/60 active:bg-carbon-wash transition-colors cursor-pointer"
                    >
                      <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${f.accentClass}`}>
                        <Icon className="w-4 h-4" />
                      </span>
                      <span className="flex-1 min-w-0">
                        <span className="block text-[15px] font-semibold text-ink truncate">{f.title}</span>
                        <span className="block text-[13px] text-muted leading-snug">
                          {locked && f.feature ? `${requiredPlanFor(f.feature).name} plan` : f.detail}
                        </span>
                      </span>
                      {locked ? (
                        <Lock className="w-4 h-4 text-muted shrink-0" />
                      ) : (
                        <span className="text-[14px] font-semibold text-carbon whitespace-nowrap shrink-0">Download</span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="mt-7" aria-labelledby="lines-heading">
            <div className="flex items-baseline justify-between mb-2">
              <h2 id="lines-heading" className="text-[17px] font-bold">
                By tax line
              </h2>
              <button type="button" onClick={onOpenDetails} className="min-h-[44px] text-[15px] font-semibold text-carbon flex items-center no-print cursor-pointer">
                Contractors &amp; full tables <ChevronRight className="w-4 h-4" />
              </button>
            </div>
            {lines.length === 0 ? (
              <p className="text-[15px] text-ink-soft">
                Confirmed receipts for {shortLabel} show up here, grouped the way your accountant files them.
              </p>
            ) : (
              <table className="w-full text-[15px]">
                <tbody>
                  {lines.map((l) => (
                    <tr key={l.category} className="border-b border-rule last:border-0">
                      <td className="py-2.5 pr-2 w-20 text-muted figures align-top">{l.taxLineNumber === 'N/A' ? '—' : l.taxLineNumber}</td>
                      <td className="py-2.5 pr-2 align-top">{l.category}</td>
                      <td className="py-2.5 text-right amount-wide text-sage-deep align-top whitespace-nowrap">{formatCurrency(l.deductibleAmount, currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <p className="text-[12px] text-muted mt-5 leading-relaxed">{KEPTHAT_DISCLAIMER}</p>
          </section>
        </>
      )}
    </div>
  );
}
