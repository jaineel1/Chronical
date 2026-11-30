/**
 * Photos the player sends to Claude from the console: decoded here and re-encoded as a JPEG no longer
 * than 1600px on its longer side (which also turns an iPhone HEIC into something the host takes, where
 * the browser can decode it), with a small thumbnail kept on this device so the talk can show what was
 * sent. The photo itself is never stored: it goes with one call and is gone.
 *
 * The drawing is behind `PhotoCodec`, so the logic is tested with a fake; `browserCodec` is the real one.
 */
import { PHOTO_ID } from '@/lib/prompt/talk';

export const PHOTO_MAX_SIDE = 1600;
export const PHOTO_QUALITY = 0.88;
export const THUMB_SIDE = 256;
export const THUMB_QUALITY = 0.8;
/** Thumbnails kept on this device, newest last. */
export const THUMBS_KEPT = 30;
export const THUMBS_KEY = 'chronicle.console.photoThumbs';

export const UNREADABLE_PHOTO = 'That file could not be opened as a photo here, so it was not added. Try a JPEG or PNG.';

export interface PreparedPhoto {
  id: string;
  /** The JPEG that goes to Claude. */
  blob: Blob;
  /** A small JPEG as a data URL, for the talk. */
  thumb: string;
}

export interface DecodedImage {
  width: number;
  height: number;
  close?(): void;
}

export interface PhotoCodec<T extends DecodedImage = DecodedImage> {
  /** Rejects when the browser cannot read the file. */
  decode(file: Blob): Promise<T>;
  toBlob(image: T, width: number, height: number, quality: number): Promise<Blob>;
  toDataUrl(image: T, width: number, height: number, quality: number): string;
}

/** The size that fits `max` on the longer side; never larger than the photo. */
export function fitWithin(width: number, height: number, max: number): { width: number; height: number } {
  const long = Math.max(width, height);
  if (!(long > max)) return { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) };
  const k = max / long;
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}

/** A short id: 10 letters and digits. */
export function newPhotoId(): string {
  const abc = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = new Uint8Array(10);
  try {
    crypto.getRandomValues(bytes);
  } catch {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => abc[b % abc.length]).join('');
}

/** True for what a picker, a paste or a drop hands over that may be a photo. */
export function looksLikeImage(file: Blob & { name?: string }): boolean {
  return file.type.startsWith('image/') || /\.(heic|heif|jpe?g|png|webp|gif)$/i.test(file.name ?? '');
}

export async function preparePhoto<T extends DecodedImage>(file: Blob, codec: PhotoCodec<T>, id = newPhotoId()): Promise<PreparedPhoto> {
  let image: T;
  try {
    image = await codec.decode(file);
  } catch {
    throw new Error(UNREADABLE_PHOTO);
  }
  try {
    if (!(image.width > 0 && image.height > 0)) throw new Error(UNREADABLE_PHOTO);
    const big = fitWithin(image.width, image.height, PHOTO_MAX_SIDE);
    const small = fitWithin(image.width, image.height, THUMB_SIDE);
    const blob = await codec.toBlob(image, big.width, big.height, PHOTO_QUALITY);
    const thumb = codec.toDataUrl(image, small.width, small.height, THUMB_QUALITY);
    return { id, blob, thumb };
  } catch {
    throw new Error(UNREADABLE_PHOTO);
  } finally {
    image.close?.();
  }
}

/* ------------------------------------------------------------------ */
/* The browser's codec                                                  */
/* ------------------------------------------------------------------ */

interface BrowserImage extends DecodedImage {
  source: CanvasImageSource;
}

function canvasOf(image: BrowserImage, width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No canvas');
  // A transparent PNG would turn black as a JPEG: lay it on white.
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(image.source, 0, 0, width, height);
  return canvas;
}

function decodeWithImg(file: Blob): Promise<BrowserImage> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight, source: img, close: () => URL.revokeObjectURL(url) });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('undecodable'));
    };
    img.src = url;
  });
}

export const browserCodec: PhotoCodec<BrowserImage> = {
  async decode(file) {
    if (typeof createImageBitmap === 'function') {
      try {
        const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
        return { width: bmp.width, height: bmp.height, source: bmp, close: () => bmp.close() };
      } catch {
        /* Safari reads HEIC through <img> where createImageBitmap may not */
      }
    }
    return decodeWithImg(file);
  },
  toBlob(image, width, height, quality) {
    const canvas = canvasOf(image, width, height);
    return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode'))), 'image/jpeg', quality));
  },
  toDataUrl(image, width, height, quality) {
    return canvasOf(image, width, height).toDataURL('image/jpeg', quality);
  },
};

/* ------------------------------------------------------------------ */
/* Thumbnails kept on this device                                       */
/* ------------------------------------------------------------------ */

type Store = Pick<Storage, 'getItem' | 'setItem'>;

function local(): Store | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

interface ThumbRow {
  id: string;
  url: string;
}

function readRows(store: Store | null): ThumbRow[] {
  if (!store) return [];
  try {
    const raw = JSON.parse(store.getItem(THUMBS_KEY) ?? '[]') as unknown;
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (r): r is ThumbRow => !!r && typeof (r as ThumbRow).id === 'string' && typeof (r as ThumbRow).url === 'string' && (r as ThumbRow).url.startsWith('data:image/'),
    );
  } catch {
    return [];
  }
}

/** The thumbnail of a photo sent from this device; undefined when it is not here (another device, or cleared). */
export function readThumb(id: string, store: Store | null = local()): string | undefined {
  return readRows(store).find((r) => r.id === id)?.url;
}

/**
 * Keeps a thumbnail, newest last, at most `THUMBS_KEPT`. When storage is full the oldest go first until
 * it fits; with no storage at all nothing is kept and the talk shows a "Photo" chip instead.
 */
export function saveThumb(id: string, url: string, store: Store | null = local()): boolean {
  if (!store || !PHOTO_ID.test(id) || !url.startsWith('data:image/')) return false;
  let rows = [...readRows(store).filter((r) => r.id !== id), { id, url }].slice(-THUMBS_KEPT);
  while (rows.length) {
    try {
      store.setItem(THUMBS_KEY, JSON.stringify(rows));
      return true;
    } catch {
      rows = rows.slice(1);
    }
  }
  return false;
}
