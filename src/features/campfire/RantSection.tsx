import { useState } from 'react';
import { noteRepo } from '@/data/repo';
import type { DayLog, Note } from '@/data/types';
import { clockTime } from '@/lib/game/calendar';
import { Button, Section, SectionHeader, TextArea } from '@/ui/primitives';
import { isHosted } from '@/lib/claude/host';
import { TextButton, TextLink } from './parts';
import { useNotes } from './queries';

export const RANT_CHANGED_ERROR = 'This note changed while you were editing it (the talk may have added to it). Your text is still here: copy it, press Cancel to see the new version, and edit again.';

function RantRow({ note }: { note: Note }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(note.text);
  const [error, setError] = useState<string>();
  /** The version of the note the edit started from. */
  const [base, setBase] = useState(note.updatedAt);

  /** Edit what the note holds now: the talk may have added to it since this row was first drawn. */
  function startEdit() {
    setText(note.text);
    setBase(note.updatedAt);
    setError(undefined);
    setEditing(true);
  }

  async function save() {
    setError(undefined);
    try {
      if (!text.trim()) throw new Error('A rant needs words. Delete it instead.');
      // One read-modify-write: the note is only written when nobody changed it since the edit began.
      let changed = false;
      const written = await noteRepo.revise(
        note.date,
        note.kind,
        (n) => {
          if (n.id !== note.id) return false;
          if (n.updatedAt !== base) changed = true;
          return !changed;
        },
        () => text,
        { create: false },
      );
      if (changed || !written) throw new Error(RANT_CHANGED_ERROR);
      setEditing(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The rant could not be saved.');
    }
  }

  return (
    <li className="flex flex-col gap-1 border-t border-line pt-2" data-testid="rant-note">
      <span className="text-ash">{clockTime(new Date(note.at))}</span>
      {editing ? (
        <>
          <TextArea aria-label="Edit the rant" rows={3} value={text} onChange={(e) => setText(e.target.value)} />
          <span className="flex gap-6">
            <TextButton onClick={() => void save()}>Save</TextButton>
            <TextButton
              onClick={() => {
                setText(note.text);
                setError(undefined);
                setEditing(false);
              }}
            >
              Cancel
            </TextButton>
          </span>
        </>
      ) : (
        <>
          <p className="m-0 whitespace-pre-wrap font-serif text-[16px] leading-[1.5]">{note.text}</p>
          <span className="flex gap-6">
            <TextButton onClick={startEdit}>Edit</TextButton>
            <TextButton onClick={() => void noteRepo.remove(note.id)}>Delete</TextButton>
          </span>
        </>
      )}
      {error ? <span className="text-bad">{error}</span> : null}
    </li>
  );
}

/** Free text for the game master: every save is one note, listed below with its time. */
export function RantSection({ date, log }: { date: string; log: DayLog | null }) {
  const notes = useNotes(date, 'rant');
  const [text, setText] = useState('');
  const [error, setError] = useState<string>();

  async function save() {
    setError(undefined);
    try {
      await noteRepo.add(date, 'rant', text);
      setText('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The rant could not be saved.');
    }
  }

  return (
    <>
      <SectionHeader title="Rant box" note="the game master reads it tonight" />
      <Section>
        <label htmlFor="rant-text" className="text-ash">
          Everything, unfiltered. The game master reads it tonight.
        </label>
        {isHosted() ? <TextLink to="/">Or say it out loud and get an answer now</TextLink> : null}
        <TextArea id="rant-text" rows={4} value={text} placeholder="Say it all" onChange={(e) => setText(e.target.value)} />
        <span className="flex items-baseline gap-4">
          <Button variant="outline" onClick={() => void save()} disabled={!text.trim()}>
            Save the rant
          </Button>
          {error ? <span className="text-bad">{error}</span> : null}
        </span>
        {notes && notes.length > 0 ? (
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {notes.map((n) => (
              <RantRow key={n.id} note={n} />
            ))}
          </ul>
        ) : null}
        {log?.rantReplyMd ? (
          <div className="flex flex-col gap-1 border-t border-line pt-2" data-testid="rant-reply">
            <span className="text-ash">The game master answers</span>
            <p className="m-0 whitespace-pre-wrap font-serif text-[16px] leading-[1.5]">{log.rantReplyMd}</p>
          </div>
        ) : null}
      </Section>
    </>
  );
}
