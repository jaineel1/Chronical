/**
 * The game kept in the claude.ai artifact's own store, for the artifact build only. A browser may
 * drop an artifact's IndexedDB, and another device never sees it, so there the store is the copy that
 * lasts: the same backup file Vault → Data writes, cut into parts (one document holds 256 KiB), under
 * the player's private path. Each browser merges with it row by row, exactly like the GitHub sync
 * (lib/sync/merge.ts), when the page opens and a few seconds after anything changes.
 *
 * Safety rules, in the order a round applies them:
 * - A game is known by its identity: the `createdAt` of profile `me`. It survives every edit, restore
 *   and sync, and changes only when a new game is made (onboarding a fresh profile, the demo, a reset).
 *   Rows of two different games are never merged.
 * - The base (ids after the last round) is kept per player and names the game and the generation it
 *   was taken from. A base of another game is ignored (a first meeting); a base whose generation is not
 *   in the store's lineage (our write lost a race) is used without its deletes.
 * - The browser remembers which player its game was last saved for. Another player's game is never
 *   pushed into, or merged with, this player's store.
 * - Writes check the manifest before and after: a round that finds another device wrote in between
 *   keeps no base, cleans up its own parts, and asks for another round.
 * - hostPushNext / hostReplaceLocal: the player replaced this browser's game on purpose; the next round
 *   writes it over the store, whole. An epoch stops rounds that were in flight when that happened.
 * - hostUseStoreGame: the other way round, on the player's word: the store's game replaces this browser's,
 *   whole, in one local transaction, and the store is not written. The way out of "two different games".
 */
import type { HostDb } from '@/lib/claude/host';
import { nowIso } from '@/lib/dates';
import { baseFrom, mergeTables, type SyncBase, type SyncRow, type SyncTables } from '@/lib/sync/merge';
import { NewerDataError, SCHEMA_VERSION } from './migrations';
import { backupTables, exportBackup, importBackup, profileRepo } from './repo';
import { applyLocally, asTables, canonical, localApiKey, withApiKey, withoutSecrets } from './sync';
import type { BackupFile } from './types';

/** Characters per part. At most 3 bytes each in UTF-8, so a part stays under the 256 KiB a document holds. */
export const PART_CHARS = 60_000;
/** Generations remembered in a manifest, newest first, so a browser can tell its last write is an ancestor. */
export const LINEAGE_MAX = 100;
/** The base before bases were kept per player. Read only when both sides hold the same game. */
const LEGACY_BASE_KEY = 'chronicle.host.base';
const baseKey = (userId: string) => `chronicle.host.base.${userId}`;
/** Which player and which game this browser's game was last saved for: `{ user, game }`. */
const OWNER_KEY = 'chronicle.host.owner';
/**
 * Set when this browser's game must overwrite the store on the next round (see hostPushNext). Holds the
 * player id, and is stored only when the player is known: a flag naming no one would count for whoever
 * signs in next, and could write a backup pasted on a page with no store over the newer game in it.
 */
const PUSH_KEY = 'chronicle.host.push';

interface Manifest {
  /** Names this save's parts, so a half-written save is never read. */
  gen: string;
  parts: number;
  savedAt: string;
  schema: number;
  /** The identity of the game in the save (profile `me`.createdAt). Missing in saves of older builds. */
  game?: string;
  /** Earlier generations this one was built on, newest first. Empty in saves of older builds. */
  lineage: string[];
}

interface HostBase extends SyncBase {
  /** The game the ids belong to. */
  game?: string;
  user?: string;
  /** The generation written or read when the base was taken. */
  gen?: string;
}

interface Owner {
  user: string;
  game?: string;
}

export interface HostStore {
  db: HostDb;
  /** The player's id in the store. */
  userId: string;
}

export interface HostSaveReport {
  /** Rows written into this browser from the store. */
  received: number;
  removed: number;
  /** Whether the copy in the store was rewritten. */
  pushed: boolean;
  savedAt?: string;
  /**
   * True when the round stopped without finishing: this browser's game was replaced while it ran, or
   * another device wrote the store at the same moment. Nothing half-done is kept; run another round.
   */
  abandoned?: boolean;
}

/** The round refused to touch either side. The message says why and what to do; it is shown in the shell. */
export class HostSaveBlocked extends Error {}

