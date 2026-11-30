import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FakeHostStore } from './hostDbFake';
import { INBOX_PASS_MAX, INBOX_TEXT_CHARS, forgetInbox, inboxPath, readInboxDocs, setInboxHandler, watchInbox, type InboxItem, type InboxWatcher } from './hostInbox';

const PATH = inboxPath('u1');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const settle = () => sleep(30);

function snap(id: string, data: Record<string, unknown>) {
  return { id, exists: true, data: () => data };
}

describe('readInboxDocs', () => {
  it('keeps valid lines oldest first, cuts long text, and names the ones with no text', () => {
    const { items, malformed } = readInboxDocs([
      snap('b', { text: 'second', at: '2026-11-26T10:00:00Z', from: 'siri' }),
      snap('a', { text: '  first  ', at: '2026-11-26T09:00:00Z', extra: 1 }),
      snap('c', { text: 'x'.repeat(INBOX_TEXT_CHARS + 50), at: '2026-11-26T11:00:00Z', from: 7 }),
      snap('d', { at: '2026-11-26T08:00:00Z' }),
      snap('e', { text: '   ' }),
      snap('f', { text: 42 }),
    ]);
    expect(items.map((i) => i.id)).toEqual(['a', 'b', 'c']);
    expect(items[0]).toEqual({ id: 'a', text: 'first', at: '2026-11-26T09:00:00Z' });
    expect(items[1]!.from).toBe('siri');
    expect(items[2]!.text.length).toBe(INBOX_TEXT_CHARS);
    expect(items[2]!.from).toBeUndefined();
    expect(malformed.sort()).toEqual(['d', 'e', 'f']);
  });
});

