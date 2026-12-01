import { devices, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * A fake claude.ai host for tests that need the artifact's store. The store lives in the test process,
 * so every browser context given it shares one copy, like a player's laptop and phone sharing his
 * Claude account. Each page gets a `window.claude` with `db`, `user` and `sample`; the phone has no
 * `dictation` or `tts`, as in the Claude mobile apps and Safari.
 */
export class FakeStore {
  docs = new Map<string, Record<string, unknown>>();
  /** Milliseconds `use('db')` waits before it answers. */
  useDelay = 0;
  /** Milliseconds each document read waits. */
  getDelay = 0;
  /** A `use('db')` asked while this is set is never answered (the host dropped it); turn it off and ask again. */
  hang = false;
  /** Every document read fails while this is set. */
  failGet = false;
  /** Counts document reads, so a test can tell the page asked again. */
  gets = 0;
  /** Counts document writes. */
  sets = 0;
  /** A change counter per path, so listeners (which poll it) can tell a document changed. */
  revs = new Map<string, number>();
  private rev = 0;
  leases = new Map<string, { holder: string; until: number }>();

  private touch(path: string): void {
    this.revs.set(path, ++this.rev);
  }

  /** A write from outside the pages (another Claude session, a scheduled task). */
  put(path: string, data: Record<string, unknown>): void {
    this.docs.set(path, JSON.parse(JSON.stringify(data)));
    this.touch(path);
  }

  /** The documents directly inside a collection path. */
  inCollection(path: string): string[] {
    const depth = path.split('/').length + 1;
    return [...this.docs.keys()].filter((k) => k.startsWith(`${path}/`) && k.split('/').length === depth).sort();
  }

  manifest(user = 'player-1'): { gen: string; game?: string } | null {
    return (this.docs.get(`data/users/${user}/save`) as { gen: string; game?: string } | undefined) ?? null;
  }

  /** The whole save, read back as the backup file it holds. */
  backup(user = 'player-1'): { tables: Record<string, Record<string, unknown>[]> } | null {
    const m = this.docs.get(`data/users/${user}/save`) as { gen: string; parts: number } | undefined;
    if (!m) return null;
    let text = '';
    for (let i = 0; i < m.parts; i++) text += String(this.docs.get(`data/users/${user}/save-${m.gen}-${i}`)?.text ?? '');
    return JSON.parse(text) as { tables: Record<string, Record<string, unknown>[]> };
  }

  async op(op: string, path: string, data: Record<string, unknown> | null): Promise<Record<string, unknown> | null> {
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    if (op === 'use-db') {
      if (this.useDelay) await sleep(this.useDelay);
      if (this.hang) await new Promise(() => undefined);
      return null;
    }
    if (op === 'get') {
      this.gets++;
      if (this.getDelay) await sleep(this.getDelay);
      if (this.failGet) throw new Error('The store is not answering.');
      const d = this.docs.get(path);
      return d ? JSON.parse(JSON.stringify(d)) : null;
    }
    if (op === 'set') {
      this.sets++;
      this.docs.set(path, JSON.parse(JSON.stringify(data)));
      this.touch(path);
      return null;
    }
    if (op === 'update') {
      this.sets++;
      this.docs.set(path, { ...(this.docs.get(path) ?? {}), ...JSON.parse(JSON.stringify(data)) });
      this.touch(path);
      return null;
    }
    if (op === 'delete') {
      this.docs.delete(path);
      this.touch(path);
      return null;
    }
    // What a listener polls: the change counter and the data, so it fires only on a change.
    if (op === 'watch') {
      const d = this.docs.get(path);
      return { rev: this.revs.get(path) ?? 0, data: d ? JSON.parse(JSON.stringify(d)) : null };
    }
    if (op === 'list') {
      const ids = this.inCollection(path);
      return {
        rev: ids.map((k) => `${k}:${this.revs.get(k) ?? 0}`).join(','),
        docs: ids.map((k) => ({ id: k.split('/').at(-1), data: JSON.parse(JSON.stringify(this.docs.get(k))) })),
      };
    }
    if (op === 'acquire') {
      const { holder, ttlMs } = (data ?? {}) as { holder?: string; ttlMs?: number };
      const now = Date.now();
      const held = this.leases.get(path);
      if (held && held.holder !== holder && held.until > now) return { acquired: false, expiresAt: held.until };
      const until = now + (ttlMs ?? 30_000);
      this.leases.set(path, { holder: String(holder), until });
      return { acquired: true, expiresAt: until };
    }
    throw new Error(`unknown op ${op}`);
  }
}

declare global {
  interface Window {
    __storeOp(op: string, path: string, data: Record<string, unknown> | null): Promise<Record<string, unknown> | null>;
    __sawWelcome?: boolean;
    __sawOnboarding?: boolean;
  }
}

function installHost({ phone, user }: { phone: boolean; user: string }) {
  const call = (op: string, path: string, data?: Record<string, unknown>) => window.__storeOp(op, path, data ?? null);
  type Data = Record<string, unknown>;
  const snap = (id: string, d: Data | null) => ({ id, exists: d !== null, data: () => d ?? undefined, metadata: { fromCache: false, hasPendingWrites: false } });
  const idOf = (path: string) => path.split('/').at(-1) ?? '';
  /** Listeners poll the store (like the host's refresh, only faster) and fire when what they watch changed. */
  const POLL_MS = 300;
  const poll = (read: () => Promise<{ rev: unknown } & Data>, fire: (r: Data) => void) => {
    let last: unknown = undefined;
    let stopped = false;
    const tick = async () => {
      if (stopped) return;
      try {
        const r = await read();
        if (!stopped && r.rev !== last) {
          last = r.rev;
          fire(r);
        }
      } catch {
        /* the next tick tries again, as the host retries */
      }
      if (!stopped) setTimeout(() => void tick(), POLL_MS);
    };
    void tick();
    return () => void (stopped = true);
  };
  const doc = (path: string): Data => ({
    get: async () => snap(idOf(path), (await call('get', path)) as Data | null),
    set: async (data: Data) => void (await call('set', path, data)),
    update: async (data: Data) => void (await call('update', path, data)),
    delete: async () => void (await call('delete', path)),
    onSnapshot: (next: (s: unknown) => void) =>
      poll(
        async () => (await call('watch', path)) as { rev: unknown } & Data,
        (r) => next(snap(idOf(path), (r.data as Data | null) ?? null)),
      ),
    acquire: async (opts: { holder: string; ttlMs?: number }) => call('acquire', path, { holder: opts.holder, ttlMs: opts.ttlMs }),
    collection: (name: string) => collection(`${path}/${name}`),
  });
  const query = (docs: { id: string; data: Data }[]) => {
    const list = docs.map((d) => snap(d.id, d.data));
    return { docs: list, size: list.length, empty: list.length === 0, docChanges: () => list.map((d) => ({ type: 'added', doc: d })) };
  };
  const collection = (path: string): Data => ({
    doc: (id?: string) => doc(`${path}/${id ?? Math.random().toString(36).slice(2, 12)}`),
    add: async (data: Data) => {
      const id = Math.random().toString(36).slice(2, 12);
      await call('set', `${path}/${id}`, data);
      return { id };
    },
    get: async () => query(((await call('list', path)) as { docs: { id: string; data: Data }[] }).docs),
    onSnapshot: (next: (s: unknown) => void) =>
      poll(
        async () => (await call('list', path)) as { rev: unknown } & Data,
        (r) => next(query(r.docs as { id: string; data: Data }[])),
      ),
  });
  const db = { doc, collection };
  const sample = Object.assign(async () => ({ text: 'Noted.', truncated: false }), { limits: async () => ({}) });
  const dictation = { start: async () => undefined, stop: async () => undefined, onPartial: () => undefined, onFinal: () => undefined, onState: () => undefined };
  const tts = { speak: async () => undefined, stop: () => undefined, onState: () => undefined };
  (window as unknown as { claude: unknown }).claude = {
    __testHooks: true,
    use: async (name: string) => {
      if (name === 'db') {
        await call('use-db', '');
        return db;
      }
      if (name === 'user') return { id: async () => user };
      if (name === 'sample') return sample;
      if (name === 'dictation') return phone ? null : dictation;
      if (name === 'tts') return phone ? null : tts;
      return null;
    },
  };
  // Remember whether the onboarding was ever on screen, however briefly.
  const watch = () => {
    const look = () => {
      const text = document.body?.innerText ?? '';
      if (text.includes('Begin the Origin Sheet')) window.__sawWelcome = true;
      if (location.hash.startsWith('#/onboarding')) window.__sawOnboarding = true;
    };
    new MutationObserver(look).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    window.addEventListener('hashchange', look);
    look();
  };
  if (document.documentElement) watch();
  else document.addEventListener('DOMContentLoaded', watch);
}

export type Device = 'laptop' | 'phone';

export async function hostContext(browser: Browser, store: FakeStore, device: Device, user = 'player-1'): Promise<BrowserContext> {
  const phone = device === 'phone';
  const iphone = devices['iPhone 13'];
  const context = await browser.newContext(
    phone
      ? { viewport: { width: 390, height: 844 }, userAgent: iphone.userAgent, deviceScaleFactor: iphone.deviceScaleFactor, isMobile: true, hasTouch: true }
      : { viewport: { width: 1280, height: 800 } },
  );
  await context.exposeFunction('__storeOp', (op: string, path: string, data: Record<string, unknown> | null) => store.op(op, path, data));
  await context.addInitScript(installHost, { phone, user });
  return context;
}

const FIXTURE = fileURLToPath(new URL('../tests/fixtures/backup-schema-3.json', import.meta.url));

/**
 * The schema-3 fixture as a real game: the same rows with the demo flag off. With `other`, a different
 * game (another identity, `createdAt` of profile `me`) under another name.
 */
export function realGameFile(other?: string): Buffer {
  const file = JSON.parse(readFileSync(FIXTURE, 'utf8')) as { tables: { profile: Record<string, unknown>[] } };
  for (const p of file.tables.profile) {
    (p.settings as Record<string, unknown>).demo = false;
    if (other) {
      p.displayName = other;
      p.createdAt = '2026-08-01T10:00:00.000Z';
      p.startedAt = '2026-08-01T10:00:00.000Z';
    }
  }
  return Buffer.from(JSON.stringify(file));
}

/** Bring the real game into a fresh browser through the welcome screen's "Bring in a backup file". */
export async function restoreRealGame(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: /Begin the Origin Sheet/ }).waitFor();
  await page.getByTestId('welcome-restore').setInputFiles({ name: 'chronicle-backup.json', mimeType: 'application/json', buffer: realGameFile() });
  await page.waitForURL(/#\/$/);
}

