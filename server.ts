import 'dotenv/config';
import crypto from 'crypto';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type, ThinkingLevel, type Schema } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const firebaseConfigPath = path.resolve(__dirname, 'firebase-applet-config.json');
const firebaseConfigRaw = fs.existsSync(firebaseConfigPath)
  ? (JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf-8')) as {
      projectId?: string;
      firestoreDatabaseId?: string;
    })
  : {};
const FIREBASE_PROJECT_ID = firebaseConfigRaw.projectId || '';
const FIREBASE_DATABASE_ID = firebaseConfigRaw.firestoreDatabaseId || '(default)';

const ALLOWED_CATEGORIES = [
  'Marketing & Advertising',
  'Vehicle & Mileage',
  'Commissions & Fees',
  'Contract Labor (1099)',
  'Equipment & Hardware',
  'Business Insurance',
  'Business Interest',
  'Legal & Professional Services',
  'Office Supplies',
  'Rent & Lease',
  'Repairs & Maintenance',
  'Supplies & Materials',
  'Taxes & Licenses',
  'Travel & Lodging',
  'Business Meals',
  'Wages & Payroll',
  'Software & Cloud',
  'Local Rides & Transit',
  'Education & Training',
  'Other Business Expense',
  'Home Office & Utilities',
  'Entertainment',
] as const;

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'application/pdf',
]);

type PaidPlanTier = 'solo_pro' | 'business';
type PlanTier = 'starter' | PaidPlanTier;
type BillingCycle = 'monthly' | 'annual';

const SERVER_PLAN_CATALOG: Record<
  PaidPlanTier,
  Record<BillingCycle, { amountCents: number; interval: 'month' | 'year'; label: string; ocrLimit: number }>
> = {
  solo_pro: {
    monthly: {
      amountCents: 799,
      interval: 'month',
      label: 'KepThat Solo Pro (Monthly)',
      ocrLimit: 250,
    },
    annual: {
      amountCents: 7788,
      interval: 'year',
      label: 'KepThat Solo Pro (Annual)',
      ocrLimit: 250,
    },
  },
  business: {
    monthly: {
      amountCents: 1999,
      interval: 'month',
      label: 'KepThat Business & CPA (Monthly)',
      ocrLimit: 1000,
    },
    annual: {
      amountCents: 19188,
      interval: 'year',
      label: 'KepThat Business & CPA (Annual)',
      ocrLimit: 1000,
    },
  },
};

const TIER_OCR_LIMITS: Record<PlanTier, number> = {
  starter: 12,
  solo_pro: 250,
  business: 1000,
};

// ---- Scan speed ----
// Users are promised a scan in under 30 seconds. These limits keep the server inside that.
// Each outside lookup (Firebase, Stripe, exchange rates) gives up after this long.
const LOOKUP_TIMEOUT_MS = 4_000;
// The AI must answer within this long of the scan request arriving, fast model and backup together.
const OCR_TOTAL_BUDGET_MS = 22_000;
// The fast model gets this long before the backup model takes over.
const OCR_PRIMARY_TIMEOUT_MS = 12_000;
// The backup model is only tried if at least this much time is left.
const OCR_MIN_ATTEMPT_MS = 4_000;
// Flash-Lite is Google's fastest Gemini model and reads receipts in a few seconds. The previous
// model, Gemini 4 Hydrogen, is a reasoning model that could take minutes, so it is now the backup.
// Either can be changed with these environment variables without touching code.
const OCR_PRIMARY_MODEL = process.env.GEMINI_OCR_MODEL || 'gemini-3.5-flash-lite';
const OCR_FALLBACK_MODEL = process.env.GEMINI_OCR_FALLBACK_MODEL || 'gemini-4-hydrogen';

// Stripe is the source of truth for plans. This is only a short-lived cache in front of it:
// nothing is written to the container disk (Cloud Run loses it on restart) and nothing about the
// plan is read from Firestore fields the user can edit.
interface BillingEntitlementRecord {
  uid: string;
  email: string;
  planTier: PlanTier;
  billingCycle: BillingCycle;
  subscriptionStatus: string;
  stripeCustomerId: string;
  stripeSubscriptionId: string;
  updatedAt: string;
}

const BILLING_CACHE_TTL_MS = 10 * 60 * 1000;
const billingCache = new Map<string, { record: BillingEntitlementRecord; cachedAt: number }>();

function saveBillingRecord(record: BillingEntitlementRecord) {
  const entry = { record, cachedAt: Date.now() };
  if (record.uid) billingCache.set(`uid:${record.uid}`, entry);
  if (record.stripeCustomerId) billingCache.set(`cust:${record.stripeCustomerId}`, entry);
}

function lookupBillingRecord(uid: string, customerId?: string): BillingEntitlementRecord | null {
  const keys = [uid ? `uid:${uid}` : '', customerId ? `cust:${customerId}` : ''].filter(Boolean);
  for (const key of keys) {
    const hit = billingCache.get(key);
    if (hit && Date.now() - hit.cachedAt < BILLING_CACHE_TTL_MS) return hit.record;
  }
  return null;
}

const ACTIVE_SUBSCRIPTION_STATUSES = new Set(['active', 'trialing', 'past_due']);

// Cached Google public X.509 certificates for Firebase Auth JWT verification
let cachedCerts: Record<string, string> = {};
let certsExpiresAt = 0;

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  if (Date.now() < certsExpiresAt && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',
    { signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS) }
  );
  if (!resp.ok) {
    throw new Error('Failed to fetch Firebase token verification certificates.');
  }
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  cachedCerts = (await resp.json()) as Record<string, string>;
  certsExpiresAt = Date.now() + maxAgeSec * 1000;
  return cachedCerts;
}

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  idToken: string;
}

