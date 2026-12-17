import type { EquipmentTreatment, TaxCategory } from '../types/receipt';

export type TaxCountryCode = 'US' | 'CA' | 'GB' | 'AU' | 'DE' | 'GH' | 'NG' | 'OTHER';

export const TAX_COUNTRIES: readonly TaxCountryCode[] = [
  'US',
  'CA',
  'GB',
  'AU',
  'DE',
  'GH',
  'NG',
  'OTHER',
] as const;

export interface CountryTaxConfig {
  code: TaxCountryCode;
  name: string;
  defaultCurrency: string;
  defaultTaxRate: number;
  formName: string;
  formShortName: string;
  distanceUnit: 'mi' | 'km';
  distanceLabel: string;
  /** Standard rate per distance unit in major currency (e.g. 0.725 USD/mi, 0.72 CAD/km). */
  mileageRateForDate: (dateIso: string) => number;
  mileageNote: string;
  /** Meal deductibility % for Business Meals (e.g. 50 in US/CA, 70 in DE, 100 for UK/AU/GH/NG). */
  mealsDeductiblePercent: number;
  mealsNote: string;
  /** Client entertainment % (0% in US, UK, AU, DE, GH, NG). */
  entertainmentDeductiblePercent: number;
  /** Instant equipment write-off / de minimis threshold in local currency (0 if none / capital allowance only). */
  equipmentThreshold: number;
  instantExpenseLabel: string;
  depreciationFirstYearPercent: number;
  equipmentAboveThresholdNote: string;
  equipmentBelowThresholdNote: string;
  /** Year-to-date contractor reporting threshold (0 if no fixed threshold). */
  contractorThreshold: number;
  contractorFormName: string;
  /** Country-specific tax line code override per category (falls back to US Schedule C). */
  categoryLineOverrides?: Partial<Record<TaxCategory, { code: string; num: string }>>;
}

const DEFAULT_US_LINES: Record<TaxCategory, { code: string; num: string }> = {
  'Marketing & Advertising': { code: 'Schedule C · Line 8', num: '8' },
  'Vehicle & Mileage': { code: 'Schedule C · Line 9', num: '9' },
  'Commissions & Fees': { code: 'Schedule C · Line 10', num: '10' },
  'Contract Labor (1099)': { code: 'Schedule C · Line 11', num: '11' },
  'Equipment & Hardware': { code: 'Schedule C · Line 13', num: '13' },
  'Business Insurance': { code: 'Schedule C · Line 15', num: '15' },
  'Business Interest': { code: 'Schedule C · Line 16', num: '16' },
  'Legal & Professional Services': { code: 'Schedule C · Line 17', num: '17' },
  'Office Supplies': { code: 'Schedule C · Line 18', num: '18' },
  'Rent & Lease': { code: 'Schedule C · Line 20', num: '20' },
  'Repairs & Maintenance': { code: 'Schedule C · Line 21', num: '21' },
  'Supplies & Materials': { code: 'Schedule C · Line 22', num: '22' },
  'Taxes & Licenses': { code: 'Schedule C · Line 23', num: '23' },
  'Travel & Lodging': { code: 'Schedule C · Line 24a', num: '24a' },
  'Business Meals': { code: 'Schedule C · Line 24b', num: '24b' },
  'Wages & Payroll': { code: 'Schedule C · Line 26', num: '26' },
  'Software & Cloud': { code: 'Schedule C · Part V / Line 27b', num: '27b' },
  'Local Rides & Transit': { code: 'Schedule C · Part V / Line 27b', num: '27b' },
  'Education & Training': { code: 'Schedule C · Part V / Line 27b', num: '27b' },
  'Other Business Expense': { code: 'Schedule C · Part V / Line 27b', num: '27b' },
  'Home Office & Utilities': { code: 'Schedule C · Line 30', num: '30' },
  Entertainment: { code: 'Non-Deductible · 0%', num: 'N/A' },
};

