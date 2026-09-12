
import {
  handlePush,
  handleNotificationClick,
  handleNotificationClose,
  handleMessage,
  handleActivate,
  handlePushSubscriptionChange,
  processRetryQueue,
} from '../service-worker/handlers'
declare const self: ServiceWorkerGlobalScope

self.addEventListener('install', () => {
  self.skipWaiting()
})
    
self.addEventListener('activate', (event) => {
  event.waitUntil(handleActivate())
})

self.addEventListener('push', (event) => {
  if (!event.data) return
  event.waitUntil(handlePush(event))
})

self.addEventListener('notificationclick', (event) => {
  event.waitUntil(handleNotificationClick(event))
})

self.addEventListener('notificationclose', (event) => {
  event.waitUntil(handleNotificationClose(event))
})

self.addEventListener('pushsubscriptionchange', ((event: PushSubscriptionChangeEvent) => {
  event.waitUntil(handlePushSubscriptionChange(event))
}) as EventListener)

self.addEventListener('message', (event) => {
  event.waitUntil(handleMessage(event))
})

interface SyncEvent extends ExtendableEvent {
  tag: string
}

interface PeriodicSyncEvent extends ExtendableEvent {
  tag: string
}

self.addEventListener('sync', ((event: SyncEvent) => {
  if (event.tag === 'pushary-retry-queue') {
    event.waitUntil(processRetryQueue())
  }
}) as EventListener)

self.addEventListener('periodicsync', ((event: PeriodicSyncEvent) => {
  if (event.tag === 'pushary-retry-queue') {
    event.waitUntil(processRetryQueue())
  }
}) as EventListener)

