import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { Sheet } from './Sheet';

function Harness({ onWindowEsc }: { onWindowEsc: (prevented: boolean) => void }) {
  const [open, setOpen] = useState(false);
  // Like the session's own Esc: a window listener added before the sheet opens.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onWindowEsc(e.defaultPrevented);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onWindowEsc]);
  return (
    <>
      <button onClick={() => setOpen(true)}>Open</button>
      <button>Behind</button>
      {open ? (
        <Sheet title="Detail" onClose={() => setOpen(false)}>
          <button>First inside</button>
          <button>Last inside</button>
        </Sheet>
      ) : null}
    </>
  );
}

describe('Sheet', () => {
  it('takes focus, keeps Tab inside, and on Esc closes with the key prevented and focus back on the opener', () => {
    const seen = vi.fn();
    render(<Harness onWindowEsc={seen} />);
    const opener = screen.getByText('Open');
    opener.focus();
    fireEvent.click(opener);
    const dialog = screen.getByRole('dialog');
    expect(document.activeElement).toBe(dialog);

    // jsdom has no layout, so every control counts as hidden: Tab keeps focus on the sheet itself.
    fireEvent.keyDown(window, { key: 'Tab' });
    expect(dialog.contains(document.activeElement)).toBe(true);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(seen).toHaveBeenCalledWith(true);
    expect(document.activeElement).toBe(opener);
  });
});
