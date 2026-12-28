/** Host half of Icon theme: three owner-only routes for Windows icon replacement. */
import { createIconTheme } from './lib/icon-theme.js'

export const inject = ['webServer']

/**
 * Register all routes as one effect so unloading the bundle removes them.
 * @param {import('@deepseek-ai/cordis').Context} ctx Host context.
 */
export function apply(ctx) {
  const theme = createIconTheme()
  ctx.effect(() => {
    const disposers = []
    try {
      for (const route of theme.routes()) disposers.push(ctx.webServer.register(route))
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
  }, 'icon theme: owner-only routes')
}
