import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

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

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '12mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/scan-receipt', async (req, res) => {
    try {
      const { imageBase64, mimeType } = req.body as {
        imageBase64?: string;
        mimeType?: string;
      };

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
      server: { middlewareMode: true },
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

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ClearLedger server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
