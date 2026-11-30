/**
 * The bridge to Claude when Chronicle runs as a claude.ai artifact. There the host page offers
 * `window.claude.use(name)`: `sample` asks Claude on the player's own account, `dictation` turns
 * speech into text, and `db` + `user` keep the game outside the browser. Every other build (the
 * site, the Windows app, the iPhone app) has no `window.claude`, each getter resolves null, and
 * the copy and paste loop carries on as before.
 */

export interface SampleMessage {
  role: 'user' | 'assistant';
  content: string;
}

export type ModelTier = 'quick' | 'default' | 'complex';

export interface SampleToolInputSchema {
  type: 'object';
  properties?: Record<string, unknown>;
  required?: string[];
  [keyword: string]: unknown;
}

/**
 * A function of this page Claude may call while it works out an answer. Claude sees the name, the
 * description and the schema; `execute` runs here with the arguments Claude chose (not validated:
 * coerce and check them). Return small plain data; throw to tell Claude what went wrong.
 */
export interface SampleTool {
  name: string;
  description: string;
  inputSchema?: SampleToolInputSchema;
  execute(input: Record<string, unknown>, context?: { signal: AbortSignal }): unknown;
}

export type SampleEffort = 'low' | 'medium' | 'high';

export interface SampleOptions {
  /** `text` is the whole answer so far. */
  onText?: (part: { text: string; delta: string }) => void;
  signal?: AbortSignal;
  modelTier?: ModelTier;
  /** A Claude API model id. Runs on `modelTier` when the viewer cannot use it. */
  model?: string;
  /** How much the model thinks before it answers. */
  effort?: SampleEffort;
  /** false for conversation turns, so the same words asked twice are answered afresh. Never with `tools`. */
  cache?: boolean;
  tools?: SampleTool[];
  /**
   * Photos shown to Claude with the final user turn of this call only (JPEG, PNG, WebP or GIF; at most
   * `limits().images.maxCount`). Later calls do not see them again. The host downsizes and strips metadata.
   */
  images?: Blob | Blob[] | FileList;
}

export interface SampleResult {
  text: string;
  truncated: boolean;
  modelTierApplied?: ModelTier;
  /** The named model, when it answered. */
  modelApplied?: string;
}

export interface SampleLimits {
  /** Present only when this view can run page tools. */
  tools?: { maxCount: number };
  /** Present only when this view can send images with a call. */
  images?: { maxCount: number; maxInputBytes: number; mediaTypes: string[] };
}

export interface Sampler {
  (input: string | SampleMessage[], opts?: SampleOptions): Promise<SampleResult>;
  limits?: () => Promise<SampleLimits>;
}

/** The model the voice console asks for by name. Falls back to the "complex" tier where it cannot run. */
export const OPUS_MODEL = 'claude-opus-5-5';

export interface Dictation {
  start(): Promise<void>;
  stop(): Promise<void>;
  onPartial(fn: (e: { text: string }) => void): void;
  onFinal(fn: (e: { text: string }) => void): void;
  onState(fn: (e: { state: string; reason?: string }) => void): void;
}

export interface Tts {
  /** Resolves once the words are spoken. A new call replaces the one speaking. */
  speak(text: string, opts?: { voice?: string; rate?: number }): Promise<void>;
  /** Change the speed of what is being read now (0.7 to 1.5). Optional: an older runtime may lack it. */
  setRate?(rate: number): unknown;
  stop(): unknown;
  onState(fn: (e: { state: string; reason?: string }) => void): void;
}

/**
 * The host's `db`. Paths alternate collection / document: a document path has an even number of
 * segments, a collection path an odd one. Writes are last-writer-wins, with no transactions. Every
 * member past `doc().get/set/delete` is optional in this type: an older runtime may lack it, so every
 * caller checks before it uses one and carries on without it.
 */
export interface HostSnapshotMetadata {
  /** The data came from this device's cache, not yet confirmed by the store. */
  fromCache: boolean;
  /** This device wrote it and the store has not confirmed the write yet. */
  hasPendingWrites: boolean;
}

export interface HostDocSnapshot {
  id?: string;
  exists: boolean;
  data(): Record<string, unknown> | undefined;
  metadata?: HostSnapshotMetadata;
}

/** Why a listener ended: `invalid_argument`, `resource_exhausted`, `revoked` or `unavailable`. */
export interface HostDbError {
  code?: string;
  message?: string;
}

export type HostUnsubscribe = () => void;

export interface HostLease {
  acquired: boolean;
  expiresAt?: string | number;
}

export interface HostDocChange {
  type: 'added' | 'modified' | 'removed' | string;
  doc: HostDocSnapshot;
}

export interface HostQuerySnapshot {
  docs: HostDocSnapshot[];
  size?: number;
  empty?: boolean;
  docChanges?(): HostDocChange[];
}

