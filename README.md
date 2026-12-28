# DSH 上下文安全工具包

这是两个互相独立的 DeepSeek Harness（DSH）插件。一个负责**能给 DSH 数据拍快照并在需要时回滚**，另一个负责**把会话的完整原始上下文持续归档下来，压缩以后仍有原文可查**。

| 子包 | 作用 | 适合谁 |
| --- | --- | --- |
| [`packages/dsh-snapshot-history`](packages/dsh-snapshot-history) | DSH 里的“快照历史”页面：查看各份本地整库快照、展开快照内保存的会话、创建快照、确认后回滚。 | 准备改配置、换模型、装插件，或者怕把 DSH 改坏，想留一个可以整体退回去的点。 |
| [`packages/dsh-context-archive`](packages/dsh-context-archive) | Host 端自动上下文归档：每轮结束增量同步完整原始事件，并在每次压缩开始时先冻结一份压缩前原文。 | 长会话经过上下文压缩后，还想保留和回查压缩前细节的人。 |

两个子包各自有独立的 `package.json`、`dsh.bundle` 清单、README、MIT 许可和测试，可以分别安装；它们都不需要任何第三方运行依赖。

## 一、`dsh-snapshot-history`：快照历史与回滚

在 DSH 左侧栏加入常驻的 **“快照历史”** 页面，直接管理本地整库快照：

- 按时间线列出快照，显示备注名、创建时间、大小、会话数量，以及自动回滚备份等类型。
- 展开一份快照，可以查看它保存了哪些会话标题和最后活动时间，不再只靠难认的快照名。
- **创建快照**：可以留空或填一条中文备注名，创建时不需要关闭 DSH；新快照默认保存整个 DSH home。
- **回滚**：输入 `ROLLBACK` 并明确确认后才会开始。回滚前会自动再保存一份 `pre-restore` 快照，所以仍可再回退到回滚前的状态。
- 快照脚本 `bin/snapshot.ps1`、回滚启动脚本、界面和 Host 路由都一起打包；默认快照目录是当前用户目录下的 `.dsh-snapshots`。

**注意：仅支持 Windows。** 回滚会用所选快照替换整个 DSH 数据目录（会话、设置、插件、用量记录都会回退到当时），并关闭、重开 DSH。快照里可能包含聊天记录、凭据和 token，只能放本地妥善保存，不要上传或公开分享。完整参数、路径配置和安全限制见 [该子包的中文 README](packages/dsh-snapshot-history/README.zh-CN.md)。

## 二、`dsh-context-archive`：上下文增量归档

一个只运行在 DSH Host 端的插件。它通过 DSH 正常的会话事件读取内容，在自己的归档目录里维护一份本地、可读、保留原文的上下文副本：

- **每轮结束**（`turn/end`）：把该会话最新的事件快照同步进本地档案。
- **每次压缩开始**（`compaction/start`）：立刻抓取压缩前的事件快照，并额外保存一份 `checkpoints/pre-compaction-<seq>.jsonl.zstd`，那是总结和替换事件出现之前的原始上下文。
- **压缩结束**（`compaction/end`）：再同步一次，记录压缩后的状态。
- 每份档案包含：未压缩原始事件（明文/zstd）、逐轮索引、可读的可见对话全文、最近变化摘要、每次同步的状态和文件哈希。

它**不会主动触发压缩，不会修改会话内容，也不会往模型上下文里注入东西**。默认归档目录是当前用户目录下的 `.dsh-context-archives`，可用 `DSH_CONTEXT_ARCHIVE_ROOT` 改位置，用 `DSH_CONTEXT_ARCHIVE_SESSIONS` 只归档指定会话；不设置时自动归档活跃会话。原文可能包含完整对话、工具输出、推理内容和敏感信息，请把这个目录也当作隐私数据保管。完整说明、归档文件布局和测试见 [该子包的 README](packages/dsh-context-archive/README.md)。

## 两者怎么配合

DSH 的上下文压缩只是让模型眼前看到更短的摘要，原始事件仍留在日志里。`dsh-context-archive` 把原始上下文持续抄成层层可读的文件，供事后检索；`dsh-snapshot-history` 则是在改动 DSH 本身之前拍下整库快照，一旦改坏了，可以连人带配置整体回滚。它们解决的问题不同，可以只装其中一个，也可以同时使用。

## 开发与测试

```powershell
cd packages/dsh-snapshot-history
npm test

cd ../dsh-context-archive
node --test test/archive.test.js
```

- 快照回滚包：仅支持 Windows（Windows PowerShell 5.1、`robocopy.exe`、CIM 进程信息），要求在 `^0.3.0-rc.5` 的 DSH 上使用。
- 上下文归档包：要求 DSH `^0.3.0-rc.5`，运行环境需支持内置 zstd 的 Node（`>=22.15.0`）；无第三方依赖、无构建步骤、无网络请求。
- 两者都只做本地文件操作，没有遥测。

## 许可与声明

MIT，见 [LICENSE](LICENSE)。本项目与 DeepSeek 官方无关，使用前请自行备份重要数据并阅读各子包的安全说明。
