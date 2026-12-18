import {
  DEFAULT_API_URL,
  RETRY_CONFIG,
  MESSAGE_TYPES,
  EVENT_TYPES,
} from '../core/constants'
import type {
  NotificationPayload,
  NotificationData,
  PushPayload,
  SettlementPushPayload,
  TrackingData,
  QueuedEvent,
  EventType,
  StoredNotificationContext,
} from '../core/types'
import { isSettlementPayload, planSettlement } from './settlement'
import {
  consumePendingNavigation,
  loadPendingNavigation,
  storePendingNavigation,
  saveApiUrl,
  loadApiUrl,
  saveNotificationContext,
  loadNotificationContext,
  queueEvent,
  getQueuedEvents,
  removeQueuedEvent,
  updateQueuedEvent,
  incrementEventAttempts,
} from '../core/storage'
import {
  sendTrackingRequest,
  buildTrackingRedirectUrl,
  resolveApiUrl,
} from '../core/tracking'
import {
  resolveNotificationUrl,
  buildTrackingData,
} from '../core/navigation'
import { safeJsonParse } from '../core/utils'

declare const self: ServiceWorkerGlobalScope

let cachedApiUrl: string = DEFAULT_API_URL
const NOTIFICATION_CONTEXT_MAX_AGE_MS = 10 * 60 * 1000
const PERMISSIVE_CONTEXT_FALLBACK_MS = 2 * 60 * 1000
const NAVIGATION_ACK_TIMEOUT_MS = 800
let cachedNotificationContext: StoredNotificationContext | null = null
interface NavigationAckWaiter {
  timeoutId: ReturnType<typeof setTimeout>
  resolve: (acked: boolean) => void
}
const navigationAckWaiters = new Map<string, NavigationAckWaiter>()

export const getApiUrl = (data?: NotificationData): string =>
  resolveApiUrl(data as TrackingData | undefined, cachedApiUrl)

export const parsePushPayload = (data: PushMessageData | null): PushPayload => {
  if (!data) {
    return { title: 'New Notification' }
  }

  const parsed = safeJsonParse<PushPayload>(data.text())
  return parsed ?? { title: 'New Notification', body: data.text() }
}

const DEFAULT_VIBRATION: ReadonlyArray<number> = [100, 50, 100]

const arrivesSilently = (payload: NotificationPayload): boolean =>
  payload.silent === true || payload.silentAtNight === true

const vibrationOf = (payload: NotificationPayload): { readonly vibrate?: number[] } =>
  arrivesSilently(payload) ? {} : { vibrate: [...(payload.vibrate ?? DEFAULT_VIBRATION)] }

export const buildNotificationOptions = (
  payload: NotificationPayload
): NotificationOptions & { data: NotificationData } => {
  const notificationData = payload.data ?? {}

  return {
    body: payload.body ?? '',
    icon: payload.icon ?? '/icon-192.png',
    image: payload.image,
    badge: payload.badge ?? '/badge-72.png',
    ...vibrationOf(payload),
    data: {
      url: notificationData.url ?? '/',
      notificationId: notificationData.notificationId,
      subscriberId: notificationData.subscriberId,
      campaignId: notificationData.campaignId,
      siteKey: notificationData.siteKey,
      apiUrl: notificationData.apiUrl ?? DEFAULT_API_URL,
      actions: payload.actions ?? [],
    },
    actions: payload.actions as Array<{ action: string; title: string; icon?: string }> | undefined,
    requireInteraction: payload.requireInteraction ?? false,
    silent: arrivesSilently(payload),
    tag: payload.tag ?? (notificationData.notificationId ? `pushary-${notificationData.notificationId}` : undefined),
    renotify: !arrivesSilently(payload) && payload.renotify === true,
  } as NotificationOptions & { data: NotificationData }
}

const trackWithFallback = async (
  eventType: EventType,
  trackingData: TrackingData
): Promise<boolean> => {
  const success = await sendTrackingRequest(eventType, trackingData).catch(() => false)
  if (success) {
    return true
  }

  await queueEvent(eventType, trackingData).catch(() => {})
  return false
}

