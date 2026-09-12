
import type { DeviceInfo } from './types'

type Browser = 'Chrome' | 'Firefox' | 'Safari' | 'Edge' | 'Opera' | 'Unknown'
type OS = 'Windows' | 'macOS' | 'Linux' | 'Android' | 'iOS' | 'Unknown'
type DeviceType = 'desktop' | 'mobile' | 'tablet'

const BROWSER_PATTERNS: ReadonlyArray<readonly [RegExp, Browser]> = Object.freeze([
  [/Chrome(?!.*Edge)/, 'Chrome'],
  [/Firefox/, 'Firefox'],
  [/Safari(?!.*Chrome)/, 'Safari'],
  [/Edge/, 'Edge'],
  [/Opera|OPR/, 'Opera'],
])  

const OS_PATTERNS: ReadonlyArray<readonly [RegExp, OS]> = Object.freeze([
  [/Windows/, 'Windows'],
  [/iPhone|iPad|iPod|iOS/, 'iOS'],
  [/Mac OS|Macintosh/, 'macOS'],
  [/Linux(?!.*Android)/, 'Linux'],
  [/Android/, 'Android'],
])

export const detectBrowser = (userAgent: string): Browser => {
  const match = BROWSER_PATTERNS.find(([pattern]) => pattern.test(userAgent))
  return match ? match[1] : 'Unknown'
}

export const detectOS = (userAgent: string): OS => {
  const match = OS_PATTERNS.find(([pattern]) => pattern.test(userAgent))
  return match ? match[1] : 'Unknown'
}

export const detectDeviceType = (userAgent: string): DeviceType => {
  if (/Tablet|iPad/.test(userAgent)) return 'tablet'
  if (/Mobile|Android/.test(userAgent)) return 'mobile'
  return 'desktop'
}

export const getDeviceInfo = (navigator: Navigator): DeviceInfo => {
  const userAgent = navigator.userAgent

  return Object.freeze({
    userAgent,
    browser: detectBrowser(userAgent),
    os: detectOS(userAgent),
    deviceType: detectDeviceType(userAgent),
    language: navigator.language,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  })
}

export const isPushSupported = (): boolean =>
  'serviceWorker' in navigator &&
  'PushManager' in window &&
  'Notification' in window