export const sawOnboarding = (page: Page) => page.evaluate(() => ({ welcome: !!window.__sawWelcome, onboarding: !!window.__sawOnboarding }));

/** Bring the real game into a browser that already holds a game, through Vault, Data, Import backup. */
export async function restoreRealGameInVault(page: Page): Promise<void> {
  await page.goto('/#/vault/data');
  await page.getByTestId('import-file').setInputFiles({ name: 'chronicle-backup.json', mimeType: 'application/json', buffer: realGameFile() });
  await page.getByTestId('import-confirm').getByRole('button', { name: 'Replace everything' }).click();
  await page.getByText(/^Restored \d/).waitFor();
}

/* ------------------------------ Google Calendar ------------------------------ */

interface FakeCalEvent {
  id: string;
  calendarId: string;
  summary: string;
  description?: string;
  start: { dateTime?: string; date?: string };
  end: { dateTime?: string; date?: string };
  created: string;
  reminders: { useDefault: boolean; overrides?: { method: string; minutes: number }[] };
  status: string;
}

/**
 * A fake of the host's `mcp` capability with one Google Calendar behind it, kept in the test process.
 * It answers list_calendars, list_events, create_event, update_event and delete_event in the shapes
 * the real connector gives, and counts every call. Give it to a context with `withCalendar`.
 */
