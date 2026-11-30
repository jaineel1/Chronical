/**
 * One pass at a time, and never the first connector call without his click. CalendarMirror asks for
 * passes after changes; the screen asks for them on Send now and after turning sending on.
 */
import type { HostMcp } from '@/lib/claude/host';
import { SERVER } from './mirror';
import { runPass, type CalendarMcp, type PassReport } from './runMirror';
import { getMirrorStatus, setMirrorStatus } from './status';

/** A connector call succeeded in this view, so his yes was given here. */
let allowed = false;
let startedAt = 0;

export function markAllowed(): void {
  allowed = true;
  if (getMirrorStatus().waiting) setMirrorStatus({ waiting: false });
}

/** For tests. */
export function resetLoop(): void {
  allowed = false;
  chain = Promise.resolve();
  queued = null;
  startedAt = 0;
}

export function lastPassStartedAt(): number {
  return startedAt;
}

interface Permissions {
  state(name: string): unknown;
}

async function permissionState(): Promise<string> {
  const c = (globalThis as { claude?: { use?: (n: string) => Promise<unknown> } }).claude;
  if (!c || typeof c.use !== 'function') return 'unavailable';
  try {
    const p = (await c.use('permissions')) as Permissions | null;
    if (!p || typeof p.state !== 'function') return 'unavailable';
    const s = await Promise.resolve(p.state(`mcp:${SERVER}`));
    return typeof s === 'string' ? s : 'unavailable';
  } catch {
    return 'unavailable';
  }
}

/**
 * Whether a call now would run without asking him: his yes was given in this view, or the host says the
 * connector is granted (permissions) or lists it as connected (listing never asks).
 */
export async function mayCallUnasked(mcp: Pick<HostMcp, 'listTools'>): Promise<boolean> {
  if (allowed) return true;
  if ((await permissionState()) === 'granted') return true;
  try {
    const { servers } = await mcp.listTools(SERVER);
    return servers.some((s) => s.server === SERVER && s.authStatus === 'connected' && s.tools.length > 0);
  } catch {
    return false;
  }
}

/**
 * Run a pass. `byClick`: he pressed something, so the call may ask for his yes. Otherwise the pass waits
 * (status `waiting`) until a call would not ask. Passes run one at a time; asked for while one runs, a
 * pass follows it once (asks in between share that one).
 */
export function passNow(mcp: CalendarMcp & Pick<HostMcp, 'listTools'>, opts: { byClick: boolean }): Promise<PassReport | undefined> {
  if (queued) {
    if (opts.byClick) queuedByClick = true;
    return queued;
  }
  queuedByClick = opts.byClick;
  const next = chain.then(() => {
    queued = null;
    return onePass(mcp, queuedByClick);
  });
  queued = next;
  chain = next.catch(() => undefined);
  return next;
}

let chain: Promise<unknown> = Promise.resolve();
let queued: Promise<PassReport | undefined> | null = null;
let queuedByClick = false;

async function onePass(mcp: CalendarMcp & Pick<HostMcp, 'listTools'>, byClick: boolean): Promise<PassReport | undefined> {
  if (!byClick && !(await mayCallUnasked(mcp))) {
    setMirrorStatus({ waiting: true });
    return undefined;
  }
  startedAt = Date.now();
  setMirrorStatus({ running: true });
  try {
    const report = await runPass(mcp);
    if (report.off) {
      setMirrorStatus({ running: false });
      return report;
    }
    // Every call answered, or the calendar itself refused one: his yes was given in this view.
    if (report.calls > 0 && (!report.error || report.error === 'tool_error')) markAllowed();
    const counts = { created: report.created, updated: report.updated, deleted: report.deleted, adopted: report.adopted };
    if (report.error) setMirrorStatus({ running: false, error: report.error });
    else setMirrorStatus({ running: false, error: undefined, waiting: false, lastAt: Date.now(), last: counts });
    return report;
  } catch (e) {
    setMirrorStatus({ running: false, error: 'upstream_error' });
    console.warn('Chronicle calendar pass failed', e);
    return undefined;
  }
}
