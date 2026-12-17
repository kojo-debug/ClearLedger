import { deleteObject, getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { storage } from './firebase';
import { getLocalReceiptImage } from './localImageStore';

function parseDataUrl(dataUrl: string): { blob: Blob; mimeType: string; ext: string } {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) {
    throw new Error('Invalid receipt file format.');
  }
  const mimeType = match[1].toLowerCase();
  const base64 = match[2];
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const ext =
    mimeType === 'application/pdf'
      ? 'pdf'
      : mimeType.includes('png')
        ? 'png'
        : mimeType.includes('webp')
          ? 'webp'
          : 'jpg';
  return { blob: new Blob([bytes], { type: mimeType }), mimeType, ext };
}

export async function uploadReceiptImageToCloud(
  uid: string,
  receiptId: string,
  dataUrl: string
): Promise<{ url: string; path: string }> {
  const { blob, mimeType, ext } = parseDataUrl(dataUrl);
  const path = `users/${uid}/receipts/${receiptId}.${ext}`;
  const storageRef = ref(storage, path);
  await uploadBytes(storageRef, blob, {
    contentType: mimeType,
    customMetadata: {
      ownerId: uid,
      receiptId,
    },
  });
  const url = await getDownloadURL(storageRef);
  return { url, path };
}

export async function deleteReceiptImageFromCloud(cloudImagePath?: string): Promise<void> {
  if (!cloudImagePath) return;
  try {
    await deleteObject(ref(storage, cloudImagePath));
  } catch (err: unknown) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    if (code !== 'storage/object-not-found') {
      console.warn('Cloud image delete skipped:', err);
    }
  }
}

export async function resolveReceiptImageDataUrl(
  receiptId: string,
  cloudImageUrl?: string
): Promise<string | null> {
  const local = await getLocalReceiptImage(receiptId);
  if (local) return local;

  if (!cloudImageUrl) return null;
  try {
    const resp = await fetch(cloudImageUrl);
    if (!resp.ok) return null;
    const blob = await resp.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}