async function verifyFirebaseBearerToken(req: Request): Promise<VerifiedFirebaseUser> {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    throw new Error('Missing Authorization Bearer token.');
  }
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed Firebase ID token.');
  }

  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf-8')) as {
    alg?: string;
    kid?: string;
  };
  const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8')) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    email?: string;
    email_verified?: boolean;
  };

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported token signing algorithm.');
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload.exp || payload.exp <= nowSec) {
    throw new Error('Session token has expired. Please sign in again.');
  }
  if (!FIREBASE_PROJECT_ID || payload.aud !== FIREBASE_PROJECT_ID) {
    throw new Error('Token audience mismatch.');
  }
  if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) {
    throw new Error('Token issuer mismatch.');
  }
  if (!payload.sub || typeof payload.sub !== 'string' || payload.sub.length > 128) {
    throw new Error('Invalid user subject claim.');
  }

  const certs = await getFirebasePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error('Signing certificate not found for token.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const valid = verifier.verify(certPem, Buffer.from(sigB64, 'base64url'));
  if (!valid) {
    throw new Error('Invalid token signature.');
  }

  return {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : '',
    emailVerified: payload.email_verified === true,
    idToken: token,
  };
}

// Firestore REST API helpers using the user's verified ID token (enforces firestore.rules)
interface FirestoreProfileSnapshot {
  planTier: PlanTier;
  billingCycle: BillingCycle;
  ocrScansThisMonth: number;
  ocrUsageMonth: string;
  stripeCustomerId: string;
  stripeSubscriptionId: string;
  subscriptionStatus: string;
}

type FirestoreValue =
  | { stringValue: string }
  | { integerValue: string }
  | { booleanValue: boolean };

function extractFsString(fields: Record<string, FirestoreValue> | undefined, key: string): string {
  const val = fields?.[key];
  return val && 'stringValue' in val ? val.stringValue : '';
}

function extractFsInt(fields: Record<string, FirestoreValue> | undefined, key: string): number {
  const val = fields?.[key];
  if (!val) return 0;
  if ('integerValue' in val) return Number(val.integerValue) || 0;
  return 0;
}

async function readFirestoreUserProfile(
  uid: string,
  idToken: string
): Promise<FirestoreProfileSnapshot | null> {
  if (!FIREBASE_PROJECT_ID) return null;
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(FIREBASE_PROJECT_ID)}/databases/${encodeURIComponent(FIREBASE_DATABASE_ID)}/documents/users/${encodeURIComponent(uid)}`;
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${idToken}` },
      signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
    });
    if (!resp.ok) return null;
    const docData = (await resp.json()) as { fields?: Record<string, FirestoreValue> };
    const fields = docData.fields;
    const rawTier = extractFsString(fields, 'planTier');
    const planTier: PlanTier =
      rawTier === 'business' || rawTier === 'solo_pro' ? rawTier : 'starter';
    const rawCycle = extractFsString(fields, 'billingCycle');
    const billingCycle: BillingCycle = rawCycle === 'annual' ? 'annual' : 'monthly';
    return {
      planTier,
      billingCycle,
      ocrScansThisMonth: Math.max(0, extractFsInt(fields, 'ocrScansThisMonth')),
      ocrUsageMonth: extractFsString(fields, 'ocrUsageMonth'),
      stripeCustomerId: extractFsString(fields, 'stripeCustomerId'),
      stripeSubscriptionId: extractFsString(fields, 'stripeSubscriptionId'),
      subscriptionStatus: extractFsString(fields, 'subscriptionStatus'),
    };
  } catch {
    return null;
  }
}

async function writeFirestoreUserFields(
  uid: string,
  idToken: string,
  updates: Partial<{
    ocrScansThisMonth: number;
    ocrUsageMonth: string;
  }>
): Promise<boolean> {
  if (!FIREBASE_PROJECT_ID) return false;
  const fsFields: Record<string, FirestoreValue> = {};
  const fieldPaths: string[] = [];

  if (updates.ocrScansThisMonth !== undefined) {
    fsFields.ocrScansThisMonth = { integerValue: String(Math.max(0, Math.round(updates.ocrScansThisMonth))) };
    fieldPaths.push('ocrScansThisMonth');
  }
  if (updates.ocrUsageMonth !== undefined) {
    fsFields.ocrUsageMonth = { stringValue: updates.ocrUsageMonth };
    fieldPaths.push('ocrUsageMonth');
  }

  if (fieldPaths.length === 0) return true;

  try {
    const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(FIREBASE_PROJECT_ID)}/databases/${encodeURIComponent(FIREBASE_DATABASE_ID)}/documents:commit`;
    const docName = `projects/${FIREBASE_PROJECT_ID}/databases/${FIREBASE_DATABASE_ID}/documents/users/${uid}`;
    const resp = await fetch(commitUrl, {
      signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        writes: [
          {
            update: {
              name: docName,
              fields: fsFields,
            },
            updateMask: { fieldPaths },
            updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
          },
        ],
      }),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

function getSafeBaseUrl(req: Request): string {
  const configured = process.env.APP_URL;
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/+$/, '');
  }
  const rawProto = ((req.headers['x-forwarded-proto'] as string)?.split(',')[0] || req.protocol || 'http').trim().toLowerCase();
  const proto = rawProto === 'https' ? 'https' : 'http';
  const rawHost = ((req.headers['x-forwarded-host'] as string)?.split(',')[0] || req.headers.host || 'localhost:3000').trim();
  const safeHost = /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(rawHost) ? rawHost : 'localhost:3000';
  return `${proto}://${safeHost}`;
}

let geminiClient: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI {
  if (geminiClient) return geminiClient;
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  geminiClient = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  return geminiClient;
}