export const OTHER_PLAYER_MESSAGE = "This browser holds another player's game. Reset it in Vault, Data to use yours here.";

function path(store: HostStore, name: string): string {
  return `data/users/${store.userId}/${name}`;
}

function readManifest(data: Record<string, unknown> | undefined): Manifest | null {
  if (!data) return null;
  const { gen, parts, savedAt, schema, game, lineage } = data;
  if (typeof gen !== 'string' || typeof parts !== 'number' || typeof savedAt !== 'string' || typeof schema !== 'number') return null;
  return {
    gen,
    parts,
    savedAt,
    schema,
    game: typeof game === 'string' && game ? game : undefined,
    lineage: typeof lineage === 'string' && lineage ? lineage.split(' ') : [],
  };
}

/** Cut into parts, never between the two halves of a surrogate pair (an emoji would turn into two U+FFFD). */
export function split(text: string, size = PART_CHARS): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < text.length) {
    let end = Math.min(i + size, text.length);
    const last = text.charCodeAt(end - 1);
    if (end < text.length && end - i > 1 && last >= 0xd800 && last <= 0xdbff) end -= 1;
    out.push(text.slice(i, end));
    i = end;
  }
  return out.length ? out : [''];
}

async function getManifest(store: HostStore): Promise<Manifest | null> {
  const snap = await store.db.doc(path(store, 'save')).get();
  return snap.exists ? readManifest(snap.data()) : null;
}

async function readRemote(store: HostStore, manifest: Manifest): Promise<BackupFile> {
  const parts = await Promise.all(Array.from({ length: manifest.parts }, (_, i) => store.db.doc(path(store, `save-${manifest.gen}-${i}`)).get()));
  let text = '';
  for (const p of parts) {
    const body = p.exists ? p.data()?.text : undefined;
    if (typeof body !== 'string') throw new Error('The save in Claude is missing a part. Nothing was changed.');
    text += body;
  }
  let file: Partial<BackupFile> | null;
  try {
    file = JSON.parse(text) as Partial<BackupFile> | null;
  } catch {
    throw new Error('The save in Claude is not readable. Nothing was changed.');
  }
  if (!file || file.app !== 'chronicle' || file.version !== 1 || typeof file.tables !== 'object' || file.tables === null) {
    throw new Error('The save in Claude is not Chronicle data. Nothing was changed.');
  }
  return file as BackupFile;
}

async function deleteParts(store: HostStore, gen: string, parts: number): Promise<void> {
  for (let i = 0; i < parts; i++) await store.db.doc(path(store, `save-${gen}-${i}`)).delete().catch(() => undefined);
}