export const COUNTRY_TAX_CONFIGS: Record<TaxCountryCode, CountryTaxConfig> = {
  US: {
    code: 'US',
    name: 'United States',
    defaultCurrency: 'USD',
    defaultTaxRate: 25,
    formName: 'IRS Schedule C (Form 1040)',
    formShortName: 'Schedule C',
    distanceUnit: 'mi',
    distanceLabel: 'miles',
    mileageRateForDate: (dateIso: string) => {
      if (dateIso.startsWith('2025-')) return 0.7;
      if (dateIso >= '2026-07-01') return 0.76;
      return 0.725;
    },
    mileageNote: '2026 IRS standard mileage rates: 72.5¢/mi (Jan–Jun) and 76.0¢/mi (Jul–Dec).',
    mealsDeductiblePercent: 50,
    mealsNote: 'US business meals are 50% deductible (attendees and business purpose required).',
    entertainmentDeductiblePercent: 0,
    equipmentThreshold: 2500,
    instantExpenseLabel: 'Expense now ($2,500 de minimis safe harbor)',
    depreciationFirstYearPercent: 20,
    equipmentAboveThresholdNote:
      'Over $2,500 per item, so the de minimis safe harbor does not apply. Your accountant files Form 4562.',
    equipmentBelowThresholdNote:
      'Expensed this year on line 22. Your accountant attaches the §1.263(a)-1(f) de minimis election.',
    contractorThreshold: 2000,
    contractorFormName: 'Form 1099-NEC',
  },
  CA: {
    code: 'CA',
    name: 'Canada',
    defaultCurrency: 'CAD',
    defaultTaxRate: 28,
    formName: 'CRA Form T2125 (Business Activities)',
    formShortName: 'CRA T2125',
    distanceUnit: 'km',
    distanceLabel: 'km',
    mileageRateForDate: () => 0.72,
    mileageNote: 'CRA reasonable per-km allowance reference: CA$0.72/km (first 5,000 km).',
    mealsDeductiblePercent: 50,
    mealsNote: 'Canadian business meals are 50% deductible under CRA T2125 Line 8523.',
    entertainmentDeductiblePercent: 0,
    equipmentThreshold: 500,
    instantExpenseLabel: 'Expense now (CRA Class 12 / under CA$500)',
    depreciationFirstYearPercent: 30,
    equipmentAboveThresholdNote:
      'Over CA$500: capitalize under CRA Capital Cost Allowance (CCA) rather than immediate small-tool write-off.',
    equipmentBelowThresholdNote:
      'Items CA$500 or less may be expensed immediately as small tools / supplies on T2125.',
    contractorThreshold: 500,
    contractorFormName: 'CRA T4A',
    categoryLineOverrides: {
      'Marketing & Advertising': { code: 'T2125 · Line 8521', num: '8521' },
      'Vehicle & Mileage': { code: 'T2125 · Line 9281', num: '9281' },
      'Commissions & Fees': { code: 'T2125 · Line 8710', num: '8710' },
      'Contract Labor (1099)': { code: 'T2125 · Line 8811', num: '8811' },
      'Equipment & Hardware': { code: 'T2125 · Line 9936 (CCA)', num: '9936' },
      'Business Insurance': { code: 'T2125 · Line 8690', num: '8690' },
      'Business Interest': { code: 'T2125 · Line 8710', num: '8710' },
      'Legal & Professional Services': { code: 'T2125 · Line 8860', num: '8860' },
      'Office Supplies': { code: 'T2125 · Line 8810', num: '8810' },
      'Rent & Lease': { code: 'T2125 · Line 8910', num: '8910' },
      'Repairs & Maintenance': { code: 'T2125 · Line 8960', num: '8960' },
      'Supplies & Materials': { code: 'T2125 · Line 8811', num: '8811' },
      'Taxes & Licenses': { code: 'T2125 · Line 8760', num: '8760' },
      'Travel & Lodging': { code: 'T2125 · Line 9200', num: '9200' },
      'Business Meals': { code: 'T2125 · Line 8523 (50%)', num: '8523' },
      'Wages & Payroll': { code: 'T2125 · Line 9060', num: '9060' },
      'Software & Cloud': { code: 'T2125 · Line 9270', num: '9270' },
      'Local Rides & Transit': { code: 'T2125 · Line 9200', num: '9200' },
      'Education & Training': { code: 'T2125 · Line 9270', num: '9270' },
      'Other Business Expense': { code: 'T2125 · Line 9270', num: '9270' },
      'Home Office & Utilities': { code: 'T2125 · Line 9945', num: '9945' },
    },
  },
  GB: {
    code: 'GB',
    name: 'United Kingdom',
    defaultCurrency: 'GBP',
    defaultTaxRate: 29,
    formName: 'HMRC Self Assessment (SA103)',
    formShortName: 'HMRC SA103',
    distanceUnit: 'mi',
    distanceLabel: 'miles',
    mileageRateForDate: () => 0.45,
    mileageNote: 'HMRC simplified expenses mileage rate: 45p/mile (first 10,000 business miles).',
    mealsDeductiblePercent: 100,
    mealsNote:
      'HMRC allows 100% for qualifying business travel subsistence; client entertaining is non-deductible (0%).',
    entertainmentDeductiblePercent: 0,
    equipmentThreshold: 1000000,
    instantExpenseLabel: '100% write-off (Cash Basis / Annual Investment Allowance)',
    depreciationFirstYearPercent: 18,
    equipmentAboveThresholdNote:
      'Exceeds AIA instant allowance; claim HMRC Writing Down Allowance (18% main pool).',
    equipmentBelowThresholdNote:
      'Qualifies for 100% first-year relief under Cash Basis or HMRC Annual Investment Allowance (AIA).',
    contractorThreshold: 0,
    contractorFormName: 'HMRC CIS / Subcontractor',
    categoryLineOverrides: {
      'Marketing & Advertising': { code: 'SA103 · Advertising & PR', num: '24' },
      'Vehicle & Mileage': { code: 'SA103 · Car, Van & Travel', num: '20' },
      'Commissions & Fees': { code: 'SA103 · Bank & Card Charges', num: '25' },
      'Contract Labor (1099)': { code: 'SA103 · Subcontractors (CIS)', num: '17' },
      'Equipment & Hardware': { code: 'SA103 · Capital Allowances / AIA', num: '49' },
      'Business Insurance': { code: 'SA103 · Rent, Rates & Insurance', num: '21' },
      'Business Interest': { code: 'SA103 · Interest Paid', num: '26' },
      'Legal & Professional Services': { code: 'SA103 · Accountancy & Legal', num: '28' },
      'Office Supplies': { code: 'SA103 · Stationery & Office', num: '23' },
      'Rent & Lease': { code: 'SA103 · Rent & Premises', num: '21' },
      'Repairs & Maintenance': { code: 'SA103 · Repairs & Maintenance', num: '22' },
      'Supplies & Materials': { code: 'SA103 · Cost of Goods / Materials', num: '17' },
      'Taxes & Licenses': { code: 'SA103 · Business Rates & Licences', num: '21' },
      'Travel & Lodging': { code: 'SA103 · Business Travel', num: '20' },
      'Business Meals': { code: 'SA103 · Travel Subsistence (100%)', num: '20' },
      'Wages & Payroll': { code: 'SA103 · Wages & Staff Costs', num: '19' },
      'Software & Cloud': { code: 'SA103 · Admin & Software', num: '23' },
      'Local Rides & Transit': { code: 'SA103 · Business Travel', num: '20' },
      'Education & Training': { code: 'SA103 · Other Allowable Costs', num: '30' },
      'Other Business Expense': { code: 'SA103 · Other Allowable Costs', num: '30' },
      'Home Office & Utilities': { code: 'SA103 · Use of Home / Utilities', num: '21' },
      Entertainment: { code: 'SA103 · Client Entertaining (0%)', num: 'N/A' },
    },
  },
  AU: {
    code: 'AU',
    name: 'Australia',
    defaultCurrency: 'AUD',
    defaultTaxRate: 32,
    formName: 'ATO Business & Professional Items',
    formShortName: 'ATO Schedule',
    distanceUnit: 'km',
    distanceLabel: 'km',
    mileageRateForDate: () => 0.88,
    mileageNote: 'ATO cents-per-kilometre rate: A$0.88/km (up to 5,000 business km).',
    mealsDeductiblePercent: 100,
    mealsNote:
      'Overnight business travel meals are 100% deductible under ATO rules; client entertainment is 0%.',
    entertainmentDeductiblePercent: 0,
    equipmentThreshold: 20000,
    instantExpenseLabel: 'Instant asset write-off (ATO <= A$20,000)',
    depreciationFirstYearPercent: 15,
    equipmentAboveThresholdNote:
      'Over A$20,000 threshold: allocate to the ATO small business simplified depreciation pool (15% Year 1).',
    equipmentBelowThresholdNote:
      'Eligible for ATO small business instant asset write-off (items costing under A$20,000).',
    contractorThreshold: 0,
    contractorFormName: 'ATO TPAR',
    categoryLineOverrides: {
      'Vehicle & Mileage': { code: 'ATO · Motor Vehicle Expenses', num: 'M' },
      'Contract Labor (1099)': { code: 'ATO · Contractor Payments', num: 'C' },
      'Equipment & Hardware': { code: 'ATO · Depreciation / Write-off', num: 'D' },
      'Business Meals': { code: 'ATO · Travel Subsistence', num: 'T' },
      'Home Office & Utilities': { code: 'ATO · Occupancy & Home Office', num: 'H' },
    },
  },
  DE: {
    code: 'DE',
    name: 'Germany',
    defaultCurrency: 'EUR',
    defaultTaxRate: 30,
    formName: 'Anlage EÜR (Einnahmenüberschussrechnung)',
    formShortName: 'Anlage EÜR',
    distanceUnit: 'km',
    distanceLabel: 'km',
    mileageRateForDate: () => 0.3,
    mileageNote: 'German statutory distance allowance (Fahrtkostenpauschale): €0.30/km.',
    mealsDeductiblePercent: 70,
    mealsNote:
      'German Bewirtungskosten (§4 Abs. 5 Nr. 2 EStG) are 70% deductible with attendees and receipt.',
    entertainmentDeductiblePercent: 0,
    equipmentThreshold: 800,
    instantExpenseLabel: 'GWG Sofortabschreibung (<= €800 net)',
    depreciationFirstYearPercent: 25,
    equipmentAboveThresholdNote:
      'Over €800 net: depreciate over useful life (AfA schedule) rather than GWG immediate write-off.',
    equipmentBelowThresholdNote:
      'Up to €800 net qualifies as GWG (Geringwertige Wirtschaftsgüter) immediate deduction.',
    contractorThreshold: 0,
    contractorFormName: 'USt / Fremdleistungen',
    categoryLineOverrides: {
      'Vehicle & Mileage': { code: 'EÜR · Fahrtkosten (Zeile 62)', num: 'Z.62' },
      'Contract Labor (1099)': { code: 'EÜR · Fremdleistungen (Zeile 26)', num: 'Z.26' },
      'Equipment & Hardware': { code: 'EÜR · AfA / GWG (Zeile 31)', num: 'Z.31' },
      'Business Meals': { code: 'EÜR · Bewirtung 70% (Zeile 53)', num: 'Z.53' },
      'Home Office & Utilities': { code: 'EÜR · Arbeitszimmer (Zeile 58)', num: 'Z.58' },
    },
  },
  GH: {
    code: 'GH',
    name: 'Ghana',
    defaultCurrency: 'GHS',
    defaultTaxRate: 25,
    formName: 'GRA Personal Income Tax (Schedule)',
    formShortName: 'GRA PIT',
    distanceUnit: 'km',
    distanceLabel: 'km',
    mileageRateForDate: () => 1.5,
    mileageNote: 'Reference local business distance rate: GH₵1.50/km (or actual fuel receipts).',
    mealsDeductiblePercent: 100,
    mealsNote:
      'Qualifying business travel meals wholly, exclusively & necessarily incurred (Income Tax Act, 2015 Act 896).',
    entertainmentDeductiblePercent: 0,
    equipmentThreshold: 2000,
    instantExpenseLabel: 'Small consumables write-off (<= GH₵2,000)',
    depreciationFirstYearPercent: 30,
    equipmentAboveThresholdNote:
      'Capitalize under GRA Capital Allowance pool (Class 2/3 assets, e.g. 30% computers / 20% equipment).',
    equipmentBelowThresholdNote:
      'Minor tools and consumables up to GH₵2,000 expensed in the period.',
    contractorThreshold: 2000,
    contractorFormName: 'GRA Withholding Tax (7.5%)',
    categoryLineOverrides: {
      'Vehicle & Mileage': { code: 'GRA · Motor & Transport', num: 'MOT' },
      'Contract Labor (1099)': { code: 'GRA · Service Fees / WHT', num: 'WHT' },
      'Equipment & Hardware': { code: 'GRA · Capital Allowance', num: 'CAP' },
      'Business Meals': { code: 'GRA · Travel & Subsistence', num: 'TRV' },
      'Home Office & Utilities': { code: 'GRA · Utilities & Office Share', num: 'UTL' },
    },
  },
  NG: {
    code: 'NG',
    name: 'Nigeria',
    defaultCurrency: 'NGN',
    defaultTaxRate: 24,
    formName: 'Self-Assessment Business Income Schedule',
    formShortName: 'PIT Schedule',
    distanceUnit: 'km',
    distanceLabel: 'km',
    mileageRateForDate: () => 150,
    mileageNote: 'Reference local business travel rate: ₦150/km (or actual vehicle receipts).',
    mealsDeductiblePercent: 100,
    mealsNote:
      'Expenses wholly, exclusively, necessarily and reasonably incurred for business travel.',
    entertainmentDeductiblePercent: 0,
    equipmentThreshold: 250000,
    instantExpenseLabel: 'Minor office equipment / supplies',
    depreciationFirstYearPercent: 25,
    equipmentAboveThresholdNote:
      'Capitalize under Nigerian Capital Allowance schedule (initial + annual allowance).',
    equipmentBelowThresholdNote:
      'Low-value office consumables expensed directly in the accounting period.',
    contractorThreshold: 0,
    contractorFormName: 'WHT Schedule',
    categoryLineOverrides: {
      'Vehicle & Mileage': { code: 'PIT · Transport & Motor', num: 'MOT' },
      'Contract Labor (1099)': { code: 'PIT · Contract & WHT', num: 'WHT' },
      'Equipment & Hardware': { code: 'PIT · Capital Allowance', num: 'CAP' },
    },
  },
  OTHER: {
    code: 'OTHER',
    name: 'Other / International',
    defaultCurrency: 'USD',
    defaultTaxRate: 25,
    formName: 'Business Expense & Deduction Schedule',
    formShortName: 'Tax Schedule',
    distanceUnit: 'km',
    distanceLabel: 'km',
    mileageRateForDate: () => 0.45,
    mileageNote: 'Generic per-km business distance reference (adjust with your local accountant).',
    mealsDeductiblePercent: 50,
    mealsNote: 'Business meals modeled at 50% (adjust deductible % to match your local jurisdiction).',
    entertainmentDeductiblePercent: 0,
    equipmentThreshold: 1000,
    instantExpenseLabel: 'Expense now (low-value equipment)',
    depreciationFirstYearPercent: 20,
    equipmentAboveThresholdNote:
      'Capital asset: confirm local depreciation schedule with your accountant.',
    equipmentBelowThresholdNote: 'Low-value equipment expensed in current period.',
    contractorThreshold: 0,
    contractorFormName: 'Subcontractor Schedule',
    categoryLineOverrides: {
      'Marketing & Advertising': { code: 'Marketing & Ads', num: '8' },
      'Vehicle & Mileage': { code: 'Vehicle & Mileage', num: '9' },
      'Commissions & Fees': { code: 'Commissions & Fees', num: '10' },
      'Contract Labor (1099)': { code: 'Contractors', num: '11' },
      'Equipment & Hardware': { code: 'Capital Assets', num: '13' },
      'Business Insurance': { code: 'Insurance', num: '15' },
      'Business Interest': { code: 'Interest', num: '16' },
      'Legal & Professional Services': { code: 'Legal & Prof.', num: '17' },
      'Office Supplies': { code: 'Office Supplies', num: '18' },
      'Rent & Lease': { code: 'Rent & Lease', num: '20' },
      'Repairs & Maintenance': { code: 'Repairs', num: '21' },
      'Supplies & Materials': { code: 'Supplies', num: '22' },
      'Taxes & Licenses': { code: 'Taxes & Permits', num: '23' },
      'Travel & Lodging': { code: 'Travel & Lodging', num: '24a' },
      'Business Meals': { code: 'Business Meals', num: '24b' },
      'Wages & Payroll': { code: 'Payroll', num: '26' },
      'Software & Cloud': { code: 'Software & Cloud', num: '27b' },
      'Local Rides & Transit': { code: 'Local Transit', num: '27b' },
      'Education & Training': { code: 'Training', num: '27b' },
      'Other Business Expense': { code: 'Other Expenses', num: '27b' },
      'Home Office & Utilities': { code: 'Home Office', num: '30' },
    },
  },
};

