import { useState, type FormEvent, type KeyboardEvent } from 'react';
import { CHECKIN_FEELINGS_MAX, CHECKIN_FEELING_CHARS, CHECKIN_NOTE_CHARS } from '@/data/checkinRepo';
import { Button, Chip, TextInput } from '@/ui/primitives';
import { moodWord } from './lib';
import { MoodSteps } from './MoodSteps';
import { useKeepCheckin } from './queries';

/**
 * "How are you right now?": a step, then (optional) feelings and one line. Saving keeps a check-in
 * he can take back for a few seconds. `primary`: Save is the screen's one ember button (when Claude
 * is not on the page, so there is no "Talk it through").
 */
export function CheckinForm({ date, words, primary }: { date: string; words: readonly string[]; primary: boolean }) {
  const [mood, setMood] = useState<number | undefined>();
  const [picked, setPicked] = useState<string[]>([]);
  const [own, setOwn] = useState('');
  const [note, setNote] = useState('');
  const { kept, error, keep, undo } = useKeepCheckin();

  const chips = [...words, ...picked.filter((w) => !words.includes(w))];
  const toggle = (w: string) =>
    setPicked((p) => (p.includes(w) ? p.filter((x) => x !== w) : p.length < CHECKIN_FEELINGS_MAX ? [...p, w] : p));

  function addOwn() {
    const w = own.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, CHECKIN_FEELING_CHARS);
    if (!w) return;
    if (!picked.includes(w) && picked.length < CHECKIN_FEELINGS_MAX) setPicked((p) => [...p, w]);
    setOwn('');
  }

  function ownKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    addOwn();
  }

  async function save(e?: FormEvent) {
    e?.preventDefault();
    if (mood === undefined) return;
    const words = own.trim() ? [...picked, own.trim()] : picked;
    if (await keep({ date, mood, feelings: words, note })) {
      setMood(undefined);
      setPicked([]);
      setOwn('');
      setNote('');
    }
  }

  return (
    <form onSubmit={(e) => void save(e)} className="flex flex-col gap-4" data-testid="checkin-form">
      <MoodSteps label="How are you right now?" value={mood} onPick={(m) => setMood((v) => (v === m ? undefined : m))} />
      {mood !== undefined ? (
        <>
          <div className="flex flex-col gap-2">
            <span className="text-[13px] text-ash" id="feel-words">
              Any of these? Optional.
            </span>
            <div role="group" aria-labelledby="feel-words" className="flex flex-wrap gap-2" data-testid="feeling-chips">
              {chips.map((w) => (
                <Chip key={w} active={picked.includes(w)} onClick={() => toggle(w)}>
                  {w}
                </Chip>
              ))}
            </div>
            <TextInput
              value={own}
              onChange={(e) => setOwn(e.target.value)}
              onKeyDown={ownKey}
              onBlur={addOwn}
              maxLength={CHECKIN_FEELING_CHARS}
              placeholder="Your own word"
              aria-label="Your own word"
              data-testid="feeling-own"
            />
          </div>
          <label className="flex flex-col gap-1.5">
            <span className="text-[13px] text-ash">What is behind it?</span>
            <TextInput value={note} onChange={(e) => setNote(e.target.value)} maxLength={CHECKIN_NOTE_CHARS} placeholder="One line, if you want" data-testid="checkin-note" />
          </label>
          <div>
            <Button type="submit" variant={primary ? 'primary' : 'outline'} data-testid="checkin-save">
              Keep it: {moodWord(mood)}
            </Button>
          </div>
        </>
      ) : null}
      <div aria-live="polite" className="min-h-0">
        {kept ? (
          <p className="m-0 flex flex-wrap items-center gap-3 text-[14px]" data-testid="checkin-kept">
            <span>Kept: {moodWord(kept.mood)}{kept.feelings?.length ? `, ${kept.feelings.join(', ')}` : ''}.</span>
            <Button type="button" variant="text" onClick={() => void undo()} className="min-h-11" data-testid="checkin-undo">
              Undo
            </Button>
          </p>
        ) : null}
        {error ? (
          <p className="m-0 text-[14px] text-bad" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </form>
  );
}
