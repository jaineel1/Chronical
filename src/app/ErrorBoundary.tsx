import { Component, type ErrorInfo, type ReactNode } from 'react';

interface State {
  error: Error | null;
}

/**
 * Last line of defence: a thrown render error or a storage failure shows a readable page instead
 * of blank paper. Keeps the player's data untouched; a reload usually clears it.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Chronicle error', error, info.componentStack);
  }

  override render() {
    if (!this.state.error) return this.props.children;
    const storage = /indexeddb|quota|database|dexie|storage/i.test(this.state.error.message);
    return (
      <div className="flex min-h-dvh flex-col bg-coal text-chalk">
        <header className="px-4 pt-4 pb-2 font-display text-[22px] font-semibold lg:px-8 lg:pt-7">Chronicle</header>
        <main className="mx-auto flex w-full max-w-[520px] flex-col gap-4 px-4 pt-6">
          <p className="letter">
            <span className="drop">S</span>omething broke on this screen. Your log is still on this device; nothing was lost.
          </p>
          {storage ? (
            <p className="text-ash">
              This browser refused local storage. Private windows and some in-app browsers do that. Open Chronicle in Safari or Chrome
              directly, or add it to your Home Screen.
            </p>
          ) : null}
          <pre className="whitespace-pre-wrap rounded-inner bg-slate p-4 text-[13px] text-ash">{this.state.error.message}</pre>
          <button type="button" className="h-12 rounded-full bg-ember px-6 text-[17px] font-medium text-ember-ink" onClick={() => window.location.reload()}>
            Reload
          </button>
        </main>
      </div>
    );
  }
}
