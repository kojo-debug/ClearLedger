import { useState, type FormEvent } from 'react';
import { Car, Loader2, Plus, Trash2 } from 'lucide-react';
import { formatCurrency } from '../lib/exportReports';
import { KEPTHAT_DISCLAIMER } from '../lib/cpaPackage';
import {
  formatMileageRate,
  getCountryTaxConfig,
  type TaxCountryCode,
} from '../lib/countryTaxRules';
import {
  getIrsMileageRateCents,
  type MileageLogEntry,
  type MileageLogFormValues,
  type VehicleDeductionMethod,
} from '../types/receipt';

interface MileageLogViewProps {
  year: number;
  country?: TaxCountryCode;
  currency: string;
  vehicleDeductionMethod: VehicleDeductionMethod;
  defaultBusinessUsePercent: number;
  mileageLogs: MileageLogEntry[];
  onSaveVehicleMethod: (method: VehicleDeductionMethod, businessUsePercent: number) => Promise<void>;
  onAddMileageLog: (form: MileageLogFormValues) => Promise<void>;
  onDeleteMileageLog: (logId: string) => Promise<void>;
}

export function MileageLogView({
  year,
  country,
  currency,
  vehicleDeductionMethod,
  defaultBusinessUsePercent,
  mileageLogs,
  onSaveVehicleMethod,
  onAddMileageLog,
  onDeleteMileageLog,
}: MileageLogViewProps) {
  const countryCfg = getCountryTaxConfig(country);
  const unit = countryCfg.distanceUnit;
  const unitLabel = unit === 'km' ? 'Kilometers' : 'Miles';
  const todayIso = `${year}-${new Date().toISOString().slice(5, 10)}`;
  const [date, setDate] = useState(todayIso);
  const [origin, setOrigin] = useState('Home Office');
  const [destination, setDestination] = useState('');
  const [purpose, setPurpose] = useState('');
  const [miles, setMiles] = useState('');
  const [businessUsePercent, setBusinessUsePercent] = useState(
    String(defaultBusinessUsePercent || 100)
  );
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const previewRateCents = getIrsMileageRateCents(date, country);
  const previewDeduction =
    Math.round(
      (Number(miles) || 0) *
        (previewRateCents / 100) *
        (Math.max(0, Math.min(100, Number(businessUsePercent) || 100)) / 100) *
        100
    ) / 100;

  const nonSampleLogs = mileageLogs.filter((m) => !m.isSample);
  const totalMiles = nonSampleLogs.reduce((s, m) => s + m.miles, 0);
  const totalDeduction = nonSampleLogs.reduce((s, m) => s + m.deductibleAmount, 0);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!destination.trim() || !purpose.trim() || (Number(miles) || 0) <= 0) {
      setErrorMsg(`Enter destination, business purpose, and positive ${unitLabel.toLowerCase()} driven.`);
      return;
    }
    setIsSaving(true);
    setErrorMsg(null);
    try {
      await onAddMileageLog({
        date,
        origin: origin.trim() || 'Home Office',
        destination: destination.trim(),
        purpose: purpose.trim(),
        miles: Number(miles) || 0,
        businessUsePercent: Math.max(0, Math.min(100, Math.round(Number(businessUsePercent) || 100))),
      });
      setDestination('');
      setPurpose('');
      setMiles('');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save trip.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* One-time Vehicle Election Card (#11) */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-orange-50 border border-orange-200 text-orange-700 flex items-center justify-center shrink-0">
              <Car className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg font-semibold text-slate-900">
                {countryCfg.formShortName} · Vehicle &amp; {year} Distance Log ({countryCfg.name})
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">{countryCfg.mileageNote}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-500">Default Bus. Use %:</span>
            <input
              type="number"
              min="0"
              max="100"
              value={businessUsePercent}
              onChange={(e) => setBusinessUsePercent(e.target.value)}
              onBlur={() =>
                void onSaveVehicleMethod(
                  vehicleDeductionMethod,
                  Math.max(0, Math.min(100, Number(businessUsePercent) || 100))
                )
              }
              className="w-16 px-2 py-1.5 font-mono border border-slate-300 rounded-lg text-center"
            />
          </div>
        </div>

        <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-700">
            {vehicleDeductionMethod === 'unset' ? (
              <span className="font-semibold text-orange-900">
                One-Time Question: Choose your primary {countryCfg.formShortName} vehicle method for {year}:
              </span>
            ) : (
              <span>
                Selected method:{' '}
                <strong className="text-slate-900">
                  {vehicleDeductionMethod === 'mileage'
                    ? unit === 'km'
                      ? 'Standard Distance Rate'
                      : 'Standard Mileage Rate'
                    : 'Actual Vehicle Expenses (Fuel, Maintenance, Insurance)'}
                </strong>
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                void onSaveVehicleMethod(
                  'mileage',
                  Math.max(0, Math.min(100, Number(businessUsePercent) || 100))
                )
              }
              className={`px-3 py-2 min-h-[40px] text-xs font-medium rounded-lg border cursor-pointer ${
                vehicleDeductionMethod === 'mileage'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
              }`}
            >
              {unit === 'km' ? 'Standard Distance Rate' : 'Standard Mileage Rate'}
            </button>
            <button
              type="button"
              onClick={() =>
                void onSaveVehicleMethod(
                  'actual',
                  Math.max(0, Math.min(100, Number(businessUsePercent) || 100))
                )
              }
              className={`px-3 py-2 min-h-[40px] text-xs font-medium rounded-lg border cursor-pointer ${
                vehicleDeductionMethod === 'actual'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
              }`}
            >
              Actual Expenses
            </button>
          </div>
        </div>
      </div>

      {/* Add Trip Form */}
      <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">Log Business Trip</h2>
          <div className="text-xs font-mono tabular-nums text-emerald-700 font-semibold">
            {formatMileageRate(previewRateCents, country)} &rarr; Est. {formatCurrency(previewDeduction, currency)}
          </div>
        </div>

        {errorMsg && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-900">
            {errorMsg}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Trip Date</label>
            <input
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">From</label>
            <input
              type="text"
              required
              value={origin}
              onChange={(e) => setOrigin(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">To</label>
            <input
              type="text"
              required
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
              placeholder="Client site / airport"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">{unitLabel}</label>
            <input
              type="number"
              step="0.1"
              min="0.1"
              required
              value={miles}
              onChange={(e) => setMiles(e.target.value)}
              placeholder="24.5"
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Bus. Use %</label>
            <input
              type="number"
              min="0"
              max="100"
              value={businessUsePercent}
              onChange={(e) => setBusinessUsePercent(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
            />
          </div>
          <div className="sm:col-span-2 lg:col-span-4">
            <label className="block text-xs font-medium text-slate-700 mb-1">Business Purpose *</label>
            <input
              type="text"
              required
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
              placeholder="Client discovery meeting, supply pickup, etc."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              disabled={isSaving}
              className="w-full min-h-[42px] px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              Add Trip
            </button>
          </div>
        </div>
      </form>

      {/* Summary + Responsive Trip List */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50">
          <div className="text-xs font-semibold text-slate-800">
            {year} Business Trips ({mileageLogs.length} entries · samples excluded from totals)
          </div>
          <div className="text-xs font-mono tabular-nums font-semibold text-emerald-700">
            {totalMiles.toFixed(1)} {unit} &rarr; {formatCurrency(totalDeduction, currency)}
          </div>
        </div>

        {mileageLogs.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No trips logged for {year} yet.
          </div>
        ) : (
          <>
            {/* Mobile Cards */}
            <div className="md:hidden divide-y divide-slate-100">
              {mileageLogs.map((m) => (
                <div key={m.id} className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-slate-900">
                        {m.origin} &rarr; {m.destination}
                      </div>
                      <div className="text-xs text-slate-500 font-mono tabular-nums">
                        {m.date} · {m.miles.toFixed(1)} {unit} @ {formatMileageRate(m.rateCentsPerMile, country)}
                        {m.isSample ? ' · Sample' : ''}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-sm font-mono tabular-nums font-semibold text-emerald-700">
                        {formatCurrency(m.deductibleAmount, currency)}
                      </div>
                      <button
                        type="button"
                        onClick={() => void onDeleteMileageLog(m.id)}
                        aria-label="Delete trip"
                        className="text-xs text-red-600 mt-1 cursor-pointer"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                  <div className="text-xs text-slate-600">{m.purpose}</div>
                </div>
              ))}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-4 text-left">Date</th>
                    <th className="py-2.5 px-4 text-left">Route</th>
                    <th className="py-2.5 px-4 text-left">Purpose</th>
                    <th className="py-2.5 px-4 text-right">{unitLabel}</th>
                    <th className="py-2.5 px-4 text-right">Bus. %</th>
                    <th className="py-2.5 px-4 text-right">Rate</th>
                    <th className="py-2.5 px-4 text-right">Deduction</th>
                    <th className="py-2.5 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {mileageLogs.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono tabular-nums">{m.date}</td>
                      <td className="py-2.5 px-4 font-medium text-slate-900">
                        {m.origin} &rarr; {m.destination}
                        {m.isSample && (
                          <span className="ml-2 text-[10px] font-semibold text-amber-700">
                            (Sample)
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600">{m.purpose}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        {m.miles.toFixed(1)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        {m.businessUsePercent}%
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        {formatMileageRate(m.rateCentsPerMile, country)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-emerald-700">
                        {formatCurrency(m.deductibleAmount, currency)}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => void onDeleteMileageLog(m.id)}
                          className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                          aria-label="Delete trip"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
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
