import { describe, expect, it } from 'vitest';
import { notesBlock } from './dayLog';

describe('notes in the nightly prompt', () => {
  it('reads a photo marker from the talk as a photo that was sent', () => {
    const block = notesBlock([{ time: '21:10', kind: 'rant', text: 'The day\'s talk\n\nYou: is this label fine\n[photo:ab12cd34ef]\n\nGame master: Yes.' }]);
    expect(block).toContain('(a photo was sent here)');
    expect(block).not.toContain('[photo:');
  });

  it('leaves a line that only mentions the marker inside a sentence alone', () => {
    const block = notesBlock([{ time: '21:10', kind: 'life', text: 'I typed [photo:x] by hand in a sentence' }]);
    expect(block).toContain('I typed [photo:x] by hand in a sentence');
  });
});
