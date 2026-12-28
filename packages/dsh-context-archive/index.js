/**
 * dsh-context-archive Host plugin.
 *
 * Watches live DSH Sessions, captures their event snapshots at hook boundaries,
 * and queues one archive writer per Session. It never selects a particular
 * Session or machine path: the archive root and optional Session allowlist
 * come from the environment, and each Session gets its own safe directory.
 */
import {
  localTime,
  parseSessionFilter,
  physicalHeaderLine,
  recordArchiveFailure,
  resolveArchiveRoot,
  sessionArchiveDir,
  syncArchive,
} from './lib/archive-sync.js'

export const inject = ['sessions']
export const name = 'dsh-context-archive'

const PREFIX = '[dsh-context-archive] '
const TRIGGER_REASONS = {
  'turn/end': 'turn-end',
  'compaction/start': 'compaction-start',
  'compaction/end': 'compaction-end',
}

function triggerOf(event) {
  const data = event && event.data && typeof event.data === 'object' ? event.data : {}
  return {
    type: event && typeof event.type === 'string' ? event.type : 'unknown',
    seq: event && Number.isInteger(event.seq) ? event.seq : null,
    time: event && event.time != null ? event.time : null,
    turn: typeof data.turn === 'number' ? data.turn : null,
    compactionId: typeof data.compactionId === 'string' ? data.compactionId : null,
  }
}

function errorText(error) {
  const text = error && error.message ? error.message : String(error)
  return text.replace(/\s+/g, ' ').trim()
}

/**
 * Register hooks and activation catch-up. Environment configuration is read
 * here, at plugin application time. All work on a Session is queued in arrival
 * order; different Sessions have independent queues.
 */
export function apply(ctx) {
  let disposed = false
  const states = new Map()

  const warn = message => {
    try {
      if (ctx.logger && typeof ctx.logger.warn === 'function') ctx.logger.warn(PREFIX + message)
    } catch {
      // A broken logger must never turn an archive failure into a host failure.
    }
  }
  const info = message => {
    try {
      if (ctx.logger && typeof ctx.logger.info === 'function') ctx.logger.info(PREFIX + message)
    } catch {
      // Logging is diagnostic only.
    }
  }

  let archiveRoot
  let sessionFilter
  try {
    archiveRoot = resolveArchiveRoot(process.env)
    sessionFilter = parseSessionFilter(process.env.DSH_CONTEXT_ARCHIVE_SESSIONS)
  } catch (error) {
    warn('could not initialize archive configuration: ' + errorText(error))
    return
  }

  function qualifies(session, context) {
    if (!session || typeof session.id !== 'string' || session.id.length === 0) {
      warn('ignoring ' + context + ': session has no valid id')
      return false
    }
    if (sessionFilter && !sessionFilter.has(session.id)) return false
    if (typeof session.readEvents !== 'function' || !Number.isInteger(session.seq) || session.seq < 0) {
      warn('ignoring ' + context + ' for ' + session.id + ': session cannot provide an event snapshot')
      return false
    }
    return true
  }

  function recordFailure(archiveDir, sessionId, reason, error) {
    warn(reason + ' failed for ' + sessionId + ': ' + errorText(error))
    try {
      recordArchiveFailure({ archiveDir, sessionId, reason, error })
    } catch (reportError) {
      warn('could not record the failure for ' + sessionId + ': ' + errorText(reportError))
    }
  }

  /**
   * Snapshot synchronously at the event boundary, then return without waiting
   * for disk work. For compaction/start, the promise keeps the pre-summary
   * half-open range even if summary/replacement events are appended later.
   */
  function enqueue(reason, session, trigger) {
    if (disposed || !qualifies(session, 'event (' + reason + ')')) return
    let archiveDir
    let headerLine
    let snapshot
    try {
      archiveDir = sessionArchiveDir(archiveRoot, session.id)
      // Validate and freeze the immutable header before taking the event range.
      headerLine = physicalHeaderLine(session.header)
      const seq = session.seq
      if (!Number.isInteger(seq) || seq < 0) throw new TypeError('session.seq must be a non-negative integer')
      snapshot = Promise.resolve(session.readEvents(0, seq))
    } catch (error) {
      recordFailure(archiveDir, session.id, reason, error)
      return
    }

    const task = { reason, trigger, archiveDir, headerLine, snapshot }
    let state = states.get(session.id)
    if (!state) {
      state = { running: false, queue: [] }
      states.set(session.id, state)
    }
    state.queue.push(task)
    startDrain(session.id)
  }

  function startDrain(sessionId) {
    void drain(sessionId).catch(error => {
      warn('queue worker failed for ' + sessionId + ': ' + errorText(error))
    })
  }

  async function drain(sessionId) {
    const state = states.get(sessionId)
    if (!state || state.running || disposed) return
    state.running = true
    try {
      while (!disposed) {
        const task = state.queue.shift()
        if (!task) break
        try {
          const events = await task.snapshot
          if (disposed) break
          if (!Array.isArray(events)) throw new TypeError('session.readEvents(0, session.seq) did not resolve to an event array')
          const result = syncArchive({
            archiveDir: task.archiveDir,
            headerLine: task.headerLine,
            events,
            reason: task.reason,
            trigger: task.trigger,
          })
          info('synced ' + result.eventCount + ' events / ' + result.turns + ' turns ('
            + task.reason + ', seq ' + result.lastSeq + ') for ' + sessionId)
        } catch (error) {
          recordFailure(task.archiveDir, sessionId, task.reason, error)
        }
      }
    } finally {
      state.running = false
      if (disposed || state.queue.length === 0) {
        if (states.get(sessionId) === state) states.delete(sessionId)
      } else {
        startDrain(sessionId)
      }
    }
  }

  ctx.on('session/event', (session, event) => {
    try {
      if (disposed || !event || typeof event.type !== 'string') return
      const reason = TRIGGER_REASONS[event.type]
      if (!reason) return
      enqueue(reason, session, triggerOf(event))
    } catch (error) {
      warn('event handler failed: ' + errorText(error))
    }
  })

  ctx.effect(() => () => {
    disposed = true
    for (const state of states.values()) state.queue.length = 0
    states.clear()
  }, 'dsh-context-archive: clear pending session queues')

  // Catch up every loaded Session when available. A missing list API must not
  // prevent live event archiving; later hooks still work.
  try {
    if (!ctx.sessions || typeof ctx.sessions.list !== 'function') {
      warn('ctx.sessions.list() is unavailable; waiting for session/event instead of activation catch-up')
      return
    }
    const loaded = ctx.sessions.list()
    if (!Array.isArray(loaded)) {
      warn('ctx.sessions.list() did not return an array; waiting for session/event instead of activation catch-up')
      return
    }
    const seen = new Set()
    for (const session of loaded) {
      if (disposed) break
      if (!qualifies(session, 'activation catch-up')) continue
      if (seen.has(session.id)) continue
      seen.add(session.id)
      enqueue('plugin-activated', session, {
        type: 'plugin-activated',
        seq: null,
        time: null,
        turn: null,
        compactionId: null,
        atLocal: localTime(),
      })
    }
  } catch (error) {
    warn('could not enumerate loaded sessions on activation: ' + errorText(error))
  }
}
