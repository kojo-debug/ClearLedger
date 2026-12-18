import type { Receipt, ReceiptFormValues, TaxCategory } from '../types/receipt';

/**
 * Groceries are personal by default: food you buy for yourself or your household isn't a business
 * expense, and Business Meals is only for eating with clients or while travelling. A receipt from a
 * grocery store is saved as Personal unless the person has told us that store's food is for their
 * business, by tapping "This was for my business" on an earlier receipt from it.
 */

/** Written into "What it was for" when a person marks grocery food as a business purchase. */
export const BUSINESS_FOOD_PURPOSE = 'Food bought for my business';
/** Written into "What it was for" when a grocery receipt is saved as personal. */
export const PERSONAL_GROCERY_PURPOSE = 'Groceries. Counted as personal unless they were for your business.';
/** Where business food goes once marked: supplies for the business, not a 50% meal. */
export const BUSINESS_FOOD_CATEGORY: TaxCategory = 'Supplies & Materials';

const GROCERY_STORES =
  /\b(kroger|walmart|wal-mart|target|costco|sam'?s club|aldi|publix|safeway|albertsons|h-?e-?b|whole foods|trader joe'?s|tom thumb|wegmans|meijer|food lion|giant|stop ?& ?shop|sprouts|winco|fiesta|fry'?s food|ralphs|vons|smart ?& ?final|save mart|food 4 less|harris teeter|piggly wiggly|hy-?vee|shoprite|market basket|lidl|grocery|groceries|supermarket|super market|foods? market|fresh market)\b/i;
/** Parts of a grocery chain that sell other things: fuel, medicine, photos, car service. */
const NOT_GROCERIES = /\b(fuel|gas|pharmacy|rx|optical|photo|auto|tire|tires)\b/i;

export function looksLikeGroceryStore(vendor: string): boolean {
  return GROCERY_STORES.test(vendor) && !NOT_GROCERIES.test(vendor);
}

/** The same store whatever the receipt prints after its name: "KROGER #512" and "Kroger" match. */
export function storeKey(vendor: string): string {
  return vendor.toLowerCase().replace(/[^a-z\s]/g, ' ').trim().split(/\s+/)[0] || '';
}

/**
 * Whether a scanned receipt is a grocery run. The AI decides when it says so. Older or unsure
 * answers fall back to the store's name, but only when the AI filed the food as a business meal,
 * which is the mistake this guards against.
 */
export function isGroceryScan(scan: { isGroceryPurchase?: boolean; vendor?: string }, category: TaxCategory): boolean {
  if (scan.isGroceryPurchase === true) return true;
  if (scan.isGroceryPurchase === false) return false;
  return category === 'Business Meals' && looksLikeGroceryStore(scan.vendor || '');
}

/** Stores whose groceries this person has marked as business food, with the category they chose. */
export function businessFoodStores(receipts: Receipt[]): Map<string, TaxCategory> {
  const stores = new Map<string, TaxCategory>();
  for (const r of receipts) {
    if (r.status === 'non_deductible' || r.isSample) continue;
    if (r.businessPurpose !== BUSINESS_FOOD_PURPOSE) continue;
    const key = storeKey(r.vendor);
    if (key) stores.set(key, r.category);
  }
  return stores;
}

/** A personal receipt that may really be business food, so the editor offers the one-tap switch. */
export function isPersonalGrocery(form: Pick<ReceiptFormValues, 'status' | 'vendor' | 'businessPurpose'>): boolean {
  return (
    form.status === 'non_deductible' &&
    (form.businessPurpose === PERSONAL_GROCERY_PURPOSE || looksLikeGroceryStore(form.vendor))
  );
}
