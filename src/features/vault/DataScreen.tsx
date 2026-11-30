import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useProfile } from '@/data/hooks';
import { hostReplaceLocal, hostUseStoreGame } from '@/data/hostSave';
import { retryHostSave, useHostSaveState } from '@/data/hostSaveState';
import { exportBackup, profileRepo, promptRepo, resetAll } from '@/data/repo';
import { startOwnGame } from '@/data/seed';
import type { BackupFile, Profile } from '@/data/types';
import { getHostDb, getHostUserId, isHosted } from '@/lib/claude/host';
import { canDownload, copyText, downloadText } from '@/lib/clipboard';
import { toDayKey } from '@/lib/dates';
import { Button, Section, SectionHeader, TextArea, TextInput } from '@/ui/primitives';
import { parseBackupText, restoreBackup } from './backupText';
import { dayOf, formatBytes, formatStamp, plural } from './format';
import { VaultPage } from './VaultPage';

const TABLE_LABEL: Record<string, [string, string]> = {
  dayLogs: ['day log', 'day logs'],
  routines: ['routine', 'routines'],
  routineLogs: ['routine tick', 'routine ticks'],
  goals: ['goal', 'goals'],
  skills: ['skill', 'skills'],
  people: ['person', 'people'],
  books: ['book', 'books'],
  prompts: ['prompt', 'prompts'],
  affirmations: ['kept affirmation', 'kept affirmations'],
};

function isBackupFile(x: unknown): x is BackupFile {
  const b = x as Partial<BackupFile> | null;
  return !!b && b.app === 'chronicle' && b.version === 1 && typeof b.tables === 'object' && b.tables !== null;
}

function summarize(file: BackupFile): { total: number; parts: string[] } {
  let total = 0;
  const parts: string[] = [];
  for (const [name, rows] of Object.entries(file.tables)) {
    const n = Array.isArray(rows) ? rows.length : 0;
    total += n;
    const label = TABLE_LABEL[name];
    if (label && n) parts.push(`${n.toLocaleString('en-IN')} ${n === 1 ? label[0] : label[1]}`);
  }
  return { total, parts };
}

function fileDate(): string {
  return toDayKey(new Date());
}

/** The backup without the API key: a file that travels should not carry a secret. */
async function backupWithoutKey(): Promise<BackupFile> {
  const backup = await exportBackup();
  const profiles = (backup.tables.profile ?? []) as Profile[];
  backup.tables.profile = profiles.map((p) => ({ ...p, settings: { ...p.settings, apiKey: undefined } }));
  return backup;
}

/** Text copied in place of a download (the claude.ai build): what happened, or the text to copy by hand. */
interface Copied {
  ok: boolean;
  text: string;
  /** What was copied, for the line that says so ("The backup"). */
  what: string;
  /** What to do with it next. */
  next?: string;
}

function CopiedNote({ copied, testId }: { copied: Copied | null; testId: string }) {
  if (!copied) return null;
  if (copied.ok) return <span className="text-ash">{`Copied. ${copied.what} is on the clipboard.${copied.next ? ` ${copied.next}` : ''}`}</span>;
  return (
    <div className="flex flex-col gap-1">
      <span className="text-bad">The browser refused the clipboard. Select all of the text below and copy it yourself.</span>
      <TextArea readOnly value={copied.text} rows={5} aria-label={`${copied.what} text`} onFocus={(e) => e.currentTarget.select()} data-testid={testId} />
    </div>
  );
}

/** Downloads are blocked inside Claude: said once where the copies stand in for them. */
const NO_DOWNLOADS = 'Files cannot be saved from inside Claude, so these are copied to the clipboard instead.';

export const DANGER ='inline-flex h-11 cursor-pointer items-center justify-center whitespace-nowrap rounded-full border-[1.5px] border-bad bg-transparent px-5 text-bad disabled:cursor-default disabled:opacity-50';