function newGen(savedAt: string): string {
  return `${savedAt.replace(/[^0-9]/g, '')}${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Parts first, then the manifest that names them, then the old parts go: a reader never sees half a
 * save. The store has no transactions, so this is a check-write-check: the manifest must still be
 * `expected` just before writing it, and must be ours just after. Otherwise another device wrote in
 * between; our parts are removed, the winner's are left alone, and null says "run another round".
 */
async function writeRemote(store: HostStore, tables: SyncTables, expected: Manifest | null): Promise<Manifest | null> {
  const savedAt = nowIso();
  const file: BackupFile = { app: 'chronicle', version: 1, exportedAt: savedAt, schema: SCHEMA_VERSION, tables };
  const parts = split(JSON.stringify(file));
  const gen = newGen(savedAt);
  const lineage = expected ? [expected.gen, ...expected.lineage].slice(0, LINEAGE_MAX) : [];
  const game = gameId(tables);
  for (let i = 0; i < parts.length; i++) await store.db.doc(path(store, `save-${gen}-${i}`)).set({ text: parts[i]! });
  // Known before the manifest is written: its snapshot can arrive before this write returns.
  know(store.userId, gen);
  const before = await getManifest(store);
  if ((before?.gen ?? null) !== (expected?.gen ?? null)) {
    await deleteParts(store, gen, parts.length);
    return null;
  }
  const manifest: Manifest = { gen, parts: parts.length, savedAt, schema: SCHEMA_VERSION, game, lineage };
  await store.db.doc(path(store, 'save')).set({ gen, parts: parts.length, savedAt, schema: SCHEMA_VERSION, lineage: lineage.join(' '), ...(game ? { game } : {}) });
  const after = await getManifest(store);
  if (after?.gen !== gen) {
    await deleteParts(store, gen, parts.length);
    return null;
  }
  if (expected && expected.gen !== gen) await deleteParts(store, expected.gen, expected.parts);
  return manifest;
}

function storageGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function storageSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* lasts for this page load at most; every reader copes with a missing value */
  }
}

function storageRemove(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    /* nothing to undo */
  }
}

function parse<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function readOwner(): Owner | null {
  const o = parse<Owner>(storageGet(OWNER_KEY));
  return o && typeof o.user === 'string' && o.user ? o : null;
}

function me(tables: SyncTables): SyncRow | undefined {
  return (tables.profile ?? []).find((p) => p.id === 'me');
}

function hasGame(tables: SyncTables): boolean {
  return !!me(tables);
}

/** The game's identity: profile `me`.createdAt, set once when the profile is made and kept by every edit and restore. */
function gameId(tables: SyncTables): string | undefined {
  const c = me(tables)?.createdAt;
  return typeof c === 'string' && c ? c : undefined;
}

/** A game the player has started for real: past onboarding, and not the demo world. */
function isRealGame(tables: SyncTables): boolean {
  const p = me(tables) as { onboardedAt?: unknown; settings?: { demo?: unknown } } | undefined;
  return !!p?.onboardedAt && p.settings?.demo !== true;
}

function isDemo(tables: SyncTables): boolean {
  return (me(tables) as { settings?: { demo?: unknown } } | undefined)?.settings?.demo === true;
}

function startedOn(tables: SyncTables): string {
  const s = me(tables)?.startedAt;
  return typeof s === 'string' ? s.slice(0, 10) : 'an unknown day';
}

/** True when nothing in this browser changed since the base was taken: no row added, removed or edited. */
function unchangedSince(local: SyncTables, base: HostBase): boolean {
  for (const [name, rows] of Object.entries(local)) {
    const ids = new Set(base.ids[name] ?? []);
    if (rows.length !== ids.size) return false;
    for (const r of rows) if (!ids.has(r.id) || r.updatedAt > base.at) return false;
  }
  return true;
}

/**
 * Generations this page wrote or merged, per player: a snapshot of one of them is news to no one here,
 * so it starts no round. Bounded; the oldest go first.
 */
const known = new Map<string, Set<string>>();
const KNOWN_MAX = 200;

function know(userId: string, gen: string): void {
  let set = known.get(userId);
  if (!set) known.set(userId, (set = new Set()));
  set.delete(gen);
  set.add(gen);
  while (set.size > KNOWN_MAX) set.delete(set.values().next().value as string);
}

/** True when this page wrote or already merged this generation of the player's save. */
export function hostKnowsGen(userId: string, gen: string): boolean {
  return known.get(userId)?.has(gen) ?? false;
}

/** The generation a manifest document names, or null when it is not a readable manifest. */
export function hostManifestGen(data: Record<string, unknown> | undefined): string | null {
  return readManifest(data)?.gen ?? null;
}

/** The path of the save's manifest, the one document live sync listens to. */
export function hostManifestPath(store: HostStore): string {
  return path(store, 'save');
}

/** The generation in the store now (one manifest read, nothing written), or null when there is no save. */
export async function hostPeekGen(store: HostStore): Promise<string | null> {
  return (await getManifest(store))?.gen ?? null;
}

/** What the store held when this page last read or wrote it, so an unchanged store is not read again. */
let seen: { user: string; manifest: Manifest; tables: SyncTables } | null = null;

/**
 * "This browser is the truth": the next round writes the local game over the store, whole, instead of
 * merging. Kept in memory and in localStorage: memory so it works for this page load when storage is
 * missing or throws, storage so it survives a reload before the round runs.
 */
let pushPending = false;
/** Bumped whenever the local game is replaced, so a round that started before can tell and stop. */
let epoch = 0;
/** Local replacements running on this page. No round reads or writes meanwhile. */
let replacing = 0;
/** The player of the last round on this page, so a push flag can name whose it is. */
let lastUser: string | null = null;

/** For tests: forget everything this module holds in memory. */
export function forgetHostSave(): void {
  seen = null;
  known.clear();
  pushPending = false;
  replacing = 0;
  lastUser = null;
}

/**
 * Whether this player asked for a push. Memory (this page load) always counts; a stored flag counts only
 * when it names this player. A flag naming another player is theirs and waits for them; an empty one
 * (left by older builds, set before the page knew its player) counts for no one.
 */
function pushFor(userId: string): boolean {
  if (pushPending) return true;
  return storageGet(PUSH_KEY) === userId;
}

function clearPush(): void {
  pushPending = false;
  storageRemove(PUSH_KEY);
}

function readBase(userId: string): HostBase | null {
  return parse<HostBase>(storageGet(baseKey(userId)));
}

function record(store: HostStore, manifest: Manifest, tables: SyncTables, at: string): void {
  know(store.userId, manifest.gen);
  const game = gameId(tables);
  seen = { user: store.userId, manifest, tables };
  const base: HostBase = { ...baseFrom(tables, at), game, user: store.userId, gen: manifest.gen };
  storageSet(baseKey(store.userId), JSON.stringify(base));
  storageRemove(LEGACY_BASE_KEY);
  storageSet(OWNER_KEY, JSON.stringify({ user: store.userId, game } satisfies Owner));
}

/**
 * The local game was replaced on purpose (a restored backup, a reset, a new game): the next round must
 * write it over the store, whole. A three-way merge with the old base would let rows of the game that
 * was there before (a demo written today) beat the restored rows (weeks old) on `updatedAt`, and would
 * resurrect rows the reset meant to drop. Call it BEFORE the local data changes, so a round that starts
 * right after already sees it; a round already in flight sees the epoch change and stops.
 */
export function hostPushNext(): void {
  pushPending = true;
  // Without a player the flag lives in memory only, for this page load.
  if (lastUser) storageSet(PUSH_KEY, lastUser);
  storageRemove(LEGACY_BASE_KEY);
  if (lastUser) storageRemove(baseKey(lastUser));
  seen = null;
  epoch++;
}

/**
 * Runs `change` with no save round reading or writing meanwhile, and stops any round already in
 * flight. For local changes that are not one transaction and must not be interleaved with a round
 * (seeding the demo), without asking for a push.
 */
export async function hostPauseRounds<T>(change: () => Promise<T>): Promise<T> {
  epoch++;
  replacing++;
  try {
    return await change();
  } finally {
    replacing--;
  }
}

/**
 * Runs `replace` (which swaps out this browser's game) as a hosted replacement: hostPushNext() first,
 * no round reads or writes while it runs, and if it throws, the flag and base go back to what they were.
 * `replace` must be all or nothing (one Dexie transaction, as importBackup and resetAll are): when it
 * throws, nothing local changed, so pushing would only throw away other devices' unmerged changes.
 */
export async function hostReplaceLocal<T>(replace: () => Promise<T>): Promise<T> {
  const hadPush = pushPending || storageGet(PUSH_KEY) !== null;
  const keys = [LEGACY_BASE_KEY, ...(lastUser ? [baseKey(lastUser)] : [])];
  const saved = keys.map((k) => [k, storageGet(k)] as const);
  hostPushNext();
  return hostPauseRounds(replace).catch((e: unknown) => {
    if (!hadPush) {
      clearPush();
      for (const [k, v] of saved) if (v !== null) storageSet(k, v);
    }
    throw e;
  });
}

const ABANDONED: HostSaveReport = { received: 0, removed: 0, pushed: false, abandoned: true };
const NOTHING: HostSaveReport = { received: 0, removed: 0, pushed: false };

/**
 * One round: read the store (only its manifest when nothing there changed), merge with this browser,
 * write both sides. A browser with no game takes the store's whole; a store with none takes this one's.
 * After hostPushNext the round writes this browser's game over the store instead.
 */
export async function hostSaveOnce(store: HostStore): Promise<HostSaveReport> {
  lastUser = store.userId;
  const started = epoch;
  /** True once the local game was replaced since this round began: it must not write anything. */
  const stale = () => epoch !== started || replacing > 0;
  if (stale()) return ABANDONED;

  const at = nowIso();
  const local = asTables(await exportBackup(), 'this device');
  const manifest = await getManifest(store);
  if (stale()) return ABANDONED;

  const owner = readOwner();
  const push = pushFor(store.userId);
  // This player replaced a game that was last saved for another player (the reset the blocked state
  // asks for, or a restore). A real game is theirs to push; anything else gives way to their save.
  const claim = push && !!owner && owner.user !== store.userId;
  // The game here was last saved for another player who used this browser: never push or merge it.
  const foreign = !push && hasGame(local) && !!owner && owner.user !== store.userId;

  /** This browser's game over the store, whole. */
  const pushLocal = async (expected: Manifest | null): Promise<HostSaveReport> => {
    if (expected && expected.schema > SCHEMA_VERSION) {
      // A newer build wrote the store: refuse rather than write older-shaped rows over it.
      throw new NewerDataError(`The save in Claude was written by a newer version of Chronicle (data version ${expected.schema}). Update this page first.`);
    }
    const tables = withoutSecrets(local);
    if (stale()) return ABANDONED;
    const written = await writeRemote(store, tables, expected);
    if (!written) return ABANDONED;
    if (stale()) return { ...ABANDONED, pushed: true }; // replaced again while writing: the next round pushes
    record(store, written, tables, at);
    return { received: 0, removed: 0, pushed: true, savedAt: written.savedAt };
  };

  if (push) {
    // With no game here there is nothing to push, and the store is never overwritten with nothing.
    // Falling through is not safe either: a browser with no game takes the store's game whole, which
    // would undo a reset caught between resetAll() and the new profile, or the restore just asked for.
    // So the round does nothing and the flag waits for the game that comes next (onboarding, the demo,
    // a restore). If this browser's storage is dropped in that window, the store keeps the old game.
    if (!hasGame(local)) return NOTHING;
    if (!(claim && manifest && !isRealGame(local))) {
      const report = await pushLocal(manifest);
      if (report.pushed && !report.abandoned) clearPush();
      return report;
    }
  }

  if (!manifest) {
    if (!hasGame(local)) return NOTHING;
    if (foreign) throw new HostSaveBlocked(OTHER_PLAYER_MESSAGE);
    return pushLocal(null);
  }

  let remote: SyncTables;
  if (seen && seen.user === store.userId && seen.manifest.gen === manifest.gen) {
    remote = seen.tables;
  } else {
    const file = await readRemote(store, manifest);
    // Older data is migrated; data from a newer build throws NewerDataError and nothing is written.
    remote = asTables({ ...file, tables: backupTables(file) }, 'Claude');
  }
  if (stale()) return ABANDONED;

  /** The store's game replaces this browser's, whole. */
  const takeRemote = async (): Promise<HostSaveReport> => {
    const keptKey = localApiKey(local);
    const file: BackupFile = { app: 'chronicle', version: 1, exportedAt: manifest.savedAt, schema: SCHEMA_VERSION, tables: remote };
    if (stale()) return ABANDONED;
    // stale() was checked in this same tick, so this import is queued before any replacement that follows.
    await importBackup(file, 'replace');
    if (typeof keptKey === 'string' && keptKey) await profileRepo.updateSettings({ apiKey: keptKey });
    if (stale()) return ABANDONED;
    record(store, manifest, remote, at);
    return { received: Object.values(remote).reduce((n, t) => n + t.length, 0), removed: 0, pushed: false, savedAt: manifest.savedAt };
  };

  if (push) {
    // The claim case above: a reset of another player's game. This player's save comes back, whole.
    const report = hasGame(remote) ? await takeRemote() : await pushLocal(manifest);
    if (!report.abandoned) clearPush();
    return report;
  }
  if (foreign) {
    // A demo or a half-done onboarding left by someone else gives way to this player's game.
    if (hasGame(remote) && !isRealGame(local)) return takeRemote();
    throw new HostSaveBlocked(OTHER_PLAYER_MESSAGE);
  }
  if (!hasGame(local)) return hasGame(remote) ? takeRemote() : NOTHING;
  if (!hasGame(remote)) return pushLocal(manifest);

  const localId = gameId(local);
  const remoteId = gameId(remote);
  const stored = readBase(store.userId);

  if (localId !== remoteId) {
    // Two different games. Their rows are never merged: one replaces the other, or nothing happens.
    const localReal = isRealGame(local);
    const remoteReal = isRealGame(remote);
    if (remoteReal && !localReal) return takeRemote();
    if (localReal && !remoteReal) return pushLocal(manifest);
    if (localReal && remoteReal) {
      // This browser held the store's previous game and changed nothing since: another device
      // replaced the save on purpose (only a restore or a reset does that), so nothing is lost here.
      if (stored && stored.game === localId && unchangedSince(local, stored)) return takeRemote();
      throw new HostSaveBlocked(
        `This browser and your Claude save hold two different games (one started ${startedOn(local)}, one started ${startedOn(remote)}). Nothing was changed. In Vault, Data, use the save in your Claude account, or bring in the backup of the one to keep; it then replaces the other.`,
      );
    }
    // Neither is a real game. A half-done onboarding holds what the player typed; a demo can be made again.
    if (isDemo(local) !== isDemo(remote)) return isDemo(local) ? takeRemote() : pushLocal(manifest);
    return String(me(remote)?.updatedAt) >= String(me(local)?.updatedAt) ? takeRemote() : pushLocal(manifest);
  }

  // The same game on both sides: the three-way merge. A base of another game is not this game's
  // history (first meeting: no deletes). A legacy base has no game, so it is trusted only here.
  let base: SyncBase = { at: '', ids: {} };
  const legacy = stored ? null : parse<HostBase>(storageGet(LEGACY_BASE_KEY));
  const candidate = stored ?? legacy;
  if (candidate && (candidate.game === undefined || candidate.game === localId)) {
    // Our last write may have lost a race we could not see: if the store does not descend from it,
    // rows it holds may never have reached the store, so nothing is treated as deleted this round.
    const descends = !candidate.gen || candidate.gen === manifest.gen || manifest.lineage.includes(candidate.gen);
    if (descends) base = candidate;
  }

  const merged = withoutSecrets(mergeTables(local, remote, base));
  if (stale()) return ABANDONED;
  const applied = await applyLocally(local, withApiKey(merged, localApiKey(local)));
  if (stale()) return ABANDONED;
  let current: Manifest = manifest;
  let pushed = false;
  if (manifest.schema < SCHEMA_VERSION || canonical(merged) !== canonical(remote)) {
    const written = await writeRemote(store, merged, manifest);
    // Another device wrote first: keep the old base, so rows added here still count as new next round.
    if (!written) return { ...ABANDONED, received: applied.received, removed: applied.removed };
    current = written;
    pushed = true;
    if (stale()) return { ...ABANDONED, pushed: true };
  }
  record(store, current, merged, at);
  return { ...applied, pushed, savedAt: current.savedAt };
}

/**
 * The player chose the game in their Claude account over the one in this browser (the way out of "two
 * different games", or of another player's game left here). The store's game replaces this browser's
 * whole, in one transaction, so there is never a moment with no game here; the store is not written.
 * Any push this browser was waiting to make is dropped, and the owner marker and base become this
 * player's and this game's, so the next round is an ordinary merge. Throws, changing nothing, when the
 * store holds no game or cannot be read. The API key stays in this browser.
 */
export async function hostUseStoreGame(store: HostStore): Promise<HostSaveReport> {
  lastUser = store.userId;
  return hostPauseRounds(async () => {
    const manifest = await getManifest(store);
    if (!manifest) throw new Error('There is no save in your Claude account yet. Nothing was changed.');
    const file = await readRemote(store, manifest);
    // Data from a newer build throws NewerDataError here, before anything local changes.
    const remote = asTables({ ...file, tables: backupTables(file) }, 'Claude');
    if (!hasGame(remote)) throw new Error('The save in your Claude account holds no game. Nothing was changed.');
    const keptKey = localApiKey(asTables(await exportBackup(), 'this device'));
    const at = nowIso();
    // The key goes in with the rows (not as an edit after), so the profile is not newer than the store's.
    const tables = withApiKey(remote, keptKey);
    await importBackup({ app: 'chronicle', version: 1, exportedAt: manifest.savedAt, schema: SCHEMA_VERSION, tables }, 'replace');
    clearPush();
    storageRemove(OWNER_KEY);
    storageRemove(LEGACY_BASE_KEY);
    record(store, manifest, remote, at);
    return { received: Object.values(remote).reduce((n, t) => n + t.length, 0), removed: 0, pushed: false, savedAt: manifest.savedAt };
  });
}