export class FakeCalendarHost {
  readonly main = 'him@example.com';
  events = new Map<string, FakeCalEvent>();
  calls: { tool: string; input: Record<string, unknown> }[] = [];
  /** He said yes to the connector for the page (the first call asks). */
  allowed = false;
  private seq = 0;

  count(tool: string): number {
    return this.calls.filter((c) => c.tool === tool).length;
  }

  /** Events carrying Chronicle's marker, with their keys. */
  marked(): (FakeCalEvent & { key: string })[] {
    return [...this.events.values()].flatMap((e) => {
      const last = (e.description ?? '').split('\n').at(-1) ?? '';
      return last.startsWith('chronicle:') ? [{ ...e, key: last.slice('chronicle:'.length) }] : [];
    });
  }

  op(kind: string, tool: string, input: Record<string, unknown> | null): Record<string, unknown> {
    if (kind === 'list') {
      const names = ['list_calendars', 'list_events', 'create_event', 'update_event', 'delete_event'];
      return { servers: [{ server: 'Google Calendar', authStatus: this.allowed ? 'connected' : 'unknown', tools: names.map((name) => ({ name, description: this.allowed ? name : '' })) }] };
    }
    const a = input ?? {};
    this.calls.push({ tool, input: JSON.parse(JSON.stringify(a)) as Record<string, unknown> });
    this.allowed = true;
    const cal = typeof a.calendarId === 'string' ? a.calendarId : this.main;
    const time = (t: unknown, allDay: boolean) => (allDay ? { date: String(t).slice(0, 10) } : { dateTime: `${String(t).slice(0, 19)}+05:30` });
    const fail = (code: string) => ({ error: { code, message: code } });
    if (tool === 'list_calendars') return { payload: { calendars: [{ id: this.main, summary: this.main, timeZone: 'Asia/Kolkata' }] } };
    if (tool === 'create_event') {
      if (a.timeZone !== undefined) return fail('tool_error');
      const allDay = a.allDay === true;
      const e: FakeCalEvent = {
        id: `ev${++this.seq}`,
        calendarId: cal,
        summary: String(a.summary),
        description: typeof a.description === 'string' ? a.description : undefined,
        start: time(a.startTime, allDay),
        end: time(a.endTime, allDay),
        created: new Date(Date.UTC(2026, 10, 1) + this.seq * 1000).toISOString(),
        reminders: Array.isArray(a.overrideReminders) ? { useDefault: false, overrides: a.overrideReminders as { method: string; minutes: number }[] } : { useDefault: true },
        status: 'confirmed',
      };
      this.events.set(e.id, e);
      return { payload: { ...e } };
    }
    if (tool === 'update_event' || tool === 'delete_event') {
      const e = this.events.get(String(a.eventId));
      if (!e || e.calendarId !== cal) return fail('tool_error');
      if (tool === 'delete_event') {
        this.events.delete(e.id);
        return { payload: { id: e.id, status: 'cancelled' } };
      }
      const allDay = a.allDay === true || (a.allDay === undefined && !!e.start.date);
      if (typeof a.summary === 'string') e.summary = a.summary;
      if (typeof a.description === 'string') e.description = a.description;
      if (a.startTime) e.start = time(a.startTime, allDay);
      if (a.endTime) e.end = time(a.endTime, allDay);
      if (Array.isArray(a.overrideReminders)) e.reminders = { useDefault: false, overrides: a.overrideReminders as { method: string; minutes: number }[] };
      return { payload: { ...e } };
    }
    if (tool === 'list_events') {
      const from = String(a.startTime ?? '');
      const to = String(a.endTime ?? '');
      const text = typeof a.fullText === 'string' ? a.fullText.toLowerCase() : '';
      const events = [...this.events.values()].filter((e) => {
        const s = (e.start.dateTime ?? `${e.start.date}T00:00:00`).slice(0, 19);
        const en = (e.end.dateTime ?? `${e.end.date}T00:00:00`).slice(0, 19);
        return e.calendarId === cal && s < to && en > from && (!text || `${e.summary}\n${e.description ?? ''}`.toLowerCase().includes(text));
      });
      return { payload: { summary: cal, timeZone: 'Asia/Kolkata', defaultReminders: [], ...(events.length ? { events } : {}) } };
    }
    return fail('not_in_manifest');
  }
}

