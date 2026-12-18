import { useCallback, useRef, useState } from 'react';
import type { ReceiptFormValues, UserProfile } from '../types/receipt';
import {
  ScanQuotaError,
  ScanTimeoutError,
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

/** A photo whose saving and cloud backup were started before the AI finished reading it. */
export interface PreparedPhoto {
  receiptId: string;
  /** Saving the photo on this phone. */
  local: Promise<void>;
  /** Backing the photo up to the cloud; null if the backup failed. */
  backup: Promise<{ url: string; path: string } | null>;
}

interface Options {
  profile: UserProfile | null;
  homeCurrency: string;
  scansLeft: number;
  preparePhoto: (imageDataUrl: string) => PreparedPhoto;
  saveReceipt: (form: ReceiptFormValues, imageDataUrl: string | null, prepared?: PreparedPhoto) => Promise<void>;
  onScanCounted: (count: number) => void;
}

// How many receipts are read at the same time when someone snaps a stack.
const MAX_PARALLEL = 4;

/**
 * Batch capture: each photo starts saving and backing up as soon as it is shrunk, is read by
 * the AI scanner at the same time, and lands in Check for a quick confirm. If the scan fails or
 * runs out of time, the photo is still saved so nothing is lost.
 */
export function useCaptureQueue({ profile, homeCurrency, scansLeft, preparePhoto, saveReceipt, onScanCounted }: Options) {
  const [items, setItems] = useState<CaptureItem[]>([]);
  const pending = useRef<Array<{ id: string; file: File }>>([]);
  const running = useRef(0);
  const scansLeftRef = useRef(scansLeft);
  scansLeftRef.current = scansLeft;
  const optsRef = useRef({ profile, homeCurrency, preparePhoto, saveReceipt, onScanCounted });
  optsRef.current = { profile, homeCurrency, preparePhoto, saveReceipt, onScanCounted };

  const update = (id: string, patch: Partial<CaptureItem>) =>
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));

  const processOne = useCallback(async (id: string, file: File) => {
    const {
      profile: p,
      homeCurrency: cur,
      preparePhoto: prepare,
      saveReceipt: save,
      onScanCounted: counted,
    } = optsRef.current;
    let image: { base64: string; mimeType: string } | null = null;
    let prepared: PreparedPhoto | undefined;
    try {
      image = await compressReceiptImage(file);
      update(id, { status: 'reading', thumb: image.mimeType === 'application/pdf' ? null : image.base64 });
      // Save and back up the photo now, while the AI reads it, rather than after.
      prepared = prepare(image.base64);

      if (scansLeftRef.current <= 0) throw new ScanQuotaError('No AI scans left this month.');
      const scan = await scanReceiptImage(image.base64, image.mimeType);
      scansLeftRef.current -= 1;
      if (typeof scan.ocrScansThisMonth === 'number') counted(scan.ocrScansThisMonth);
      const form = await formFromScan(scan, p, cur);
      await save({ ...form, hasLocalImage: true }, image.base64, prepared);
      update(id, { status: 'saved', vendor: form.vendor, amount: form.amount });
    } catch (err) {
      if (!image) {
        update(id, { status: 'failed', message: err instanceof Error ? err.message : 'Could not read that file.' });
        return;
      }
      // Keep the photo even when the scan didn't work, so the receipt is never lost.
      const outOfScans = err instanceof ScanQuotaError;
      const tooSlow = err instanceof ScanTimeoutError;
      try {
        const form = blankReceiptForm(p, cur);
        await save(
          {
            ...form,
            vendor: 'Receipt photo',
            notes: outOfScans
              ? 'Saved without an AI scan (monthly scans used up). Add the details.'
              : tooSlow
                ? 'The scan took too long on this one. Add the details.'
                : 'The scan couldn’t read this one. Add the details.',
            hasLocalImage: true,
          },
          image.base64,
          prepared
        );
        update(id, {
          status: 'photo_only',
          message: outOfScans
            ? 'Saved. Out of AI scans, so add the details yourself.'
            : tooSlow
              ? 'Saved. The scan took too long, so add the details yourself.'
              : 'Saved. Add the details yourself.',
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
      const added: CaptureItem[] = list.map(() => ({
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