/** Thrown when no AI model could read the receipt before the deadline. */
class OcrUnavailableError extends Error {}

function receiptPrompt(todayIso: string): string {
  return `Analyze this receipt or invoice image and extract structured accounting data for IRS Schedule C tax record-keeping.
Today's date is ${todayIso}.
Rules:
- Extract the exact merchant/vendor name cleanly (e.g., "Staples", "Delta Air Lines", "Amazon Web Services").
- Extract the transaction date in YYYY-MM-DD format. If year is missing or ambiguous, infer the most likely recent year based on ${todayIso}.
- Extract the final total amount paid (positive number), any sales tax / VAT amount (0 if not shown), and any gratuity/tip amount (0 if not shown).
- Set tipIncludedInTotal to true when the amount you return already includes the tip (for example a handwritten tip AND a handwritten new total). Set it to false when a tip was written on but the amount you return is the printed total before the tip.
- Pick the single best matching category from this exact list: ${ALLOWED_CATEGORIES.join(', ')}.
  - Use "Business Meals" (50%) for restaurants/coffee/client dining (NEVER Entertainment).
  - Use "Entertainment" (0%) for concerts, sporting events, theater, golf, or recreation.
  - Use "Local Rides & Transit" for Uber, Lyft, taxis, subway, or local rides.
  - Use "Travel & Lodging" for airfare, rail, and out-of-town hotels.
  - Use "Contract Labor (1099)" for independent contractors or freelancers paid for project labor.
  - Use "Home Office & Utilities" for internet, phone, or utility bills.
- Suggest deductiblePercent (0 for Entertainment, 50 for Business Meals, 100 for standard business expenses).
- Draft a concise businessPurpose explaining why this expense supports the business (under 200 chars).
- If Business Meals, list mealAttendees if visible on receipt or note who should be listed (otherwise empty string).
- If Contract Labor (1099), extract contractorName (payee name).
- Summarize purchased line items concisely in under 250 characters.
- Assess extraction confidence as high, medium, or low based on image clarity and readability.`;
}

const RECEIPT_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    vendor: { type: Type.STRING, description: 'Clean merchant or vendor name.' },
    date: { type: Type.STRING, description: 'Transaction date in YYYY-MM-DD format.' },
    amount: { type: Type.NUMBER, description: 'Total amount paid on the receipt.' },
    taxAmount: { type: Type.NUMBER, description: 'Tax amount included, or 0 if not listed.' },
    tipAmount: { type: Type.NUMBER, description: 'Tip or gratuity amount, or 0 if not listed.' },
    tipIncludedInTotal: {
      type: Type.BOOLEAN,
      description: 'True if the returned amount already includes the tip; false if the tip was added on top of it.',
    },
    currency: { type: Type.STRING, description: 'Three-letter ISO currency code such as USD, EUR, GBP, CAD.' },
    category: { type: Type.STRING, description: 'Best matching tax category from the allowed list.' },
    deductiblePercent: { type: Type.INTEGER, description: 'Recommended tax deductible percentage from 0 to 100.' },
    paymentMethod: { type: Type.STRING, description: 'Payment method or last 4 digits if visible, otherwise empty string.' },
    receiptNumber: { type: Type.STRING, description: 'Invoice or receipt reference number if visible, otherwise empty string.' },
    businessPurpose: { type: Type.STRING, description: 'Suggested short business purpose for CPA records.' },
    mealAttendees: { type: Type.STRING, description: 'Meal attendees if visible or applicable, otherwise empty string.' },
    contractorName: { type: Type.STRING, description: 'Contractor payee name if Contract Labor, otherwise empty string.' },
    lineItemsSummary: { type: Type.STRING, description: 'Concise summary of items or services on the receipt.' },
    notes: { type: Type.STRING, description: 'Short suggested accounting memo.' },
    confidence: { type: Type.STRING, description: 'Extraction confidence: high, medium, or low.' },
  },
  required: [
    'vendor',
    'date',
    'amount',
    'taxAmount',
    'tipAmount',
    'currency',
    'category',
    'deductiblePercent',
    'paymentMethod',
    'receiptNumber',
    'businessPurpose',
    'mealAttendees',
    'contractorName',
    'lineItemsSummary',
    'notes',
    'confidence',
  ],
};

/** Flash-Lite models offer a "minimal" thinking level, the quickest. Other models start at "low". */
function thinkingLevelFor(model: string): ThinkingLevel {
  return /flash-lite/i.test(model) ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW;
}

/**
 * Reads a receipt with the fast model first. If it errors or takes too long, the backup model
 * gets whatever time is left before the deadline. Nothing here can run past the deadline.
 */
async function extractReceiptWithAi(
  ai: GoogleGenAI,
  input: { data: string; mimeType: string; todayIso: string; deadline: number }
  // JSON.parse gives back an untyped object; every field is checked by the caller.
): Promise<{ parsed: ReturnType<typeof JSON.parse>; model: string }> {
  const models = [OCR_PRIMARY_MODEL, OCR_FALLBACK_MODEL].filter(
    (model, index, all) => Boolean(model) && all.indexOf(model) === index
  );
  const failures: string[] = [];

  for (let i = 0; i < models.length; i += 1) {
    const model = models[i];
    const remaining = input.deadline - Date.now();
    if (remaining < OCR_MIN_ATTEMPT_MS) break;
    const isLastModel = i === models.length - 1;
    const attemptMs = isLastModel ? remaining : Math.min(OCR_PRIMARY_TIMEOUT_MS, remaining);
    const started = Date.now();
    try {
      const response = await ai.models.generateContent({
        model,
        contents: {
          parts: [
            { inlineData: { mimeType: input.mimeType, data: input.data } },
            { text: receiptPrompt(input.todayIso) },
          ],
        },
        config: {
          abortSignal: AbortSignal.timeout(attemptMs),
          systemInstruction:
            'You are a meticulous bookkeeping OCR extraction engine. Always return valid JSON matching the schema.',
          thinkingConfig: { thinkingLevel: thinkingLevelFor(model) },
          maxOutputTokens: 4096,
          responseMimeType: 'application/json',
          responseSchema: RECEIPT_RESPONSE_SCHEMA,
        },
      });
      const rawText = response.text?.trim();
      if (!rawText) throw new Error('empty response');
      return { parsed: JSON.parse(rawText), model };
    } catch (err) {
      const reason = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
      const failure = `${model} failed after ${Date.now() - started}ms (${reason})`;
      failures.push(failure);
      console.warn(`[scan] ${failure}`);
    }
  }

  throw new OcrUnavailableError(failures.join(' | ') || 'No time left to read the receipt.');
}

