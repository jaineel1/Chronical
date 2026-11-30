/**
 * Proposals waiting for a yes, kept in this browser's storage so a reload, a crash or a phone putting
 * the page to sleep does not lose them in the middle of a setup. Only what Claude sent is trusted
 * back: every entry is parsed again with the same parser as the first time, against the game as it is
 * now, and an entry that no longer parses is dropped. Nothing unparsed is ever applied.
 */
import { obj, str, type Raw } from './raw';
import { parseChange, readChangeContext, summarizeChange, type Change, type ChangeContext, type PendingChange } from './commands';

export const PENDING_KEY = 'chronicle.voice.pending';
/** Older than this, a proposal is not brought back. */
export const PENDING_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;
const MAX_STORED = 60;

interface StoredEntry {
  id: string;
  raw: Raw;
  at: number;
  /** A fresh start's moment: only what existed then is retired, as when it was proposed. */
  freshAt?: string;
}

interface Stored {
  /** The game they belong to (profile createdAt), so another game in this browser never gets them. */
  game?: string;
  items: StoredEntry[];
}

/** Write the list as it is now. Storage can throw (private mode, full): the list then lasts for this visit. */
export function savePending(list: readonly PendingChange[], game: string | undefined, now = Date.now()): void {
  try {
    const items: StoredEntry[] = [];
    for (const p of list.slice(0, MAX_STORED)) {
      if (!p.raw) continue;
      const freshAt = p.change.kind === 'fresh_start' ? p.change.at : undefined;
      items.push({ id: p.id, raw: p.raw, at: p.at ?? now, ...(freshAt ? { freshAt } : {}) });
    }
    if (!items.length) localStorage.removeItem(PENDING_KEY);
    else localStorage.setItem(PENDING_KEY, JSON.stringify({ ...(game ? { game } : {}), items } satisfies Stored));
  } catch {
    /* lasts for this visit only */
  }
}

/** What storage holds, shape-checked and without entries older than three days; [] for anything else. */
export function readStoredPending(game: string | undefined, now = Date.now()): StoredEntry[] {
  let parsed: unknown;
  try {
    const text = localStorage.getItem(PENDING_KEY);
    if (!text) return [];
    parsed = JSON.parse(text);
  } catch {
    return [];
  }
  const root = obj(parsed);
  if (!root || !Array.isArray(root.items)) return [];
  const owner = str(root.game, 60);
  if (owner && game && owner !== game) return [];
  const out: StoredEntry[] = [];
  const seen = new Set<string>();
  for (const v of root.items.slice(0, MAX_STORED)) {
    const e = obj(v);
    const id = str(e?.id, 40);
    const raw = obj(e?.raw);
    const at = typeof e?.at === 'number' && Number.isFinite(e.at) ? e.at : undefined;
    if (!e || !id || !raw || at === undefined || seen.has(id)) continue;
    if (now - at > PENDING_MAX_AGE_MS || at - now > 60_000) continue;
    seen.add(id);
    const freshAt = str(e.freshAt, 40);
    out.push({ id, raw, at, ...(freshAt && !Number.isNaN(Date.parse(freshAt)) ? { freshAt } : {}) });
  }
  return out;
}

/**
 * The stored entries as proposals again, parsed against `ctx`. Their turn is 0: the first message after
 * the reload is turn 1, so a yes in it can apply them, the way a yes in any later message can.
 */
export function revivePending(entries: readonly StoredEntry[], ctx: ChangeContext): PendingChange[] {
  const out: PendingChange[] = [];
  for (const e of entries) {
    const parsed = parseChange(e.raw, ctx);
    if (typeof parsed === 'string') continue;
    const change: Change = parsed.kind === 'fresh_start' && e.freshAt ? { ...parsed, at: e.freshAt } : parsed;
    out.push({ id: e.id, turn: 0, summary: summarizeChange(change), change, raw: e.raw, at: e.at });
  }
  return out;
}

/** Read, check and parse what storage holds for this game. */
export async function restorePending(game: string | undefined, now = Date.now()): Promise<PendingChange[]> {
  const entries = readStoredPending(game, now);
  if (!entries.length) return [];
  const ctx = await readChangeContext(
    entries.map((e) => e.raw),
    [],
  );
  return revivePending(entries, ctx);
}
