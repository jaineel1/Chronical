/**
 * For tests only: the artifact store as a map of documents, with the live members of the host's `db`
 * (onSnapshot, collection, acquire). Several "devices" share one FakeHostStore, each with its own `db`;
 * a write by any of them reaches every listener, as the host's stream does. Snapshots are delivered
 * after a macrotask, like a real round trip. Nothing here is used by the app.
 */
import type { HostCollection, HostDb, HostDbError, HostDoc, HostDocSnapshot, HostQuerySnapshot } from '@/lib/claude/host';

type Data = Record<string, unknown>;

interface DocListener {
  path: string;
  next: (snap: HostDocSnapshot) => void;
  error?: (e: HostDbError) => void;
}

interface CollectionListener {
  path: string;
  next: (snap: HostQuerySnapshot) => void;
  error?: (e: HostDbError) => void;
}

export interface FakeDeviceOptions {
  /** Leave out onSnapshot, collection and acquire, as an older runtime would. */
  legacy?: boolean;
  /** Before the confirmed snapshot of this device's own write, deliver one with hasPendingWrites. */
  pendingEcho?: boolean;
  /** Called after every set, with the path (to stage a race). */
  afterSet?: (path: string) => Promise<void> | void;
}

const later = () => new Promise<void>((r) => setTimeout(r, 0));

function segments(path: string): string[] {
  return path.split('/').filter(Boolean);
}

export class FakeHostStore {
  docs = new Map<string, Data>();
  leases = new Map<string, { holder: string; until: number }>();
  private docListeners = new Set<DocListener>();
  private collectionListeners = new Set<CollectionListener>();
  /** Counts of what was asked of the store. */
  counts = { get: 0, set: 0, delete: 0, acquire: 0, subscribe: 0 };
  /** Every acquire is refused while set (another device holds the lease). */
  refuseLeases = false;

  snap(path: string, pending = false): HostDocSnapshot {
    const d = this.docs.get(path);
    const id = segments(path).at(-1) ?? '';
    return { id, exists: d !== undefined, data: () => (d ? structuredClone(d) : undefined), metadata: { fromCache: false, hasPendingWrites: pending } };
  }

  /** The documents directly inside a collection. */
  inCollection(path: string): HostDocSnapshot[] {
    const depth = segments(path).length + 1;
    const prefix = `${segments(path).join('/')}/`;
    return [...this.docs.keys()].filter((k) => k.startsWith(prefix) && segments(k).length === depth).sort().map((k) => this.snap(k));
  }

  private query(path: string): HostQuerySnapshot {
    const docs = this.inCollection(path);
    return { docs, size: docs.length, empty: docs.length === 0, docChanges: () => docs.map((doc) => ({ type: 'added', doc })) };
  }

  /** Tell every listener of `path` (and of its collection) what it holds now. */
  async notify(path: string, writer?: FakeDevice): Promise<void> {
    const parent = segments(path).slice(0, -1).join('/');
    if (writer?.options.pendingEcho) {
      for (const l of [...this.docListeners]) if (l.path === path && writer.owns(l)) l.next(this.snap(path, true));
    }
    await later();
    for (const l of [...this.docListeners]) if (l.path === path) l.next(this.snap(path));
    for (const l of [...this.collectionListeners]) if (l.path === parent) l.next(this.query(parent));
  }

  /** A write from somewhere else (another device, Claude outside the page). */
  async write(path: string, data: Data): Promise<void> {
    this.docs.set(path, structuredClone(data));
    await this.notify(path);
  }

  async remove(path: string): Promise<void> {
    this.docs.delete(path);
    await this.notify(path);
  }

  /** End every listener with an error, as the host does when a stream is revoked. */
  kill(code = 'unavailable'): void {
    for (const l of [...this.docListeners]) l.error?.({ code, message: 'gone' });
    for (const l of [...this.collectionListeners]) l.error?.({ code, message: 'gone' });
    this.docListeners.clear();
    this.collectionListeners.clear();
  }

  listenerCount(): number {
    return this.docListeners.size + this.collectionListeners.size;
  }

  addDocListener(l: DocListener): () => void {
    this.counts.subscribe++;
    this.docListeners.add(l);
    void later().then(() => this.docListeners.has(l) && l.next(this.snap(l.path)));
    return () => void this.docListeners.delete(l);
  }

  addCollectionListener(l: CollectionListener): () => void {
    this.counts.subscribe++;
    this.collectionListeners.add(l);
    void later().then(() => this.collectionListeners.has(l) && l.next(this.query(l.path)));
    return () => void this.collectionListeners.delete(l);
  }

  collectionQuery(path: string): HostQuerySnapshot {
    return this.query(path);
  }

  device(options: FakeDeviceOptions = {}): FakeDevice {
    return new FakeDevice(this, options);
  }
}

export class FakeDevice {
  private mine = new Set<DocListener>();
  readonly db: HostDb;

  constructor(
    readonly store: FakeHostStore,
    readonly options: FakeDeviceOptions,
  ) {
    this.db = this.build();
  }

  owns(l: DocListener): boolean {
    return this.mine.has(l);
  }

  private doc(path: string): HostDoc {
    const store = this.store;
    const doc: HostDoc = {
      get: async () => {
        store.counts.get++;
        return store.snap(path);
      },
      set: async (data) => {
        store.counts.set++;
        store.docs.set(path, structuredClone(data));
        await this.options.afterSet?.(path);
        void store.notify(path, this);
      },
      delete: async () => {
        store.counts.delete++;
        store.docs.delete(path);
        void store.notify(path, this);
      },
    };
    if (this.options.legacy) return doc;
    doc.update = async (data) => {
      store.counts.set++;
      store.docs.set(path, { ...(store.docs.get(path) ?? {}), ...structuredClone(data) });
      void store.notify(path, this);
    };
    doc.onSnapshot = (next, error) => {
      const l: DocListener = { path, next, error };
      this.mine.add(l);
      return store.addDocListener(l);
    };
    doc.acquire = async ({ holder, ttlMs = 30_000 }) => {
      store.counts.acquire++;
      if (store.refuseLeases) return { acquired: false };
      const now = Date.now();
      const held = store.leases.get(path);
      if (held && held.holder !== holder && held.until > now) return { acquired: false, expiresAt: held.until };
      store.leases.set(path, { holder, until: now + ttlMs });
      return { acquired: true, expiresAt: now + ttlMs };
    };
    doc.collection = (name) => this.collection(`${path}/${name}`);
    return doc;
  }

  private collection(path: string): HostCollection {
    const store = this.store;
    return {
      doc: (id) => this.doc(`${path}/${id ?? Math.random().toString(36).slice(2, 12)}`),
      add: async (data) => {
        const id = Math.random().toString(36).slice(2, 12);
        await this.doc(`${path}/${id}`).set(data);
        return { id };
      },
      get: async () => store.collectionQuery(path),
      onSnapshot: (next, error) => store.addCollectionListener({ path, next, error }),
    };
  }

  private build(): HostDb {
    const db: HostDb = { doc: (p) => this.doc(p) };
    if (!this.options.legacy) db.collection = (p) => this.collection(p);
    return db;
  }
}
