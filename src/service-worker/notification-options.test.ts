import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { buildNotificationOptions } from './handlers'
import type { NotificationPayload } from '../core/types'

const shown = (payload: NotificationPayload): Record<string, unknown> => ({ ...buildNotificationOptions(payload) })

const ownerNotice = {
  title: 'Pushary',
  body: 'Open Pushary to review your updates.',
  tag: 'pushary-n-1',
  data: { notificationId: 'n-1', url: 'https://pushary.com/agent/live/refresh?site=site' },
}

describe('how a push payload is shown', () => {
  it('shows a push marked silentAtNight without sound, vibration or renotify', () => {
    const options = shown({ ...ownerNotice, silentAtNight: true, renotify: true })
    assert.equal(options.silent, true)
    assert.equal('vibrate' in options, false)
    assert.equal(options.renotify, false)
    assert.equal(options.body, ownerNotice.body)
    assert.equal(options.tag, ownerNotice.tag)
  })

  it('shows an ordinary push with sound and the default vibration, as before', () => {
    const options = shown(ownerNotice)
    assert.equal(options.silent, false)
    assert.deepEqual(options.vibrate, [100, 50, 100])
    assert.equal(options.renotify, false)
  })

  it('drops the vibration from a push marked silent, which browsers refuse to show with one', () => {
    const options = shown({ ...ownerNotice, silent: true, vibrate: [200] })
    assert.equal(options.silent, true)
    assert.equal('vibrate' in options, false)
  })

  it('keeps a sender vibration and renotify on a push that is not silent', () => {
    const options = shown({ ...ownerNotice, vibrate: [200], renotify: true, silentAtNight: false })
    assert.deepEqual(options.vibrate, [200])
    assert.equal(options.renotify, true)
    assert.equal(options.silent, false)
  })
})
