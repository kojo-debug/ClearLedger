import type { BillingCycle, PlanTier } from '../types/receipt';
import type { KepThatPlan } from '../lib/pricingPlans';
import { KEPTHAT_DISCLAIMER } from '../lib/cpaPackage';
import { PricingComparisonSection } from '../components/PricingComparisonSection';
import { Wordmark } from './ui';

interface SignInScreenProps {
  signedIn: boolean;
  signingIn: 'google' | 'github' | null;
  authError: string | null;
  billingCycle: BillingCycle;
  currentPlanTier?: PlanTier;
  isBusyPlanId: PlanTier | null;
  stripeConfigured: boolean;
  onGoogle: () => void;
  onGitHub: () => void;
  onOpenApp: () => void;
  onChangeBillingCycle: (c: BillingCycle) => void;
  onSelectPlan: (plan: KepThatPlan) => void;
}

export function SignInScreen({
  signedIn,
  signingIn,
  authError,
  billingCycle,
  currentPlanTier,
  isBusyPlanId,
  stripeConfigured,
  onGoogle,
  onGitHub,
  onOpenApp,
  onChangeBillingCycle,
  onSelectPlan,
}: SignInScreenProps) {
  return (
    <div className="min-h-dvh bg-paper text-ink">
      <header className="safe-top">
        <div className="max-w-5xl mx-auto px-5 h-16 flex items-center justify-between">
          <Wordmark />
          <a href="#pricing" className="min-h-[44px] px-2 flex items-center text-[15px] font-semibold text-carbon whitespace-nowrap shrink-0">
            Pricing
          </a>
        </div>
      </header>

      <main>
        <section className="max-w-5xl mx-auto px-5 pt-4 pb-12 md:pt-12 md:pb-20 grid md:grid-cols-[1.1fr_0.9fr] gap-10 md:gap-14 items-center">
          <div>
            <h1 className="text-[clamp(36px,9.5vw,64px)] font-extrabold tracking-[-0.03em] leading-[0.98]" style={{ fontStretch: '108%', textWrap: 'balance' }}>
              Snap receipts now. Send your accountant one file in April.
            </h1>
            <p className="mt-5 text-[17px] md:text-[19px] text-ink-soft leading-relaxed max-w-[36ch]">
              KepThat reads each receipt, puts it on the right IRS Schedule C line, and keeps every photo backed up in your account.
            </p>

            {authError && (
              <p role="alert" className="mt-5 rounded-xl bg-dupe text-dupe-ink px-4 py-3 text-[15px] font-medium max-w-md">
                {authError}
              </p>
            )}

            <div className="mt-7 flex flex-col gap-3 max-w-md">
              {signedIn ? (
                <button type="button" onClick={onOpenApp} className="min-h-[56px] rounded-2xl bg-carbon hover:bg-carbon-deep text-white text-[17px] font-semibold transition-colors cursor-pointer">
                  Open my receipts
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={onGoogle}
                    disabled={signingIn !== null}
                    className="min-h-[56px] rounded-2xl bg-carbon hover:bg-carbon-deep text-white text-[17px] font-semibold flex items-center justify-center gap-3 disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    <GoogleMark />
                    {signingIn === 'google' ? 'Opening Google…' : 'Continue with Google'}
                  </button>
                  <button
                    type="button"
                    onClick={onGitHub}
                    disabled={signingIn !== null}
                    className="min-h-[56px] rounded-2xl border-[1.5px] border-ink/15 bg-slip hover:bg-carbon-wash/50 text-[17px] font-semibold flex items-center justify-center gap-3 disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    <GitHubMark />
                    {signingIn === 'github' ? 'Opening GitHub…' : 'Continue with GitHub'}
                  </button>
                  <p className="text-[14px] text-muted">
                    Free for 12 AI scans a month. Made for U.S. sole proprietors and 1099 contractors.
                  </p>
                </>
              )}
            </div>
          </div>

          <HeroSlip />
        </section>

        <section className="bg-slip border-y border-rule">
          <div className="max-w-5xl mx-auto px-5 py-12 md:py-16">
            <h2 className="text-[26px] md:text-[32px] font-extrabold tracking-tight" style={{ fontStretch: '108%' }}>
              Three taps a receipt
            </h2>
            <ol className="mt-7 grid md:grid-cols-3 gap-7 md:gap-10">
              {[
                ['Snap', 'Take a photo the moment you’re handed a receipt. Got a stack? Keep shooting; each one saves right away.'],
                ['Check', 'The scan fills in store, total and date. Confirm who was at the meal or what it was for.'],
                ['Send', 'Export monthly or yearly Schedule C reports anytime, or hand your accountant one file with every photo.'],
              ].map(([title, body], i) => (
                <li key={title} className="flex gap-4">
                  <span className="amount-display text-[40px] text-carbon leading-none w-7 shrink-0">{i + 1}</span>
                  <div>
                    <h3 className="text-[19px] font-bold">{title}</h3>
                    <p className="mt-1.5 text-[16px] text-ink-soft leading-relaxed">{body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="pricing" className="max-w-6xl mx-auto px-5 py-12 md:py-16">
          <PricingComparisonSection
            variant="light"
            billingCycle={billingCycle}
            onChangeBillingCycle={onChangeBillingCycle}
            currentPlanTier={currentPlanTier}
            isBusyPlanId={isBusyPlanId}
            stripeConfigured={stripeConfigured}
            onSelectPlan={onSelectPlan}
          />
        </section>
      </main>

      <footer className="border-t border-rule">
        <div className="max-w-5xl mx-auto px-5 py-8 text-[13px] text-muted space-y-2 safe-bottom">
          <p>© {new Date().getFullYear()} KepThat</p>
          <p className="leading-relaxed max-w-[80ch]">{KEPTHAT_DISCLAIMER}</p>
        </div>
      </footer>
    </div>
  );
}

/** The hero shows the product's own artifact: a scanned receipt waiting on one line. */
function HeroSlip() {
  return (
    <figure className="relative mx-auto w-full max-w-[340px] md:rotate-[1.5deg]" aria-label="Example of a scanned receipt in KepThat">
      <div className="slip rounded-t-2xl px-6 pt-6 shadow-[0_24px_48px_-24px_rgba(20,24,48,0.35)]">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-[18px] font-bold leading-tight">Juniper &amp; Rye</p>
            <p className="text-[14px] text-muted">Mar 14, 2026</p>
          </div>
          <p className="amount-wide text-[21px] whitespace-nowrap">$86.40</p>
        </div>
        <div className="dashed-rule my-4" />
        <dl className="space-y-2.5 text-[15px]">
          <div className="flex justify-between gap-4">
            <dt className="text-ink-soft">Kind</dt>
            <dd className="font-semibold text-right">Business meal</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-ink-soft">For</dt>
            <dd className="font-semibold text-right">Spring rebrand kickoff</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-ink-soft">
              <span className="hl text-ink">Who was there</span>
            </dt>
            <dd className="text-hi-deep font-medium text-right">Add names</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-ink-soft">Tip</dt>
            <dd className="figures text-right">$14.00 added</dd>
          </div>
        </dl>
        <div className="dashed-rule my-4" />
        <div className="flex items-end justify-between gap-2">
          <div>
            <p className="text-[13px] text-muted">Line 24b · 50%</p>
            <p className="amount-wide text-[24px] text-sage-deep">$43.20</p>
          </div>
          <span className="text-[13px] font-semibold text-hi-deep text-right leading-snug">
            One field left,
            <br />
            then confirm
          </span>
        </div>
      </div>
    </figure>
  );
}

function GoogleMark() {
  return (
    <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#fff" d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.3Z" />
      <path fill="#fff" opacity=".85" d="M12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3.1v2.6A10 10 0 0 0 12 22Z" />
      <path fill="#fff" opacity=".7" d="M6.4 14c-.2-.6-.3-1.3-.3-2s.1-1.4.3-2V7.4H3.1A10 10 0 0 0 2 12c0 1.6.4 3.1 1.1 4.6L6.4 14Z" />
      <path fill="#fff" opacity=".55" d="M12 6c1.5 0 2.8.5 3.8 1.5l2.9-2.9A10 10 0 0 0 3.1 7.4L6.4 10C7.2 7.7 9.4 6 12 6Z" />
    </svg>
  );
}

function GitHubMark() {
  return (
    <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
      />
    </svg>
  );
}
