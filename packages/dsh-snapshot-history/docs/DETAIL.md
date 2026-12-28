# Snapshot history: design and reference

This document describes how `dsh-snapshot-history` 1.0.0 is put together and what its safety checks do and do not guarantee. It is a companion to [README.md](../README.md).

## Components

| Component | Runtime | Role |
| --- | --- | --- |
| `index.js` | DSH Host (Node) | Imports `createSnapshotHistory()`, registers the four routes under one effect, and disposes them on unload. |
| `lib/snapshot-history.js` | DSH Host (Node) | Reads snapshot metadata, validates input, runs `snapshot.ps1 new`, and starts the detached restore bridge. |
| `client.js` | DSH Web client | Registers the sidebar entry and main panel; provides the timeline, session expansion, create dialog and ROLLBACK dialog in English and Chinese. |
| `bin/snapshot.ps1` | Windows PowerShell 5.1 | Owns the snapshot format and all filesystem/process work: `new`, `list`, `show`, `restore`, `help`. |
| `launch-restore.ps1` | Windows PowerShell 5.1 | Waits for the Host's accepted HTTP response, then runs the packaged `snapshot.ps1 restore -Unattended` in a hidden child process so it survives DSH closing. |
| `cordis.patch.yml` | DSH bundle loader | Inserts the single `dsh-snapshot-history:plugin` row for package `dsh-snapshot-history`. |

The client loader id, `PACKAGE_NAME`, `PANEL_ID`, locale namespace, API base and Host route base all use the package name `dsh-snapshot-history`. There is no generated identifier and no second hard-coded plugin id.

## Host options

`createSnapshotHistory(options = {})` returns `{ list, sessions, create, restore, routes }`. Production `index.js` calls it without arguments. Options exist for embedding and tests:

| Option | Default | Notes |
| --- | --- | --- |
| `root` | `DSH_SNAPSHOT_ROOT` at module load, else `%USERPROFILE%\.dsh-snapshots` | Normalized with `path.resolve`. Passed to create and restore as `-SnapshotRoot`. |
| `dshHome` | `DSH_HOME` at module load, else `%USERPROFILE%\.dsh` | Passed as `-DshHome` to both operations. |
| `dshExe` | `DSH_EXE`, else `process.execPath` | The running DSH executable, passed to the restore launcher as `-DshExe`. |
| `dshPid` | `process.pid` | The Host process, passed as `-DshPid`. The script walks up the same-executable ancestry to find the instance root. |
| `scriptPath` | `fileURLToPath(new URL('../bin/snapshot.ps1', import.meta.url))` | Packaged snapshot script; never looked up inside the snapshot folder. |
| `launcherPath` | `fileURLToPath(new URL('../launch-restore.ps1', import.meta.url))` | Packaged restore bridge. |
| `launch` | Real hidden launcher invocation | Test seam receiving `{ id, root, scriptPath, launcherPath, dshHome, dshExe, dshPid }`. Tests use it to observe accepted restore requests without running anything. |
| `createTimeoutMs` | `180000` | Timeout for one `snapshot.ps1 new` process. |

`SNAPSHOT_ROOT`, `DSH_HOME`, `defaultSnapshotRoot(env)` and `defaultDshHome(env)` are exported. `ROUTE_BASE` is `/dsh-plugin/dsh-snapshot-history`.

### Host HTTP routes

All four routes have `kind: 'exact'` and `auth: 'required'`. The handler additionally accepts only `peer.principal.kind === 'owner'` (otherwise `403 forbidden`). Responses are JSON with `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`.

| Method and path | Result |
| --- | --- |
| `GET /dsh-plugin/dsh-snapshot-history/snapshots` | `{ ok, root, rootExists, scannedAt, snapshots }` |
| `GET /dsh-plugin/dsh-snapshot-history/sessions?id=<snapshot-id>` | `{ ok, id, sessions }` sorted by last activity descending |
| `POST /dsh-plugin/dsh-snapshot-history/create` | Body `{ "label": "..." }`; returns `201` with `{ ok, id, snapshot }`. Label is optional, single line, at most 80 Unicode code points; blank uses `Manual snapshot`. |
| `POST /dsh-plugin/dsh-snapshot-history/restore` | Body `{ "id": "<snapshot-id>", "confirm": "ROLLBACK" }`; returns `202 { ok, accepted: true, id, requestedAt }` after the bridge has been started. |