declare global {
  interface Window {
    __calOp(kind: string, tool: string, input: Record<string, unknown> | null): Promise<Record<string, unknown>>;
  }
}

function installCalendar() {
  const host = (window as unknown as { claude?: { use: (name: string) => Promise<unknown> } }).claude;
  if (!host) return;
  const use = host.use;
  const mcp = {
    listTools: async () => window.__calOp('list', '', null),
    callTool: async (_server: string, tool: string, input?: Record<string, unknown>) => {
      const r = await window.__calOp('call', tool, input ?? {});
      if (r.error) throw r.error;
      return { payload: r.payload, content: [] };
    },
    describeTool: async () => {
      throw { code: 'bad_request', message: 'no schema' };
    },
  };
  host.use = async (name: string) => (name === 'mcp' ? mcp : use(name));
}

/** Give a context made by `hostContext` the Google Calendar connector, answered by `cal`. */
export async function withCalendar(context: BrowserContext, cal: FakeCalendarHost): Promise<void> {
  await context.exposeFunction('__calOp', (kind: string, tool: string, input: Record<string, unknown> | null) => cal.op(kind, tool, input));
  await context.addInitScript(installCalendar);
}

/* ------------------------------ Voice faults ------------------------------ */

/**
 * How the host's microphone and voice misbehave in a context (the Claude iPhone app was seen to offer
 * them and do nothing). `dictation: 'dead'`: offered, `start()` resolves, nothing ever comes.
 * `tts: 'rejects'`: offered, every `speak()` rejects. `synth`: install a fake `speechSynthesis` that
 * speaks at once and records each utterance with sound in `window.__synth.said`.
 */
