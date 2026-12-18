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

export function CaptureTray({ open, items, currency, scansLeft, onTakeAnother, onPickPhotos, onTypeIt, onReview, onClose }: CaptureTrayProps) {
  const reading = items.filter((i) => i.status === 'queued' || i.status === 'reading').length;
  const done = items.filter((i) => i.status === 'saved' || i.status === 'photo_only').length;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={items.length === 0 ? 'Scan receipts' : reading > 0 ? `Reading ${reading} receipt${reading > 1 ? 's' : ''}` : `${done} ready to check`}
      labelledBy="capture-title"
      footer={
        <div className="grid grid-cols-2 gap-2.5">
          <button type="button" onClick={onTakeAnother} className="min-h-[56px] rounded-2xl bg-carbon text-white font-semibold text-[16px] flex items-center justify-center gap-2">
            <Camera className="w-5 h-5" /> {items.length ? 'Take another' : 'Take photo'}
          </button>
          <button
            type="button"
            onClick={done > 0 ? onReview : onPickPhotos}
            className="min-h-[56px] rounded-2xl border-[1.5px] border-ink/15 bg-slip font-semibold text-[16px] flex items-center justify-center gap-2"
          >
            {done > 0 ? (
              <>Check {done} now</>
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
            Take one photo per receipt. Keep going if you have a stack: each one is saved right away and read in the background.
          </p>
          <div className="flex flex-col gap-1">
            <button type="button" onClick={onPickPhotos} className="min-h-[52px] text-left flex items-center gap-3 text-[16px] font-semibold">
              <ImagePlus className="w-5 h-5 text-carbon" /> Choose several from your photos or files
            </button>
            <button type="button" onClick={onTypeIt} className="min-h-[52px] text-left flex items-center gap-3 text-[16px] font-semibold">
              <FileText className="w-5 h-5 text-carbon" /> Type one in without a photo
            </button>
          </div>
          <p className="text-[13px] text-muted">{scansLeft > 0 ? `${scansLeft} AI scans left this month.` : 'AI scans are used up this month. Photos still save; you fill in the details.'}</p>
        </div>
      ) : (
        <ul className="grid grid-cols-3 gap-2.5 pt-2" aria-live="polite">
          {items.map((it) => (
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
                ) : it.status === 'saved' ? (
                  <span className="block">
                    <span className="flex items-center gap-1 font-semibold min-w-0">
                      <Check className="w-3.5 h-3.5 text-carbon shrink-0" />
                      <span className="truncate min-w-0">{it.vendor}</span>
                    </span>
                    <span className="figures text-ink-soft">{formatCurrency(it.amount ?? 0, currency)}</span>
                  </span>
                ) : (
                  <span className={`flex items-start gap-1 font-semibold ${it.status === 'failed' ? 'text-dupe-ink' : 'text-hi-deep'}`}>
                    <TriangleAlert className="w-3.5 h-3.5 shrink-0 mt-px" /> {it.status === 'failed' ? 'Not saved' : 'Needs details'}
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}
