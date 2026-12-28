# Snapshot history

`dsh-snapshot-history` adds a **Snapshot history** page to the DSH sidebar. It lists complete snapshots of your local DSH data, lets you inspect the conversations stored inside them, creates a new snapshot on demand, and restores a snapshot after an explicit confirmation.

English | [简体中文](README.zh-CN.md)

> **Only Windows is supported.** Restoring is destructive: it replaces the whole DSH data home, closes and reopens DSH, and rolls back every conversation, setting and usage record saved after the chosen snapshot. Snapshots contain private data and may contain credentials. Keep them local and never upload or publish them.

## Features

- **Timeline:** every snapshot in the configured snapshot folder is shown newest first, with its label, creation time, total size, session count, and badges for automatic pre-restore backups, baseline snapshots, unreadable manifests, and newly created snapshots.
- **Conversation preview:** expand a snapshot to list the conversations it contained, with their titles, subagent labels, and last activity. Only cached session metadata is read; the compressed session log is consulted only when the cache has no title.
- **Create snapshot:** name an optional single-line note (up to 80 characters; Chinese is supported) and create a snapshot without closing DSH. An empty note uses **Manual snapshot** in the English UI and **手动快照** in the Chinese UI. The snapshot is written to the configured snapshot folder.
- **Rollback:** choose a restorable snapshot, type `ROLLBACK`, and confirm. The UI itself never runs a restore from a click alone.

## Standalone manager and the desktop shortcut

The package also includes `bin/snapshot-manager.ps1` (**大肥鱼快照管理器**), a standalone Windows Forms window that reads the snapshot folder directly and does not call the DSH Host or require the DSH page to open. It can list snapshots with their conversations, create a snapshot, delete one, and restore after confirmation. This is the recovery path when DSH is stuck, broken, or its sidebar is unavailable.

The author's desktop shortcut is named **回滚大肥鱼快照**. Double-clicking it opens that standalone manager directly — it does not start DSH first and does not open a console menu. The shortcut itself never rolls back anything; you still choose a snapshot and confirm inside the window. To create the same shortcut on another machine:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\bin\create-desktop-shortcut.ps1
```

Use `-Name "DSH Snapshot Manager"` for another shortcut name. The manager uses `%USERPROFILE%\.dsh-snapshots` by default and honors `DSH_SNAPSHOT_ROOT`, `DSH_HOME` and `DSH_EXE`. When DSH is already running it discovers its executable path automatically; if DSH is completely stopped and should be reopened after restore, set `DSH_EXE` to the absolute path of the DSH executable.

## Requirements

- Windows with Windows PowerShell 5.1 (`powershell.exe`), Windows Management Instrumentation (`Get-CimInstance`), and the built-in `robocopy.exe`.
- DSH with the bundle API declared in `engines.dsh` (`^0.3.0-rc.5 || ^0.4.0-rc.1`). Internal compatibility builds target 0.3.0-rc.5 and 0.4.0-rc.1; other DSH versions remain untested.
- No third-party npm packages and no install scripts. Only Node built-ins and Windows PowerShell are used.

## Install

Install the package `dsh-snapshot-history` with DSH's plugin manager once it is published to npm. In DSH, open **Plugins** and add the npm package by name. For a local checkout, add this directory (`packages/dsh-snapshot-history`) as a local plugin directory through the same plugin manager.

The package is a self-contained DSH bundle. Its Host entry, Web client, locale files, icon, rollback launcher and `snapshot.ps1` are all inside the package. Do not copy its files into a DSH profile by hand and do not run its scripts to install it. After installing, open a new session if the sidebar entry is not yet visible.

See [docs/DETAIL.md](docs/DETAIL.md) for the architecture, route list, safety guards and command-line interface.

## Default paths

| What | Default | Override |
| --- | --- | --- |
| DSH data home (backed up and restored) | `%USERPROFILE%\.dsh` | `DSH_HOME` environment variable or `-DshHome <absolute path>` |
| Snapshot folder (the snapshot library) | `%USERPROFILE%\.dsh-snapshots` | `DSH_SNAPSHOT_ROOT` environment variable or `-SnapshotRoot <absolute path>` |
| Snapshot script used by rollback | `bin\snapshot.ps1` inside this package | `scriptPath` option of `createSnapshotHistory` (for embedding and tests) |
| Rollback bridge | `launch-restore.ps1` inside this package | `launcherPath` option of `createSnapshotHistory` |

`%USERPROFILE%` is resolved from the environment, with the Windows shell-folder lookup as a fallback. Nothing in the package contains a machine-specific drive letter, user name, installation directory or snapshot folder.

The Host resolves its defaults when the plugin is loaded. Set `DSH_HOME` and/or `DSH_SNAPSHOT_ROOT` in the environment that starts DSH if you want different defaults. The values are passed explicitly to `snapshot.ps1`, so the Host and the script cannot disagree about the snapshot folder or the DSH home. When the script is run directly, its own order of precedence is: command-line argument, then `DSH_SNAPSHOT_ROOT` / `DSH_HOME`, then `%USERPROFILE%` defaults. Environment paths and arguments must be absolute paths.

For a one-off command-line snapshot in another folder:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\bin\snapshot.ps1 new `
  -Label "before-upgrade" `
  -SnapshotRoot "D:\my-dsh-snapshots" `
  -DshHome "$env:USERPROFILE\.dsh"
