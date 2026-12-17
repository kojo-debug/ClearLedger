import 'dotenv/config';
import crypto from 'crypto';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';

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

// Durable Stripe webhook billing ledger so webhook events survive restarts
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

const DATA_DIR = path.resolve(__dirname, '.data');
const BILLING_STATE_FILE = path.join(DATA_DIR, 'stripe-billing-state.json');

function loadBillingStore(): Record<string, BillingEntitlementRecord> {
  try {
    if (!fs.existsSync(BILLING_STATE_FILE)) return {};
    const parsed = JSON.parse(fs.readFileSync(BILLING_STATE_FILE, 'utf-8')) as Record<
      string,
      BillingEntitlementRecord
    >;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveBillingRecord(record: BillingEntitlementRecord) {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const store = loadBillingStore();
    if (record.uid) store[`uid:${record.uid}`] = record;
    if (record.stripeCustomerId) store[`cust:${record.stripeCustomerId}`] = record;
    if (record.email) store[`email:${record.email.toLowerCase()}`] = record;
    fs.writeFileSync(BILLING_STATE_FILE, JSON.stringify(store, null, 2), 'utf-8');
  } catch (err) {
    console.warn('Could not persist billing ledger file:', err);
  }
}

function lookupBillingRecord(
  uid: string,
  email?: string,
  customerId?: string
): BillingEntitlementRecord | null {
  const store = loadBillingStore();
  if (uid && store[`uid:${uid}`]) return store[`uid:${uid}`];
  if (customerId && store[`cust:${customerId}`]) return store[`cust:${customerId}`];
  if (email && store[`email:${email.toLowerCase()}`]) return store[`email:${email.toLowerCase()}`];
  return null;
}

// Cached Google public X.509 certificates for Firebase Auth JWT verification
let cachedCerts: Record<string, string> = {};
let certsExpiresAt = 0;

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  if (Date.now() < certsExpiresAt && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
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
    planTier: PlanTier;
    billingCycle: BillingCycle;
    ocrScansThisMonth: number;
    ocrUsageMonth: string;
    stripeCustomerId: string;
    stripeSubscriptionId: string;
    subscriptionStatus: string;
  }>
): Promise<boolean> {
  if (!FIREBASE_PROJECT_ID) return false;
  const fsFields: Record<string, FirestoreValue> = {};
  const fieldPaths: string[] = [];

  if (updates.planTier !== undefined) {
    fsFields.planTier = { stringValue: updates.planTier };
    fieldPaths.push('planTier');
  }
  if (updates.billingCycle !== undefined) {
    fsFields.billingCycle = { stringValue: updates.billingCycle };
    fieldPaths.push('billingCycle');
  }
  if (updates.ocrScansThisMonth !== undefined) {
    fsFields.ocrScansThisMonth = { integerValue: String(Math.max(0, Math.round(updates.ocrScansThisMonth))) };
    fieldPaths.push('ocrScansThisMonth');
  }
  if (updates.ocrUsageMonth !== undefined) {
    fsFields.ocrUsageMonth = { stringValue: updates.ocrUsageMonth };
    fieldPaths.push('ocrUsageMonth');
  }
  if (updates.stripeCustomerId !== undefined) {
    fsFields.stripeCustomerId = { stringValue: updates.stripeCustomerId.slice(0, 128) };
    fieldPaths.push('stripeCustomerId');
  }
  if (updates.stripeSubscriptionId !== undefined) {
    fsFields.stripeSubscriptionId = { stringValue: updates.stripeSubscriptionId.slice(0, 128) };
    fieldPaths.push('stripeSubscriptionId');
  }
  if (updates.subscriptionStatus !== undefined) {
    fsFields.subscriptionStatus = { stringValue: updates.subscriptionStatus.slice(0, 32) };
    fieldPaths.push('subscriptionStatus');
  }

  if (fieldPaths.length === 0) return true;

  try {
    const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(FIREBASE_PROJECT_ID)}/databases/${encodeURIComponent(FIREBASE_DATABASE_ID)}/documents:commit`;
    const docName = `projects/${FIREBASE_PROJECT_ID}/databases/${FIREBASE_DATABASE_ID}/documents/users/${uid}`;
    const resp = await fetch(commitUrl, {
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

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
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

async function resolveAuthoritativeBilling(
  user: VerifiedFirebaseUser,
  fsProfile: FirestoreProfileSnapshot | null,
  requestedTier?: PlanTier
): Promise<{
  planTier: PlanTier;
  billingCycle: BillingCycle;
  subscriptionStatus: string;
  stripeCustomerId: string;
  stripeSubscriptionId: string;
}> {
  const stripeKey = process.env.STRIPE_SECRET_KEY;
  if (!stripeKey) {
    const tier =
      fsProfile?.planTier && fsProfile.planTier !== 'starter'
        ? fsProfile.planTier
        : requestedTier === 'business' || requestedTier === 'solo_pro'
          ? requestedTier
          : 'starter';
    return {
      planTier: tier,
      billingCycle: fsProfile?.billingCycle || 'monthly',
      subscriptionStatus: 'sandbox',
      stripeCustomerId: fsProfile?.stripeCustomerId || '',
      stripeSubscriptionId: fsProfile?.stripeSubscriptionId || '',
    };
  }

  // 1. Check webhook-persisted entitlement first
  const webhookRec = lookupBillingRecord(user.uid, user.email, fsProfile?.stripeCustomerId);
  if (webhookRec) {
    return {
      planTier: webhookRec.planTier,
      billingCycle: webhookRec.billingCycle,
      subscriptionStatus: webhookRec.subscriptionStatus,
      stripeCustomerId: webhookRec.stripeCustomerId,
      stripeSubscriptionId: webhookRec.stripeSubscriptionId,
    };
  }

  // 2. Query Stripe Subscriptions API if customer exists by email
  if (user.email) {
    try {
      const custResp = await fetch(
        `https://api.stripe.com/v1/customers?email=${encodeURIComponent(user.email)}&limit=3`,
        { headers: { Authorization: `Bearer ${stripeKey}` } }
      );
      if (custResp.ok) {
        const custData = (await custResp.json()) as { data?: Array<{ id: string }> };
        for (const cust of custData.data || []) {
          const subResp = await fetch(
            `https://api.stripe.com/v1/subscriptions?customer=${encodeURIComponent(cust.id)}&limit=5`,
            { headers: { Authorization: `Bearer ${stripeKey}` } }
          );
          if (!subResp.ok) continue;
          const subData = (await subResp.json()) as {
            data?: Array<{
              id: string;
              status?: string;
              metadata?: { planTier?: string; billingCycle?: string };
              items?: {
                data?: Array<{
                  price?: { unit_amount?: number; recurring?: { interval?: string } };
                }>;
              };
            }>;
          };
          for (const sub of subData.data || []) {
            const classified = classifyStripeSubscription(sub);
            if (classified.planTier !== 'starter') {
              saveBillingRecord({
                uid: user.uid,
                email: user.email,
                planTier: classified.planTier,
                billingCycle: classified.billingCycle,
                subscriptionStatus: classified.status,
                stripeCustomerId: cust.id,
                stripeSubscriptionId: sub.id,
                updatedAt: new Date().toISOString(),
              });
              return {
                planTier: classified.planTier,
                billingCycle: classified.billingCycle,
                subscriptionStatus: classified.status,
                stripeCustomerId: cust.id,
                stripeSubscriptionId: sub.id,
              };
            }
          }
        }
      }
    } catch {
      // Fall back to Firestore stored state or starter on transient Stripe API outage
    }
  }

  return {
    planTier: fsProfile?.planTier || 'starter',
    billingCycle: fsProfile?.billingCycle || 'monthly',
    subscriptionStatus: fsProfile?.subscriptionStatus || 'free',
    stripeCustomerId: fsProfile?.stripeCustomerId || '',
    stripeSubscriptionId: fsProfile?.stripeSubscriptionId || '',
  };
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
          const existing = lookupBillingRecord(sub.metadata?.uid || '', '', customerId);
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
        `https://api.frankfurter.app/${encodeURIComponent(safeDate)}?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`
      );
      if (!fxResp.ok && safeDate !== 'latest') {
        fxResp = await fetch(
          `https://api.frankfurter.app/latest?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`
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
      const billing = await resolveAuthoritativeBilling(user, fsProfile);
      const currentMonth = new Date().toISOString().slice(0, 7);

      const memUsage = serverMonthlyScanCounts.get(user.uid);
      const memCount = memUsage && memUsage.month === currentMonth ? memUsage.count : 0;
      const fsCount = fsProfile?.ocrUsageMonth === currentMonth ? fsProfile.ocrScansThisMonth : 0;
      const ocrScansThisMonth = Math.max(memCount, fsCount);

      if (fsProfile) {
        const needsPlanUpdate =
          fsProfile.planTier !== billing.planTier ||
          fsProfile.billingCycle !== billing.billingCycle ||
          fsProfile.subscriptionStatus !== billing.subscriptionStatus;

        if (needsPlanUpdate) {
          await writeFirestoreUserFields(user.uid, user.idToken, {
            planTier: billing.planTier,
            billingCycle: billing.billingCycle,
            stripeCustomerId: billing.stripeCustomerId,
            stripeSubscriptionId: billing.stripeSubscriptionId,
            subscriptionStatus: billing.subscriptionStatus,
          });
        }
      }

      res.json({
        ...billing,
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

      await writeFirestoreUserFields(user.uid, user.idToken, {
        planTier,
        billingCycle,
        stripeCustomerId,
        stripeSubscriptionId,
        subscriptionStatus: 'active',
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
    try {
      const user = await verifyFirebaseBearerToken(req);

      const { imageBase64, mimeType, planTier } = req.body as {
        imageBase64?: string;
        mimeType?: string;
        planTier?: PlanTier;
      };

      const fsProfile = await readFirestoreUserProfile(user.uid, user.idToken);
      const billing = await resolveAuthoritativeBilling(user, fsProfile, planTier);
      const monthlyLimit = TIER_OCR_LIMITS[billing.planTier];
      const currentMonth = new Date().toISOString().slice(0, 7);

      const memUsage = serverMonthlyScanCounts.get(user.uid);
      const memCount = memUsage && memUsage.month === currentMonth ? memUsage.count : 0;
      const fsCount = fsProfile?.ocrUsageMonth === currentMonth ? fsProfile.ocrScansThisMonth : 0;
      const effectiveCount = Math.max(memCount, fsCount);

      if (effectiveCount >= monthlyLimit) {
        res.status(402).json({
          error: `Monthly OCR limit reached (${monthlyLimit} scans on ${billing.planTier.replace('_', ' ')}). Upgrade your plan for more AI scans or add the receipt manually.`,
          quotaExceeded: true,
        });
        return;
      }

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

      const ai = getGeminiClient();
      const todayIso = new Date().toISOString().slice(0, 10);

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: normalizedMime === 'image/jpg' ? 'image/jpeg' : normalizedMime,
                data: cleanBase64,
              },
            },
            {
              text: `Analyze this receipt or invoice image and extract structured accounting data for IRS Schedule C tax record-keeping.
Today's date is ${todayIso}.
Rules:
- Extract the exact merchant/vendor name cleanly (e.g., "Staples", "Delta Air Lines", "Amazon Web Services").
- Extract the transaction date in YYYY-MM-DD format. If year is missing or ambiguous, infer the most likely recent year based on ${todayIso}.
- Extract the final total amount paid (positive number), any sales tax / VAT amount (0 if not shown), and any gratuity/tip amount (0 if not shown).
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
- Assess extraction confidence as high, medium, or low based on image clarity and readability.`,
            },
          ],
        },
        config: {
          systemInstruction:
            'You are a meticulous bookkeeping OCR extraction engine. Always return valid JSON matching the schema.',
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.LOW,
          },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              vendor: { type: Type.STRING, description: 'Clean merchant or vendor name.' },
              date: { type: Type.STRING, description: 'Transaction date in YYYY-MM-DD format.' },
              amount: { type: Type.NUMBER, description: 'Total amount paid on the receipt.' },
              taxAmount: { type: Type.NUMBER, description: 'Tax amount included, or 0 if not listed.' },
              tipAmount: { type: Type.NUMBER, description: 'Tip or gratuity amount included, or 0 if not listed.' },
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
          },
        },
      });

      const rawText = response.text?.trim();
      if (!rawText) {
        res.status(502).json({ error: 'OCR service returned an empty response.' });
        return;
      }

      const parsed = JSON.parse(rawText);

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
      await writeFirestoreUserFields(user.uid, user.idToken, {
        ocrScansThisMonth: nextCount,
        ocrUsageMonth: currentMonth,
        planTier: billing.planTier,
        billingCycle: billing.billingCycle,
      });

      res.json({
        vendor: String(parsed.vendor || '').trim().slice(0, 140),
        date: dateMatch,
        amount,
        taxAmount,
        tipAmount,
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
      });
    } catch (err: unknown) {
      console.error('Receipt OCR scan failed:', err);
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
