/**
 * The inbox: lines that arrive from OUTSIDE the page. Claude in another conversation (a Siri "Ask
 * Claude", a normal chat, a scheduled task) writes a small document under the player's own path in
 * the Claude-account store; this page picks it up, keeps it as a jot in today's talk, and deletes it.
 *
 * Where: data/users/<id>/inbox/items/<any id>   { text: string, at: ISO time, from?: string }
 *
 * This file holds the contract between the two halves. The store half (watching, leasing, deleting)
 * lives here; the console registers HOW a line is kept with `setInboxHandler`, so this file never
 * imports the console.
 */
import type { HostDb } from '@/lib/claude/host';

export interface InboxItem {
  id: string;
  text: string;
  at: string;
  /** Where it came from, as the writer said: 'siri', 'chat', 'task'. Shown, never trusted. */
  from?: string;
}

/** Keeps one line (as a jot). Resolves when it is safely stored; rejects to leave the item in the inbox. */
export type InboxHandler = (item: InboxItem) => Promise<void>;

/** The longest line kept; the rest is cut. Inbox text is untrusted plain text. */
export const INBOX_TEXT_CHARS = 500;

let handler: InboxHandler | null = null;
const listeners = new Set<() => void>();

/** The console registers how a line is kept, and passes null when it goes away. */
export function setInboxHandler(next: InboxHandler | null): void {
  handler = next;
  if (next) for (const l of [...listeners]) l();
}

export function getInboxHandler(): InboxHandler | null {
  return handler;
}

