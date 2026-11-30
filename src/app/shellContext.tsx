import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export interface ShellBar {
  /** Left side of the top bar, e.g. "Morning" or "Sunday, 18 October". */
  title: string;
  /** Right side, muted, e.g. "Day 23, level 7". */
  meta?: string;
}

interface ShellContextValue {
  bar: ShellBar | null;
  setBar: (bar: ShellBar | null) => void;
  /** A screen's own node for the header row, drawn in place of the title and meta. */
  header: ReactNode;
}

const ShellContext = createContext<ShellContextValue | null>(null);
/** The setter alone, so a screen that sets the header is not drawn again when the header changes. */
const HeaderSetterContext = createContext<((node: ReactNode) => void) | null>(null);

export function ShellProvider({ children }: { children: ReactNode }) {
  const [bar, setBarState] = useState<ShellBar | null>(null);
  const [header, setHeaderState] = useState<ReactNode>(null);
  const setBar = useCallback((next: ShellBar | null) => setBarState(next), []);
  const setHeader = useCallback((next: ReactNode) => setHeaderState(next), []);
  const value = useMemo(() => ({ bar, setBar, header }), [bar, setBar, header]);
  return (
    <HeaderSetterContext.Provider value={setHeader}>
      <ShellContext.Provider value={value}>{children}</ShellContext.Provider>
    </HeaderSetterContext.Provider>
  );
}

export function useShellContext(): ShellContextValue {
  const ctx = useContext(ShellContext);
  if (!ctx) throw new Error('useShellContext must be used inside ShellProvider');
  return ctx;
}

/**
 * Screens call this to set the dark top bar's text. Pass `null` meta to show only a title.
 * The bar resets when the screen unmounts, so a route without a call falls back to its route name.
 */
export function useShellBar(title: string, meta?: string) {
  const { setBar } = useShellContext();
  useEffect(() => {
    setBar({ title, meta });
    return () => setBar(null);
  }, [title, meta, setBar]);
}

/**
 * A screen (or a place) puts its own node in the header row, where the title and meta would be. The node
 * goes away when the screen unmounts, so the row falls back to the title. Pass `null` to leave it alone.
 */
export function useShellHeader(node: ReactNode) {
  const setHeader = useContext(HeaderSetterContext);
  if (!setHeader) throw new Error('useShellHeader must be used inside ShellProvider');
  useEffect(() => {
    if (node === null || node === undefined) return;
    setHeader(node);
    return () => setHeader(null);
  }, [node, setHeader]);
}
