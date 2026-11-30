import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { noteRepo, resetAll } from '@/data/repo';
import { RANT_CHANGED_ERROR, RantSection } from './RantSection';

const DATE = '2026-10-20';
const tick = () => new Promise((r) => setTimeout(r, 5));

describe('RantSection, editing a note the talk also writes', () => {
  beforeEach(async () => {
    await resetAll();
  });

  it('edits what the note holds now, not what it held when the row was drawn', async () => {
    const note = await noteRepo.add(DATE, 'rant', 'first');
    render(<RantSection date={DATE} log={null} />);
    await screen.findByText('first');
    await tick();
    await noteRepo.update(note.id, 'first\n\nsecond');
    await screen.findByText(/second/);
    fireEvent.click(screen.getByText('Edit'));
    expect(screen.getByLabelText('Edit the rant')).toHaveValue('first\n\nsecond');
    fireEvent.change(screen.getByLabelText('Edit the rant'), { target: { value: 'first\n\nsecond\n\nthird' } });
    fireEvent.click(screen.getByText('Save'));
    await waitFor(async () => expect((await noteRepo.forDate(DATE))[0]!.text).toBe('first\n\nsecond\n\nthird'));
  });

  it('refuses to save over a change made while editing, and keeps the text on screen', async () => {
    const note = await noteRepo.add(DATE, 'rant', 'first');
    render(<RantSection date={DATE} log={null} />);
    await screen.findByText('first');
    fireEvent.click(screen.getByText('Edit'));
    fireEvent.change(screen.getByLabelText('Edit the rant'), { target: { value: 'my version' } });
    await tick();
    await noteRepo.update(note.id, 'first\n\nYou: said meanwhile');
    fireEvent.click(screen.getByText('Save'));
    expect(await screen.findByText(RANT_CHANGED_ERROR)).toBeInTheDocument();
    expect(screen.getByLabelText('Edit the rant')).toHaveValue('my version');
    expect((await noteRepo.forDate(DATE))[0]!.text).toBe('first\n\nYou: said meanwhile');
  });
});