/** Called whenever a handler is registered: the watcher uses it to hand over lines that were waiting. */
export function onInboxHandler(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/* ------------------------------ the store half ------------------------------ */

/** How long a page holds an item while it keeps it, so another open device leaves it alone. */
export const INBOX_LEASE_MS = 20_000;
/** Items kept in one pass; the rest wait for the next snapshot. */
export const INBOX_PASS_MAX = 20;
/** The longest `from` kept. */
const INBOX_FROM_CHARS = 40;

/** This tab, as a lease holder. */
const TAB_HOLDER = `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** Ids kept on this page, so the same id is never kept twice in one page life. */
const keptIds = new Set<string>();

/** For tests: forget which ids this page kept. */
export function forgetInbox(): void {
  keptIds.clear();
}

export function inboxPath(userId: string): string {
  return `data/users/${userId}/inbox/items`;
}

interface InboxDoc {
  id?: string;
  exists?: boolean;
  data(): Record<string, unknown> | undefined;
}

/**
 * The documents of a snapshot, read: the valid items in the order they were written (`at`, then id),
 * and the ids of documents with no text, which are thrown away. Pure.
 */
export function readInboxDocs(docs: readonly InboxDoc[]): { items: InboxItem[]; malformed: string[] } {
  const items: InboxItem[] = [];
  const malformed: string[] = [];
  for (const d of docs) {
    const id = typeof d.id === 'string' ? d.id : '';
    if (!id || d.exists === false) continue;
    const data = d.data() ?? {};
    const text = typeof data.text === 'string' ? data.text.trim().slice(0, INBOX_TEXT_CHARS).trim() : '';
    if (!text) {
      malformed.push(id);
      continue;
    }
    const from = typeof data.from === 'string' && data.from.trim() ? data.from.trim().slice(0, INBOX_FROM_CHARS) : undefined;
    items.push({ id, text, at: typeof data.at === 'string' ? data.at : '', ...(from ? { from } : {}) });
  }
  items.sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
  return { items, malformed };
}

export interface InboxStats {
  /** Lines handed to the handler and deleted. */
  kept: number;
  /** Documents with no text, deleted. */
  malformed: number;
  /** Items another device held a lease on. */
  refused: number;
  /** Items the handler rejected; left for the next try. */
  failed: number;
  passes: number;
}

export interface InboxWatcher {
  stop(): void;
  /** Look at what is waiting again now (after `canKeep` may have turned true). */
  poke(): void;
  readonly stats: InboxStats;
}

/** The parts of the save's store the inbox needs (structurally a HostStore). */
export interface InboxStore {
  db: HostDb;
  userId: string;
}

/**
 * Watches the player's inbox: subscribes once to `data/users/<id>/inbox/items` and, for each document,
 * validates it, takes a short lease on it (so two open devices do not both keep it), hands it to the
 * registered handler and deletes it once the handler resolved. A handler that rejects leaves the item
 * for the next try; with no handler yet the items wait and are handed over when one registers. Oldest
 * first, at most INBOX_PASS_MAX a pass. On a runtime with no listener the inbox is read once on start
 * and whenever a handler registers. Stop it with `stop()`.
 */
export function watchInbox(store: InboxStore, opts: { holder?: string; canKeep?: () => boolean } = {}): InboxWatcher {
  const holder = opts.holder ?? TAB_HOLDER;
  const canKeep = opts.canKeep ?? (() => true);
  const stats: InboxStats = { kept: 0, malformed: 0, refused: 0, failed: 0, passes: 0 };
  const path = inboxPath(store.userId);
  const collection = typeof store.db.collection === 'function' ? store.db.collection(path) : undefined;
  let stopped = false;
  let latest: InboxDoc[] | null = null;
  let busy = false;
  let again = false;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  /** Ids being deleted as malformed right now, so a snapshot meanwhile does not count them twice. */
  const dropping = new Set<string>();

  const doc = (id: string) => store.db.doc(`${path}/${id}`);

  const passOnce = async (docs: readonly InboxDoc[]) => {
    stats.passes++;
    const { items, malformed } = readInboxDocs(docs);
    for (const id of malformed) {
      if (stopped || dropping.has(id)) continue;
      dropping.add(id);
      stats.malformed++;
      await doc(id)
        .delete()
        .catch(() => undefined)
        .finally(() => dropping.delete(id));
    }
    const handler = getInboxHandler();
    // No handler yet, or this browser's game is not the one in the store: they wait (onInboxHandler, poke).
    if (!handler || !canKeep()) return;
    let leaseRefused = false;
    for (const item of items.slice(0, INBOX_PASS_MAX)) {
      if (stopped) return;
      const d = doc(item.id);
      if (keptIds.has(item.id)) {
        // Kept already on this page: the delete did not land. Try it again; never keep it twice.
        await d.delete().catch(() => undefined);
        continue;
      }
      if (typeof d.acquire === 'function') {
        let lease: { acquired: boolean } = { acquired: false };
        try {
          lease = await d.acquire({ holder, ttlMs: INBOX_LEASE_MS });
        } catch {
          lease = { acquired: false };
        }
        if (!lease.acquired) {
          stats.refused++;
          leaseRefused = true;
          continue;
        }
      }
      if (stopped) return;
      try {
        await handler(item);
      } catch {
        stats.failed++;
        continue;
      }
      keptIds.add(item.id);
      stats.kept++;
      await d.delete().catch(() => undefined);
    }
    // Another device held one: if it never deletes it, look again once its lease has run out.
    if (leaseRefused && !stopped) {
      clearTimeout(retryTimer);
      retryTimer = setTimeout(() => void refresh(), INBOX_LEASE_MS + 1000);
    }
  };

  const pass = async () => {
    if (stopped || !latest) return;
    if (busy) {
      again = true;
      return;
    }
    busy = true;
    try {
      do {
        again = false;
        await passOnce(latest);
      } while (again && !stopped);
    } catch (e) {
      console.warn('Chronicle inbox pass failed', e);
    } finally {
      busy = false;
    }
  };

  /** Read the inbox once (no listener, or a lease to look at again). */
  const refresh = async () => {
    if (stopped || !collection) return;
    try {
      latest = (await collection.get()).docs;
    } catch {
      return;
    }
    await pass();
  };

  let unsubscribe: (() => void) | null = null;
  if (collection && typeof collection.onSnapshot === 'function') {
    try {
      unsubscribe = collection.onSnapshot(
        (snap) => {
          latest = snap.docs;
          void pass();
        },
        () => {
          // The listener ended: the inbox is read again when a handler registers.
          unsubscribe = null;
        },
      );
    } catch {
      void refresh();
    }
  } else void refresh();

  const offHandler = onInboxHandler(() => {
    if (unsubscribe && latest) void pass();
    else void refresh();
  });

  return {
    stats,
    poke() {
      if (unsubscribe && latest) void pass();
      else void refresh();
    },
    stop() {
      stopped = true;
      clearTimeout(retryTimer);
      unsubscribe?.();
      unsubscribe = null;
      offHandler();
    },
  };
}

/**
 * For the e2e fake host only: when `window.claude.__testHooks` is true (the real host never sets it),
 * `window.__chronicleInbox.setInboxHandler` lets a test register a handler from the page before the
 * console registers its own.
 */
export function exposeInboxForTests(): void {
  const g = globalThis as { claude?: { __testHooks?: unknown }; __chronicleInbox?: unknown };
  if (g.claude?.__testHooks === true) g.__chronicleInbox = { setInboxHandler, getInboxHandler };
}
