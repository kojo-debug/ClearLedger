import { Camera, Check, FileText, ImagePlus, Loader2, TriangleAlert } from 'lucide-react';
import type { CaptureItem } from './useCaptureQueue';
import { formatCurrency } from '../lib/exportReports';
import { Sheet } from './ui';

interface CaptureTrayProps {
  open: boolean;
  items: CaptureItem[];
  currency: string;
  scansLeft: number;
  onTakeAnother: () => void;
  onPickPhotos: () => void;
  onTypeIt: () => void;
  onReview: () => void;
  onClose: () => void;
}

const MAX_PREVIEW_THUMBS = 24;

export function CaptureTray({
  open,
  items,
  currency,
  scansLeft,
  onTakeAnother,
  onPickPhotos,
  onTypeIt,
  onReview,
  onClose,
}: CaptureTrayProps) {
  const reading = items.filter((i) => i.status === 'queued' || i.status === 'reading').length;
  const savedAuto = items.filter((i) => i.status === 'saved' && !i.needsReview).length;
  const needsLook = items.filter((i) => i.status === 'photo_only' || (i.status === 'saved' && i.needsReview)).length;
  const failed = items.filter((i) => i.status === 'failed').length;

  const title =
    items.length === 0
      ? 'Scan receipts'
      : reading > 0
        ? `Scanning ${reading} of ${items.length}`
        : needsLook > 0
          ? `${savedAuto} saved · ${needsLook} unreadable`
          : `${savedAuto} receipt${savedAuto === 1 ? '' : 's'} saved`;

  // Show the most recent items so huge batches (e.g. 500 receipts) render smoothly on mobile.
  const visibleItems = items.length > MAX_PREVIEW_THUMBS ? items.slice(-MAX_PREVIEW_THUMBS) : items;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={title}
      labelledBy="capture-title"
      footer={
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onTakeAnother}
            className="min-h-[56px] rounded-2xl bg-carbon text-white font-semibold text-[16px] flex items-center justify-center gap-2 cursor-pointer"
          >
            <Camera className="w-5 h-5" /> {items.length ? 'Take another' : 'Take photo'}
          </button>
          <button
            type="button"
            onClick={
              reading === 0 && needsLook > 0
                ? onReview
                : savedAuto > 0 && reading === 0
                  ? onClose
                  : onPickPhotos
            }
            className="min-h-[56px] rounded-2xl border-[1.5px] border-ink/15 bg-slip font-semibold text-[16px] flex items-center justify-center gap-2 cursor-pointer"
          >
            {reading === 0 && needsLook > 0 ? (
              <>Fix {needsLook} unreadable</>
            ) : savedAuto > 0 && reading === 0 ? (
              <>Done</>
            ) : (
              <>
                <ImagePlus className="w-5 h-5" /> From photos
              </>
            )}
          </button>
        </div>
      }
    >
      {items.length === 0 ? (
        <div className="pt-2 space-y-4">
          <p className="text-[15px] text-ink-soft leading-snug">
            Take photos or upload a stack of receipts. KepThat extracts merchant, date, total, tax, and Schedule C category and saves them straight to your report—no typing needed.
          </p>
          <div className="flex flex-col gap-1">
            <button type="button" onClick={onPickPhotos} className="min-h-[52px] text-left flex items-center gap-3 text-[16px] font-semibold cursor-pointer">
              <ImagePlus className="w-5 h-5 text-carbon" /> Upload photos or PDFs in batch
            </button>
            <button type="button" onClick={onTypeIt} className="min-h-[52px] text-left flex items-center gap-3 text-[16px] font-semibold cursor-pointer">
              <FileText className="w-5 h-5 text-carbon" /> Add one manually without a photo
            </button>
          </div>
          <p className="text-[13px] text-muted">
            {scansLeft > 0
              ? `${scansLeft} AI scans left this month.`
              : 'AI scans are used up this month. Photos still save.'}
          </p>
        </div>
      ) : (
        <div className="pt-2 space-y-3">
          {items.length > MAX_PREVIEW_THUMBS && (
            <div className="rounded-xl bg-slip border border-rule px-3 py-2 text-[13px] flex flex-wrap items-center justify-between gap-2 figures">
              <span className="font-semibold text-ink">
                Batch: {savedAuto} saved{reading > 0 ? ` · ${reading} reading` : ''}
                {needsLook > 0 ? ` · ${needsLook} unreadable` : ''}
                {failed > 0 ? ` · ${failed} failed` : ''}
              </span>
              <span className="text-muted">Showing latest {MAX_PREVIEW_THUMBS}</span>
            </div>
          )}

          <ul className="grid grid-cols-3 gap-2.5" aria-live="polite">
            {visibleItems.map((it) => (
              <li key={it.id} className="relative aspect-[3/4] rounded-xl overflow-hidden bg-slip border border-rule">
                {it.thumb ? (
                  <img src={it.thumb} alt="" className="absolute inset-0 w-full h-full object-cover" />
                ) : (
                  <div className="absolute inset-0 flex items-center justify-center text-muted">
                    <FileText className="w-6 h-6" />
                  </div>
                )}
                {it.status === 'reading' && (
                  <div className="absolute inset-0 overflow-hidden" aria-hidden="true">
                    <div className="scan-line absolute inset-x-0 top-0 h-full animate-[scan-line_1.4s_ease-in-out_infinite_alternate]">
                      <div className="h-[3px] bg-carbon shadow-[0_0_12px_2px_rgba(44,52,201,0.6)]" />
                    </div>
                  </div>
                )}
                <div className="absolute inset-x-0 bottom-0 bg-white/95 px-2 py-1.5 text-[12px] leading-tight">
                  {it.status === 'queued' || it.status === 'reading' ? (
                    <span className="flex items-center gap-1 font-semibold text-ink-soft">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" /> {it.status === 'queued' ? 'Waiting' : 'Reading'}
                    </span>
                  ) : it.status === 'saved' && !it.needsReview ? (
                    <span className="block">
                      <span className="flex items-center gap-1 font-semibold min-w-0">
                        <Check className="w-3.5 h-3.5 text-sage-deep shrink-0" />
                        <span className="truncate min-w-0">{it.vendor}</span>
                      </span>
                      <span className="figures text-ink-soft">{formatCurrency(it.amount ?? 0, currency)}</span>
                    </span>
                  ) : (
                    <span className={`flex items-start gap-1 font-semibold ${it.status === 'failed' ? 'text-dupe-ink' : 'text-hi-deep'}`}>
                      <TriangleAlert className="w-3.5 h-3.5 shrink-0 mt-px" />{' '}
                      {it.status === 'failed' ? 'Not saved' : 'Unreadable'}
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Sheet>
  );
}
