import { resolveReceiptImageDataUrl } from './cloudImageStore';
import {
  computeCategorySummaries,
  filterMileageByPeriod,
  filterReceiptsByPeriod,
  formatCurrency,
  formatExportPeriodLabel,
  formatExportPeriodSlug,
  getExportableVerifiedReceipts,
  getNonSampleMileageLogs,
  getNonSampleReceipts,
  getReceiptHomeGross,
  isValidExportMonth,
  triggerFileDownload,
} from './exportReports';
import {
  formatMileageRate,
  getCountryTaxConfig,
  normalizeCountryCode,
  type TaxCountryCode,
} from './countryTaxRules';
import {
  normalizeTaxCategory,
  type CategorySummary,
  type MileageLogEntry,
  type Receipt,
  type UserProfile,
} from '../types/receipt';
import {
  applyVehicleMethod,
  getEquipmentThreshold,
  getEquipmentTreatmentLabel,
} from './taxRules';

export interface ContractorSummary {
  contractorName: string;
  receiptCount: number;
  verifiedTotal: number;
  pendingReviewTotal: number;
  totalPaid: number;
  requires1099Nec: boolean;
}

export interface DuplicateMatch {
  existingReceipt: Receipt;
  reason: string;
}

export interface CpaOpenQuestion {
  severity: 'high' | 'medium';
  topic: string;
  detail: string;
  receiptId?: string;
}

export interface CpaPackageData {
  generatedAt: string;
  taxYear: number;
  month: number | null;
  periodLabel: string;
  periodSlug: string;
  country: TaxCountryCode;
  taxFormName: string;
  taxFormShortName: string;
  distanceUnit: 'mi' | 'km';
  contractorFormName: string;
  contractorThreshold: number;
  businessName: string;
  ownerEmail: string;
  homeCurrency: string;
  taxRatePercent: number;
  vehicleMethod: string;
  confirmedReceipts: Receipt[];
  excludedNeedsReview: Receipt[];
  excludedNonDeductible: Receipt[];
  sampleCountSkipped: number;
  mileageLogs: MileageLogEntry[];
  mileageTotalMiles: number;
  mileageTotalDeduction: number;
  scheduleCLines: CategorySummary[];
  contractorSummaries: ContractorSummary[];
  openQuestions: CpaOpenQuestion[];
  totalConfirmedGross: number;
  totalConfirmedDeductible: number;
  estimatedTaxSavings: number;
}

export const KEPTHAT_DISCLAIMER =
  'Disclaimer: KepThat estimates potential tax deductions and savings for recordkeeping and accountant preparation only. It is not tax, legal, or accounting advice—confirm final treatment and filings with a qualified accountant or CPA.';

