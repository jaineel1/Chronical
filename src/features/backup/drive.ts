/**
 * The one call to his Google Drive: `create_file` on the "Google Drive" connector, through the host's `mcp`
 * capability. The tool's real input schema was not known when this was written: every argument name is in
 * DRIVE_ARGS, so confirming them against the live tool (`describeTool`) changes this one object and nothing
 * else. Confirmed 1 Dec 2026 against the connector: `{ title, textContent, contentMimeType, disableConversionToGoogleType }`.
 *
 * A write is never repeated here: one call, and its error code goes back to the caller.
 */
import type { HostMcp } from '@/lib/claude/host';

export const DRIVE_SERVER = 'Google Drive';
export const DRIVE_TOOL = 'create_file';
/** The argument names of `create_file`, as the connector declares them. */
export const DRIVE_ARGS = { name: 'title', text: 'textContent', mimeType: 'contentMimeType', keep: 'disableConversionToGoogleType' } as const;
export const DRIVE_MIME = 'application/json';

export type DriveMcp = Pick<HostMcp, 'callTool'>;

export interface DriveFile {
  /** The id Drive gave the new file, when the answer carries one. */
  id?: string;
  /** A link to open it, when the answer carries one. */
  link?: string;
}

/** Thrown with the connector's code, so callers branch on `code`, never on the message. */
export class DriveCallError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

export function driveCodeOf(e: unknown): string {
  const c = (e as { code?: unknown } | null)?.code;
  return typeof c === 'string' && c ? c : 'upstream_error';
}

function pick(o: unknown, keys: string[]): string | undefined {
  if (!o || typeof o !== 'object') return undefined;
  for (const k of keys) {
    const v = (o as Record<string, unknown>)[k];
    if (typeof v === 'string' && v) return v;
  }
  return undefined;
}

/** Make one new file in his Drive. Never overwrites, never deletes; throws DriveCallError on a failure. */
export async function driveCreate(mcp: DriveMcp, file: { name: string; text: string }): Promise<DriveFile> {
  let result;
  try {
    result = await mcp.callTool(DRIVE_SERVER, DRIVE_TOOL, {
      [DRIVE_ARGS.name]: file.name,
      [DRIVE_ARGS.text]: file.text,
      [DRIVE_ARGS.mimeType]: DRIVE_MIME,
      // Keep it a JSON file: without this Drive may turn text into a Google Doc.
      [DRIVE_ARGS.keep]: true,
    });
  } catch (e) {
    throw new DriveCallError(driveCodeOf(e));
  }
  const p = result?.payload ?? result?.structuredContent;
  const inner = p && typeof p === 'object' && 'file' in p ? (p as { file?: unknown }).file : p;
  return { id: pick(inner, ['id', 'fileId']), link: pick(inner, ['viewUrl', 'webViewLink', 'url', 'link', 'alternateLink']) };
}

/** Codes after which the call surely never reached Drive: nothing was made, pressing again is safe. */
const NEVER_RAN = new Set([
  'needs_reauth',
  'server_not_connected',
  'selection_required',
  'server_not_found',
  'not_in_manifest',
  'blocked_by_policy',
  'approval_required',
  'consent_required',
  'bad_request',
  'not_granted',
  'capability_disabled',
  'capability_removed',
  'transform_error',
  'rate_limited',
  'user_changed',
  'self_only',
]);

export function driveNeverRan(code: string): boolean {
  return NEVER_RAN.has(code);
}

/** One plain line for an error code, with the way back. */
export function driveProblem(code: string): string {
  switch (code) {
    case 'server_not_connected':
    case 'server_not_found':
      return 'Google Drive is not connected. Add it in Claude: Settings, Connectors.';
    case 'needs_reauth':
      return 'Google Drive needs you to sign in again: Claude, Settings, Connectors, reconnect it.';
    case 'selection_required':
      return 'You have two Google Drive connectors. Pick one when Claude asks, then press the button again.';
    case 'not_in_manifest':
      return 'Chronicle is not allowed to use Google Drive on this page yet.';
    case 'approval_required':
    case 'consent_required':
      return 'Google Drive was not allowed. Press the button again and allow it when Claude asks.';
    case 'blocked_by_policy':
      return 'Your organisation does not allow Google Drive here.';
    case 'not_granted':
    case 'capability_disabled':
    case 'capability_removed':
      return 'This view cannot reach your connectors. Open Chronicle in Claude on the web or in the app.';
    case 'rate_limited':
      return 'Too many calls just now. Wait a minute, then press the button again.';
    case 'tool_error':
      return 'Google Drive refused the file. Nothing was made.';
    default:
      return 'Google Drive did not answer. The copy may have arrived: look in Drive before you press again.';
  }
}
