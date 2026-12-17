import { resolveReceiptImageDataUrl } from './cloudImageStore';
import {
  computeCategorySummaries,
  formatCurrency,
  getExportableVerifiedReceipts,
  getNonSampleMileageLogs,
  getNonSampleReceipts,
  getReceiptHomeGross,
  triggerFileDownload,
} from './exportReports';
import {
  normalizeTaxCategory,
  type CategorySummary,
  type MileageLogEntry,
  type Receipt,
  type UserProfile,
} from '../types/receipt';
import {
  applyVehicleMethod,
  DE_MINIMIS_LIMIT,
  EQUIPMENT_TREATMENT_LABELS,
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
  'Disclaimer: KepThat estimates potential tax deductions and savings for recordkeeping and CPA preparation only. It is not tax, legal, or accounting advice—confirm final treatment and Schedule C filings with a qualified CPA.';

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
 * Fix #13: Track Contract Labor (Line 11) payees and flag anyone paid $2,000+ (new 1099-NEC threshold).
 */
export function computeContractorSummaries(receipts: Receipt[]): ContractorSummary[] {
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
    existing.requires1099Nec = existing.totalPaid >= 2000;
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
}): CpaPackageData {
  const { profile, year } = params;
  // Apply the vehicle election once so line 9 never adds fuel receipts and mileage together.
  const vehicleView = applyVehicleMethod(params.receipts, params.mileageLogs, profile?.vehicleDeductionMethod);
  const receipts: Receipt[] = vehicleView.receipts;
  const mileageLogs = params.mileageLogs;
  const countedMileageIds = new Set(vehicleView.countedMileageLogs.map((m) => m.id));
  const taxRatePercent = profile?.defaultTaxRate ?? 25;
  const homeCurrency = profile?.currency || 'USD';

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
  }).filter((line) => line.receiptCount > 0);

  const contractorSummaries = computeContractorSummaries(nonSampleReceipts);
  const openQuestions: CpaOpenQuestion[] = [];

  for (const r of excludedNeedsReview) {
    openQuestions.push({
      severity: 'high',
      topic: 'Unconfirmed Receipt (Needs Review)',
      detail: `${r.date} · ${r.vendor} (${formatCurrency(getReceiptHomeGross(r), homeCurrency)}) — not confirmed yet, excluded from Schedule C totals.`,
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
          topic: `Equipment over ${formatCurrency(DE_MINIMIS_LIMIT, 'USD')} needs a treatment`,
          detail: `${r.date} · ${r.vendor} (${formatCurrency(gross, homeCurrency)}). Too large for the de minimis safe harbor: choose Section 179, bonus depreciation or regular MACRS depreciation (Form 4562).`,
          receiptId: r.id,
        });
      } else if (treatment === 'de_minimis') {
        openQuestions.push({
          severity: 'medium',
          topic: 'De minimis election statement',
          detail: `${r.date} · ${r.vendor} (${formatCurrency(gross, homeCurrency)}) expensed on line 22 under the $2,500 de minimis safe harbor. Attach the §1.263(a)-1(f) election statement to the return.`,
          receiptId: r.id,
        });
      } else if (!r.inServiceDate) {
        openQuestions.push({
          severity: 'medium',
          topic: 'Equipment missing in-service date',
          detail: `${r.date} · ${r.vendor} (${EQUIPMENT_TREATMENT_LABELS[treatment]}). Add the date it was placed in service for Form 4562.`,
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
        topic: '1099-NEC Payee >= $2,000',
        detail: `${c.contractorName} paid ${formatCurrency(c.totalPaid, homeCurrency)} across ${c.receiptCount} invoice(s). Confirm W-9 on file and 1099-NEC filing.`,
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
      detail: `Confirm Standard Mileage Rate vs. Actual Vehicle Expenses for Line 9. Totals here assume ${
        vehicleView.method === 'mileage'
          ? 'standard mileage (fuel and repair receipts left out; parking and tolls kept)'
          : 'actual expenses (mileage log kept as proof of business use, not added)'
      }.`,
    });
  }
  const droppedVehicle = confirmedReceipts.filter(
    (r) => (r as { excludedByMileageMethod?: boolean }).excludedByMileageMethod
  );
  if (droppedVehicle.length > 0) {
    openQuestions.push({
      severity: 'medium',
      topic: 'Vehicle receipts left out under standard mileage',
      detail: `${droppedVehicle.length} fuel/repair receipt(s) totaling ${formatCurrency(
        droppedVehicle.reduce((s, r) => s + getReceiptHomeGross(r), 0),
        homeCurrency
      )} are kept for records but not deducted, because the standard mileage rate already covers them.`,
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
 * Fix #16: Download complete self-contained CPA Review Package (.html) with
 * Schedule C line totals, open questions, 1099-NEC tracker, mileage log,
 * and every available receipt image embedded.
 */
export async function buildCpaPackageHtml(
  pkg: CpaPackageData
): Promise<{ html: string; filename: string; embeddedImages: number }> {
  const imageMap = new Map<string, string>();
  const allRealReceipts = [...pkg.confirmedReceipts, ...pkg.excludedNeedsReview];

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
      ? '<p class="muted">No open CPA questions flagged for this tax year.</p>'
      : `<ul>${pkg.openQuestions
          .map(
            (q) =>
              `<li><span class="tag tag-${q.severity}">${q.severity.toUpperCase()}</span> <strong>${escapeHtml(q.topic)}:</strong> ${escapeHtml(q.detail)}</li>`
          )
          .join('')}</ul>`;

  const contractorsHtml =
    pkg.contractorSummaries.length === 0
      ? '<p class="muted">No Contract Labor (Line 11) payments recorded.</p>'
      : `<table>
          <thead><tr><th>Contractor Payee</th><th class="num">Payments</th><th class="num">Verified</th><th class="num">Pending Review</th><th class="num">Total Paid</th><th>1099-NEC Status</th></tr></thead>
          <tbody>${pkg.contractorSummaries
            .map(
              (c) => `<tr>
              <td>${escapeHtml(c.contractorName)}</td>
              <td class="num">${c.receiptCount}</td>
              <td class="num">${escapeHtml(formatCurrency(c.verifiedTotal, pkg.homeCurrency))}</td>
              <td class="num">${escapeHtml(formatCurrency(c.pendingReviewTotal, pkg.homeCurrency))}</td>
              <td class="num"><strong>${escapeHtml(formatCurrency(c.totalPaid, pkg.homeCurrency))}</strong></td>
              <td>${c.requires1099Nec ? '<strong>Flagged (&ge; $2,000 threshold)</strong>' : 'Below $2,000 threshold'}</td>
            </tr>`
            )
            .join('')}</tbody>
        </table>`;

  const mileageHtml =
    pkg.mileageLogs.length === 0
      ? '<p class="muted">No mileage log entries recorded.</p>'
      : `<table>
          <thead><tr><th>Date</th><th>Route</th><th>Purpose</th><th class="num">Miles</th><th class="num">Bus. Use %</th><th class="num">IRS Rate</th><th class="num">Deduction</th></tr></thead>
          <tbody>${pkg.mileageLogs
            .map(
              (m) => `<tr>
              <td>${escapeHtml(m.date)}</td>
              <td>${escapeHtml(m.origin)} &rarr; ${escapeHtml(m.destination)}</td>
              <td>${escapeHtml(m.purpose)}</td>
              <td class="num">${m.miles.toFixed(1)}</td>
              <td class="num">${m.businessUsePercent}%</td>
              <td class="num">${m.rateCentsPerMile.toFixed(1)}&cent;/mi</td>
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
          ${r.equipmentTreatment && r.equipmentTreatment !== 'none' ? `<div>Equipment Treatment: ${escapeHtml(r.equipmentTreatment)} (In-Service: ${escapeHtml(r.inServiceDate || '—')})</div>` : ''}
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
  <title>KepThat ${pkg.taxYear} CPA Review Package — ${escapeHtml(pkg.businessName)}</title>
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
      <h1 style="margin:0;">KepThat ${pkg.taxYear} CPA Review Package</h1>
      <div class="muted">${escapeHtml(pkg.businessName)} &middot; ${escapeHtml(pkg.ownerEmail)} &middot; Vehicle Method: ${escapeHtml(pkg.vehicleMethod)}</div>
    </div>
    <div class="muted">Generated ${escapeHtml(pkg.generatedAt.slice(0, 10))} &middot; Currency ${escapeHtml(pkg.homeCurrency)}</div>
  </div>

  <div class="kpis">
    <div class="kpi"><div class="kpi-label">Confirmed Receipts</div><div class="kpi-val">${pkg.confirmedReceipts.length}</div></div>
    <div class="kpi"><div class="kpi-label">Excluded (Needs Review)</div><div class="kpi-val">${pkg.excludedNeedsReview.length}</div></div>
    <div class="kpi"><div class="kpi-label">Confirmed Schedule C Deductible</div><div class="kpi-val">${escapeHtml(formatCurrency(pkg.totalConfirmedDeductible, pkg.homeCurrency))}</div></div>
    <div class="kpi"><div class="kpi-label">Est. Tax Savings (@ ${pkg.taxRatePercent}%)</div><div class="kpi-val">${escapeHtml(formatCurrency(pkg.estimatedTaxSavings, pkg.homeCurrency))}</div></div>
  </div>

  <h2>1. Schedule C Summary (Confirmed Only &middot; One Line per Category)</h2>
  <table>
    <thead><tr><th>Schedule C Line</th><th>Category</th><th class="num">Entries</th><th class="num">Gross</th><th class="num">Deductible</th></tr></thead>
    <tbody>${linesHtml || '<tr><td colspan="5" class="muted">No confirmed entries yet.</td></tr>'}</tbody>
  </table>

  <h2>2. Open Questions for CPA Review (${pkg.openQuestions.length})</h2>
  ${openQuestionsHtml}

  <h2>3. Contractor Payees &amp; 1099-NEC Tracker ($2,000+ Threshold)</h2>
  ${contractorsHtml}

  <h2>4. Business Mileage Log (${pkg.mileageTotalMiles.toFixed(1)} mi &rarr; ${escapeHtml(formatCurrency(pkg.mileageTotalDeduction, pkg.homeCurrency))})</h2>
  ${mileageHtml}

  <h2>5. Receipt Ledger &amp; Attached Receipt Images (${allRealReceipts.length} entries &middot; ${imageMap.size} images)</h2>
  ${receiptsHtml || '<p class="muted">No non-sample receipts recorded for this year.</p>'}

  <div class="disclaimer">${escapeHtml(KEPTHAT_DISCLAIMER)}</div>
</body>
</html>`;

  return { html, filename: `KepThat_${pkg.taxYear}_CPA_Package.html`, embeddedImages: imageMap.size };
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
        title: `${pkg.businessName} ${pkg.taxYear} receipts for my accountant`,
        text: `My ${pkg.taxYear} Schedule C receipts and totals from KepThat.`,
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
    `KepThat_${pkg.taxYear}_CPA_Package.json`,
    JSON.stringify(payload, null, 2),
    'application/json;charset=utf-8;'
  );
}
