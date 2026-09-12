import { DEFAULT_API_URL } from './constants'
import type { TrackingData, EventType } from './types'

export const buildTrackingBody = (
  eventType: EventType,
  data: TrackingData
): Readonly<Record<string, unknown>> =>
  Object.freeze({
    eventType,
    notificationId: data.notificationId,
    subscriberId: data.subscriberId,
    campaignId: data.campaignId,
    siteKey: data.siteKey,
    actionId: data.actionId,
    url: data.url,
  })

export const resolveApiUrl = (
  data: TrackingData | undefined,
  cachedUrl?: string
): string => data?.apiUrl ?? cachedUrl ?? DEFAULT_API_URL

export const sendTrackingRequest = async (
  eventType: EventType,
  data: TrackingData
): Promise<boolean> => {
  const apiUrl = resolveApiUrl(data)
  const body = buildTrackingBody(eventType, data)

  try {
    const response = await fetch(`${apiUrl}/api/v1/track`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      keepalive: true,
    })
    return response.ok
  } catch {
    return false
  }
}

export const buildTrackingRedirectUrl = (
  targetUrl: string,
  data: TrackingData,
  apiUrl: string
): string => {
  const redirectUrl = new URL('/api/v1/redirect', apiUrl)

  redirectUrl.searchParams.set('url', targetUrl)

  if (data.siteKey) {
    redirectUrl.searchParams.set('sk', data.siteKey)
  }
  if (data.notificationId) {
    redirectUrl.searchParams.set('nid', data.notificationId)
  }
  if (data.campaignId) {
    redirectUrl.searchParams.set('cid', data.campaignId)
  }
  if (data.subscriberId) {
    redirectUrl.searchParams.set('sid', data.subscriberId)
  }
  if (data.actionId) {
    redirectUrl.searchParams.set('aid', data.actionId)
  }

  return redirectUrl.toString()
}

export const sendTrackingWithTimeout = async (
  eventType: EventType,
  data: TrackingData,
  timeoutMs: number = 2000
): Promise<boolean> => {
  try {
    const result = await Promise.race([
      sendTrackingRequest(eventType, data),
      new Promise<'timeout'>((resolve) =>
        setTimeout(() => resolve('timeout'), timeoutMs)
      ),
    ])
    return result !== 'timeout' && result === true
  } catch {
    return false
  }
}