export function DataScreen() {
  const profile = useProfile();
  const navigate = useNavigate();
  const fileRef = useRef<HTMLInputElement>(null);
  const [storage, setStorage] = useState<{ usage?: number; quota?: number; persisted?: boolean } | null>(null);
  const [exported, setExported] = useState<string | null>(null);
  const [pending, setPending] = useState<{ file: BackupFile; name: string } | null>(null);
  const [importMsg, setImportMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [datasetMsg, setDatasetMsg] = useState<string | null>(null);
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  // Copy and paste: the bridge between the claude.ai build and the standalone apps.
  const [copied, setCopied] = useState<Copied | null>(null);
  const [copiedExport, setCopiedExport] = useState<Copied | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasted, setPasted] = useState('');
  // The claude.ai build's stuck state: this browser and the Claude save hold two different games.
  const hostSave = useHostSaveState();
  const [useStore, setUseStore] = useState<'ask' | 'busy' | null>(null);
  const [useStoreMsg, setUseStoreMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let live = true;
    const s = typeof navigator !== 'undefined' ? navigator.storage : undefined;
    void (async () => {
      const est = s?.estimate ? await s.estimate().catch(() => undefined) : undefined;
      const persisted = s?.persisted ? await s.persisted().catch(() => undefined) : undefined;
      if (live) setStorage({ usage: est?.usage, quota: est?.quota, persisted });
    })();
    return () => {
      live = false;
    };
  }, [importMsg]);

  async function exportAll() {
    if (!canDownload()) {
      await copyBackup();
      return;
    }
    const backup = await backupWithoutKey();
    const name = `chronicle-backup-${fileDate()}.json`;
    downloadText(name, JSON.stringify(backup, null, 2), 'application/json');
    setExported(`Saved ${name}: ${summarize(backup).total.toLocaleString('en-IN')} rows.`);
  }

  async function chooseFile(f: File | undefined) {
    setImportMsg(null);
    setPending(null);
    if (!f) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(await f.text());
    } catch {
      setImportMsg({ ok: false, text: `${f.name} is not a JSON file.` });
      return;
    }
    if (!isBackupFile(parsed)) {
      setImportMsg({ ok: false, text: `${f.name} is not a Chronicle backup.` });
      return;
    }
    setPending({ file: parsed, name: f.name });
  }

  async function confirmImport() {
    if (!pending) return;
    setBusy(true);
    try {
      const keptKey = profile?.settings.apiKey;
      const file = pending.file;
      // In the claude.ai build the restored game must overwrite the save in Claude, not merge with it.
      await restoreBackup(file);
      const restored = await profileRepo.get();
      if (restored && keptKey && !restored.settings.apiKey) await profileRepo.updateSettings({ apiKey: keptKey });
      const { total, parts } = summarize(pending.file);
      setImportMsg({ ok: true, text: `Restored ${total.toLocaleString('en-IN')} rows${parts.length ? `: ${parts.join(', ')}` : ''}.` });
      setPending(null);
      setPasted('');
      setPasteOpen(false);
    } catch (e) {
      setImportMsg({ ok: false, text: e instanceof Error ? e.message : 'The import failed. Nothing was changed.' });
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  /** The backup as text on the clipboard; where the clipboard refuses, the text to select by hand. */
  async function copyBackup() {
    const text = JSON.stringify(await backupWithoutKey());
    const ok = await copyText(text);
    setCopied({ ok, text, what: 'The backup', next: 'The API key is not in it.' });
  }

  /** A pasted backup goes to the same confirmation as a chosen file. */
  function choosePasted() {
    setImportMsg(null);
    setPending(null);
    const r = parseBackupText(pasted);
    if (!r.ok) {
      setImportMsg({ ok: false, text: r.error });
      return;
    }
    setPending({ file: r.file, name: 'the pasted backup' });
  }

  /** Replace this browser's game with the one in the Claude save (claude.ai build, after the second step). */
  async function takeStoreGame() {
    setUseStore('busy');
    setUseStoreMsg(null);
    try {
      const [db, userId] = await Promise.all([getHostDb(), getHostUserId()]);
      if (!db || !userId) throw new Error('This page cannot reach your Claude account right now. Nothing was changed.');
      // The API key stays in this browser (hostUseStoreGame keeps it).
      const report = await hostUseStoreGame({ db, userId });
      setUseStoreMsg({ ok: true, text: `This browser now holds the game in your Claude account: ${report.received.toLocaleString('en-IN')} rows.` });
      setUseStore(null);
      retryHostSave();
    } catch (e) {
      setUseStoreMsg({ ok: false, text: e instanceof Error ? e.message : 'The save in your Claude account could not be read. Nothing was changed.' });
      setUseStore('ask');
    }
  }

  async function exportDataset() {
    const rows = (await promptRepo.dataset()).sort((a, b) => a.sentAt.localeCompare(b.sentAt));
    if (rows.length === 0) {
      setDatasetMsg('No parsed replies yet. Every night you paste adds one line.');
      return;
    }
    const lines = rows.map((p) =>
      JSON.stringify({ prompt: p.promptMd, reply: p.replyMd, kind: p.kind, date: p.subject && /^\d{4}-\d{2}-\d{2}$/.test(p.subject) ? p.subject : dayOf(p.sentAt) }),
    );
    const text = `${lines.join('\n')}\n`;
    if (!canDownload()) {
      setDatasetMsg(null);
      const ok = await copyText(text);
      setCopiedExport({ ok, text, what: `The dataset (${plural(rows.length, 'pair')}, one JSON line each)`, next: 'Paste it into a .jsonl file to keep it.' });
      return;
    }
    downloadText(`chronicle-dataset-${fileDate()}.jsonl`, text, 'application/x-ndjson');
    setDatasetMsg(`Saved ${plural(rows.length, 'pair')}.`);
  }

  async function exportStateOfMe() {
    if (!profile) return;
    const md = [
      profile.stateOfMeMd?.trim() || '# State of Me\n\n_Not written yet._',
      '',
      '---',
      '',
      profile.originSheetMd?.trim() || '# Origin Sheet\n\n_Not answered yet._',
      '',
    ].join('\n');
    if (!canDownload()) {
      const ok = await copyText(md);
      setCopiedExport({ ok, text: md, what: 'Your State of Me and Origin Sheet', next: 'Paste them into any chat or note.' });
      return;
    }
    downloadText(`chronicle-state-of-me-${fileDate()}.md`, md, 'text/markdown;charset=utf-8');
  }

  async function ownGame() {
    setBusy(true);
    if (isHosted()) {
      // startOwnGame, with the wipe pushed over the save in Claude: a merge would bring back rows
      // another device added or edited since this browser last saved.
      await hostReplaceLocal(resetAll);
      await profileRepo.ensure('');
    } else {
      await startOwnGame();
    }
    navigate('/onboarding');
  }

  async function resetEverything() {
    if (confirm.trim() !== 'RESET') return;
    setBusy(true);
    await (isHosted() ? hostReplaceLocal(resetAll) : resetAll());
    await profileRepo.ensure('');
    navigate('/onboarding');
  }

  async function askToPersist() {
    const ok = await navigator.storage?.persist?.().catch(() => false);
    setStorage((s) => ({ ...(s ?? {}), persisted: !!ok }));
  }

  const meta = storage?.usage !== undefined ? `${formatBytes(storage.usage)} on this device` : 'this device';
  const pendingSummary = pending ? summarize(pending.file) : null;

  return (
    <VaultPage title="Data" meta={meta}>
      <SectionHeader title="Backup" note="once a week is enough" />
      <Section className="gap-3 pb-2">
        <p className="text-ash">
          {canDownload()
            ? 'Everything in the game as one JSON file. Keep it somewhere that is not this phone. The API key is never written into it.'
            : `Everything in the game as one piece of text. ${NO_DOWNLOADS} Paste it somewhere outside Claude to keep it. The API key is never written into it.`}
        </p>
        <span className="flex flex-wrap items-center gap-3">
          <Button onClick={() => void exportAll()} data-testid={canDownload() ? 'export-backup' : 'copy-backup'}>
            {canDownload() ? 'Export backup' : 'Copy backup'}
          </Button>
          <Button variant="outline" onClick={() => fileRef.current?.click()} disabled={busy}>
            Import backup
          </Button>
          <input ref={fileRef} type="file" accept="application/json,.json" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => void chooseFile(e.target.files?.[0])} data-testid="import-file" />
        </span>
        {exported ? <span className="text-ash">{exported}</span> : null}
        {pending && pendingSummary ? (
          <div className="flex flex-col gap-2 rounded-inner border-[1.5px] border-dashed border-bad p-3" data-testid="import-confirm">
            <span>
              Replace everything on this device with {pending.name}
              {pending.file.exportedAt ? `, saved ${formatStamp(pending.file.exportedAt)}` : ''}?
            </span>
            <span className="text-ash">
              {pendingSummary.total.toLocaleString('en-IN')} rows{pendingSummary.parts.length ? `: ${pendingSummary.parts.join(', ')}` : ''}. What is here now is
              deleted first{isHosted() ? ', here and in your Claude save' : ''}.
            </span>
            <span className="flex flex-wrap items-center gap-4">
              <button type="button" className={DANGER} onClick={confirmImport} disabled={busy}>
                Replace everything
              </button>
              <Button variant="text" className="px-0!" onClick={() => setPending(null)} disabled={busy}>
                Cancel
              </Button>
            </span>
          </div>
        ) : null}
        {importMsg ? <span className={importMsg.ok ? 'text-ash' : 'text-bad'}>{importMsg.text}</span> : null}

        {/* Copy and paste: the only way between the claude.ai build and the standalone apps (no files, no GitHub there). */}
        <div className="flex flex-col gap-2" data-testid="backup-text">
          <span className="text-ash">
            {isHosted()
              ? 'To move this game to the iPhone or Windows app: copy the backup here, paste it there (Vault, Data, Paste a backup).'
              : 'To move a game from the Chronicle page in Claude, copy its backup there and paste it here. Copy backup does the reverse.'}
          </span>
          <span className="flex flex-wrap items-center gap-3">
            {canDownload() ? (
              <Button variant="outline" onClick={() => void copyBackup()} disabled={busy} data-testid="copy-backup">
                Copy backup
              </Button>
            ) : null}
            <Button variant="outline" onClick={() => setPasteOpen((o) => !o)} disabled={busy} aria-expanded={pasteOpen} data-testid="paste-backup-open">
              Paste a backup
            </Button>
          </span>
          <CopiedNote copied={copied} testId="backup-text-out" />
          {pasteOpen ? (
            <div className="flex flex-col gap-2">
              <TextArea
                value={pasted}
                onChange={(e) => setPasted(e.target.value)}
                rows={5}
                placeholder="Paste the whole backup here"
                aria-label="Pasted backup"
                spellCheck={false}
                autoComplete="off"
                data-testid="paste-backup-text"
              />
              <Button variant="outline" className="self-start" onClick={choosePasted} disabled={busy || !pasted.trim()} data-testid="paste-backup-use">
                Bring in this backup
              </Button>
            </div>
          ) : null}
        </div>
      </Section>

      {isHosted() && (hostSave.blocked || useStoreMsg) ? (
        <>
          <SectionHeader title="Your Claude save" note={hostSave.blocked ? 'not saving' : undefined} />
          <Section className="gap-3 pb-2">
            {hostSave.blocked ? (
              <>
                <p className="text-mid" data-testid="host-blocked">
                  {hostSave.error} Changes made here are not reaching your Claude account until one game is chosen.
                </p>
                <p className="text-mid">
                  To keep the game in your Claude account, use it here: this browser&apos;s game is deleted and the other takes its place. To keep this
                  browser&apos;s game instead, Copy backup, then paste it back with Paste a backup: it then replaces the one in your account.
                </p>
                {useStore === null ? (
                  <Button variant="outline" className="self-start" onClick={() => setUseStore('ask')} data-testid="use-store-game">
                    Use the save in my Claude account
                  </Button>
                ) : (
                  <div className="flex flex-col gap-2 border border-dashed border-red p-3" data-testid="use-store-confirm">
                    <span>Delete the game in this browser and use the one in your Claude account?</span>
                    <span className="text-mid">Nothing in your Claude account changes. What only this browser holds is lost; copy a backup first to keep it.</span>
                    <span className="flex flex-wrap items-center gap-4">
                      <button type="button" className={DANGER} onClick={() => void takeStoreGame()} disabled={useStore === 'busy'}>
                        Use the save in my Claude account
                      </button>
                      <Button variant="text" className="px-0!" onClick={() => setUseStore(null)} disabled={useStore === 'busy'}>
                        Cancel
                      </Button>
                    </span>
                  </div>
                )}
              </>
            ) : null}
            {useStoreMsg ? <span className={useStoreMsg.ok ? 'text-mid' : 'text-red'}>{useStoreMsg.text}</span> : null}
          </Section>
        </>
      ) : null}

      <SectionHeader title="Exports" note={canDownload() ? undefined : 'copied, not downloaded'} />
      <Section className="gap-3 pb-2">
        {canDownload() ? null : <p className="text-ash">{NO_DOWNLOADS}</p>}
        <div className="flex flex-col gap-1">
          <Button variant="outline" className="self-start" onClick={() => void exportDataset()} data-testid="export-dataset">
            {canDownload() ? 'Export dataset' : 'Copy dataset'}
          </Button>
          <span className="text-ash">Every prompt with a reply that parsed, one JSON line each: the start of your own fine-tuning set.</span>
          {datasetMsg ? <span className="text-ash">{datasetMsg}</span> : null}
        </div>
        <div className="flex flex-col gap-1">
          <Button variant="outline" className="self-start" onClick={() => void exportStateOfMe()} data-testid="export-state-of-me">
            {canDownload() ? 'Export State of Me + Origin Sheet' : 'Copy State of Me + Origin Sheet'}
          </Button>
          <span className="text-ash">{canDownload() ? 'One markdown file you can read, print, or paste into any chat.' : 'One markdown text you can paste into any chat or note.'}</span>
        </div>
        <CopiedNote copied={copiedExport} testId="export-text-out" />
      </Section>

      <SectionHeader title="Storage" note={storage?.persisted ? 'kept by the browser' : undefined} />
      <Section className="gap-2 pb-2">
        <p className="text-ash">
          {storage?.usage !== undefined
            ? `Chronicle uses ${formatBytes(storage.usage)} here${storage.quota ? `, with about ${formatBytes(storage.quota)} free for it` : ''}.`
            : 'Everything lives in this browser’s database on this device.'}
        </p>
        {storage && storage.persisted === false && typeof navigator.storage?.persist === 'function' ? (
          <Button variant="text" className="self-start px-0!" onClick={askToPersist}>
            Ask the browser to keep it
          </Button>
        ) : null}
        <p className="text-ash">
          On iPhone, Safari can delete a site&apos;s data after 7 days without a visit. Add Chronicle to the Home Screen (Share, then Add to Home Screen) and export
          a backup every week.
        </p>
      </Section>

      <SectionHeader title="Start over" />
      <Section className="gap-4 pb-2">
        {profile?.settings.demo ? (
          <div className="flex flex-col gap-1">
            <Button variant="outline" className="self-start" onClick={ownGame} disabled={busy} data-testid="start-own-game">
              Start my own game
            </Button>
            <span className="text-ash">Clears the demo world and opens the Origin Sheet.</span>
          </div>
        ) : null}
        <div className="flex flex-col gap-2">
          <span className="text-ash">
            {isHosted()
              ? 'Reset deletes every log, letter, routine and answer in this browser and in your Claude save. Copy a backup first (Copy backup, above) and paste it somewhere outside Claude. Type RESET to confirm.'
              : 'Reset deletes every log, letter, routine and answer on this device. Export a backup first. Type RESET to confirm.'}
          </span>
          <span className="flex flex-wrap items-center gap-3">
            <span className="w-28">
              <TextInput value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="RESET" aria-label="Type RESET to confirm" autoComplete="off" spellCheck={false} />
            </span>
            <button type="button" className={DANGER} onClick={resetEverything} disabled={busy || confirm.trim() !== 'RESET'} data-testid="reset-everything">
              Reset everything
            </button>
          </span>
        </div>
      </Section>
    </VaultPage>
  );
}