export function normalizeCountryCode(raw?: string): TaxCountryCode {
  if (raw && (TAX_COUNTRIES as readonly string[]).includes(raw)) {
    return raw as TaxCountryCode;
  }
  return 'US';
}

export function getCountryTaxConfig(country?: string): CountryTaxConfig {
  return COUNTRY_TAX_CONFIGS[normalizeCountryCode(country)];
}

export function getCategoryTaxLine(
  category: TaxCategory,
  country?: string,
  equipmentTreatment?: EquipmentTreatment
): { code: string; num: string } {
  const effectiveCat =
    category === 'Equipment & Hardware' && equipmentTreatment === 'de_minimis'
      ? 'Supplies & Materials'
      : category;
  const cfg = getCountryTaxConfig(country);
  return cfg.categoryLineOverrides?.[effectiveCat] ?? DEFAULT_US_LINES[effectiveCat];
}

export function getCountryDefaultDeductiblePercent(category: TaxCategory, country?: string): number {
  const cfg = getCountryTaxConfig(country);
  if (category === 'Entertainment') return cfg.entertainmentDeductiblePercent;
  if (category === 'Business Meals') return cfg.mealsDeductiblePercent;
  return 100;
}

export function getCountryMileageRateCents(dateIso: string, country?: string): number {
  const cfg = getCountryTaxConfig(country);
  return Math.round(cfg.mileageRateForDate(dateIso) * 1000) / 10;
}

export function formatMileageRate(rateCents: number, country?: string): string {
  const cfg = getCountryTaxConfig(country);
  const unit = cfg.distanceUnit;
  if (cfg.code === 'GB') return `${rateCents.toFixed(0)}p/${unit}`;
  if (cfg.code === 'DE') return `€${(rateCents / 100).toFixed(2)}/${unit}`;
  if (cfg.code === 'GH') return `GH₵${(rateCents / 100).toFixed(2)}/${unit}`;
  if (cfg.code === 'NG') return `₦${(rateCents / 100).toFixed(0)}/${unit}`;
  if (cfg.code === 'CA' || cfg.code === 'AU') return `${rateCents.toFixed(0)}¢/${unit}`;
  return `${rateCents.toFixed(1)}¢/${unit}`;
}
