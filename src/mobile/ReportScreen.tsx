import { useMemo, useState } from 'react';
import { ChevronRight, FileSpreadsheet, Loader2, Lock, Send } from 'lucide-react';
import type { MileageLogEntry, PlanTier, Receipt, UserProfile } from '../types/receipt';
import {
  computeCategorySummaries,
  exportCategorySummaryCsv,
  exportDetailedReceiptsCsv,
  exportJsonBackup,
  exportMonthlySummaryCsv,
  formatCurrency,
  getExportableVerifiedReceipts,
} from '../lib/exportReports';
import { buildCpaPackageData, KEPTHAT_DISCLAIMER, shareOrDownloadCpaPackage } from '../lib/cpaPackage';
import { applyVehicleMethod } from '../lib/taxRules';
import { planAllows, requiredPlanFor, type PaidFeature } from '../lib/pricingPlans';
import { BigMoney } from './ui';

interface ReportScreenProps {
  year: number;
  receipts: Receipt[];
  mileageLogs: MileageLogEntry[];
  profile: UserProfile | null;
  planTier: PlanTier;
  onOpenReview: () => void;
  onOpenPlans: () => void;
  onOpenDetails: () => void;
}

export function ReportScreen({
  year,
  receipts,
  mileageLogs,
  profile,
  planTier,
  onOpenReview,
  onOpenPlans,
  onOpenDetails,
}: ReportScreenProps) {
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const taxRate = profile?.defaultTaxRate ?? 25;
  const currency = profile?.currency || 'USD';

  const vehicle = useMemo(
    () => applyVehicleMethod(receipts, mileageLogs, profile?.vehicleDeductionMethod),
    [receipts, mileageLogs, profile?.vehicleDeductionMethod]
  );
  const pkg = useMemo(
    () => buildCpaPackageData({ receipts, mileageLogs, profile, year }),
    [receipts, mileageLogs, profile, year]
  );
  const lines = useMemo(
    () =>
      computeCategorySummaries(vehicle.receipts, taxRate, {
        mileageLogs: vehicle.countedMileageLogs,
        excludeUnconfirmed: true,
        excludeSamples: true,
      }).filter((l) => l.receiptCount > 0),
    [vehicle, taxRate]
  );
  const confirmedCount = getExportableVerifiedReceipts(receipts).length;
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
        setNotice(`Saved to your downloads with ${result.embeddedImages} receipt photos. Attach it to an email to your accountant.`);
      } else if (result.method === 'shared') {
        setNotice(`Sent with ${result.embeddedImages} receipt photos.`);
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Could not build the file. Try again.');
    } finally {
      setSending(false);
    }
  };

  const files: Array<{ key: string; title: string; detail: string; feature?: PaidFeature; run: () => void }> = [
    {
      key: 'ledger',
      title: 'Receipt spreadsheet',
      detail: 'Every confirmed receipt, one row each (CSV)',
      run: () => exportDetailedReceiptsCsv(vehicle.receipts, year, taxRate),
    },
    {
      key: 'lines',
      title: 'Schedule C totals',
      detail: 'One row per tax line (CSV)',
      feature: 'summary_csv',
      run: () => exportCategorySummaryCsv(vehicle.receipts, vehicle.countedMileageLogs, taxRate, year),
    },
    {
      key: 'months',
      title: 'Month by month',
      detail: 'Spending and deductions per month (CSV)',
      feature: 'summary_csv',
      run: () => exportMonthlySummaryCsv(vehicle.receipts, vehicle.countedMileageLogs, taxRate, year),
    },
    {
      key: 'json',
      title: 'Full backup',
      detail: 'Everything, for safekeeping (JSON)',
      feature: 'json_backup',
      run: () => exportJsonBackup(vehicle.receipts, mileageLogs, profile, year),
    },
  ];

  const canSend = planAllows(planTier, 'cpa_package');

  return (
    <div className="pb-8">
      <header className="pt-5 pb-2">
        <h1 className="text-[28px] font-extrabold tracking-tight leading-none" style={{ fontStretch: '110%' }}>
          {year} report
        </h1>
      </header>

      <section className="slip rounded-t-2xl px-5 pt-5 mt-3" aria-labelledby="report-total">
        <p id="report-total" className="text-[14px] font-semibold text-ink-soft">
          Schedule C deductions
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
            <dt className="text-muted">Mileage</dt>
            <dd className="amount-wide text-[18px]">{formatCurrency(pkg.mileageTotalDeduction, currency).replace(/\.\d\d$/, '')}</dd>
          </div>
          <div>
            <dt className="text-muted">Est. tax saved</dt>
            <dd className="amount-wide text-[18px]">{formatCurrency(pkg.estimatedTaxSavings, currency).replace(/\.\d\d$/, '')}</dd>
          </div>
        </dl>

        {waiting > 0 && (
          <button type="button" onClick={onOpenReview} className="mt-4 w-full text-left text-[14px] leading-snug">
            <span className="hl font-semibold">{waiting} unconfirmed receipt{waiting > 1 ? 's are' : ' is'} left out.</span>{' '}
            <span className="text-carbon font-semibold">Check them</span>
          </button>
        )}

        <div className="mt-5">
          <button
            type="button"
            onClick={() => void sendToAccountant()}
            disabled={sending}
            className="w-full min-h-[58px] rounded-2xl bg-carbon text-white text-[17px] font-semibold flex items-center justify-center gap-2.5 active:bg-carbon-deep disabled:opacity-60"
          >
            {sending ? <Loader2 className="w-5 h-5 animate-spin" /> : canSend ? <Send className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
            {sending ? 'Building your file…' : 'Send to my accountant'}
          </button>
          <p className="text-[13px] text-muted mt-2 leading-snug">
            {canSend
              ? `One file with line totals, ${pkg.openQuestions.length} open question${pkg.openQuestions.length === 1 ? '' : 's'} and every receipt photo. Opens your share sheet.`
              : `Included with ${requiredPlanFor('cpa_package').name}. Tap to see plans.`}
          </p>
          {notice && (
            <p role="status" className="mt-2 text-[14px] font-medium text-carbon">
              {notice}
            </p>
          )}
        </div>
      </section>

      <section className="mt-7" aria-labelledby="files-heading">
        <h2 id="files-heading" className="text-[17px] font-bold mb-2">
          Other files
        </h2>
        <ul className="bg-slip rounded-2xl border border-rule divide-y divide-rule">
          {files.map((f) => {
            const locked = f.feature ? !planAllows(planTier, f.feature) : false;
            return (
              <li key={f.key}>
                <button
                  type="button"
                  onClick={() => (locked ? onOpenPlans() : f.run())}
                  className="w-full min-h-[64px] px-4 py-3 flex items-center gap-3 text-left active:bg-carbon-wash"
                >
                  <FileSpreadsheet className="w-5 h-5 text-carbon shrink-0" />
                  <span className="flex-1">
                    <span className="block text-[16px] font-semibold">{f.title}</span>
                    <span className="block text-[13px] text-muted">
                      {locked && f.feature ? `${requiredPlanFor(f.feature).name} plan` : f.detail}
                    </span>
                  </span>
                  {locked ? <Lock className="w-4 h-4 text-muted" /> : <span className="text-[14px] font-semibold text-carbon">Download</span>}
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
          <button type="button" onClick={onOpenDetails} className="min-h-[44px] text-[15px] font-semibold text-carbon flex items-center">
            Charts <ChevronRight className="w-4 h-4" />
          </button>
        </div>
        {lines.length === 0 ? (
          <p className="text-[15px] text-ink-soft">Confirmed receipts show up here, grouped the way your accountant files them.</p>
        ) : (
          <table className="w-full text-[15px]">
            <tbody>
              {lines.map((l) => (
                <tr key={l.category} className="border-b border-rule last:border-0">
                  <td className="py-2.5 pr-2 w-14 text-muted figures align-top">{l.taxLineNumber === 'N/A' ? '—' : l.taxLineNumber}</td>
                  <td className="py-2.5 pr-2 align-top">{l.category}</td>
                  <td className="py-2.5 text-right amount-wide align-top whitespace-nowrap">{formatCurrency(l.deductibleAmount, currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="text-[12px] text-muted mt-5 leading-relaxed">{KEPTHAT_DISCLAIMER}</p>
      </section>
    </div>
  );
}
