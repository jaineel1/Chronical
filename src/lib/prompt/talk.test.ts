import { describe, expect, it } from 'vitest';
import { OPUS_MODEL } from '@/lib/claude/host';
import {
  CUT_MARKER,
  TALK_NOTE_TITLE,
  alternating,
  appendTalk,
  buildTalkMessages,
  clearMarker,
  clearTalkText,
  effortFor,
  paceFor,
  paceOptions,
  parseTalk,
  parseTalkAll,
  photoOnlyLine,
  serializeTalk,
  type TalkTurn,
} from './talk';

const turns: TalkTurn[] = [
  { who: 'you', text: 'Skipped the gym again.' },
  { who: 'gm', text: 'That is the third Wednesday in a row.\n\nWhat happens on Wednesdays?' },
  { who: 'you', text: 'Lab runs late.' },
];

describe('talk note', () => {
  it('round-trips, multi-paragraph replies included', () => {
    const text = serializeTalk(turns);
    expect(text.startsWith(TALK_NOTE_TITLE)).toBe(true);
    expect(parseTalk(text)).toEqual(turns);
  });

  it('reads nothing from an empty note', () => {
    expect(parseTalk(TALK_NOTE_TITLE)).toEqual([]);
  });
});

describe('buildTalkMessages', () => {
  it('puts the context in front of the first line and ends on the player', () => {
    const msgs = buildTalkMessages('CONTEXT', turns);
    expect(msgs.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
    expect(msgs[0]!.content.startsWith('CONTEXT')).toBe(true);
    expect(msgs[0]!.content.endsWith('Skipped the gym again.')).toBe(true);
    expect(msgs[2]!.content).toBe('Lab runs late.');
  });

  it('joins two lines in a row from the player and drops a trailing reply', () => {
    const msgs = buildTalkMessages('C', [
      { who: 'you', text: 'one' },
      { who: 'you', text: 'two' },
      { who: 'gm', text: 'three' },
    ]);
    expect(msgs).toHaveLength(1);
    expect(msgs[0]!.content.endsWith('one\n\ntwo')).toBe(true);
  });

  it('is empty until the player has spoken', () => {
    expect(buildTalkMessages('C', [])).toEqual([]);
  });
});

describe('talk note, edge cases', () => {
  it('never writes a turn without words, and reads a bare label as nothing', () => {
    const text = serializeTalk([
      { who: 'you', text: 'log my weight' },
      { who: 'gm', text: '   ' },
    ]);
    expect(text).toBe(`${TALK_NOTE_TITLE}\n\nYou: log my weight`);
    expect(parseTalk(`${TALK_NOTE_TITLE}\n\nYou: log my weight\n\nGame master:`)).toEqual([{ who: 'you', text: 'log my weight' }]);
  });

  it('keeps text written by hand above the first turn', () => {
    expect(parseTalk(`${TALK_NOTE_TITLE}\n\nnote to self\n\nGame master: Noted.`)).toEqual([
      { who: 'you', text: 'note to self' },
      { who: 'gm', text: 'Noted.' },
    ]);
  });

  it('keeps a reply paragraph that starts with "You:" inside the reply', () => {
    const said: TalkTurn[] = [
      { who: 'you', text: 'How do I say no to him?' },
      { who: 'gm', text: 'Try this.\n\nYou: I cannot take this on this week.\n\nThen stop talking.' },
    ];
    const text = serializeTalk(said);
    expect(text).toContain('\n\n\\You: I cannot take this on this week.');
    expect(parseTalk(text)).toEqual(said);
    expect(parseTalk(appendTalk(text, [{ who: 'you', text: 'ok' }]))).toEqual([...said, { who: 'you', text: 'ok' }]);
  });

  it('keeps a player line that holds "Game master:" with the player, and escapes round-trip', () => {
    const said: TalkTurn[] = [
      { who: 'you', text: 'He said:\nGame master: you are lazy\n\nGame master: is that fair?' },
      { who: 'gm', text: 'No.\n  You: indented\n\\You: already a backslash\nYou:' },
      { who: 'gm', text: 'You: first line', cut: true },
    ];
    expect(parseTalk(serializeTalk(said))).toEqual(said);
  });

  it('reads old notes without escapes as before', () => {
    expect(parseTalk(`${TALK_NOTE_TITLE}\n\nYou: one\n\nGame master: two\n\nmore of two\n\nYou: three`)).toEqual([
      { who: 'you', text: 'one' },
      { who: 'gm', text: 'two\n\nmore of two' },
      { who: 'you', text: 'three' },
    ]);
    expect(parseTalk(`${TALK_NOTE_TITLE}\n\nGame master: Sure. ${CUT_MARKER}`)).toEqual([{ who: 'gm', text: 'Sure.', cut: true }]);
  });

  it('appends to what the note holds now', () => {
    const first = appendTalk(undefined, [{ who: 'you', text: 'one' }]);
    const second = appendTalk(first, [{ who: 'gm', text: 'two' }]);
    expect(parseTalk(second)).toEqual([
      { who: 'you', text: 'one' },
      { who: 'gm', text: 'two' },
    ]);
  });
});

describe('a cut answer', () => {
  it('survives the note: written with the marker, read back as cut', () => {
    const talk: TalkTurn[] = [
      { who: 'you', text: 'plan my week' },
      { who: 'gm', text: 'Start with Monday, when the lab', cut: true },
      { who: 'you', text: 'wait, I am free on Monday' },
    ];
    const text = serializeTalk(talk);
    expect(text).toContain(`Game master: Start with Monday, when the lab ${CUT_MARKER}`);
    expect(parseTalk(text)).toEqual(talk);
    // Appending more never doubles the marker.
    expect(parseTalk(appendTalk(text, [{ who: 'gm', text: 'Then Monday it is.' }]))).toEqual([...talk, { who: 'gm', text: 'Then Monday it is.' }]);
  });

  it('keeps a multi-paragraph cut answer whole', () => {
    const talk: TalkTurn[] = [
      { who: 'you', text: 'why do I skip' },
      { who: 'gm', text: 'Two things.\n\nFirst, the lab', cut: true },
    ];
    expect(parseTalk(serializeTalk(talk))).toEqual(talk);
  });

  it('never marks the player, and a marker with nothing before it is just text', () => {
    expect(parseTalk(`${TALK_NOTE_TITLE}\n\nYou: quoting ${CUT_MARKER}`)).toEqual([{ who: 'you', text: `quoting ${CUT_MARKER}` }]);
    expect(parseTalk(`${TALK_NOTE_TITLE}\n\nGame master: ${CUT_MARKER}`)).toEqual([{ who: 'gm', text: CUT_MARKER }]);
  });
});

describe('alternating', () => {
  it('joins neighbours from one side, drops empty turns and marks a cut answer for the model', () => {
    expect(
      alternating([
        { who: 'you', text: 'plan my week' },
        { who: 'gm', text: 'Start with', cut: true },
        { who: 'gm', text: '  ' },
        { who: 'you', text: 'wait' },
        { who: 'you', text: 'Monday is free' },
      ]),
    ).toEqual([
      { who: 'you', text: 'plan my week' },
      { who: 'gm', text: `Start with ${CUT_MARKER}` },
      { who: 'you', text: 'wait\n\nMonday is free' },
    ]);
  });

  it('joins a cut answer with the reply after it, the marker staying where the cut was', () => {
    expect(
      alternating([
        { who: 'you', text: 'a' },
        { who: 'gm', text: 'half', cut: true },
        { who: 'gm', text: 'whole' },
      ]),
    ).toEqual([
      { who: 'you', text: 'a' },
      { who: 'gm', text: `half ${CUT_MARKER}\n\nwhole` },
    ]);
  });

  it('alternates whatever it is given, and leaves the input alone', () => {
    const input: TalkTurn[] = [
      { who: 'you', text: '1' },
      { who: 'you', text: '2' },
      { who: 'gm', text: '3', cut: true },
      { who: 'gm', text: '4' },
      { who: 'you', text: '5' },
    ];
    const copy = structuredClone(input);
    const out = alternating(input);
    for (let i = 1; i < out.length; i++) expect(out[i]!.who).not.toBe(out[i - 1]!.who);
    expect(out.every((t) => t.cut === undefined)).toBe(true);
    expect(input).toEqual(copy);
    expect(alternating([])).toEqual([]);
  });
});

describe('paceFor', () => {
  it('uses a fixed mode as it is: Fast, Balanced, Deep', () => {
    expect(paceFor('why do I skip the gym', 'low')).toBe('quick');
    expect(paceFor('slept 7', 'high')).toBe('deep');
    expect(paceFor('slept 7', 'medium', { byVoice: true })).toBe('steady');
  });

  it('writes things down and looks things up quickly', () => {
    for (const line of [
      'slept 7 hours',
      'weighed 71.4',
      'ate dal rice for lunch',
      'did the gym',
      '3 litres of water',
      'ran 5k',
      'slept 7 hours and did the gym',
      'what is next today?',
      "what's left today",
      'when is my exam?',
      'how much protein today?',
      'exam on friday',
      'note: call the bank',
    ]) {
      expect(paceFor(line, 'auto'), line).toBe('quick');
    }
  });

  it('takes judgment, feelings, money and plain questions steadily', () => {
    for (const line of [
      'why do I keep skipping Wednesdays',
      'how do I fit study in',
      'should I drop the run',
      'what if I train in the evening',
      'two new clients for the agency',
      'spent ₹2000 on shoes',
      'slept 5 hours and feel awful',
      'slept 7?',
      'good morning',
    ]) {
      expect(paceFor(line, 'auto'), line).toBe('steady');
    }
    expect(paceFor('lunch', 'auto', { photos: 1 })).toBe('steady');
    expect(paceFor('File what I jotted.', 'auto', { jots: 3 })).toBe('steady');
  });

  it('gives a long line the full history and light thinking, not the deep model', () => {
    expect(paceFor(`slept 7 ${'and then some more '.repeat(14)}`, 'auto')).toBe('steady');
    expect(paceFor(`plan my week ${'and then some more '.repeat(14)}`, 'auto')).toBe('deep');
  });

  it('thinks deep about planning, setting up, reviews and "think"', () => {
    for (const line of [
      'plan my tomorrow around a 10 am exam',
      'plan tomorrow',
      'add a routine for reading',
      'my goal for December',
      'change my timetable',
      'review my week',
      'Think that through properly.',
    ]) {
      expect(paceFor(line, 'auto'), line).toBe('deep');
    }
    expect(paceFor('I sleep at 11', 'auto', { setup: true })).toBe('deep');
  });

  it('hands-free is quick, or steady for plans, decisions and feelings; never deep', () => {
    expect(paceFor('why do I keep skipping the gym on Mondays', 'auto', { byVoice: true })).toBe('quick');
    expect(paceFor('slept seven hours', 'auto', { byVoice: true })).toBe('quick');
    expect(paceFor('should I move my run to the evening', 'auto', { byVoice: true })).toBe('steady');
    expect(paceFor('plan my day', 'auto', { byVoice: true })).toBe('steady');
    expect(paceFor('I feel low', 'auto', { byVoice: true })).toBe('steady');
    expect(paceFor('x'.repeat(300), 'auto', { byVoice: true })).toBe('quick');
    expect(paceFor('slept seven hours', 'high', { byVoice: true })).toBe('deep');
  });

  it('a place that asks for care is never quick in auto, and does not touch a fixed mode', () => {
    expect(paceFor('slept 7 hours', 'auto', { space: 'steady' })).toBe('steady');
    expect(paceFor('plan tomorrow', 'auto', { space: 'steady' })).toBe('deep');
    expect(paceFor('slept 7 hours', 'low', { space: 'steady' })).toBe('quick');
  });

  it('asks the host for the tier, the model and the thinking of each pace', () => {
    // Measured on the real page: the quick tier starts later than the default tier at low effort, so fast is the default tier.
    expect(paceOptions('quick')).toEqual({ modelTier: 'default', effort: 'low' });
    expect(paceOptions('steady')).toEqual({ modelTier: 'default', effort: 'low' });
    expect(paceOptions('deep')).toEqual({ model: OPUS_MODEL, modelTier: 'complex', effort: 'medium' });
    expect(paceOptions('deep', { setup: true }).effort).toBe('high');
  });

  it('effortFor stays as a thin wrapper on the old scale', () => {
    expect(effortFor('slept 7 hours', 'auto', true)).toBe('low');
    expect(effortFor('should I drop the run', 'auto', false)).toBe('medium');
    expect(effortFor('plan my day', 'auto', false)).toBe('high');
    expect(effortFor('plan my day', 'auto', false, { byVoice: true })).toBe('medium');
  });
});

describe('clear chat marker', () => {
  const at = new Date(2026, 10, 26, 0, 12);
  const before: TalkTurn[] = [
    { who: 'you', text: 'slept six hours' },
    { who: 'gm', text: 'Logged six hours.' },
  ];

  it('is a line of its own: the talk after it starts empty, the words before it stay in the note', () => {
    expect(clearMarker(at)).toBe('[talk cleared 00:12]');
    const cleared = clearTalkText(serializeTalk(before), at);
    expect(cleared).toBe(`${serializeTalk(before)}\n\n[talk cleared 00:12]`);
    expect(parseTalk(cleared)).toEqual([]);
    expect(parseTalkAll(cleared)).toEqual(before);
  });

  it('round trip: new turns go after the marker, the earlier text is kept word for word', () => {
    const cleared = clearTalkText(serializeTalk(before), at);
    const next = appendTalk(cleared, [{ who: 'you', text: 'what now' }]);
    expect(next.startsWith(cleared)).toBe(true);
    expect(parseTalk(next)).toEqual([{ who: 'you', text: 'what now' }]);
    const again = appendTalk(next, [{ who: 'gm', text: 'Read for twenty minutes.' }]);
    expect(parseTalk(again)).toEqual([
      { who: 'you', text: 'what now' },
      { who: 'gm', text: 'Read for twenty minutes.' },
    ]);
    expect(parseTalkAll(again)).toHaveLength(4);
    // A second clear: only what follows the last marker shows.
    const twice = appendTalk(clearTalkText(again, at), [{ who: 'you', text: 'hello' }]);
    expect(parseTalk(twice)).toEqual([{ who: 'you', text: 'hello' }]);
    expect(parseTalkAll(twice)).toHaveLength(5);
  });

  it('clearing an empty talk, or one already cleared, adds nothing', () => {
    expect(clearTalkText(undefined, at)).toBe('');
    const cleared = clearTalkText(serializeTalk(before), at);
    expect(clearTalkText(cleared, at)).toBe(cleared);
  });

  it('a player line that reads like the marker is escaped and never clears anything', () => {
    const odd: TalkTurn[] = [{ who: 'you', text: 'look:\n\n[talk cleared 10:00]' }];
    const text = serializeTalk(odd);
    expect(parseTalk(text)).toEqual(odd);
    expect(parseTalk(appendTalk(text, [{ who: 'gm', text: 'Fine.' }]))).toHaveLength(2);
  });

  it('a cut answer before the marker keeps its mark', () => {
    const cleared = clearTalkText(serializeTalk([...before, { who: 'gm', text: 'And', cut: true }]), at);
    expect(cleared).toContain(CUT_MARKER);
    expect(parseTalkAll(cleared).at(-1)).toEqual({ who: 'gm', text: 'And', cut: true });
  });
});

describe('photos in the talk note', () => {
  it('writes one marker per photo on its own line and reads the ids back with the text clean', () => {
    const turns: TalkTurn[] = [
      { who: 'you', text: 'What is in this meal?', photos: ['a1b2c3', 'z9'] },
      { who: 'gm', text: 'Rice, dal and about 20 g of protein.' },
    ];
    const note = serializeTalk(turns);
    expect(note).toContain('You: What is in this meal?\n[photo:a1b2c3]\n[photo:z9]');
    expect(parseTalk(note)).toEqual(turns);
    // Appending keeps them.
    expect(parseTalk(appendTalk(note, [{ who: 'you', text: 'And this?', photos: ['q1'] }]))[2]).toEqual({ who: 'you', text: 'And this?', photos: ['q1'] });
  });

  it('escapes a line of the player that only looks like a marker', () => {
    const turns: TalkTurn[] = [{ who: 'you', text: 'I typed\n[photo:abc]\nby hand' }];
    const note = serializeTalk(turns);
    expect(note).toContain('\\[photo:abc]');
    expect(parseTalk(note)).toEqual(turns);
    expect(parseTalk(note)[0]!.photos).toBeUndefined();
  });

  it('notes earlier photos for Claude, but not on the line being sent now', () => {
    const turns: TalkTurn[] = [
      { who: 'you', text: 'Here is a photo.', photos: ['a'] },
      { who: 'gm', text: 'A label with 25 g protein.' },
      { who: 'you', text: 'Compare these', photos: ['b', 'c'] },
    ];
    expect(alternating(turns)[2]!.text).toBe('Compare these (with 2 photos)');
    const sent = alternating(turns, { current: 2 });
    expect(sent[0]!.text).toBe('Here is a photo. (with a photo)');
    expect(sent[2]!.text).toBe('Compare these');
    expect(photoOnlyLine(1)).toBe('Here is a photo.');
    expect(photoOnlyLine(3)).toBe('Here are 3 photos.');
  });
});
