window.__ModuleLoader__.load({
  id: 'dsh-snapshot-history',
  factory(require) {
    const React = require('react')
    const {
      useCallback, useEffect, useMemo, useRef, useState,
    } = React
    const h = React.createElement

    const PACKAGE_NAME = 'dsh-snapshot-history'
    const PANEL_ID = PACKAGE_NAME
    const NS = PACKAGE_NAME
    const API_BASE = '/dsh-plugin/dsh-snapshot-history'
    // Replaced by the configured root returned by the Host. The placeholder
    // only avoids showing an empty path while the first request is in flight.
    const DEFAULT_ROOT = '~/.dsh-snapshots'
    const POLL_MS = 15000
    const REQUEST_TIMEOUT_MS = 20000
    const CREATE_REQUEST_TIMEOUT_MS = 190000
    const CONFIRM_PHRASE = 'ROLLBACK'

    const zh = {
      panel: '快照历史',
      title: '快照历史',
      subtitle: '已配置的快照目录中的全部快照，按创建时间倒序排列。',
      back: '返回会话',
      refresh: '刷新',
      refreshBusy: '正在刷新',
      create: '创建快照',
      createTitle: '创建手动快照',
      createDescription: '会完整备份当前 DSH 数据目录（DSH home）。创建期间无需关闭 DSH。',
      createLabel: '备注名（可选）',
      createPlaceholder: '例如：修改配置前',
      createDefaultHint: '留空将使用“手动快照”。',
      createSubmit: '创建快照',
      createSubmitting: '正在创建快照…',
      createWaitNote: '快照较大时可能需要几十秒，请保持页面打开。',
      createSuccess: '已创建快照“{label}”',
      defaultCreateLabel: '手动快照',
      badgeNew: '新创建',
      loading: '正在读取快照…',
      timelineLabel: '快照时间线',
      loadFailedTitle: '无法读取快照列表',
      loadFailedBody: '请确认 DSH 仍在运行，然后重试。',
      retry: '重试',
      refreshFailed: '刷新失败，正在显示上次读取的内容。',
      emptyTitle: '还没有快照',
      emptyBody: '创建快照后，它会按创建时间显示在这里。',
      snapshotCount: '共 {count} 份快照',
      sessionCount: '{count} 个会话',
      badgeBackup: '自动回滚备份',
      badgeBaseline: '基线快照',
      badgeInvalid: '清单损坏',
      restore: '回滚到此快照',
      restoreDisabled: '这份快照的清单或数据不完整，无法回滚。',
      toggleShow: '展开 {name} 中的会话',
      toggleHide: '收起 {name} 中的会话',
      detailsTitle: '快照中的会话',
      detailsHint: '按最后活动时间排序',
      sessionsLoading: '正在读取会话…',
      sessionsFailed: '无法读取这份快照中的会话。',
      sessionsEmpty: '这份快照中没有会话。',
      untitled: '未命名会话',
      lastActivity: '最后活动',
      timeUnknown: '时间未知',
      sizeUnknown: '大小未知',
      bytesExact: '{count} 字节',
      confirmTitle: '回滚到这份快照？',
      confirmTarget: '目标快照',
      confirmWarningTitle: '这会替换当前的 DSH 数据',
      confirmWarningBody: '快照之后的会话、设置和用量记录会被回退。快照中登记的其他目录（如有）也会恢复到当时的状态。',
      confirmBackupBody: '回滚前会自动保存当前状态为一份新的“自动回滚备份”，之后可以用它撤销这次回滚。',
      confirmRestartBody: 'DSH 将关闭，回滚完成后自动重新打开。当前页面可能会断开。',
      confirmType: '输入 ROLLBACK 以确认',
      confirmPlaceholder: 'ROLLBACK',
      cancel: '取消',
      confirmSubmit: '确认回滚',
      confirmSubmitting: '正在启动回滚…',
      acceptedTitle: '回滚已开始',
      acceptedBody: 'DSH 即将关闭，自动保存当前状态后由插件自带的快照脚本回滚，并重新打开。请稍候片刻。',
      close: '关闭',
      restoreErrorTitle: '无法启动回滚',
      errorConfirmation: '请输入 ROLLBACK 后再确认。',
      errorInProgress: '已有回滚正在进行中。',
      errorNotFound: '这份快照已不存在，请刷新列表。',
      errorNotRestorable: '这份快照的清单或数据不完整，无法回滚。',
      errorScriptMissing: '找不到插件包内的 snapshot.ps1，无法执行此操作。',
      errorHelperMissing: '找不到插件内的回滚启动器，无法回滚。',
      errorLaunchFailed: '无法启动回滚进程，请重试。',
      errorCreateInProgress: '已有快照正在创建，请等它完成。',
      errorRestoreWhileCreating: '快照正在创建，完成后再试回滚。',
      errorInvalidLabel: '备注名需为不超过 80 个字符的单行文字。',
      errorCreateTimeout: '创建快照超时，请检查快照目录的可用空间和访问权限后重试。',
      errorCreateFailed: '创建快照失败，请重试。',
      errorForbidden: '当前页面没有执行此操作的权限。',
      errorGeneric: '请求失败，请稍后重试。',
    }

    const en = {
      panel: 'Snapshot history',
      title: 'Snapshot history',
      subtitle: 'Every snapshot in your configured snapshot folder, newest first.',
      back: 'Back to conversation',
      refresh: 'Refresh',
      refreshBusy: 'Refreshing',
      create: 'Create snapshot',
      createTitle: 'Create a manual snapshot',
      createDescription: 'Saves a complete backup of the current DSH home. DSH stays open while the snapshot is created.',
      createLabel: 'Optional note',
      createPlaceholder: 'For example: before changing settings',
      createDefaultHint: 'Leave blank to use “Manual snapshot”.',
      createSubmit: 'Create snapshot',
      createSubmitting: 'Creating snapshot…',
      createWaitNote: 'Large snapshots can take a little while. Keep this page open until it finishes.',
      createSuccess: 'Created snapshot “{label}”',
      defaultCreateLabel: 'Manual snapshot',
      badgeNew: 'Just created',
      loading: 'Loading snapshots…',
      timelineLabel: 'Snapshot timeline',
      loadFailedTitle: 'Couldn’t load snapshots',
      loadFailedBody: 'Make sure DSH is still running, then try again.',
      retry: 'Try again',
      refreshFailed: 'Refresh failed. Showing the last loaded list.',
      emptyTitle: 'No snapshots yet',
      emptyBody: 'Snapshots you create appear here in timeline order.',
      snapshotCount: 'Snapshots: {count}',
      sessionCount: 'Sessions: {count}',
      badgeBackup: 'Automatic rollback backup',
      badgeBaseline: 'Baseline snapshot',
      badgeInvalid: 'Unreadable manifest',
      restore: 'Roll back to this snapshot',
      restoreDisabled: 'This snapshot’s manifest or data is incomplete, so it can’t be rolled back.',
      toggleShow: 'Show sessions in {name}',
      toggleHide: 'Hide sessions in {name}',
      detailsTitle: 'Sessions in this snapshot',
      detailsHint: 'Sorted by last activity',
      sessionsLoading: 'Loading sessions…',
      sessionsFailed: 'Couldn’t load the sessions in this snapshot.',
      sessionsEmpty: 'This snapshot contains no sessions.',
      untitled: 'Untitled session',
      lastActivity: 'Last active',
      timeUnknown: 'Time unavailable',
      sizeUnknown: 'Size unavailable',
      bytesExact: '{count} bytes',
      confirmTitle: 'Roll back to this snapshot?',
      confirmTarget: 'Target snapshot',
      confirmWarningTitle: 'This replaces your current DSH data',
      confirmWarningBody: 'Conversations, settings, and usage recorded after this snapshot will be rolled back. Other directories recorded in the snapshot, if any, are also restored to their state at that time.',
      confirmBackupBody: 'The current state is saved automatically as a new automatic rollback backup before rolling back, so you can undo this rollback later.',
      confirmRestartBody: 'DSH will close and reopen automatically after the rollback. This page may disconnect.',
      confirmType: 'Type ROLLBACK to confirm',
      confirmPlaceholder: 'ROLLBACK',
      cancel: 'Cancel',
      confirmSubmit: 'Roll back now',
      confirmSubmitting: 'Starting rollback…',
      acceptedTitle: 'Rollback started',
      acceptedBody: 'DSH will close shortly, save the current state automatically, roll back with the snapshot script bundled in this package, and reopen. This can take a moment.',
      close: 'Close',
      restoreErrorTitle: 'Couldn’t start the rollback',
      errorConfirmation: 'Type ROLLBACK before confirming.',
      errorInProgress: 'A rollback is already in progress.',
      errorNotFound: 'This snapshot no longer exists. Refresh the list.',
      errorNotRestorable: 'This snapshot’s manifest or data is incomplete, so it can’t be rolled back.',
      errorScriptMissing: 'The packaged snapshot.ps1 couldn’t be found.',
      errorHelperMissing: 'The bundled rollback helper couldn’t be found.',
      errorLaunchFailed: 'The rollback process couldn’t be started. Try again.',
      errorCreateInProgress: 'A snapshot is already being created. Wait for it to finish.',
      errorRestoreWhileCreating: 'A snapshot is being created. Try rolling back after it finishes.',
      errorInvalidLabel: 'Use a single-line note of 80 characters or fewer.',
      errorCreateTimeout: 'Creating the snapshot timed out. Check that the snapshot folder is writable and has free space, then try again.',
      errorCreateFailed: 'Couldn’t create the snapshot. Try again.',
      errorForbidden: 'This page isn’t allowed to perform that action.',
      errorGeneric: 'The request failed. Try again in a moment.',
    }

    const ERROR_KEYS = {
      'confirmation-required': 'errorConfirmation',
      'restore-in-progress': 'errorInProgress',
      'snapshot-not-found': 'errorNotFound',
      'snapshot-not-restorable': 'errorNotRestorable',
      'snapshot-script-missing': 'errorScriptMissing',
      'restore-helper-missing': 'errorHelperMissing',
      'restore-launch-failed': 'errorLaunchFailed',
      'restore-blocked-by-create': 'errorRestoreWhileCreating',
      'create-in-progress': 'errorCreateInProgress',
      'invalid-label': 'errorInvalidLabel',
      'create-timeout': 'errorCreateTimeout',
      'create-failed': 'errorCreateFailed',
      'forbidden': 'errorForbidden',
    }

    const CSS = `
.dsh-snaph-root {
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
.dsh-snaph-shell {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: calc(960px + 2 * clamp(24px, 4vw, 48px));
  min-height: 100%;
  margin: 0 auto;
  padding: 0 clamp(24px, 4vw, 48px) 56px;
}
.dsh-snaph-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px 24px;
  padding-top: calc(28px + var(--dsh-frame-top-clearance, 0px));
  margin-bottom: 24px;
}
.dsh-snaph-identity { display: flex; align-items: flex-start; gap: 14px; min-width: 0; }
.dsh-snaph-mark {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 42px;
  height: 42px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 22%, transparent);
  border-radius: 12px;
  color: var(--dsw-alias-brand-primary);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent);
}
.dsh-snaph-heading h1 { margin: 0 0 4px; font-size: 20px; line-height: 28px; font-weight: 500; }
.dsh-snaph-subtitle { margin: 0; font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.dsh-snaph-heading-actions { display: flex; flex: none; flex-wrap: wrap; align-items: center; gap: 8px; }
.dsh-snaph-btn {
  appearance: none;
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 32px;
  padding: 0 12px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 8px;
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
.dsh-snaph-btn:hover:not(:disabled) {
  border-color: var(--dsw-alias-label-tertiary);
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 6%, var(--dsw-alias-bg-layer-1));
}
.dsh-snaph-btn:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.dsh-snaph-btn:disabled { opacity: 0.48; cursor: not-allowed; }
.dsh-snaph-btn--quiet {
  border-color: transparent;
  color: var(--dsw-alias-label-secondary);
  background: transparent;
}
.dsh-snaph-btn--quiet:hover:not(:disabled) {
  border-color: transparent;
  color: var(--dsw-alias-label-primary);
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent);
}
.dsh-snaph-btn--primary {
  border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 58%, var(--dsw-alias-border-l2));
  color: var(--dsw-alias-label-primary);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 17%, var(--dsw-alias-bg-layer-1));
  font-weight: 600;
}
.dsh-snaph-btn--primary:hover:not(:disabled) {
  border-color: var(--dsw-alias-brand-primary);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 25%, var(--dsw-alias-bg-layer-1));
}
.dsh-snaph-btn--danger {
  border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 48%, var(--dsw-alias-border-l2));
  color: var(--dsw-alias-state-error-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 9%, var(--dsw-alias-bg-layer-1));
}
.dsh-snaph-btn--danger:hover:not(:disabled) {
  border-color: var(--dsw-alias-state-error-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 16%, var(--dsw-alias-bg-layer-1));
}
.dsh-snaph-summary-line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 16px;
  margin-bottom: 16px;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 18px;
}
.dsh-snaph-count {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 9px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-1);
  font-weight: 500;
}
.dsh-snaph-refreshing { display: inline-flex; align-items: center; gap: 6px; color: var(--dsw-alias-label-tertiary); }
.dsh-snaph-spinner {
  display: inline-block;
  box-sizing: border-box;
  flex: none;
  width: 14px;
  height: 14px;
  border: 2px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 24%, transparent);
  border-top-color: var(--dsw-alias-brand-primary);
  border-radius: 50%;
  animation: dsh-snaph-spin 0.8s linear infinite;
}
.dsh-snaph-spinner--error {
  border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 24%, transparent);
  border-top-color: var(--dsw-alias-state-error-primary);
}
@keyframes dsh-snaph-spin { to { transform: rotate(360deg); } }
.dsh-snaph-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  box-sizing: border-box;
  margin-bottom: 14px;
  padding: 9px 12px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary) 35%, var(--dsw-alias-border-l1));
  border-radius: 10px;
  color: var(--dsw-alias-label-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 8%, var(--dsw-alias-bg-layer-1));
  font-size: 13px;
  line-height: 20px;
}
.dsh-snaph-banner-icon { display: inline-flex; flex: none; color: var(--dsw-alias-state-error-primary); }
.dsh-snaph-banner--success {
  border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 35%, var(--dsw-alias-border-l1));
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 8%, var(--dsw-alias-bg-layer-1));
}
.dsh-snaph-banner--success .dsh-snaph-banner-icon { color: var(--dsw-alias-state-success-primary); }
.dsh-snaph-banner .dsh-snaph-btn { height: 28px; margin-left: auto; padding: 0 10px; font-size: 12px; }
.dsh-snaph-timeline { display: flex; flex-direction: column; margin: 0; padding: 0; list-style: none; }
.dsh-snaph-entry {
  position: relative;
  display: grid;
  grid-template-columns: 24px minmax(0, 1fr);
  column-gap: 12px;
  padding-bottom: 14px;
}
.dsh-snaph-entry:last-child { padding-bottom: 0; }
.dsh-snaph-entry::before {
  position: absolute;
  top: 32px;
  bottom: -22px;
  left: 11px;
  width: 2px;
  border-radius: 1px;
  background: var(--dsw-alias-border-l1);
  content: '';
}
.dsh-snaph-entry:last-child::before { display: none; }
.dsh-snaph-axis { display: flex; grid-column: 1; justify-content: center; padding-top: 20px; }
.dsh-snaph-dot {
  position: relative;
  z-index: 1;
  box-sizing: border-box;
  width: 12px;
  height: 12px;
  border: 2px solid var(--dsw-alias-bg-base);
  border-radius: 50%;
  background: var(--dsw-alias-brand-primary);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-brand-primary) 22%, transparent);
}
.dsh-snaph-dot--backup {
  background: var(--dsw-alias-state-warn-primary);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-state-warn-primary) 24%, transparent);
}
.dsh-snaph-dot--baseline {
  background: var(--dsw-alias-label-caption);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-label-caption) 22%, transparent);
}
.dsh-snaph-dot--invalid {
  background: var(--dsw-alias-state-error-primary);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-state-error-primary) 24%, transparent);
}
.dsh-snaph-card {
  grid-column: 2;
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 12px;
  background: var(--dsw-alias-bg-layer-1);
  transition: border-color 0.15s ease, background 0.15s ease;
}
.dsh-snaph-card:hover { border-color: var(--dsw-alias-border-l2); }
.dsh-snaph-card--backup { border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 30%, var(--dsw-alias-border-l1)); }
.dsh-snaph-card--invalid { border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 35%, var(--dsw-alias-border-l1)); }
.dsh-snaph-card--new {
  border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 58%, var(--dsw-alias-border-l1));
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 5%, var(--dsw-alias-bg-layer-1));
}
.dsh-snaph-summary { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 12px; padding: 14px 16px; }
.dsh-snaph-expand {
  appearance: none;
  display: flex;
  flex: 1 1 260px;
  align-items: flex-start;
  gap: 8px;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 8px;
  color: inherit;
  background: transparent;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.dsh-snaph-expand:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 4px; }
.dsh-snaph-chevron {
  flex: none;
  width: 18px;
  height: 18px;
  margin-top: 2px;
  color: var(--dsw-alias-label-tertiary);
  transition: transform 0.16s ease, color 0.15s ease;
}
.dsh-snaph-expand:hover .dsh-snaph-chevron { color: var(--dsw-alias-label-primary); }
.dsh-snaph-expand[aria-expanded='true'] .dsh-snaph-chevron { transform: rotate(90deg); }
.dsh-snaph-body { flex: 1; min-width: 0; }
.dsh-snaph-title-row { display: flex; flex-wrap: wrap; align-items: center; gap: 5px 8px; }
.dsh-snaph-title { margin: 0; font-size: 15px; line-height: 22px; font-weight: 600; overflow-wrap: anywhere; }
.dsh-snaph-badge {
  display: inline-flex;
  align-items: center;
  box-sizing: border-box;
  height: 20px;
  padding: 0 7px;
  border: 1px solid transparent;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  line-height: 16px;
  white-space: nowrap;
}
.dsh-snaph-badge--backup {
  border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 30%, transparent);
  color: var(--dsw-alias-state-warn-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 12%, transparent);
}
.dsh-snaph-badge--baseline {
  border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 26%, transparent);
  color: var(--dsw-alias-label-secondary);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 8%, transparent);
}
.dsh-snaph-badge--invalid {
  border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 30%, transparent);
  color: var(--dsw-alias-state-error-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent);
}
.dsh-snaph-badge--new {
  border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 32%, transparent);
  color: var(--dsw-alias-state-success-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 11%, transparent);
}
.dsh-snaph-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 3px 14px; margin-top: 5px; }
.dsh-snaph-meta-item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 18px;
  white-space: nowrap;
}
.dsh-snaph-meta-item > svg { flex: none; color: var(--dsw-alias-label-tertiary); }
.dsh-snaph-restore { flex: none; height: 30px; margin-left: auto; padding: 0 10px; font-size: 12px; }
.dsh-snaph-restore > svg { flex: none; }
.dsh-snaph-details {
  padding: 12px 16px 14px;
  border-top: 1px solid var(--dsw-alias-border-l1);
  background: color-mix(in srgb, var(--dsw-alias-bg-layer-2) 60%, var(--dsw-alias-bg-layer-1));
}
.dsh-snaph-details-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 3px 12px;
  margin-bottom: 8px;
}
.dsh-snaph-details-title { color: var(--dsw-alias-label-secondary); font-size: 12px; font-weight: 600; line-height: 18px; }
.dsh-snaph-details-hint { color: var(--dsw-alias-label-tertiary); font-size: 11px; line-height: 16px; }
.dsh-snaph-sessions { display: flex; flex-direction: column; margin: 0; padding: 0; list-style: none; }
.dsh-snaph-session {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  padding: 8px 0;
  border-top: 1px solid var(--dsw-alias-border-l1);
}
.dsh-snaph-session:first-child { padding-top: 2px; border-top: 0; }
.dsh-snaph-session-title { min-width: 0; color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 20px; overflow-wrap: anywhere; }
.dsh-snaph-session-activity { display: flex; flex: none; flex-direction: column; align-items: flex-end; gap: 1px; text-align: right; }
.dsh-snaph-session-activity-label { color: var(--dsw-alias-label-tertiary); font-size: 10px; line-height: 14px; }
.dsh-snaph-session-activity time { color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.dsh-snaph-session-state {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
  padding: 5px 0 2px;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 18px;
}
.dsh-snaph-session-state--error { color: var(--dsw-alias-state-error-primary); }
.dsh-snaph-session-state .dsh-snaph-btn { height: 26px; padding: 0 9px; font-size: 11px; }
.dsh-snaph-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 9px;
  box-sizing: border-box;
  margin-top: 4px;
  padding: 52px 24px;
  border: 1px dashed var(--dsw-alias-border-l2);
  border-radius: 16px;
  color: var(--dsw-alias-label-secondary);
  background: color-mix(in srgb, var(--dsw-alias-bg-layer-1) 60%, transparent);
  text-align: center;
}
.dsh-snaph-empty-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 52px;
  height: 52px;
  border-radius: 50%;
  color: var(--dsw-alias-brand-primary);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, transparent);
}
.dsh-snaph-empty--error .dsh-snaph-empty-icon { color: var(--dsw-alias-state-error-primary); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent); }
.dsh-snaph-empty h2 { margin: 2px 0 0; color: var(--dsw-alias-label-primary); font-size: 16px; font-weight: 600; line-height: 24px; }
.dsh-snaph-empty p { max-width: 440px; margin: 0; font-size: 13px; line-height: 20px; }
.dsh-snaph-empty .dsh-snaph-btn { margin-top: 8px; }
.dsh-snaph-sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
.dsh-snaph-dialog {
  box-sizing: border-box;
  width: min(560px, calc(100vw - 32px));
  max-width: none;
  max-height: calc(100vh - 32px);
  margin: auto;
  padding: 0;
  overflow: hidden;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 16px;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-overlay);
}
.dsh-snaph-dialog-inner {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 15px;
  max-height: calc(100vh - 34px);
  padding: 24px;
  overflow: auto;
}
.dsh-snaph-dialog-head { display: flex; align-items: flex-start; gap: 12px; }
.dsh-snaph-dialog-icon {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 38px;
  height: 38px;
  border-radius: 50%;
  color: var(--dsw-alias-state-error-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 11%, transparent);
}
.dsh-snaph-dialog-icon--warn { color: var(--dsw-alias-state-warn-primary); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 12%, transparent); }
.dsh-snaph-dialog-icon--success { color: var(--dsw-alias-state-success-primary); background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 12%, transparent); }
.dsh-snaph-dialog-icon--brand { color: var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent); }
.dsh-snaph-dialog-head-copy { min-width: 0; padding-top: 2px; }
.dsh-snaph-dialog h2 { margin: 0; font-size: 17px; font-weight: 600; line-height: 24px; overflow-wrap: anywhere; }
.dsh-snaph-dialog p { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 13px; line-height: 20px; }
.dsh-snaph-target {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px 12px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 10px;
  background: color-mix(in srgb, var(--dsw-alias-bg-layer-2) 75%, transparent);
}
.dsh-snaph-target-label { color: var(--dsw-alias-label-tertiary); font-size: 11px; line-height: 16px; }
.dsh-snaph-target-name { color: var(--dsw-alias-label-primary); font-size: 13px; font-weight: 600; line-height: 20px; overflow-wrap: anywhere; }
.dsh-snaph-target-meta { color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px; }
.dsh-snaph-notice { display: flex; align-items: flex-start; gap: 9px; padding: 10px 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: color-mix(in srgb, var(--dsw-alias-bg-layer-2) 60%, transparent); }
.dsh-snaph-notice--warn {
  border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 30%, var(--dsw-alias-border-l1));
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 8%, var(--dsw-alias-bg-layer-1));
}
.dsh-snaph-notice--success {
  border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 30%, var(--dsw-alias-border-l1));
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 8%, var(--dsw-alias-bg-layer-1));
}
.dsh-snaph-notice-icon { display: inline-flex; flex: none; margin-top: 2px; color: var(--dsw-alias-state-warn-primary); }
.dsh-snaph-notice--success .dsh-snaph-notice-icon { color: var(--dsw-alias-state-success-primary); }
.dsh-snaph-notice-copy { min-width: 0; }
.dsh-snaph-notice-copy strong { display: block; margin-bottom: 1px; color: var(--dsw-alias-label-primary); font-size: 13px; font-weight: 600; line-height: 20px; }
.dsh-snaph-notice-copy p { font-size: 12px; line-height: 19px; }
.dsh-snaph-confirm-field { display: flex; flex-direction: column; gap: 6px; color: var(--dsw-alias-label-primary); font-size: 13px; font-weight: 600; line-height: 20px; }
.dsh-snaph-field-hint { color: var(--dsw-alias-label-tertiary); font-size: 12px; font-weight: 400; line-height: 18px; }
.dsh-snaph-input {
  box-sizing: border-box;
  width: 100%;
  height: 36px;
  margin: 0;
  padding: 0 10px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 8px;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-layer-1);
  font: inherit;
  font-weight: 400;
  letter-spacing: 0.06em;
}
.dsh-snaph-input::placeholder { color: var(--dsw-alias-label-tertiary); letter-spacing: 0.06em; }
.dsh-snaph-input--label, .dsh-snaph-input--label::placeholder { letter-spacing: normal; }
.dsh-snaph-input:focus-visible {
  border-color: var(--dsw-alias-brand-primary);
  outline: 2px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 35%, transparent);
  outline-offset: 1px;
}
.dsh-snaph-dialog-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; margin-top: 1px; }
.dsh-snaph-dialog-error {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 9px 10px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary) 35%, var(--dsw-alias-border-l1));
  border-radius: 8px;
  color: var(--dsw-alias-state-error-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 8%, var(--dsw-alias-bg-layer-1));
  font-size: 12px;
  line-height: 18px;
  overflow-wrap: anywhere;
}
.dsh-snaph-dialog-error-icon { display: inline-flex; flex: none; margin-top: 1px; }
.dsh-snaph-dialog-error-detail { display: block; margin-top: 2px; color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 16px; }
.dsh-snaph-dialog-wait { display: flex; align-items: center; gap: 8px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px; }
@media (max-width: 600px) {
  .dsh-snaph-shell { padding-right: 20px; padding-left: 20px; }
  .dsh-snaph-heading-actions { width: 100%; }
  .dsh-snaph-summary { padding: 12px; }
  .dsh-snaph-details { padding: 11px 12px 13px; }
  .dsh-snaph-session { flex-direction: column; gap: 2px; }
  .dsh-snaph-session-activity { flex-direction: row; align-items: baseline; gap: 6px; text-align: left; }
  .dsh-snaph-dialog-inner { padding: 20px; }
}
@media (prefers-reduced-motion: reduce) {
  .dsh-snaph-spinner { animation: none; }
  .dsh-snaph-chevron { transition: none; }
}
`

    function iconProps(size, className, strokeWidth) {
      return {
        viewBox: '0 0 24 24',
        width: size,
        height: size,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: strokeWidth || 1.7,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
        focusable: 'false',
        ...(className ? { className } : {}),
      }
    }

    function HistoryIcon({ size = 22, className, strokeWidth = 1.8 }) {
      return h('svg', iconProps(size, className, strokeWidth),
        h('path', { d: 'M4.3 10.8a8.4 8.4 0 1 1 1.1 7.5' }),
        h('path', { d: 'M4.1 4.9v5.9h5.9' }),
        h('path', { d: 'M12 7.5v5l3.2 1.9' }),
      )
    }

    function IconArrowLeft({ size = 15 }) {
      return h('svg', iconProps(size), h('path', { d: 'M19 12H5M11 18l-6-6 6-6' }))
    }

    function IconRefresh({ size = 15 }) {
      return h('svg', iconProps(size),
        h('path', { d: 'M20 11a8 8 0 0 0-14.6-4.2M4 3.8v4.7h4.7' }),
        h('path', { d: 'M4 13a8 8 0 0 0 14.6 4.2M20 20.2v-4.7h-4.7' }),
      )
    }

    function IconChevron({ size = 18, className }) {
      return h('svg', { ...iconProps(size, className, 1.8), className }, h('path', { d: 'M9 5.5l6.5 6.5L9 18.5' }))
    }

    function IconClock({ size = 14 }) {
      return h('svg', iconProps(size),
        h('circle', { cx: 12, cy: 12, r: 8.4 }),
        h('path', { d: 'M12 7.2v5l3.2 1.9' }),
      )
    }

    function IconSize({ size = 14 }) {
      return h('svg', iconProps(size),
        h('ellipse', { cx: 12, cy: 5.5, rx: 8, ry: 3 }),
        h('path', { d: 'M4 5.5v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6' }),
        h('path', { d: 'M4 11.5v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6' }),
      )
    }

    function IconSessions({ size = 14 }) {
      return h('svg', iconProps(size),
        h('path', { d: 'M5 5h14a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 19 16h-7.6L6.5 20v-4H5a1.5 1.5 0 0 1-1.5-1.5v-8A1.5 1.5 0 0 1 5 5z' }),
        h('path', { d: 'M8 9h8M8 12h5' }),
      )
    }

    function IconRestore({ size = 14 }) {
      return h('svg', iconProps(size),
        h('path', { d: 'M4.4 9.2A8.2 8.2 0 1 1 5 17.1' }),
        h('path', { d: 'M4 4.4v5.2h5.2' }),
      )
    }

    function IconPlus({ size = 15 }) {
      return h('svg', iconProps(size, undefined, 1.9),
        h('path', { d: 'M12 5v14M5 12h14' }),
      )
    }

    function IconAlert({ size = 16 }) {
      return h('svg', iconProps(size),
        h('path', { d: 'M12 3.5 21.5 20h-19L12 3.5z' }),
        h('path', { d: 'M12 9.2v5' }),
        h('circle', { cx: 12, cy: 17.1, r: 0.8, fill: 'currentColor', stroke: 'none' }),
      )
    }

    function IconCheck({ size = 16 }) {
      return h('svg', iconProps(size, undefined, 2), h('path', { d: 'M4.5 12.5l4.7 4.8L19.5 6.8' }))
    }

    function IconInfo({ size = 15 }) {
      return h('svg', iconProps(size),
        h('circle', { cx: 12, cy: 12, r: 8.5 }),
        h('path', { d: 'M12 10.5v5.2' }),
        h('circle', { cx: 12, cy: 7.6, r: 0.8, fill: 'currentColor', stroke: 'none' }),
      )
    }

    function apiUrl(path) {
      const relative = path.replace(/^\/+/, '')
      if (typeof document === 'undefined') return `/${relative}`
      const url = new URL(relative, document.baseURI)
      return `${url.pathname}${url.search}`
    }

    async function fetchJson(path, options, timeoutMs = REQUEST_TIMEOUT_MS) {
      const controller = new AbortController()
      const timer = window.setTimeout(() => controller.abort(), timeoutMs)
      try {
        const response = await fetch(apiUrl(path), {
          cache: 'no-store',
          credentials: 'same-origin',
          ...options,
          signal: controller.signal,
        })
        let payload = null
        try { payload = await response.json() } catch {}
        if (!response.ok || payload === null || payload.ok !== true) {
          const code = payload && payload.error && typeof payload.error.code === 'string'
            ? payload.error.code : 'http-error'
          const message = payload && payload.error && typeof payload.error.message === 'string'
            ? payload.error.message : `HTTP ${response.status}`
          const error = new Error(message)
          error.code = code
          error.status = response.status
          throw error
        }
        return payload
      } finally {
        window.clearTimeout(timer)
      }
    }

    function makeDateFormatter(localeId) {
      try {
        return new Intl.DateTimeFormat(localeId || undefined, {
          year: 'numeric', month: '2-digit', day: '2-digit',
          hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
        })
      } catch {
        return new Intl.DateTimeFormat(undefined, {
          year: 'numeric', month: '2-digit', day: '2-digit',
          hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
        })
      }
    }

    function formatTime(at, formatter, fallback) {
      if (typeof at !== 'number' || !Number.isFinite(at)) return fallback
      try { return formatter.format(new Date(at)) } catch { return fallback }
    }

    function formatBytes(bytes, localeId, t) {
      if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return t('sizeUnknown')
      const units = [
        ['GB', 1024 * 1024 * 1024],
        ['MB', 1024 * 1024],
        ['KB', 1024],
        ['B', 1],
      ]
      let unit = units[3]
      for (const candidate of units) {
        if (bytes >= candidate[1]) { unit = candidate; break }
      }
      const value = bytes / unit[1]
      const digits = unit[0] === 'B' ? 0 : value < 10 ? 2 : 1
      let number
      try {
        number = new Intl.NumberFormat(localeId || undefined, { maximumFractionDigits: digits }).format(value)
      } catch {
        number = value.toFixed(digits)
      }
      return `${number} ${unit[0]}`
    }

    function formatExactBytes(bytes, localeId, t) {
      if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return ''
      let count
      try { count = new Intl.NumberFormat(localeId || undefined).format(bytes) } catch { count = String(bytes) }
      return t('bytesExact', { count })
    }

    function isoTime(at) {
      if (typeof at !== 'number' || !Number.isFinite(at)) return undefined
      try { return new Date(at).toISOString() } catch { return undefined }
    }

    function describeError(error, t) {
      const key = error && typeof error.code === 'string' ? ERROR_KEYS[error.code] : undefined
      const message = key ? t(key) : t('errorGeneric')
      const detail = error && typeof error.message === 'string' ? error.message : ''
      return { message, detail: detail && detail !== message ? detail : '' }
    }

    function ErrorAlert({ error, t }) {
      if (!error) return null
      const described = describeError(error, t)
      return h('div', { className: 'dsh-snaph-dialog-error', role: 'alert' },
        h('span', { className: 'dsh-snaph-dialog-error-icon' }, h(IconAlert, { size: 14 })),
        h('span', null,
          described.message,
          described.detail ? h('span', { className: 'dsh-snaph-dialog-error-detail' }, described.detail) : null,
        ),
      )
    }

    function SessionRows({ state, onRetry, formatter, t }) {
      if (!state || state.status === 'loading') {
        return h('div', { className: 'dsh-snaph-session-state', role: 'status' },
          h('span', { className: 'dsh-snaph-spinner' }),
          h('span', null, t('sessionsLoading')),
        )
      }
      if (state.status === 'error') {
        return h('div', { className: 'dsh-snaph-session-state dsh-snaph-session-state--error', role: 'alert' },
          h(IconAlert, { size: 14 }),
          h('span', null, t('sessionsFailed')),
          h('button', { type: 'button', className: 'dsh-snaph-btn', onClick: onRetry }, t('retry')),
        )
      }
      const sessions = state.items || []
      if (sessions.length === 0) {
        return h('div', { className: 'dsh-snaph-session-state', role: 'status' }, t('sessionsEmpty'))
      }
      return h('ul', { className: 'dsh-snaph-sessions', 'aria-label': t('detailsTitle') },
        sessions.map(session => {
          const displayTitle = session.title || session.subagentLabel || t('untitled')
          return h('li', { key: session.id, className: 'dsh-snaph-session' },
            h('span', { className: 'dsh-snaph-session-title' }, displayTitle),
            h('span', { className: 'dsh-snaph-session-activity' },
              h('span', { className: 'dsh-snaph-session-activity-label' }, t('lastActivity')),
              h('time', { dateTime: isoTime(session.lastActivityAt) }, formatTime(session.lastActivityAt, formatter, t('timeUnknown'))),
            ),
          )
        }),
      )
    }

    function SnapshotCard({
      snapshot, expanded, highlighted, onToggle, onRestore, sessionsState, onRetrySessions, formatter, localeId, t,
    }) {
      const detailsId = `dsh-snaph-details-${String(snapshot.id).replace(/[^A-Za-z0-9_-]/g, '_')}`
      const timeText = formatTime(snapshot.createdAtMs, formatter, t('timeUnknown'))
      const sizeText = formatBytes(snapshot.sizeBytes, localeId, t)
      const exactBytes = formatExactBytes(snapshot.sizeBytes, localeId, t)
      const badges = []
      if (highlighted) badges.push({ key: 'new', label: t('badgeNew'), className: 'dsh-snaph-badge--new' })
      if (snapshot.automaticBackup) badges.push({ key: 'backup', label: t('badgeBackup'), className: 'dsh-snaph-badge--backup' })
      if (snapshot.baseline) badges.push({ key: 'baseline', label: t('badgeBaseline'), className: 'dsh-snaph-badge--baseline' })
      if (snapshot.invalid) badges.push({ key: 'invalid', label: t('badgeInvalid'), className: 'dsh-snaph-badge--invalid' })

      let dotClass = 'dsh-snaph-dot'
      if (snapshot.invalid) dotClass += ' dsh-snaph-dot--invalid'
      else if (snapshot.automaticBackup) dotClass += ' dsh-snaph-dot--backup'
      else if (snapshot.baseline) dotClass += ' dsh-snaph-dot--baseline'

      let cardClass = 'dsh-snaph-card'
      if (snapshot.automaticBackup) cardClass += ' dsh-snaph-card--backup'
      if (snapshot.invalid) cardClass += ' dsh-snaph-card--invalid'
      if (highlighted) cardClass += ' dsh-snaph-card--new'

      const restoreDisabled = !snapshot.restorable
      const restoreTitle = restoreDisabled ? t('restoreDisabled') : undefined

      return h('li', { className: 'dsh-snaph-entry' },
        h('span', { className: 'dsh-snaph-axis', 'aria-hidden': 'true' }, h('span', { className: dotClass })),
        h('article', { className: cardClass },
          h('div', { className: 'dsh-snaph-summary' },
            h('button', {
              type: 'button',
              className: 'dsh-snaph-expand',
              'aria-expanded': expanded ? 'true' : 'false',
              'aria-controls': detailsId,
              'aria-label': expanded ? t('toggleHide', { name: snapshot.label }) : t('toggleShow', { name: snapshot.label }),
              onClick: onToggle,
            },
              h(IconChevron, { size: 18, className: 'dsh-snaph-chevron' }),
              h('span', { className: 'dsh-snaph-body' },
                h('span', { className: 'dsh-snaph-title-row' },
                  h('span', { className: 'dsh-snaph-title' }, snapshot.label),
                  badges.map(badge => h('span', { key: badge.key, className: `dsh-snaph-badge ${badge.className}` }, badge.label)),
                ),
                h('span', { className: 'dsh-snaph-meta' },
                  h('span', { className: 'dsh-snaph-meta-item' },
                    h(IconClock, { size: 14 }),
                    h('time', { dateTime: isoTime(snapshot.createdAtMs) }, timeText),
                  ),
                  h('span', { className: 'dsh-snaph-meta-item', title: exactBytes || undefined },
                    h(IconSize, { size: 14 }),
                    h('span', null, sizeText),
                  ),
                  h('span', { className: 'dsh-snaph-meta-item' },
                    h(IconSessions, { size: 14 }),
                    h('span', null, t('sessionCount', { count: snapshot.sessionCount })),
                  ),
                ),
              ),
            ),
            h('button', {
              type: 'button',
              className: 'dsh-snaph-btn dsh-snaph-restore',
              disabled: restoreDisabled,
              title: restoreTitle,
              onClick: onRestore,
            },
              h(IconRestore, { size: 14 }),
              t('restore'),
            ),
          ),
          expanded ? h('div', { id: detailsId, className: 'dsh-snaph-details' },
            h('div', { className: 'dsh-snaph-details-head' },
              h('span', { className: 'dsh-snaph-details-title' }, t('detailsTitle')),
              h('span', { className: 'dsh-snaph-details-hint' }, t('detailsHint')),
            ),
            h(SessionRows, {
              state: sessionsState,
              onRetry: onRetrySessions,
              formatter,
              t,
            }),
          ) : null,
        ),
      )
    }

    function ConfirmRestoreDialog({
      snapshot, input, onInput, submitting, accepted, error, onSubmit, onCancel, onClose, formatter, localeId, t,
    }) {
      const dialogRef = useRef(null)
      useEffect(() => {
        const dialog = dialogRef.current
        if (!dialog) return undefined
        if (!dialog.open) {
          try { dialog.showModal() } catch { dialog.setAttribute('open', '') }
        }
        return () => {
          if (dialog.open) {
            try { dialog.close() } catch {}
          }
        }
      }, [])

      const canCancel = !submitting && !accepted
      const handleCancel = event => {
        event.preventDefault()
        if (canCancel) onCancel()
      }
      const handleBackdrop = event => {
        if (event.target === event.currentTarget && canCancel) onCancel()
      }
      const timeText = formatTime(snapshot.createdAtMs, formatter, t('timeUnknown'))
      const sizeText = formatBytes(snapshot.sizeBytes, localeId, t)

      return h('dialog', {
        ref: dialogRef,
        className: 'dsh-snaph-dialog',
        'aria-labelledby': 'dsh-snaph-dialog-title',
        onCancel: handleCancel,
        onClick: handleBackdrop,
      },
        h('div', { className: 'dsh-snaph-dialog-inner' },
          accepted
            ? [
                h('div', { key: 'head', className: 'dsh-snaph-dialog-head' },
                  h('span', { className: 'dsh-snaph-dialog-icon dsh-snaph-dialog-icon--success' }, h(IconCheck, { size: 19 })),
                  h('div', { className: 'dsh-snaph-dialog-head-copy' },
                    h('h2', { id: 'dsh-snaph-dialog-title' }, t('acceptedTitle')),
                  ),
                ),
                h('div', { key: 'accepted', className: 'dsh-snaph-notice dsh-snaph-notice--success', role: 'status' },
                  h('span', { className: 'dsh-snaph-notice-icon' }, h(IconInfo, { size: 15 })),
                  h('div', { className: 'dsh-snaph-notice-copy' },
                    h('strong', null, snapshot.label),
                    h('p', null, t('acceptedBody')),
                  ),
                ),
                h('div', { key: 'actions', className: 'dsh-snaph-dialog-actions' },
                  h('button', { type: 'button', className: 'dsh-snaph-btn', onClick: onClose, autoFocus: true }, t('close')),
                ),
              ]
            : [
                h('div', { key: 'head', className: 'dsh-snaph-dialog-head' },
                  h('span', { className: 'dsh-snaph-dialog-icon' }, h(IconAlert, { size: 19 })),
                  h('div', { className: 'dsh-snaph-dialog-head-copy' },
                    h('h2', { id: 'dsh-snaph-dialog-title' }, t('confirmTitle')),
                  ),
                ),
                h('div', { key: 'target', className: 'dsh-snaph-target' },
                  h('span', { className: 'dsh-snaph-target-label' }, t('confirmTarget')),
                  h('span', { className: 'dsh-snaph-target-name' }, snapshot.label),
                  h('span', { className: 'dsh-snaph-target-meta' }, `${timeText} · ${sizeText} · ${t('sessionCount', { count: snapshot.sessionCount })}`),
                ),
                h('div', { key: 'warning', className: 'dsh-snaph-notice dsh-snaph-notice--warn' },
                  h('span', { className: 'dsh-snaph-notice-icon' }, h(IconAlert, { size: 15 })),
                  h('div', { className: 'dsh-snaph-notice-copy' },
                    h('strong', null, t('confirmWarningTitle')),
                    h('p', null, t('confirmWarningBody')),
                  ),
                ),
                h('div', { key: 'backup', className: 'dsh-snaph-notice' },
                  h('span', { className: 'dsh-snaph-notice-icon', style: { color: 'var(--dsw-alias-state-success-primary)' } }, h(IconCheck, { size: 14 })),
                  h('div', { className: 'dsh-snaph-notice-copy' },
                    h('p', null, t('confirmBackupBody')),
                  ),
                ),
                h('p', { key: 'restart' }, t('confirmRestartBody')),
                h('label', { key: 'field', className: 'dsh-snaph-confirm-field' },
                  t('confirmType'),
                  h('input', {
                    type: 'text',
                    className: 'dsh-snaph-input',
                    value: input,
                    placeholder: t('confirmPlaceholder'),
                    autoComplete: 'off',
                    autoCorrect: 'off',
                    autoCapitalize: 'off',
                    spellCheck: 'false',
                    disabled: submitting,
                    autoFocus: true,
                    onChange: event => onInput(event.target.value),
                    onKeyDown: event => {
                      if (event.key === 'Enter' && input === CONFIRM_PHRASE && !submitting) {
                        event.preventDefault()
                        onSubmit()
                      }
                    },
                  }),
                ),
                h(ErrorAlert, { key: 'error', error, t }),
                h('div', { key: 'actions', className: 'dsh-snaph-dialog-actions' },
                  submitting && h('span', { className: 'dsh-snaph-dialog-wait', role: 'status' },
                    h('span', { className: 'dsh-snaph-spinner' }),
                    t('confirmSubmitting'),
                  ),
                  h('button', {
                    type: 'button',
                    className: 'dsh-snaph-btn dsh-snaph-btn--quiet',
                    disabled: submitting,
                    onClick: onCancel,
                  }, t('cancel')),
                  h('button', {
                    type: 'button',
                    className: 'dsh-snaph-btn dsh-snaph-btn--danger',
                    disabled: submitting || input !== CONFIRM_PHRASE,
                    onClick: onSubmit,
                  }, submitting ? t('confirmSubmitting') : t('confirmSubmit')),
                ),
              ],
        ),
      )
    }

    function CreateSnapshotDialog({ input, onInput, submitting, error, onSubmit, onCancel, t }) {
      const dialogRef = useRef(null)
      useEffect(() => {
        const dialog = dialogRef.current
        if (!dialog) return undefined
        if (!dialog.open) {
          try { dialog.showModal() } catch { dialog.setAttribute('open', '') }
        }
        return () => {
          if (dialog.open) {
            try { dialog.close() } catch {}
          }
        }
      }, [])

      const handleCancel = event => {
        event.preventDefault()
        if (!submitting) onCancel()
      }
      const handleBackdrop = event => {
        if (event.target === event.currentTarget && !submitting) onCancel()
      }

      return h('dialog', {
        ref: dialogRef,
        className: 'dsh-snaph-dialog',
        'aria-labelledby': 'dsh-snaph-create-title',
        onCancel: handleCancel,
        onClick: handleBackdrop,
      },
        h('div', { className: 'dsh-snaph-dialog-inner' },
          h('div', { className: 'dsh-snaph-dialog-head' },
            h('span', { className: 'dsh-snaph-dialog-icon dsh-snaph-dialog-icon--brand' }, h(IconPlus, { size: 19 })),
            h('div', { className: 'dsh-snaph-dialog-head-copy' },
              h('h2', { id: 'dsh-snaph-create-title' }, t('createTitle')),
            ),
          ),
          h('p', null, t('createDescription')),
          h('label', { className: 'dsh-snaph-confirm-field' },
            t('createLabel'),
            h('input', {
              type: 'text',
              className: 'dsh-snaph-input dsh-snaph-input--label',
              value: input,
              placeholder: t('createPlaceholder'),
              maxLength: 80,
              autoComplete: 'off',
              autoCorrect: 'off',
              autoCapitalize: 'off',
              spellCheck: 'false',
              disabled: submitting,
              autoFocus: true,
              onChange: event => onInput(event.target.value),
              onKeyDown: event => {
                if (event.key === 'Enter' && !submitting) {
                  event.preventDefault()
                  onSubmit()
                }
              },
            }),
            h('span', { className: 'dsh-snaph-field-hint' }, t('createDefaultHint')),
          ),
          h('div', { className: 'dsh-snaph-notice' },
            h('span', { className: 'dsh-snaph-notice-icon', style: { color: 'var(--dsw-alias-brand-primary)' } }, h(IconInfo, { size: 15 })),
            h('div', { className: 'dsh-snaph-notice-copy' },
              h('p', null, t('createWaitNote')),
            ),
          ),
          h(ErrorAlert, { error, t }),
          h('div', { className: 'dsh-snaph-dialog-actions' },
            submitting && h('span', { className: 'dsh-snaph-dialog-wait', role: 'status' },
              h('span', { className: 'dsh-snaph-spinner' }),
              t('createSubmitting'),
            ),
            h('button', {
              type: 'button',
              className: 'dsh-snaph-btn dsh-snaph-btn--quiet',
              disabled: submitting,
              onClick: onCancel,
            }, t('cancel')),
            h('button', {
              type: 'button',
              className: 'dsh-snaph-btn dsh-snaph-btn--primary',
              disabled: submitting,
              onClick: onSubmit,
            }, submitting ? t('createSubmitting') : t('createSubmit')),
          ),
        ),
      )
    }

    function SnapshotHistoryPage({ t, onBack, getLocaleId }) {
      const localeId = getLocaleId()
      const formatter = useMemo(() => makeDateFormatter(localeId), [localeId])
      const [snapshots, setSnapshots] = useState(null)
      const [root, setRoot] = useState(DEFAULT_ROOT)
      const [loading, setLoading] = useState(true)
      const [refreshing, setRefreshing] = useState(false)
      const [loadError, setLoadError] = useState(null)
      const [refreshError, setRefreshError] = useState(null)
      const [expanded, setExpanded] = useState(() => new Set())
      const [sessionsById, setSessionsById] = useState({})
      const [restoreTarget, setRestoreTarget] = useState(null)
      const [restoreInput, setRestoreInput] = useState('')
      const [restoreSubmitting, setRestoreSubmitting] = useState(false)
      const [restoreAccepted, setRestoreAccepted] = useState(false)
      const [restoreError, setRestoreError] = useState(null)
      const [createOpen, setCreateOpen] = useState(false)
      const [createLabel, setCreateLabel] = useState('')
      const [createSubmitting, setCreateSubmitting] = useState(false)
      const [createError, setCreateError] = useState(null)
      const [createNotice, setCreateNotice] = useState(null)
      const alive = useRef(true)
      const snapshotsRef = useRef(null)
      const loadSeq = useRef(0)
      const sessionsRef = useRef({})

      useEffect(() => {
        alive.current = true
        return () => { alive.current = false }
      }, [])

      const updateSessions = useCallback(updater => {
        setSessionsById(previous => {
          const next = typeof updater === 'function' ? updater(previous) : updater
          sessionsRef.current = next
          return next
        })
      }, [])

      const loadSnapshots = useCallback(async manual => {
        const seq = ++loadSeq.current
        if (manual) {
          if (snapshotsRef.current === null) setLoading(true)
          else setRefreshing(true)
          setLoadError(null)
          setRefreshError(null)
        }
        try {
          const payload = await fetchJson(`${API_BASE}/snapshots`)
          if (!alive.current || seq !== loadSeq.current) return
          const next = Array.isArray(payload.snapshots) ? payload.snapshots : []
          snapshotsRef.current = next
          setSnapshots(next)
          if (typeof payload.root === 'string' && payload.root) setRoot(payload.root)
          setLoadError(null)
          setRefreshError(null)
          const present = new Set(next.map(snapshot => snapshot.id))
          setExpanded(previous => {
            let changed = false
            const filtered = new Set()
            for (const id of previous) {
              if (present.has(id)) filtered.add(id)
              else changed = true
            }
            return changed ? filtered : previous
          })
          updateSessions(previous => {
            const keys = Object.keys(previous)
            if (keys.every(id => present.has(id))) return previous
            const filtered = {}
            for (const key of keys) if (present.has(key)) filtered[key] = previous[key]
            return filtered
          })
        } catch (error) {
          if (!alive.current || seq !== loadSeq.current) return
          if (snapshotsRef.current === null) setLoadError(error)
          else setRefreshError(error)
        } finally {
          if (alive.current && seq === loadSeq.current) {
            setLoading(false)
            setRefreshing(false)
          }
        }
      }, [updateSessions])

      const loadSessions = useCallback(async id => {
        updateSessions(previous => ({ ...previous, [id]: { status: 'loading', items: [] } }))
        try {
          const payload = await fetchJson(`${API_BASE}/sessions?id=${encodeURIComponent(id)}`)
          if (!alive.current) return
          const items = Array.isArray(payload.sessions) ? payload.sessions : []
          updateSessions(previous => ({ ...previous, [id]: { status: 'ready', items } }))
        } catch (error) {
          if (!alive.current) return
          updateSessions(previous => ({ ...previous, [id]: { status: 'error', items: [], error } }))
        }
      }, [updateSessions])

      useEffect(() => {
        void loadSnapshots(false)
        const poll = window.setInterval(() => { void loadSnapshots(false) }, POLL_MS)
        const onFocus = () => { void loadSnapshots(false) }
        window.addEventListener('focus', onFocus)
        return () => {
          loadSeq.current += 1
          window.clearInterval(poll)
          window.removeEventListener('focus', onFocus)
        }
      }, [loadSnapshots])

      useEffect(() => {
        for (const id of expanded) {
          if (!Object.prototype.hasOwnProperty.call(sessionsById, id)) void loadSessions(id)
        }
      }, [expanded, sessionsById, loadSessions])

      const toggleSnapshot = useCallback(id => {
        setExpanded(previous => {
          const next = new Set(previous)
          if (next.has(id)) next.delete(id)
          else next.add(id)
          return next
        })
      }, [])

      const openRestore = useCallback(snapshot => {
        setRestoreTarget(snapshot)
        setRestoreInput('')
        setRestoreSubmitting(false)
        setRestoreAccepted(false)
        setRestoreError(null)
      }, [])

      const cancelRestore = useCallback(() => {
        if (restoreSubmitting) return
        setRestoreTarget(null)
        setRestoreInput('')
        setRestoreAccepted(false)
        setRestoreError(null)
      }, [restoreSubmitting])

      const closeAccepted = useCallback(() => {
        setRestoreTarget(null)
        setRestoreInput('')
        setRestoreAccepted(false)
        setRestoreError(null)
      }, [])

      const submitRestore = useCallback(async () => {
        if (!restoreTarget || restoreSubmitting || restoreInput !== CONFIRM_PHRASE) return
        setRestoreSubmitting(true)
        setRestoreError(null)
        try {
          await fetchJson(`${API_BASE}/restore`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: restoreTarget.id, confirm: restoreInput }),
          })
          if (!alive.current) return
          setRestoreAccepted(true)
        } catch (error) {
          if (!alive.current) return
          setRestoreError(error)
        } finally {
          if (alive.current) setRestoreSubmitting(false)
        }
      }, [restoreTarget, restoreSubmitting, restoreInput])

      const onRestoreClick = useCallback(snapshot => {
        if (!snapshot.restorable) return
        openRestore(snapshot)
      }, [openRestore])

      const openCreate = useCallback(() => {
        if (createSubmitting) return
        setCreateOpen(true)
        setCreateLabel('')
        setCreateError(null)
        setCreateNotice(null)
      }, [createSubmitting])

      const cancelCreate = useCallback(() => {
        if (createSubmitting) return
        setCreateOpen(false)
        setCreateLabel('')
        setCreateError(null)
      }, [createSubmitting])

      const submitCreate = useCallback(async () => {
        if (createSubmitting) return
        const trimmed = createLabel.trim()
        const labelToSend = trimmed || t('defaultCreateLabel')
        setCreateSubmitting(true)
        setCreateError(null)
        try {
          const payload = await fetchJson(`${API_BASE}/create`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ label: labelToSend }),
          }, CREATE_REQUEST_TIMEOUT_MS)
          if (!alive.current) return
          const created = payload && payload.snapshot ? payload.snapshot : null
          if (created) {
            const next = [created, ...(snapshotsRef.current || []).filter(snapshot => snapshot.id !== created.id)]
            next.sort((left, right) => {
              const leftTime = left.createdAtMs ?? -Infinity
              const rightTime = right.createdAtMs ?? -Infinity
              if (leftTime !== rightTime) return rightTime - leftTime
              return String(right.id).localeCompare(String(left.id), 'en')
            })
            snapshotsRef.current = next
            setSnapshots(next)
          }
          const noticeId = payload && payload.id ? payload.id : created ? created.id : null
          const noticeLabel = created && created.label ? created.label : labelToSend
          setCreateNotice({ id: noticeId, label: noticeLabel })
          setCreateOpen(false)
          setCreateLabel('')
          setCreateError(null)
          await loadSnapshots(false)
        } catch (error) {
          if (!alive.current) return
          setCreateError(error)
        } finally {
          if (alive.current) setCreateSubmitting(false)
        }
      }, [createSubmitting, createLabel, loadSnapshots, t])

      const list = snapshots || []
      const hasContent = snapshots !== null && snapshots.length > 0

      return h('section', { className: 'dsh-snaph-root', 'aria-label': t('title') },
        h('style', null, CSS),
        h('div', { className: 'dsh-snaph-shell' },
          h('header', { className: 'dsh-snaph-heading' },
            h('div', { className: 'dsh-snaph-identity' },
              h('span', { className: 'dsh-snaph-mark', 'aria-hidden': 'true' }, h(HistoryIcon, { size: 23 })),
              h('div', { style: { minWidth: 0 } },
                h('h1', null, t('title')),
                h('p', { className: 'dsh-snaph-subtitle' }, t('subtitle')),
              ),
            ),
            h('div', { className: 'dsh-snaph-heading-actions' },
              h('button', { type: 'button', className: 'dsh-snaph-btn dsh-snaph-btn--quiet', onClick: onBack },
                h(IconArrowLeft, { size: 15 }),
                t('back'),
              ),
              h('button', {
                type: 'button',
                className: 'dsh-snaph-btn',
                disabled: refreshing || loading,
                'aria-busy': refreshing ? 'true' : 'false',
                onClick: () => { void loadSnapshots(true) },
              },
                refreshing ? h('span', { className: 'dsh-snaph-spinner' }) : h(IconRefresh, { size: 15 }),
                refreshing ? t('refreshBusy') : t('refresh'),
              ),
              h('button', {
                type: 'button',
                className: 'dsh-snaph-btn dsh-snaph-btn--primary',
                disabled: createSubmitting,
                'aria-haspopup': 'dialog',
                onClick: openCreate,
              },
                h(IconPlus, { size: 15 }),
                t('create'),
              ),
            ),
          ),

          loading && snapshots === null
            ? h('div', { className: 'dsh-snaph-empty', role: 'status', 'aria-live': 'polite' },
                h('span', { className: 'dsh-snaph-spinner' }),
                h('p', null, t('loading')),
              )
            : loadError && snapshots === null
              ? h('div', { className: 'dsh-snaph-empty dsh-snaph-empty--error', role: 'alert' },
                  h('span', { className: 'dsh-snaph-empty-icon' }, h(IconAlert, { size: 23 })),
                  h('h2', null, t('loadFailedTitle')),
                  h('p', null, t('loadFailedBody')),
                  errorDetail(loadError),
                  h('button', { type: 'button', className: 'dsh-snaph-btn', onClick: () => { void loadSnapshots(true) } },
                    h(IconRefresh, { size: 14 }),
                    t('retry'),
                  ),
                )
              : [
                  refreshError && h('div', { key: 'banner', className: 'dsh-snaph-banner', role: 'alert' },
                    h('span', { className: 'dsh-snaph-banner-icon' }, h(IconAlert, { size: 15 })),
                    h('span', null, t('refreshFailed')),
                    h('button', { type: 'button', className: 'dsh-snaph-btn', onClick: () => { void loadSnapshots(true) } }, t('retry')),
                  ),
                  createNotice && h('div', { key: 'created', className: 'dsh-snaph-banner dsh-snaph-banner--success', role: 'status' },
                    h('span', { className: 'dsh-snaph-banner-icon' }, h(IconCheck, { size: 15 })),
                    h('span', null, t('createSuccess', { label: createNotice.label })),
                    h('button', { type: 'button', className: 'dsh-snaph-btn', onClick: () => { setCreateNotice(null) } }, t('close')),
                  ),
                  hasContent && h('div', { key: 'summary', className: 'dsh-snaph-summary-line' },
                    h('span', { className: 'dsh-snaph-count' }, t('snapshotCount', { count: list.length })),
                    refreshing && h('span', { className: 'dsh-snaph-refreshing', role: 'status' },
                      h('span', { className: 'dsh-snaph-spinner' }),
                      t('refreshBusy'),
                    ),
                  ),
                  !hasContent && !loading
                    ? h('div', { key: 'empty', className: 'dsh-snaph-empty', role: 'status' },
                        h('span', { className: 'dsh-snaph-empty-icon' }, h(HistoryIcon, { size: 25 })),
                        h('h2', null, t('emptyTitle')),
                        h('p', null, t('emptyBody')),
                        h('p', { className: 'dsh-snaph-details-hint' }, root),
                      )
                    : hasContent && h('ol', { key: 'timeline', className: 'dsh-snaph-timeline', 'aria-label': t('timelineLabel') },
                        list.map(snapshot => h(SnapshotCard, {
                          key: snapshot.id,
                          snapshot,
                          expanded: expanded.has(snapshot.id),
                          highlighted: createNotice !== null && createNotice.id === snapshot.id,
                          onToggle: () => toggleSnapshot(snapshot.id),
                          onRestore: () => onRestoreClick(snapshot),
                          sessionsState: sessionsById[snapshot.id],
                          onRetrySessions: () => { void loadSessions(snapshot.id) },
                          formatter,
                          localeId,
                          t,
                        })),
                      ),
                ],
        ),
        restoreTarget && h(ConfirmRestoreDialog, {
          snapshot: restoreTarget,
          input: restoreInput,
          onInput: setRestoreInput,
          submitting: restoreSubmitting,
          accepted: restoreAccepted,
          error: restoreError,
          onSubmit: () => { void submitRestore() },
          onCancel: cancelRestore,
          onClose: closeAccepted,
          formatter,
          localeId,
          t,
        }),
        createOpen && h(CreateSnapshotDialog, {
          input: createLabel,
          onInput: setCreateLabel,
          submitting: createSubmitting,
          error: createError,
          onSubmit: () => { void submitCreate() },
          onCancel: cancelCreate,
          t,
        }),
      )

      function errorDetail(error) {
        if (!error || typeof error.message !== 'string' || !error.message) return null
        return h('p', { style: { color: 'var(--dsw-alias-label-tertiary)', fontSize: '12px', overflowWrap: 'anywhere' } }, error.message)
      }
    }

    function SnapshotHistoryNavIcon({ size }) {
      return h(HistoryIcon, { size, strokeWidth: 1.8 })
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
        }, 'snapshot history: locale dictionaries')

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
          }, SnapshotHistoryPage))

          let disposeSidebar
          try {
            disposeSidebar = ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
              name: 'sidebar.panellist',
              id: PANEL_ID,
              order: 20,
              locale: NS,
              label: () => t('panel'),
            }, SnapshotHistoryNavIcon))
          } catch (error) {
            try { disposeMain() } catch {}
            throw error
          }

          return () => {
            try { disposeSidebar() } catch {}
            try { disposeMain() } catch {}
          }
        }, 'snapshot history: sidebar entry and main page')

        ctx.effect(() => () => {
          try {
            if (ctx.layout.panelInfo.getSnapshot().activePanelId === PANEL_ID) {
              ctx.layout.selectPanel(null)
            }
          } catch {
            // Leaving the conversation untouched is safer than resetting an
            // unrelated selected page during plugin teardown.
          }
        }, 'snapshot history: leave only this plugin panel')
      },
    }
  },
})
