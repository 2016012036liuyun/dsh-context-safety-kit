# dsh-icon-theme

A community plugin for the DeepSeek Harness (DSH) Windows desktop app. Upload an `.ico` in the graphical settings surface and apply it to the running installation's program icon, tray/dialog icon, `icon.png`, and the desktop/Start-menu shortcuts that launch this DSH. Restore the default icons from the automatically saved first-apply backup.

> **Windows x64 desktop only.** Applying an icon edits the DSH executable and invalidates its original digital signature. Use only an `.ico` you trust. Icons are unrelated to conversations, sessions, and account data.

## Installation

Install the local package directory with DSH's plugin manager (or the Plugins page's local-directory install) when you are ready to use it. The package has no runtime npm dependencies and no install script. The required x64 `rcedit` binary, its MIT license, and the PowerShell helper are included inside the package.

After installation, open **Icon theme** in the left sidebar. It is a permanent sidebar entry with its own main page.

## Usage

1. Open **Icon theme** from the sidebar.
2. Choose one `.ico` file (maximum **1 MiB**). The page shows its file name, size, and a browser preview when the browser can render ICO.
3. Select **Apply icon**. The plugin validates the file, backs up the current installation on the first apply, then replaces the program icon, resources, and matching shortcuts.
4. **Fully quit DSH, including its tray icon, and start it again.** Running windows and the tray process keep their old icon image until a new process starts.
5. To undo, select **Restore default icons** and confirm the dialog. Restart DSH completely afterward as well.

There is intentionally no one-click restart button. The plugin does not terminate or relaunch DSH, so it cannot race session-log flushing or startup. Restart manually when convenient.

## What is changed

The origin is the current Host process: `process.execPath`, its installation directory, and the sibling `resources` directory. No installation path is hard-coded.

| Target | What the plugin does | First-apply backup |
| --- | --- | --- |
| `DeepSeek Harness.exe` (the current Host executable) | Copies it to a temporary candidate next to the executable, runs the bundled `rcedit-x64.exe --set-icon`, verifies that the candidate is still x64 and has both icon resource types, then renames the current executable aside and moves the candidate to the original path. | `backup\exe` |
| `resources\tray.ico` | Replaces it with the uploaded ICO bytes. | `backup\tray.ico` |
| `resources\icon.png` | Writes a real **256 × 256 PNG**. An exact embedded 256 × 256 PNG entry is preserved; otherwise the largest embedded PNG is loaded as an image, or the ICO/DIB is decoded with hidden Windows PowerShell `System.Drawing`, then scaled to 256 × 256 and verified as PNG. | `backup\icon.png` |
| Desktop and Start-menu shortcuts | Recursively scans the current user's Desktop, Public Desktop, current user's Programs, and Common Programs for `.lnk` files. Only links whose `TargetPath` is exactly this executable, or whose command-line arguments contain this executable as a complete token (quotes respected), are changed. Only `IconLocation` is set, to `<plugin-home>\current.ico,0` (unquoted; Windows treats the quotes as part of the path and may show a blank shortcut icon). | Raw `.lnk` copies under `backup\shortcuts\` plus original properties in `manifest.json` |

It does **not** modify `resources\app.asar`, chat history, session logs, account files, other programs' shortcuts, or shortcuts pointing to a different executable. Public/all-users shortcuts may be readable but not writable without elevation; any per-link failure is returned as a warning instead of being hidden.

### Renamed executable copies

Windows generally lets a running executable be renamed but not overwritten. After a successful swap, the previous image remains beside the executable with a hidden-style name such as `.DeepSeek Harness.exe.icon-old-apply-<id>` or `...icon-old-restore-<id>`. This keeps the image used by the currently running process intact and provides an additional recovery copy. Temporary candidate files are removed on success or failure. After a clean DSH restart, the leftover `.icon-old-*` files are no longer in use and can be deleted manually; the plugin does not automatically delete them. Restoring or applying repeatedly leaves additional retired copies (each approximately one executable in size).

## Plugin storage and backup

Default storage is `%USERPROFILE%\.dsh-icon-theme` (override with `DSH_ICON_THEME_HOME`).

```text
.dsh-icon-theme\
  current.ico              last uploaded bytes, always this fixed file name
  metadata.json            original display file name, dimensions, size, SHA-256, applied time
  .work-*                  short-lived conversion folders, removed after each attempt
  .backup-*                staging folder while the first backup is being created
  backup\
    manifest.json          target, first-apply files, shortcut originals, state, last warnings/error
    exe                    original executable before the first successful apply
    tray.ico               original resources\tray.ico
    icon.png               original resources\icon.png
    shortcuts\link-*.lnk   original shortcut files, named from a hash of their path
