import { DEFAULT_API_URL, MESSAGE_TYPES } from '../core/constants'
import type { PusharyConfig, NotificationData, PendingNavigation } from '../core/types'
import { consumePendingNavigation } from '../core/storage'
import { navigateToUrl, cleanPushParams, isNavigationValid } from '../core/navigation'
import { getDeviceInfo, isPushSupported } from '../core/device'
import { urlBase64ToUint8Array, createLogger, noop } from '../core/utils'
import {
  resolveBannerConfig,
  isDismissed,
  setDismissed,
  fetchSiteConfig,
  isIOS,
  createBannerElement,
  showBanner,
  hideBanner,
  openSubscribePopup,
} from './banner'

export interface PusharyInstance {
  /** Resolves after initialization; rejects if registration or setup fails. */
  readonly ready: Promise<void>
  readonly promptForPermission: () => Promise<PushSubscription | null>
  readonly subscribe: () => Promise<PushSubscription | null>
  readonly unsubscribe: () => Promise<void>
  readonly setExternalId: (externalId: string) => Promise<void>
  readonly setTags: (tags: Record<string, string>) => Promise<void>
  readonly processRetryQueue: () => Promise<void>
  readonly isSupported: () => boolean
}

interface State {
  swRegistration: ServiceWorkerRegistration | null
}

const SERVICE_WORKER_PATH = '/pushary-sw.js'
const SERVICE_WORKER_URL = `${SERVICE_WORKER_PATH}?v=20260305-ios-bg-nav-ack1`

const createState = (): State => ({ swRegistration: null })

const applyDefaults = (config: PusharyConfig): Readonly<Required<Omit<PusharyConfig, 'onNotificationClick'>> & Pick<PusharyConfig, 'onNotificationClick'>> =>
  Object.freeze({
    siteKey: config.siteKey,
    apiUrl: config.apiUrl ?? DEFAULT_API_URL,
    autoPrompt: config.autoPrompt ?? true,
    promptDelay: config.promptDelay ?? 3000,
    banner: config.banner ?? true,
    debug: config.debug ?? false,
    onSubscribe: config.onSubscribe ?? noop,
    onPermissionDenied: config.onPermissionDenied ?? noop,
    onNotSupported: config.onNotSupported ?? noop,
    onNotificationClick: config.onNotificationClick,
  })

const handleNavigation = (
  url: string,
  data: NotificationData | PendingNavigation | undefined,
  onNotificationClick: PusharyConfig['onNotificationClick']
): void => {
  if (onNotificationClick) {
    const shouldNavigate = onNotificationClick(url, data as NotificationData)
    if (shouldNavigate === false) return
  }
  navigateToUrl(url)
}

const sendNavigationAck = (
  navigationToken: unknown,
  source: MessageEventSource | null
): void => {
  if (typeof navigationToken !== 'string' || !navigationToken) return

  const payload = {
    type: MESSAGE_TYPES.navigateAck,
    navigationToken,
  }

  if (source && 'postMessage' in source) {
    try {
      (source as { postMessage: (message: unknown) => void }).postMessage(payload)
      return
    } catch {
    }
  }

  if (navigator.serviceWorker.controller) {
    navigator.serviceWorker.controller.postMessage(payload)
    return
  }

  navigator.serviceWorker.ready.then((registration) => {
    registration.active?.postMessage(payload)
  }).catch(() => {})
}

const setupNavigationListener = (
  log: ReturnType<typeof createLogger>,
  onNotificationClick: PusharyConfig['onNotificationClick']
): void => {
  if (!navigator.serviceWorker) return

  navigator.serviceWorker.addEventListener('message', (event) => {
    const { type, url, data, navigationToken } = event.data ?? {}

    if (type === MESSAGE_TYPES.navigate && url) {
      sendNavigationAck(navigationToken, event.source)
      log('Received navigation message:', url)
      consumePendingNavigation().catch(() => {})
      handleNavigation(url, data, onNotificationClick)
    }

    if (type === MESSAGE_TYPES.pendingNavigationResult && data) {
      const pending = data as PendingNavigation & { useRedirect?: boolean; originalUrl?: string }
      if (pending.useRedirect && pending.url) {
        log('Navigating to redirect endpoint for tracking:', pending.url)
        navigateToUrl(pending.url)
      } else if (isNavigationValid(pending) && pending.url) {
        log('Processing pending navigation from message:', pending.url)
        handleNavigation(pending.url, pending, onNotificationClick)
      }
    }
  })

  log('Navigation listener set up')
}

const delay = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms))

