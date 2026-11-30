import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { useState } from 'react';
import { ShellProvider, useShellContext, useShellHeader } from './shellContext';

function Slot() {
  return <div data-testid="slot">{useShellContext().header}</div>;
}
function Screen() {
  const [n] = useState(1);
  useShellHeader(n ? <b>my header</b> : null);
  return null;
}

describe('useShellHeader', () => {
  it('puts a screen\'s node in the header and takes it away when the screen goes', () => {
    const view = render(
      <ShellProvider>
        <Slot />
        <Screen />
      </ShellProvider>,
    );
    expect(screen.getByTestId('slot')).toHaveTextContent('my header');
    view.rerender(
      <ShellProvider>
        <Slot />
      </ShellProvider>,
    );
    expect(screen.getByTestId('slot')).toBeEmptyDOMElement();
  });
});
