# dsh-context-archive

An optional, Host-only DeepSeek Harness (DSH) bundle that keeps a local,
readable archive of each live Session's event history. It syncs after completed
turns and around compaction, and freezes the raw events at the
`compaction/start` boundary as a pre-compaction checkpoint.

The package is generic: it ships no Session ID, machine path, personal summary,
or model integration. The plugin is optional to install, but once it is enabled
and its Host is running it **writes archive files automatically** for every
eligible live Session. There is no per-Session confirmation dialog.

## What it records

The archive is a local copy of conversation material, not a redacted report.
Raw event records can contain user and assistant text, system and developer
messages, tool names, tool arguments and results, reasoning/thinking content,
and any secrets or credentials that appeared in the Session. Treat the entire
archive directory as sensitive. The package adds no encryption, access control,
upload, or retention policy.

The plugin never triggers compaction, never edits Session content, and never
adds anything to the model's context. Its writes go only to its archive root,
outside DSH's own Session storage by default. `raw/session.v4.jsonl` is rebuilt
from `Session.readEvents` snapshots; it is not a byte-for-byte copy of DSH's
private physical log encoding. The physical header preserves Session metadata
such as its ID, creation time, and any optional working directory, parent,
origin, delegation depth, or agent preset.

## Requirements and installation

- DSH `^0.3.0-rc.5 || ^0.4.0-rc.1` (`engines.dsh`). The internal compatibility build targets 0.3.0-rc.5 and 0.4.0-rc.1; other versions remain untested.
- A Node runtime with built-in zstd support in `node:zlib`
  (`zstdCompressSync` / `zstdDecompressSync`); `engines.node` is `>=22.15.0`.
  The tests were run with Node v26.15.1; both target DSH desktop builds bundle Node 24.22.3.
- No third-party runtime dependencies, build step, native addon, external
  process, network request, or model call.