const tryConsumePendingNavigation = async (
  log: ReturnType<typeof createLogger>,
  onNotificationClick: PusharyConfig['onNotificationClick'],
  retries = 3,
  delayMs = 100
): Promise<boolean> => {
  for (let attempt = 0; attempt < retries; attempt++) {
    if (attempt > 0) {
      await delay(delayMs * attempt)
    }
    
    try {
      const pending = await consumePendingNavigation()
      if (pending?.url && isNavigationValid(pending)) {
        log('Found pending navigation:', pending.url)
        handleNavigation(pending.url, pending, onNotificationClick)
        return true
      }
    } catch (error) {
      log('Error checking pending navigation (attempt ' + (attempt + 1) + '):', error)
    }
  }
  return false
}

const handlePendingNavigation = async (
  log: ReturnType<typeof createLogger>,
  onNotificationClick: PusharyConfig['onNotificationClick']
): Promise<void> => {
  const newUrl = cleanPushParams(
    new URLSearchParams(window.location.search),
    window.location.pathname
  )
  if (newUrl) {
    window.history.replaceState({}, '', newUrl)
  }

  await tryConsumePendingNavigation(log, onNotificationClick)
}

const setupVisibilityHandler = (
  log: ReturnType<typeof createLogger>,
  onNotificationClick: PusharyConfig['onNotificationClick']
): void => {
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible') return

    log('App became visible, checking for pending navigation')
    await delay(200)
    await tryConsumePendingNavigation(log, onNotificationClick, 4, 200)
  })
}

const configureServiceWorker = (
  registration: ServiceWorkerRegistration,
  apiUrl: string,
  log: ReturnType<typeof createLogger>
): void => {
  const sendConfig = (): void => {
    const targets = [
      navigator.serviceWorker.controller,
      registration.active,
      registration.waiting,
      registration.installing,
    ]
    const sentWorkers = new Set<ServiceWorker>()

    for (const worker of targets) {
      if (!worker || sentWorkers.has(worker)) continue
      worker.postMessage({
        type: MESSAGE_TYPES.setApiUrl,
        apiUrl,
      })
      sentWorkers.add(worker)
    }

    if (sentWorkers.size > 0) {
      log('Configured service worker with API URL:', apiUrl)
    }
  }

  sendConfig()
  navigator.serviceWorker.addEventListener('controllerchange', sendConfig, { once: true })
}

const registerServiceWorker = async (
  state: State,
  apiUrl: string,
  log: ReturnType<typeof createLogger>
): Promise<ServiceWorkerRegistration> => {
  try {
    const registration = await navigator.serviceWorker.register(SERVICE_WORKER_URL)
    state.swRegistration = registration
    log('Service Worker registered')

    await registration.update().catch(() => {})
    await navigator.serviceWorker.ready
    configureServiceWorker(registration, apiUrl, log)

    return registration
  } catch (error) {
    log('Service Worker registration failed:', error)
    throw error
  }
}

const fetchVapidKey = async (apiUrl: string, siteKey: string): Promise<string> => {
  const response = await fetch(`${apiUrl}/api/v1/vapid-key?siteKey=${siteKey}`)
  if (!response.ok) {
    throw new Error(`Failed to fetch VAPID key: ${response.status}`)
  }
  const { vapidPublicKey } = await response.json()
  if (!vapidPublicKey) {
    throw new Error('No VAPID key configured for this site')
  }
  return vapidPublicKey
}