export interface VoiceFaults {
  dictation?: 'dead';
  tts?: 'rejects';
  synth?: boolean;
}

declare global {
  interface Window {
    __synth?: { said: string[]; silent: number };
    __dictationStarts?: number;
  }
}

function installVoiceFaults(faults: VoiceFaults) {
  if (faults.synth) {
    const h = { said: [] as string[], silent: 0 };
    window.__synth = h;
    type U = { text: string; volume: number; onstart?: (e: unknown) => void; onend?: (e: unknown) => void; onerror?: (e: unknown) => void };
    const queue: U[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    const next = () => {
      const u = queue[0];
      if (!u) return;
      if (u.volume > 0 && u.text) h.said.push(u.text);
      else h.silent++;
      u.onstart?.({});
      timer = setTimeout(() => {
        queue.shift();
        u.onend?.({});
        next();
      }, 100);
    };
    class FakeUtterance {
      volume = 1;
      rate = 1;
      voice: unknown = null;
      constructor(public text: string) {}
    }
    const synth = {
      speak: (u: U) => {
        queue.push(u);
        if (queue.length === 1) setTimeout(next, 0);
      },
      cancel: () => {
        clearTimeout(timer);
        queue.splice(0).forEach((u) => u.onerror?.({ error: 'interrupted' }));
      },
      getVoices: () => [{ name: 'Fake Samantha', lang: 'en-US', voiceURI: 'fake-sam', default: true }],
      addEventListener: () => undefined,
      resume: () => undefined,
    };
    Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: FakeUtterance, configurable: true });
  }
  const host = (window as unknown as { claude?: { use: (name: string) => Promise<unknown> } }).claude;
  if (!host) return;
  const use = host.use;
  const dictation = {
    start: async () => {
      window.__dictationStarts = (window.__dictationStarts ?? 0) + 1;
    },
    stop: async () => undefined,
    onPartial: () => undefined,
    onFinal: () => undefined,
    onState: () => undefined,
  };
  const tts = {
    speak: async () => {
      throw Object.assign(new Error('Speech is not available here.'), { code: 'unavailable' });
    },
    stop: () => undefined,
    onState: () => undefined,
  };
  host.use = async (name: string) =>
    name === 'dictation' && faults.dictation === 'dead' ? dictation : name === 'tts' && faults.tts === 'rejects' ? tts : use(name);
}

