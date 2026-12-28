import assert from 'node:assert/strict'
import test from 'node:test'
import {
  normalizeWindowsPath, shortcutTargetsExe, splitWindowsCommandLine,
} from '../lib/shortcut-match.js'

const EXE = 'D:\\Apps\\My DSH\\DeepSeek Harness.exe'

test('normalizes Windows paths case-insensitively', () => {
  assert.equal(normalizeWindowsPath('d:/apps/my dsh/deepseek harness.exe'), normalizeWindowsPath(EXE))
  assert.equal(normalizeWindowsPath(`"${EXE}"`), normalizeWindowsPath(EXE))
  assert.equal(normalizeWindowsPath('  '), '')
  assert.equal(normalizeWindowsPath(null), '')
})

test('splits quoted arguments and backslash runs', () => {
  assert.deepEqual(splitWindowsCommandLine(`--flag "${EXE}" --next`),
    ['--flag', EXE, '--next'])
  assert.deepEqual(splitWindowsCommandLine('"a b" plain "a\\"b"'),
    ['a b', 'plain', 'a"b'])
  assert.deepEqual(splitWindowsCommandLine('a\\\\"b c"'), ['a\\b c'])
  assert.deepEqual(splitWindowsCommandLine('"a""b"'), ['a"b'])
  assert.deepEqual(splitWindowsCommandLine('   '), [])
  assert.deepEqual(splitWindowsCommandLine(null), [])
})

test('matches a target that is the exact executable only', () => {
  assert.equal(shortcutTargetsExe({ targetPath: EXE, arguments: '' }, EXE), true)
  assert.equal(shortcutTargetsExe({ targetPath: EXE.toUpperCase(), arguments: '' }, EXE), true)
  assert.equal(shortcutTargetsExe({ targetPath: EXE.replace(/\\/g, '/'), arguments: '' }, EXE), true)
  assert.equal(shortcutTargetsExe({ targetPath: `${EXE}.bak`, arguments: '' }, EXE), false)
  assert.equal(shortcutTargetsExe({ targetPath: 'C:\\Windows\\System32\\notepad.exe', arguments: '' }, EXE), false)
  assert.equal(shortcutTargetsExe({ targetPath: 'C:\\Apps\\My DSH\\DeepSeek Harness.exe.old', arguments: '' }, EXE), false)
  assert.equal(shortcutTargetsExe({ targetPath: '', arguments: '' }, EXE), false)
})

test('matches a quoted executable argument without matching substrings or switches', () => {
  assert.equal(shortcutTargetsExe({
    targetPath: 'C:\\Windows\\System32\\cmd.exe',
    arguments: `/c "${EXE}" --flag`,
  }, EXE), true)
  assert.equal(shortcutTargetsExe({
    targetPath: 'C:\\Windows\\System32\\cmd.exe',
    arguments: `--launch "${EXE}"`,
  }, EXE), true)
  assert.equal(shortcutTargetsExe({
    targetPath: 'C:\\Windows\\System32\\cmd.exe',
    arguments: `/c "${EXE}.bak"`,
  }, EXE), false)
  assert.equal(shortcutTargetsExe({
    targetPath: 'C:\\Windows\\System32\\cmd.exe',
    arguments: `--exe=${EXE}`,
  }, EXE), false)
  assert.equal(shortcutTargetsExe({
    targetPath: 'C:\\Windows\\System32\\cmd.exe',
    arguments: `/c "${EXE}\\..\\other.exe"`,
  }, EXE), false)
  // An unquoted path containing spaces is ambiguous and is deliberately not matched.
  assert.equal(shortcutTargetsExe({
    targetPath: 'C:\\Windows\\System32\\cmd.exe',
    arguments: `--open ${EXE}`,
  }, EXE), false)
})
