import { auth } from './firebase';
import {
  CATEGORY_META,
  normalizeTaxCategory,
  type OcrConfidence,
  type ReceiptFormValues,
  type TaxCategory,
  type UserProfile,
} from '../types/receipt';
import {
  defaultBusinessUsePercent,
  defaultEquipmentTreatment,
  guessVehicleCostType,
} from './taxRules';
import { getCountryDefaultDeductiblePercent } from './countryTaxRules';
import {
  BUSINESS_FOOD_CATEGORY,
  BUSINESS_FOOD_PURPOSE,
  PERSONAL_GROCERY_PURPOSE,
  isGroceryScan,
  storeKey,
} from './groceries';

// ---- Scan speed ----
// Users are promised a scan in under 30 seconds. After this long the phone stops waiting for the AI,
// keeps the photo and asks for the details. The server answers before this (see server.ts).
export const SCAN_TIMEOUT_MS = 28_000;
const FX_TIMEOUT_MS = 4_000;

/** AbortSignal.timeout with a fallback for older phones (iOS 15 and earlier) that lack it. */
export function timeoutSignal(ms: number): AbortSignal {
  if (typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms);
  const controller = new AbortController();
  setTimeout(() => controller.abort(), ms);
  return controller.signal;
}

export interface CompressedReceiptImage {
  base64: string;
  mimeType: string;
  thumb: string | null;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read that file.'));
    reader.readAsDataURL(file);
  });
}

