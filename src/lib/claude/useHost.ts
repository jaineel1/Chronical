import { useEffect, useState, useSyncExternalStore } from 'react';
import { getBrowserVoice, type BrowserVoice, type BrowserVoiceState } from './browserVoice';
import { getSampler, isHosted, type Sampler } from './host';
import { getDictationHub, getHostDictationHub, getTtsHub, type DictationHub, type TtsHub } from './voice';

interface Loaded<T> {
  /** False until the host has answered (it can take a few seconds, ten at most). */
  ready: boolean;
  value: T | null;
}

function useCapabilityStatus<T>(get: () => Promise<T | null>): Loaded<T> {
  const [state, setState] = useState<Loaded<T>>(() => ({ ready: !isHosted(), value: null }));
  useEffect(() => {
    if (!isHosted()) return;
    let live = true;
    void get().then((value) => {
      if (live) setState({ ready: true, value });
    });
    return () => {
      live = false;
    };
  }, [get]);
  return state;
}

/** Claude, when this build can ask it directly; null everywhere else and until the host answers. */
export function useSampler(): Sampler | null {
  return useCapabilityStatus(getSampler).value;
}

/** The same, with whether the host has answered yet, for screens that are nothing without Claude. */
export function useSamplerStatus(): { ready: boolean; sampler: Sampler | null } {
  const { ready, value } = useCapabilityStatus(getSampler);
  return { ready, sampler: value };
}

/** The microphone: the host's where it offers one (a Chromium tab, the desktop app), else the browser's own speech recognition. */
export function useDictationHub(): DictationHub | null {
  return useCapabilityStatus(getDictationHub).value;
}

/** The host's own dictation only, never the browser's (the Voice check tests each on its own). */
export function useHostDictationHub(): DictationHub | null {
  return useCapabilityStatus(getHostDictationHub).value;
}

/** Spoken replies, where the host offers them. */
export function useTtsHub(): TtsHub | null {
  return useCapabilityStatus(getTtsHub).value;
}

const NO_STATE: BrowserVoiceState = { works: false, speaking: false, voices: [], voiceId: null };
const noSubscribe = () => () => undefined;

/**
 * The browser's own voice and its live state (works, speaking, voices), or null where the browser has
 * none. Not gated on `isHosted()`: it is the page's own, and only the voice session uses it.
 */
export function useBrowserVoice(): { voice: BrowserVoice | null; state: BrowserVoiceState } {
  const [voice] = useState(getBrowserVoice);
  const state = useSyncExternalStore(voice ? voice.subscribe : noSubscribe, voice ? voice.state : () => NO_STATE);
  return { voice, state };
}