```

The first successful apply creates the backup before writing any icon. Later applies **never replace the first-apply backup**; newly discovered DSH shortcuts are appended to the shortcut backup list before they are changed. Restoring therefore returns to the original pre-first-apply state, not to an intermediate custom icon. A failed first apply may leave the valid backup in place with state `backup` and `lastError`; retrying or restoring remains safe.

The backup is bound to the executable path (and its sibling resources path). Pointing the plugin at another DSH installation with the same storage folder is rejected with `backup-target-mismatch`. Use a separate `DSH_ICON_THEME_HOME` for each installation. Restore verifies the saved files and shortcut copies against their recorded SHA-256 checksums and sizes before changing the installation; a missing or modified backup is refused with `backup-invalid`.

### Manifest state

`backup\manifest.json` records the installation target, original file sizes and checksums, every backed-up shortcut (path, original icon location, raw backup path/checksum), `state`, `applied` details, retired executable paths, `lastChangeAt`, `lastWarnings`, and `lastError`. States are `backup`, `applying`, `applied`, `restoring`, `restored`, and `error`. If a process stops in the middle of an operation, the next status reports `applying`/`restoring` as an interrupted operation; **Restore default icons** uses the intact backup to recover.

## Configuration

| Environment variable | Default | Purpose |
| --- | --- | --- |
| `DSH_ICON_THEME_HOME` | `%USERPROFILE%\.dsh-icon-theme` | Dedicated plugin storage, both the uploaded icon and its backup. Keep one folder per DSH installation. |
| `DSH_ICON_THEME_EXE` | `process.execPath` | Override the target executable for a custom/portable installation or tests. Its sibling `resources\tray.ico` and `resources\icon.png` are required. This is a deliberate targeting override; do not set it to an unrelated program. |

The Host chooses the target at plugin activation. Changing environment variables requires restarting DSH. The plugin is Windows-only and rejects non-Windows platforms and non-x64 executable images (including x86 and ARM builds) with readable errors before making changes.

## Validation, safety, and rollback

- The UI sends JSON `{ "fileName": "name.ico", "icoBase64": "..." }`. Request bodies are limited to **2 MiB**, base64 must be canonical standard base64, and decoded ICO files are limited to **1 MiB**.
- `fileName` must be a plain file name ending in `.ico`; it is metadata only. User content is saved as the fixed `current.ico`. Uploaded names and bytes are never interpolated into a command line. Helper/rcedit processes use argument arrays with `shell: false` and `windowsHide: true`; the bundled PowerShell helper reads JSON from stdin.
- ICO validation requires `reserved = 0`, `type = 1`, `count > 0`, a complete directory, and in-bounds image entries. At least one image must parse. PNG entries are walked chunk-by-chunk with CRC validation; DIB entries must have supported headers, valid dimensions, palette/pixel bounds, and an optional/allowed mask as appropriate.
- The ICO is converted and verified as a 256 × 256 PNG **before** the installation or backup is touched. Applying is serialized within the Host, so concurrent requests to this plugin do not interleave.
- The executable is never written in place. A copy is patched, checked as PE32+ x64 with icon resource directories, and swapped into place by renaming. If the final move fails, the plugin tries to rename the original image back (and falls back to copying it). Resource files are replaced atomically through a same-folder temporary file; if the executable step fails, replaced resources and `current.ico`/metadata are rolled back to their previous values.
- Restore does not require a readable or still-present program, rcedit, or a complete resource pair. It validates the backup first, then can put the saved executable and resources back even if the current executable was moved away or a resource file is missing. It never touches session data.
- Shortcut updates happen after the executable and resources are in place. A shortcut lock or access-denied error is reported as a warning; it does not silently invalidate the core apply. Restore likewise reports shortcut failures. If restore cannot fully restore a shortcut, it keeps `current.ico` so an existing reference is not left dangling, and asks for attention.
- The original executable signature is **invalid after patching**. The plugin does not sign or re-sign anything. Antivirus or Windows SmartScreen may warn about the modified executable; keep your own trusted backup and only apply a trusted `.ico`.

## Restart, updates, and limitations

- **Restart is required** for a running window, taskbar button, tray icon, or dialog to see changed icons. The status page uses `restartRequired` when icon files changed after the Host process started, and the UI displays a restart banner.
- A DSH update may overwrite the executable or resources. The plugin does not hook updates. Reapply the icon if needed. Shortcuts may still point to `current.ico` after an update, so they can keep showing the custom icon until reapplied or restored.
- Status checks `current.ico` against its recorded hash and compares the installed executable's size and SHA-256 plus both resource checksums with the last applied record. If they no longer match (for example after an update), the page reports the default/custom state as not active and returns an `installed-files-changed` warning so you can apply again.
- The backup is tied to the executable build, not just its path. When the live executable no longer matches either the saved original or the last patched executable hash, status warns `backup-stale` and disables Restore so an updated DSH cannot be silently downgraded. Apply on the updated build archives the old backup as `backup.superseded-*` and takes a fresh baseline.
- If an update or repair fails and DSH has to be reinstalled, use the installer for the version you want; the plugin does not merge versions or upgrade a backed-up executable. `backup-stale` is the safety guard, not an automatic migration.
- Public Desktop/Start-menu shortcuts and executables in protected folders may need administrator rights. Without them, the operation reports the failure; it does not silently elevate.
- Only `.lnk` shortcuts in the four known folders are handled. Taskbar pins, jump lists, cached Explorer icons, installed package tiles, and shortcuts in other locations are not rewritten. An Explorer refresh or re-pin may be needed for some cached surfaces.
- ICO support is for icon directories with PNG and standard uncompressed DIB entries. Malformed/ambiguous multi-frame icons, unusual compressed DIBs, or images System.Drawing cannot decode are refused with an error rather than approximated.
- There is no automatic restart, no elevation helper, no rollback history beyond the first backup, no support for macOS/Linux/ARM/x86, and no drag-and-drop upload. The UI requests the file through the standard file picker.
- The packaged rcedit is the upstream `rcedit` **5.0.2** x64 executable. That npm package is marked deprecated upstream but the binary is still used here as a vendored build tool, not an npm runtime dependency. Its MIT license is in `bin/rcedit-LICENSE.txt`.

## Manual recovery

If the plugin page is unavailable, recovery is still possible offline:

1. Fully exit DSH, including tray processes, and confirm no `DeepSeek Harness.exe` process is running.
2. From the storage folder, copy `backup\exe` over the installation's `DeepSeek Harness.exe`; copy `backup\tray.ico` to `resources\tray.ico` and `backup\icon.png` to `resources\icon.png`.
3. For shortcuts, use `manifest.json`'s `shortcuts[].iconLocation` original values or restore the raw `.lnk` copies from `backup\shortcuts\`. Do not blindly restore a raw shortcut if you changed its target after the backup.
4. Start DSH again. If a failed swap reported a retired path in its message, that file is the running image that was moved aside; the same backup files remain authoritative.

Never copy over a running executable. Do not edit `manifest.json` by hand unless you are recovering offline and accept that integrity checks will reject modified backup files.

## HTTP API (for maintainers)

All routes are registered with `ctx.webServer.register`, use exact paths, `auth: 'required'`, and also check `peer.principal.kind === 'owner'` before doing work. Other peers receive `403 forbidden`. JSON responses use `no-store` and `nosniff`.

| Route | Method | Result |
| --- | --- | --- |
| `/dsh-plugin/dsh-icon-theme/status` | `GET` | Availability/reason, installation, customized state, current icon metadata, backup state, last warnings/error, `restartRequired`. |
| `/dsh-plugin/dsh-icon-theme/apply` | `POST` | Body `{ "fileName": "x.ico", "icoBase64": "..." }`. Returns updated status plus `warnings`. |
| `/dsh-plugin/dsh-icon-theme/restore` | `POST` | Restores the first-apply backup. Returns updated status plus `warnings`. A missing backup gives a readable `backup-missing` error. |

There is no `/restart` route. Errors are `{ ok: false, error: { code, message } }`; common codes include `invalid-ico`, `ico-too-large`, `icon-conversion-failed`, `icon-patch-failed`, `icon-verification-failed`, `backup-missing`, `backup-invalid`, `backup-target-mismatch`, `backup-stale`, and `backup-create-failed`.

## Development and tests

No dependencies are installed by this package. From this directory:

```text
node --check index.js
node --check client.js
node --check lib/icon-theme.js
node --check lib/ico.js
node --check lib/pe.js
node --check lib/shortcut-match.js
node --test test/*.test.mjs
```

The Windows integration tests copy a small real x64 system executable into a temporary folder and use real rcedit, real PowerShell shortcut/resource helpers, temporary `.lnk` files, and synthetic ICO/PNG fixtures. They never target the running DSH or the real Desktop/Start menu. `DSH_ICON_THEME_TEST_EXE` can name another x64 executable to use as the copy source; it is still copied and only the copy is modified. Tests cover ICO headers/PNG CRCs/DIB bounds, base64 and limits, shortcut matching (including unrelated shortcuts staying byte-identical), Unicode shortcut paths, real rcedit apply/reapply/restore, backup merge, rollback on rcedit failure, corrupted/target-mismatched backup rejection, recovery from a missing executable/resource, state, restart detection, and owner-only HTTP behavior. A separate hidden test launches only a temporary copy of the system `ping.exe`, renames that running copy aside for apply and restore, and kills that test process afterward; it never invokes a restart or touches a real DSH process. Pure logic and route tests also run on other platforms; Windows integration tests skip there.

An optional rendered-client smoke test uses React only as a test tool, never as a plugin dependency: install `react@19.3.1` and `react-test-renderer@19.3.1` into `%TEMP%\dsh-icon-theme-react-test` (or point `DSH_ICON_THEME_REACT_TEST_DIR` at another prefix) and run `node test/client-render.mjs`. It renders the real client with synthetic responses for the English load/select/apply/restore flow, invalid-file validation, and the Chinese unavailable state. It is skipped by `npm test` when that optional prefix is not present.

The package was developed without installing it into a profile or restarting the live DSH. A live graphical upload round-trip in the installed page must be verified by the installing user/lead; the client module registration, locale dictionaries, syntax, and the optional synthetic rendered flow are checked by automated tests.

## License and third-party notices

The plugin is MIT licensed; see `LICENSE`. The bundled `bin/rcedit-x64.exe` is from `rcedit` 5.0.2 and is redistributed under its own MIT license, included as `bin/rcedit-LICENSE.txt` (Copyright © 2013 GitHub, Inc.).

---

## 中文摘要

**图标主题（dsh-icon-theme）** 是 DSH Windows 桌面版的社区插件。在左侧栏打开“图标主题”，选择一个不超过 1 MiB 的 `.ico`，点击“应用图标”，插件会把当前运行的 DSH 程序图标（窗口、Alt-Tab、任务栏）、`resources\tray.ico`（托盘/对话框）、由 ICO 转换并校验的 256×256 `resources\icon.png`，以及桌面和开始菜单中启动当前 DSH 的快捷方式图标统一替换。快捷方式只改目标为当前 DSH 程序、或命令行参数中完整引用了当前 DSH 程序的 `.lnk`；不会动其他程序或无关快捷方式，也不会碰 `app.asar`、聊天记录、会话数据或账号文件。

- **必须重启**：文件改完后请完全退出 DSH（包括托盘进程）再重新打开，运行中的窗口和托盘不会立即换图。本插件不提供自动重启，以免影响会话日志与重新启动。
- **首次备份**：首次应用前自动备份原程序、两个资源图标和相关快捷方式；以后重复应用不会覆盖这份首次备份。“恢复默认图标”有二次确认，恢复的是首次应用前的状态。备份默认在 `%USERPROFILE%\.dsh-icon-theme\backup`，可用 `DSH_ICON_THEME_HOME` 改位置；`DSH_ICON_THEME_EXE` 可指定其他安装路径（通常不用设置）。
- **签名与风险**：修改程序文件后原数字签名失效，可能触发安全软件提示；只应用可信的 `.ico`。插件不会重新签名。应用时采用“复制候选程序 → rcedit → 校验 → 把当前程序改名让位 → 放入候选”的方式，不直接写入正在运行的 exe；失败会尽量回滚资源和程序。残留的 `*.icon-old-*` 是旧映像/额外恢复副本，完全退出 DSH 后可手动删除。
- **仅 Windows x64**。非 Windows、x86/ARM 程序会明确报错；公共服务器的桌面/开始菜单快捷方式或受保护安装目录可能需要管理员权限，失败会以警告显示；不处理任务栏固定项或其他位置的快捷方式。
- **更新注意**：DSH 更新可能覆盖程序或资源，需要时重新应用。备份按可执行文件路径绑定，不按 DSH 版本升级；如果 DSH 已更新，恢复默认会用首次应用前备份的旧 exe 还原，可能等于回退版本，请谨慎使用。
- **测试**：自动化测试全部在临时目录中，用系统小型 x64 可执行文件的临时副本、真实 rcedit、真实 PowerShell 快捷方式/图标工具和合成 ICO/PNG 验证应用、重复应用、恢复、无关快捷方式不变、失败回滚和损坏备份拒绝等；没有对真实运行中的 DSH 或真实桌面/开始菜单做修改。图形页面上的真实上传与重启流程需由安装者在实际 profile 中验证。

更多细节（接口、保存结构、恢复方式、限制）见上方英文正文。