export interface HostQuery {
  get(): Promise<HostQuerySnapshot>;
  /** Fires with the whole result now and again whenever it changes, on any device. `error` fires at most once and ends it. */
  onSnapshot?(next: (snap: HostQuerySnapshot) => void, error?: (e: HostDbError) => void): HostUnsubscribe;
  where?(field: string, op: string, value: unknown): HostQuery;
  orderBy?(field: string, dir?: 'asc' | 'desc'): HostQuery;
  limit?(n: number): HostQuery;
}

export interface HostCollection extends HostQuery {
  doc(id?: string): HostDoc;
  add?(data: Record<string, unknown>): Promise<unknown>;
}

export interface HostDoc {
  get(): Promise<HostDocSnapshot>;
  set(data: Record<string, unknown>): Promise<void>;
  delete(): Promise<void>;
  update?(data: Record<string, unknown>): Promise<void>;
  /** Fires with the document now and again whenever it changes, on any device. `error` fires at most once and ends it. */
  onSnapshot?(next: (snap: HostDocSnapshot) => void, error?: (e: HostDbError) => void): HostUnsubscribe;
  /** A short lease on the document, so two devices do not both act on it. */
  acquire?(opts: { holder: string; ttlMs?: number; data?: Record<string, unknown> }): Promise<HostLease>;
  collection?(name: string): HostCollection;
}

export interface HostDb {
  doc(path: string): HostDoc;
  collection?(path: string): HostCollection;
}

interface HostUser {
  id(): Promise<string | null>;
}

interface HostClaude {
  use(name: string): Promise<unknown>;
}

function host(): HostClaude | null {
  const c = (globalThis as { claude?: HostClaude }).claude;
  return c && typeof c.use === 'function' ? c : null;
}

/** True when the page is running as a claude.ai artifact. */
export function isHosted(): boolean {
  return host() !== null;
}

async function capability<T>(name: string): Promise<T | null> {
  const c = host();
  if (!c) return null;
  try {
    return ((await c.use(name)) as T | null) ?? null;
  } catch {
    return null;
  }
}

export function getSampler(): Promise<Sampler | null> {
  return capability<Sampler>('sample');
}

export function getDictation(): Promise<Dictation | null> {
  return capability<Dictation>('dictation');
}

export function getTts(): Promise<Tts | null> {
  return capability<Tts>('tts');
}

export function getHostDb(): Promise<HostDb | null> {
  return capability<HostDb>('db');
}

/* ------------------------------ connectors ------------------------------ */

/** What a connector call rejects with. Branch on `code`, never on the message. */
export interface HostMcpError {
  code: string;
  server?: string;
  message: string;
  /** Only ever `true`: repeating a READ unattended may succeed. A write is never repeated on it. */
  retryable?: boolean;
  retryAfterMs?: number;
  result?: unknown;
}

export interface HostMcpResult {
  content?: unknown[];
  structuredContent?: unknown;
  /** The JSON answer most connectors give: read this. */
  payload?: unknown;
}

export interface HostMcpTool {
  name: string;
  description: string;
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean };
}

export interface HostMcpServer {
  server: string;
  kind?: 'connector' | 'artifact';
  authStatus: 'connected' | 'needs_reauth' | 'unknown' | string;
  tools: HostMcpTool[];
}

/** The part of the host's `mcp` capability Chronicle uses: his own connectors, called as him. */
export interface HostMcp {
  listTools(server?: string): Promise<{ servers: HostMcpServer[] }>;
  callTool(server: string, tool: string, input?: unknown, options?: { signal?: AbortSignal; cache?: false }): Promise<HostMcpResult>;
  describeTool(server: string, tool: string): Promise<HostMcpTool & { inputSchema: unknown; outputSchema?: unknown }>;
}

/** His connectors, where the artifact declares `mcp` and this view can run it; null everywhere else. */
export function getMcp(): Promise<HostMcp | null> {
  return capability<HostMcp>('mcp');
}

/** The signed-in player's id: the key of their private part of the artifact's store. */
export async function getHostUserId(): Promise<string | null> {
  const user = await capability<HostUser>('user');
  if (!user) return null;
  try {
    return (await user.id()) ?? null;
  } catch {
    return null;
  }
}

/**
 * What the host said when asked for the store and the player, for the save's first read. Unlike
 * getHostDb / getHostUserId this keeps "the host said no" apart from "asking failed":
 * - `ok`: both came;
 * - `absent`: the host answered and this page has no store or no signed-in player (not granted);
 * - `error`: asking threw, so whether a save waits there is not known.
 * Outside an artifact it is always `absent`.
 */
export type HostStoreAccess =
  | { state: 'ok'; db: HostDb; userId: string }
  | { state: 'absent'; missing: 'db' | 'user' }
  | { state: 'error'; message: string };

