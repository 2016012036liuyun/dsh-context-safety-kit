import assert from 'node:assert/strict'
import test from 'node:test'
import { apply } from '../index.js'
import { ROUTE_BASE, createIconTheme } from '../lib/icon-theme.js'

function fakeRequest(method, chunks = []) {
  return {
    method,
    async *[Symbol.asyncIterator]() {
      for (const chunk of chunks) yield Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    },
  }
}

function fakeResponse() {
  return {
    statusCode: null,
    headers: {},
    body: null,
    writableEnded: false,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value },
    end(body) { this.body = body; this.writableEnded = true },
  }
}

const owner = { principal: { kind: 'owner' } }
const member = { principal: { kind: 'member' } }

test('Host activation registers three exact auth-required routes and disposes them', () => {
  const registered = []
  const disposed = []
  let cleanup = null
  const ctx = {
    webServer: {
      register(route) {
        registered.push(route)
        return () => { disposed.push(route.path) }
      },
    },
    effect(callback) { cleanup = callback() },
  }
  apply(ctx)
  assert.deepEqual(registered.map(route => route.path), [
    `${ROUTE_BASE}/status`,
    `${ROUTE_BASE}/apply`,
    `${ROUTE_BASE}/restore`,
  ])
  for (const route of registered) {
    assert.equal(route.kind, 'exact')
    assert.equal(route.auth, 'required')
    assert.equal(typeof route.handler, 'function')
  }
  assert.equal(typeof cleanup, 'function')
  cleanup()
  assert.deepEqual(disposed.sort(), registered.map(route => route.path).sort())
})

test('routes reject non-owner peers and enforce methods', async () => {
  const theme = createIconTheme({ platform: 'linux', dshExe: '/tmp/unused/dsh', home: '/tmp/unused/home' })
  const routes = Object.fromEntries(theme.routes().map(route => [route.path.split('/').at(-1), route]))

  let response = fakeResponse()
  await routes.status.handler(fakeRequest('GET'), response, member)
  assert.equal(response.statusCode, 403)
  assert.equal(JSON.parse(response.body).error.code, 'forbidden')
  assert.equal(response.headers['cache-control'], 'no-store')
  assert.equal(response.headers['x-content-type-options'], 'nosniff')

  response = fakeResponse()
  await routes.apply.handler(fakeRequest('POST', ['{}']), response, member)
  assert.equal(response.statusCode, 403)

  response = fakeResponse()
  await routes.status.handler(fakeRequest('POST'), response, owner)
  assert.equal(response.statusCode, 405)
  assert.equal(response.headers.allow, 'GET')
  assert.equal(JSON.parse(response.body).error.code, 'method-not-allowed')

  response = fakeResponse()
  await routes.apply.handler(fakeRequest('GET'), response, owner)
  assert.equal(response.statusCode, 405)
  assert.equal(response.headers.allow, 'POST')

  response = fakeResponse()
  await routes.restore.handler(fakeRequest('GET'), response, owner)
  assert.equal(response.statusCode, 405)
})

test('owner routes report JSON errors and the Windows-only status', async () => {
  const theme = createIconTheme({ platform: 'linux', dshExe: '/tmp/unused/dsh', home: '/tmp/unused/home' })
  const routes = Object.fromEntries(theme.routes().map(route => [route.path.split('/').at(-1), route]))

  let response = fakeResponse()
  await routes.status.handler(fakeRequest('GET'), response, owner)
  assert.equal(response.statusCode, 200)
  const status = JSON.parse(response.body)
  assert.equal(status.ok, true)
  assert.equal(status.available, false)
  assert.equal(status.reason.code, 'unsupported-platform')
  assert.equal(status.customized, false)
  assert.equal(response.headers['content-type'], 'application/json; charset=utf-8')
  assert.equal(Number(response.headers['content-length']), Buffer.byteLength(response.body))

  response = fakeResponse()
  await routes.apply.handler(fakeRequest('POST', ['{not json']), response, owner)
  assert.equal(response.statusCode, 400)
  assert.equal(JSON.parse(response.body).error.code, 'invalid-json')

  response = fakeResponse()
  await routes.apply.handler(fakeRequest('POST', ['[]']), response, owner)
  assert.equal(response.statusCode, 400)
  assert.equal(JSON.parse(response.body).error.code, 'invalid-request')

  response = fakeResponse()
  await routes.apply.handler(fakeRequest('POST', ['']), response, owner)
  assert.equal(response.statusCode, 400)
  assert.equal(JSON.parse(response.body).error.code, 'invalid-json')

  response = fakeResponse()
  await routes.apply.handler(fakeRequest('POST', ['{}']), response, owner)
  assert.equal(response.statusCode, 501)
  assert.equal(JSON.parse(response.body).error.code, 'unsupported-platform')

  response = fakeResponse()
  await routes.restore.handler(fakeRequest('POST'), response, owner)
  assert.equal(response.statusCode, 501)
  assert.equal(JSON.parse(response.body).error.code, 'unsupported-platform')
})

test('the JSON body limit rejects oversized requests before parsing', async () => {
  const theme = createIconTheme({ platform: 'linux', dshExe: '/tmp/unused/dsh', home: '/tmp/unused/home' })
  const applyRoute = theme.routes().find(route => route.path.endsWith('/apply'))
  const response = fakeResponse()
  const chunks = [Buffer.alloc(1024 * 1024, 0x20), Buffer.alloc(1024 * 1024 + 1, 0x20)]
  await applyRoute.handler(fakeRequest('POST', chunks), response, owner)
  assert.equal(response.statusCode, 413)
  assert.equal(JSON.parse(response.body).error.code, 'request-too-large')
})