/** Give a context made by `hostContext` a microphone and a voice that misbehave as `faults` says. */
export async function withVoiceFaults(context: BrowserContext, faults: VoiceFaults): Promise<void> {
  await context.addInitScript(installVoiceFaults, faults);
}

/* ------------------------------ Google Drive ------------------------------ */

/**
 * A fake of the host's `mcp` capability with one Google Drive behind it, kept in the test process. It
 * answers `create_file` (a new file every call) and counts every call; `failNext` fails the next call with a
 * code. Give it to a context made by `hostContext` with `withDrive`.
 */
export class FakeDriveHost {
  files: { id: string; input: Record<string, unknown> }[] = [];
  calls: { server: string; tool: string; input: Record<string, unknown> }[] = [];
  failNext: string[] = [];

  op(server: string, tool: string, input: Record<string, unknown> | null): Record<string, unknown> {
    const a = input ?? {};
    this.calls.push({ server, tool, input: JSON.parse(JSON.stringify(a)) as Record<string, unknown> });
    if (server !== 'Google Drive') return { error: { code: 'server_not_connected', message: 'not connected' } };
    const fail = this.failNext.shift();
    if (fail) return { error: { code: fail, message: fail } };
    if (tool !== 'create_file') return { error: { code: 'not_in_manifest', message: tool } };
    const id = `file${this.files.length + 1}`;
    this.files.push({ id, input: a });
    return { payload: { id, webViewLink: `https://drive.example/${id}` } };
  }
}

declare global {
  interface Window {
    __driveOp(server: string, tool: string, input: Record<string, unknown> | null): Promise<Record<string, unknown>>;
  }
}

function installDrive() {
  const host = (window as unknown as { claude?: { use: (name: string) => Promise<unknown> } }).claude;
  if (!host) return;
  const use = host.use;
  const mcp = {
    listTools: async () => ({ servers: [{ server: 'Google Drive', authStatus: 'connected', tools: [{ name: 'create_file', description: 'create_file' }] }] }),
    callTool: async (server: string, tool: string, input?: Record<string, unknown>) => {
      const r = await window.__driveOp(server, tool, input ?? {});
      if (r.error) throw r.error;
      return { payload: r.payload, content: [] };
    },
    describeTool: async () => {
      throw { code: 'bad_request', message: 'no schema' };
    },
  };
  host.use = async (name: string) => (name === 'mcp' ? mcp : use(name));
}

/** Give a context made by `hostContext` the Google Drive connector, answered by `drive`. */
export async function withDrive(context: BrowserContext, drive: FakeDriveHost): Promise<void> {
  await context.exposeFunction('__driveOp', (server: string, tool: string, input: Record<string, unknown> | null) => drive.op(server, tool, input));
  await context.addInitScript(installDrive);
}
