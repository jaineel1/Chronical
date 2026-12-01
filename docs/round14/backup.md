# Round 14: backup (a copy of the game in his Google Drive)

All in `src/features/backup/`. The claude.ai build only, no migration, no table, no part, no model call.

- `drive.ts`: the one Drive call, `driveCreate(mcp, { name, text })` -> `create_file` on the connector
  "Google Drive". Argument names live in `DRIVE_ARGS` (assumed `{ title, content, mimeType: 'application/json' }`).
  **Lead: confirm them against the live tool (`describeTool('Google Drive', 'create_file')`) before publishing,
  and add the connector with `create_file` to the artifact's `mcp` declaration.** Error codes -> plain lines
  (`driveProblem`); a lost answer says "look in Drive before you press again".
- `copy.ts`: `copyToDrive` makes ONE call on his click, never retried. The file is `exportBackup()` with
  `withoutSecrets` (the sync's own stripping: the API key goes; the GitHub token lives in localStorage and was
  never in it). The brief's `excludeFromBackup` does not exist in the code, so nothing else is left out.
  Name `chronicle-backup-YYYY-MM-DD.json` (calendar date, as the existing download); two copies on one day are
  two files with one name, as Drive allows. Nothing in Drive is read, overwritten or deleted.
- State: `Settings.driveBackup?: { lastAt, lastBytes, remind }` (optional, in `types.ts`); it syncs with the
  profile, so the age is shared across devices. The last failure is per device (`status.ts`, localStorage).
- `age.ts` (pure): `backupReminder` gives "Backup is N days old" (older than 7 game days) or "No backup in
  Google Drive yet", only hosted and only with the switch on.
- `/backup-drive` ("Copy to Google Drive", in More under Backups, `HOSTED_ONLY`): state line, failure line,
  the one ember button, the reminder switch. With no `mcp` it says so and links to Backups (`/vault/data`).
- Reminder surfaces: More's row (`MoreItem.alert`, `moreGroups(hosted, notes?)`, `useBackupReminder`) and the
  Brief (`BriefInput.backupNote`, last line of "Late and due today", so it also reaches `briefDigestLines`).
- Tests: `age`, `copy` (success, consent refused, tool error, lost answer, no key), `BackupDriveScreen`
  (not hosted, no mcp, success, consent, tool error, switch), Brief and More rows; `e2e/backup.spec.ts` with
  `FakeDriveHost` / `withDrive` in `e2e/hostFake.ts`.
- Shared files touched: `types.ts`, `App.tsx`, `moreList.ts`, `MoreScreen.tsx` (one hook line, one row line,
  `moreGroups` call), `reachable.test.ts`, `brief/build.ts`, `brief/read.ts`, `brief/build.test.ts`,
  `e2e/hostFake.ts`. `host.ts` unchanged (`getMcp` was enough).
- Open: the real host may cap the size of a tool input; the demo file is 89 KB, his game may be several MB.
  If `create_file` refuses a large `content`, the screen shows the failure; splitting is not built.
