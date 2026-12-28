/**
 * Pure matching rules for shortcuts. Only a link whose target is this exact
 * executable, or whose command-line arguments contain this executable as a
 * complete argument, is considered a DSH launcher.
 */
import { win32 as pathWin32 } from 'node:path'

/**
 * Normalize a Windows path for case-insensitive comparison.
 * @param {unknown} value
 */
export function normalizeWindowsPath(value) {
  if (typeof value !== 'string') return ''
  let text = value.trim()
  if (text.length >= 2 && text.startsWith('"') && text.endsWith('"')) text = text.slice(1, -1)
  if (!text) return ''
  let normalized = pathWin32.normalize(text)
  if (normalized.length > 3) normalized = normalized.replace(/[\\/]+$/, '')
  return normalized.toLowerCase()
}

/**
 * Split a Windows command line using the CommandLineToArgvW quoting rules for
 * arguments (backslash/quote runs and doubled quotes inside quoted runs).
 * @param {unknown} commandLine
 * @returns {string[]}
 */
export function splitWindowsCommandLine(commandLine) {
  if (typeof commandLine !== 'string' || commandLine.length === 0) return []
  const input = commandLine
  const tokens = []
  let index = 0
  while (index < input.length) {
    while (index < input.length && /\s/.test(input[index])) index += 1
    if (index >= input.length) break
    let token = ''
    let quoted = false
    while (index < input.length) {
      const character = input[index]
      if (!quoted && /\s/.test(character)) break
      if (character === '\\') {
        let count = 0
        while (index < input.length && input[index] === '\\') {
          count += 1
          index += 1
        }
        if (index < input.length && input[index] === '"') {
          token += '\\'.repeat(Math.floor(count / 2))
          if (count % 2 === 1) {
            token += '"'
            index += 1
          } else if (quoted && input[index + 1] === '"') {
            token += '"'
            index += 2
          } else {
            quoted = !quoted
            index += 1
          }
        } else {
          token += '\\'.repeat(count)
        }
      } else if (character === '"') {
        if (quoted && input[index + 1] === '"') {
          token += '"'
          index += 2
        } else {
          quoted = !quoted
          index += 1
        }
      } else {
        token += character
        index += 1
      }
    }
    tokens.push(token)
  }
  return tokens
}

/**
 * @param {{targetPath?: unknown, arguments?: unknown}} shortcut
 * @param {string} exePath
 */
export function shortcutTargetsExe(shortcut, exePath) {
  if (!shortcut || typeof shortcut !== 'object') return false
  const expected = normalizeWindowsPath(exePath)
  if (!expected) return false
  if (normalizeWindowsPath(shortcut.targetPath) === expected) return true
  return splitWindowsCommandLine(shortcut.arguments).some(token => normalizeWindowsPath(token) === expected)
}
