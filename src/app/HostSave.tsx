import { useEffect } from 'react';
import Dexie from 'dexie';
import { HostSaveBlocked, hostKnowsGen, hostManifestGen, hostManifestPath, hostPeekGen, hostSaveOnce, type HostStore } from '@/data/hostSave';
import { hostSyncDigest } from '@/data/hostDigest';
import { exposeInboxForTests, watchInbox, type InboxWatcher } from '@/data/hostInbox';
import { BOOT_TIMEOUT_MS, getHostSaveState, setHostRetry, setHostSaveState } from '@/data/hostSaveState';
import { getHostStoreAccess, isHosted, type HostDocSnapshot, type HostUnsubscribe } from '@/lib/claude/host';

/** Quiet time after the last change before the game is written to the store. */
const SETTLE_MS = 4000;
/** With no live listener (an older runtime, or one that ended), how often a visible page reads the manifest. */
export const PEEK_MS = 60_000;

const NOT_ANSWERING = `Your Claude account has not answered in ${BOOT_TIMEOUT_MS / 1000} seconds.`;

/** The host answered, and this page may not use the store or does not know who is signed in. */
export const NO_ACCESS = 'This page has no access to your Claude save: storage was not allowed here, or you are signed out.';

/** Asking the host for the store failed, so whether a game waits there is not known. */
export function unreadable(message: string): string {
  return `The save could not be read (${message}).`;
}

function messageOf(e: unknown, fallback: string): string {
  const message = (e as { message?: unknown } | null)?.message;
  return typeof message === 'string' && message ? message : fallback;
}

/**
 * In the claude.ai artifact build, keeps the game in the artifact's store: once when the page opens
 * (a fresh browser gets the game back), then a few seconds after every change and when the page is
 * left. Renders nothing; failures show in the shell, and the first read's state (hostSaveState `boot`)
 * holds the onboarding back until the store has said whether a game waits there. Does nothing in
 * every other build.
 *
 * Live sync: once the store is known the page listens to the save's manifest. A confirmed snapshot
 * naming a generation this page neither wrote nor merged starts a round, which pulls and merges (and
 * writes only when this browser holds something the store lacks). So do the page coming back into
 * view and the browser coming back online. Triggers in one tick make one round; a trigger while a round
 * runs makes at most one more, and only if the store still holds news. A listener that ends with an
 * error, or a runtime with none, falls back to reading the manifest once a minute while visible.
 */