export const handleSettlement = async (payload: SettlementPushPayload): Promise<void> => {
  const open = await self.registration.getNotifications()
  const plan = planSettlement(payload, open.map((notification) => ({
    tag: notification.tag,
    data: notification.data as NotificationData | undefined,
    icon: notification.icon ?? undefined,
    badge: notification.badge ?? undefined,
  })))
  for (const notification of open) {
    if (plan.close.includes(notification.tag)) notification.close()
  }
  if (plan.show) {
    await self.registration.showNotification(plan.show.title, plan.show.options as NotificationOptions)
  }
}

export const handlePush = async (event: PushEvent): Promise<void> => {
  const payload = parsePushPayload(event.data)
  if (isSettlementPayload(payload)) {
    await handleSettlement(payload)
    return
  }
  const options = buildNotificationOptions(payload)
  const trackingData = buildTrackingData(options.data, undefined, options.data.url ?? '/') as TrackingData
  const notificationContext: StoredNotificationContext = {
    ...options.data,
    tag: typeof options.tag === 'string' ? options.tag : undefined,
    title: payload.title ?? 'Notification',
    body: payload.body ?? '',
    timestamp: Date.now(),
  }
  cachedNotificationContext = notificationContext
  const persistApiUrl = options.data.apiUrl
    ? saveApiUrl(options.data.apiUrl).then((savedUrl) => {
      cachedApiUrl = savedUrl
    }).catch(() => {})
    : Promise.resolve()
  const persistNotificationContext = saveNotificationContext(notificationContext).catch(() => {})

  await Promise.all([
    persistApiUrl,
    persistNotificationContext,
    self.registration.showNotification(payload.title ?? 'Notification', options),
    trackWithFallback(EVENT_TYPES.impression as EventType, trackingData),
    processRetryQueue(),
  ])
}

const toAbsoluteUrl = (url: string): string => {
  try {
    new URL(url)
    return url
  } catch {
    return new URL(url, self.registration.scope).toString()
  }
}

const getNotificationIdFromTag = (tag?: string): string | undefined => {
  if (!tag) return undefined
  const prefix = 'pushary-'
  if (!tag.startsWith(prefix)) return undefined
  const id = tag.slice(prefix.length).trim()
  return id || undefined
}

const selectWindowClient = (clients: readonly Client[]): WindowClient | undefined => {
  if (clients.length === 0) return undefined

  let target = clients.find(client => (client as WindowClient).focused)
  if (!target) {
    target = clients.find(
      client => (client as WindowClient).visibilityState === 'visible'
    )
  }

  return (target ?? clients[0]) as WindowClient
}