// Correctly classify Stripe subscription tier taking billing interval + metadata into account
// Fixes the bug where Solo Pro Annual ($77.88 = 7788 cents) previously matched >= 1999 (Business)
function classifyStripeSubscription(sub: {
  status?: string;
  metadata?: { planTier?: string; billingCycle?: string };
  items?: {
    data?: Array<{
      price?: {
        unit_amount?: number;
        recurring?: { interval?: string };
      };
    }>;
  };
}): { planTier: PlanTier; billingCycle: BillingCycle; status: string } {
  const status = sub.status || 'active';
  const isEntitled = status === 'active' || status === 'trialing';
  const metaTier = sub.metadata?.planTier;
  const price = sub.items?.data?.[0]?.price;
  const interval = price?.recurring?.interval === 'year' ? 'year' : 'month';
  const billingCycle: BillingCycle =
    sub.metadata?.billingCycle === 'annual' || interval === 'year' ? 'annual' : 'monthly';
  const unitAmount = price?.unit_amount ?? 0;

  if (!isEntitled) {
    return { planTier: 'starter', billingCycle, status };
  }
  if (metaTier === 'business' || metaTier === 'solo_pro') {
    return { planTier: metaTier, billingCycle, status };
  }
  if (interval === 'year') {
    if (unitAmount >= 19188) return { planTier: 'business', billingCycle: 'annual', status };
    if (unitAmount >= 7788) return { planTier: 'solo_pro', billingCycle: 'annual', status };
    return { planTier: 'starter', billingCycle: 'annual', status };
  }
  if (unitAmount >= 1999) return { planTier: 'business', billingCycle: 'monthly', status };
  if (unitAmount >= 799) return { planTier: 'solo_pro', billingCycle: 'monthly', status };
  return { planTier: 'starter', billingCycle: 'monthly', status };
}

function verifyStripeWebhookSignature(
  rawBody: Buffer,
  signatureHeader: string | undefined,
  secret: string
): boolean {
  if (!signatureHeader || !secret) return false;
  const pairs = signatureHeader.split(',').map((part) => part.trim());
  let timestamp = '';
  const signatures: string[] = [];
  for (const part of pairs) {
    const [k, v] = part.split('=');
    if (k === 't' && v) timestamp = v;
    if (k === 'v1' && v) signatures.push(v);
  }
  if (!timestamp || signatures.length === 0) return false;

  const tsNum = Number(timestamp);
  if (!Number.isFinite(tsNum) || Math.abs(Math.floor(Date.now() / 1000) - tsNum) > 300) {
    return false;
  }

  const signedPayload = `${timestamp}.${rawBody.toString('utf-8')}`;
  const expected = crypto.createHmac('sha256', secret).update(signedPayload).digest('hex');
  const expectedBuf = Buffer.from(expected, 'hex');

  return signatures.some((sig) => {
    try {
      const sigBuf = Buffer.from(sig, 'hex');
      return sigBuf.length === expectedBuf.length && crypto.timingSafeEqual(sigBuf, expectedBuf);
    } catch {
      return false;
    }
  });
}

// In-memory monthly scan counter fallback (paired with Firestore persistence)
const serverMonthlyScanCounts = new Map<string, { month: string; count: number }>();
const fxRateCache = new Map<string, { rate: number; date: string }>();

type StripeSubscriptionLite = {
  id: string;
  customer?: string;
  status?: string;
  metadata?: { uid?: string; planTier?: string; billingCycle?: string };
  items?: { data?: Array<{ price?: { unit_amount?: number; recurring?: { interval?: string } } }> };
};

function pickBestSubscription(subs: StripeSubscriptionLite[]): StripeSubscriptionLite | null {
  const rank: Record<PlanTier, number> = { starter: 0, solo_pro: 1, business: 2 };
  let best: StripeSubscriptionLite | null = null;
  for (const sub of subs) {
    if (!ACTIVE_SUBSCRIPTION_STATUSES.has(String(sub.status || ''))) continue;
    if (!best || rank[classifyStripeSubscription(sub).planTier] > rank[classifyStripeSubscription(best).planTier]) {
      best = sub;
    }
  }
  return best;
}

async function stripeGet<T>(stripeKey: string, pathAndQuery: string): Promise<T | null> {
  const resp = await fetch(`https://api.stripe.com/v1/${pathAndQuery}`, {
    headers: { Authorization: `Bearer ${stripeKey}` },
    signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
  });
  if (!resp.ok) return null;
  return (await resp.json()) as T;
}

/**
 * Works out the user's plan from Stripe only. Firestore plan fields are never trusted because
 * the browser can write to that document.
 */
