import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { formatCurrency } from '../lib/exportReports';

/** Bottom sheet. Full height on phones, a centered panel on wide screens. */
export function Sheet({
  open,
  onClose,
  title,
  children,
  footer,
  labelledBy = 'sheet-title',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  labelledBy?: string;
}) {
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    panelRef.current?.focus();
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center" role="presentation">
      <div className="absolute inset-0 bg-ink/45 animate-fade-in" onClick={onClose} aria-hidden="true" />
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        className="relative w-full sm:max-w-lg max-h-[94dvh] bg-paper rounded-t-[22px] sm:rounded-[22px] flex flex-col animate-sheet-up outline-none"
      >
        <div className="flex items-center justify-between gap-3 pl-5 pr-2 pt-2 pb-1 shrink-0">
          <div className="absolute left-1/2 -translate-x-1/2 top-2 h-1 w-10 rounded-full bg-rule sm:hidden" aria-hidden="true" />
          <h2 id={labelledBy} className="text-[19px] font-bold tracking-tight pt-4">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="mt-3 w-11 h-11 rounded-full flex items-center justify-center text-ink-soft hover:bg-slip"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 pb-6">{children}</div>
        {footer && <div className="shrink-0 px-5 pt-3 pb-4 safe-bottom border-t border-rule bg-paper">{footer}</div>}
      </div>
    </div>
  );
}

export function Money({ value, currency = 'USD', className = '' }: { value: number; currency?: string; className?: string }) {
  return <span className={`figures ${className}`}>{formatCurrency(value, currency)}</span>;
}

/** Splits "$4,812.40" into a big whole part and a smaller cents part. */
export function BigMoney({ value, currency = 'USD', className = '' }: { value: number; currency?: string; className?: string }) {
  const text = formatCurrency(value, currency);
  const dot = text.lastIndexOf('.');
  const whole = dot > -1 ? text.slice(0, dot) : text;
  const cents = dot > -1 ? text.slice(dot) : '';
  return (
    <span className={`amount-display ${className}`}>
      {whole}
      <span className="text-[0.48em] align-[0.78em] ml-[0.04em] font-bold">{cents}</span>
    </span>
  );
}

export function PrimaryButton({
  children,
  onClick,
  disabled,
  type = 'button',
  className = '',
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  type?: 'button' | 'submit';
  className?: string;
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`w-full min-h-[54px] px-5 rounded-2xl bg-carbon text-white text-[16px] font-semibold flex items-center justify-center gap-2 active:bg-carbon-deep disabled:opacity-40 disabled:active:bg-carbon ${className}`}
    >
      {children}
    </button>
  );
}

export function SecondaryButton({
  children,
  onClick,
  disabled,
  className = '',
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`w-full min-h-[50px] px-4 rounded-2xl border-[1.5px] border-ink/15 bg-slip text-ink text-[15px] font-semibold flex items-center justify-center gap-2 active:bg-carbon-wash disabled:opacity-40 ${className}`}
    >
      {children}
    </button>
  );
}

export function FieldLabel({
  htmlFor,
  children,
  flagged,
  hint,
}: {
  htmlFor: string;
  children: ReactNode;
  flagged?: string | false;
  hint?: string;
}) {
  const label = (
    <label htmlFor={htmlFor} className="text-[13px] font-semibold text-ink-soft whitespace-nowrap">
      <span className={flagged ? 'hl text-ink' : ''}>{children}</span>
    </label>
  );
  // A long flag message goes under the label so the label never wraps.
  if (flagged && flagged.length > 28) {
    return (
      <div className="mb-1.5">
        {label}
        <p className="mt-0.5 text-[13px] leading-snug text-hi-deep font-medium">{flagged}</p>
      </div>
    );
  }
  return (
    <div className="flex items-baseline justify-between gap-3 mb-1.5">
      {label}
      {flagged ? (
        <span className="text-[12px] text-hi-deep font-medium text-right">{flagged}</span>
      ) : hint ? (
        <span className="text-[12px] text-muted text-right">{hint}</span>
      ) : null}
    </div>
  );
}

export const inputClass =
  'w-full min-h-[50px] px-3.5 rounded-xl bg-slip border-[1.5px] border-rule text-ink placeholder:text-muted/70 focus:border-carbon focus:outline-none';

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  name,
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (v: T) => void;
  name: string;
}) {
  return (
    <div role="radiogroup" aria-label={name} className="grid gap-1 p-1 rounded-xl bg-rule/60" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(opt.value)}
            className={`min-h-[44px] px-2 rounded-lg text-[14px] font-semibold leading-tight transition-colors ${
              active ? 'bg-slip text-ink shadow-[0_1px_2px_rgba(20,24,48,0.12)]' : 'text-ink-soft hover:text-ink active:bg-slip/60'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

export function Wordmark({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2.5 font-extrabold tracking-tight text-[20px] ${className}`} style={{ fontStretch: '112%' }}>
      {/* The mark alone: the name is already written beside it. */}
      <img src="/icon.svg" alt="" aria-hidden="true" width={36} height={36} className="w-9 h-9 rounded-[10px] shrink-0" />
      KepThat
    </span>
  );
}

/** Explains that sample receipts are only a preview and never go into reports. */
export function SampleNotice({ children }: { children: ReactNode }) {
  return <p className="mt-3 rounded-xl bg-carbon-wash text-carbon-deep px-3.5 py-2.5 text-[14px] leading-snug font-medium">{children}</p>;
}