Error responses are `{ ok: false, error: { code, message } }`. Wrong methods get `405`, oversize or malformed JSON gets `413`/`400`, an invalid or missing snapshot gets `400`/`404`, an incomplete snapshot gets `422 snapshot-not-restorable`, and a concurrent create/restore gets `409`. Once a restore has been accepted, this service instance refuses further restore or create requests.

## Default path resolution

Windows PowerShell script:

| Setting | 1st choice | 2nd choice | 3rd choice |
| --- | --- | --- | --- |
| Snapshot root | `-SnapshotRoot` | `DSH_SNAPSHOT_ROOT` | `%USERPROFILE%\.dsh-snapshots` |
| DSH home | `-DshHome` | `DSH_HOME` | `%USERPROFILE%\.dsh` |
| Process executable | `-DshExe` | `DSH_EXE` | none (no automatic process handling) |
| Process ownership | `-DshPid` | none | none |

`%USERPROFILE%` falls back to `[Environment]::GetFolderPath('UserProfile')`. Explicit values are expanded for `%VARIABLE%` references, required to be absolute drive or UNC paths, normalized, and stripped of a trailing separator. The script does not use a fixed drive letter or user name.

The Host passes its resolved root, DSH home, executable and PID explicitly. That is why the Host's environment defaults are read when the module is evaluated: changing `DSH_SNAPSHOT_ROOT` after the plugin loaded does not move an already configured service.

## Snapshot format (formatVersion 1)

Each snapshot is a direct child directory of the snapshot root. Its directory name is also its id and must match `^[A-Za-z0-9][A-Za-z0-9._-]*$` for listing as restorable and for CLI operations. Example:

```text
<snapshot-root>/
  <snapshot-id>/
    manifest.json
    dsh/                 full copy of the DSH home
    external-0/          optional copy of the first -Include directory
  bin/                   optional legacy folder; ignored by the scanner
  logs/
    restore-<timestamp>.txt
```

`manifest.json` fields written by `snapshot.ps1 new`:

| Field | Meaning |
| --- | --- |
| `formatVersion` | `1`. Restore requires this value. |
| `id` | Snapshot directory name. Restore requires an exact match with the directory leaf. |
| `createdAt` | ISO 8601 local time with offset. |
| `label` | User-facing note, preserved as text. |
| `kind` | `snapshot`. A pre-restore snapshot is a normal snapshot whose label begins `pre-restore-`. Baseline snapshots created by other tools may use `kind: "baseline"`. |
| `dshHome` | Absolute DSH home from which the snapshot was taken. Restore refuses to write it into a different home. |
| `dshFiles`, `dshBytes` | File count and byte count of `dsh`. |
| `includes` | Array of `{ path, existed, backup, files, bytes }`. `backup` is `external-<n>` or `null`; `path` is absolute and was safety-checked. |

Copies use `robocopy.exe /E /COPY:DAT /DCOPY:DAT /R:4 /W:1 /XJ /NP /NDL /NFL /NJH`. Restore uses `/MIR` instead of `/E`. `/XJ` prevents following junctions and symbolic links below the copied directories. Exit codes below 8 are robocopy success codes; 8 or higher is a thrown error. The snapshot root, DSH home and includes are copied as directories, not as whole drives.

The Host scanner tolerates other tools' snapshots: a directory with a readable manifest is listed; one without `dsh` or with an invalid manifest is shown as not restorable. If its manifest has no timestamp, filename order is used as a fallback.

## Restore sequence in detail

1. **Host checks** (before spawning anything): owner peer, `confirm === 'ROLLBACK'`, safe id, no create in flight, no restore already accepted, snapshot present and `restorable` (valid manifest, `dsh/` directory present, safe id), both packaged scripts present.
2. **Host starts the bridge.** A short-lived `powershell.exe -EncodedCommand` calls `Start-Process powershell.exe -ArgumentList ...` with the packaged launcher, `-SnapshotId`, `-SnapshotRoot`, `-DshHome`, `-DshExe`, `-DshPid` and `-SnapshotScript`. The outer helper exits quickly; the launcher is an independent hidden orphan. The HTTP `202` is returned immediately.
3. **Bridge waits** `StartDelayMs` (1200 ms by default, 0–15000 allowed) so the page receives the accepted response, then starts `snapshot.ps1 restore <id> -SnapshotRoot <root> -Unattended` with an argument array, waits for it to exit, and returns its exit code.
4. **Script validates before changing anything:**
   - data-location guards (below) on the resolved DSH home and snapshot root;
   - selected directory has a safe name, is directly under the root, and resolves exactly or by an unambiguous prefix;
   - manifest parses, `formatVersion === 1`, manifest `id` equals the directory leaf;
   - `dsh/` payload is a directory;
   - manifest `dshHome` is absolute and equals the resolved DSH home (`DSH_HOME` / `-DshHome` / default);
   - every include path passes the include guard; every existing include has a backup name matching `^external-[0-9]+$` that resolves to a directory inside the snapshot.
