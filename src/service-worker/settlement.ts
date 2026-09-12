import type { NotificationData, PushPayload, SettlementPushPayload } from '../core/types'

export interface OpenNotification {
  readonly tag: string
  readonly data?: NotificationData
  readonly icon?: string
  readonly badge?: string
}

export interface SettlementReplacementOptions {
  readonly tag: string
  readonly body: string
  readonly icon?: string
  readonly badge?: string
  readonly silent: true
  readonly renotify: false
  readonly requireInteraction: false
  readonly data: NotificationData
}

export interface SettlementReplacement {
  readonly title: string
  readonly options: SettlementReplacementOptions
}

export interface SettlementPlan {
  readonly close: ReadonlyArray<string>
  readonly show: SettlementReplacement | null
}

export const isSettlementPayload = (payload: PushPayload): payload is SettlementPushPayload =>
  (payload as SettlementPushPayload).type === 'settlement'
  && typeof (payload as SettlementPushPayload).correlationId === 'string'
  && Array.isArray((payload as SettlementPushPayload).tags)

export const planSettlement = (
  payload: SettlementPushPayload,
  open: ReadonlyArray<OpenNotification>,
): SettlementPlan => {
  const matching = open.filter((notification) => payload.tags.includes(notification.tag))
  if (matching.length === 0) return { close: [], show: null }

  const [first, ...rest] = matching
  return {
    close: rest.map((notification) => notification.tag),
    show: {
      title: payload.title,
      options: {
        tag: first.tag,
        body: payload.body ?? '',
        icon: first.icon,
        badge: first.badge,
        silent: true,
        renotify: false,
        requireInteraction: false,
        data: { url: first.data?.url, settlement: true },
      },
    },
  }
}
