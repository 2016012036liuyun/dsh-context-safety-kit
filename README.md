# DSH Context Safety Kit

Two independent DeepSeek Harness (DSH) plugins for protecting the data behind a long-running assistant:

| Package | Category | What it does |
|---|---|---|
| [`dsh-snapshot-history`](packages/dsh-snapshot-history) | dev | A Snapshot history page in DSH: browse full-data snapshots, inspect the conversations inside them, create a named snapshot, and restore one with a typed confirmation. Also ships a standalone Windows snapshot manager. |
| [`dsh-context-archive`](packages/dsh-context-archive) | memory | Incrementally archives a session's complete uncompressed event history on disk. It syncs after completed turns and freezes a pre-compaction checkpoint when `compaction/start` is written. |

Both packages are Windows-oriented and have no third-party runtime dependencies. Each has its own `package.json`, `dsh.bundle` manifest, README, license-compatible MIT terms and manual tests. They are independently installable from their subdirectories inside this repository.

## Why these exist

DSH compaction replaces older model-visible history with a summary. The raw session log still exists, but it is easy to lose track of where the detailed context went, and a broken desktop app is a bad time to discover that the only rollback entry is inside that app. These plugins keep the original detail readable separately:

- **Snapshot history** gives a human-friendly view of complete DSH data snapshots and a safe restore flow (with an automatic pre-restore backup and a standalone fallback window that works when DSH is down).
- **Context archive** mirrors the raw event stream into layered files: a short live summary, a per-turn index, readable visible dialogue, and the exact raw events.

## Safety notes

- Snapshots and context archives are local copies of private conversations and may contain credentials or tokens from your DSH profile. Do not upload or share them.
- Restoring a snapshot replaces the whole DSH home and rolls back every conversation, setting and usage record recorded after that snapshot. A fresh `pre-restore` snapshot is made first. Read and confirm the warnings in the UI.
- The context archive plugin never triggers compaction and never edits session content. It only reads session events through DSH's Host API and writes archive files. Archives may contain full tool outputs and reasoning; choose their location carefully.
- These plugins have no relationship with DeepSeek. Use at your own risk; back up important data independently.

## License

MIT — see [LICENSE](LICENSE).