5. **Confirmation:** without `-Unattended`, the user must type `ROLLBACK`. The bridge passes `-Unattended` only because the Host already checked the typed confirmation.
6. **Process identification:** resolves the verified process tree (below) and discovers whether DSH was running. In interactive mode a running DSH also requires typing `CLOSE`. Only then are those PIDs stopped; the script waits up to 15 seconds for all of them to exit and throws if any remain.
7. **Pre-restore backup:** `New-Snapshot "pre-restore-<id>" <manifest include paths>` writes a fresh snapshot of the current DSH home and current state of those include paths. This is a normal snapshot in the configured root.
8. **Mirror restore:** `/MIR` copies snapshot `dsh/` over the DSH home. For each recorded include, an existed include is mirrored from its `external-<n>` backup; an include recorded as not existing is removed if the path now exists. Includes never include the DSH home, snapshot root or system directories because of step 4.
9. **Log:** appends one line `Restored <id> at <time> ; pre-restore snapshot <preId>` to `<root>\logs\restore-<timestamp>.txt`. It contains ids and timestamps, not file contents or credentials.
10. **Reopen:** if DSH was running and its saved root executable still exists, `Start-Process -FilePath <verified executable>` starts it. Otherwise the script prints that DSH must be started manually.

### Process guards

- Get all processes with `Get-CimInstance Win32_Process`, keyed by PID. Match only `ExecutablePath`, normalized case-insensitively.
- If `-DshPid` is given, the PID must exist and its executable must equal `-DshExe` when both are given. Starting from it, walk up while the parent has the same executable path. The topmost such ancestor is the instance root (for the desktop app this is the main Electron process, not the Host worker).
- Collect only descendants of that root whose own executable path equals the root's. This keeps renderer, GPU, utility and Node worker processes of this instance in scope while excluding processes from another installation or another executable.
- If only `-DshExe` is given, match all processes whose executable path equals it. There is no ancestry scoping in that manual mode.
- If neither is given, close and reopen nothing. This is useful for restores performed while DSH is already closed.
- The original display-name kill (`Get-Process -Name ...`) is gone. PowerShell helper processes used for rollback are not descendants running the DSH executable and are never targets.

This protects against stopping an unrelated process with the same display name or from another install directory. It cannot protect against a reused PID or an executable being replaced at the same path between validation and launch, and it does not manage non-DSH processes that may hold files open in the DSH home.

### Path guards

Refused for the DSH home or snapshot root alone:

- empty or relative paths, and paths whose drive/share root is the path itself;
- the snapshot root equal to the user-profile directory;
- the DSH home equal to, or an ancestor of, the user-profile directory (so `C:\Users\<name>` or `C:\Users` cannot be used as a DSH home);
- either path inside `%SystemRoot%`;
- either path containing or contained in the other (the snapshot folder cannot be inside the DSH home, which also prevents a snapshot backing up itself).

Refused additionally for `-Include` / manifest includes:

- a filesystem root, the user-profile directory, or any ancestor of it;
- the DSH home or snapshot root, their ancestors, or anything inside either;
- a path inside `%SystemRoot%`, `%ProgramFiles%`, `%ProgramFiles(x86)%` or `%ProgramData%`.

A manifest cannot redirect an include outside the snapshot directory through `backup`, because backup names are `external-<digits>` only, resolved under the validated snapshot directory. The script refuses a manifest claiming a different `dshHome`; it will not silently merge snapshots between users or profiles. To restore an older snapshot taken under another home, explicitly set `DSH_HOME` or `-DshHome` to that recorded home (and understand what it replaces) before running the restore.

These checks are guardrails against common mistakes and tampered manifests. They are not a sandbox: anyone who can modify your snapshot root, your scripts, or your DSH home already has the access needed to change those files. Review manifests from untrusted sources before pointing this tool at them.

## Command-line reference

All commands are run with Windows PowerShell 5.1, for example from this package directory:

```powershell
$script = ".\bin\snapshot.ps1"
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $script help
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $script list
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $script new -Label "before changing a setting"
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $script new -Label "with extra folder" -Include "D:\work\extra-data"
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $script show <id-or-prefix>
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $script restore <id-or-prefix> -DshPid 12345 -DshExe "D:\path\to\the\running\app.exe"
```