function errorText(e: unknown): string {
  const message = (e as { message?: unknown } | null)?.message;
  return typeof message === 'string' && message ? message : String(e);
}

export async function getHostStoreAccess(): Promise<HostStoreAccess> {
  const c = host();
  if (!c) return { state: 'absent', missing: 'db' };
  let db: HostDb | null;
  let user: HostUser | null;
  try {
    [db, user] = await Promise.all([c.use('db') as Promise<HostDb | null>, c.use('user') as Promise<HostUser | null>]);
  } catch (e) {
    return { state: 'error', message: errorText(e) };
  }
  if (!db) return { state: 'absent', missing: 'db' };
  if (!user || typeof user.id !== 'function') return { state: 'absent', missing: 'user' };
  let userId: string | null;
  try {
    userId = (await user.id()) ?? null;
  } catch (e) {
    return { state: 'error', message: errorText(e) };
  }
  if (!userId) return { state: 'absent', missing: 'user' };
  return { state: 'ok', db, userId };
}

export interface DesktopInstall {
  /** "available" when the page can be installed as an app from here. */
  state(): Promise<string>;
  request(): Promise<unknown>;
}

/** Installing this page as its own desktop app, where the Claude desktop app offers it. */
export async function getDesktopInstall(): Promise<DesktopInstall | null> {
  const desktop = await capability<{ install?: DesktopInstall }>('desktop');
  const install = desktop?.install;
  return install && typeof install.state === 'function' && typeof install.request === 'function' ? install : null;
}

/** The tier that matches the model name a prompt asks for ("Opus", "Sonnet", "Haiku"). */
export function tierFor(model: string): ModelTier {
  const m = model.toLowerCase();
  if (m.includes('opus')) return 'complex';
  if (m.includes('haiku')) return 'quick';
  return 'default';
}

export interface HostFailureOptions {
  /**
   * Whether the screen offers the prompt to copy (the hand-off screens do), so a failure can point
   * there. Defaults to true; the home screen's conversation has no prompt to copy and passes false.
   */
  canCopyPrompt?: boolean;
  /** True on a hand-off that can turn deep mode off (the nightly one), for a prompt that is too long. */
  canGoShallow?: boolean;
}

/** Words a player can act on for a failed ask. Failures arrive as `{ code, message }`. */
export function describeHostFailure(e: unknown, opts: HostFailureOptions = {}): string {
  const code = (e as { code?: unknown } | null)?.code;
  const copy = opts.canCopyPrompt !== false;
  const orCopy = copy ? ', or copy the prompt instead' : '';
  if ((e instanceof DOMException && e.name === 'AbortError') || code === 'cancelled') return 'Stopped.';
  if (code === 'session_expired') return 'Claude needs you to sign in again. Reload the page after that.';
  if (code === 'sampling_disabled')
    return copy ? 'Claude is not available for this account here. Copy the prompt instead.' : 'Claude is not available for this account here. Check your Claude plan or settings.';
  if (code === 'refused') return 'Claude declined that one. Say it another way.';
  if (code === 'not_granted') return `Claude was not allowed to answer here. Allow it when asked${orCopy}.`;
  if (code === 'rate_limited') return `Claude is at its limit for now. Wait a few minutes${orCopy}.`;
  if (code === 'prompt_too_large') {
    if (copy && opts.canGoShallow) return 'That prompt is too long for Claude here. Turn deep mode off and ask again, or copy the prompt instead.';
    if (copy) return 'That prompt is too long for Claude here. Copy the prompt instead.';
    return 'This talk has grown too long for Claude to read at once. Start a new talk and say it again.';
  }
  if (code === 'upstream_error') return `Claude had a problem on its side. Try again in a moment${orCopy}.`;
  if (code === 'invalid_request') {
    // The page built a request the host will not take. The player cannot fix that, so the host's own
    // reason is shown: it is what whoever maintains the page needs to see.
    const why = (e as { message?: unknown } | null)?.message;
    const detail = typeof why === 'string' && why.trim() ? ` (${why.trim().slice(0, 240)})` : '';
    return `Claude could not take that request${detail}. Try again${copy ? ', or copy the prompt instead' : ' in a new talk'}.`;
  }
  if (code === 'empty_completion') return 'Claude answered with nothing. Ask again.';
  if (code === 'tools_unavailable')
    return copy ? 'Claude cannot use this page\'s tools in this view. Copy the prompt instead.' : 'Claude cannot use this page\'s tools in this view, so it cannot answer here. Reload the page and try again.';
  if (code === 'images_unavailable') return 'This view cannot send photos to Claude. Send the words without the photo.';
  if (code === 'image_rejected') return 'Claude could not take that photo. Use a JPEG or PNG, or a smaller one.';
  const message = (e as { message?: unknown } | null)?.message;
  return typeof message === 'string' && message ? `Claude could not answer: ${message}` : `Claude could not answer. Try again${orCopy}.`;
}
