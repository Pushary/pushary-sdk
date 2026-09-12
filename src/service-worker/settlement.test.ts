import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { SettlementPushPayload } from '../core/types'
import { isSettlementPayload, planSettlement } from './settlement'

const settlement = (over: Partial<SettlementPushPayload> = {}): SettlementPushPayload => ({
  type: 'settlement',
  correlationId: 'cid-1',
  tags: ['pushary-n-1'],
  status: 'resolved',
  title: 'Approved from the Pushary app',
  body: 'Deploy?',
  ...over,
})

describe('telling a settlement from a notification', () => {
  it('recognises the settlement shape and nothing else', () => {
    assert.equal(isSettlementPayload(settlement()), true)
    assert.equal(isSettlementPayload({ title: 'Deploy?', body: 'Allow?' }), false)
    assert.equal(isSettlementPayload({ type: 'settlement' } as never), false)
  })
})

describe('what a settlement does to the cards on screen', () => {
  it('shows nothing when the card is already gone', () => {
    assert.deepEqual(planSettlement(settlement(), []), { close: [], show: null })
    assert.deepEqual(planSettlement(settlement(), [{ tag: 'pushary-other' }]), { close: [], show: null })
  })

  it('replaces the live card in place, silently, with the decision link kept', () => {
    const plan = planSettlement(settlement(), [
      { tag: 'pushary-n-1', data: { url: 'https://pushary.com/decide/cid-1?sig=s', notificationId: 'n-1' }, icon: '/icon.png', badge: '/badge.png' },
    ])
    assert.deepEqual(plan.close, [])
    assert.equal(plan.show?.title, 'Approved from the Pushary app')
    assert.equal(plan.show?.options.tag, 'pushary-n-1')
    assert.equal(plan.show?.options.body, 'Deploy?')
    assert.equal(plan.show?.options.silent, true)
    assert.equal(plan.show?.options.renotify, false)
    assert.equal(plan.show?.options.requireInteraction, false)
    assert.equal(plan.show?.options.icon, '/icon.png')
    assert.deepEqual(plan.show?.options.data, { url: 'https://pushary.com/decide/cid-1?sig=s', settlement: true })
    assert.equal('actions' in (plan.show?.options ?? {}), false)
  })

  it('closes every other card for the same decision and leaves unrelated ones alone', () => {
    const plan = planSettlement(settlement({ tags: ['pushary-n-1', 'pushary-n-2'] }), [
      { tag: 'pushary-n-2' },
      { tag: 'pushary-n-1' },
      { tag: 'pushary-n-9' },
    ])
    assert.equal(plan.show?.options.tag, 'pushary-n-2')
    assert.deepEqual(plan.close, ['pushary-n-1'])
  })

  it('renders a withdrawn or expired ending without a body when none was sent', () => {
    const plan = planSettlement(settlement({ status: 'expired', title: 'Expired', body: undefined }), [{ tag: 'pushary-n-1' }])
    assert.equal(plan.show?.options.body, '')
  })
})
