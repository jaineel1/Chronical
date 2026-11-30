import { useCallback, useEffect, useRef, useState } from 'react';
import type { TtsHub } from '@/lib/claude/voice';

/**
 * Reads sentences with the platform's voice, one after another; `stop` ends it at once. Each `speak`
 * resolves when its words are spoken, so the next one follows it. No model call.
 */
export function useReadAloud(tts: Pick<TtsHub, 'speak' | 'stop'> | null): { reading: boolean; read(sentences: readonly string[]): void; stop(): void } {
  const [reading, setReading] = useState(false);
  const gen = useRef(0);
  /** True while this hook's own reading runs: only then does leaving stop the voice. */
  const mine = useRef(false);

  const stop = useCallback(() => {
    gen.current++;
    mine.current = false;
    setReading(false);
    try {
      tts?.stop();
    } catch {
      /* already quiet */
    }
  }, [tts]);

  const read = useCallback(
    (sentences: readonly string[]) => {
      if (!tts) return;
      const g = ++gen.current;
      mine.current = true;
      setReading(true);
      void (async () => {
        try {
          for (const s of sentences) {
            if (gen.current !== g) return;
            await tts.speak(s);
          }
        } catch {
          /* the voice failed: stop quietly */
        } finally {
          if (gen.current === g) {
            mine.current = false;
            setReading(false);
          }
        }
      })();
    },
    [tts],
  );

  // Leaving the screen stops the voice.
  useEffect(
    () => () => {
      if (mine.current) {
        gen.current++;
        mine.current = false;
        try {
          tts?.stop();
        } catch {
          /* already quiet */
        }
      }
    },
    [tts],
  );

  return { reading, read, stop };
}