export function HostSave({ peekMs = PEEK_MS }: { peekMs?: number } = {}) {
  useEffect(() => {
    if (!isHosted()) {
      setHostSaveState({ boot: 'ready' });
      return;
    }
    exposeInboxForTests();
    let live = true;
    let store: HostStore | null = null;
    let connecting: Promise<HostStore | { reason: string }> | null = null;
    let running = false;
    let again = false;
    let listening = false;
    let timer: number | undefined;
    let bootTimer: number | undefined;
    /** The newest generation the store was seen to hold (listener or manifest read). */
    let latestGen: string | null = null;
    /** Something asked for a pull while a round ran: look again when it ends. */
    let pullAgain = false;
    let kickQueued = false;
    let unsubscribe: HostUnsubscribe | null = null;
    let peekTimer: number | undefined;
    let peeking = false;
    let inbox: InboxWatcher | null = null;

    const booting = () => getHostSaveState().boot !== 'ready';

    /** The first read gets BOOT_TIMEOUT_MS before the page says the store is not answering. */
    const startBootClock = () => {
      window.clearTimeout(bootTimer);
      bootTimer = window.setTimeout(() => {
        if (live && getHostSaveState().boot === 'loading') setHostSaveState({ boot: 'failed', bootError: NOT_ANSWERING });
      }, BOOT_TIMEOUT_MS);
    };
    const bootDone = () => {
      window.clearTimeout(bootTimer);
      if (booting()) setHostSaveState({ boot: 'ready', bootError: undefined });
    };

    /**
     * The store and the player, asked of the host once; a retry asks again if they never came. Resolves
     * the store, or the reason the page cannot use it (words for the player).
     */
    const connect = (): Promise<HostStore | { reason: string }> => {
      if (store) return Promise.resolve(store);
      if (!connecting) {
        connecting = getHostStoreAccess().then((access) => {
          connecting = null;
          if (access.state === 'error') return { reason: unreadable(access.message) };
          if (access.state === 'absent') return { reason: NO_ACCESS };
          store = { db: access.db, userId: access.userId };
          return store;
        });
      }
      return connecting;
    };

    /** A generation that is news here: neither written nor merged by this page. */
    const isNews = (gen: string) => !!store && !hostKnowsGen(store.userId, gen);

    /** A round soon, for news from the store. Calls in one tick make one round; during a round, one look after it. */
    const kick = () => {
      if (!live || kickQueued) return;
      kickQueued = true;
      window.setTimeout(() => {
        kickQueued = false;
        if (!live) return;
        if (running) {
          pullAgain = true;
          return;
        }
        window.clearTimeout(timer);
        void run();
      }, 0);
    };

    const onManifest = (snap: HostDocSnapshot) => {
      // Our own write before the store confirmed it, or no save at all: nothing to pull.
      if (snap.metadata?.hasPendingWrites || !snap.exists) return;
      const gen = hostManifestGen(snap.data());
      if (!gen) return;
      latestGen = gen;
      if (isNews(gen)) kick();
    };

    /** One manifest read; a round only when it names news. Nothing is written. */
    const peek = async () => {
      if (!live || !store || running || peeking) return;
      peeking = true;
      try {
        const gen = await hostPeekGen(store);
        if (gen) {
          latestGen = gen;
          if (isNews(gen)) kick();
        }
      } catch {
        /* the next look, or the next round, says what is wrong */
      } finally {
        peeking = false;
      }
    };

    const startPeeking = () => {
      unsubscribe = null;
      if (peekTimer !== undefined || !live) return;
      peekTimer = window.setInterval(() => {
        if (document.visibilityState === 'visible') void peek();
      }, peekMs);
    };

    const subscribe = (s: HostStore) => {
      const doc = s.db.doc(hostManifestPath(s));
      if (typeof doc.onSnapshot !== 'function') {
        startPeeking();
        return;
      }
      try {
        unsubscribe = doc.onSnapshot(onManifest, () => startPeeking());
      } catch {
        startPeeking();
      }
    };

    const onOnline = () => kick();

    const listen = (s: HostStore) => {
      if (listening) return;
      listening = true;
      Dexie.on('storagemutated', schedule);
      document.addEventListener('visibilitychange', onVisibility);
      window.addEventListener('online', onOnline);
      subscribe(s);
    };

    /**
     * Lines from outside the page (Claude elsewhere) are kept as they arrive, once a round has settled
     * this browser on the store's game: never into another player's game or a second game.
     */
    const canKeep = () => {
      const st = getHostSaveState();
      return live && st.active && !st.blocked && st.boot === 'ready';
    };
    const inboxAfterRound = (s: HostStore) => {
      if (!inbox) inbox = watchInbox(s, { canKeep });
      else inbox.poke();
    };

    const run = async () => {
      if (!live) return;
      const s = await connect();
      if (!live) return;
      if ('reason' in s) {
        // No store on this page (not granted, signed out), or asking for it failed. Whether a game waits
        // in the player's save is not known, so the onboarding must not open as if none did: the first
        // read fails and the page says why (Try again, or Go on without it with its warning). After the
        // first read the shell's save state says it.
        if (booting()) {
          window.clearTimeout(bootTimer);
          setHostSaveState({ boot: 'failed', bootError: s.reason });
        } else setHostSaveState({ error: s.reason });
        return;
      }
      if (running) {
        again = true;
        return;
      }
      running = true;
      try {
        listen(s);
        const report = await hostSaveOnce(s);
        // The game here was replaced, or another device wrote the store, while the round ran: run again,
        // at once while the page is still waiting for its first read.
        if (report.abandoned) again = true;
        else {
          setHostSaveState({ active: true, savedAt: report.savedAt, error: undefined, blocked: false });
          bootDone();
          // The digest for pushes follows the game this round settled on; it writes only when it changed.
          void hostSyncDigest(s).catch((e: unknown) => console.warn('Chronicle digest not written', e));
          inboxAfterRound(s);
        }
      } catch (e) {
        console.error('Chronicle save to Claude failed', e);
        const message = messageOf(e, 'The store could not be reached.');
        // A blocked round kept nothing in Claude: the shell must not say the game is saved there.
        const blocked = e instanceof HostSaveBlocked;
        setHostSaveState({ ...(blocked ? { active: false } : {}), error: message, blocked });
        // A blocked round read the store; it is the local game that is in the way, and the page shows it.
        if (blocked) bootDone();
        else if (booting()) {
          window.clearTimeout(bootTimer);
          setHostSaveState({ boot: 'failed', bootError: message });
        }
      } finally {
        running = false;
        if (pullAgain && live) {
          pullAgain = false;
          // Asked for while this round ran: only news the round did not already bring in starts another.
          if (latestGen && isNews(latestGen)) {
            again = false;
            kick();
          }
        }
        if (again && live) {
          again = false;
          if (booting()) void run();
          else schedule();
        }
      }
    };
    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void run(), SETTLE_MS);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        window.clearTimeout(timer);
        void run();
      } else if (document.visibilityState === 'visible') kick();
    };

    setHostRetry(() => {
      window.clearTimeout(timer);
      // A host that never answered is asked again, not waited on twice.
      if (!store) connecting = null;
      startBootClock();
      void run();
    });
    startBootClock();
    void run();

    return () => {
      live = false;
      setHostRetry(null);
      window.clearTimeout(timer);
      window.clearTimeout(bootTimer);
      window.clearInterval(peekTimer);
      unsubscribe?.();
      unsubscribe = null;
      inbox?.stop();
      inbox = null;
      Dexie.on('storagemutated').unsubscribe(schedule);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
    };
  }, [peekMs]);
  return null;
}
