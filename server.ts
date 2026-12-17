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
const FIREBASE_PROJECT_ID = fs.existsSync(firebaseConfigPath)
  ? (JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf-8')) as { projectId?: string }).projectId || ''
  : '';

const ALLOWED_CATEGORIES = [
  'Office Supplies',
  'Software & Cloud',
  'Travel & Lodging',
  'Meals & Entertainment',
  'Equipment & Hardware',
  'Professional Services',
  'Marketing & Advertising',
  'Utilities & Internet',
  'Vehicle & Mileage',
  'Education & Training',
  'Other Business Expense',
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
type BillingCycle = 'monthly' | 'annual';

const SERVER_PLAN_CATALOG: Record<
  PaidPlanTier,
  Record<BillingCycle, { amountCents: number; interval: 'month' | 'year'; label: string; ocrLimit: number }>
> = {
  solo_pro: {
    monthly: {
      amountCents: 799,
      interval: 'month',
      label: 'Kepthat Solo Pro (Monthly)',
      ocrLimit: 250,
    },
    annual: {
      amountCents: 7788,
      interval: 'year',
      label: 'Kepthat Solo Pro (Annual)',
      ocrLimit: 250,
    },
  },
  business: {
    monthly: {
      amountCents: 1999,
      interval: 'month',
      label: 'Kepthat Business & CPA (Monthly)',
      ocrLimit: 1000,
    },
    annual: {
      amountCents: 19188,
      interval: 'year',
      label: 'Kepthat Business & CPA (Annual)',
      ocrLimit: 1000,
    },
  },
};

const TIER_OCR_LIMITS: Record<'starter' | PaidPlanTier, number> = {
  starter: 12,
  solo_pro: 250,
  business: 1000,
};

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
    iat?: number;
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
  };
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

// Per-UID in-memory monthly scan counter and verified paid tier cache
const serverMonthlyScanCounts = new Map<string, { month: string; count: number }>();
const serverVerifiedPlans = new Map<string, 'starter' | PaidPlanTier>();

async function resolveAuthoritativeTier(
  user: VerifiedFirebaseUser,
  requestedTier?: 'starter' | PaidPlanTier
): Promise<'starter' | PaidPlanTier> {
  const stripeKey = process.env.STRIPE_SECRET_KEY;
  if (!stripeKey) {
    // Sandbox preview mode before Stripe secret is configured
    return requestedTier === 'business' || requestedTier === 'solo_pro' ? requestedTier : 'starter';
  }
  const cached = serverVerifiedPlans.get(user.uid);
  if (cached) return cached;

  if (!user.email) return 'starter';
  try {
    const custResp = await fetch(
      `https://api.stripe.com/v1/customers?email=${encodeURIComponent(user.email)}&limit=3`,
      { headers: { Authorization: `Bearer ${stripeKey}` } }
    );
    if (!custResp.ok) return 'starter';
    const custData = (await custResp.json()) as { data?: Array<{ id: string }> };
    for (const cust of custData.data || []) {
      const subResp = await fetch(
        `https://api.stripe.com/v1/subscriptions?customer=${encodeURIComponent(cust.id)}&status=active&limit=5`,
        { headers: { Authorization: `Bearer ${stripeKey}` } }
      );
      if (!subResp.ok) continue;
      const subData = (await subResp.json()) as {
        data?: Array<{ items?: { data?: Array<{ price?: { unit_amount?: number } }> } }>;
      };
      for (const sub of subData.data || []) {
        const unitAmount = sub.items?.data?.[0]?.price?.unit_amount ?? 0;
        if (unitAmount >= 1999) {
          serverVerifiedPlans.set(user.uid, 'business');
          return 'business';
        }
        if (unitAmount >= 799) {
          serverVerifiedPlans.set(user.uid, 'solo_pro');
          return 'solo_pro';
        }
      }
    }
  } catch {
    // Default safely to starter on transient lookup failure
  }
  return 'starter';
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  const PORT = Number(process.env.PORT) || 3000;
  app.set('trust proxy', 1);

  app.use(express.json({ limit: '12mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/billing/config', (_req, res) => {
    res.json({
      stripeConfigured: Boolean(process.env.STRIPE_SECRET_KEY),
    });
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
        `Includes ${spec.ocrLimit} AI OCR receipt scans/month and full Schedule C tax exports.`
      );
      params.append('metadata[uid]', user.uid);
      params.append('metadata[planTier]', planTier);
      params.append('metadata[billingCycle]', cycle);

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

      const planTier =
        session.metadata?.planTier === 'business'
          ? 'business'
          : session.metadata?.planTier === 'solo_pro'
            ? 'solo_pro'
            : 'solo_pro';
      const billingCycle: BillingCycle =
        session.metadata?.billingCycle === 'annual' ? 'annual' : 'monthly';

      serverVerifiedPlans.set(user.uid, planTier);
      res.json({ verified: true, planTier, billingCycle });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unable to verify checkout session.';
      res.status(401).json({ error: message });
    }
  });

  app.post('/api/scan-receipt', async (req: Request, res: Response) => {
    try {
      const user = await verifyFirebaseBearerToken(req);

      const { imageBase64, mimeType, planTier, clientMonthlyCount } = req.body as {
        imageBase64?: string;
        mimeType?: string;
        planTier?: 'starter' | PaidPlanTier;
        clientMonthlyCount?: number;
      };

      const activeTier = await resolveAuthoritativeTier(user, planTier);
      const monthlyLimit = TIER_OCR_LIMITS[activeTier];
      const currentMonth = new Date().toISOString().slice(0, 7);
      const serverUsage = serverMonthlyScanCounts.get(user.uid);
      const serverCount = serverUsage && serverUsage.month === currentMonth ? serverUsage.count : 0;
      const effectiveCount = Math.max(
        serverCount,
        Number.isFinite(Number(clientMonthlyCount)) ? Number(clientMonthlyCount) : 0
      );

      if (effectiveCount >= monthlyLimit) {
        res.status(402).json({
          error: `Monthly OCR limit reached (${monthlyLimit} scans on ${activeTier.replace('_', ' ')}). Upgrade your plan for more AI scans or add the receipt manually.`,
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

      // Strip data URL prefix if present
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
              text: `Analyze this receipt or invoice image and extract structured accounting data for tax deduction tracking.
Today's date is ${todayIso}.
Rules:
- Extract the exact merchant/vendor name cleanly (e.g., "Staples", "Delta Air Lines", "Amazon Web Services").
- Extract the transaction date in YYYY-MM-DD format. If year is missing or ambiguous, infer the most likely recent year based on ${todayIso}.
- Extract the final total amount paid (positive number) and any sales tax / VAT amount (0 if not separately shown).
- Pick the single best matching category from this exact list: ${ALLOWED_CATEGORIES.join(', ')}.
- Suggest deductiblePercent (typically 50 for Meals & Entertainment, 100 for standard business expenses like Software & Cloud, Office Supplies, Travel & Lodging, Equipment & Hardware, Professional Services, etc.).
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
              vendor: {
                type: Type.STRING,
                description: 'Clean merchant or vendor name.',
              },
              date: {
                type: Type.STRING,
                description: 'Transaction date in YYYY-MM-DD format.',
              },
              amount: {
                type: Type.NUMBER,
                description: 'Total amount paid on the receipt.',
              },
              taxAmount: {
                type: Type.NUMBER,
                description: 'Tax amount included on the receipt, or 0 if not listed.',
              },
              currency: {
                type: Type.STRING,
                description: 'Three-letter ISO currency code such as USD, EUR, GBP, CAD.',
              },
              category: {
                type: Type.STRING,
                description: 'Best matching tax category from the allowed list.',
              },
              deductiblePercent: {
                type: Type.INTEGER,
                description: 'Recommended tax deductible percentage from 0 to 100.',
              },
              paymentMethod: {
                type: Type.STRING,
                description: 'Payment method or last 4 digits if visible, otherwise empty string.',
              },
              receiptNumber: {
                type: Type.STRING,
                description: 'Invoice or receipt reference number if visible, otherwise empty string.',
              },
              lineItemsSummary: {
                type: Type.STRING,
                description: 'Concise summary of items or services on the receipt.',
              },
              notes: {
                type: Type.STRING,
                description: 'Short suggested tax deduction memo.',
              },
              confidence: {
                type: Type.STRING,
                description: 'Extraction confidence: high, medium, or low.',
              },
            },
            required: [
              'vendor',
              'date',
              'amount',
              'taxAmount',
              'currency',
              'category',
              'deductiblePercent',
              'paymentMethod',
              'receiptNumber',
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

      // Sanitize & normalize output to guarantee schema compliance
      const validCategory = ALLOWED_CATEGORIES.includes(parsed.category)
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

      const deductiblePercent = Number.isFinite(Number(parsed.deductiblePercent))
        ? Math.max(0, Math.min(100, Math.round(Number(parsed.deductiblePercent))))
        : validCategory === 'Meals & Entertainment'
          ? 50
          : 100;

      const confidence = ['high', 'medium', 'low'].includes(parsed.confidence)
        ? parsed.confidence
        : 'medium';

      serverMonthlyScanCounts.set(user.uid, {
        month: currentMonth,
        count: serverCount + 1,
      });

      res.json({
        vendor: String(parsed.vendor || 'Unknown Vendor').slice(0, 140),
        date: dateMatch,
        amount,
        taxAmount,
        currency: String(parsed.currency || 'USD').toUpperCase().slice(0, 10),
        category: validCategory,
        deductiblePercent,
        paymentMethod: String(parsed.paymentMethod || '').slice(0, 50),
        receiptNumber: String(parsed.receiptNumber || '').slice(0, 60),
        lineItemsSummary: String(parsed.lineItemsSummary || '').slice(0, 400),
        notes: String(parsed.notes || '').slice(0, 500),
        confidence,
      });
    } catch (err: unknown) {
      console.error('Receipt OCR error:', err);
      const message = err instanceof Error ? err.message : 'Failed to scan receipt.';
      if (message.includes('Authorization Bearer') || message.includes('token')) {
        res.status(401).json({ error: message });
        return;
      }
      if (message.includes('API_KEY_INVALID') || message.includes('PERMISSION_DENIED')) {
        res.status(403).json({
          error: 'Gemini API key is missing or invalid. Please check Settings > Secrets.',
        });
        return;
      }
      if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
        res.status(429).json({
          error: 'OCR quota temporarily exceeded. Please wait a moment and try again.',
        });
        return;
      }
      res.status(500).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        watch: null,
        ws: { server: httpServer },
        allowedHosts: true,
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
    console.log(`Kepthat server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
