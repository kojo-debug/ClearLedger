import { useEffect, useState, type FormEvent } from 'react';
import { Car, ChevronRight, CreditCard, Download, LineChart, List, LogOut, SlidersHorizontal } from 'lucide-react';
import type { UserProfile, VehicleDeductionMethod } from '../types/receipt';
import type { KepThatPlan } from '../lib/pricingPlans';
import type { TaxCountryCode } from '../lib/countryTaxRules';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { FieldLabel, PrimaryButton, Segmented, inputClass } from './ui';

export type MorePage = 'settings' | 'mileage' | 'receipts' | 'details' | 'billing';

interface MoreScreenProps {
  email: string;
  name: string;
  plan: KepThatPlan;
  scansUsed: number;
  year: number;
  years: number[];
  onChangeYear: (y: number) => void;
  onOpen: (page: MorePage) => void;
  onSignOut: () => void;
}

export function MoreScreen({ email, name, plan, scansUsed, year, years, onChangeYear, onOpen, onSignOut }: MoreScreenProps) {
  const { isInstallable: canInstall, isInstalled, isIOS, install } = usePWAInstall();
  const rows: Array<{ page: MorePage; label: string; detail: string; icon: typeof Car }> = [
    { page: 'receipts', label: 'All receipts', detail: 'Search, filter and edit', icon: List },
    { page: 'mileage', label: 'Mileage log', detail: 'Business trips and vehicle method', icon: Car },
    { page: 'details', label: 'Charts and contractor tracker', detail: 'Monthly totals and 1099 payees', icon: LineChart },
    { page: 'settings', label: 'Tax settings', detail: 'Tax rate %, home office, vehicle (US Schedule C)', icon: SlidersHorizontal },
    { page: 'billing', label: 'Plan', detail: `${plan.name}, ${scansUsed} of ${plan.ocrLimitPerMonth} scans used this month`, icon: CreditCard },
  ];

  return (
    <div className="pb-8">
      <header className="pt-5 pb-4">
        <h1 className="text-[28px] font-extrabold tracking-tight leading-none" style={{ fontStretch: '110%' }}>
          More
        </h1>
        <p className="text-[15px] text-ink-soft mt-2 truncate">{name || email}</p>
      </header>

      <div className="mb-5">
        <p className="text-[13px] font-semibold text-ink-soft mb-1.5">Tax year</p>
        <div className="flex gap-2 overflow-x-auto no-scrollbar">
          {years.map((y) => (
            <button
              key={y}
              type="button"
              onClick={() => onChangeYear(y)}
              aria-pressed={y === year}
              className={`min-h-[44px] px-4 rounded-full text-[15px] font-semibold figures ${
                y === year ? 'bg-ink text-white' : 'bg-slip border border-rule text-ink-soft'
              }`}
            >
              {y}
            </button>
          ))}
        </div>
      </div>

      <ul className="bg-slip rounded-2xl border border-rule divide-y divide-rule">
        {rows.map((row) => {
          const Icon = row.icon;
          return (
            <li key={row.page}>
              <button type="button" onClick={() => onOpen(row.page)} className="w-full min-h-[64px] px-4 py-3 flex items-center gap-3.5 text-left active:bg-carbon-wash cursor-pointer">
                <Icon className="w-5 h-5 text-carbon shrink-0" />
                <span className="flex-1 min-w-0">
                  <span className="block text-[16px] font-semibold">{row.label}</span>
                  <span className="block text-[13px] text-muted truncate">{row.detail}</span>
                </span>
                <ChevronRight className="w-5 h-5 text-muted" />
              </button>
            </li>
          );
        })}
      </ul>

      <ul className="mt-5 bg-slip rounded-2xl border border-rule divide-y divide-rule">
        {canInstall && !isInstalled && (
          <li>
            <button type="button" onClick={() => void install()} className="w-full min-h-[56px] px-4 flex items-center gap-3.5 text-left">
              <Download className="w-5 h-5 text-carbon" />
              <span className="text-[16px] font-semibold">Add KepThat to home screen</span>
            </button>
          </li>
        )}
        <li>
          <button type="button" onClick={onSignOut} className="w-full min-h-[56px] px-4 flex items-center gap-3.5 text-left">
            <LogOut className="w-5 h-5 text-ink-soft" />
            <span className="text-[16px] font-semibold">Sign out</span>
          </button>
        </li>
      </ul>
      {isIOS && !isInstalled && (
        <p className="text-[13px] text-muted mt-3 leading-snug">
          On iPhone, tap Share in Safari, then Add to Home Screen, to open KepThat like an app.
        </p>
      )}
    </div>
  );
}

export interface TaxSettings {
  businessName: string;
  country: TaxCountryCode;
  defaultTaxRate: number;
  currency: string;
  homeOfficeBusinessUsePercent: number;
  vehicleDeductionMethod: VehicleDeductionMethod;
  vehicleBusinessUsePercent: number;
}

