window.__ModuleLoader__.load({
  id: 'dsh-icon-theme',
  factory(require) {
    const React = require('react')
    const { useCallback, useEffect, useRef, useState } = React
    const h = React.createElement

    const PACKAGE_NAME = 'dsh-icon-theme'
    const PANEL_ID = PACKAGE_NAME
    const NS = PACKAGE_NAME
    const API_BASE = '/dsh-plugin/dsh-icon-theme'
    const MAX_ICO_BYTES = 1024 * 1024
    const STATUS_TIMEOUT_MS = 20000
    const MUTATION_TIMEOUT_MS = 180000

    const zh = {
      panel: '图标主题',
      title: '图标主题',
      subtitle: '一个 .ico，让 DSH 换上新面孔。',
      back: '返回会话',
      refresh: '刷新',
      refreshBusy: '刷新中…',
      loading: '正在读取图标状态…',
      loadFailedTitle: '无法读取图标状态',
      loadFailedBody: '请确认 DSH 仍在运行，然后重试。',
      retry: '重试',
      unavailableTitle: '当前环境无法使用图标主题',
      reasonPlatform: '仅 Windows 桌面版 DSH 支持图标主题。',
      reasonArch: '仅支持 Windows x64 桌面版；当前 DSH 程序不是 x64 构建。',
      reasonInstallation: '找到了 DSH，但程序或同级的 resources 文件夹缺失、无效。',
      reasonTools: '缺少插件自带的图标工具或 Windows PowerShell，请重新安装插件。',
      statusTitle: '当前状态',
      statusCustom: '自定义图标生效中',
      statusDefault: '使用默认图标',
      statusUnavailableBadge: '不可用',
      fileName: '原始文件名',
      dimensions: '尺寸',
      fileSize: '文件大小',
      appliedAt: '应用时间',
      exeLabel: 'DSH 程序',
      noCustomIcon: '还没有应用自定义图标。',
      backupLabel: '默认图标备份',
      backupReady: '备份就绪',
      backupReadyDetail: '已保存 {count} 个快捷方式',
      backupMissing: '尚未备份',
      backupMissingDetail: '首次应用时会自动备份，之后可随时恢复默认图标。',
      backupDamaged: '备份不可用',
      restartTitle: '重启 DSH 后生效',
      restartBody: '请完全退出 DSH（包括托盘图标），再重新打开。窗口、任务栏、Alt-Tab、托盘、对话框和快捷方式会在启动时重新加载图标。',
      chooseTitle: '选择图标',
      chooseLead: '选一个 .ico，用于程序、资源和 DSH 快捷方式。',
      pickerTitle: '尚未选择图标',
      pickerHint: '单个 .ico，最大 1 MiB。建议包含 256 × 256 图像，显示更清晰。',
      chooseFile: '选择 .ico 文件',
      changeFile: '更换文件',
      clearSelection: '移除所选文件',
      readingFile: '正在读取文件…',
      previewAlt: '所选图标预览',
      previewUnavailable: '浏览器无法预览这个图标，但仍可正常应用。',
      applyAction: '应用图标',
      applying: '正在应用图标…',
      applyWaitHint: '应用会复制文件并更新快捷方式，可能需要几秒。完成前请保持 DSH 打开。',
      applySuccess: '图标已应用。请完全退出并重新打开 DSH，以看到新图标。',
      applySuccessWithWarnings: '图标已应用，但有以下事项需要留意：',
      restoreTitle: '恢复默认图标',
      restoreHint: '使用首次应用前的备份，恢复程序、资源和相关快捷方式。',
      restoreAction: '恢复默认图标',
      restoreDisabledUnavailable: '当前环境不可用。',
      restoreDisabledNoBackup: '先应用一次图标，之后才能恢复默认。',
      restoreDisabledDamaged: '备份不完整，暂时无法恢复。',
      restoring: '正在恢复默认图标…',
      restoreConfirmTitle: '恢复默认图标？',
      restoreConfirmBody: '将用首次应用前的备份替换 DSH 程序、resources\\tray.ico 和 resources\\icon.png，并还原相关快捷方式的图标。当前自定义图标会被移除。',
      restoreConfirmRestart: '恢复后请完全退出并重新打开 DSH。聊天数据不会受影响。',
      restoreConfirmAction: '确认恢复',
      cancel: '取消',
      close: '关闭',
      restoreSuccess: '已恢复默认图标。请完全退出并重新打开 DSH 以看到恢复后的图标。',
      restoreSuccessWithWarnings: '程序与资源已恢复，但以下快捷方式需要留意：',
      notesTitle: '应用前请了解',
      noteWindows: '仅支持 Windows x64 桌面版；不支持 macOS、Linux、ARM 或 32 位版本。',
      noteRestart: '应用和恢复只修改磁盘文件。请完全退出并重新打开 DSH，让窗口、任务栏、托盘、对话框和快捷方式重新加载图标。',
      noteSignature: '这会修改 DSH 程序文件，原数字签名会失效。请只使用你信任的 .ico 文件。',
      noteAffected: '会替换程序图标（窗口、Alt-Tab、任务栏）、resources\\tray.ico、resources\\icon.png，以及桌面和开始菜单中启动当前 DSH 的快捷方式。',
      noteData: '图标与聊天数据无关；不会修改聊天记录、会话数据或账号文件。',
      noteBackup: '首次应用会把原程序、两个资源图标和相关快捷方式备份到本机用户目录；恢复默认不依赖网络。',
      noteUpdates: 'DSH 更新后可能还原程序或资源图标；需要时重新应用即可，首次备份会保留。',
      warningsTitle: '需要留意',
      errorRefresh: '刷新状态失败，仍在显示上次读取的内容。',
      errorPlatform: '仅 Windows 桌面版 DSH 支持此功能。',
      errorArch: '仅支持 Windows x64 桌面版。',
      errorInstallation: 'DSH 安装缺失或无效。',
      errorResources: 'DSH 程序同级的 resources 文件夹缺失或无效。',
      errorTools: '缺少插件自带的图标工具或 Windows PowerShell。',
      errorInvalidFile: '请选择不含路径的 .ico 文件名。',
      errorTooLarge: '图标超过 1 MiB 限制。',
      errorInvalidIco: '这不是有效的 .ico 文件，或其中没有可解析的图像。',
      errorConversion: '无法把图标转换为 256 × 256 PNG。',
      errorBackupMissing: '还没有首次应用备份。请先应用一次图标。',
      errorBackupInvalid: '本机备份不完整或已被改动，无法安全恢复。',
      errorBackupMismatch: '这份备份属于另一个 DSH 安装。',
      errorBackupStale: '当前 DSH 程序已更新，旧备份属于之前的版本。为避免把程序降级，已禁止用它恢复；请重新应用图标以建立新备份。',
      errorBackupCreate: '无法创建首次应用备份，因此没有修改任何文件。',
      errorApply: '无法应用图标。请确认 DSH 对安装目录有写入权限后重试。',
      errorShortcut: '无法读取或更新 Windows 快捷方式。',
      errorForbidden: '当前页面没有修改 DSH 图标的权限。',
      errorTimeout: '操作超时。请先刷新状态，再重试。',
      errorNetwork: '无法连接 DSH。请确认它仍在运行，然后重试。',
      errorGeneric: '出了点问题，请重试。',
      errorFileExtension: '请选择扩展名为 .ico 的文件。',
      errorFileSize: '图标文件不能超过 1 MiB。',
      errorFileEmpty: '所选文件为空。',
      errorFileRead: '无法读取所选文件，请重新选择。',
      errorRestore: '恢复默认图标失败；备份仍然保留。',
      errorManifest: '备份清单写入失败。请尝试恢复默认图标或检查插件数据目录。',
      technicalDetails: '技术详情',
    }

    const en = {
      panel: 'Icon theme',
      title: 'Icon theme',
      subtitle: 'One .ico, a fresh face for DSH.',
      back: 'Back to conversation',
      refresh: 'Refresh',
      refreshBusy: 'Refreshing…',
      loading: 'Reading icon status…',
      loadFailedTitle: 'Couldn’t read the icon status',
      loadFailedBody: 'Make sure DSH is still running, then try again.',
      retry: 'Try again',
      unavailableTitle: 'Icon theme isn’t available in this environment',
      reasonPlatform: 'Icon theme works only in the Windows desktop version of DSH.',
      reasonArch: 'Only the Windows x64 desktop build is supported. This DSH executable isn’t x64.',
      reasonInstallation: 'DSH was found, but its executable or the resources folder beside it is missing or invalid.',
      reasonTools: 'The bundled icon tools or Windows PowerShell are missing. Reinstall the plugin package.',
      statusTitle: 'Current status',
      statusCustom: 'Custom icon active',
      statusDefault: 'Default icon',
      statusUnavailableBadge: 'Unavailable',
      fileName: 'Original file name',
      dimensions: 'Dimensions',
      fileSize: 'File size',
      appliedAt: 'Applied',
      exeLabel: 'DSH executable',
      noCustomIcon: 'No custom icon has been applied yet.',
      backupLabel: 'Default icon backup',
      backupReady: 'Backup ready',
      backupReadyDetail: '{count} shortcuts saved',
      backupMissing: 'No backup yet',
      backupMissingDetail: 'The first apply saves a backup automatically, so you can restore the defaults later.',
      backupDamaged: 'Backup unavailable',
      restartTitle: 'Restart DSH to see the change',
      restartBody: 'Quit DSH completely, including its tray icon, then open it again. The window, taskbar, Alt-Tab, tray, dialogs, and shortcuts reload their icons on launch.',
      chooseTitle: 'Choose an icon',
      chooseLead: 'Pick one .ico file for the program, resources, and DSH shortcuts.',
      pickerTitle: 'No icon selected',
      pickerHint: 'A single .ico up to 1 MiB. For best results, include a 256 × 256 image.',
      chooseFile: 'Choose .ico file',
      changeFile: 'Change file',
      clearSelection: 'Remove selected file',
      readingFile: 'Reading the file…',
      previewAlt: 'Preview of the selected icon',
      previewUnavailable: 'This browser can’t preview the icon, but it can still be applied.',
      applyAction: 'Apply icon',
      applying: 'Applying icon…',
      applyWaitHint: 'Applying copies files and updates shortcuts, which can take a few seconds. Keep DSH open until it finishes.',
      applySuccess: 'Icon applied. Quit and reopen DSH completely to see the new icons.',
      applySuccessWithWarnings: 'The icons were applied, with a few things to check:',
      restoreTitle: 'Restore default icons',
      restoreHint: 'Uses the backup saved before the first apply to restore the program, resources, and related shortcuts.',
      restoreAction: 'Restore default icons',
      restoreDisabledUnavailable: 'Not available in this environment.',
      restoreDisabledNoBackup: 'Apply an icon once before restoring the defaults.',
      restoreDisabledDamaged: 'The backup is incomplete, so it can’t be restored right now.',
      restoring: 'Restoring defaults…',
      restoreConfirmTitle: 'Restore default icons?',
      restoreConfirmBody: 'The backup from before the first apply will replace the DSH executable, resources\\tray.ico, and resources\\icon.png, and restore the icons of related shortcuts. The current custom icon will be removed.',
      restoreConfirmRestart: 'Quit and reopen DSH completely afterward. Chat data is not affected.',
      restoreConfirmAction: 'Restore defaults',
      cancel: 'Cancel',
      close: 'Close',
      restoreSuccess: 'Default icons restored. Quit and reopen DSH completely to see them.',
      restoreSuccessWithWarnings: 'The program and resources were restored, with a few shortcut items to check:',
      notesTitle: 'Before you apply',
      noteWindows: 'Windows x64 desktop only; macOS, Linux, ARM, and 32-bit builds aren’t supported.',
      noteRestart: 'Applying or restoring changes files on disk. Quit DSH completely and reopen it so windows, taskbar, tray, dialogs, and shortcuts reload their icons.',
      noteSignature: 'The DSH executable is modified, so its original digital signature becomes invalid. Use only an .ico you trust.',
      noteAffected: 'Replaces the program icon (window, Alt-Tab, taskbar), resources\\tray.ico, resources\\icon.png, and shortcuts on the desktop or Start menu that launch this DSH.',
      noteData: 'Icons are unrelated to conversations. Chat history, session data, and account files are not touched.',
      noteBackup: 'The first apply backs up the original executable, both resources, and matching shortcuts in your local user folder. Restore works offline.',
      noteUpdates: 'A DSH update may restore the original program or resources. Apply again if needed; the first backup is kept.',
      warningsTitle: 'Worth checking',
      errorRefresh: 'Couldn’t refresh the status. Showing the last loaded values.',
      errorPlatform: 'This feature is only available in the Windows desktop version of DSH.',
      errorArch: 'Only the Windows x64 desktop build is supported.',
      errorInstallation: 'The DSH installation is missing or invalid.',
      errorResources: 'The resources folder beside the DSH executable is missing or invalid.',
      errorTools: 'The bundled icon tools or Windows PowerShell are missing.',
      errorInvalidFile: 'Choose a plain .ico file name without folders.',
      errorTooLarge: 'The icon exceeds the 1 MiB size limit.',
      errorInvalidIco: 'This isn’t a valid .ico file, or it has no readable image.',
      errorConversion: 'The icon couldn’t be converted to a 256 × 256 PNG.',
      errorBackupMissing: 'No first-apply backup exists yet. Apply an icon at least once first.',
      errorBackupInvalid: 'The local backup is incomplete or was modified. It cannot be restored safely.',
      errorBackupMismatch: 'This backup belongs to a different DSH installation.',
      errorBackupStale: 'The saved backup belongs to a previous DSH build. Restore is disabled to prevent downgrading the program; apply the icon again to create a fresh backup.',
      errorBackupCreate: 'The first-apply backup couldn’t be created, so nothing was changed.',
      errorApply: 'The icon couldn’t be applied. Check that DSH can write to its install folder, then try again.',
      errorShortcut: 'Windows shortcuts couldn’t be read or updated.',
      errorForbidden: 'This page isn’t allowed to change DSH icons.',
      errorTimeout: 'The operation timed out. Refresh the status before trying again.',
      errorNetwork: 'Couldn’t reach DSH. Make sure it is still running, then try again.',
      errorGeneric: 'Something went wrong. Please try again.',
      errorFileExtension: 'Choose a file ending in .ico.',
      errorFileSize: 'The icon must be 1 MiB or smaller.',
      errorFileEmpty: 'The selected file is empty.',
      errorFileRead: 'The selected file couldn’t be read. Try choosing it again.',
      errorRestore: 'The default icons couldn’t be restored. The backup is still kept.',
      errorManifest: 'The backup manifest couldn’t be written. Try restoring the defaults or check the plugin data folder.',
      technicalDetails: 'Technical details',
    }

    const ERROR_KEYS = {
      'unsupported-platform': 'errorPlatform',
      'unsupported-architecture': 'errorArch',
      'installation-missing': 'errorInstallation',
      'installation-invalid': 'errorInstallation',
      'resources-missing': 'errorResources',
      'resources-invalid': 'errorResources',
      'rcedit-missing': 'errorTools',
      'helper-missing': 'errorTools',
      'powershell-missing': 'errorTools',
      'invalid-filename': 'errorInvalidFile',
      'invalid-base64': 'errorInvalidFile',
      'invalid-ico': 'errorInvalidIco',
      'ico-too-large': 'errorTooLarge',
      'request-too-large': 'errorTooLarge',
      'icon-conversion-failed': 'errorConversion',
      'backup-missing': 'errorBackupMissing',
      'backup-invalid': 'errorBackupInvalid',
      'backup-target-mismatch': 'errorBackupMismatch',
      'backup-stale': 'errorBackupStale',
      'backup-create-failed': 'errorBackupCreate',
      'icon-patch-failed': 'errorApply',
      'icon-verification-failed': 'errorApply',
      'exe-replace-failed': 'errorApply',
      'exe-replace-rollback-failed': 'errorApply',
      'apply-failed': 'errorApply',
      'manifest-write-failed': 'errorManifest',
      'restore-failed': 'errorRestore',
      'shortcut-discovery-failed': 'errorShortcut',
      'forbidden': 'errorForbidden',
      timeout: 'errorTimeout',
      network: 'errorNetwork',
    }

    const REASON_KEYS = {
      'unsupported-platform': 'reasonPlatform',
      'unsupported-architecture': 'reasonArch',
      'installation-missing': 'reasonInstallation',
      'installation-invalid': 'reasonInstallation',
      'resources-missing': 'reasonInstallation',
      'resources-invalid': 'reasonInstallation',
      'rcedit-missing': 'reasonTools',
      'helper-missing': 'reasonTools',
      'powershell-missing': 'reasonTools',
    }

    const CSS = `
.dsh-icon-theme-root {
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  overflow: auto;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-base);
  font-size: 14px;
  line-height: 1.6;
  scrollbar-gutter: stable;
}
.dsh-icon-theme-root *, .dsh-icon-theme-root *::before, .dsh-icon-theme-root *::after { box-sizing: border-box; }
.dsh-icon-theme-shell {
  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: calc(1000px + 2 * clamp(20px, 4vw, 48px));
  min-height: 100%;
  margin: 0 auto;
  padding: 0 clamp(20px, 4vw, 48px) 56px;
}
.dsh-icon-theme-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px 24px;
  padding-top: calc(28px + var(--dsh-frame-top-clearance, 0px));
  margin-bottom: 22px;
}
.dsh-icon-theme-identity { display: flex; align-items: flex-start; gap: 14px; min-width: 0; }
.dsh-icon-theme-mark {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 46px;
  height: 46px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 24%, transparent);
  border-radius: 13px;
  color: var(--dsw-alias-brand-primary);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 11%, transparent);
}
.dsh-icon-theme-heading h1 { margin: 0 0 3px; font-size: 22px; line-height: 30px; font-weight: 600; letter-spacing: 0; }
.dsh-icon-theme-subtitle { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 13px; line-height: 20px; overflow-wrap: anywhere; }
.dsh-icon-theme-heading-actions { display: flex; flex: none; flex-wrap: wrap; align-items: center; gap: 6px; }
.dsh-icon-theme-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 34px;
  padding: 0 13px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(127, 127, 127, 0.28));
  border-radius: 9px;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-layer-1);
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  line-height: 20px;
  white-space: nowrap;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease, opacity 0.15s ease;
}
.dsh-icon-theme-btn:hover:not(:disabled) {
  border-color: var(--dsw-alias-label-tertiary);
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 6%, var(--dsw-alias-bg-layer-1));
}
.dsh-icon-theme-btn:focus-visible, .dsh-icon-theme-notice-close:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: 2px;
}
.dsh-icon-theme-btn:disabled { opacity: 0.48; cursor: not-allowed; }
.dsh-icon-theme-btn--quiet { border-color: transparent; color: var(--dsw-alias-label-secondary); background: transparent; padding: 0 10px; }
.dsh-icon-theme-btn--quiet:hover:not(:disabled) { border-color: transparent; color: var(--dsw-alias-label-primary); }
.dsh-icon-theme-btn--primary {
  border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 58%, var(--dsw-alias-border-l2, rgba(127, 127, 127, 0.28)));
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 18%, var(--dsw-alias-bg-layer-1));
  font-weight: 600;
}
.dsh-icon-theme-btn--primary:hover:not(:disabled) {
  border-color: var(--dsw-alias-brand-primary);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 26%, var(--dsw-alias-bg-layer-1));
}
.dsh-icon-theme-btn--danger {
  border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 46%, var(--dsw-alias-border-l2, rgba(127, 127, 127, 0.28)));
  color: var(--dsw-alias-state-error-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 8%, var(--dsw-alias-bg-layer-1));
}
.dsh-icon-theme-btn--danger:hover:not(:disabled) {
  border-color: var(--dsw-alias-state-error-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 15%, var(--dsw-alias-bg-layer-1));
}
.dsh-icon-theme-btn--small { min-height: 30px; padding: 0 10px; font-size: 12px; }
.dsh-icon-theme-icon-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 30px;
  height: 30px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 8px;
  color: var(--dsw-alias-label-secondary);
  background: transparent;
  cursor: pointer;
}
.dsh-icon-theme-icon-btn:hover:not(:disabled) { color: var(--dsw-alias-label-primary); background: color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent); }
.dsh-icon-theme-icon-btn:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.dsh-icon-theme-icon-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.dsh-icon-theme-spinner {
  display: inline-block;
  flex: none;
  width: 14px;
  height: 14px;
  border: 2px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 24%, transparent);
  border-top-color: var(--dsw-alias-brand-primary);
  border-radius: 50%;
  animation: dsh-icon-theme-spin 0.8s linear infinite;
}
.dsh-icon-theme-btn .dsh-icon-theme-spinner { width: 13px; height: 13px; }
.dsh-icon-theme-btn--danger .dsh-icon-theme-spinner { border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 24%, transparent); border-top-color: var(--dsw-alias-state-error-primary); }
@keyframes dsh-icon-theme-spin { to { transform: rotate(360deg); } }
.dsh-icon-theme-notice {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  margin-bottom: 16px;
  padding: 11px 12px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(127, 127, 127, 0.28));
  border-radius: 12px;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-layer-1);
  font-size: 13px;
  line-height: 20px;
}
.dsh-icon-theme-notice--success {
  border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 38%, var(--dsw-alias-border-l2, rgba(127, 127, 127, 0.28)));
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 8%, var(--dsw-alias-bg-layer-1));
}
.dsh-icon-theme-notice--warning {
  border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 40%, var(--dsw-alias-border-l2, rgba(127, 127, 127, 0.28)));
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 8%, var(--dsw-alias-bg-layer-1));
}
.dsh-icon-theme-notice--error {
  border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 38%, var(--dsw-alias-border-l2, rgba(127, 127, 127, 0.28)));
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 8%, var(--dsw-alias-bg-layer-1));
}
.dsh-icon-theme-notice-icon { display: inline-flex; flex: none; margin-top: 1px; color: var(--dsw-alias-label-secondary); }
.dsh-icon-theme-notice--success .dsh-icon-theme-notice-icon { color: var(--dsw-alias-state-success-primary); }
.dsh-icon-theme-notice--warning .dsh-icon-theme-notice-icon { color: var(--dsw-alias-state-warn-primary); }
.dsh-icon-theme-notice--error .dsh-icon-theme-notice-icon { color: var(--dsw-alias-state-error-primary); }
.dsh-icon-theme-notice-copy { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.dsh-icon-theme-notice-title { display: block; font-weight: 600; }
.dsh-icon-theme-notice-list { margin: 6px 0 0; padding-left: 18px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 19px; }
.dsh-icon-theme-notice-list li + li { margin-top: 3px; }
.dsh-icon-theme-notice-details { margin-top: 6px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px; }
.dsh-icon-theme-notice-details summary { width: fit-content; cursor: pointer; }
.dsh-icon-theme-notice-details code { display: block; margin-top: 4px; padding: 8px 9px; border-radius: 8px; background: color-mix(in srgb, var(--dsw-alias-label-primary) 5%, transparent); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; line-height: 17px; white-space: pre-wrap; overflow-wrap: anywhere; }
.dsh-icon-theme-notice-close {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 26px;
  height: 26px;
  margin: -2px -2px 0 0;
  padding: 0;
  border: 0;
  border-radius: 7px;
  color: var(--dsw-alias-label-secondary);
  background: transparent;
  cursor: pointer;
}
.dsh-icon-theme-notice-close:hover { color: var(--dsw-alias-label-primary); background: color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent); }
.dsh-icon-theme-restart {
  display: flex;
  align-items: flex-start;
  gap: 11px;
  margin-bottom: 16px;
  padding: 12px 14px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary) 42%, var(--dsw-alias-border-l2, rgba(127, 127, 127, 0.28)));
  border-radius: 12px;
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 9%, var(--dsw-alias-bg-layer-1));
  font-size: 13px;
  line-height: 20px;
}
.dsh-icon-theme-restart-icon { display: inline-flex; flex: none; margin-top: 1px; color: var(--dsw-alias-state-warn-primary); }
.dsh-icon-theme-restart-copy { min-width: 0; }
.dsh-icon-theme-restart-copy strong { display: block; font-weight: 600; }
.dsh-icon-theme-restart-copy span { color: var(--dsw-alias-label-secondary); }
.dsh-icon-theme-grid { display: grid; grid-template-columns: minmax(0, 0.94fr) minmax(0, 1.06fr); align-items: start; gap: 16px; }
.dsh-icon-theme-card {
  min-width: 0;
  padding: 20px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(127, 127, 127, 0.28));
  border-radius: 16px;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-layer-1);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.03);
}
.dsh-icon-theme-card-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; margin-bottom: 14px; }
.dsh-icon-theme-card h2 { margin: 0; font-size: 15px; font-weight: 600; line-height: 23px; }
.dsh-icon-theme-card-lead { margin: 4px 0 0; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 19px; }
.dsh-icon-theme-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 9px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(127, 127, 127, 0.28));
  border-radius: 999px;
  color: var(--dsw-alias-label-secondary);
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 4%, transparent);
  font-size: 11px;
  font-weight: 500;
  line-height: 18px;
  white-space: nowrap;
}
.dsh-icon-theme-badge::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: var(--dsw-alias-label-tertiary); }
.dsh-icon-theme-badge--custom { border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 35%, transparent); color: var(--dsw-alias-state-success-primary); background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 8%, transparent); }
.dsh-icon-theme-badge--custom::before { background: var(--dsw-alias-state-success-primary); }
.dsh-icon-theme-badge--unavailable { border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 35%, transparent); color: var(--dsw-alias-state-warn-primary); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 8%, transparent); }
.dsh-icon-theme-badge--unavailable::before { background: var(--dsw-alias-state-warn-primary); }
.dsh-icon-theme-current { display: flex; align-items: center; gap: 12px; margin-bottom: 14px; }
.dsh-icon-theme-current-art {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 46px;
  height: 46px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(127, 127, 127, 0.28));
  border-radius: 12px;
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 8%, var(--dsw-alias-bg-base));
}
.dsh-icon-theme-current-copy { min-width: 0; }
.dsh-icon-theme-current-copy strong { display: block; font-size: 14px; font-weight: 600; line-height: 21px; overflow-wrap: anywhere; }
.dsh-icon-theme-current-copy span { display: block; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px; }
.dsh-icon-theme-muted { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 13px; line-height: 21px; }
.dsh-icon-theme-meta { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 6px 14px; margin: 0; font-size: 12px; line-height: 19px; }
.dsh-icon-theme-meta dt { color: var(--dsw-alias-label-secondary); }
.dsh-icon-theme-meta dd { margin: 0; min-width: 0; text-align: right; font-weight: 500; overflow-wrap: anywhere; }
.dsh-icon-theme-meta .dsh-icon-theme-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; font-weight: 400; }
.dsh-icon-theme-target { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.2)); font-size: 12px; line-height: 19px; }
.dsh-icon-theme-target-label { flex: none; color: var(--dsw-alias-label-secondary); }
.dsh-icon-theme-target-path { min-width: 0; max-width: 100%; padding: 1px 6px; border-radius: 5px; color: var(--dsw-alias-label-primary); background: color-mix(in srgb, var(--dsw-alias-label-primary) 5%, transparent); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-icon-theme-backup { display: flex; align-items: flex-start; gap: 10px; margin-top: 12px; padding: 10px 11px; border: 1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.2)); border-radius: 10px; background: color-mix(in srgb, var(--dsw-alias-label-primary) 3%, transparent); }
.dsh-icon-theme-backup-icon { display: inline-flex; flex: none; margin-top: 1px; color: var(--dsw-alias-state-success-primary); }
.dsh-icon-theme-backup--missing .dsh-icon-theme-backup-icon { color: var(--dsw-alias-label-tertiary); }
.dsh-icon-theme-backup--damaged .dsh-icon-theme-backup-icon { color: var(--dsw-alias-state-error-primary); }
.dsh-icon-theme-backup-copy { min-width: 0; font-size: 12px; line-height: 18px; }
.dsh-icon-theme-backup-copy strong { display: block; font-size: 12px; font-weight: 600; }
.dsh-icon-theme-backup-copy span { display: block; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.dsh-icon-theme-file-input { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
.dsh-icon-theme-picker { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 14px; padding: 14px; border: 1px solid var(--dsw-alias-border-l2, rgba(127, 127, 127, 0.28)); border-radius: 12px; background: color-mix(in srgb, var(--dsw-alias-bg-base) 52%, transparent); }
.dsh-icon-theme-picker-art { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 42px; height: 42px; border-radius: 11px; color: var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, transparent); }
.dsh-icon-theme-picker-copy { flex: 1 1 180px; min-width: 0; }
.dsh-icon-theme-picker-copy strong { display: block; font-size: 13px; font-weight: 600; line-height: 20px; }
.dsh-icon-theme-picker-copy p { margin: 3px 0 0; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px; overflow-wrap: anywhere; }
.dsh-icon-theme-selection { display: flex; align-items: center; gap: 12px; padding: 11px 12px; border: 1px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 28%, var(--dsw-alias-border-l2, rgba(127, 127, 127, 0.28))); border-radius: 12px; background: color-mix(in srgb, var(--dsw-alias-brand-primary) 5%, var(--dsw-alias-bg-layer-1)); }
.dsh-icon-theme-thumb {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 64px;
  height: 64px;
  padding: 6px;
  overflow: hidden;
  border: 1px solid var(--dsw-alias-border-l2, rgba(127, 127, 127, 0.28));
  border-radius: 11px;
  background-color: var(--dsw-alias-bg-base);
  background-image: linear-gradient(45deg, color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent) 25%, transparent 25%, transparent 75%, color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent) 75%), linear-gradient(45deg, color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent) 25%, transparent 25%, transparent 75%, color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent) 75%);
  background-position: 0 0, 6px 6px;
  background-size: 12px 12px;
}
.dsh-icon-theme-thumb img { display: block; max-width: 100%; max-height: 100%; object-fit: contain; }
.dsh-icon-theme-selection-copy { flex: 1; min-width: 0; }
.dsh-icon-theme-selection-copy strong { display: block; font-size: 13px; font-weight: 600; line-height: 20px; overflow-wrap: anywhere; }
.dsh-icon-theme-selection-copy span { display: block; margin-top: 2px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px; overflow-wrap: anywhere; }
.dsh-icon-theme-upload-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 13px; }
.dsh-icon-theme-upload-foot { margin: 12px 0 0; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 19px; overflow-wrap: anywhere; }
.dsh-icon-theme-inline-error { display: flex; align-items: flex-start; gap: 7px; margin-top: 10px; padding: 8px 10px; border-radius: 9px; color: var(--dsw-alias-label-primary); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 9%, transparent); font-size: 12px; line-height: 18px; overflow-wrap: anywhere; }
.dsh-icon-theme-inline-error svg { flex: none; margin-top: 2px; color: var(--dsw-alias-state-error-primary); }
.dsh-icon-theme-inline-error code { display: block; margin-top: 3px; color: var(--dsw-alias-label-secondary); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; line-height: 17px; white-space: pre-wrap; overflow-wrap: anywhere; }
.dsh-icon-theme-restore-card { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 14px 24px; margin-top: 16px; }
.dsh-icon-theme-restore-copy { flex: 1 1 300px; min-width: 0; }
.dsh-icon-theme-restore-copy p { margin: 5px 0 0; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 19px; overflow-wrap: anywhere; }
.dsh-icon-theme-restore-copy .dsh-icon-theme-restore-state { color: var(--dsw-alias-label-tertiary); }
.dsh-icon-theme-notes-card { margin-top: 16px; }
.dsh-icon-theme-notes { display: grid; gap: 9px; margin: 12px 0 0; padding: 0; list-style: none; }
.dsh-icon-theme-notes li { display: grid; grid-template-columns: 7px minmax(0, 1fr); align-items: start; gap: 10px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 19px; overflow-wrap: anywhere; }
.dsh-icon-theme-note-dot { width: 6px; height: 6px; margin-top: 7px; border-radius: 50%; background: var(--dsw-alias-brand-primary); }
.dsh-icon-theme-note-dot--warn { background: var(--dsw-alias-state-warn-primary); }
.dsh-icon-theme-note-dot--success { background: var(--dsw-alias-state-success-primary); }
.dsh-icon-theme-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; min-height: 260px; padding: 30px 18px; border: 1px solid var(--dsw-alias-border-l2, rgba(127, 127, 127, 0.28)); border-radius: 16px; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-1); text-align: center; }
.dsh-icon-theme-empty-icon { display: inline-flex; color: var(--dsw-alias-label-tertiary); }
.dsh-icon-theme-empty--error .dsh-icon-theme-empty-icon { color: var(--dsw-alias-state-error-primary); }
.dsh-icon-theme-empty h2 { margin: 0; color: var(--dsw-alias-label-primary); font-size: 16px; font-weight: 600; }
.dsh-icon-theme-empty p { margin: 0; font-size: 13px; line-height: 20px; overflow-wrap: anywhere; }
.dsh-icon-theme-empty-detail { max-width: 100%; color: var(--dsw-alias-label-tertiary); font-size: 11px !important; }
.dsh-icon-theme-empty .dsh-icon-theme-btn { margin-top: 8px; }
.dsh-icon-theme-dialog {
  width: min(460px, calc(100vw - 32px));
  max-width: none;
  max-height: calc(100vh - 32px);
  padding: 0;
  overflow: auto;
  border: 1px solid var(--dsw-alias-border-l2, rgba(127, 127, 127, 0.28));
  border-radius: 16px;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-layer-1);
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.26);
}
.dsh-icon-theme-dialog::backdrop { background: rgba(0, 0, 0, 0.42); backdrop-filter: blur(2px); }
.dsh-icon-theme-dialog-inner { padding: 22px 22px 18px; }
.dsh-icon-theme-dialog-head { display: flex; align-items: flex-start; gap: 11px; }
.dsh-icon-theme-dialog-icon { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 36px; height: 36px; border-radius: 10px; color: var(--dsw-alias-state-warn-primary); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 12%, transparent); }
.dsh-icon-theme-dialog-copy { flex: 1; min-width: 0; padding-top: 4px; }
.dsh-icon-theme-dialog h2 { margin: 0; font-size: 17px; font-weight: 600; line-height: 25px; }
.dsh-icon-theme-dialog p { margin: 12px 0 0; color: var(--dsw-alias-label-secondary); font-size: 13px; line-height: 21px; overflow-wrap: anywhere; }
.dsh-icon-theme-dialog-note { display: flex; align-items: flex-start; gap: 7px; padding: 9px 10px; border-radius: 9px; background: color-mix(in srgb, var(--dsw-alias-label-primary) 4%, transparent); }
.dsh-icon-theme-dialog-note svg { flex: none; margin-top: 2px; color: var(--dsw-alias-label-tertiary); }
.dsh-icon-theme-dialog-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px; margin-top: 18px; }
.dsh-icon-theme-dialog-wait { display: inline-flex; align-items: center; gap: 6px; margin-right: auto; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px; }
@media (max-width: 820px) {
  .dsh-icon-theme-grid { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 560px) {
  .dsh-icon-theme-heading { margin-bottom: 18px; }
  .dsh-icon-theme-heading h1 { font-size: 20px; line-height: 28px; }
  .dsh-icon-theme-mark { width: 42px; height: 42px; border-radius: 12px; }
  .dsh-icon-theme-card { padding: 16px; border-radius: 14px; }
  .dsh-icon-theme-picker { align-items: flex-start; }
  .dsh-icon-theme-picker .dsh-icon-theme-btn { width: 100%; }
  .dsh-icon-theme-meta dd { text-align: left; }
  .dsh-icon-theme-dialog-inner { padding: 18px 18px 16px; }
  .dsh-icon-theme-dialog-actions .dsh-icon-theme-btn { flex: 1 1 auto; }
  .dsh-icon-theme-dialog-wait { flex-basis: 100%; }
}
@media (prefers-reduced-motion: reduce) {
  .dsh-icon-theme-spinner { animation: none; }
  .dsh-icon-theme-btn { transition: none; }
}
`

    function iconBase(size, children, extra = {}) {
      return h('svg', {
        xmlns: 'http://www.w3.org/2000/svg',
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        'aria-hidden': 'true',
        focusable: 'false',
        ...extra,
      }, children)
    }

    function ThemeIcon({ size = 24, className }) {
      return h('svg', {
        xmlns: 'http://www.w3.org/2000/svg',
        width: size,
        height: size,
        viewBox: '0 0 36 36',
        className,
        'aria-hidden': 'true',
        focusable: 'false',
      },
        h('path', { d: 'M8.2 18.5c3.1-5.6 8.5-8.6 14.4-8 3.8.4 7.1 2.4 9.2 5.7-1.7 4.6-5.4 7.9-10.3 9-5.5 1.2-10.4-.9-13.3-6.7Z', fill: '#4c8fb8' }),
        h('path', { d: 'M8.7 18.1 3.4 13.8l1.1 8.9 4.3-1.2Z', fill: '#3b789e' }),
        h('path', { d: 'M19.3 10.9c1.4-3.1 4.1-4.5 7-4.4-1.1 2.8-2.7 4.6-5 5.9Z', fill: '#3b789e' }),
        h('circle', { cx: '27.4', cy: '15.5', r: '1.15', fill: '#f7fbfd' }),
        h('circle', { cx: '18.7', cy: '17.6', r: '3.1', fill: '#e8a24a' }),
        h('circle', { cx: '14.1', cy: '21.6', r: '2.35', fill: '#d87867' }),
        h('circle', { cx: '23.3', cy: '21.7', r: '2.2', fill: '#72ad8c' }),
      )
    }

    function IconArrowLeft({ size = 16 }) {
      return iconBase(size, h('path', { d: 'M19 12H5m0 0 6-6m-6 6 6 6', stroke: 'currentColor', strokeWidth: '1.8', strokeLinecap: 'round', strokeLinejoin: 'round' }))
    }

    function IconRefresh({ size = 16 }) {
      return iconBase(size, [
        h('path', { key: 'a', d: 'M20 11a8.1 8.1 0 0 0-14.7-3.7L4 9m0-5v5h5', stroke: 'currentColor', strokeWidth: '1.8', strokeLinecap: 'round', strokeLinejoin: 'round' }),
        h('path', { key: 'b', d: 'M4 13a8.1 8.1 0 0 0 14.7 3.7L20 15m0 5v-5h-5', stroke: 'currentColor', strokeWidth: '1.8', strokeLinecap: 'round', strokeLinejoin: 'round' }),
      ])
    }

    function IconCheck({ size = 16 }) {
      return iconBase(size, h('path', { d: 'm5 12.5 4.3 4.3L19 7', stroke: 'currentColor', strokeWidth: '2', strokeLinecap: 'round', strokeLinejoin: 'round' }))
    }

    function IconAlert({ size = 16 }) {
      return iconBase(size, [
        h('path', { key: 'a', d: 'M12 4.2 21 19.5H3L12 4.2Z', stroke: 'currentColor', strokeWidth: '1.8', strokeLinejoin: 'round' }),
        h('path', { key: 'b', d: 'M12 9.5v4.6', stroke: 'currentColor', strokeWidth: '1.9', strokeLinecap: 'round' }),
        h('circle', { key: 'c', cx: '12', cy: '16.9', r: '1', fill: 'currentColor' }),
      ])
    }

    function IconInfo({ size = 15 }) {
      return iconBase(size, [
        h('circle', { key: 'a', cx: '12', cy: '12', r: '8.7', stroke: 'currentColor', strokeWidth: '1.7' }),
        h('path', { key: 'b', d: 'M12 11v5.1', stroke: 'currentColor', strokeWidth: '1.8', strokeLinecap: 'round' }),
        h('circle', { key: 'c', cx: '12', cy: '7.8', r: '1', fill: 'currentColor' }),
      ])
    }

    function IconClose({ size = 16 }) {
      return iconBase(size, h('path', { d: 'm6.5 6.5 11 11m0-11-11 11', stroke: 'currentColor', strokeWidth: '1.8', strokeLinecap: 'round' }))
    }

    function IconImage({ size = 21 }) {
      return iconBase(size, [
        h('rect', { key: 'a', x: '3.5', y: '4.5', width: '17', height: '15', rx: '3', stroke: 'currentColor', strokeWidth: '1.7' }),
        h('circle', { key: 'b', cx: '8.6', cy: '9.3', r: '1.5', stroke: 'currentColor', strokeWidth: '1.5' }),
        h('path', { key: 'c', d: 'm4.5 17 4.8-4.5 3.2 2.8 2.8-2.4 4.2 4.1', stroke: 'currentColor', strokeWidth: '1.7', strokeLinecap: 'round', strokeLinejoin: 'round' }),
      ])
    }

    function IconBackup({ size = 17 }) {
      return iconBase(size, [
        h('path', { key: 'a', d: 'M4.5 8.2h15v11.3h-15V8.2Z', stroke: 'currentColor', strokeWidth: '1.7', strokeLinejoin: 'round' }),
        h('path', { key: 'b', d: 'M3.5 4.5h17v3.7h-17V4.5Zm8.5 6v5.5m-2.5-2.5L12 15.8l2.5-2.3', stroke: 'currentColor', strokeWidth: '1.7', strokeLinecap: 'round', strokeLinejoin: 'round' }),
      ])
    }

    function IconRestore({ size = 16 }) {
      return iconBase(size, [
        h('path', { key: 'a', d: 'M4 5.5V10h4.5', stroke: 'currentColor', strokeWidth: '1.8', strokeLinecap: 'round', strokeLinejoin: 'round' }),
        h('path', { key: 'b', d: 'M5 10a7.6 7.6 0 1 1 .8 6.7', stroke: 'currentColor', strokeWidth: '1.8', strokeLinecap: 'round' }),
        h('path', { key: 'c', d: 'M12 8v4.4l2.8 1.8', stroke: 'currentColor', strokeWidth: '1.8', strokeLinecap: 'round', strokeLinejoin: 'round' }),
      ])
    }

    function ThemeNavIcon({ size }) {
      return h(ThemeIcon, { size: size || 22 })
    }

    function describeError(error) {
      const code = error && typeof error.code === 'string' ? error.code : ''
      let key = ERROR_KEYS[code]
      if (!key && error && error.name === 'TypeError') key = 'errorNetwork'
      return {
        key: key || 'errorGeneric',
        detail: error && typeof error.message === 'string' && error.message ? error.message : null,
      }
    }

    function warningText(warning) {
      if (typeof warning === 'string') return warning
      if (warning && typeof warning.message === 'string') return warning.message
      return String(warning)
    }

    function formatBytes(bytes, localeId) {
      if (!Number.isFinite(bytes) || bytes < 0) return '—'
      try {
        if (bytes < 1024) return `${new Intl.NumberFormat(localeId || undefined).format(bytes)} B`
        const number = new Intl.NumberFormat(localeId || undefined, { maximumFractionDigits: 1 })
        if (bytes < 1024 * 1024) return `${number.format(bytes / 1024)} KB`
        return `${number.format(bytes / (1024 * 1024))} MB`
      } catch {
        return `${bytes} B`
      }
    }

    function formatDateTime(value, localeId) {
      const time = Date.parse(value || '')
      if (!Number.isFinite(time)) return '—'
      try {
        return new Intl.DateTimeFormat(localeId || undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(time))
      } catch {
        return new Date(time).toLocaleString()
      }
    }

    function formatDimensions(icon, localeId) {
      const dimensions = Array.isArray(icon.dimensions) && icon.dimensions.length > 0
        ? icon.dimensions
        : [{ width: icon.width, height: icon.height }]
      const shown = dimensions.slice(0, 6).map(dimension => `${dimension.width} × ${dimension.height}`)
      const extra = dimensions.length > shown.length ? `  +${dimensions.length - shown.length}` : ''
      return `${shown.join(' · ')}${extra}`
    }

    function bufferToBase64(buffer) {
      const bytes = new Uint8Array(buffer)
      const chunk = 0x8000
      let binary = ''
      for (let offset = 0; offset < bytes.length; offset += chunk) {
        binary += String.fromCharCode.apply(null, bytes.subarray(offset, Math.min(offset + chunk, bytes.length)))
      }
      return btoa(binary)
    }

    async function requestJson(pathname, options = {}, timeoutMs = STATUS_TIMEOUT_MS) {
      const controller = new AbortController()
      const timer = window.setTimeout(() => controller.abort(), timeoutMs)
      try {
        const response = await fetch(`${API_BASE}${pathname}`, {
          method: options.method || 'GET',
          headers: {
            Accept: 'application/json',
            ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          },
          body: options.body,
          credentials: 'same-origin',
          signal: controller.signal,
        })
        let payload = null
        try { payload = await response.json() } catch {}
        if (!response.ok || !payload || payload.ok !== true) {
          const error = new Error(payload && payload.error && typeof payload.error.message === 'string'
            ? payload.error.message
            : `Request failed (${response.status}).`)
          error.code = payload && payload.error && typeof payload.error.code === 'string'
            ? payload.error.code
            : `http-${response.status}`
          error.status = response.status
          throw error
        }
        return payload
      } catch (error) {
        if (error && error.name === 'AbortError') {
          const timeout = new Error('The request timed out.')
          timeout.code = 'timeout'
          throw timeout
        }
        throw error
      } finally {
        window.clearTimeout(timer)
      }
    }

    function NoticeBanner({ notice, onClose, t }) {
      const tone = notice.kind === 'success' ? 'success' : notice.kind === 'error' ? 'error' : 'warning'
      const icon = tone === 'success' ? IconCheck : IconAlert
      return h('div', {
        className: `dsh-icon-theme-notice dsh-icon-theme-notice--${tone}`,
        role: tone === 'error' ? 'alert' : 'status',
      },
        h('span', { className: 'dsh-icon-theme-notice-icon' }, h(icon, { size: 18 })),
        h('div', { className: 'dsh-icon-theme-notice-copy' },
          h('strong', { className: 'dsh-icon-theme-notice-title' }, t(notice.key)),
          Array.isArray(notice.warnings) && notice.warnings.length > 0
            ? h('ul', { className: 'dsh-icon-theme-notice-list' },
                notice.warnings.map((warning, index) => h('li', { key: `${index}-${warningText(warning).slice(0, 40)}` }, warningText(warning))))
            : null,
          notice.detail
            ? h('details', { className: 'dsh-icon-theme-notice-details' },
                h('summary', null, t('technicalDetails')),
                h('code', null, notice.detail))
            : null,
        ),
        onClose
          ? h('button', {
              type: 'button',
              className: 'dsh-icon-theme-notice-close',
              'aria-label': t('close'),
              title: t('close'),
              onClick: onClose,
            }, h(IconClose, { size: 15 }))
          : null,
      )
    }

    function StatusCard({ status, t, localeId }) {
      const icon = status.icon
      const badgeClass = !status.available
        ? 'dsh-icon-theme-badge--unavailable'
        : status.customized ? 'dsh-icon-theme-badge--custom' : ''
      const badgeText = !status.available
        ? t('statusUnavailableBadge')
        : status.customized ? t('statusCustom') : t('statusDefault')
      const backup = status.backup || { exists: false, valid: false, error: null, shortcutCount: 0, createdAt: null }
      const backupTone = backup.valid ? 'ready' : backup.exists ? 'damaged' : 'missing'
      const backupTitle = backup.valid ? t('backupReady') : backup.exists ? t('backupDamaged') : t('backupMissing')
      const backupDetail = backup.valid
        ? `${t('backupReadyDetail', { count: backup.shortcutCount })} · ${formatDateTime(backup.createdAt, localeId)}`
        : backup.exists ? (backup.error || t('backupDamaged')) : t('backupMissingDetail')
      const exeText = status.installation && (status.installation.exePath || status.installation.exeName)
        ? status.installation.exePath || status.installation.exeName
        : '—'
      return h('section', { className: 'dsh-icon-theme-card dsh-icon-theme-status', 'aria-labelledby': 'dsh-icon-theme-status-title' },
        h('div', { className: 'dsh-icon-theme-card-head' },
          h('h2', { id: 'dsh-icon-theme-status-title' }, t('statusTitle')),
          h('span', { className: `dsh-icon-theme-badge ${badgeClass}`.trim() }, badgeText),
        ),
        status.customized && icon
          ? [
              h('div', { key: 'current', className: 'dsh-icon-theme-current' },
                h('span', { className: 'dsh-icon-theme-current-art' }, h(ThemeIcon, { size: 34 })),
                h('div', { className: 'dsh-icon-theme-current-copy' },
                  h('strong', null, icon.fileName),
                  h('span', null, formatDimensions(icon, localeId)),
                ),
              ),
              h('dl', { key: 'meta', className: 'dsh-icon-theme-meta' },
                h('dt', null, t('fileName')), h('dd', null, icon.fileName),
                h('dt', null, t('dimensions')), h('dd', null, formatDimensions(icon, localeId)),
                h('dt', null, t('fileSize')), h('dd', null, formatBytes(icon.sizeBytes, localeId)),
                h('dt', null, t('appliedAt')), h('dd', null, formatDateTime(icon.appliedAt, localeId)),
              ),
            ]
          : h('p', { className: 'dsh-icon-theme-muted' }, t('noCustomIcon')),
        h('div', { className: 'dsh-icon-theme-target' },
          h('span', { className: 'dsh-icon-theme-target-label' }, t('exeLabel')),
          h('code', { className: 'dsh-icon-theme-target-path', title: exeText }, exeText),
        ),
        h('div', { className: `dsh-icon-theme-backup dsh-icon-theme-backup--${backupTone}` },
          h('span', { className: 'dsh-icon-theme-backup-icon' }, h(IconBackup, { size: 18 })),
          h('div', { className: 'dsh-icon-theme-backup-copy' },
            h('strong', null, `${t('backupLabel')} · ${backupTitle}`),
            h('span', null, backupDetail),
          ),
        ),
      )
    }

    function ConfirmDialog({ busy, error, onCancel, onConfirm, t }) {
      const dialogRef = useRef(null)
      const cancelRef = useRef(null)
      useEffect(() => {
        const dialog = dialogRef.current
        if (!dialog) return undefined
        if (!dialog.open) {
          try { dialog.showModal() } catch { dialog.setAttribute('open', '') }
        }
        if (cancelRef.current) cancelRef.current.focus()
        return () => {
          if (dialog.open) {
            try { dialog.close() } catch {}
          }
        }
      }, [])
      const handleCancel = event => {
        event.preventDefault()
        if (!busy) onCancel()
      }
      const handleBackdrop = event => {
        if (event.target === event.currentTarget && !busy) onCancel()
      }
      return h('dialog', {
        ref: dialogRef,
        className: 'dsh-icon-theme-dialog',
        'aria-labelledby': 'dsh-icon-theme-confirm-title',
        'aria-describedby': 'dsh-icon-theme-confirm-body',
        onCancel: handleCancel,
        onClick: handleBackdrop,
      },
        h('div', { className: 'dsh-icon-theme-dialog-inner' },
          h('div', { className: 'dsh-icon-theme-dialog-head' },
            h('span', { className: 'dsh-icon-theme-dialog-icon' }, h(IconRestore, { size: 19 })),
            h('div', { className: 'dsh-icon-theme-dialog-copy' },
              h('h2', { id: 'dsh-icon-theme-confirm-title' }, t('restoreConfirmTitle')),
            ),
            h('button', {
              type: 'button',
              className: 'dsh-icon-theme-icon-btn',
              'aria-label': t('cancel'),
              title: t('cancel'),
              disabled: Boolean(busy),
              onClick: onCancel,
            }, h(IconClose, { size: 17 })),
          ),
          h('p', { id: 'dsh-icon-theme-confirm-body' }, t('restoreConfirmBody')),
          h('p', { className: 'dsh-icon-theme-dialog-note' },
            h(IconInfo, { size: 15 }),
            h('span', null, t('restoreConfirmRestart')),
          ),
          error
            ? h('div', { className: 'dsh-icon-theme-inline-error', role: 'alert' },
                h(IconAlert, { size: 15 }),
                h('div', null,
                  t(error.key),
                  error.detail ? h('code', null, error.detail) : null,
                ),
              )
            : null,
          h('div', { className: 'dsh-icon-theme-dialog-actions' },
            busy
              ? h('span', { className: 'dsh-icon-theme-dialog-wait', role: 'status' },
                  h('span', { className: 'dsh-icon-theme-spinner' }),
                  t('restoring'),
                )
              : null,
            h('button', {
              ref: cancelRef,
              type: 'button',
              className: 'dsh-icon-theme-btn',
              disabled: Boolean(busy),
              onClick: onCancel,
            }, t('cancel')),
            h('button', {
              type: 'button',
              className: 'dsh-icon-theme-btn dsh-icon-theme-btn--danger',
              disabled: Boolean(busy),
              onClick: onConfirm,
            }, busy ? h('span', { className: 'dsh-icon-theme-spinner' }) : h(IconRestore, { size: 15 }),
              busy ? t('restoring') : t('restoreConfirmAction')),
          ),
        ),
      )
    }

    function IconThemePage({ t, onBack, getLocaleId }) {
      const localeId = getLocaleId()
      const [status, setStatus] = useState(null)
      const [loading, setLoading] = useState(true)
      const [refreshing, setRefreshing] = useState(false)
      const [loadError, setLoadError] = useState(null)
      const [selected, setSelected] = useState(null)
      const [reading, setReading] = useState(false)
      const [selectionError, setSelectionError] = useState(null)
      const [busy, setBusy] = useState(null)
      const [notice, setNotice] = useState(null)
      const [suppressStatusWarnings, setSuppressStatusWarnings] = useState(false)
      const [confirmOpen, setConfirmOpen] = useState(false)
      const [restoreError, setRestoreError] = useState(null)
      const alive = useRef(true)
      const statusRef = useRef(null)
      const loadSeq = useRef(0)
      const selectionSeq = useRef(0)
      const operationRef = useRef(false)
      const fileInputRef = useRef(null)

      useEffect(() => {
        alive.current = true
        return () => { alive.current = false }
      }, [])

      useEffect(() => () => {
        if (selected && selected.previewUrl) URL.revokeObjectURL(selected.previewUrl)
      }, [selected && selected.previewUrl])

      const loadStatus = useCallback(async manual => {
        const seq = ++loadSeq.current
        if (manual) {
          if (statusRef.current === null) setLoading(true)
          else setRefreshing(true)
        }
        try {
          const payload = await requestJson('/status', { method: 'GET' }, STATUS_TIMEOUT_MS)
          if (!alive.current || seq !== loadSeq.current) return
          statusRef.current = payload
          setStatus(payload)
          setLoadError(null)
          setSuppressStatusWarnings(false)
        } catch (error) {
          if (!alive.current || seq !== loadSeq.current) return
          if (statusRef.current === null) setLoadError(error)
          else {
            const described = describeError(error)
            setNotice({ kind: 'error', key: 'errorRefresh', detail: described.detail || described.key })
          }
        } finally {
          if (alive.current && seq === loadSeq.current) {
            setLoading(false)
            setRefreshing(false)
          }
        }
      }, [])

      useEffect(() => {
        void loadStatus(false)
        const onFocus = () => { if (!operationRef.current) void loadStatus(false) }
        window.addEventListener('focus', onFocus)
        return () => {
          loadSeq.current += 1
          window.removeEventListener('focus', onFocus)
        }
      }, [loadStatus])

      const clearSelection = useCallback(() => {
        selectionSeq.current += 1
        setSelected(null)
        setSelectionError(null)
        setReading(false)
      }, [])

      const openFilePicker = () => {
        if (busy || reading || !status || !status.available) return
        if (fileInputRef.current) fileInputRef.current.click()
      }

      const onFileChange = async event => {
        const input = event.currentTarget
        const file = input.files && input.files[0] ? input.files[0] : null
        input.value = ''
        if (!file) return
        const seq = ++selectionSeq.current
        setNotice(null)
        setSelected(null)
        setSelectionError(null)
        setReading(false)
        if (!/\.ico$/i.test(file.name)) {
          setSelectionError('errorFileExtension')
          return
        }
        if (file.size === 0) {
          setSelectionError('errorFileEmpty')
          return
        }
        if (file.size > MAX_ICO_BYTES) {
          setSelectionError('errorFileSize')
          return
        }
        setReading(true)
        try {
          const buffer = await file.arrayBuffer()
          if (!alive.current || seq !== selectionSeq.current) return
          const base64 = bufferToBase64(buffer)
          const previewUrl = URL.createObjectURL(file)
          setSelected({ name: file.name, size: file.size, base64, previewUrl, previewFailed: false })
        } catch {
          if (alive.current && seq === selectionSeq.current) setSelectionError('errorFileRead')
        } finally {
          if (alive.current && seq === selectionSeq.current) setReading(false)
        }
      }

      const applySelected = async () => {
        if (!selected || busy || reading || !status || !status.available) return
        operationRef.current = true
        setBusy('apply')
        setNotice(null)
        setSelectionError(null)
        try {
          const payload = await requestJson('/apply', {
            method: 'POST',
            body: JSON.stringify({ fileName: selected.name, icoBase64: selected.base64 }),
          }, MUTATION_TIMEOUT_MS)
          if (!alive.current) return
          statusRef.current = payload
          setStatus(payload)
          const warnings = Array.isArray(payload.warnings) ? payload.warnings : []
          setSuppressStatusWarnings(false)
          setNotice({
            kind: warnings.length > 0 ? 'warning' : 'success',
            key: warnings.length > 0 ? 'applySuccessWithWarnings' : 'applySuccess',
            warnings,
          })
          selectionSeq.current += 1
          setSelected(null)
        } catch (error) {
          if (!alive.current) return
          const described = describeError(error)
          setNotice({ kind: 'error', key: described.key, detail: described.detail })
        } finally {
          operationRef.current = false
          if (alive.current) setBusy(null)
        }
      }

      const openRestore = () => {
        if (busy || !canRestore) return
        setRestoreError(null)
        setConfirmOpen(true)
      }

      const closeRestore = () => {
        if (busy) return
        setConfirmOpen(false)
        setRestoreError(null)
      }

      const confirmRestore = async () => {
        if (busy) return
        operationRef.current = true
        setBusy('restore')
        setRestoreError(null)
        try {
          const payload = await requestJson('/restore', { method: 'POST' }, MUTATION_TIMEOUT_MS)
          if (!alive.current) return
          statusRef.current = payload
          setStatus(payload)
          const warnings = Array.isArray(payload.warnings) ? payload.warnings : []
          setSuppressStatusWarnings(false)
          setNotice({
            kind: warnings.length > 0 ? 'warning' : 'success',
            key: warnings.length > 0 ? 'restoreSuccessWithWarnings' : 'restoreSuccess',
            warnings,
          })
          setConfirmOpen(false)
          setRestoreError(null)
        } catch (error) {
          if (alive.current) setRestoreError(describeError(error))
        } finally {
          operationRef.current = false
          if (alive.current) setBusy(null)
        }
      }

      const onCloseNotice = () => {
        setNotice(null)
        setSuppressStatusWarnings(true)
      }

      const canRestore = Boolean(status && (
        status.canRestore === true
        || (status.available && status.backup && status.backup.exists && status.backup.valid)
      ))
      const restoreDisabledKey = !status
        ? 'restoreDisabledUnavailable'
        : canRestore
          ? null
          : !status.available && !(status.backup && status.backup.exists)
            ? 'restoreDisabledUnavailable'
          : !status.backup || !status.backup.exists
            ? 'restoreDisabledNoBackup'
            : !status.backup.valid ? 'restoreDisabledDamaged' : 'restoreDisabledUnavailable'
      const persistedNotice = !notice && !suppressStatusWarnings && status && Array.isArray(status.warnings) && status.warnings.length > 0
        ? { kind: 'warning', key: 'warningsTitle', warnings: status.warnings }
        : null
      const activeNotice = notice || persistedNotice
      const unavailableKey = status && status.reason
        ? (REASON_KEYS[status.reason.code] || 'reasonInstallation')
        : 'reasonInstallation'
      const notes = [
        { key: 'noteWindows', dot: '' },
        { key: 'noteRestart', dot: '' },
        { key: 'noteSignature', dot: 'dsh-icon-theme-note-dot--warn' },
        { key: 'noteAffected', dot: '' },
        { key: 'noteData', dot: 'dsh-icon-theme-note-dot--success' },
        { key: 'noteBackup', dot: 'dsh-icon-theme-note-dot--success' },
        { key: 'noteUpdates', dot: '' },
      ]

      return h('section', { className: 'dsh-icon-theme-root', 'aria-label': t('title') },
        h('style', null, CSS),
        h('div', { className: 'dsh-icon-theme-shell' },
          h('header', { className: 'dsh-icon-theme-heading' },
            h('div', { className: 'dsh-icon-theme-identity' },
              h('span', { className: 'dsh-icon-theme-mark', 'aria-hidden': 'true' }, h(ThemeIcon, { size: 29 })),
              h('div', { style: { minWidth: 0 } },
                h('h1', null, t('title')),
                h('p', { className: 'dsh-icon-theme-subtitle' }, t('subtitle')),
              ),
            ),
            h('div', { className: 'dsh-icon-theme-heading-actions' },
              h('button', {
                type: 'button',
                className: 'dsh-icon-theme-btn dsh-icon-theme-btn--quiet',
                disabled: Boolean(busy),
                onClick: onBack,
              }, h(IconArrowLeft, { size: 15 }), t('back')),
              h('button', {
                type: 'button',
                className: 'dsh-icon-theme-btn dsh-icon-theme-btn--quiet',
                disabled: Boolean(busy) || refreshing || loading,
                'aria-busy': refreshing ? 'true' : 'false',
                onClick: () => { if (!operationRef.current) void loadStatus(true) },
              }, refreshing ? h('span', { className: 'dsh-icon-theme-spinner' }) : h(IconRefresh, { size: 15 }),
                refreshing ? t('refreshBusy') : t('refresh')),
            ),
          ),

          loading && status === null
            ? h('div', { className: 'dsh-icon-theme-empty', role: 'status' },
                h('span', { className: 'dsh-icon-theme-spinner' }),
                h('p', null, t('loading')),
              )
            : loadError && status === null
              ? h('div', { className: 'dsh-icon-theme-empty dsh-icon-theme-empty--error', role: 'alert' },
                  h('span', { className: 'dsh-icon-theme-empty-icon' }, h(IconAlert, { size: 27 })),
                  h('h2', null, t('loadFailedTitle')),
                  h('p', null, t('loadFailedBody')),
                  loadError.message ? h('p', { className: 'dsh-icon-theme-empty-detail' }, loadError.message) : null,
                  h('button', {
                    type: 'button',
                    className: 'dsh-icon-theme-btn',
                    onClick: () => { void loadStatus(true) },
                  }, h(IconRefresh, { size: 14 }), t('retry')),
                )
              : status
                ? [
                    !status.available
                      ? h('div', { key: 'unavailable', className: 'dsh-icon-theme-notice dsh-icon-theme-notice--warning', role: 'alert' },
                          h('span', { className: 'dsh-icon-theme-notice-icon' }, h(IconAlert, { size: 18 })),
                          h('div', { className: 'dsh-icon-theme-notice-copy' },
                            h('strong', { className: 'dsh-icon-theme-notice-title' }, t('unavailableTitle')),
                            h('div', null, t(unavailableKey)),
                            status.reason && status.reason.message
                              ? h('details', { className: 'dsh-icon-theme-notice-details' },
                                  h('summary', null, t('technicalDetails')),
                                  h('code', null, status.reason.message))
                              : null,
                          ),
                        )
                      : null,
                    status.available && status.restartRequired
                      ? h('div', { key: 'restart', className: 'dsh-icon-theme-restart', role: 'status' },
                          h('span', { className: 'dsh-icon-theme-restart-icon' }, h(IconInfo, { size: 18 })),
                          h('div', { className: 'dsh-icon-theme-restart-copy' },
                            h('strong', null, t('restartTitle')),
                            h('span', null, t('restartBody')),
                          ),
                        )
                      : null,
                    activeNotice
                      ? h(NoticeBanner, {
                          key: 'notice',
                          notice: activeNotice,
                          t,
                          onClose: activeNotice.kind === 'error' && activeNotice.key === 'errorRefresh' ? onCloseNotice : onCloseNotice,
                        })
                      : null,
                    h('div', { key: 'grid', className: 'dsh-icon-theme-grid' },
                      h(StatusCard, { status, t, localeId }),
                      h('section', { className: 'dsh-icon-theme-card dsh-icon-theme-upload', 'aria-labelledby': 'dsh-icon-theme-upload-title' },
                        h('div', { className: 'dsh-icon-theme-card-head', style: { marginBottom: '4px' } },
                          h('h2', { id: 'dsh-icon-theme-upload-title' }, t('chooseTitle')),
                        ),
                        h('p', { className: 'dsh-icon-theme-card-lead', style: { marginBottom: '14px' } }, t('chooseLead')),
                        h('input', {
                          ref: fileInputRef,
                          id: 'dsh-icon-theme-file-input',
                          className: 'dsh-icon-theme-file-input',
                          type: 'file',
                          accept: '.ico,image/x-icon',
                          tabIndex: -1,
                          'aria-label': t('chooseFile'),
                          disabled: Boolean(busy) || reading || !status.available,
                          onChange: event => { void onFileChange(event) },
                        }),
                        reading
                          ? h('div', { className: 'dsh-icon-theme-picker', role: 'status' },
                              h('span', { className: 'dsh-icon-theme-spinner' }),
                              h('div', { className: 'dsh-icon-theme-picker-copy' }, h('strong', null, t('readingFile'))),
                            )
                          : selected
                            ? h(React.Fragment, null,
                                h('div', { className: 'dsh-icon-theme-selection' },
                                  h('div', { className: 'dsh-icon-theme-thumb' },
                                    selected.previewFailed
                                      ? h(ThemeIcon, { size: 34 })
                                      : h('img', {
                                          src: selected.previewUrl,
                                          alt: t('previewAlt'),
                                          draggable: false,
                                          onError: () => setSelected(previous => previous ? { ...previous, previewFailed: true } : previous),
                                        }),
                                  ),
                                  h('div', { className: 'dsh-icon-theme-selection-copy' },
                                    h('strong', { title: selected.name }, selected.name),
                                    h('span', null, formatBytes(selected.size, localeId)),
                                    selected.previewFailed ? h('span', null, t('previewUnavailable')) : null,
                                  ),
                                  h('button', {
                                    type: 'button',
                                    className: 'dsh-icon-theme-icon-btn',
                                    'aria-label': t('clearSelection'),
                                    title: t('clearSelection'),
                                    disabled: Boolean(busy),
                                    onClick: clearSelection,
                                  }, h(IconClose, { size: 16 })),
                                ),
                              )
                            : h('div', { className: 'dsh-icon-theme-picker' },
                                h('span', { className: 'dsh-icon-theme-picker-art' }, h(IconImage, { size: 22 })),
                                h('div', { className: 'dsh-icon-theme-picker-copy' },
                                  h('strong', null, t('pickerTitle')),
                                  h('p', null, t('pickerHint')),
                                ),
                                h('button', {
                                  type: 'button',
                                  className: 'dsh-icon-theme-btn dsh-icon-theme-btn--primary',
                                  disabled: Boolean(busy) || reading || !status.available,
                                  onClick: openFilePicker,
                                }, h(IconImage, { size: 15 }), t('chooseFile')),
                              ),
                        selectionError
                          ? h('div', { className: 'dsh-icon-theme-inline-error', role: 'alert' },
                              h(IconAlert, { size: 15 }),
                              h('span', null, t(selectionError)),
                            )
                          : null,
                        selected && !reading
                          ? h('div', { className: 'dsh-icon-theme-upload-actions' },
                              h('button', {
                                type: 'button',
                                className: 'dsh-icon-theme-btn dsh-icon-theme-btn--primary',
                                disabled: Boolean(busy) || reading || !status.available,
                                'aria-busy': busy === 'apply' ? 'true' : 'false',
                                onClick: () => { void applySelected() },
                              }, busy === 'apply' ? h('span', { className: 'dsh-icon-theme-spinner' }) : h(IconCheck, { size: 15 }),
                                busy === 'apply' ? t('applying') : t('applyAction')),
                              h('button', {
                                type: 'button',
                                className: 'dsh-icon-theme-btn',
                                disabled: Boolean(busy) || !status.available,
                                onClick: openFilePicker,
                              }, h(IconImage, { size: 15 }), t('changeFile')),
                            )
                          : null,
                        h('p', { className: 'dsh-icon-theme-upload-foot' }, t('applyWaitHint')),
                      ),
                    ),
                    h('section', { key: 'restore', className: 'dsh-icon-theme-card dsh-icon-theme-restore-card', 'aria-labelledby': 'dsh-icon-theme-restore-title' },
                      h('div', { className: 'dsh-icon-theme-restore-copy' },
                        h('h2', { id: 'dsh-icon-theme-restore-title' }, t('restoreTitle')),
                        h('p', null, t('restoreHint')),
                        restoreDisabledKey
                          ? h('p', { className: 'dsh-icon-theme-restore-state' }, t(restoreDisabledKey))
                          : null,
                      ),
                      h('button', {
                        type: 'button',
                        className: 'dsh-icon-theme-btn',
                        disabled: Boolean(busy) || !canRestore,
                        'aria-haspopup': 'dialog',
                        onClick: openRestore,
                      }, h(IconRestore, { size: 15 }), t('restoreAction')),
                    ),
                    h('section', { key: 'notes', className: 'dsh-icon-theme-card dsh-icon-theme-notes-card', 'aria-labelledby': 'dsh-icon-theme-notes-title' },
                      h('h2', { id: 'dsh-icon-theme-notes-title' }, t('notesTitle')),
                      h('ul', { className: 'dsh-icon-theme-notes' },
                        notes.map(note => h('li', { key: note.key },
                          h('span', { className: `dsh-icon-theme-note-dot ${note.dot}`.trim(), 'aria-hidden': 'true' }),
                          h('span', null, t(note.key)),
                        )),
                      ),
                    ),
                  ]
                : null,
        ),
        confirmOpen
          ? h(ConfirmDialog, {
              busy: busy === 'restore',
              error: restoreError,
              onCancel: closeRestore,
              onConfirm: () => { void confirmRestore() },
              t,
            })
          : null,
      )
    }

    return {
      inject: ['slots', 'layout', 'locale'],
      apply(ctx) {
        ctx.effect(() => {
          const disposeZh = ctx.locale.register(NS, 'zh', zh)
          const disposeEn = ctx.locale.register(NS, 'en', en)
          return () => {
            disposeEn()
            disposeZh()
          }
        }, 'icon theme: locale dictionaries')

        const t = ctx.locale.bind(NS)

        ctx.effect(() => {
          const disposeMain = ctx.slots.inject('main', () => ctx.slots.register({
            name: 'main',
            key: PANEL_ID,
            locale: NS,
            inject: () => ({
              onBack: () => ctx.layout.selectPanel(null),
              getLocaleId: () => ctx.locale.getLocale().active,
            }),
          }, IconThemePage))

          let disposeSidebar
          try {
            disposeSidebar = ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
              name: 'sidebar.panellist',
              id: PANEL_ID,
              order: 20,
              locale: NS,
              label: () => t('panel'),
            }, ThemeNavIcon))
          } catch (error) {
            try { disposeMain() } catch {}
            throw error
          }

          return () => {
            try { disposeSidebar() } catch {}
            try { disposeMain() } catch {}
          }
        }, 'icon theme: sidebar entry and main page')

        ctx.effect(() => () => {
          try {
            if (ctx.layout.panelInfo.getSnapshot().activePanelId === PANEL_ID) {
              ctx.layout.selectPanel(null)
            }
          } catch {
            // Never reset an unrelated selected page during plugin teardown.
          }
        }, 'icon theme: leave only this plugin panel')
      },
    }
  },
})