const sendSubscriptionToServer = async (
  subscription: PushSubscription,
  apiUrl: string,
  siteKey: string
): Promise<void> => {
  const subscriptionData = subscription.toJSON()
  const deviceInfo = getDeviceInfo(navigator)

  const response = await fetch(`${apiUrl}/api/v1/subscribe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      siteKey,
      endpoint: subscriptionData.endpoint,
      p256dhKey: subscriptionData.keys?.p256dh,
      authKey: subscriptionData.keys?.auth,
      ...deviceInfo,
    }),
  })

  if (!response.ok) {
    throw new Error(`Failed to register subscription: ${response.status}`)
  }
}

const createSubscribe = (
  state: State,
  config: ReturnType<typeof applyDefaults>,
  log: ReturnType<typeof createLogger>
) => async (): Promise<PushSubscription | null> => {
  if (!state.swRegistration) {
    await registerServiceWorker(state, config.apiUrl, log)
  }

  try {
    const vapidPublicKey = await fetchVapidKey(config.apiUrl, config.siteKey)
    
    const subscription = await state.swRegistration!.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
    })

    await sendSubscriptionToServer(subscription, config.apiUrl, config.siteKey)

    log('Subscribed successfully')
    config.onSubscribe(subscription)

    return subscription
  } catch (error) {
    log('Subscription error:', error)
    throw error
  }
}

const createPromptForPermission = (
  subscribe: () => Promise<PushSubscription | null>,
  config: ReturnType<typeof applyDefaults>,
  log: ReturnType<typeof createLogger>
) => async (): Promise<PushSubscription | null> => {
  if (Notification.permission === 'granted') {
    return subscribe()
  }

  if (Notification.permission === 'denied') {
    log('Permission previously denied')
    config.onPermissionDenied()
    return null
  }

  try {
    const permission = await Notification.requestPermission()

    if (permission === 'granted') {
      return subscribe()
    }

    log('Permission denied')
    config.onPermissionDenied()
    return null
  } catch (error) {
    log('Permission request error:', error)
    config.onPermissionDenied()
    return null
  }
}

const createUnsubscribe = (
  state: State,
  config: ReturnType<typeof applyDefaults>,
  log: ReturnType<typeof createLogger>
) => async (): Promise<void> => {
  if (!state.swRegistration) return

  try {
    const subscription = await state.swRegistration.pushManager.getSubscription()

    if (subscription) {
      await subscription.unsubscribe()

      await fetch(`${config.apiUrl}/api/v1/unsubscribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          siteKey: config.siteKey,
          endpoint: subscription.endpoint,
        }),
      })

      log('Unsubscribed')
    }
  } catch (error) {
    log('Unsubscribe error:', error)
  }
}