const createNavigationToken = (): string => {
  if (typeof self.crypto?.randomUUID === 'function') {
    return self.crypto.randomUUID()
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

const waitForNavigationAck = (navigationToken: string): Promise<boolean> =>
  new Promise((resolve) => {
    const timeoutId = setTimeout(() => {
      navigationAckWaiters.delete(navigationToken)
      resolve(false)
    }, NAVIGATION_ACK_TIMEOUT_MS)

    navigationAckWaiters.set(navigationToken, {
      timeoutId,
      resolve: (acked: boolean) => {
        clearTimeout(timeoutId)
        navigationAckWaiters.delete(navigationToken)
        resolve(acked)
      },
    })
  })

const resolveNavigationAck = (navigationToken: string): void => {
  const waiter = navigationAckWaiters.get(navigationToken)
  if (!waiter) return
  waiter.resolve(true)
}

const rejectNavigationAck = (navigationToken: string): void => {
  const waiter = navigationAckWaiters.get(navigationToken)
  if (!waiter) return
  waiter.resolve(false)
}

const postNavigateMessageAndAwaitAck = async (
  client: WindowClient,
  trackingRedirectUrl: string,
  navigationToken: string
): Promise<boolean> => {
  const ackPromise = waitForNavigationAck(navigationToken)
  client.postMessage({
    type: MESSAGE_TYPES.navigate,
    url: trackingRedirectUrl,
    navigationToken,
  })
  return ackPromise
}

const openSettledDecision = async (data: NotificationData): Promise<void> => {
  if (!data.url || !self.clients.openWindow) return
  try {
    await self.clients.openWindow(toAbsoluteUrl(data.url))
  } catch {
  }
}

export const handleNotificationClick = async (
  event: NotificationEvent
): Promise<void> => {
  event.notification.close()

  const settledData: NotificationData = event.notification.data ?? {}
  if (settledData.settlement) {
    await openSettledDecision(settledData)
    return
  }

  const notificationIdFromTag = getNotificationIdFromTag(event.notification.tag)
  const rawData: NotificationData = event.notification.data ?? {}
  const storedContext = await loadNotificationContext({
    tag: event.notification.tag || undefined,
    notificationId: notificationIdFromTag,
  }).catch(() => null)
  const contextCandidate = storedContext ?? cachedNotificationContext
  const isContextFresh = !!contextCandidate?.timestamp &&
    Date.now() - contextCandidate.timestamp <= NOTIFICATION_CONTEXT_MAX_AGE_MS
  const needsNotificationIdFallback = !rawData.notificationId && !notificationIdFromTag
  const isPermissiveRecentFallback = !!contextCandidate?.timestamp &&
    Date.now() - contextCandidate.timestamp <= PERMISSIVE_CONTEXT_FALLBACK_MS
  const isContextMatch = !!contextCandidate && (
    (event.notification.tag && contextCandidate.tag === event.notification.tag) ||
    (!!notificationIdFromTag && contextCandidate.notificationId === notificationIdFromTag) ||
    (
      !notificationIdFromTag &&
      contextCandidate.title === event.notification.title &&
      (contextCandidate.body ?? '') === (event.notification.body ?? '')
    )
  )
  const fallbackContext =
    isContextFresh && (isContextMatch || (needsNotificationIdFallback && isPermissiveRecentFallback))
      ? contextCandidate
      : undefined

  const data: NotificationData = {
    ...fallbackContext,
    ...rawData,
    notificationId: rawData.notificationId ?? notificationIdFromTag ?? fallbackContext?.notificationId,
    subscriberId: rawData.subscriberId ?? fallbackContext?.subscriberId,
    campaignId: rawData.campaignId ?? fallbackContext?.campaignId,
    siteKey: rawData.siteKey ?? fallbackContext?.siteKey,
    apiUrl: rawData.apiUrl ?? fallbackContext?.apiUrl,
    actions: rawData.actions ?? fallbackContext?.actions,
    url: rawData.url ?? fallbackContext?.url ?? '/',
  }
  const action = event.action

  if (action === 'dismiss') {
    const trackingData = buildTrackingData(data, action, data.url ?? '/') as TrackingData
    await trackWithFallback(EVENT_TYPES.dismiss as EventType, trackingData)
    return
  }

  const apiUrl = getApiUrl(data)
  const rawUrl = resolveNotificationUrl(data, action)
  const url = toAbsoluteUrl(rawUrl)
  const trackingData = buildTrackingData(data, action, url) as TrackingData

  const clickEventType = action ? EVENT_TYPES.actionClick : EVENT_TYPES.click
  const trackingRedirectUrl = buildTrackingRedirectUrl(url, trackingData, apiUrl)
  const navigationToken = createNavigationToken()

  await Promise.all([
    trackWithFallback(clickEventType as EventType, trackingData),
    storePendingNavigation(trackingRedirectUrl, trackingData, navigationToken).catch(() => null),
  ])

  const controlledClients = await self.clients.matchAll({ type: 'window' })
  const controlledClient = selectWindowClient(controlledClients)

  if (controlledClient) {
    try {
      const focused = await controlledClient.focus()

      const isSameOrigin = (() => {
        try { return new URL(trackingRedirectUrl).origin === self.location.origin }
        catch { return false }
      })()

      if (isSameOrigin) {
        const navigated = await focused.navigate(trackingRedirectUrl)
        if (navigated) {
          await consumePendingNavigation()
          return
        }
      }

      const acked = await postNavigateMessageAndAwaitAck(
        focused,
        trackingRedirectUrl,
        navigationToken
      )
      if (acked) {
        await consumePendingNavigation()
        return
      }
    } catch {
      rejectNavigationAck(navigationToken)
      // focus() failed - client may be frozen (iOS background); fall through
    }
  } else {
    const allClients = await self.clients.matchAll({
      type: 'window',
      includeUncontrolled: true,
    })
    const anyClient = selectWindowClient(allClients)

    if (anyClient) {
      try {
        const acked = await postNavigateMessageAndAwaitAck(
          anyClient,
          trackingRedirectUrl,
          navigationToken
        )
        if (acked) {
          await consumePendingNavigation()
          return
        }
      } catch {
        rejectNavigationAck(navigationToken)
        // postMessage failed - fall through
      }
    }
  }

  if (self.clients.openWindow) {
    try {
      await self.clients.openWindow(trackingRedirectUrl)
      await consumePendingNavigation()
    } catch {
      try {
        await self.clients.openWindow(url)
        await consumePendingNavigation()
      } catch {
        // All navigation methods failed; pending navigation in IndexedDB
        // will be consumed when the PWA wakes via visibilitychange/pageshow
      }
    }
  }
}

export const handleNotificationClose = async (
  event: NotificationEvent
): Promise<void> => {
  const data: NotificationData = event.notification.data ?? {}
  if (data.settlement) return
  const trackingData = buildTrackingData(data, undefined, data.url ?? '/') as TrackingData
  await trackWithFallback(EVENT_TYPES.dismiss as EventType, trackingData)
}

const isEventExpiredOrExhausted = (event: QueuedEvent): boolean =>
  Date.now() - event.timestamp > RETRY_CONFIG.maxAgeMs ||
  event.attempts >= RETRY_CONFIG.maxAttempts

const processQueuedEvent = async (event: QueuedEvent): Promise<void> => {
  if (event.id === undefined) return

  if (isEventExpiredOrExhausted(event)) {
    await removeQueuedEvent(event.id)
    return
  }

  const success = await sendTrackingRequest(
    event.eventType as EventType,
    event.data
  )

  if (success) {
    await removeQueuedEvent(event.id)
  } else {
    await updateQueuedEvent(incrementEventAttempts(event))
  }
}

export const processRetryQueue = async (): Promise<void> => {
  try {
    const events = await getQueuedEvents()
    if (events.length === 0) return
    await Promise.all(events.map(processQueuedEvent))
  } catch {
  }
}

export const handleMessage = async (event: ExtendableMessageEvent): Promise<void> => {
  const { type, apiUrl, navigationToken } = event.data ?? {}

  switch (type) {
    case MESSAGE_TYPES.navigateAck:
      if (typeof navigationToken === 'string' && navigationToken) {
        resolveNavigationAck(navigationToken)
        const pendingNavigation = await loadPendingNavigation().catch(() => null)
        if (pendingNavigation?.navigationToken === navigationToken) {
          await consumePendingNavigation().catch(() => null)
        }
      }
      break

    case MESSAGE_TYPES.getPendingNavigation: {
      const pendingData = await consumePendingNavigation()
      if (event.source) {
        (event.source as Client).postMessage({
          type: MESSAGE_TYPES.pendingNavigationResult,
          data: pendingData,
        })
      }
      break
    }

    case MESSAGE_TYPES.processRetryQueue:
      await processRetryQueue()
      break

    case MESSAGE_TYPES.setApiUrl:
      if (apiUrl) {
        cachedApiUrl = await saveApiUrl(apiUrl)
      }
      break
  }
}

export const handleActivate = async (): Promise<void> => {
  await self.clients.claim()
  const storedUrl = await loadApiUrl()
  if (storedUrl) {
    cachedApiUrl = storedUrl
  }
  await processRetryQueue()
}

export const handlePushSubscriptionChange = async (
  event: PushSubscriptionChangeEvent
): Promise<void> => {
  try {
    const subscription = await self.registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: event.oldSubscription?.options?.applicationServerKey,
    })

    const apiUrl = cachedApiUrl || DEFAULT_API_URL

    await fetch(`${apiUrl}/api/v1/subscription-change`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        oldEndpoint: event.oldSubscription?.endpoint,
        oldKeys: event.oldSubscription?.toJSON().keys,
        newSubscription: subscription.toJSON(),
      }),
      keepalive: true,
    })
  } catch {
  }
}