function renderScaledJpeg(
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number,
  maxDim: number,
  quality: number
): string | null {
  let width = srcWidth;
  let height = srcHeight;
  if (width > maxDim || height > maxDim) {
    const scale = maxDim / Math.max(width, height);
    width = Math.max(1, Math.round(width * scale));
    height = Math.max(1, Math.round(height * scale));
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(source, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', quality);
}

/**
 * Fast client-side image compression using native ImageBitmap decoding when available.
 * Resizes receipt photos to 1150px JPEG (0.78 quality) for rapid upload and OCR reading,
 * plus a tiny 160px thumbnail so scanning large batches stays light on memory.
 */
export async function compressReceiptImage(file: File): Promise<CompressedReceiptImage> {
  if (file.type === 'application/pdf') {
    const base64 = await readFileAsDataUrl(file);
    return { base64, mimeType: 'application/pdf', thumb: null };
  }

  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      try {
        const base64 = renderScaledJpeg(bitmap, bitmap.width, bitmap.height, 1150, 0.78);
        const thumb = renderScaledJpeg(bitmap, bitmap.width, bitmap.height, 160, 0.6);
        if (base64) {
          return { base64, mimeType: 'image/jpeg', thumb };
        }
      } finally {
        bitmap.close();
      }
    } catch {
      // Fall through to Image + ObjectURL decoder
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    return await new Promise<CompressedReceiptImage>((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const base64 = renderScaledJpeg(img, img.width, img.height, 1150, 0.78);
        const thumb = renderScaledJpeg(img, img.width, img.height, 160, 0.6);
        if (base64) {
          resolve({ base64, mimeType: 'image/jpeg', thumb });
        } else {
          void readFileAsDataUrl(file)
            .then((raw) => resolve({ base64: raw, mimeType: file.type || 'image/jpeg', thumb: null }))
            .catch(reject);
        }
      };
      img.onerror = () => {
        void readFileAsDataUrl(file)
          .then((raw) => resolve({ base64: raw, mimeType: file.type || 'image/jpeg', thumb: null }))
          .catch(reject);
      };
      img.src = objectUrl;
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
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
  /** True when the AI read this as a grocery run (food or household goods). */
  isGroceryPurchase?: boolean;
  confidence?: OcrConfidence;
  ocrScansThisMonth?: number;
  /** Which AI model read the receipt and how long the server took, for troubleshooting. */
  scanModel?: string;
  scanMs?: number;
}

export class ScanQuotaError extends Error {}
export class ScanTimeoutError extends Error {}

export async function scanReceiptImage(base64: string, mimeType: string): Promise<ScanResult> {
  const idToken = await auth.currentUser?.getIdToken();
  if (!idToken) throw new Error('Sign in again to scan receipts.');
  const started = performance.now();
  let response: Response;
  try {
    response = await fetch('/api/scan-receipt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
      body: JSON.stringify({ imageBase64: base64, mimeType }),
      signal: timeoutSignal(SCAN_TIMEOUT_MS),
    });
  } catch (err) {
    if (err instanceof DOMException && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      throw new ScanTimeoutError('The scan took too long.');
    }
    throw err;
  }
  const payload = (await response.json().catch(() => ({}))) as ScanResult & {
    error?: string;
    quotaExceeded?: boolean;
  };
  console.info(
    `[KepThat scan] ${Math.round(performance.now() - started)}ms on the phone` +
      (payload.scanMs ? `, ${payload.scanMs}ms on the server` : '') +
      (payload.scanModel ? ` (${payload.scanModel})` : '')
  );
  if (response.status === 402 || payload.quotaExceeded) {
    throw new ScanQuotaError(payload.error || 'You have used this month’s AI scans.');
  }
  if (response.status === 504) throw new ScanTimeoutError(payload.error || 'The scan took too long.');
  if (!response.ok) throw new Error(payload.error || 'The scan didn’t work.');
  return payload;
}

const fxClientCache = new Map<string, number>();
const fxInflight = new Map<string, Promise<number | null>>();

export async function fetchFxRate(from: string, to: string, date: string): Promise<number | null> {
  const clean = from.trim().toUpperCase();
  if (!clean || clean === to || clean.length !== 3) return 1;
  const key = `${clean}:${to}:${date}`;
  const cached = fxClientCache.get(key);
  if (cached !== undefined) return cached;

  const existing = fxInflight.get(key);
  if (existing) return existing;

  const promise = (async () => {
    try {
      const resp = await fetch(
        `/api/fx-rate?from=${encodeURIComponent(clean)}&to=${encodeURIComponent(to)}&date=${encodeURIComponent(date)}`,
        { signal: timeoutSignal(FX_TIMEOUT_MS) }
      );
      if (!resp.ok) return null;
      const data = (await resp.json()) as { rate?: number };
      if (typeof data.rate === 'number' && data.rate > 0) {
        fxClientCache.set(key, data.rate);
        return data.rate;
      }
      return null;
    } catch {
      return null;
    } finally {
      fxInflight.delete(key);
    }
  })();

  fxInflight.set(key, promise);
  return promise;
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

function buildSmartBusinessPurpose(
  rawPurpose: string | undefined,
  category: TaxCategory,
  vendor: string,
  lineItemsSummary: string | undefined,
  readableVendor: boolean
): string {
  const trimmed = (rawPurpose || '').trim();
  if (trimmed) return trimmed;
  if (!readableVendor) return '';
  // A plain description of what was bought, never a guessed reason: this becomes a tax record.
  if (category === 'Business Meals') return `Meal at ${vendor}`.slice(0, 180);
  const items = (lineItemsSummary || '').trim();
  if (items) return items.slice(0, 180);
  return `Purchase at ${vendor}`.slice(0, 180);
}

/**
 * Turns an AI scan into a complete, ready-to-deduct receipt with zero manual prompts.
 * Only genuinely unreadable/zero-amount images fall back to needs_review.
 */
export async function formFromScan(
  scan: ScanResult,
  profile: UserProfile | null,
  homeCurrency: string,
  /** Stores whose groceries this person has marked as business food (see lib/groceries). */
  foodStores: Map<string, TaxCategory> = new Map()
): Promise<ReceiptFormValues> {
  const base = blankReceiptForm(profile, homeCurrency);
  const scannedCategory = normalizeTaxCategory(scan.category);
  const grocery = isGroceryScan(scan, scannedCategory);
  const knownFoodStore = grocery ? foodStores.get(storeKey(scan.vendor || '')) : undefined;
  // Groceries are personal unless this person has said this store's food is for their business.
  const personalGrocery = grocery && !knownFoodStore;
  const category: TaxCategory = knownFoodStore ?? (grocery ? BUSINESS_FOOD_CATEGORY : scannedCategory);
  const rawVendor = (scan.vendor || '').trim();
  const readableVendor = Boolean(rawVendor) && rawVendor.toLowerCase() !== 'unreadable receipt';
  const vendor = readableVendor ? rawVendor : 'Unreadable receipt';
  const date = scan.date || base.date;
  const currency = (scan.currency || homeCurrency).toUpperCase();
  const amount = Number(scan.amount) || 0;
  const exchangeRate = currency === homeCurrency ? 1 : (await fetchFxRate(currency, homeCurrency, date)) ?? 1;
  const convertedAmount = amount * exchangeRate;

  const isReadable = readableVendor && amount > 0;
  const status =
    category === 'Entertainment' || (personalGrocery && isReadable)
      ? 'non_deductible'
      : isReadable
        ? 'verified'
        : 'needs_review';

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
    deductiblePercent: grocery
      ? CATEGORY_META[category].defaultDeductiblePercent
      : category === 'Entertainment'
        ? getCountryDefaultDeductiblePercent('Entertainment', profile?.country)
        : category === 'Business Meals'
          ? getCountryDefaultDeductiblePercent('Business Meals', profile?.country)
          : Number.isFinite(Number(scan.deductiblePercent))
            ? Number(scan.deductiblePercent)
            : CATEGORY_META[category].defaultDeductiblePercent,
    businessUsePercent: defaultBusinessUsePercent(category, profile),
    status,
    paymentMethod: scan.paymentMethod || '',
    receiptNumber: scan.receiptNumber || '',
    businessPurpose: personalGrocery
      ? PERSONAL_GROCERY_PURPOSE
      : knownFoodStore
        ? BUSINESS_FOOD_PURPOSE
        : buildSmartBusinessPurpose(
      scan.businessPurpose,
      category,
      vendor,
      scan.lineItemsSummary,
      readableVendor
    ),
    mealAttendees: scan.mealAttendees || '',
    contractorName: scan.contractorName || (category === 'Contract Labor (1099)' && readableVendor ? vendor : ''),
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
