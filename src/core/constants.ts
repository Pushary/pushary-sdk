/**
 * SDK Constants - Immutable configuration values
 */

export const DEFAULT_API_URL = 'https://pushary.com' as const

export const DB_CONFIG = {
  name: 'pushary-data',
  version: 3,
  stores: {
    pending: 'pending',
    retryQueue: 'retry_queue',
    config: 'config',
  },
} as const

export const NAVIGATION_EXPIRY_MS = 5 * 60 * 1000 // 5 minutes

export const RETRY_CONFIG = {
  maxAgeMs: 24 * 60 * 60 * 1000, // 24 hours
  maxAttempts: 3,
} as const

export const MESSAGE_TYPES = {
  navigate: 'PUSHARY_NAVIGATE',
  navigateAck: 'PUSHARY_NAVIGATE_ACK',
  pendingNavigationResult: 'PENDING_NAVIGATION_RESULT',
  getPendingNavigation: 'GET_PENDING_NAVIGATION',
  processRetryQueue: 'PROCESS_RETRY_QUEUE',
  setApiUrl: 'SET_API_URL',
} as const

export const EVENT_TYPES = {
  impression: 'impression',
  click: 'click',
  actionClick: 'action_click',
  dismiss: 'dismiss',
} as const
