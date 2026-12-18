import { useMemo } from 'react';
import { BarChart3, ChevronRight, CloudOff } from 'lucide-react';
import type { MileageLogEntry, Receipt } from '../types/receipt';
import type { VehicleAdjustedReceipt } from '../lib/taxRules';
import { computeCategorySummaries, formatCurrency, getReceiptHomeGross } from '../lib/exportReports';
import { BigMoney } from './ui';

interface HomeScreenProps {
  year: number;
  receipts: VehicleAdjustedReceipt[];
  countedMileageLogs: MileageLogEntry[];
  taxRatePercent: number;
  currency: string;
  isLoading: boolean;
  seededSample: boolean;
  isSeeding: boolean;
  onOpenReview: () => void;
  onOpenReceipt: (r: Receipt) => void;
  onOpenAll: () => void;
  onOpenAnalysis: () => void;
  onScan: () => void;
  onSeedSamples: () => void;
  onClearSamples: () => void;
}

const MIX_COLORS = ['#059669', '#2c34c9', '#0891b2', '#d97706', '#646a8c'];

export function HomeScreen({
  year,
  receipts,
  countedMileageLogs,
  taxRatePercent,
  currency,
  isLoading,
  seededSample,
  isSeeding,
  onOpenReview,
  onOpenReceipt,
  onOpenAll,
  onOpenAnalysis,
  onScan,
  onSeedSamples,
  onClearSamples,
}: HomeScreenProps) {
  // Samples only count while they are all there is, so the demo has numbers but real totals stay clean.
  const onlySamples = receipts.length > 0 && receipts.every((r) => r.isSample);
  const stats = useMemo(() => {
    const pool = onlySamples ? receipts : receipts.filter((r) => !r.isSample);
    const logs = onlySamples ? countedMileageLogs : countedMileageLogs.filter((m) => !m.isSample);
    const confirmed = pool.filter((r) => r.status === 'verified');
    const waiting = pool.filter((r) => r.status === 'needs_review');
    const mileage = logs.reduce((s, m) => s + m.deductibleAmount, 0);
    const gross = confirmed.reduce((s, r) => s + getReceiptHomeGross(r), 0) + mileage;
    const deductible = confirmed.reduce((s, r) => s + r.deductibleAmount, 0) + mileage;
    const pending = waiting.reduce((s, r) => s + r.deductibleAmount, 0);
    const categoryMix = computeCategorySummaries(confirmed, taxRatePercent, {
      mileageLogs: logs,
      excludeUnconfirmed: true,
      excludeSamples: !onlySamples,
      country: 'US',
    }).filter((c) => c.deductibleAmount > 0);

    return {
      confirmedCount: confirmed.length,
      waitingCount: waiting.length,
      gross,
      deductible,
      pending,
      savings: deductible * (taxRatePercent / 100),
      deductionRate: gross > 0 ? Math.round((deductible / gross) * 100) : 0,
      topMix: categoryMix.slice(0, 4),
      notBackedUp: receipts.filter((r) => !r.isSample && r.hasLocalImage && !r.cloudImageSynced).length,
    };
  }, [receipts, countedMileageLogs, taxRatePercent, onlySamples]);

  const recent = useMemo(
    () => [...receipts].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8),
    [receipts]
  );

  const hasSamples = receipts.some((r) => r.isSample);
  const empty = !isLoading && receipts.length === 0;

  return (
    <div className="pb-6">
      <section className="pt-6 pb-5" aria-labelledby="home-total">
        <p id="home-total" className="text-[15px] font-semibold text-ink-soft">
          {onlySamples ? `Sample deductions for ${year}` : `Deductions confirmed in ${year}`}
        </p>

        <p className="mt-1.5 text-[clamp(44px,14vw,64px)]">
          <BigMoney value={stats.deductible} currency={currency} />
        </p>
        <p className="text-[15px] text-ink-soft mt-2">
          {stats.deductible > 0 ? (
            <>
              Roughly <strong className="font-bold text-sage-deep">{formatCurrency(stats.savings, currency)}</strong> less tax at your {taxRatePercent}% rate.
            </>
          ) : (
            'Confirm a receipt and it counts here.'
          )}
        </p>
      </section>

      {stats.waitingCount > 0 && (
        <button
          type="button"
          onClick={onOpenReview}
          className="w-full text-left rounded-2xl bg-hi px-4 py-3.5 flex items-center gap-3 active:brightness-95 cursor-pointer"
        >
          <span className="amount-wide text-[30px] leading-none">{stats.waitingCount}</span>
          <span className="flex-1 text-[15px] leading-snug">
            <span className="font-bold block">
              {stats.waitingCount === 1 ? 'receipt to check' : 'receipts to check'}
            </span>
            <span className="text-ink/75">
              About {formatCurrency(stats.pending, currency)} more once confirmed
            </span>
          </span>
          <ChevronRight className="w-5 h-5" />
        </button>
      )}

      {stats.notBackedUp > 0 && (
        <p className="mt-3 rounded-xl bg-dupe text-dupe-ink px-3.5 py-2.5 text-[14px] font-medium flex items-center gap-2">
          <CloudOff className="w-4 h-4 shrink-0" />
          {stats.notBackedUp} photo{stats.notBackedUp > 1 ? 's are' : ' is'} only on this phone. Open {stats.notBackedUp > 1 ? 'them' : 'it'} to back up.
        </p>
      )}

      {!empty && stats.topMix.length > 0 && (
        <section className="mt-4 rounded-2xl bg-slip border border-rule p-4 space-y-3" aria-label="Quick expense analysis">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-[14px] font-bold text-ink">Spending &amp; deduction mix</p>
              <p className="text-[12px] text-muted figures">
                {stats.deductionRate}% deductible of {formatCurrency(stats.gross, currency)} confirmed
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenAnalysis}
              className="min-h-[44px] px-3 rounded-xl bg-carbon-wash text-carbon text-[13px] font-semibold inline-flex items-center gap-1.5 hover:bg-carbon-wash/80 cursor-pointer whitespace-nowrap shrink-0"
            >
              <BarChart3 className="w-4 h-4" />
              Spending
            </button>
          </div>
          <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-paper">
            {stats.topMix.map((c, idx) => (
              <div
                key={c.category}
                style={{
                  width: `${Math.max(6, c.shareOfDeductible)}%`,
                  backgroundColor: MIX_COLORS[idx % MIX_COLORS.length],
                }}
              />
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-ink-soft">
            {stats.topMix.slice(0, 3).map((c, idx) => (
              <span key={c.category} className="inline-flex items-center gap-1.5">
                <span
                  className="w-2 h-2 rounded-xs shrink-0"
                  style={{ backgroundColor: MIX_COLORS[idx % MIX_COLORS.length] }}
                  aria-hidden="true"
                />
                <span>{c.category}</span>
                <span className="figures font-semibold text-ink">{c.shareOfDeductible.toFixed(0)}%</span>
              </span>
            ))}
          </div>
        </section>
      )}

      {empty ? (
        <section className="mt-6 slip rounded-t-2xl px-5 pt-6">
          <h2 className="text-[20px] font-extrabold tracking-tight">Start with the receipt in your pocket</h2>
          <ol className="mt-3 space-y-2.5 text-[15px] text-ink-soft">
            <li className="flex gap-3">
              <span className="amount-wide text-carbon w-4">1</span>Tap Scan and take a photo. Take several in a row if you have a stack.
            </li>
            <li className="flex gap-3">
              <span className="amount-wide text-carbon w-4">2</span>KepThat reads the store, total and date, then puts it in Check.
            </li>
            <li className="flex gap-3">
              <span className="amount-wide text-carbon w-4">3</span>Confirm it. Download monthly or yearly Schedule C reports anytime from Report.
            </li>
          </ol>
          <div className="mt-5 flex flex-col gap-2.5">
            <button type="button" onClick={onScan} className="min-h-[52px] rounded-2xl bg-carbon text-white font-semibold text-[16px] cursor-pointer">
              Scan my first receipt
            </button>
            {!seededSample && (
              <button
                type="button"
                onClick={onSeedSamples}
                disabled={isSeeding}
                className="min-h-[48px] rounded-2xl text-carbon font-semibold text-[15px] disabled:opacity-50 cursor-pointer"
              >
                {isSeeding ? 'Adding samples…' : 'Look around with sample receipts'}
              </button>
            )}
          </div>
        </section>
      ) : (
        <section className="mt-6" aria-labelledby="recent-heading">
          <div className="flex items-baseline justify-between mb-2">
            <h2 id="recent-heading" className="text-[17px] font-bold">
              Latest receipts
            </h2>
            <button type="button" onClick={onOpenAll} className="min-h-[44px] px-1 text-[15px] font-semibold text-carbon cursor-pointer">
              See all
            </button>
          </div>
          {/* What the dots mean, so they never have to be guessed. */}
          <p className="mb-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-ink-soft" aria-hidden="true">
            <span className="inline-flex items-center gap-1.5"><StatusMark status="verified" />Confirmed</span>
            <span className="inline-flex items-center gap-1.5"><StatusMark status="needs_review" />To check</span>
            <span className="inline-flex items-center gap-1.5"><StatusMark status="non_deductible" />Personal</span>
          </p>
          <ul className="bg-slip rounded-2xl border border-rule divide-y divide-rule">
            {recent.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => onOpenReceipt(r)} className="w-full text-left px-4 py-3 flex items-center gap-3 min-h-[64px] active:bg-carbon-wash cursor-pointer">
                  <StatusMark status={r.status} />
                  <span className="flex-1 min-w-0">
                    <span className="block text-[16px] font-semibold truncate">{r.vendor}</span>
                    <span className="block text-[13px] text-muted truncate">
                      {new Date(`${r.date}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                      <span className="ml-2">{r.category}</span>
                      {r.isSample && !onlySamples ? <span className="ml-2">(sample)</span> : null}
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="block amount-wide text-[16px]">{formatCurrency(r.convertedAmount ?? r.amount, currency)}</span>
                    {r.excludedByMileageMethod ? (
                      <span className="block text-[12px] text-muted">covered by mileage</span>
                    ) : r.status === 'non_deductible' ? (
                      <span className="block text-[12px] text-muted">personal</span>
                    ) : r.status === 'needs_review' ? (
                      <span className="block text-[12px] text-hi-deep font-medium">to check</span>
                    ) : r.status === 'verified' && r.deductibleAmount > 0 ? (
                      <span className="block text-[12px] text-sage-deep figures">
                        {formatCurrency(r.deductibleAmount, currency)} ded.
                      </span>
                    ) : null}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {hasSamples && (
            <button type="button" onClick={onClearSamples} className="mt-3 min-h-[44px] text-[14px] font-semibold text-ink-soft cursor-pointer">
              Remove sample receipts
            </button>
          )}
        </section>
      )}
    </div>
  );
}

function StatusMark({ status }: { status: Receipt['status'] }) {
  if (status === 'verified') {
    return (
      <span className="w-3 h-3 rounded-full bg-sage shrink-0" aria-label="Confirmed" role="img" />
    );
  }
  if (status === 'needs_review') {
    return <span className="w-3 h-3 rounded-full bg-hi ring-2 ring-hi-deep/30 shrink-0" aria-label="Needs a check" role="img" />;
  }
  return <span className="w-3 h-3 rounded-full border-2 border-muted shrink-0" aria-label="Not deductible" role="img" />;
}