This package lives in the
[`dsh-context-safety-kit` monorepo](https://github.com/2016012036liuyun/dsh-context-safety-kit)
under `packages/dsh-context-archive`. From a checkout, add that subdirectory as
a local bundle through DSH's **Plugins → Add plugin** flow. Installing or
enabling it makes it an active Host plugin; enable it only if automatic local
writes are acceptable. The package has not been published to a registry by this
repository setup.

## Behavior

The plugin subscribes to `ctx.on('session/event', (session, event) => ...)` and
handles any eligible live Session that produces a relevant event.

| Occasion | What the plugin does |
|---|---|
| `turn/end` | Queues a sync of the Session's current event history. |
| `compaction/start` | **Immediately**, inside the event callback, calls `session.readEvents(0, session.seq)` to capture the half-open event range. The captured range is queued for a normal archive sync and a frozen `checkpoints/pre-compaction-<seq>.jsonl.zstd` file. Summary or replacement events appended after the callback are not in that captured range. |
| `compaction/end` | Queues another sync so the raw archive and readable views include the post-compaction state. |
| Plugin activation | If `ctx.sessions.list` exists, calls it and queues one catch-up sync for each loaded Session. If the API is missing or returns a non-array, it logs a warning and continues to work from future events. |

Callbacks capture and enqueue; they do not await disk writes. Each Session has
its own FIFO queue and archive directory. A slow or failed Session therefore
does not block another Session's queue. The writer itself uses synchronous
filesystem calls when a queued snapshot is processed, so very large archives
can still occupy the Host's JavaScript thread during those writes.

On plugin unload, the plugin marks itself disposed, drops pending queued work,
and stops before writing any snapshot that resolves later. A synchronous write
already in progress cannot be interrupted by JavaScript cleanup. Errors are
reported through `ctx.logger.warn` (best effort) and recorded as a failed sync
where possible. A failing event, snapshot, or archive write does not throw into
the DSH event dispatcher.

## Configuration

There is no Config schema and no stored profile configuration. Two environment
variables are read once when the plugin is applied. Set them in the environment
that launches DSH, then reload/re-enable the plugin if you change them.

| Variable | Unset or blank | Set |
|---|---|---|
| `DSH_CONTEXT_ARCHIVE_ROOT` | `path.join(os.homedir(), '.dsh-context-archives')` | A non-blank path, trimmed and resolved against the Host process's working directory. An absolute path is recommended. Keep it outside `DSH_HOME` and outside DSH's own Session directories. |
| `DSH_CONTEXT_ARCHIVE_SESSIONS` | Archive every eligible Session that supplies an event (and every loaded Session found at activation). | Comma-separated exact Session IDs. Surrounding whitespace and empty entries are ignored. Only listed IDs are snapshotted or written. A non-blank value with no IDs, such as `,`, selects none. |

The default archive root is a dedicated directory under the user's home, not
inside the usual DSH home. An explicit override is the user's choice; the
plugin does not attempt to relocate or police it. Session IDs are never
interpolated directly as path segments. `sessionDirName(id)` uses a readable
ASCII prefix of up to 48 characters plus a hyphen and the first 24 hex digits
of SHA-256 over the original UTF-8 ID. This gives each Session its own safe,
deterministic directory even when IDs contain path separators or sanitize to
the same prefix. For example:

```text
<archive-root>/
  session-example-a-<24 hex digits>/
  session-example-b-<24 hex digits>/
```

PowerShell example, using synthetic IDs:

```powershell
$env:DSH_CONTEXT_ARCHIVE_ROOT = Join-Path $HOME 'my-dsh-archives'
$env:DSH_CONTEXT_ARCHIVE_SESSIONS = 'session-example-a,session-example-b'
```

Most users need neither variable and get automatic archiving with the default
root.

## Archive layout

Every Session directory can be created from scratch by its first successful
sync, including an empty header-only snapshot. A typical complete archive with
at least one observed compaction contains:

```text
<archive-root>/<session-directory>/
  raw/
    session.v4.jsonl
    session.v4.jsonl.zstd
  checkpoints/
    pre-compaction-<seq>.jsonl.zstd
  turns.jsonl
  INDEX.md
  dialogue.md
  LIVE.md
  SUMMARY.md
  README.md
  SYNC-LOG.jsonl
  SYNC-STATUS.json
  MANIFEST.json
```

| Path | Contents and update behavior |
|---|---|
| `raw/session.v4.jsonl` | First line: physical header `{ "type": "session", "version": 4, ... }`. Following lines: one JSON record per original Session event. Plain UTF-8, newly built on each sync from the full captured snapshot. For a contiguous log beginning at seq 0, an event with `seq=N` is on line N+2. |
| `raw/session.v4.jsonl.zstd` | zstd-compressed copy of the current raw JSONL. The test suite checks round-trip decompression with Node's `zstdDecompressSync`. |
| `turns.jsonl` | One machine-readable row per `turn/start` in the snapshot. Rows hold turn number, start/end epoch and local time, seq start/end, status, event count, direct user messages, visible assistant texts, tool names, and short user/assistant previews. |
| `INDEX.md` | Auto-generated per-turn index: time, seq range, status, previews, and tools. Links to anchors in `dialogue.md`. |
| `dialogue.md` | Auto-generated readable view containing direct user message text and visible assistant text parts. It omits reasoning, tool arguments/results, and system/developer messages; those remain in raw. |
| `LIVE.md` | Auto-generated navigation layer rewritten on every successful sync: last sync and trigger, coverage, up to the latest 10 turn previews, and summary of checkpoint captures. |
| `SUMMARY.md` | A generic orientation template created on the first sync. It is **not** a generated semantic conversation summary and contains no fabricated private summary. If it already exists, later syncs preserve it, including any notes you add. |
| `README.md` | Archive-local guide regenerated on every sync. This package-level README is a different file. |
| `SYNC-LOG.jsonl` | Append-only attempt log. Success entries have `ok: true`; failures have `ok: false` and an error. They include reason, event/turn counts, and timing where available. |
| `SYNC-STATUS.json` | Most recent attempt. A success includes `ok`, `sessionId`, runtime `archiveDir`, coverage, trigger, and timing. A failure replaces it with `ok: false`, the reason, and error details; it does not masquerade as a successful sync. |
| `MANIFEST.json` | Archive format, Session ID, initial and current coverage, successful `syncCount`, last trigger, checkpoint metadata, per-file descriptions, and integrity hashes for every other file as of the last completed sync. `MANIFEST.json` cannot hash itself, so it is the only file excluded from that list. A later failed attempt can append to the sync log or replace the status without refreshing these hashes. |
| `checkpoints/pre-compaction-<seq>.jsonl.zstd` | zstd of the raw JSONL captured at an observed `compaction/start` whose event sequence is `<seq>`. An existing checkpoint file is never overwritten or relabeled; a metadata mismatch causes a warned sync failure rather than a replacement. |

`raw/session.v4.jsonl.zstd` is a single compressed copy of the whole raw text
for convenience, not DSH's own multi-frame storage format. The archive also
stores absolute runtime paths in `SYNC-STATUS.json`; moving the directory does
not rewrite old status entries. All automatically generated views reflect the
snapshot of their last successful sync, not uncommitted in-memory changes made
after it.

### Pre-compaction checkpoints

The critical ordering is:

1. DSH publishes a `compaction/start` event.
2. The event callback calls `session.readEvents(0, session.seq)` synchronously.
   The returned snapshot covers the half-open range captured at that moment and
   stays immutable after later appends.
3. The callback returns. Only its Promise and metadata are queued.
4. When that task runs, the writer stores the snapshot's JSONL in raw and
   compresses it into `checkpoints/pre-compaction-<trigger.seq>.jsonl.zstd`.
   The capture metadata records its start sequence, compaction ID when present,
   event count, turn count, last event sequence, byte length, and SHA-256.

Later `compaction/end` or `turn/end` syncs can grow raw and rewrite every
derived view, but existing checkpoint bytes and their manifest hash stay
unchanged. A checkpoint is only possible when the plugin actually observes the
start boundary; installing it after compaction cannot reconstruct a past
pre-compaction snapshot retroactively.

## Failure behavior and limitations

- Only live Sessions that are loaded when the plugin activates or that emit
  events while it is active are reached. Sessions that stay unopened, or run
  while the plugin is disabled, are not archived by this plugin. DSH's own raw
  logs are independent.
- Archive syncing occurs on the hooks listed above; there is no timer or
  continuous tailer. Opening a Session may still produce an activation
  catch-up, and a later hook includes any earlier events still exposed by
  `readEvents`.
- Each successful sync rebuilds all raw and derived files from the complete
  snapshot. Time, memory, compressed size, and disk writes grow with history
  length. No pruning, compression-level tuning, or partial/incremental append
  is implemented.
- The package targets DSH's v4 logical Session format and is validated on DSH 0.3.0-rc.5 and 0.4.0-rc.1. It does
  not migrate other DSH formats or write DSH's own zstd generation files.
- The generated `SUMMARY.md` is deliberately a generic note. The plugin makes
  no model calls and does not produce semantic summaries. `INDEX.md` and
  `LIVE.md` are rule-based indexing/preview views only.
- There is no encryption, redaction, secure deletion, locking against other
  archive consumers, or backup/snapshot integration. Protect, back up, and
  delete the archive root as appropriate for your own data policy.
- `SYNC-LOG.jsonl` failures are best effort. If the archive location itself is
  unwritable, logging may also fail; the Host logger warning is still attempted.
- File writes are not one transaction. A failure partway through a sync can
  leave some raw or derived files newer than the last manifest coverage; the
  failed `SYNC-STATUS.json` is the authoritative marker of that attempt.

## Tests

Run from this package directory with Node 22.15 or newer:

```sh
node --test test/archive.test.js
# or: npm test
```

The suite imports the package directly, creates its own temporary archive
roots, and removes them in cleanup. It uses only synthetic event arrays, fake
Session objects, and deferred snapshot promises; it never opens a real Session,
touches a user's archive, triggers compaction, installs the bundle, or reloads
a DSH profile. Coverage includes:

- first sync creating every base file with raw/zstd round-trip, row extraction,
  generic summary, status/log entries, and integrity hashes;
- a second sync replacing raw and derived views while retaining initial
  coverage and manual `SUMMARY.md` edits;
- a `compaction/start` snapshot captured before synthetic post-start summary
  events, with its checkpoint remaining byte-for-byte unchanged through later
  summary and turn syncs;
- distinct archive directories for multiple Sessions, activation catch-up, and
  no cross-Session content;
- environment root override and Session allowlist filtering;
- missing `ctx.sessions.list()` fallback, rejected-snapshot warning/status, and
  successful recovery on a later event;
- unload clearing pending queued work.

These are synthetic tests. A real profile installation and a real DSH
compaction were intentionally not part of this test run, so live Host display,
end-to-end DSH compaction timing, and behavior across future DSH releases remain
unverified here.

## License

[MIT](LICENSE).

## 中文说明（简要）

`dsh-context-archive` 是可选的 DSH Host 插件；启用后会自动为合格的活动会话写盘。
默认根目录是 `~/.dsh-context-archives`（`os.homedir()` 下独立的
`.dsh-context-archives`），可用 `DSH_CONTEXT_ARCHIVE_ROOT` 覆盖，用
`DSH_CONTEXT_ARCHIVE_SESSIONS`（逗号分隔的精确会话 ID）限制范围。没有写死会话 ID
或机器路径，每个会话使用独立安全目录。

归档是本地的隐私原文副本，不是脱敏摘要：`raw/` 包含工具调用及返回、系统信息、
思考等原始事件；`raw/` 明文与 zstd 副本均未加密。`INDEX.md`、`dialogue.md`、
`LIVE.md` 和 `turns.jsonl` 是自动生成的索引或预览；`SUMMARY.md` 只是首次同步生成的
通用说明模板，不伪造语义摘要，已有内容以后不会被覆盖。插件不会触发压缩、修改会话
或向模型注入内容，但启用后会自动写文件。

每轮结束及压缩结束时排队同步；收到 `compaction/start` 时在事件回调边界立即调用
`session.readEvents(0, session.seq)` 捕获快照，再排队写入，并把捕获到的压缩前原始
事件保存为 `checkpoints/pre-compaction-<seq>.jsonl.zstd`。后续摘要不会改变已保存的
检查点。同一会话的写任务按顺序执行，插件卸载时清理待处理队列。

限制：只覆盖插件活动期间已加载或产生事件的会话；不提供加密、脱敏、自动语义总结、
保留策略或系统快照；每次成功同步都会按完整快照重建文件，历史很大时写入与磁盘占用
会随之增长。插件不会主动调用模型。详细行为、环境变量语义及测试范围见以上英文各节。