```

Do not put the snapshot folder inside the DSH home, or the DSH home inside the snapshot folder. The scripts reject overlapping paths, drive roots, the user-profile root, the Windows directory, and unsafe include paths.

## Create a snapshot

1. Open **Snapshot history** in the sidebar and choose **Create snapshot**.
2. Optionally enter a short note and confirm.

The Host starts the packaged `snapshot.ps1 new` as a hidden child process and waits for it. The request is limited to one creation at a time and times out after 180 seconds. The label is passed as one argument, never interpolated into a command string. A new snapshot contains a full copy of the DSH home. Extra directories are **not** backed up unless you explicitly use the script's `-Include` option; the UI does not add any extra directories.

Each new manifest also records the producer DSH executable version and the workspace/schedule storage versions it contained. Restore refuses a snapshot from a newer DSH release, or a legacy snapshot whose workspace storage is newer than the installed DSH can read, before prompting or closing DSH. This is a downgrade guard, not a data migration.

`-Include` is an optional, repeatable CLI parameter that accepts absolute directory paths. Use it only for extra directories you really want copied. Restore mirrors those directories too, and a directory recorded as absent in the snapshot can be deleted on restore. Includes that are the drive root, the user profile or one of its parents, the DSH home, the snapshot folder, a path containing any of those, or a Windows system directory are refused. The old personal default include list is intentionally gone.

## Roll back to a snapshot

In the UI, open the restore dialog for a snapshot that is marked restorable, type exactly `ROLLBACK` in uppercase, and choose **Roll back now**. The Host checks the owner session and the confirmation phrase again before starting anything.

After confirmation the packaged launcher:

1. Validates the manifest, the snapshot directory name, the recorded DSH home and every include path and backup reference.
2. Saves the current DSH home as an automatic `pre-restore-<snapshot-id>` snapshot in the configured snapshot folder. Existing includes recorded in the selected snapshot are captured again at their current state.
3. Mirrors the snapshot's `dsh` folder over the configured DSH home, replacing it. Files added after the snapshot are removed from that home.
4. Mirrors each recorded include directory if it existed in the snapshot. If an include is marked as absent in the snapshot but now exists, it is removed.
5. Writes a small restore log to `<snapshot folder>\logs` and tries to reopen DSH.

**Risks to understand before confirming:**

- **The entire DSH home is replaced.** Conversations, settings, plugin configuration, stored credentials and usage data created or changed after the snapshot are rolled back. Changes to files inside the DSH home that are not managed by DSH are rolled back too.
- **DSH is closed and reopened.** The current page disconnects. Closing is limited to the verified DSH process tree described below; other applications are not closed.
- **A pre-restore backup is automatic, not a substitute for your own backups.** It is written to the same snapshot folder and can itself fail if the disk is full or the folder is not writable. If pre-restore creation fails, the restore stops after DSH has been closed.
- **Includes are extra destructive scope.** Only add `-Include` for directories you can afford to replace. Never include the snapshot folder, your whole user profile, or a system directory.
- **Cross-version restores are guarded, not portable.** DSH 0.4 rewrites workspace/schedule storage and adds session events that 0.3.0-rc.5 does not understand. New snapshots carry runtime metadata; legacy snapshots without it are checked by workspace storage version. A newer snapshot is refused on an older DSH. Upgrading DSH and restoring an older snapshot may be migrated by the newer app but is still not a substitute for testing with disposable data.
- **Snapshots are sensitive.** They can contain chats, API keys, tokens and cookies from your DSH profile. Keep the snapshot folder private, restrict its permissions, and do not upload, sync to a public location, attach to issues or publish it.
- **Restore needs an interactive user decision.** The standalone CLI asks you to type `ROLLBACK` (and `CLOSE` if DSH is running). `-Unattended` skips those prompts and exists for trusted automation; the bundled launcher uses it only after the Host has verified the typed UI confirmation.

### How the right process is closed and reopened

No process is selected by its window title or display name, and no installation directory is hardcoded. The plugin Host passes its own PID, its running executable (`process.execPath`, unless overridden with `DSH_EXE`), the DSH home and the snapshot folder to the packaged launcher. `snapshot.ps1` uses Windows process information to walk from that PID up to the root of the matching executable and then selects only descendants that run the same executable. It stops that tree, waits for those PIDs to exit, restores the files, and launches the saved executable again. A different DSH installation or another instance running from another executable is not matched.

If `-DshPid` and `-DshExe`/`DSH_EXE` are not supplied, the script closes nothing and reopens nothing; it assumes DSH is already stopped. For manual restores while DSH is running, pass `-DshPid <pid>` of a DSH process (optionally with `-DshExe`), or close DSH first. `-DshExe` without a PID matches all processes running exactly that executable and is intended for deliberate manual use.

Reopening starts the saved executable without reconstructing its original command-line arguments. For the desktop app the saved executable is the main application, so it can be started again this way; if you run DSH from a terminal or a custom launcher with extra arguments, start it again manually after the restore. If reopening fails, the script reports that instead of starting some other program.

## What data is read and written

- The Host reads only files under the configured snapshot folder: each snapshot's `manifest.json`, its `dsh\sessions` directory names, and title/subagent metadata from `dsh\storages\session_projcache\sessions`. If the projection cache has no title it reads that conversation's compressed log inside the snapshot. It does not read your live DSH home for listing.
- Creating a snapshot reads the live DSH home (and explicit includes, if any) and writes only into the configured snapshot folder. It does not edit existing snapshots.
- Restoring writes the DSH home, recorded includes, a new pre-restore snapshot and a restore log. It does not send data anywhere and has no telemetry.
- Browser access is limited to the local owner through four authenticated routes under `/dsh-plugin/dsh-snapshot-history`: `GET /snapshots`, `GET /sessions?id=...`, `POST /create`, `POST /restore`. Other HTTP methods receive `405`; non-owner peers receive `403`. Snapshot ids are validated against a safe character set and the snapshot must still be present and restorable when restore is requested.

## Source layout

| Path | Purpose |
| --- | --- |
| `index.js` | Host entry; registers the owner-only routes as one disposable effect. |
| `client.js` | Web client; sidebar entry, timeline page, dialogs and English/Chinese strings. |
| `lib/snapshot-history.js` | Host data access, validation, snapshot creation and launcher invocation. |
| `bin/snapshot.ps1` | Packaged Windows snapshot helper (`new`, `list`, `show`, `restore`, `help`). |
| `bin/snapshot-manager.ps1` | Standalone Windows Forms snapshot manager that works without the DSH page. |
| `bin/create-desktop-shortcut.ps1` | Creates the desktop shortcut that opens the standalone manager (`-Name` customizes its title). |
| `launch-restore.ps1` | Detached bridge used after a confirmed UI rollback. |
| `cordis.patch.yml` | DSH bundle patch that inserts this package. |
| `locale/en.json`, `locale/zh.json` | Plugin metadata shown by DSH. |
| `docs/DETAIL.md` | Architecture, safety model and CLI reference. |
| `test/` | Fixture-only tests. They never touch a real snapshot folder. |

## Tests

```powershell
npm test
```

The tests use temporary directories, a fake DSH home and a fake snapshot script. They cover Host metadata and routes, snapshot listing and session summaries, create success/failure/timeout/locking, the real packaged launcher against a recording fake script, the real packaged `snapshot.ps1` `new`/`list`/`show` against a temporary DSH home, and refusal of a fake restore whose manifest names a different DSH home. **No test performs a real rollback or stops a real DSH process**, and no test reads the user's real snapshot folder.

An optional React rendering test can be run with `npm run test:client-render` when React 19.3.1 and `react-test-renderer` 19.3.1 have been placed in `%TEMP%\dsh-react-ui-smoke\node_modules`; they are not dependencies of this package. Without them that script prints a skip message. The static client test in `npm test` still runs without React installed.

## License

MIT. See [LICENSE](LICENSE). This is a community package and is not affiliated with or endorsed by DeepSeek.