async function resolveAuthoritativeBilling(user: VerifiedFirebaseUser): Promise<{
  planTier: PlanTier;
  billingCycle: BillingCycle;
  subscriptionStatus: string;
  stripeCustomerId: string;
  stripeSubscriptionId: string;
}> {
  const free = {
    planTier: 'starter' as PlanTier,
    billingCycle: 'monthly' as BillingCycle,
    subscriptionStatus: 'free',
    stripeCustomerId: '',
    stripeSubscriptionId: '',
  };
  const stripeKey = process.env.STRIPE_SECRET_KEY;
  if (!stripeKey) return { ...free, subscriptionStatus: 'payments_not_configured' };

  const cached = lookupBillingRecord(user.uid);
  if (cached) {
    return {
      planTier: cached.planTier,
      billingCycle: cached.billingCycle,
      subscriptionStatus: cached.subscriptionStatus,
      stripeCustomerId: cached.stripeCustomerId,
      stripeSubscriptionId: cached.stripeSubscriptionId,
    };
  }

  try {
    // 1. Subscriptions created by our checkout carry the Firebase uid in metadata.
    const query = encodeURIComponent(`metadata['uid']:'${user.uid.replace(/'/g, '')}'`);
    const byUid = await stripeGet<{ data?: StripeSubscriptionLite[] }>(
      stripeKey,
      `subscriptions/search?query=${query}&limit=10`
    );
    let best = pickBestSubscription(byUid?.data || []);

    // 2. Fallback for older subscriptions: customers with the same verified email.
    if (!best && user.email && user.emailVerified) {
      const customers = await stripeGet<{ data?: Array<{ id: string }> }>(
        stripeKey,
        `customers?email=${encodeURIComponent(user.email)}&limit=3`
      );
      for (const cust of customers?.data || []) {
        const subs = await stripeGet<{ data?: StripeSubscriptionLite[] }>(
          stripeKey,
          `subscriptions?customer=${encodeURIComponent(cust.id)}&status=all&limit=10`
        );
        best = pickBestSubscription(subs?.data || []);
        if (best) break;
      }
    }

    const record: BillingEntitlementRecord = best
      ? (() => {
          const classified = classifyStripeSubscription(best);
          return {
            uid: user.uid,
            email: user.email,
            planTier: classified.planTier,
            billingCycle: classified.billingCycle,
            subscriptionStatus: classified.status,
            stripeCustomerId: String(best.customer || ''),
            stripeSubscriptionId: best.id,
            updatedAt: new Date().toISOString(),
          };
        })()
      : { uid: user.uid, email: user.email, ...free, updatedAt: new Date().toISOString() };
    saveBillingRecord(record);
    return {
      planTier: record.planTier,
      billingCycle: record.billingCycle,
      subscriptionStatus: record.subscriptionStatus,
      stripeCustomerId: record.stripeCustomerId,
      stripeSubscriptionId: record.stripeSubscriptionId,
    };
  } catch {
    // Stripe outage: fail closed to the free plan rather than trusting the browser.
    return free;
  }
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  const PORT = Number(process.env.PORT) || 3000;
  app.set('trust proxy', 1);

  // Stripe Webhook MUST receive raw Buffer BEFORE express.json()
  app.post(
    '/api/billing/webhook',
    express.raw({ type: 'application/json', limit: '2mb' }),
    async (req: Request, res: Response) => {
      const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
      const stripeKey = process.env.STRIPE_SECRET_KEY;
      const sigHeader = req.headers['stripe-signature'] as string | undefined;

      if (!webhookSecret) {
        res.status(503).json({ error: 'STRIPE_WEBHOOK_SECRET is not configured.' });
        return;
      }

      const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
      if (!verifyStripeWebhookSignature(rawBody, sigHeader, webhookSecret)) {
        res.status(400).json({ error: 'Invalid Stripe webhook signature.' });
        return;
      }

      try {
        const event = JSON.parse(rawBody.toString('utf-8')) as {
          id?: string;
          type?: string;
          data?: { object?: Record<string, unknown> };
        };
        const obj = event.data?.object || {};

        if (event.type === 'checkout.session.completed') {
          const metadata = (obj.metadata || {}) as {
            uid?: string;
            planTier?: string;
            billingCycle?: string;
          };
          const uid = String(obj.client_reference_id || metadata.uid || '');
          const email = String(obj.customer_email || '');
          const customerId = String(obj.customer || '');
          const subscriptionId = String(obj.subscription || '');
          const planTier: PlanTier =
            metadata.planTier === 'business'
              ? 'business'
              : metadata.planTier === 'solo_pro'
                ? 'solo_pro'
                : 'starter';
          const billingCycle: BillingCycle =
            metadata.billingCycle === 'annual' ? 'annual' : 'monthly';

          saveBillingRecord({
            uid,
            email,
            planTier,
            billingCycle,
            subscriptionStatus: 'active',
            stripeCustomerId: customerId,
            stripeSubscriptionId: subscriptionId,
            updatedAt: new Date().toISOString(),
          });
        } else if (
          event.type === 'customer.subscription.created' ||
          event.type === 'customer.subscription.updated' ||
          event.type === 'customer.subscription.deleted'
        ) {
          const sub = obj as {
            id?: string;
            customer?: string;
            status?: string;
            metadata?: { uid?: string; planTier?: string; billingCycle?: string };
            items?: {
              data?: Array<{
                price?: { unit_amount?: number; recurring?: { interval?: string } };
              }>;
            };
          };
          const customerId = String(sub.customer || '');
          const existing = lookupBillingRecord(sub.metadata?.uid || '', customerId);
          const classified =
            event.type === 'customer.subscription.deleted'
              ? { planTier: 'starter' as PlanTier, billingCycle: 'monthly' as BillingCycle, status: 'canceled' }
              : classifyStripeSubscription(sub);

          let email = existing?.email || '';
          if (!email && stripeKey && customerId) {
            try {
              const custResp = await fetch(
                `https://api.stripe.com/v1/customers/${encodeURIComponent(customerId)}`,
                { headers: { Authorization: `Bearer ${stripeKey}` } }
              );
              if (custResp.ok) {
                const custJson = (await custResp.json()) as { email?: string };
                email = custJson.email || '';
              }
            } catch {
              // ignore transient customer fetch error
            }
          }

          saveBillingRecord({
            uid: sub.metadata?.uid || existing?.uid || '',
            email,
            planTier: classified.planTier,
            billingCycle: classified.billingCycle,
            subscriptionStatus: classified.status,
            stripeCustomerId: customerId,
            stripeSubscriptionId: String(sub.id || ''),
            updatedAt: new Date().toISOString(),
          });
        }

        res.json({ received: true });
      } catch (err) {
        console.error('Stripe webhook handling error:', err);
        res.status(400).json({ error: 'Invalid webhook payload.' });
      }
    }
  );

  app.use(express.json({ limit: '12mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/billing/config', (_req, res) => {
    res.json({
      stripeConfigured: Boolean(process.env.STRIPE_SECRET_KEY),
      webhookConfigured: Boolean(process.env.STRIPE_WEBHOOK_SECRET),
    });
  });

  // Foreign currency conversion endpoint using ECB rates (Frankfurter)
  app.get('/api/fx-rate', async (req: Request, res: Response) => {
    const from = String(req.query.from || 'EUR').trim().toUpperCase();
    const to = String(req.query.to || 'USD').trim().toUpperCase();
    const rawDate = String(req.query.date || '').trim();
    const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : 'latest';

    if (!/^[A-Z]{3}$/.test(from) || !/^[A-Z]{3}$/.test(to)) {
      res.status(400).json({ error: 'Currency codes must be 3-letter ISO codes (e.g., EUR, USD).' });
      return;
    }

    if (from === to) {
      res.json({ from, to, date: safeDate, rate: 1, source: 'identity' });
      return;
    }

    const cacheKey = `${from}:${to}:${safeDate}`;
    const cached = fxRateCache.get(cacheKey);
    if (cached) {
      res.json({ from, to, date: cached.date, rate: cached.rate, source: 'frankfurter-cache' });
      return;
    }

    try {
      let fxResp = await fetch(
        `https://api.frankfurter.app/${encodeURIComponent(safeDate)}?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
        { signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS) }
      );
      if (!fxResp.ok && safeDate !== 'latest') {
        fxResp = await fetch(
          `https://api.frankfurter.app/latest?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
          { signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS) }
        );
      }
      if (!fxResp.ok) {
        res.status(502).json({ error: `Exchange rate unavailable for ${from} to ${to}.` });
        return;
      }
      const data = (await fxResp.json()) as { date?: string; rates?: Record<string, number> };
      const rate = data.rates?.[to];
      if (!Number.isFinite(rate) || !rate || rate <= 0) {
        res.status(404).json({ error: `No FX rate found for ${from} -> ${to}.` });
        return;
      }
      const rounded = Math.round(rate * 10000) / 10000;
      const resolvedDate = data.date || safeDate;
      fxRateCache.set(cacheKey, { rate: rounded, date: resolvedDate });
      res.json({ from, to, date: resolvedDate, rate: rounded, source: 'frankfurter-ecb' });
    } catch {
      res.status(502).json({ error: 'Unable to fetch foreign exchange rate right now.' });
    }
  });

  // Sync authoritative subscription & OCR usage between Stripe/webhook ledger and Firestore
  app.post('/api/billing/sync-status', async (req: Request, res: Response) => {
    try {
      const user = await verifyFirebaseBearerToken(req);
      const fsProfile = await readFirestoreUserProfile(user.uid, user.idToken);
      const billing = await resolveAuthoritativeBilling(user);
      const currentMonth = new Date().toISOString().slice(0, 7);

      const memUsage = serverMonthlyScanCounts.get(user.uid);
      const memCount = memUsage && memUsage.month === currentMonth ? memUsage.count : 0;
      const fsCount = fsProfile?.ocrUsageMonth === currentMonth ? fsProfile.ocrScansThisMonth : 0;
      const ocrScansThisMonth = Math.max(memCount, fsCount);

      res.json({
        synced: true,
        ...billing,
        ocrLimit: TIER_OCR_LIMITS[billing.planTier],
        ocrScansThisMonth,
        ocrUsageMonth: currentMonth,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unable to sync billing status.';
      res.status(401).json({ error: message });
    }
  });

  app.post('/api/billing/create-checkout-session', async (req: Request, res: Response) => {
    try {
      const user = await verifyFirebaseBearerToken(req);
      const stripeKey = process.env.STRIPE_SECRET_KEY;
      if (!stripeKey) {
        res.status(503).json({
          error:
            'Stripe checkout is not configured yet. Add STRIPE_SECRET_KEY in Settings > Secrets to enable live card payments.',
          stripeConfigured: false,
        });
        return;
      }

      const { planTier, billingCycle } = req.body as {
        planTier?: string;
        billingCycle?: string;
      };

      if (planTier !== 'solo_pro' && planTier !== 'business') {
        res.status(400).json({ error: 'Invalid paid plan tier selected.' });
        return;
      }
      const cycle: BillingCycle = billingCycle === 'annual' ? 'annual' : 'monthly';
      const spec = SERVER_PLAN_CATALOG[planTier][cycle];
      const baseUrl = getSafeBaseUrl(req);

      const params = new URLSearchParams();
      params.append('mode', 'subscription');
      params.append('client_reference_id', user.uid);
      if (user.email) {
        params.append('customer_email', user.email);
      }
      params.append('success_url', `${baseUrl}/?billing=success&session_id={CHECKOUT_SESSION_ID}`);
      params.append('cancel_url', `${baseUrl}/?billing=cancelled`);
      params.append('line_items[0][quantity]', '1');
      params.append('line_items[0][price_data][currency]', 'usd');
      params.append('line_items[0][price_data][unit_amount]', String(spec.amountCents));
      params.append('line_items[0][price_data][recurring][interval]', spec.interval);
      params.append('line_items[0][price_data][product_data][name]', spec.label);
      params.append(
        'line_items[0][price_data][product_data][description]',
        `Includes ${spec.ocrLimit} AI OCR receipt scans/month and Schedule C tax exports.`
      );
      params.append('metadata[uid]', user.uid);
      params.append('metadata[planTier]', planTier);
      params.append('metadata[billingCycle]', cycle);
      params.append('subscription_data[metadata][uid]', user.uid);
      params.append('subscription_data[metadata][planTier]', planTier);
      params.append('subscription_data[metadata][billingCycle]', cycle);

      const stripeResp = await fetch('https://api.stripe.com/v1/checkout/sessions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${stripeKey}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: params.toString(),
      });

      const stripeData = (await stripeResp.json()) as {
        url?: string;
        id?: string;
        error?: { message?: string };
      };

      if (!stripeResp.ok || !stripeData.url) {
        res.status(502).json({
          error: stripeData.error?.message || 'Unable to start Stripe checkout session.',
        });
        return;
      }

      res.json({ url: stripeData.url, sessionId: stripeData.id });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Authentication required for billing.';
      res.status(401).json({ error: message });
    }
  });

  app.post('/api/billing/verify-session', async (req: Request, res: Response) => {
    try {
      const user = await verifyFirebaseBearerToken(req);
      const stripeKey = process.env.STRIPE_SECRET_KEY;
      if (!stripeKey) {
        res.status(503).json({ error: 'Stripe billing is not configured on the server.' });
        return;
      }

      const { sessionId } = req.body as { sessionId?: string };
      if (!sessionId || typeof sessionId !== 'string' || !/^cs_[a-zA-Z0-9_]+$/.test(sessionId)) {
        res.status(400).json({ error: 'Invalid Stripe session identifier.' });
        return;
      }

      const stripeResp = await fetch(
        `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`,
        {
          headers: {
            Authorization: `Bearer ${stripeKey}`,
          },
        }
      );

      const session = (await stripeResp.json()) as {
        payment_status?: string;
        client_reference_id?: string;
        customer?: string;
        subscription?: string;
        metadata?: { uid?: string; planTier?: string; billingCycle?: string };
        error?: { message?: string };
      };

      if (!stripeResp.ok) {
        res.status(502).json({ error: session.error?.message || 'Failed to verify payment.' });
        return;
      }

      const ownerMatches =
        session.client_reference_id === user.uid || session.metadata?.uid === user.uid;
      if (!ownerMatches) {
        res.status(403).json({ error: 'Payment session belongs to a different account.' });
        return;
      }

      if (session.payment_status !== 'paid' && session.payment_status !== 'no_payment_required') {
        res.status(402).json({ error: 'Payment has not completed yet.' });
        return;
      }

      const planTier: PaidPlanTier =
        session.metadata?.planTier === 'business' ? 'business' : 'solo_pro';
      const billingCycle: BillingCycle =
        session.metadata?.billingCycle === 'annual' ? 'annual' : 'monthly';
      const stripeCustomerId = String(session.customer || '');
      const stripeSubscriptionId = String(session.subscription || '');

      saveBillingRecord({
        uid: user.uid,
        email: user.email,
        planTier,
        billingCycle,
        subscriptionStatus: 'active',
        stripeCustomerId,
        stripeSubscriptionId,
        updatedAt: new Date().toISOString(),
      });

      res.json({
        verified: true,
        planTier,
        billingCycle,
        subscriptionStatus: 'active',
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unable to verify checkout session.';
      res.status(401).json({ error: message });
    }
  });

  app.post('/api/scan-receipt', async (req: Request, res: Response) => {
    const requestStart = Date.now();
    // The AI gets a hard deadline so the whole scan answers well inside the 30-second promise.
    const aiDeadline = requestStart + OCR_TOTAL_BUDGET_MS;
    const timings: Record<string, number> = {};
    let ocrModelUsed = '';
    const sendTimings = () => {
      timings.total = Date.now() - requestStart;
      const parts = Object.entries(timings).map(([name, ms]) => `${name};dur=${ms}`);
      if (ocrModelUsed) parts.push(`model;desc="${ocrModelUsed}"`);
      res.setHeader('Server-Timing', parts.join(', '));
      const steps = Object.entries(timings)
        .filter(([name]) => name !== 'total')
        .map(([name, ms]) => `${name} ${ms}ms`)
        .join(', ');
      console.log(`[scan] ${timings.total}ms total${steps ? ` (${steps})` : ''}${ocrModelUsed ? ` via ${ocrModelUsed}` : ''}`);
    };

    try {
      const user = await verifyFirebaseBearerToken(req);
      timings.auth = Date.now() - requestStart;

      const { imageBase64, mimeType } = req.body as {
        imageBase64?: string;
        mimeType?: string;
      };

      // Cheap checks first, so a bad upload never waits on Firestore or Stripe.
      if (!imageBase64 || typeof imageBase64 !== 'string') {
        res.status(400).json({ error: 'Receipt image data is required.' });
        return;
      }

      const normalizedMime = (mimeType || 'image/jpeg').toLowerCase();
      if (!ALLOWED_MIME_TYPES.has(normalizedMime)) {
        res.status(400).json({ error: `Unsupported file type: ${normalizedMime}` });
        return;
      }

      const cleanBase64 = imageBase64.includes(',')
        ? imageBase64.split(',')[1]
        : imageBase64;

      if (!cleanBase64 || cleanBase64.length > 14_000_000) {
        res.status(400).json({ error: 'Receipt file exceeds the maximum supported size (10MB).' });
        return;
      }

      // The scan count and the plan don't depend on each other, so look them up side by side.
      const lookupsStart = Date.now();
      const [fsProfile, billing] = await Promise.all([
        readFirestoreUserProfile(user.uid, user.idToken),
        resolveAuthoritativeBilling(user),
      ]);
      timings.lookups = Date.now() - lookupsStart;
      const monthlyLimit = TIER_OCR_LIMITS[billing.planTier];
      const currentMonth = new Date().toISOString().slice(0, 7);

      const memUsage = serverMonthlyScanCounts.get(user.uid);
      const memCount = memUsage && memUsage.month === currentMonth ? memUsage.count : 0;
      const fsCount = fsProfile?.ocrUsageMonth === currentMonth ? fsProfile.ocrScansThisMonth : 0;
      const effectiveCount = Math.max(memCount, fsCount);

      if (effectiveCount >= monthlyLimit) {
        sendTimings();
        res.status(402).json({
          error: `Monthly OCR limit reached (${monthlyLimit} scans on ${billing.planTier.replace('_', ' ')}). Upgrade your plan for more AI scans or add the receipt manually.`,
          quotaExceeded: true,
        });
        return;
      }

      const todayIso = new Date().toISOString().slice(0, 10);
      const aiStart = Date.now();
      const { parsed, model } = await extractReceiptWithAi(getGeminiClient(), {
        data: cleanBase64,
        mimeType: normalizedMime === 'image/jpg' ? 'image/jpeg' : normalizedMime,
        todayIso,
        deadline: aiDeadline,
      });
      timings.ai = Date.now() - aiStart;
      ocrModelUsed = model;

      const validCategory = (ALLOWED_CATEGORIES as readonly string[]).includes(parsed.category)
        ? parsed.category
        : 'Other Business Expense';

      const dateMatch = typeof parsed.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date)
        ? parsed.date
        : todayIso;

      const amount = Number.isFinite(Number(parsed.amount)) && Number(parsed.amount) >= 0
        ? Math.round(Number(parsed.amount) * 100) / 100
        : 0;

      const taxAmount = Number.isFinite(Number(parsed.taxAmount)) && Number(parsed.taxAmount) >= 0
        ? Math.round(Number(parsed.taxAmount) * 100) / 100
        : 0;

      const tipAmount = Number.isFinite(Number(parsed.tipAmount)) && Number(parsed.tipAmount) >= 0
        ? Math.round(Number(parsed.tipAmount) * 100) / 100
        : 0;

      const rawPct = Number.isFinite(Number(parsed.deductiblePercent))
        ? Math.max(0, Math.min(100, Math.round(Number(parsed.deductiblePercent))))
        : validCategory === 'Entertainment'
          ? 0
          : validCategory === 'Business Meals'
            ? 50
            : 100;

      const deductiblePercent =
        validCategory === 'Entertainment' ? 0 : rawPct;

      const confidence = ['high', 'medium', 'low'].includes(parsed.confidence)
        ? parsed.confidence
        : 'medium';

      // Authoritatively increment scan count in both server cache and Firestore
      const nextCount = effectiveCount + 1;
      serverMonthlyScanCounts.set(user.uid, { month: currentMonth, count: nextCount });
      // Firestore rules only let this counter go up within a month, so the browser can't reset it.
      const saveStart = Date.now();
      await writeFirestoreUserFields(user.uid, user.idToken, {
        ocrScansThisMonth: nextCount,
        ocrUsageMonth: currentMonth,
      });
      timings.save = Date.now() - saveStart;

      sendTimings();
      res.json({
        vendor: String(parsed.vendor || '').trim().slice(0, 140),
        date: dateMatch,
        amount,
        taxAmount,
        tipAmount,
        tipIncludedInTotal: parsed.tipIncludedInTotal !== false,
        currency: String(parsed.currency || 'USD').trim().toUpperCase().slice(0, 10) || 'USD',
        category: validCategory,
        deductiblePercent,
        paymentMethod: String(parsed.paymentMethod || '').trim().slice(0, 50),
        receiptNumber: String(parsed.receiptNumber || '').trim().slice(0, 60),
        businessPurpose: String(parsed.businessPurpose || '').trim().slice(0, 300),
        mealAttendees: String(parsed.mealAttendees || '').trim().slice(0, 240),
        contractorName: String(parsed.contractorName || '').trim().slice(0, 140),
        lineItemsSummary: String(parsed.lineItemsSummary || '').trim().slice(0, 400),
        notes: String(parsed.notes || '').trim().slice(0, 500),
        confidence,
        ocrScansThisMonth: nextCount,
        ocrUsageMonth: currentMonth,
        planTier: billing.planTier,
        scanModel: model,
        scanMs: Date.now() - requestStart,
      });
    } catch (err: unknown) {
      console.error('Receipt OCR scan failed:', err);
      if (!res.headersSent) sendTimings();
      if (err instanceof OcrUnavailableError) {
        // The AI couldn't answer in time. The phone keeps the photo and asks for the details.
        res.status(504).json({ error: 'The scan took too long. Your photo is saved, so add the details yourself.' });
        return;
      }
      const message = err instanceof Error ? err.message : 'Receipt OCR scan failed.';
      const status =
        message.includes('Bearer') || message.includes('token') || message.includes('Session')
          ? 401
          : 500;
      res.status(status).json({ error: message });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        watch: null,
        allowedHosts: true,
        ws: {
          server: httpServer,
        },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          const base = path.basename(filePath);
          if (
            base === 'sw.js' ||
            base === 'registerSW.js' ||
            base === 'manifest.webmanifest' ||
            base === 'index.html'
          ) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`KepThat server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
