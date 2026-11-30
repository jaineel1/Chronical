import { describe, expect, it } from 'vitest';
import { notesBlock } from './dayLog';
import { JOT_MARKER, alternating, appendTalk, clearTalkText, parseTalk, serializeTalk, unfiledJots, type TalkTurn } from './talk';

describe('jotted lines in the talk note', () => {
  it('writes the marker on its own line and reads it back as a jot', () => {
    const turns: TalkTurn[] = [
      { who: 'you', text: 'lunch 2 roti dal', jot: true },
      { who: 'you', text: 'bench 70 6 6 5', jot: true },
    ];
    const text = serializeTalk(turns);
    expect(text).toContain(`You: lunch 2 roti dal\n${JOT_MARKER}`);
    expect(parseTalk(text)).toEqual(turns);
  });

  it('escapes a typed line that only looks like the marker, so it can never fake a jot', () => {
    const turns: TalkTurn[] = [{ who: 'you', text: `the word\n${JOT_MARKER}\nin my line` }];
    const text = serializeTalk(turns);
    expect(text).toContain('\\[jotted]');
    expect(parseTalk(text)).toEqual(turns);
    // Escaped twice over still reads back exactly.
    const twice: TalkTurn[] = [{ who: 'you', text: `\\${JOT_MARKER}` }];
    expect(parseTalk(serializeTalk(twice))).toEqual(twice);
  });

  it('a jot with a photo marker beside it keeps both', () => {
    const t: TalkTurn[] = [{ who: 'you', text: 'meal', photos: ['abc'], jot: true }];
    expect(parseTalk(serializeTalk(t))).toEqual(t);
  });

  it('Claude turns never carry a jot', () => {
    expect(parseTalk(serializeTalk([{ who: 'gm', text: 'ok', jot: true }]))).toEqual([{ who: 'gm', text: 'ok' }]);
  });
});

describe('unfiled jots', () => {
  it('are the jots after Claude last answered', () => {
    const turns: TalkTurn[] = [
      { who: 'you', text: 'a', jot: true },
      { who: 'gm', text: 'filed' },
      { who: 'you', text: 'b', jot: true },
      { who: 'you', text: 'a real line' },
      { who: 'you', text: 'c', jot: true },
    ];
    expect(unfiledJots(turns).map((t) => t.text)).toEqual(['b', 'c']);
    expect(unfiledJots([...turns, { who: 'gm', text: 'done' }])).toEqual([]);
    expect(unfiledJots([])).toEqual([]);
  });

  it('an answer is put before lines jotted while it was written', () => {
    const note = serializeTalk([
      { who: 'you', text: 'plan my day' },
      { who: 'you', text: 'water 2 L', jot: true },
    ]);
    const after = parseTalk(appendTalk(note, [{ who: 'gm', text: 'Here is the plan.' }], { beforeJots: true }));
    expect(after.map((t) => t.text)).toEqual(['plan my day', 'Here is the plan.', 'water 2 L']);
    expect(unfiledJots(after).map((t) => t.text)).toEqual(['water 2 L']);
  });

  it('a clear keeps the marker in what is above it', () => {
    const note = clearTalkText(serializeTalk([{ who: 'you', text: 'x', jot: true }]), new Date(2026, 10, 25, 9, 0));
    expect(note).toContain(JOT_MARKER);
    expect(parseTalk(note)).toEqual([]);
  });
});

describe('jots on their way to Claude', () => {
  it('travel with the next line, marked, in one message of theirs', () => {
    const out = alternating([
      { who: 'you', text: 'lunch 2 roti dal', jot: true },
      { who: 'you', text: 'invoice by Friday', jot: true },
      { who: 'you', text: 'how is my week' },
    ]);
    expect(out).toEqual([{ who: 'you', text: '[jotted] lunch 2 roti dal\n\n[jotted] invoice by Friday\n\nhow is my week' }]);
  });
});

describe('the nightly letter reads unfiled jots as his lines', () => {
  it('shows them under the talk note with the marker', () => {
    const text = serializeTalk([
      { who: 'you', text: 'lunch 2 roti dal', jot: true },
      { who: 'you', text: 'bench 70 6 6 5', jot: true },
    ]);
    const md = notesBlock([{ time: '21:10', kind: 'rant', text }]);
    expect(md).toContain('You: lunch 2 roti dal');
    expect(md).toContain('You: bench 70 6 6 5');
    expect(md).toContain(JOT_MARKER);
  });
});