function normalizeName(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function daysBetweenIso(a: string, b: string): number {
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (Number.isNaN(ta) || Number.isNaN(tb)) return 9999;
  return Math.abs(ta - tb) / 86_400_000;
}

/**
 * Fix #15: Catch duplicate receipts on upload/manual save and in CPA review.
 */
export function findPotentialDuplicates(
  candidate: {
    id?: string;
    vendor: string;
    date: string;
    amount: number;
    receiptNumber?: string;
  },
  existingReceipts: Receipt[]
): DuplicateMatch[] {
  const targetVendor = normalizeName(candidate.vendor);
  const targetReceiptNo = (candidate.receiptNumber || '').trim().toLowerCase();
  const matches: DuplicateMatch[] = [];

  for (const r of existingReceipts) {
    if (r.isSample) continue;
    if (candidate.id && r.id === candidate.id) continue;

    const existingReceiptNo = (r.receiptNumber || '').trim().toLowerCase();
    if (targetReceiptNo && existingReceiptNo && targetReceiptNo === existingReceiptNo) {
      matches.push({
        existingReceipt: r,
        reason: `Matching receipt # (${r.receiptNumber}) on ${r.date}`,
      });
      continue;
    }

    const dayDiff = daysBetweenIso(candidate.date, r.date);
    const amountDiff = Math.abs(Number(candidate.amount || 0) - Number(r.amount || 0));
    const existingVendor = normalizeName(r.vendor);
    const sameVendor =
      Boolean(targetVendor && existingVendor) &&
      (targetVendor === existingVendor ||
        targetVendor.includes(existingVendor) ||
        existingVendor.includes(targetVendor));

    if (dayDiff <= 1 && amountDiff <= 0.05 && sameVendor) {
      matches.push({
        existingReceipt: r,
        reason: `Same vendor, date (${r.date}), and amount (${r.amount.toFixed(2)})`,
      });
    } else if (dayDiff === 0 && amountDiff <= 0.01 && candidate.amount > 0) {
      matches.push({
        existingReceipt: r,
        reason: `Same date (${r.date}) and exact amount (${r.amount.toFixed(2)}) as "${r.vendor}"`,
      });
    }
  }

  return matches;
}

/**
 * Fix #13: Track Contract Labor payees and flag anyone paid at or above the country's reporting threshold.
 */
export function computeContractorSummaries(receipts: Receipt[], threshold = 2000): ContractorSummary[] {
  const map = new Map<string, ContractorSummary>();

  for (const r of receipts) {
    if (r.isSample) continue;
    const cat = normalizeTaxCategory(r.category);
    if (cat !== 'Contract Labor (1099)') continue;

    const rawName = (r.contractorName || r.vendor || 'Unnamed Contractor').trim();
    const key = rawName.toLowerCase();
    const existing = map.get(key) ?? {
      contractorName: rawName,
      receiptCount: 0,
      verifiedTotal: 0,
      pendingReviewTotal: 0,
      totalPaid: 0,
      requires1099Nec: false,
    };

    const gross = getReceiptHomeGross(r);
    existing.receiptCount += 1;
    if (r.status === 'verified') {
      existing.verifiedTotal += gross;
    } else if (r.status === 'needs_review') {
      existing.pendingReviewTotal += gross;
    }
    existing.totalPaid =
      Math.round((existing.verifiedTotal + existing.pendingReviewTotal) * 100) / 100;
    existing.requires1099Nec = threshold > 0 && existing.totalPaid >= threshold;
    map.set(key, existing);
  }

  return Array.from(map.values())
    .map((c) => ({
      ...c,
      verifiedTotal: Math.round(c.verifiedTotal * 100) / 100,
      pendingReviewTotal: Math.round(c.pendingReviewTotal * 100) / 100,
    }))
    .sort((a, b) => b.totalPaid - a.totalPaid);
}

export function buildCpaPackageData(params: {
  receipts: Receipt[];
  mileageLogs: MileageLogEntry[];
  profile: UserProfile | null;
  year: number;
  month?: number | null;
}): CpaPackageData {
  const { profile, year } = params;
  const activeMonth = isValidExportMonth(params.month) ? params.month : null;
  const periodLabel = formatExportPeriodLabel(year, activeMonth);
  const periodSlug = formatExportPeriodSlug(year, activeMonth);

  const country = normalizeCountryCode(profile?.country);
  const countryCfg = getCountryTaxConfig(country);
  const equipmentThreshold = getEquipmentThreshold(country);

  const scopedReceipts = filterReceiptsByPeriod(params.receipts, activeMonth);
  const scopedMileage = filterMileageByPeriod(params.mileageLogs, activeMonth);

  // Apply the vehicle election once so vehicle lines never add fuel receipts and mileage together.
  const vehicleView = applyVehicleMethod(scopedReceipts, scopedMileage, profile?.vehicleDeductionMethod);
  const receipts: Receipt[] = vehicleView.receipts;
  const mileageLogs = scopedMileage;
  const countedMileageIds = new Set(vehicleView.countedMileageLogs.map((m) => m.id));
  const taxRatePercent = profile?.defaultTaxRate ?? countryCfg.defaultTaxRate;
  const homeCurrency = profile?.currency || countryCfg.defaultCurrency;

  const nonSampleReceipts = getNonSampleReceipts(receipts);
  const confirmedReceipts = getExportableVerifiedReceipts(receipts);
  const excludedNeedsReview = nonSampleReceipts.filter((r) => r.status === 'needs_review');
  const excludedNonDeductible = nonSampleReceipts.filter((r) => r.status === 'non_deductible');
  const sampleCountSkipped = receipts.filter((r) => r.isSample).length;

  const nonSampleMileage = getNonSampleMileageLogs(mileageLogs);
  const mileageTotalMiles =
    Math.round(nonSampleMileage.reduce((s, m) => s + m.miles, 0) * 10) / 10;
  const countedMileage = nonSampleMileage.filter((m) => countedMileageIds.has(m.id));
  const mileageTotalDeduction =
    Math.round(countedMileage.reduce((s, m) => s + m.deductibleAmount, 0) * 100) / 100;

  const scheduleCLines = computeCategorySummaries(confirmedReceipts, taxRatePercent, {
    mileageLogs: countedMileage,
    excludeUnconfirmed: true,
    excludeSamples: true,
    country,
  }).filter((line) => line.receiptCount > 0);

  const contractorSummaries = computeContractorSummaries(nonSampleReceipts, countryCfg.contractorThreshold);
  const openQuestions: CpaOpenQuestion[] = [];

  for (const r of excludedNeedsReview) {
    openQuestions.push({
      severity: 'high',
      topic: 'Unconfirmed Receipt (Needs Review)',
      detail: `${r.date} · ${r.vendor} (${formatCurrency(getReceiptHomeGross(r), homeCurrency)}) — not confirmed yet, excluded from ${countryCfg.formShortName} totals.`,
      receiptId: r.id,
    });
  }

  for (const r of confirmedReceipts) {
    const cat = normalizeTaxCategory(r.category);
    const gross = getReceiptHomeGross(r);
    if (cat === 'Equipment & Hardware') {
      const treatment = r.equipmentTreatment || 'none';
      if (treatment === 'none') {
        openQuestions.push({
          severity: 'high',
          topic:
            equipmentThreshold > 0
              ? `Equipment over ${formatCurrency(equipmentThreshold, countryCfg.defaultCurrency)} needs a treatment`
              : 'Equipment purchase needs capitalization treatment',
          detail: `${r.date} · ${r.vendor} (${formatCurrency(gross, homeCurrency)}). ${countryCfg.equipmentAboveThresholdNote}`,
          receiptId: r.id,
        });
      } else if (treatment === 'de_minimis') {
        openQuestions.push({
          severity: 'medium',
          topic: country === 'US' ? 'De minimis election statement' : 'Immediate equipment write-off confirmation',
          detail: `${r.date} · ${r.vendor} (${formatCurrency(gross, homeCurrency)}) — ${countryCfg.equipmentBelowThresholdNote}`,
          receiptId: r.id,
        });
      } else if (!r.inServiceDate) {
        openQuestions.push({
          severity: 'medium',
          topic: 'Equipment missing in-service date',
          detail: `${r.date} · ${r.vendor} (${getEquipmentTreatmentLabel(treatment, country)}). Add the date placed in service for depreciation.`,
          receiptId: r.id,
        });
      }
    }
    if (!r.businessPurpose) {
      openQuestions.push({
        severity: 'medium',
        topic: 'Missing Business Purpose',
        detail: `${r.date} · ${r.vendor} (${formatCurrency(gross, homeCurrency)}) — add business purpose note for substantiation.`,
        receiptId: r.id,
      });
    }
    if (cat === 'Business Meals' && !r.mealAttendees) {
      openQuestions.push({
        severity: 'medium',
        topic: 'Business Meal Missing Attendees',
        detail: `${r.date} · ${r.vendor} (${formatCurrency(gross, homeCurrency)}) — add attendee names/titles.`,
        receiptId: r.id,
      });
    }
    if (r.currency && r.currency !== homeCurrency) {
      openQuestions.push({
        severity: 'medium',
        topic: 'Foreign Currency Conversion Check',
        detail: `${r.date} · ${r.vendor} billed ${r.amount.toFixed(2)} ${r.currency} -> ${formatCurrency(gross, homeCurrency)} @ ${r.exchangeRate ?? 1}. Confirm card statement rate if needed.`,
        receiptId: r.id,
      });
    }
  }

  for (const c of contractorSummaries) {
    if (c.requires1099Nec) {
      openQuestions.push({
        severity: 'high',
        topic: `${countryCfg.contractorFormName} Payee >= ${formatCurrency(countryCfg.contractorThreshold, countryCfg.defaultCurrency)}`,
        detail: `${c.contractorName} paid ${formatCurrency(c.totalPaid, homeCurrency)} across ${c.receiptCount} invoice(s). Confirm tax paperwork and ${countryCfg.contractorFormName} filing.`,
      });
    }
  }

  const seenDuplicates = new Set<string>();
  for (const r of nonSampleReceipts) {
    const dups = findPotentialDuplicates(
      {
        id: r.id,
        vendor: r.vendor,
        date: r.date,
        amount: r.amount,
        receiptNumber: r.receiptNumber,
      },
      nonSampleReceipts
    );
    for (const d of dups) {
      const pairKey = [r.id, d.existingReceipt.id].sort().join(':');
      if (seenDuplicates.has(pairKey)) continue;
      seenDuplicates.add(pairKey);
      openQuestions.push({
        severity: 'high',
        topic: 'Potential Duplicate Receipt',
        detail: `${r.vendor} (${r.date}, ${formatCurrency(r.amount, r.currency)}) matches ${d.existingReceipt.vendor}: ${d.reason}.`,
        receiptId: r.id,
      });
    }
  }

  const hasVehicleActivity =
    nonSampleMileage.length > 0 ||
    confirmedReceipts.some((r) => normalizeTaxCategory(r.category) === 'Vehicle & Mileage');
  if (hasVehicleActivity && (!profile?.vehicleDeductionMethod || profile.vehicleDeductionMethod === 'unset')) {
    openQuestions.push({
      severity: 'high',
      topic: 'Vehicle Deduction Method Unset',
      detail: `Confirm Distance Rate (${countryCfg.distanceUnit}) vs. Actual Vehicle Expenses. Totals here assume ${
        vehicleView.method === 'mileage'
          ? 'standard distance rate (fuel and repair receipts left out; parking and tolls kept)'
          : 'actual expenses (trip log kept as proof of business use, not added)'
      }.`,
    });
  }
  const droppedVehicle = confirmedReceipts.filter(
    (r) => (r as { excludedByMileageMethod?: boolean }).excludedByMileageMethod
  );
  if (droppedVehicle.length > 0) {
    openQuestions.push({
      severity: 'medium',
      topic: 'Vehicle receipts left out under distance rate',
      detail: `${droppedVehicle.length} fuel/repair receipt(s) totaling ${formatCurrency(
        droppedVehicle.reduce((s, r) => s + getReceiptHomeGross(r), 0),
        homeCurrency
      )} are kept for records but not deducted, because the standard distance rate already covers them.`,
    });
  }

  const totalConfirmedGross =
    Math.round(
      (confirmedReceipts.reduce((s, r) => s + getReceiptHomeGross(r), 0) + mileageTotalDeduction) *
        100
    ) / 100;
  const totalConfirmedDeductible =
    Math.round(
      (confirmedReceipts.reduce((s, r) => s + r.deductibleAmount, 0) + mileageTotalDeduction) * 100
    ) / 100;
  const estimatedTaxSavings =
    Math.round(totalConfirmedDeductible * (Math.max(0, Math.min(100, taxRatePercent)) / 100) * 100) /
    100;

  return {
    generatedAt: new Date().toISOString(),
    taxYear: year,
    month: activeMonth,
    periodLabel,
    periodSlug,
    country,
    taxFormName: countryCfg.formName,
    taxFormShortName: countryCfg.formShortName,
    distanceUnit: countryCfg.distanceUnit,
    contractorFormName: countryCfg.contractorFormName,
    contractorThreshold: countryCfg.contractorThreshold,
    businessName: profile?.businessName || profile?.displayName || 'Solo Business Owner',
    ownerEmail: profile?.email || '',
    homeCurrency,
    taxRatePercent,
    vehicleMethod: profile?.vehicleDeductionMethod || 'unset',
    confirmedReceipts,
    excludedNeedsReview,
    excludedNonDeductible,
    sampleCountSkipped,
    mileageLogs: nonSampleMileage,
    mileageTotalMiles,
    mileageTotalDeduction,
    scheduleCLines,
    contractorSummaries,
    openQuestions,
    totalConfirmedGross,
    totalConfirmedDeductible,
    estimatedTaxSavings,
  };
}

function escapeHtml(text: string): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Fix #16: Download complete self-contained CPA / Accountant Review Package (.html) with
 * tax line totals, open questions, contractor tracker, mileage log,
 * and every available receipt image embedded.
 */
export async function buildCpaPackageHtml(
  pkg: CpaPackageData
): Promise<{ html: string; filename: string; embeddedImages: number }> {
  const imageMap = new Map<string, string>();
  const allRealReceipts = [...pkg.confirmedReceipts, ...pkg.excludedNeedsReview];
  const countryCfg = getCountryTaxConfig(pkg.country);

  for (const r of allRealReceipts) {
    const dataUrl = await resolveReceiptImageDataUrl(r.id, r.cloudImageUrl);
    if (dataUrl) {
      imageMap.set(r.id, dataUrl);
    } else if (r.cloudImageUrl) {
      imageMap.set(r.id, r.cloudImageUrl);
    }
  }

  const linesHtml = pkg.scheduleCLines
    .map(
      (line) => `
      <tr>
        <td><strong>${escapeHtml(line.taxLineCode)}</strong></td>
        <td>${escapeHtml(line.category)}</td>
        <td class="num">${line.receiptCount}</td>
        <td class="num">${escapeHtml(formatCurrency(line.grossAmount, pkg.homeCurrency))}</td>
        <td class="num"><strong>${escapeHtml(formatCurrency(line.deductibleAmount, pkg.homeCurrency))}</strong></td>
      </tr>`
    )
    .join('');

  const openQuestionsHtml =
    pkg.openQuestions.length === 0
      ? `<p class="muted">No open accountant questions flagged for ${escapeHtml(pkg.periodLabel)}.</p>`
      : `<ul>${pkg.openQuestions
          .map(
            (q) =>
              `<li><span class="tag tag-${q.severity}">${q.severity.toUpperCase()}</span> <strong>${escapeHtml(q.topic)}:</strong> ${escapeHtml(q.detail)}</li>`
          )
          .join('')}</ul>`;

  const thresholdFormatted =
    pkg.contractorThreshold > 0
      ? formatCurrency(pkg.contractorThreshold, countryCfg.defaultCurrency)
      : 'None';

  const contractorsHtml =
    pkg.contractorSummaries.length === 0
      ? '<p class="muted">No contractor payments recorded for this period.</p>'
      : `<table>
          <thead><tr><th>Contractor Payee</th><th class="num">Payments</th><th class="num">Verified</th><th class="num">Pending Review</th><th class="num">Total Paid</th><th>${escapeHtml(pkg.contractorFormName)} Status</th></tr></thead>
          <tbody>${pkg.contractorSummaries
            .map(
              (c) => `<tr>
              <td>${escapeHtml(c.contractorName)}</td>
              <td class="num">${c.receiptCount}</td>
              <td class="num">${escapeHtml(formatCurrency(c.verifiedTotal, pkg.homeCurrency))}</td>
              <td class="num">${escapeHtml(formatCurrency(c.pendingReviewTotal, pkg.homeCurrency))}</td>
              <td class="num"><strong>${escapeHtml(formatCurrency(c.totalPaid, pkg.homeCurrency))}</strong></td>
              <td>${pkg.contractorThreshold > 0 ? (c.requires1099Nec ? `<strong>Flagged (&ge; ${escapeHtml(thresholdFormatted)})</strong>` : `Below ${escapeHtml(thresholdFormatted)}`) : 'Recorded'}</td>
            </tr>`
            )
            .join('')}</tbody>
        </table>`;

  const unit = pkg.distanceUnit;
  const mileageHtml =
    pkg.mileageLogs.length === 0
      ? '<p class="muted">No business trip entries recorded for this period.</p>'
      : `<table>
          <thead><tr><th>Date</th><th>Route</th><th>Purpose</th><th class="num">${unit === 'km' ? 'Kilometers' : 'Miles'}</th><th class="num">Bus. Use %</th><th class="num">Rate</th><th class="num">Deduction</th></tr></thead>
          <tbody>${pkg.mileageLogs
            .map(
              (m) => `<tr>
              <td>${escapeHtml(m.date)}</td>
              <td>${escapeHtml(m.origin)} &rarr; ${escapeHtml(m.destination)}</td>
              <td>${escapeHtml(m.purpose)}</td>
              <td class="num">${m.miles.toFixed(1)} ${unit}</td>
              <td class="num">${m.businessUsePercent}%</td>
              <td class="num">${escapeHtml(formatMileageRate(m.rateCentsPerMile, pkg.country))}</td>
              <td class="num"><strong>${escapeHtml(formatCurrency(m.deductibleAmount, pkg.homeCurrency))}</strong></td>
            </tr>`
            )
            .join('')}</tbody>
        </table>`;

  const receiptsHtml = allRealReceipts
    .map((r) => {
      const normalized = normalizeTaxCategory(r.category);
      const imgSrc = imageMap.get(r.id);
      const isPdf = imgSrc?.startsWith('data:application/pdf') || r.cloudImagePath?.endsWith('.pdf');
      return `
      <div class="receipt-card">
        <div class="receipt-head">
          <div>
            <strong>${escapeHtml(r.vendor)}</strong> &middot; ${escapeHtml(r.date)}
            <span class="badge">${r.status === 'verified' ? 'CONFIRMED' : 'NEEDS REVIEW (EXCLUDED FROM TOTALS)'}</span>
          </div>
          <div class="num">
            Gross: <strong>${escapeHtml(formatCurrency(getReceiptHomeGross(r), pkg.homeCurrency))}</strong> &middot;
            Deductible: <strong>${escapeHtml(formatCurrency(r.deductibleAmount, pkg.homeCurrency))}</strong>
          </div>
        </div>
        <div class="receipt-meta">
          <div>Category: ${escapeHtml(normalized)} (${escapeHtml(r.deductiblePercent + '%')} &middot; Bus. Use ${r.businessUsePercent ?? 100}%)</div>
          <div>Purpose: ${escapeHtml(r.businessPurpose || '—')}</div>
          ${r.mealAttendees ? `<div>Attendees: ${escapeHtml(r.mealAttendees)}</div>` : ''}
          ${r.contractorName ? `<div>Contractor: ${escapeHtml(r.contractorName)}</div>` : ''}
          ${r.tipAmount ? `<div>Tip: ${escapeHtml(formatCurrency(r.tipAmount, r.currency))}</div>` : ''}
          ${r.currency !== pkg.homeCurrency ? `<div>Original Currency: ${r.amount.toFixed(2)} ${escapeHtml(r.currency)} @ ${r.exchangeRate}</div>` : ''}
          ${r.equipmentTreatment && r.equipmentTreatment !== 'none' ? `<div>Equipment Treatment: ${escapeHtml(getEquipmentTreatmentLabel(r.equipmentTreatment, pkg.country))} (In-Service: ${escapeHtml(r.inServiceDate || '—')})</div>` : ''}
        </div>
        ${
          imgSrc
            ? isPdf
              ? `<p class="muted">PDF attachment stored${r.cloudImageUrl ? `: <a href="${escapeHtml(r.cloudImageUrl)}">Open Cloud PDF</a>` : ' (embedded base64 not previewed in HTML)'}.</p>`
              : `<div class="img-wrap"><img src="${escapeHtml(imgSrc)}" alt="Receipt for ${escapeHtml(r.vendor)}" /></div>`
            : `<p class="muted">No image uploaded for this entry.</p>`
        }
      </div>`;
    })
    .join('');

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>KepThat ${escapeHtml(pkg.periodLabel)} Accountant Review Package — ${escapeHtml(pkg.businessName)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; max-width: 980px; margin: 32px auto; padding: 0 20px; line-height: 1.5; }
    h1, h2 { margin-top: 28px; color: #0f172a; }
    .header { border-bottom: 2px solid #0f172a; padding-bottom: 16px; display: flex; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
    .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; margin: 20px 0; }
    .kpi { border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px 14px; background: #f8fafc; }
    .kpi-label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: #475569; }
    .kpi-val { font-size: 20px; font-weight: 700; margin-top: 4px; font-variant-numeric: tabular-nums; }
    table { width: 100%; border-collapse: collapse; margin: 12px 0 24px; font-size: 13px; }
    th, td { border-bottom: 1px solid #e2e8f0; padding: 8px 10px; text-align: left; }
    th { background: #f1f5f9; font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: #475569; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .muted { color: #64748b; font-size: 13px; }
    .tag { display: inline-block; font-size: 10px; font-weight: 700; padding: 1px 6px; border-radius: 4px; margin-right: 6px; }
    .tag-high { background: #fee2e2; color: #991b1b; }
    .tag-medium { background: #fef3c7; color: #92400e; }
    .receipt-card { border: 1px solid #cbd5e1; border-radius: 8px; padding: 14px; margin: 14px 0; page-break-inside: avoid; }
    .receipt-head { display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; border-bottom: 1px solid #e2e8f0; padding-bottom: 8px; margin-bottom: 8px; }
    .receipt-meta { font-size: 12px; color: #334155; display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 4px 16px; }
    .badge { font-size: 10px; font-weight: 700; margin-left: 8px; padding: 2px 6px; border-radius: 4px; background: #e2e8f0; color: #1e293b; }
    .img-wrap { margin-top: 10px; text-align: center; background: #f8fafc; padding: 10px; border-radius: 6px; }
    .img-wrap img { max-width: 100%; max-height: 460px; object-fit: contain; }
    .disclaimer { margin-top: 28px; padding: 12px 14px; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; font-size: 12px; color: #475569; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1 style="margin:0;">KepThat ${escapeHtml(pkg.periodLabel)} Accountant Review Package</h1>
      <div class="muted">${escapeHtml(pkg.businessName)} &middot; ${escapeHtml(pkg.ownerEmail)} &middot; ${escapeHtml(countryCfg.name)} (${escapeHtml(pkg.taxFormName)}) &middot; Vehicle Method: ${escapeHtml(pkg.vehicleMethod)}</div>
    </div>
    <div class="muted">Generated ${escapeHtml(pkg.generatedAt.slice(0, 10))} &middot; Currency ${escapeHtml(pkg.homeCurrency)}</div>
  </div>

  <div class="kpis">
    <div class="kpi"><div class="kpi-label">Confirmed Receipts</div><div class="kpi-val">${pkg.confirmedReceipts.length}</div></div>
    <div class="kpi"><div class="kpi-label">Excluded (Needs Review)</div><div class="kpi-val">${pkg.excludedNeedsReview.length}</div></div>
    <div class="kpi"><div class="kpi-label">Confirmed ${escapeHtml(pkg.taxFormShortName)} Deductible</div><div class="kpi-val">${escapeHtml(formatCurrency(pkg.totalConfirmedDeductible, pkg.homeCurrency))}</div></div>
    <div class="kpi"><div class="kpi-label">Est. Tax Savings (@ ${pkg.taxRatePercent}%)</div><div class="kpi-val">${escapeHtml(formatCurrency(pkg.estimatedTaxSavings, pkg.homeCurrency))}</div></div>
  </div>

  <h2>1. ${escapeHtml(pkg.taxFormShortName)} Summary (Confirmed Only &middot; One Line per Category)</h2>
  <table>
    <thead><tr><th>${escapeHtml(pkg.taxFormShortName)} Line</th><th>Category</th><th class="num">Entries</th><th class="num">Gross</th><th class="num">Deductible</th></tr></thead>
    <tbody>${linesHtml || '<tr><td colspan="5" class="muted">No confirmed entries yet.</td></tr>'}</tbody>
  </table>

  <h2>2. Open Questions for Accountant Review (${pkg.openQuestions.length})</h2>
  ${openQuestionsHtml}

  <h2>3. Contractor Payees (${escapeHtml(pkg.contractorFormName)}${pkg.contractorThreshold > 0 ? ` · ${escapeHtml(thresholdFormatted)}+` : ''})</h2>
  ${contractorsHtml}

  <h2>4. Business Distance Log (${pkg.mileageTotalMiles.toFixed(1)} ${unit} &rarr; ${escapeHtml(formatCurrency(pkg.mileageTotalDeduction, pkg.homeCurrency))})</h2>
  ${mileageHtml}

  <h2>5. Receipt Ledger &amp; Attached Receipt Images (${allRealReceipts.length} entries &middot; ${imageMap.size} images)</h2>
  ${receiptsHtml || '<p class="muted">No non-sample receipts recorded for this period.</p>'}

  <div class="disclaimer">${escapeHtml(KEPTHAT_DISCLAIMER)}</div>
</body>
</html>`;

  return { html, filename: `KepThat_${pkg.periodSlug}_CPA_Package.html`, embeddedImages: imageMap.size };
}

export async function downloadCpaPackageHtml(pkg: CpaPackageData): Promise<{ embeddedImages: number }> {
  const { html, filename, embeddedImages } = await buildCpaPackageHtml(pkg);
  triggerFileDownload(filename, html, 'text/html;charset=utf-8;');
  return { embeddedImages };
}

/**
 * On phones, opens the share sheet (Mail, Messages, AirDrop, Drive) with the package attached.
 * Falls back to a download where the browser can't share files.
 */
export async function shareOrDownloadCpaPackage(
  pkg: CpaPackageData
): Promise<{ embeddedImages: number; method: 'shared' | 'downloaded' | 'cancelled' }> {
  const { html, filename, embeddedImages } = await buildCpaPackageHtml(pkg);
  const file = new File([html], filename, { type: 'text/html' });
  const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean };
  if (typeof nav.share === 'function' && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({
        files: [file],
        title: `${pkg.businessName} ${pkg.periodLabel} receipts for my accountant`,
        text: `My ${pkg.periodLabel} ${pkg.taxFormShortName} receipts and totals from KepThat.`,
      });
      return { embeddedImages, method: 'shared' };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return { embeddedImages, method: 'cancelled' };
      }
    }
  }
  triggerFileDownload(filename, html, 'text/html;charset=utf-8;');
  return { embeddedImages, method: 'downloaded' };
}

export function downloadCpaPackageJson(pkg: CpaPackageData) {
  const payload = {
    ...pkg,
    disclaimer: KEPTHAT_DISCLAIMER,
  };
  triggerFileDownload(
    `KepThat_${pkg.periodSlug}_CPA_Package.json`,
    JSON.stringify(payload, null, 2),
    'application/json;charset=utf-8;'
  );
}
