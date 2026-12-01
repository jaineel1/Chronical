/**
 * A fake of the host's `mcp` capability with one Google Drive behind it, for unit tests. `create_file` makes
 * a new file every time (names may repeat, as in Drive); `failNext` rejects the next call with a code before
 * the tool runs. Every call is kept.
 */
import type { HostMcp, HostMcpResult } from '@/lib/claude/host';
import { DRIVE_ARGS, DRIVE_SERVER } from './drive';

export interface FakeDriveFile {
  id: string;
  name: string;
  text: string;
  mimeType: string;
}

export class FakeDrive implements Pick<HostMcp, 'callTool'> {
  files: FakeDriveFile[] = [];
  calls: { server: string; tool: string; input: Record<string, unknown> }[] = [];
  failNext: { code: string }[] = [];

  async callTool(server: string, tool: string, input: unknown = {}): Promise<HostMcpResult> {
    const a = (input ?? {}) as Record<string, unknown>;
    this.calls.push({ server, tool, input: a });
    if (server !== DRIVE_SERVER) throw Object.assign(new Error('not connected'), { code: 'server_not_connected' });
    const fail = this.failNext.shift();
    if (fail) throw Object.assign(new Error(fail.code), fail);
    if (tool !== 'create_file') throw Object.assign(new Error('unknown'), { code: 'not_in_manifest' });
    const f: FakeDriveFile = {
      id: `file${this.files.length + 1}`,
      name: String(a[DRIVE_ARGS.name]),
      text: String(a[DRIVE_ARGS.text]),
      mimeType: String(a[DRIVE_ARGS.mimeType]),
    };
    this.files.push(f);
    return { payload: { id: f.id, title: f.name, webViewLink: `https://drive.example/${f.id}` }, content: [] };
  }
}
