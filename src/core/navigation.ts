import { NAVIGATION_EXPIRY_MS } from './constants'
import type { PendingNavigation, NotificationData, NotificationAction } from './types'

export const isExternalUrl = (url: string, origin: string): boolean => {
  try {
    const targetUrl = new URL(url, origin)
    return targetUrl.origin !== origin
  } catch {
    return false
  }
}

export const isNavigationValid = (pending: PendingNavigation): boolean => {
  if (!pending.timestamp) return false
  return Date.now() - pending.timestamp < NAVIGATION_EXPIRY_MS
}

export const resolveNotificationUrl = (
  data: NotificationData,
  action?: string
): string => {
  const defaultUrl = data.url ?? '/'        
  if (!action || !data.actions) {
    return defaultUrl
  }

  const actionData = data.actions.find(
    (a: NotificationAction) => a.action === action
  )
  
  return actionData?.url ?? defaultUrl
}

export const buildTrackingData = (
  data: NotificationData,
  action: string | undefined,
  url: string
): Readonly<{
  notificationId?: string
  subscriberId?: string
  campaignId?: string
  siteKey?: string
  apiUrl?: string
  actionId?: string
  url: string
}> =>
  Object.freeze({
    notificationId: data.notificationId,
    subscriberId: data.subscriberId,
    campaignId: data.campaignId,
    siteKey: data.siteKey,
    apiUrl: data.apiUrl,
    actionId: action,
    url,
  })

export const cleanPushParams = (
  searchParams: URLSearchParams,
  pathname: string
): string | undefined => {
  if (searchParams.get('_pn') !== '1') {
    return undefined
  }

  const newParams = new URLSearchParams(searchParams)
  newParams.delete('_pn')

  return newParams.toString()
    ? `${pathname}?${newParams.toString()}`
    : pathname
}

export const navigateToUrl = (url: string): void => {
  window.location.href = url
}

