/** Host half of Snapshot history: four owner-only routes over the local snapshot tool. */
import { createSnapshotHistory } from './lib/snapshot-history.js'

export const inject = ['webServer']

/**
 * Register this package's routes as one effect so every route is removed when
 * the bundle unloads. A failure while registering an early route releases the
 * routes already acquired.
 * @param {import('@deepseek-ai/cordis').Context} ctx Host context.
 */
export function apply(ctx) {
  const history = createSnapshotHistory()
  ctx.effect(() => {
    const disposers = []
    try {
      for (const route of history.routes()) {
        disposers.push(ctx.webServer.register(route))
      }
    } catch (error) {
      for (const dispose of disposers.reverse()) {
        try { dispose() } catch {}
      }
      throw error
    }
    return () => {
      for (const dispose of disposers.reverse()) {
        try { dispose() } catch {}
      }
    }
  }, 'snapshot history: owner-only routes')
}