Common parameters: `-SnapshotRoot <absolute dir>`, `-DshHome <absolute dir>`, `-DshExe <absolute exe>`, `-DshPid <int>`, `-Unattended` (restore only). Positional 0 is the action and positional 1 is the id or label. `new` uses `-Label`, defaulting to `manual`; `-Include` takes one or more absolute directories. `restore` with no id offers a numbered selection prompt. `list`, `show` and `help` never modify files. `help` prints the usage and exits 0.

`-Unattended` is intentionally blunt: it skips the script's own `ROLLBACK` and `CLOSE` prompts. Use it only from a caller that already obtained an explicit user confirmation, such as the bundled bridge. For manual terminal use, omit it.

Without a process identity (no `-DshPid` and no `-DshExe`/`DSH_EXE`), `restore` works on files only. It prints that DSH must be stopped and does not reopen anything. This mode is a deliberate choice to avoid killing or launching the wrong application.

Exit codes: 0 on success or help; `2` from the launcher when the snapshot script is missing; `3` when the launcher cannot resolve a user profile for its default root; `4` for an unhandled launcher error. `snapshot.ps1` throws terminating errors for invalid paths, failed validation, robocopy failures and process-close failures; PowerShell reports those on stderr and exits non-zero. The Host surfaces a `snapshot.ps1 new` failure code and the tail of its stderr/stdout in the create error message. Because the UI restore route returns before the bridge completes, the page cannot show a later restore failure; check the log file and console or rerun interactively when diagnosing a failed restore.

## Known limitations and behavior worth knowing

- Windows only. POSIX, WSL-hosted Linux, macOS and non-PowerShell environments are not supported.
- Restore requires DSH and Node to run in the usual local desktop arrangement. The built-in `launcher` is started after the route returns; if the operating system kills the detached bridge or all user processes, the restore cannot complete.
- Reopening starts only the executable, without original CLI arguments or environment overrides. Desktop DSH reopens; terminal/custom launches may require a manual start. Reopen is best-effort and its success is not reported back to the UI.
- If restore fails after DSH was stopped, the script does not automatically restart it; start DSH manually and inspect the error. The automatic pre-restore snapshot is attempted only after DSH has stopped, so a failed restore is not silently rolled back.
- Restoring across a different recorded `dshHome` is refused. This also means snapshots copied from another machine or old personal setup need an explicit, matching `DSH_HOME` if that is truly intended.
- Session preview reads cached titles or, as fallback, decompresses an entire session log with Node's built-in zstd. Very large or corrupted logs are handled as missing metadata and do not block the timeline. Session ids and titles shown come from snapshot data and should be treated as untrusted text; the client renders them as text, not HTML.
- The Host trusts snapshot directories you place in the configured root to the same extent as any local files you open. Manifest size fields are informational; the actual bytes restored come from robocopy of the payload.
- This package's validation did not install it into a DSH profile and did not register its routes with the live DSH Web server. Host handlers were exercised through a local HTTP harness, and the client was rendered with a synthetic fetch seam rather than inside a running DSH window.
- Tests do not cover a full restore here, because that would stop the running DSH and replace real data. The destructive path is covered by static parsing, guard-refusal tests on fake roots, a real launcher-to-fake-script test, and inspection rather than an end-to-end rollback.

## Tests and packaging

`npm test` runs `test/smoke.mjs`, `test/launcher-smoke.mjs` and `test/script-smoke.mjs`. They create temp roots under the OS temp directory and clean them up. `test/smoke.mjs` imports the Host library, evaluates `client.js` in a minimal VM with a fake React seam, serves the routes on loopback, and exercises listing, session summaries, validation, create success/failure/timeout/concurrency and restore acceptance through the launch seam. `test/launcher-smoke.mjs` invokes the real packaged launcher against a recording fake `snapshot.ps1`; the fake script never stops or restores anything. `test/script-smoke.mjs` invokes the real packaged `snapshot.ps1 new/list/show` on a fake DSH home, then checks that a fake restore with a mismatched manifest home is refused before any process or file change. `test/client-render.mjs` is an optional React smoke using fixture data and is skipped unless React and its test renderer are available in the temp folder documented in the README.

`npm pack --dry-run` is the way to confirm the published file list. The package's `files` array lists `index.js`, `client.js`, `lib/snapshot-history.js`, `bin/snapshot.ps1`, `launch-restore.ps1`, `cordis.patch.yml`, both locale files, `icon.svg`, both READMEs, this document, `test/` and `LICENSE`. npm always adds `package.json`. There is no build step, no install script and no runtime dependency.
