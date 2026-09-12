import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { createPushary } from './pushary'

test('identity waits for initialization and tag HTTP failures reject', async () => {
  const names = ['navigator', 'window', 'Notification', 'document', 'fetch'] as const
  const saved = names.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const)
  const requests: string[] = []
  let release!: (value: unknown) => void
  const registration = new Promise(resolve => { release = resolve })
  const subscription = { endpoint: 'https://push.invalid/device' }
  const reg = { update: async () => {}, active: { postMessage() {} }, pushManager: { getSubscription: async () => subscription } }
  const globals = {
    navigator: { userAgent: 'Chrome', language: 'en', serviceWorker: { register: () => registration, ready: Promise.resolve(reg), addEventListener() {}, controller: null } },
    window: { PushManager: {}, Notification: {}, location: { search: '', pathname: '/' }, history: { replaceState() {} } },
    Notification: { permission: 'denied' }, document: { addEventListener() {} },
    fetch: async (url: string) => { requests.push(url); return Response.json({}, { status: url.endsWith('/tags') ? 500 : 200 }) },
  }
  for (const [name, value] of Object.entries(globals)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
  try {
    const sdk = createPushary({ siteKey: 'pk_test', autoPrompt: false, banner: false })
    const identifying = sdk.setExternalId('customer')
    release(reg)
    await identifying
    assert.ok(requests.some(url => url.endsWith('/identify')), 'identity must not silently disappear during registration')
    await assert.rejects(sdk.setTags({ plan: 'pro' }), /500/)
  } finally {
    for (const [name, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor)
      else Reflect.deleteProperty(globalThis, name)
    }
  }
})


test('subscriber updates recover after initialization fails and subscribe succeeds', async () => {
  const saved = ['navigator', 'window', 'Notification', 'document', 'fetch'].map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const)
  let recovered = false
  const requests: string[] = []
  const subscription = { endpoint: 'https://push.invalid/device', toJSON: () => ({ endpoint: 'https://push.invalid/device', keys: { p256dh: 'key', auth: 'auth' } }) }
  const reg = { update: async () => {}, active: { postMessage() {} }, pushManager: { subscribe: async () => subscription, getSubscription: async () => subscription } }
  const globals = {
    navigator: { userAgent: 'Chrome', language: 'en', serviceWorker: { register: async () => reg, ready: Promise.resolve(reg), addEventListener() {}, controller: null } },
    window: { PushManager: {}, Notification: {}, location: { search: '', pathname: '/' }, history: { replaceState() {} } },
    Notification: { permission: 'granted' }, document: { addEventListener() {} },
    fetch: async (url: string) => { requests.push(url); return Response.json({ vapidPublicKey: 'AAAA' }, { status: recovered ? 200 : 503 }) },
  }
  for (const [name, value] of Object.entries(globals)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
  try {
    const sdk = createPushary({ siteKey: 'pk_test', autoPrompt: false, banner: false })
    await assert.rejects(sdk.ready, /503/)
    recovered = true
    await sdk.subscribe()
    await sdk.setExternalId('customer')
    await sdk.setTags({ plan: 'pro' })
    assert.ok(requests.some(url => url.endsWith('/identify')))
    assert.ok(requests.some(url => url.endsWith('/tags')))
  } finally {
    for (const [name, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor)
      else Reflect.deleteProperty(globalThis, name)
    }
  }
})
