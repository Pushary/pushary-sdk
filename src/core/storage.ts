import { DB_CONFIG } from './constants'
import type {
  PendingNavigation,
  QueuedEvent,
  TrackingData,
  StoredNotificationContext,
} from './types'

const LAST_NOTIFICATION_CONTEXT_KEY = 'lastNotificationContext'
const notificationContextTagKey = (tag: string): string => `notificationContext:tag:${tag}`
const notificationContextIdKey = (notificationId: string): string => `notificationContext:id:${notificationId}`

const promisifyRequest = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

export const openDatabase = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_CONFIG.name, DB_CONFIG.version)

    request.onerror = () => reject(request.error)
    request.onsuccess = () => resolve(request.result)

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result

      if (!db.objectStoreNames.contains(DB_CONFIG.stores.pending)) {
        db.createObjectStore(DB_CONFIG.stores.pending, { keyPath: 'id' })
      }

      if (!db.objectStoreNames.contains(DB_CONFIG.stores.retryQueue)) {
        const store = db.createObjectStore(DB_CONFIG.stores.retryQueue, {
          keyPath: 'id',
          autoIncrement: true,
        })
        store.createIndex('timestamp', 'timestamp', { unique: false })
      }

      if (!db.objectStoreNames.contains(DB_CONFIG.stores.config)) {
        db.createObjectStore(DB_CONFIG.stores.config, { keyPath: 'key' })
      }
    }
  })

const withTransaction = async <T>(
  storeName: string,
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => Promise<T>
): Promise<T> => {
  const db = await openDatabase()
  try {
    const tx = db.transaction(storeName, mode)
    const store = tx.objectStore(storeName)
    const result = await operation(store)
    return result
  } finally {
    db.close()
  }
}

export const saveApiUrl = async (apiUrl: string): Promise<string> => {
  await withTransaction(DB_CONFIG.stores.config, 'readwrite', async (store) => {
    await promisifyRequest(store.put({ key: 'apiUrl', value: apiUrl }))
  })
  return apiUrl
}

export const loadApiUrl = async (): Promise<string | null> => {
  const result = await withTransaction(DB_CONFIG.stores.config, 'readonly', async (store) => {
    const data = await promisifyRequest(store.get('apiUrl'))
    return data?.value ?? null
  })
  return result
}

export const createPendingNavigation = (
  url: string,
  data: TrackingData,
  navigationToken?: string
): PendingNavigation => ({
  id: 'pending_nav',
  url,
  navigationToken,
  notificationId: data.notificationId,
  subscriberId: data.subscriberId,
  campaignId: data.campaignId,
  siteKey: data.siteKey,
  actionId: data.actionId,
  timestamp: Date.now(),
})

export const storePendingNavigation = async (
  url: string,
  data: TrackingData,
  navigationToken?: string
): Promise<PendingNavigation> => {
  const navigation = createPendingNavigation(url, data, navigationToken)
  await withTransaction(DB_CONFIG.stores.pending, 'readwrite', async (store) => {
    await promisifyRequest(store.put(navigation))
  })
  return navigation
}

export const loadPendingNavigation = async (): Promise<PendingNavigation | null> => {
  const result = await withTransaction(DB_CONFIG.stores.pending, 'readonly', async (store) => {
    const data = await promisifyRequest(store.get('pending_nav'))
    return (data as PendingNavigation) ?? null
  })
  return result
}

export const consumePendingNavigation = async (): Promise<PendingNavigation | null> => {
  const result = await withTransaction(DB_CONFIG.stores.pending, 'readwrite', async (store) => {
    const data = await promisifyRequest(store.get('pending_nav'))
    if (data) {
      await promisifyRequest(store.delete('pending_nav'))
    }
    return (data as PendingNavigation) ?? null
  })
  return result
}

export const createQueuedEvent = (
  eventType: string,
  data: TrackingData
): Omit<QueuedEvent, 'id'> => ({
  eventType,
  data: {
    notificationId: data.notificationId,
    subscriberId: data.subscriberId,
    campaignId: data.campaignId,
    siteKey: data.siteKey,
    actionId: data.actionId,
    url: data.url,
    apiUrl: data.apiUrl,
  },
  timestamp: Date.now(),
  attempts: 0,
})

export const queueEvent = async (
  eventType: string,
  data: TrackingData
): Promise<void> => {
  const event = createQueuedEvent(eventType, data)
  await withTransaction(DB_CONFIG.stores.retryQueue, 'readwrite', async (store) => {
    await promisifyRequest(store.add(event))
  })
}

export const getQueuedEvents = async (): Promise<ReadonlyArray<QueuedEvent>> => {
  const events = await withTransaction(DB_CONFIG.stores.retryQueue, 'readonly', async (store) => {
    return promisifyRequest(store.getAll())
  })
  return Object.freeze(events)
}

export const removeQueuedEvent = async (id: number): Promise<void> => {
  await withTransaction(DB_CONFIG.stores.retryQueue, 'readwrite', async (store) => {
    await promisifyRequest(store.delete(id))
  })
}

export const incrementEventAttempts = (event: QueuedEvent): QueuedEvent => ({
  ...event,
  attempts: event.attempts + 1,
})

export const updateQueuedEvent = async (event: QueuedEvent): Promise<void> => {
  await withTransaction(DB_CONFIG.stores.retryQueue, 'readwrite', async (store) => {
    await promisifyRequest(store.put(event))
  })
}

export const saveNotificationContext = async (
  context: StoredNotificationContext
): Promise<StoredNotificationContext> => {
  await withTransaction(DB_CONFIG.stores.config, 'readwrite', async (store) => {
    await promisifyRequest(store.put({ key: LAST_NOTIFICATION_CONTEXT_KEY, value: context }))

    if (context.tag) {
      await promisifyRequest(store.put({ key: notificationContextTagKey(context.tag), value: context }))
    }

    if (context.notificationId) {
      await promisifyRequest(
        store.put({ key: notificationContextIdKey(context.notificationId), value: context })
      )
    }
  })

  return context
}

export const loadNotificationContext = async (
  options: { tag?: string; notificationId?: string } = {}
): Promise<StoredNotificationContext | null> => {
  const { tag, notificationId } = options

  return withTransaction(DB_CONFIG.stores.config, 'readonly', async (store) => {
    if (tag) {
      const byTag = await promisifyRequest(store.get(notificationContextTagKey(tag)))
      if (byTag?.value) return byTag.value as StoredNotificationContext
    }

    if (notificationId) {
      const byId = await promisifyRequest(store.get(notificationContextIdKey(notificationId)))
      if (byId?.value) return byId.value as StoredNotificationContext
    }

    const latest = await promisifyRequest(store.get(LAST_NOTIFICATION_CONTEXT_KEY))
    return (latest?.value as StoredNotificationContext | undefined) ?? null
  })
}