export function SettingsScreen({ profile, onSave }: { profile: UserProfile | null; onSave: (s: TaxSettings) => Promise<void> }) {
  const [s, setS] = useState<TaxSettings>(() => fromProfile(profile));
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  useEffect(() => setS(fromProfile(profile)), [profile]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaved(false);
    try {
      await onSave({
        ...s,
        country: 'US',
        defaultTaxRate: clamp(s.defaultTaxRate),
        homeOfficeBusinessUsePercent: clamp(s.homeOfficeBusinessUsePercent),
        vehicleBusinessUsePercent: clamp(s.vehicleBusinessUsePercent),
        currency: s.currency.trim().toUpperCase().slice(0, 3) || 'USD',
      });
      setSaved(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-5 pb-8 pt-2">
      <div className="rounded-xl bg-slip border border-rule px-3.5 py-2.5 text-[13px] text-ink-soft">
        <span className="font-semibold text-ink">United States · IRS Schedule C (Form 1040)</span>
        <span className="block text-muted mt-0.5">Additional countries will be supported in a future release.</span>
      </div>
      <div>
        <FieldLabel htmlFor="st-name">Business name</FieldLabel>
        <input id="st-name" className={inputClass} value={s.businessName} onChange={(e) => setS({ ...s, businessName: e.target.value })} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <FieldLabel htmlFor="st-rate" hint="For estimates">
            Tax rate %
          </FieldLabel>
          <input id="st-rate" inputMode="numeric" className={inputClass} value={s.defaultTaxRate} onChange={(e) => setS({ ...s, defaultTaxRate: Number(e.target.value) || 0 })} />
        </div>
        <div>
          <FieldLabel htmlFor="st-currency">Home currency</FieldLabel>
          <input id="st-currency" maxLength={3} className={`${inputClass} uppercase`} value={s.currency} onChange={(e) => setS({ ...s, currency: e.target.value })} />
        </div>
      </div>
      <div>
        <FieldLabel htmlFor="st-home" hint="Office area ÷ home area">
          Home office share %
        </FieldLabel>
        <input id="st-home" inputMode="numeric" className={inputClass} value={s.homeOfficeBusinessUsePercent} onChange={(e) => setS({ ...s, homeOfficeBusinessUsePercent: Number(e.target.value) || 0 })} />
        <p className="text-[13px] text-muted mt-1.5">New internet, phone and utility receipts start at this share.</p>
      </div>
      <div>
        <p className="text-[13px] font-semibold text-ink-soft mb-1.5">Car expenses</p>
        <Segmented<VehicleDeductionMethod>
          name="Car expenses"
          value={s.vehicleDeductionMethod}
          onChange={(v) => setS({ ...s, vehicleDeductionMethod: v })}
          options={[
            { value: 'mileage', label: 'Mileage rate' },
            { value: 'actual', label: 'Actual costs' },
            { value: 'unset', label: 'Not sure' },
          ]}
        />
        <p className="text-[13px] text-muted mt-1.5 leading-snug">
          {s.vehicleDeductionMethod === 'mileage'
            ? 'Your mileage log counts. Fuel and repair receipts are kept but not deducted; parking and tolls still count.'
            : s.vehicleDeductionMethod === 'actual'
              ? 'Fuel, repairs and insurance count at your business-use share. The mileage log proves that share.'
              : 'Until you choose, KepThat uses the mileage rate if you log miles, otherwise actual costs. It never adds both.'}
        </p>
      </div>
      {s.vehicleDeductionMethod !== 'mileage' && (
        <div>
          <FieldLabel htmlFor="st-vehicle">Car business use %</FieldLabel>
          <input id="st-vehicle" inputMode="numeric" className={inputClass} value={s.vehicleBusinessUsePercent} onChange={(e) => setS({ ...s, vehicleBusinessUsePercent: Number(e.target.value) || 0 })} />
        </div>
      )}
      <PrimaryButton type="submit" disabled={saving}>
        {saving ? 'Saving…' : saved ? 'Saved' : 'Save settings'}
      </PrimaryButton>
    </form>
  );
}

function clamp(n: number) {
  return Math.max(0, Math.min(100, Math.round(Number(n) || 0)));
}

function fromProfile(p: UserProfile | null): TaxSettings {
  return {
    businessName: p?.businessName || '',
    country: 'US',
    defaultTaxRate: p?.defaultTaxRate ?? 25,
    currency: p?.currency || 'USD',
    homeOfficeBusinessUsePercent: p?.homeOfficeBusinessUsePercent ?? 25,
    vehicleDeductionMethod: p?.vehicleDeductionMethod || 'unset',
    vehicleBusinessUsePercent: p?.vehicleBusinessUsePercent ?? 100,
  };
}