const createSetExternalId = (
  state: State,
  config: ReturnType<typeof applyDefaults>
) => async (externalId: string): Promise<void> => {
  if (!state.swRegistration) throw new Error('Pushary is not initialized')

  const subscription = await state.swRegistration.pushManager.getSubscription()

  if (!subscription) throw new Error('Subscribe before setting identity or tags')
  const response = await fetch(`${config.apiUrl}/api/v1/identify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      siteKey: config.siteKey,
      endpoint: subscription.endpoint,
      externalId,
    }),
  })
  if (!response.ok) throw new Error(`Pushary subscriber update failed: ${response.status}`)
}

const createSetTags = (
  state: State,
  config: ReturnType<typeof applyDefaults>
) => async (tags: Record<string, string>): Promise<void> => {
  if (!state.swRegistration) throw new Error('Pushary is not initialized')

  const subscription = await state.swRegistration.pushManager.getSubscription()

  if (!subscription) throw new Error('Subscribe before setting identity or tags')
  const response = await fetch(`${config.apiUrl}/api/v1/tags`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      siteKey: config.siteKey,
      endpoint: subscription.endpoint,
      tags,
    }),
  })
  if (!response.ok) throw new Error(`Pushary subscriber update failed: ${response.status}`)
}

const createProcessRetryQueue = (
  state: State,
  log: ReturnType<typeof createLogger>
) => async (): Promise<void> => {
  if (!state.swRegistration) return

  if ('sync' in state.swRegistration) {
    try {
      await (state.swRegistration as ServiceWorkerRegistration & { sync: { register: (tag: string) => Promise<void> } }).sync.register('pushary-retry-queue')
      log('Registered background sync for retry queue')
      return
    } catch (err) {
      log('Background sync not available:', err)
    }
  }

  navigator.serviceWorker.controller?.postMessage({
    type: MESSAGE_TYPES.processRetryQueue,
  })
  log('Triggered retry queue processing via message')
}

const registerPeriodicSync = async (
  state: State,
  log: ReturnType<typeof createLogger>
): Promise<void> => {
  if (!state.swRegistration) return

  if ('periodicSync' in state.swRegistration) {
    try {
      const status = await navigator.permissions.query({
        name: 'periodic-background-sync' as PermissionName,
      })

      if (status.state === 'granted') {
        await (state.swRegistration as ServiceWorkerRegistration & { periodicSync: { register: (tag: string, options: { minInterval: number }) => Promise<void> } }).periodicSync.register('pushary-retry-queue', {
          minInterval: 60 * 60 * 1000,
        })
        log('Registered periodic background sync')
      }
    } catch (err) {
      log('Periodic sync not available:', err)
    }
  }
}

const initBanner = async (
  config: ReturnType<typeof applyDefaults>,
  subscribe: () => Promise<PushSubscription | null>,
  promptForPermission: () => Promise<PushSubscription | null>,
  log: ReturnType<typeof createLogger>
): Promise<void> => {
  const clientBannerConfig = resolveBannerConfig(config.banner)
  if (!clientBannerConfig) return

  if (isDismissed(clientBannerConfig.dismissDuration)) {
    log('Banner dismissed, skipping')
    return
  }

  log('Fetching site config for banner')
  const siteConfig = await fetchSiteConfig(config.apiUrl, config.siteKey)
  const ios = isIOS()

  const serverBanner = siteConfig.banner ?? {}
  const clientOverrides = typeof config.banner === 'object' ? config.banner : {}
  const bannerConfig = Object.freeze({
    ...clientBannerConfig,
    style: clientOverrides.style ?? serverBanner.style ?? clientBannerConfig.style,
    theme: clientOverrides.theme ?? serverBanner.theme ?? clientBannerConfig.theme,
    corner: clientOverrides.corner ?? serverBanner.corner ?? clientBannerConfig.corner,
    position: clientOverrides.position ?? serverBanner.position ?? clientBannerConfig.position,
  }) as Required<import('../core/types').BannerConfig>

  const banner = createBannerElement(siteConfig, bannerConfig, {
    onAllow: async () => {
      if (ios && siteConfig.subscribeUrl) {
        log('iOS detected, opening subscribe popup')
        await openSubscribePopup(siteConfig.subscribeUrl)
      } else {
        log('Prompting for permission from banner click')
        const permission = await Notification.requestPermission()
        if (permission !== 'granted') throw new Error('Permission not granted')
        subscribe().catch((err) => log('Background subscription error:', err))
      }
    },
    onDismiss: () => {
      log('Banner dismissed by user')
      setDismissed()
      hideBanner(banner, true)
    },
  })

  document.body.appendChild(banner)
  setTimeout(() => showBanner(banner), bannerConfig.delay)
  log('Banner injected, will show after', bannerConfig.delay, 'ms')
}

const initialize = async (
  state: State,
  config: ReturnType<typeof applyDefaults>,
  log: ReturnType<typeof createLogger>,
  subscribe: () => Promise<PushSubscription | null>,
  promptForPermission: () => Promise<PushSubscription | null>
): Promise<void> => {
  const pushSupported = isPushSupported()
  const iosDevice = isIOS()

  if (!pushSupported && !iosDevice) {
    log('Push notifications not supported')
    config.onNotSupported()
    return
  }

  log('Initializing with site key:', config.siteKey)

  try {
    if (pushSupported) {
      await registerServiceWorker(state, config.apiUrl, log)
    }
    setupNavigationListener(log, config.onNotificationClick)
    setupVisibilityHandler(log, config.onNotificationClick)
    await handlePendingNavigation(log, config.onNotificationClick)

    if (pushSupported && Notification.permission === 'granted') {
      await subscribe()
      await registerPeriodicSync(state, log)
      return
    }

    if (pushSupported && Notification.permission === 'denied') {
      log('Permission previously denied')
      config.onPermissionDenied()
      await registerPeriodicSync(state, log)
      return
    }

    const bannerConfig = resolveBannerConfig(config.banner)
    if (bannerConfig) {
      await initBanner(config, subscribe, promptForPermission, log)
    } else if (config.autoPrompt && pushSupported) {
      setTimeout(() => promptForPermission(), config.promptDelay)
    }

    if (pushSupported) {
      await registerPeriodicSync(state, log)
    }
  } catch (error) {
    log('Initialization error:', error)
    throw error
  }
}

export const createPushary = (inputConfig: PusharyConfig): PusharyInstance => {
  const config = applyDefaults(inputConfig)
  const log = createLogger('[Pushary]', config.debug)
  const state = createState()

  const subscribe = createSubscribe(state, config, log)
  const promptForPermission = createPromptForPermission(subscribe, config, log)
  const unsubscribe = createUnsubscribe(state, config, log)
  const setExternalId = createSetExternalId(state, config)
  const setTags = createSetTags(state, config)
  const processRetryQueue = createProcessRetryQueue(state, log)

  const ready = initialize(state, config, log, subscribe, promptForPermission)
  // A later subscribe() can recover from failed initialization. Setters check
  // current registration/subscription state after initialization has settled.
  const initializationFinished = ready.catch(() => {})

  return Object.freeze({
    promptForPermission,
    subscribe,
    unsubscribe,
    ready,
    setExternalId: async (externalId: string) => { await initializationFinished; await setExternalId(externalId) },
    setTags: async (tags: Record<string, string>) => { await initializationFinished; await setTags(tags) },
    processRetryQueue,
    isSupported: isPushSupported,
  })
}
