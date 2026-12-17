import { useCallback, useRef, useState } from 'react';
import type { ReceiptFormValues, UserProfile } from '../types/receipt';
import {
  ScanQuotaError,
  blankReceiptForm,
  compressReceiptImage,
  formFromScan,
  scanReceiptImage,
} from '../lib/receiptCapture';

export type CaptureStatus = 'queued' | 'reading' | 'saved' | 'photo_only' | 'failed';

export interface CaptureItem {
  id: string;
  thumb: string | null;
  status: CaptureStatus;
  vendor?: string;
  amount?: number;
  message?: string;
}

interface Options {
  profile: UserProfile | null;
  homeCurrency: string;
  scansLeft: number;
  saveReceipt: (form: ReceiptFormValues, imageDataUrl: string | null) => Promise<void>;
  onScanCounted: (count: number) => void;
}

const MAX_PARALLEL = 2;

/**
 * Batch capture: every photo is saved straight away (so nothing is lost if the scan fails),
 * read by the AI scanner in the background, and lands in Check for a quick confirm.
 */
export function useCaptureQueue({ profile, homeCurrency, scansLeft, saveReceipt, onScanCounted }: Options) {
  const [items, setItems] = useState<CaptureItem[]>([]);
  const pending = useRef<Array<{ id: string; file: File }>>([]);
  const running = useRef(0);
  const scansLeftRef = useRef(scansLeft);
  scansLeftRef.current = scansLeft;
  const optsRef = useRef({ profile, homeCurrency, saveReceipt, onScanCounted });
  optsRef.current = { profile, homeCurrency, saveReceipt, onScanCounted };

  const update = (id: string, patch: Partial<CaptureItem>) =>
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));

  const processOne = useCallback(async (id: string, file: File) => {
    const { profile: p, homeCurrency: cur, saveReceipt: save, onScanCounted: counted } = optsRef.current;
    let image: { base64: string; mimeType: string } | null = null;
    try {
      image = await compressReceiptImage(file);
      update(id, { status: 'reading', thumb: image.mimeType === 'application/pdf' ? null : image.base64 });

      if (scansLeftRef.current <= 0) throw new ScanQuotaError('No AI scans left this month.');
      const scan = await scanReceiptImage(image.base64, image.mimeType);
      scansLeftRef.current -= 1;
      if (typeof scan.ocrScansThisMonth === 'number') counted(scan.ocrScansThisMonth);
      const form = await formFromScan(scan, p, cur);
      await save({ ...form, hasLocalImage: true }, image.base64);
      update(id, { status: 'saved', vendor: form.vendor, amount: form.amount });
    } catch (err) {
      if (!image) {
        update(id, { status: 'failed', message: err instanceof Error ? err.message : 'Could not read that file.' });
        return;
      }
      // Keep the photo even when the scan didn't work, so the receipt is never lost.
      try {
        const form = blankReceiptForm(p, cur);
        await save(
          {
            ...form,
            vendor: 'Receipt photo',
            notes:
              err instanceof ScanQuotaError
                ? 'Saved without an AI scan (monthly scans used up). Add the details.'
                : 'The scan couldn’t read this one. Add the details.',
            hasLocalImage: true,
          },
          image.base64
        );
        update(id, {
          status: 'photo_only',
          message: err instanceof ScanQuotaError ? 'Saved. Out of AI scans, so add the details yourself.' : 'Saved. Add the details yourself.',
        });
      } catch (saveErr) {
        update(id, { status: 'failed', message: saveErr instanceof Error ? saveErr.message : 'Could not save.' });
      }
    }
  }, []);

  const pump = useCallback(() => {
    while (running.current < MAX_PARALLEL && pending.current.length > 0) {
      const next = pending.current.shift()!;
      running.current += 1;
      void processOne(next.id, next.file).finally(() => {
        running.current -= 1;
        pump();
      });
    }
  }, [processOne]);

  const addFiles = useCallback(
    (files: FileList | File[]) => {
      const list = Array.from(files).slice(0, 25);
      const added: CaptureItem[] = list.map((file) => ({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        thumb: null,
        status: 'queued',
      }));
      setItems((prev) => [...prev, ...added]);
      list.forEach((file, i) => pending.current.push({ id: added[i].id, file }));
      pump();
    },
    [pump]
  );

  const clearFinished = useCallback(() => {
    setItems((prev) => prev.filter((it) => it.status === 'queued' || it.status === 'reading'));
  }, []);

  const busy = items.some((it) => it.status === 'queued' || it.status === 'reading');
  return { items, addFiles, clearFinished, busy };
}
