export const TAX_CATEGORIES = [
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

export type TaxCategory = (typeof TAX_CATEGORIES)[number];

export type ReceiptStatus = 'verified' | 'needs_review' | 'non_deductible';
export type OcrConfidence = 'high' | 'medium' | 'low' | 'manual';

export interface CategoryMeta {
  name: TaxCategory;
  taxLineCode: string;
  defaultDeductiblePercent: number;
  guidance: string;
}

export const CATEGORY_META: Record<TaxCategory, CategoryMeta> = {
  'Office Supplies': {
    name: 'Office Supplies',
    taxLineCode: 'Schedule C · Line 18',
    defaultDeductiblePercent: 100,
    guidance: 'Stationery, postage, shipping materials, and workspace consumables.',
  },
  'Software & Cloud': {
    name: 'Software & Cloud',
    taxLineCode: 'Schedule C · Line 18 / 27a',
    defaultDeductiblePercent: 100,
    guidance: 'Monthly SaaS tools, hosting plans, domains, and business apps.',
  },
  'Travel & Lodging': {
    name: 'Travel & Lodging',
    taxLineCode: 'Schedule C · Line 24a',
    defaultDeductiblePercent: 100,
    guidance: 'Flights, train tickets, hotels, and business transit fares.',
  },
  'Meals & Entertainment': {
    name: 'Meals & Entertainment',
    taxLineCode: 'Schedule C · Line 24b',
    defaultDeductiblePercent: 50,
    guidance: 'Client or travel business meals (generally 50% deductible).',
  },
  'Equipment & Hardware': {
    name: 'Equipment & Hardware',
    taxLineCode: 'Schedule C · Line 13 / 22',
    defaultDeductiblePercent: 100,
    guidance: 'Computers, displays, peripherals, and work equipment.',
  },
  'Professional Services': {
    name: 'Professional Services',
    taxLineCode: 'Schedule C · Line 17',
    defaultDeductiblePercent: 100,
    guidance: 'Bookkeeping, legal counsel, contractors, and advisory fees.',
  },
  'Marketing & Advertising': {
    name: 'Marketing & Advertising',
    taxLineCode: 'Schedule C · Line 8',
    defaultDeductiblePercent: 100,
    guidance: 'Online ad spend, print collateral, and promotional outreach.',
  },
  'Utilities & Internet': {
    name: 'Utilities & Internet',
    taxLineCode: 'Schedule C · Line 25',
    defaultDeductiblePercent: 100,
    guidance: 'Business internet service, phone lines, and office power.',
  },
  'Vehicle & Mileage': {
    name: 'Vehicle & Mileage',
    taxLineCode: 'Schedule C · Line 9',
    defaultDeductiblePercent: 100,
    guidance: 'Work-related fuel, parking fees, tolls, and auto upkeep.',
  },
  'Education & Training': {
    name: 'Education & Training',
    taxLineCode: 'Schedule C · Line 27a',
    defaultDeductiblePercent: 100,
    guidance: 'Courses, industry summits, technical books, and workshops.',
  },
  'Other Business Expense': {
    name: 'Other Business Expense',
    taxLineCode: 'Schedule C · Line 27a',
    defaultDeductiblePercent: 100,
    guidance: 'Coworking day passes, merchant fees, and miscellaneous costs.',
  },
};

export interface Receipt {
  id: string;
  ownerId: string;
  vendor: string;
  date: string;
  taxYear: number;
  month: number;
  amount: number;
  taxAmount: number;
  currency: string;
  category: TaxCategory;
  deductiblePercent: number;
  deductibleAmount: number;
  status: ReceiptStatus;
  paymentMethod: string;
  receiptNumber: string;
  notes: string;
  lineItemsSummary: string;
  ocrConfidence: OcrConfidence;
  hasLocalImage: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ReceiptFormValues {
  vendor: string;
  date: string;
  amount: number;
  taxAmount: number;
  currency: string;
  category: TaxCategory;
  deductiblePercent: number;
  status: ReceiptStatus;
  paymentMethod: string;
  receiptNumber: string;
  notes: string;
  lineItemsSummary: string;
  ocrConfidence: OcrConfidence;
  hasLocalImage: boolean;
}

export type PlanTier = 'starter' | 'solo_pro' | 'business';
export type BillingCycle = 'monthly' | 'annual';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  businessName: string;
  defaultTaxRate: number;
  currency: string;
  seededSample: boolean;
  planTier?: PlanTier;
  billingCycle?: BillingCycle;
  ocrScansThisMonth?: number;
  ocrUsageMonth?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MonthlySummary {
  month: number;
  label: string;
  shortLabel: string;
  receiptCount: number;
  grossAmount: number;
  deductibleAmount: number;
  nonDeductibleAmount: number;
  taxPaid: number;
  estimatedSavings: number;
}

export interface CategorySummary {
  category: TaxCategory;
  taxLineCode: string;
  receiptCount: number;
  grossAmount: number;
  deductibleAmount: number;
  estimatedSavings: number;
  shareOfDeductible: number;
}

export const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
export const ID_PATTERN = /^[a-zA-Z0-9_\-]+$/;

export function sanitizeReceiptPayload(
  ownerId: string,
  form: ReceiptFormValues
): Omit<Receipt, 'id' | 'createdAt' | 'updatedAt'> {
  const safeDate = DATE_PATTERN.test(form.date)
    ? form.date
    : new Date().toISOString().slice(0, 10);

  const parsedYear = Number(safeDate.slice(0, 4));
  const parsedMonth = Number(safeDate.slice(5, 7));
  const taxYear =
    Number.isInteger(parsedYear) && parsedYear >= 2000 && parsedYear <= 2100
      ? parsedYear
      : new Date().getFullYear();
  const month =
    Number.isInteger(parsedMonth) && parsedMonth >= 1 && parsedMonth <= 12
      ? parsedMonth
      : 1;

  const amount = Math.max(
    0,
    Math.min(10_000_000, Math.round((Number(form.amount) || 0) * 100) / 100)
  );
  const taxAmount = Math.max(
    0,
    Math.min(10_000_000, Math.round((Number(form.taxAmount) || 0) * 100) / 100)
  );

  const status: ReceiptStatus = ['verified', 'needs_review', 'non_deductible'].includes(form.status)
    ? form.status
    : 'verified';

  const deductiblePercent =
    status === 'non_deductible'
      ? 0
      : Math.max(0, Math.min(100, Math.round(Number(form.deductiblePercent) || 0)));

  const deductibleAmount = Math.round(amount * (deductiblePercent / 100) * 100) / 100;

  const category: TaxCategory = (TAX_CATEGORIES as readonly string[]).includes(form.category)
    ? form.category
    : 'Other Business Expense';

  const ocrConfidence: OcrConfidence = ['high', 'medium', 'low', 'manual'].includes(form.ocrConfidence)
    ? form.ocrConfidence
    : 'manual';

  const vendor = (form.vendor || 'Unnamed Vendor').trim().slice(0, 140) || 'Unnamed Vendor';

  return {
    ownerId,
    vendor,
    date: safeDate,
    taxYear,
    month,
    amount,
    taxAmount,
    currency: (form.currency || 'USD').trim().toUpperCase().slice(0, 10) || 'USD',
    category,
    deductiblePercent,
    deductibleAmount,
    status,
    paymentMethod: (form.paymentMethod || '').trim().slice(0, 50),
    receiptNumber: (form.receiptNumber || '').trim().slice(0, 60),
    notes: (form.notes || '').trim().slice(0, 500),
    lineItemsSummary: (form.lineItemsSummary || '').trim().slice(0, 400),
    ocrConfidence,
    hasLocalImage: Boolean(form.hasLocalImage),
  };
}
