import {
  Briefcase,
  Car,
  Cloud,
  GraduationCap,
  Laptop,
  Megaphone,
  Paperclip,
  Plane,
  Receipt,
  Utensils,
  Wifi,
  type LucideIcon,
} from 'lucide-react';
import type { OcrConfidence, ReceiptStatus, TaxCategory } from '../types/receipt';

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
  'Office Supplies': {
    icon: Paperclip,
    iconBg: 'bg-teal-50',
    iconText: 'text-teal-700',
    accentText: 'text-teal-700',
    topBarClass: 'bg-teal-500',
    surfaceTint: 'bg-teal-50/60',
    borderTint: 'border-teal-200',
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
  'Travel & Lodging': {
    icon: Plane,
    iconBg: 'bg-sky-50',
    iconText: 'text-sky-700',
    accentText: 'text-sky-700',
    topBarClass: 'bg-sky-500',
    surfaceTint: 'bg-sky-50/60',
    borderTint: 'border-sky-200',
  },
  'Meals & Entertainment': {
    icon: Utensils,
    iconBg: 'bg-amber-50',
    iconText: 'text-amber-700',
    accentText: 'text-amber-700',
    topBarClass: 'bg-amber-500',
    surfaceTint: 'bg-amber-50/60',
    borderTint: 'border-amber-200',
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
  'Professional Services': {
    icon: Briefcase,
    iconBg: 'bg-emerald-50',
    iconText: 'text-emerald-700',
    accentText: 'text-emerald-700',
    topBarClass: 'bg-emerald-500',
    surfaceTint: 'bg-emerald-50/60',
    borderTint: 'border-emerald-200',
  },
  'Marketing & Advertising': {
    icon: Megaphone,
    iconBg: 'bg-rose-50',
    iconText: 'text-rose-700',
    accentText: 'text-rose-700',
    topBarClass: 'bg-rose-500',
    surfaceTint: 'bg-rose-50/60',
    borderTint: 'border-rose-200',
  },
  'Utilities & Internet': {
    icon: Wifi,
    iconBg: 'bg-cyan-50',
    iconText: 'text-cyan-700',
    accentText: 'text-cyan-700',
    topBarClass: 'bg-cyan-500',
    surfaceTint: 'bg-cyan-50/60',
    borderTint: 'border-cyan-200',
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
};

export function getCategoryVisual(category: TaxCategory): CategoryVisual {
  return CATEGORY_VISUALS[category] || CATEGORY_VISUALS['Other Business Expense'];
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
