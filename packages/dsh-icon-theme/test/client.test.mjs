import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import vm from 'node:vm'

const CLIENT_URL = new URL('../client.js', import.meta.url)

test('client module registers both locales and the sidebar/main slots without React side effects', async () => {
  const source = await readFile(CLIENT_URL, 'utf8')
  let definition = null
  vm.runInNewContext(source, {
    window: { __ModuleLoader__: { load(value) { definition = value } } },
  }, { filename: 'client.js' })
  assert.equal(definition.id, 'dsh-icon-theme')
  assert.equal(typeof definition.factory, 'function')

  const dictionaries = {}
  const registrations = []
  const effects = []
  const fakeReact = {
    createElement() {},
    Fragment: Symbol('Fragment'),
    useCallback() {},
    useEffect() {},
    useRef() {},
    useState() {},
  }
  const fakeCtx = {
    effect(callback, label) {
      effects.push(label)
      const dispose = callback()
      if (typeof dispose === 'function') dispose()
    },
    locale: {
      register(namespace, language, dictionary) {
        assert.equal(namespace, 'dsh-icon-theme')
        dictionaries[language] = { ...dictionary }
        return () => {}
      },
      bind(namespace) {
        assert.equal(namespace, 'dsh-icon-theme')
        return key => key
      },
      getLocale() { return { active: 'en' } },
    },
    slots: {
      inject(name, callback) {
        assert.ok(name === 'main' || name === 'sidebar.panellist')
        return callback()
      },
      register(options, component) {
        registrations.push({ options, component })
        return () => {}
      },
    },
    layout: {
      selectPanel() {},
      panelInfo: { getSnapshot() { return { activePanelId: null } } },
    },
  }

  const plugin = definition.factory(name => {
    assert.equal(name, 'react')
    return fakeReact
  })
  assert.deepEqual(Array.from(plugin.inject), ['slots', 'layout', 'locale'])
  plugin.apply(fakeCtx)

  assert.deepEqual(Object.keys(dictionaries).sort(), ['en', 'zh'])
  const zhKeys = Object.keys(dictionaries.zh).sort()
  const enKeys = Object.keys(dictionaries.en).sort()
  assert.deepEqual(zhKeys, enKeys)
  assert.equal(dictionaries.en.title, 'Icon theme')
  assert.equal(dictionaries.zh.title, '图标主题')
  assert.match(dictionaries.zh.noteSignature, /数字签名会失效/)
  assert.match(dictionaries.en.noteData, /Chat history, session data, and account files are not touched/)
  assert.match(dictionaries.zh.restoreConfirmBody, /resources\\tray\.ico/)

  for (const match of source.matchAll(/\bt\('([^']+)'/g)) {
    assert.ok(match[1] in dictionaries.en, `missing English UI string: ${match[1]}`)
    assert.ok(match[1] in dictionaries.zh, `missing Chinese UI string: ${match[1]}`)
  }

  const errorMap = source.slice(source.indexOf('const ERROR_KEYS'), source.indexOf('const REASON_KEYS'))
  const reasonMap = source.slice(source.indexOf('const REASON_KEYS'), source.indexOf('const CSS'))
  for (const match of errorMap.matchAll(/:\s*'([^']+)'/g)) {
    assert.ok(match[1] in dictionaries.en && match[1] in dictionaries.zh, `missing error string: ${match[1]}`)
  }
  for (const match of reasonMap.matchAll(/:\s*'([^']+)'/g)) {
    assert.ok(match[1] in dictionaries.en && match[1] in dictionaries.zh, `missing reason string: ${match[1]}`)
  }

  assert.equal(registrations.length, 2)
  const main = registrations.find(registration => registration.options.name === 'main')
  const sidebar = registrations.find(registration => registration.options.name === 'sidebar.panellist')
  assert.equal(main.options.key, 'dsh-icon-theme')
  assert.equal(main.options.locale, 'dsh-icon-theme')
  assert.equal(typeof main.component, 'function')
  const mainProps = main.options.inject()
  assert.equal(typeof mainProps.onBack, 'function')
  assert.equal(mainProps.getLocaleId(), 'en')
  assert.equal(sidebar.options.id, 'dsh-icon-theme')
  assert.equal(sidebar.options.locale, 'dsh-icon-theme')
  assert.equal(sidebar.options.label(), 'panel')
  assert.equal(typeof sidebar.component, 'function')
  assert.equal(effects.length, 3)
  assert.ok(effects.some(label => /sidebar entry and main page/.test(label)))
})

test('client source keeps the owner-only API prefix, file constraints, and token CSS prefix', async () => {
  const source = await readFile(CLIENT_URL, 'utf8')
  assert.match(source, /const API_BASE = '\/dsh-plugin\/dsh-icon-theme'/)
  assert.match(source, /const MAX_ICO_BYTES = 1024 \* 1024/)
  assert.match(source, /accept: '\.ico,image\/x-icon'/)
  assert.match(source, /type: 'file'/)
  assert.match(source, /自定义图标生效中/)
  assert.match(source, /resources\\\\tray\.ico/)
  assert.match(source, /window\.__ModuleLoader__\.load/)
  assert.match(source, /sidebar\.panellist/)
  assert.match(source, /name: 'main'/)
  assert.match(source, /dsh-icon-theme-spinner/)
  assert.doesNotMatch(source, /<script|@deepseek-ai\/[^'"]+\.(?:js|css)|require\(['"](?!react)/)
  assert.ok(Buffer.byteLength(source) < 512 * 1024)
})
