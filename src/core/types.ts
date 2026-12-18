export interface BannerConfig {
  readonly delay?: number
  readonly position?: 'bottom' | 'top'
  readonly corner?: 'bottom-right' | 'bottom-left'
  readonly style?: 'popover' | 'bar'
  readonly theme?: 'light' | 'dark'
  readonly dismissDuration?: number
}

export interface SiteConfig {
  readonly name: string
  readonly slug: string
  readonly logoUrl: string | null
  readonly subscribeUrl: string
  readonly branding: {
    readonly primaryColor: string
    readonly headline: string | null
    readonly description: string | null
    readonly buttonText: string
  }
  readonly banner?: {
    readonly style?: 'popover' | 'bar'
    readonly theme?: 'light' | 'dark'
    readonly corner?: 'bottom-right' | 'bottom-left'
    readonly position?: 'bottom' | 'top'
  }
}

export interface PusharyConfig {
  readonly siteKey: string
  readonly apiUrl?: string
  readonly autoPrompt?: boolean
  readonly promptDelay?: number
  readonly banner?: boolean | BannerConfig
  readonly debug?: boolean
  readonly onSubscribe?: (subscription: PushSubscription) => void
  readonly onPermissionDenied?: () => void
  readonly onNotSupported?: () => void
  readonly onNotificationClick?: (url: string, data: NotificationData) => boolean | void
}

export interface NotificationData {
  readonly url?: string
  readonly settlement?: boolean
  readonly notificationId?: string
  readonly subscriberId?: string
  readonly campaignId?: string
  readonly siteKey?: string
  readonly apiUrl?: string
  readonly actionId?: string
  readonly actions?: ReadonlyArray<NotificationAction>
}

export interface NotificationAction {
  readonly action: string
  readonly title: string
  readonly url?: string
}

export interface PendingNavigation {
  readonly id: string
  readonly url: string
  readonly navigationToken?: string
  readonly notificationId?: string
  readonly subscriberId?: string
  readonly campaignId?: string
  readonly siteKey?: string
  readonly actionId?: string
  readonly timestamp: number
}

export interface QueuedEvent {
  readonly id?: number
  readonly eventType: string
  readonly data: TrackingData
  readonly timestamp: number
  readonly attempts: number
}

export interface TrackingData {
  readonly notificationId?: string
  readonly subscriberId?: string
  readonly campaignId?: string
  readonly siteKey?: string
  readonly actionId?: string
  readonly url?: string
  readonly apiUrl?: string
}

export interface StoredNotificationContext extends NotificationData {
  readonly tag?: string
  readonly title?: string
  readonly body?: string
  readonly timestamp: number
}

export interface DeviceInfo {
  readonly userAgent: string
  readonly browser: string
  readonly os: string
  readonly deviceType: 'desktop' | 'mobile' | 'tablet'
  readonly language: string
  readonly timezone: string
}

export interface NotificationPayload {
  readonly title?: string
  readonly body?: string
  readonly icon?: string
  readonly image?: string
  readonly badge?: string
  readonly vibrate?: ReadonlyArray<number>
  readonly data?: NotificationData
  readonly actions?: ReadonlyArray<NotificationAction>
  readonly requireInteraction?: boolean
  readonly silent?: boolean
  readonly silentAtNight?: boolean
  readonly tag?: string
  readonly renotify?: boolean
}

export type SettlementStatus = 'resolved' | 'cancelled' | 'expired'

export interface SettlementPushPayload {
  readonly type: 'settlement'
  readonly correlationId: string
  readonly tags: ReadonlyArray<string>
  readonly status: SettlementStatus
  readonly title: string
  readonly body?: string
}

export type PushPayload = NotificationPayload | SettlementPushPayload

export type EventType = 'impression' | 'click' | 'action_click' | 'dismiss'
