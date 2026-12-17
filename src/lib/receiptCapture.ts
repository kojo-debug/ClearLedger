import { auth } from './firebase';
import {
  CATEGORY_META,
  normalizeTaxCategory,
  type OcrConfidence,
  type ReceiptFormValues,
  type UserProfile,
} from '../types/receipt';
import {
  defaultBusinessUsePercent,
  defaultEquipmentTreatment,
  guessVehicleCostType,
} from './taxRules';
import { getCountryDefaultDeductiblePercent } from './countryTaxRules';

/** Shrinks photos to 1600px JPEG before upload and OCR; PDFs pass through. */
export async function compressReceiptImage(file: File): Promise<{ base64: string; mimeType: string }> {
  const readAsDataUrl = () =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Could not read that file.'));
      reader.readAsDataURL(file);
    });

  const original = await readAsDataUrl();
  if (file.type === 'application/pdf') return { base64: original, mimeType: 'application/pdf' };

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1600;
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        const scale = maxDim / Math.max(width, height);
        width = Math.round(width * scale);
        height = Math.round(height * scale);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve({ base64: original, mimeType: file.type || 'image/jpeg' });
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      resolve({ base64: canvas.toDataURL('image/jpeg', 0.85), mimeType: 'image/jpeg' });
    };
    img.onerror = () => resolve({ base64: original, mimeType: file.type || 'image/jpeg' });
    img.src = original;
  });
}

export interface ScanResult {
  vendor?: string;
  date?: string;
  amount?: number;
  taxAmount?: number;
  tipAmount?: number;
  tipIncludedInTotal?: boolean;
  currency?: string;
  category?: string;
  deductiblePercent?: number;
  paymentMethod?: string;
  receiptNumber?: string;
  businessPurpose?: string;
  mealAttendees?: string;
  contractorName?: string;
  lineItemsSummary?: string;
  notes?: string;
  confidence?: OcrConfidence;
  ocrScansThisMonth?: number;
}

export class ScanQuotaError extends Error {}

export async function scanReceiptImage(base64: string, mimeType: string): Promise<ScanResult> {
  const idToken = await auth.currentUser?.getIdToken();
  if (!idToken) throw new Error('Sign in again to scan receipts.');
  const response = await fetch('/api/scan-receipt', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
    body: JSON.stringify({ imageBase64: base64, mimeType }),
  });
  const payload = (await response.json().catch(() => ({}))) as ScanResult & {
    error?: string;
    quotaExceeded?: boolean;
  };
  if (response.status === 402 || payload.quotaExceeded) {
    throw new ScanQuotaError(payload.error || 'You have used this month’s AI scans.');
  }
  if (!response.ok) throw new Error(payload.error || 'The scan didn’t work.');
  return payload;
}

export async function fetchFxRate(from: string, to: string, date: string): Promise<number | null> {
  const clean = from.trim().toUpperCase();
  if (!clean || clean === to || clean.length !== 3) return 1;
  try {
    const resp = await fetch(
      `/api/fx-rate?from=${encodeURIComponent(clean)}&to=${encodeURIComponent(to)}&date=${encodeURIComponent(date)}`
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as { rate?: number };
    return typeof data.rate === 'number' && data.rate > 0 ? data.rate : null;
  } catch {
    return null;
  }
}

export function todayIso(): string {
  const d = new Date();
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

/** A blank receipt with the user's saved defaults applied. */
export function blankReceiptForm(profile: UserProfile | null, homeCurrency: string): ReceiptFormValues {
  return {
    vendor: '',
    date: todayIso(),
    amount: 0,
    taxAmount: 0,
    tipAmount: 0,
    tipIncludedInTotal: true,
    currency: homeCurrency,
    exchangeRate: 1,
    homeCurrency,
    category: 'Office Supplies',
    deductiblePercent: 100,
    businessUsePercent: defaultBusinessUsePercent('Office Supplies', profile),
    status: 'needs_review',
    paymentMethod: '',
    receiptNumber: '',
    businessPurpose: '',
    mealAttendees: '',
    contractorName: '',
    equipmentTreatment: 'none',
    inServiceDate: '',
    notes: '',
    lineItemsSummary: '',
    ocrConfidence: 'manual',
    hasLocalImage: false,
  };
}

/** Turns an AI scan into a receipt that waits in the review inbox. */
export async function formFromScan(
  scan: ScanResult,
  profile: UserProfile | null,
  homeCurrency: string
): Promise<ReceiptFormValues> {
  const base = blankReceiptForm(profile, homeCurrency);
  const category = normalizeTaxCategory(scan.category);
  const vendor = (scan.vendor || '').trim() || 'Unreadable receipt';
  const date = scan.date || base.date;
  const currency = (scan.currency || homeCurrency).toUpperCase();
  const amount = Number(scan.amount) || 0;
  const exchangeRate = currency === homeCurrency ? 1 : (await fetchFxRate(currency, homeCurrency, date)) ?? 1;
  const convertedAmount = amount * exchangeRate;

  return {
    ...base,
    vendor,
    date,
    amount,
    taxAmount: Number(scan.taxAmount) || 0,
    tipAmount: Number(scan.tipAmount) || 0,
    tipIncludedInTotal: scan.tipIncludedInTotal !== false,
    currency,
    exchangeRate,
    category,
    deductiblePercent:
      category === 'Entertainment'
        ? getCountryDefaultDeductiblePercent('Entertainment', profile?.country)
        : category === 'Business Meals'
          ? getCountryDefaultDeductiblePercent('Business Meals', profile?.country)
          : Number.isFinite(Number(scan.deductiblePercent))
            ? Number(scan.deductiblePercent)
            : CATEGORY_META[category].defaultDeductiblePercent,
    businessUsePercent: defaultBusinessUsePercent(category, profile),
    status: category === 'Entertainment' ? 'non_deductible' : 'needs_review',
    paymentMethod: scan.paymentMethod || '',
    receiptNumber: scan.receiptNumber || '',
    businessPurpose: scan.businessPurpose || '',
    mealAttendees: scan.mealAttendees || '',
    contractorName: scan.contractorName || (category === 'Contract Labor (1099)' ? vendor : ''),
    equipmentTreatment:
      category === 'Equipment & Hardware'
        ? defaultEquipmentTreatment(convertedAmount, profile?.country)
        : 'none',
    inServiceDate: category === 'Equipment & Hardware' ? date : '',
    vehicleCostType:
      category === 'Vehicle & Mileage'
        ? guessVehicleCostType(vendor, scan.lineItemsSummary || '', scan.notes || '')
        : undefined,
    lineItemsSummary: scan.lineItemsSummary || '',
    notes: scan.notes || '',
    ocrConfidence: scan.confidence && ['high', 'medium', 'low'].includes(scan.confidence) ? scan.confidence : 'medium',
  };
}