describe('watchInbox', () => {
  let store: FakeHostStore;
  let kept: InboxItem[];
  let watchers: InboxWatcher[];

  const keepAll = async (item: InboxItem) => void kept.push(item);
  const watch = (opts: { holder?: string; canKeep?: () => boolean } = {}, device = store.device()) => {
    const w = watchInbox({ db: device.db, userId: 'u1' }, opts);
    watchers.push(w);
    return w;
  };
  const put = (id: string, data: Record<string, unknown>) => store.write(`${PATH}/${id}`, data);

  beforeEach(() => {
    store = new FakeHostStore();
    kept = [];
    watchers = [];
    forgetInbox();
    setInboxHandler(null);
  });

  afterEach(() => {
    for (const w of watchers) w.stop();
    setInboxHandler(null);
  });

  it('hands lines to the handler oldest first and deletes each once kept', async () => {
    setInboxHandler(keepAll);
    store.docs.set(`${PATH}/late`, { text: 'buy milk', at: '2026-11-26T10:00:00Z' });
    store.docs.set(`${PATH}/early`, { text: 'call Kavan', at: '2026-11-26T09:00:00Z', from: 'siri' });
    const w = watch();
    await settle();
    expect(kept.map((k) => k.text)).toEqual(['call Kavan', 'buy milk']);
    expect(kept[0]!.from).toBe('siri');
    expect(store.inCollection(PATH)).toEqual([]);
    expect(w.stats.kept).toBe(2);
    // One written later arrives through the listener.
    await put('next', { text: 'gym at 7', at: '2026-11-26T11:00:00Z' });
    await settle();
    expect(kept.map((k) => k.text)).toEqual(['call Kavan', 'buy milk', 'gym at 7']);
  });

  it('keeps nothing while another device holds the lease', async () => {
    setInboxHandler(keepAll);
    store.refuseLeases = true;
    store.docs.set(`${PATH}/a`, { text: 'one', at: '2026-11-26T09:00:00Z' });
    const w = watch();
    await settle();
    expect(kept).toEqual([]);
    expect(store.inCollection(PATH)).toHaveLength(1);
    expect(w.stats.refused).toBe(1);
  });

  it('two open devices keep each line once', async () => {
    let calls = 0;
    setInboxHandler(async (item) => {
      calls++;
      await sleep(5);
      kept.push(item);
    });
    const laptop = watch({ holder: 'laptop' });
    const phone = watch({ holder: 'phone' });
    await settle();
    forgetInbox(); // two pages, not one: each has its own memory of what it kept
    await put('a', { text: 'one', at: '2026-11-26T09:00:00Z' });
    await sleep(80);
    expect(calls).toBe(1);
    // The lease is what kept the second one off it: it was asked while the first still held the line.
    expect(laptop.stats.refused + phone.stats.refused).toBe(1);
    expect(store.inCollection(PATH)).toEqual([]);
  });

  it('a handler that rejects leaves the item for the next try', async () => {
    let fail = true;
    setInboxHandler(async (item) => {
      if (fail) throw new Error('not now');
      kept.push(item);
    });
    store.docs.set(`${PATH}/a`, { text: 'one', at: '2026-11-26T09:00:00Z' });
    const w = watch({ holder: 'h' });
    await settle();
    expect(kept).toEqual([]);
    expect(store.inCollection(PATH)).toHaveLength(1);
    expect(w.stats.failed).toBe(1);
    fail = false;
    // The next snapshot (another line arriving) tries again.
    await put('b', { text: 'two', at: '2026-11-26T10:00:00Z' });
    await settle();
    expect(kept.map((k) => k.text)).toEqual(['one', 'two']);
    expect(store.inCollection(PATH)).toEqual([]);
  });

  it('with no handler yet, lines wait and are handed over when one registers', async () => {
    store.docs.set(`${PATH}/a`, { text: 'one', at: '2026-11-26T09:00:00Z' });
    watch();
    await settle();
    expect(store.inCollection(PATH)).toHaveLength(1);
    setInboxHandler(keepAll);
    await settle();
    expect(kept.map((k) => k.text)).toEqual(['one']);
    expect(store.inCollection(PATH)).toEqual([]);
  });

  it('waits while this browser may not keep lines, and keeps them on a poke once it may', async () => {
    setInboxHandler(keepAll);
    let may = false;
    store.docs.set(`${PATH}/a`, { text: 'one', at: '2026-11-26T09:00:00Z' });
    const w = watch({ canKeep: () => may });
    await settle();
    expect(kept).toEqual([]);
    may = true;
    w.poke();
    await settle();
    expect(kept.map((k) => k.text)).toEqual(['one']);
  });

  it('deletes and counts a document with no text, and never hands it over', async () => {
    setInboxHandler(keepAll);
    store.docs.set(`${PATH}/bad`, { at: '2026-11-26T09:00:00Z', note: 'no text' });
    store.docs.set(`${PATH}/good`, { text: 'fine', at: '2026-11-26T10:00:00Z' });
    const w = watch();
    await settle();
    expect(kept.map((k) => k.id)).toEqual(['good']);
    expect(store.inCollection(PATH)).toEqual([]);
    expect(w.stats.malformed).toBe(1);
  });

  it('never keeps the same id twice in one page life', async () => {
    setInboxHandler(keepAll);
    watch();
    await settle();
    await put('same', { text: 'one', at: '2026-11-26T09:00:00Z' });
    await settle();
    await put('same', { text: 'one again', at: '2026-11-26T09:00:00Z' });
    await settle();
    expect(kept.map((k) => k.text)).toEqual(['one']);
    expect(store.inCollection(PATH)).toEqual([]);
  });

  it(`keeps at most ${INBOX_PASS_MAX} a pass; the rest come with the next snapshot`, async () => {
    const byPass = new Map<number, number>();
    let w: InboxWatcher | undefined;
    setInboxHandler(async (item) => {
      const p = w?.stats.passes ?? 0;
      byPass.set(p, (byPass.get(p) ?? 0) + 1);
      kept.push(item);
    });
    for (let i = 0; i < 25; i++) store.docs.set(`${PATH}/i${String(i).padStart(2, '0')}`, { text: `line ${i}`, at: `2026-11-26T09:${String(i).padStart(2, '0')}:00Z` });
    w = watch();
    await sleep(120);
    expect(kept.map((k) => k.text)).toEqual(Array.from({ length: 25 }, (_, i) => `line ${i}`));
    expect(byPass.size).toBeGreaterThanOrEqual(2);
    expect(Math.max(...byPass.values())).toBe(INBOX_PASS_MAX);
  });

  it('on a runtime with no listener, reads the inbox on start and when a handler registers', async () => {
    store.docs.set(`${PATH}/a`, { text: 'one', at: '2026-11-26T09:00:00Z' });
    const legacy = store.device({ legacy: true });
    // An older runtime with a collection that cannot listen: still read with get().
    const db = { ...legacy.db, collection: (p: string) => ({ ...store.device().db.collection!(p), onSnapshot: undefined }) };
    const w = watchInbox({ db, userId: 'u1' });
    watchers.push(w);
    await settle();
    expect(kept).toEqual([]);
    setInboxHandler(keepAll);
    await settle();
    expect(kept.map((k) => k.text)).toEqual(['one']);
  });

  it('stops listening on stop', async () => {
    setInboxHandler(keepAll);
    const w = watch();
    await settle();
    w.stop();
    await put('a', { text: 'one', at: '2026-11-26T09:00:00Z' });
    await settle();
    expect(kept).toEqual([]);
    expect(store.listenerCount()).toBe(0);
  });
});
