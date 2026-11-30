/**
 * Lines from the inbox (Siri, another Claude chat): how their text is cleaned before it is kept as a jot,
 * and where each came from, shown quietly beside "Jotted".
 *
 * The talk note has no place for a source, so it is remembered on this device, by day and text, the way a
 * photo's thumbnail is (`photos.ts`). Another device shows the line as a plain jot.
 */
import { INBOX_TEXT_CHARS } from '@/data/hostInbox';

const KEY = 'chronicle.inbox.from';
/** Days of sources kept on the device. */
const KEEP_DAYS = 14;

/** Control characters and the invisible marks that reorder text: never kept. */
const INVISIBLE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F​-‏‪-‮⁠-⁤⁦-⁩﻿]/g;

/**
 * Inbox text as it is kept: a string, without control or direction marks, on one line (a Siri line is one
 * line, and a line of its own can never start a marker or a turn), at most `INBOX_TEXT_CHARS`. '' when
 * nothing is left. The talk note escapes the rest exactly as it does for a typed jot.
 */
export function cleanInboxText(text: unknown): string {
  if (typeof text !== 'string') return '';
  return text.replace(INVISIBLE, '').replace(/\s+/g, ' ').trim().slice(0, INBOX_TEXT_CHARS).trim();
}

/** "from Siri", "from another chat"; anything else "from outside". */
export function inboxFromLabel(from: unknown): string {
  const f = typeof from === 'string' ? from.trim().toLowerCase() : '';
  if (f === 'siri') return 'from Siri';
  if (f === 'chat') return 'from another chat';
  return 'from outside';
}

type Stored = Record<string, Record<string, string>>;

function read(): Stored {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as unknown;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const out: Stored = Object.create(null) as Stored;
    for (const [date, day] of Object.entries(raw as Record<string, unknown>)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !day || typeof day !== 'object') continue;
      const lines = Object.create(null) as Record<string, string>;
      for (const [text, label] of Object.entries(day as Record<string, unknown>)) if (typeof label === 'string') lines[text] = label;
      out[date] = lines;
    }
    return out;
  } catch {
    return {};
  }
}

/** The label for a line, if it came from the inbox (own keys only: a line may read "constructor"). */
export function fromOf(map: Record<string, string> | undefined, text: string): string | undefined {
  return map && Object.prototype.hasOwnProperty.call(map, text) ? map[text] : undefined;
}

/** Where each line jotted from the inbox on `date` came from: its text to its label. */
export function readInboxFrom(date: string): Record<string, string> {
  return { ...(read()[date] ?? {}) };
}

/** Remember where a line kept on `date` came from. Old days are dropped. */
export function rememberInboxFrom(date: string, text: string, label: string): Record<string, string> {
  const all = read();
  all[date] = { ...(all[date] ?? {}), [text]: label };
  const days = Object.keys(all).sort().slice(-KEEP_DAYS);
  const kept: Stored = {};
  for (const d of days) kept[d] = all[d]!;
  try {
    localStorage.setItem(KEY, JSON.stringify(kept));
  } catch {
    /* shown for this visit only */
  }
  return { ...kept[date]! };
}
