import { describe, expect, it, vi } from 'vitest';
import {
  PHOTO_MAX_SIDE,
  THUMBS_KEPT,
  THUMBS_KEY,
  UNREADABLE_PHOTO,
  fitWithin,
  newPhotoId,
  preparePhoto,
  readThumb,
  saveThumb,
  type DecodedImage,
  type PhotoCodec,
} from './photos';

function fakeCodec(size: { width: number; height: number } | null) {
  const close = vi.fn();
  const codec: PhotoCodec<DecodedImage> = {
    decode: vi.fn(async () => {
      if (!size) throw new Error('cannot decode');
      return { ...size, close };
    }),
    toBlob: vi.fn(async (_i, w, h, q) => new Blob([`${w}x${h}@${q}`], { type: 'image/jpeg' })),
    toDataUrl: vi.fn((_i, w, h) => `data:image/jpeg;base64,${w}x${h}`),
  };
  return { codec, close };
}

class MemStore {
  data = new Map<string, string>();
  limit = Infinity;
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    if (v.length > this.limit) throw new DOMException('full', 'QuotaExceededError');
    this.data.set(k, v);
  }
}

describe('preparing a photo', () => {
  it('re-encodes as a JPEG with the longer side at most 1600px, and makes a 256px thumbnail', async () => {
    const { codec, close } = fakeCodec({ width: 4032, height: 3024 });
    const p = await preparePhoto(new Blob(['x'], { type: 'image/heic' }), codec, 'abc123');
    expect(p.id).toBe('abc123');
    expect(p.blob.type).toBe('image/jpeg');
    expect(codec.toBlob).toHaveBeenCalledWith(expect.anything(), 1600, 1200, 0.88);
    expect(p.thumb).toBe('data:image/jpeg;base64,256x192');
    expect(close).toHaveBeenCalled();
  });

  it('never enlarges a small photo', () => {
    expect(fitWithin(800, 600, PHOTO_MAX_SIDE)).toEqual({ width: 800, height: 600 });
    expect(fitWithin(1000, 3000, 1600)).toEqual({ width: 533, height: 1600 });
  });

  it('a file the browser cannot decode gets a plain message', async () => {
    const { codec } = fakeCodec(null);
    await expect(preparePhoto(new Blob(['x']), codec)).rejects.toThrow(UNREADABLE_PHOTO);
  });

  it('gives short ids', () => {
    const id = newPhotoId();
    expect(id).toMatch(/^[a-z0-9]{10}$/);
    expect(newPhotoId()).not.toBe(id);
  });
});

describe('the thumbnail store', () => {
  it('keeps the last 30, oldest dropped first', () => {
    const store = new MemStore();
    for (let i = 0; i < THUMBS_KEPT + 5; i++) saveThumb(`p${i}`, `data:image/jpeg;base64,${i}`, store);
    expect(readThumb('p0', store)).toBeUndefined();
    expect(readThumb('p4', store)).toBeUndefined();
    expect(readThumb('p5', store)).toBe('data:image/jpeg;base64,5');
    expect(readThumb(`p${THUMBS_KEPT + 4}`, store)).toBeDefined();
    expect((JSON.parse(store.getItem(THUMBS_KEY)!) as unknown[]).length).toBe(THUMBS_KEPT);
  });

  it('when storage is full drops the oldest until the new one fits', () => {
    const store = new MemStore();
    saveThumb('a', `data:image/jpeg;base64,${'a'.repeat(100)}`, store);
    saveThumb('b', `data:image/jpeg;base64,${'b'.repeat(100)}`, store);
    store.limit = 300;
    expect(saveThumb('c', `data:image/jpeg;base64,${'c'.repeat(100)}`, store)).toBe(true);
    expect(readThumb('a', store)).toBeUndefined();
    expect(readThumb('c', store)).toBeDefined();
    store.limit = 10;
    expect(saveThumb('d', 'data:image/jpeg;base64,dd', store)).toBe(false);
  });

  it('with no storage, or storage that throws, nothing breaks', () => {
    expect(saveThumb('a', 'data:image/jpeg;base64,x', null)).toBe(false);
    expect(readThumb('a', null)).toBeUndefined();
    const broken = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    };
    expect(readThumb('a', broken)).toBeUndefined();
    expect(saveThumb('a', 'data:image/jpeg;base64,x', broken)).toBe(false);
    const junk = new MemStore();
    junk.data.set(THUMBS_KEY, '{not json');
    expect(readThumb('a', junk)).toBeUndefined();
  });
});
