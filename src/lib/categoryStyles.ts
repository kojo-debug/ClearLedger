import {
  Ban,
  BookOpen,
  Briefcase,
  Building2,
  Car,
  Cloud,
  FileBadge,
  GraduationCap,
  Home,
  Landmark,
  Laptop,
  Megaphone,
  Paperclip,
  Percent,
  Plane,
  Receipt,
  Shield,
  TrainFront,
  Users,
  Utensils,
  Wrench,
  Package,
  type LucideIcon,
} from 'lucide-react';
import {
  normalizeTaxCategory,
  type OcrConfidence,
  type ReceiptStatus,
  type TaxCategory,
} from '../types/receipt';

export interface CategoryVisual {
  icon: LucideIcon;
  iconBg: string;
  iconText: string;
  accentText: string;
  topBarClass: string;
  surfaceTint: string;
  borderTint: string;
}

export const CATEGORY_VISUALS: Record<TaxCategory, CategoryVisual> = {
  'Marketing & Advertising': {
    icon: Megaphone,
    iconBg: 'bg-rose-50',
    iconText: 'text-rose-700',
    accentText: 'text-rose-700',
    topBarClass: 'bg-rose-500',
    surfaceTint: 'bg-rose-50/60',
    borderTint: 'border-rose-200',
  },
  'Vehicle & Mileage': {
    icon: Car,
    iconBg: 'bg-orange-50',
    iconText: 'text-orange-700',
    accentText: 'text-orange-700',
    topBarClass: 'bg-orange-500',
    surfaceTint: 'bg-orange-50/60',
    borderTint: 'border-orange-200',
  },
  'Commissions & Fees': {
    icon: Percent,
    iconBg: 'bg-amber-50',
    iconText: 'text-amber-700',
    accentText: 'text-amber-700',
    topBarClass: 'bg-amber-500',
    surfaceTint: 'bg-amber-50/60',
    borderTint: 'border-amber-200',
  },
  'Contract Labor (1099)': {
    icon: Users,
    iconBg: 'bg-emerald-50',
    iconText: 'text-emerald-700',
    accentText: 'text-emerald-700',
    topBarClass: 'bg-emerald-500',
    surfaceTint: 'bg-emerald-50/60',
    borderTint: 'border-emerald-200',
  },
  'Equipment & Hardware': {
    icon: Laptop,
    iconBg: 'bg-indigo-50',
    iconText: 'text-indigo-700',
    accentText: 'text-indigo-700',
    topBarClass: 'bg-indigo-500',
    surfaceTint: 'bg-indigo-50/60',
    borderTint: 'border-indigo-200',
  },
  'Business Insurance': {
    icon: Shield,
    iconBg: 'bg-teal-50',
    iconText: 'text-teal-700',
    accentText: 'text-teal-700',
    topBarClass: 'bg-teal-500',
    surfaceTint: 'bg-teal-50/60',
    borderTint: 'border-teal-200',
  },
  'Business Interest': {
    icon: Landmark,
    iconBg: 'bg-slate-100',
    iconText: 'text-slate-700',
    accentText: 'text-slate-700',
    topBarClass: 'bg-slate-600',
    surfaceTint: 'bg-slate-50',
    borderTint: 'border-slate-200',
  },
  'Legal & Professional Services': {
    icon: Briefcase,
    iconBg: 'bg-emerald-50',
    iconText: 'text-emerald-700',
    accentText: 'text-emerald-700',
    topBarClass: 'bg-emerald-600',
    surfaceTint: 'bg-emerald-50/60',
    borderTint: 'border-emerald-200',
  },
  'Office Supplies': {
    icon: Paperclip,
    iconBg: 'bg-teal-50',
    iconText: 'text-teal-700',
    accentText: 'text-teal-700',
    topBarClass: 'bg-teal-500',
    surfaceTint: 'bg-teal-50/60',
    borderTint: 'border-teal-200',
  },
  'Rent & Lease': {
    icon: Building2,
    iconBg: 'bg-cyan-50',
    iconText: 'text-cyan-700',
    accentText: 'text-cyan-700',
    topBarClass: 'bg-cyan-500',
    surfaceTint: 'bg-cyan-50/60',
    borderTint: 'border-cyan-200',
  },
  'Repairs & Maintenance': {
    icon: Wrench,
    iconBg: 'bg-stone-100',
    iconText: 'text-stone-700',
    accentText: 'text-stone-700',
    topBarClass: 'bg-stone-500',
    surfaceTint: 'bg-stone-50',
    borderTint: 'border-stone-200',
  },
  'Supplies & Materials': {
    icon: Package,
    iconBg: 'bg-lime-50',
    iconText: 'text-lime-700',
    accentText: 'text-lime-700',
    topBarClass: 'bg-lime-600',
    surfaceTint: 'bg-lime-50/60',
    borderTint: 'border-lime-200',
  },
  'Taxes & Licenses': {
    icon: FileBadge,
    iconBg: 'bg-blue-50',
    iconText: 'text-blue-700',
    accentText: 'text-blue-700',
    topBarClass: 'bg-blue-600',
    surfaceTint: 'bg-blue-50/60',
    borderTint: 'border-blue-200',
  },
  'Travel & Lodging': {
    icon: Plane,
    iconBg: 'bg-sky-50',
    iconText: 'text-sky-700',
    accentText: 'text-sky-700',
    topBarClass: 'bg-sky-500',
    surfaceTint: 'bg-sky-50/60',
    borderTint: 'border-sky-200',
  },
  'Business Meals': {
    icon: Utensils,
    iconBg: 'bg-amber-50',
    iconText: 'text-amber-700',
    accentText: 'text-amber-700',
    topBarClass: 'bg-amber-500',
    surfaceTint: 'bg-amber-50/60',
    borderTint: 'border-amber-200',
  },
  'Wages & Payroll': {
    icon: BookOpen,
    iconBg: 'bg-purple-50',
    iconText: 'text-purple-700',
    accentText: 'text-purple-700',
    topBarClass: 'bg-purple-500',
    surfaceTint: 'bg-purple-50/60',
    borderTint: 'border-purple-200',
  },
  'Software & Cloud': {
    icon: Cloud,
    iconBg: 'bg-blue-50',
    iconText: 'text-blue-700',
    accentText: 'text-blue-700',
    topBarClass: 'bg-blue-500',
    surfaceTint: 'bg-blue-50/60',
    borderTint: 'border-blue-200',
  },
  'Local Rides & Transit': {
    icon: TrainFront,
    iconBg: 'bg-sky-50',
    iconText: 'text-sky-700',
    accentText: 'text-sky-700',
    topBarClass: 'bg-sky-600',
    surfaceTint: 'bg-sky-50/60',
    borderTint: 'border-sky-200',
  },
  'Education & Training': {
    icon: GraduationCap,
    iconBg: 'bg-violet-50',
    iconText: 'text-violet-700',
    accentText: 'text-violet-700',
    topBarClass: 'bg-violet-500',
    surfaceTint: 'bg-violet-50/60',
    borderTint: 'border-violet-200',
  },
  'Other Business Expense': {
    icon: Receipt,
    iconBg: 'bg-slate-100',
    iconText: 'text-slate-700',
    accentText: 'text-slate-700',
    topBarClass: 'bg-slate-500',
    surfaceTint: 'bg-slate-50',
    borderTint: 'border-slate-200',
  },
  'Home Office & Utilities': {
    icon: Home,
    iconBg: 'bg-cyan-50',
    iconText: 'text-cyan-700',
    accentText: 'text-cyan-700',
    topBarClass: 'bg-cyan-500',
    surfaceTint: 'bg-cyan-50/60',
    borderTint: 'border-cyan-200',
  },
  Entertainment: {
    icon: Ban,
    iconBg: 'bg-red-50',
    iconText: 'text-red-700',
    accentText: 'text-red-700',
    topBarClass: 'bg-red-400',
    surfaceTint: 'bg-red-50/50',
    borderTint: 'border-red-200',
  },
};

export function getCategoryVisual(category: TaxCategory | string): CategoryVisual {
  const normalized = normalizeTaxCategory(category);
  return CATEGORY_VISUALS[normalized] || CATEGORY_VISUALS['Other Business Expense'];
}

export function getConfidenceMeta(confidence: OcrConfidence): {
  label: string;
  colorClass: string;
} {
  switch (confidence) {
    case 'high':
      return { label: 'High OCR Confidence', colorClass: 'text-emerald-400' };
    case 'medium':
      return { label: 'Medium OCR Confidence', colorClass: 'text-blue-400' };
    case 'low':
      return { label: 'Low OCR Confidence', colorClass: 'text-amber-400' };
    default:
      return { label: 'Manual Entry', colorClass: 'text-slate-300' };
  }
}

export function getStatusLabel(status: ReceiptStatus): {
  label: string;
  textClass: string;
} {
  switch (status) {
    case 'verified':
      return { label: 'Verified Deductible', textClass: 'text-emerald-400' };
    case 'needs_review':
      return { label: 'Needs Review', textClass: 'text-amber-400' };
    default:
      return { label: 'Non-Deductible', textClass: 'text-slate-400' };
  }
}
