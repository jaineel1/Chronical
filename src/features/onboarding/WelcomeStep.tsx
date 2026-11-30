import { useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { hostPauseRounds, hostReplaceLocal } from '@/data/hostSave';
import { importBackup } from '@/data/repo';
import { seedDemo } from '@/data/seed';
import type { BackupFile } from '@/data/types';
import { isHosted } from '@/lib/claude/host';
import { Button, TextArea, TextInput } from '@/ui/primitives';
import { parseBackupText, restoreBackup } from '@/features/vault/backupText';
import { PixelSprite } from '@/ui/PixelSprite';
import { CAMPFIRE_LOGO_MAP, CAMPFIRE_LOGO_PALETTE, HERO_MAP, HERO_PALETTE } from '@/ui/sprites';
import { NAME_QUESTION_ID, PARTS, QUESTION_COUNT } from './questions';
import { WizardFrame } from './WizardFrame';
import { pathForStep, useWizard } from './wizard';

const TOTAL_MINUTES = PARTS.reduce((a, p) => a + p.minutes, 0);

export function WelcomeStep() {
  const hosted = isHosted();
  const wiz = useWizard();
  const navigate = useNavigate();
  const [needName, setNeedName] = useState(false);
  const [busy, setBusy] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [restoreError, setRestoreError] = useState<string>();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasted, setPasted] = useState('');
  const [pasteError, setPasteError] = useState<string>();

  const nameAnswer = wiz.answers[NAME_QUESTION_ID];
  const name = typeof nameAnswer === 'string' ? nameAnswer : '';
  // Reopening the app mid-sheet: go straight back to the saved part, once per visit.
  const resumeTo = !wiz.resumed && !wiz.editMode && wiz.initialStep >= 1 ? pathForStep(wiz.initialStep) : null;
  const { markResumed, saveStep } = wiz;

  useEffect(() => {
    if (resumeTo) return;
    markResumed();
    saveStep(0);
  }, [resumeTo, markResumed, saveStep]);

  if (resumeTo) return <Navigate to={resumeTo} replace />;

  async function begin() {
    if (!name.trim()) {
      setNeedName(true);
      document.getElementById('welcome-name')?.focus();
      return;
    }
    setBusy(true);
    wiz.setAnswer(NAME_QUESTION_ID, name.trim());
    await wiz.flush();
    navigate('/onboarding/part/1');
  }

  async function demo() {
    setBusy(true);
    setSeeding(true);
    wiz.holdRedirect(true);
    try {
      await wiz.flush();
      // A save round in flight must not land in the middle of the seeding (claude.ai build).
      await (hosted ? hostPauseRounds(() => seedDemo()) : seedDemo());
      navigate('/', { replace: true });
    } catch {
      wiz.holdRedirect(false);
      setSeeding(false);
      setBusy(false);
    }
  }

  /** A game played in another build, brought in from its backup file (Vault, Data, Export backup). */
  async function restore(f: File | undefined) {
    if (!f) return;
    setRestoreError(undefined);
    setBusy(true);
    wiz.holdRedirect(true);
    try {
      let parsed: unknown;
      try {
        parsed = JSON.parse(await f.text());
      } catch {
        throw new Error(`${f.name} is not a JSON file.`);
      }
      const file = parsed as BackupFile;
      // In the claude.ai build the restored game must overwrite the save in Claude, not merge with it.
      await (hosted ? hostReplaceLocal(() => importBackup(file, 'replace')) : importBackup(file, 'replace'));
      navigate('/', { replace: true });
    } catch (e) {
      wiz.holdRedirect(false);
      setBusy(false);
      setRestoreError(e instanceof Error ? e.message : 'The backup could not be read. Nothing was changed.');
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  /** A game from another build, pasted as text (its Vault, Data, Copy backup): nothing here to replace yet. */
  async function restorePasted() {
    const r = parseBackupText(pasted);
    if (!r.ok) {
      setPasteError(r.error);
      return;
    }
    setPasteError(undefined);
    setBusy(true);
    wiz.holdRedirect(true);
    try {
      await restoreBackup(r.file);
      navigate('/', { replace: true });
    } catch (e) {
      wiz.holdRedirect(false);
      setBusy(false);
      setPasteError(e instanceof Error ? e.message : 'The backup could not be read. Nothing was changed.');
    }
  }

  return (
    <WizardFrame title="Chronicle" meta="Day 0">
      <div className="flex pt-1 pb-2" aria-hidden="true">
        <div className="tile p-5">
          <PixelSprite map={CAMPFIRE_LOGO_MAP} palette={CAMPFIRE_LOGO_PALETTE} scale={3} />
        </div>
        <PixelSprite map={HERO_MAP} palette={HERO_PALETTE} scale={5} className="hidden" />
        <div className="hidden" />
      </div>

      <div className="flex flex-col gap-6">
        <p className="letter">
          <span className="drop">Y</span>our life, kept like a game. Five pillars, real routines with real costs, and a game master who writes you a
          letter every morning from what you logged the night before. It starts with the Origin Sheet: {QUESTION_COUNT} questions in ten parts,
          about {TOTAL_MINUTES} minutes, saved as you go.
        </p>

        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] text-ash">What should the game call you?</span>
          <TextInput
            id="welcome-name"
            value={name}
            onChange={(e) => {
              setNeedName(false);
              wiz.setAnswer(NAME_QUESTION_ID, e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void begin();
            }}
            placeholder="Your name"
            autoComplete="given-name"
            className="font-serif"
            data-testid="welcome-name"
          />
          {needName ? <span className="text-bad">The game needs a name to call you.</span> : null}
        </label>

        <div className="flex flex-col gap-3">
          <Button size="lg" onClick={begin} disabled={busy}>
            Begin the Origin Sheet
          </Button>
          <Button variant="outline" onClick={demo} disabled={busy}>
            {seeding ? 'Setting up the demo' : 'Try the demo first'}
          </Button>
          {/* The artifact build cannot reach GitHub; its game comes back from Claude's store by itself. */}
          {hosted ? (
            <>
              <Button variant="text" className="self-start" onClick={() => fileRef.current?.click()} disabled={busy}>
                Bring in a backup file
              </Button>
              <input ref={fileRef} type="file" accept="application/json,.json" className="sr-only" tabIndex={-1} aria-label="Backup file" onChange={(e) => void restore(e.target.files?.[0])} data-testid="welcome-restore" />
              {restoreError ? <span className="text-bad">{restoreError}</span> : null}
            </>
          ) : (
            <Button variant="text" className="self-start" onClick={() => navigate('/sync')} disabled={busy} data-testid="welcome-sync">
              Sync from another device
            </Button>
          )}
        </div>

        {/* Copy and paste carries a game between the page in Claude and the standalone apps, in both directions. */}
        <div className="flex flex-col gap-2">
          <Button variant="text" className="self-start" onClick={() => setPasteOpen((o) => !o)} disabled={busy} aria-expanded={pasteOpen} data-testid="welcome-paste-open">
            Paste a backup
          </Button>
          {pasteOpen ? (
            <>
              <TextArea
                value={pasted}
                onChange={(e) => setPasted(e.target.value)}
                rows={4}
                placeholder="Paste the whole backup here"
                aria-label="Pasted backup"
                spellCheck={false}
                autoComplete="off"
                data-testid="welcome-paste-text"
              />
              <Button variant="outline" className="self-start" onClick={() => void restorePasted()} disabled={busy || !pasted.trim()} data-testid="welcome-paste-use">
                Bring in this backup
              </Button>
              {pasteError ? <span className="text-bad">{pasteError}</span> : null}
            </>
          ) : null}
        </div>

        <p className="text-[14px] text-ash">
          {hosted
            ? 'Your game is kept in your Claude account, private to you. What you log is sent to Claude when you ask it to read your day.'
            : 'Everything stays on this device. Nothing is sent anywhere until you copy it yourself.'}
        </p>
      </div>
    </WizardFrame>
  );
}
