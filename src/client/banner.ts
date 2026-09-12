import type { SiteConfig, BannerConfig } from '../core/types'
import { detectOS } from '../core/device'

const STORAGE_KEY = 'pushary_banner_dismissed'

const BELL_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>`

const CHECK_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`

const LOCK_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`

const SPINNER_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10" opacity="0.25"/><path d="M12 2a10 10 0 0 1 10 10" stroke-linecap="round"><animateTransform attributeName="transform" type="rotate" from="0 12 12" to="360 12 12" dur="0.75s" repeatCount="indefinite"/></path></svg>`

export interface BannerCallbacks {
  readonly onAllow: () => Promise<void>
  readonly onDismiss: () => void
}

const DEFAULT_BANNER_CONFIG: Required<BannerConfig> = Object.freeze({
  delay: 3000,
  position: 'bottom',
  corner: 'bottom-right',
  style: 'popover',
  theme: 'light',
  dismissDuration: 72,
})

export const resolveBannerConfig = (
  banner: boolean | BannerConfig | undefined
): Required<BannerConfig> | null => {
  if (banner === false) return null
  if (banner === undefined || banner === true) return DEFAULT_BANNER_CONFIG
  // Infer 'bar' style when position is explicitly set without style - backwards compat
  const inferredStyle = banner.style ?? (banner.position ? 'bar' : DEFAULT_BANNER_CONFIG.style)
  return Object.freeze({
    delay: banner.delay ?? DEFAULT_BANNER_CONFIG.delay,
    position: banner.position ?? DEFAULT_BANNER_CONFIG.position,
    corner: banner.corner ?? DEFAULT_BANNER_CONFIG.corner,
    style: inferredStyle,
    theme: banner.theme ?? DEFAULT_BANNER_CONFIG.theme,
    dismissDuration: banner.dismissDuration ?? DEFAULT_BANNER_CONFIG.dismissDuration,
  })
}

export const isDismissed = (dismissDuration: number): boolean => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return false
    const dismissed = parseInt(raw, 10)
    if (isNaN(dismissed)) return false
    return Date.now() - dismissed < dismissDuration * 60 * 60 * 1000
  } catch {
    return false
  }
}

export const setDismissed = (): void => {
  try {
    localStorage.setItem(STORAGE_KEY, String(Date.now()))
  } catch {}
}

export const fetchSiteConfig = async (
  apiUrl: string,
  siteKey: string
): Promise<SiteConfig> => {
  try {
    const response = await fetch(`${apiUrl}/api/v1/site-config?siteKey=${siteKey}`)
    if (!response.ok) throw new Error(`${response.status}`)
    return await response.json()
  } catch {
    return {
      name: '',
      slug: '',
      logoUrl: null,
      subscribeUrl: '',
      branding: {
        primaryColor: '#6366f1',
        headline: null,
        description: null,
        buttonText: 'Enable Notifications',
      },
      banner: {},
    }
  }
}

export const isIOS = (): boolean => {
  if (typeof navigator === 'undefined') return false
  return detectOS(navigator.userAgent) === 'iOS'
}

const escapeHtml = (str: string): string =>
  str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const setStyles = (el: HTMLElement, styles: Record<string, string>): void => {
  Object.assign(el.style, styles)
}

const isLight = (hex: string): boolean => {
  const c = hex.replace('#', '')
  const r = parseInt(c.substring(0, 2), 16)
  const g = parseInt(c.substring(2, 4), 16)
  const b = parseInt(c.substring(4, 6), 16)
  return (r * 299 + g * 587 + b * 114) / 1000 > 155
}

const adjustColor = (hex: string, amount: number): string => {
  const c = hex.replace('#', '')
  const r = Math.max(0, Math.min(255, parseInt(c.substring(0, 2), 16) + amount))
  const g = Math.max(0, Math.min(255, parseInt(c.substring(2, 4), 16) + amount))
  const b = Math.max(0, Math.min(255, parseInt(c.substring(4, 6), 16) + amount))
  return '#' + r.toString(16).padStart(2, '0') + g.toString(16).padStart(2, '0') + b.toString(16).padStart(2, '0')
}

const skeuoBtnStyles = (color: string): Record<string, string> => {
  const light = isLight(color)
  const topColor = adjustColor(color, 15)
  const bottomColor = adjustColor(color, -15)
  const borderColor = adjustColor(color, light ? -20 : -25)
  const glowColor = light ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.12)'
  const darkenColor = light ? 'rgba(0,0,0,0.08)' : 'rgba(0,0,0,0.2)'
  return {
    background: `linear-gradient(to bottom, ${topColor}, ${color} 60%, ${bottomColor})`,
    color: light ? 'rgba(0,0,0,0.8)' : '#ffffff',
    border: `1px solid ${borderColor}`,
    boxShadow: `inset 0 1px 0 ${glowColor}, inset 0 -1px 0 ${darkenColor}, 0 1px 3px ${bottomColor}40, 0 2px 8px ${bottomColor}20`,
  }
}

const createPopoverBanner = (
  siteConfig: SiteConfig,
  bannerConfig: Required<BannerConfig>,
  callbacks: BannerCallbacks
): HTMLElement => {
  const { branding, logoUrl, name } = siteConfig
  const primaryColor = branding.primaryColor || '#6366f1'
  const headline = branding.headline || `Stay in the loop`
  const description = branding.description || `Get notified about the latest from ${name || 'us'}.`
  const buttonText = branding.buttonText || 'Enable Notifications'
  const isDark = bannerConfig.theme === 'dark'
  const corner = bannerConfig.corner

  const bg = isDark ? '#18181b' : '#ffffff'
  const textPrimary = isDark ? '#fafafa' : '#09090b'
  const textSecondary = isDark ? 'rgba(255,255,255,0.55)' : '#71717a'
  const borderColor = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)'
  const dismissColor = isDark ? 'rgba(255,255,255,0.35)' : '#a1a1aa'
  const trustColor = isDark ? 'rgba(255,255,255,0.3)' : '#a1a1aa'
  const btnTextColor = isLight(primaryColor) ? '#000000' : '#ffffff'

  const isRight = corner !== 'bottom-left'

  const container = document.createElement('div')
  container.id = 'pushary-banner'
  container.dataset.style = 'popover'
  container.dataset.corner = corner
  setStyles(container, {
    position: 'fixed',
    bottom: '20px',
    [isRight ? 'right' : 'left']: '20px',
    zIndex: '2147483647',
    pointerEvents: 'none',
    transform: 'translateY(calc(100% + 24px))',
    transition: 'transform 0.4s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.4s ease',
    opacity: '0',
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
  })

  const card = document.createElement('div')
  setStyles(card, {
    width: '320px',
    background: bg,
    borderRadius: '20px',
    padding: '20px',
    boxShadow: isDark
      ? '0 24px 48px rgba(0,0,0,0.5), 0 0 0 1px rgba(255,255,255,0.06)'
      : '0 24px 48px rgba(0,0,0,0.12), 0 4px 12px rgba(0,0,0,0.06), 0 0 0 1px ' + borderColor,
    pointerEvents: 'auto',
    position: 'relative',
    boxSizing: 'border-box',
  })

  const header = document.createElement('div')
  setStyles(header, { display: 'flex', alignItems: 'flex-start', gap: '12px', marginBottom: '14px' })

  const iconWrap = document.createElement('div')
  setStyles(iconWrap, { flexShrink: '0', position: 'relative' })

  if (logoUrl) {
    const logo = document.createElement('img')
    logo.src = logoUrl
    logo.alt = name
    setStyles(logo, { width: '44px', height: '44px', borderRadius: '12px', objectFit: 'cover', display: 'block' })
    iconWrap.appendChild(logo)

    const bell = document.createElement('div')
    setStyles(bell, {
      position: 'absolute',
      bottom: '-4px',
      right: '-4px',
      width: '20px',
      height: '20px',
      borderRadius: '50%',
      background: primaryColor,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      color: btnTextColor,
      border: `2px solid ${bg}`,
    })
    bell.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>`
    iconWrap.appendChild(bell)
  } else {
    const iconBox = document.createElement('div')
    setStyles(iconBox, {
      width: '44px',
      height: '44px',
      borderRadius: '12px',
      background: primaryColor,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      color: btnTextColor,
    })
    iconBox.innerHTML = BELL_SVG
    iconWrap.appendChild(iconBox)
  }

  header.appendChild(iconWrap)

  const textWrap = document.createElement('div')
  setStyles(textWrap, { flex: '1', minWidth: '0' })

  if (name) {
    const nameEl = document.createElement('div')
    nameEl.textContent = name
    setStyles(nameEl, {
      fontSize: '11px',
      fontWeight: '600',
      color: textSecondary,
      textTransform: 'uppercase',
      letterSpacing: '0.06em',
      marginBottom: '3px',
    })
    textWrap.appendChild(nameEl)
  }

  const headlineEl = document.createElement('div')
  headlineEl.textContent = headline
  setStyles(headlineEl, {
    fontWeight: '700',
    fontSize: '15px',
    lineHeight: '1.3',
    color: textPrimary,
    marginBottom: '2px',
  })
  textWrap.appendChild(headlineEl)

  const descEl = document.createElement('div')
  descEl.textContent = description
  setStyles(descEl, {
    fontSize: '13px',
    lineHeight: '1.5',
    color: textSecondary,
  })
  textWrap.appendChild(descEl)

  header.appendChild(textWrap)
  card.appendChild(header)

  const divider = document.createElement('div')
  setStyles(divider, { height: '1px', background: borderColor, margin: '0 0 14px 0' })
  card.appendChild(divider)

  const ctaBtn = document.createElement('button')
  const safeButtonText = escapeHtml(buttonText)
  const ctaDefaultHtml = `<span style="display:inline-flex;align-items:center;gap:8px;justify-content:center;">${BELL_SVG}<span>${safeButtonText}</span></span>`
  ctaBtn.innerHTML = ctaDefaultHtml
  const skeuo = skeuoBtnStyles(primaryColor)
  setStyles(ctaBtn, {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    padding: '11px 20px',
    ...skeuo,
    borderRadius: '12px',
    fontSize: '14px',
    fontWeight: '600',
    lineHeight: '1',
    cursor: 'pointer',
    marginBottom: '8px',
    transition: 'opacity 0.15s ease, transform 0.15s ease',
    boxSizing: 'border-box',
    letterSpacing: '-0.01em',
  })
  ctaBtn.addEventListener('mouseenter', () => { ctaBtn.style.opacity = '0.92'; ctaBtn.style.transform = 'translateY(-1px)' })
  ctaBtn.addEventListener('mouseleave', () => { ctaBtn.style.opacity = '1'; ctaBtn.style.transform = 'translateY(0)' })

  let ctaClicked = false
  ctaBtn.addEventListener('click', async () => {
    if (ctaClicked) return
    ctaClicked = true
    ctaBtn.innerHTML = `<span style="display:inline-flex;align-items:center;gap:8px;justify-content:center;">${SPINNER_SVG}<span>Setting up...</span></span>`
    ctaBtn.style.opacity = '0.65'
    ctaBtn.style.cursor = 'default'
    ctaBtn.style.transform = 'translateY(0)'
    try {
      await callbacks.onAllow()
      ctaBtn.innerHTML = `<span style="display:inline-flex;align-items:center;gap:8px;justify-content:center;">${CHECK_SVG}<span>You&apos;re all set!</span></span>`
      ctaBtn.style.background = '#16a34a'
      ctaBtn.style.color = '#ffffff'
      ctaBtn.style.opacity = '1'
      setTimeout(() => hideBanner(container, true), 2000)
    } catch {
      ctaClicked = false
      ctaBtn.innerHTML = ctaDefaultHtml
      ctaBtn.style.opacity = '1'
      ctaBtn.style.cursor = 'pointer'
    }
  })
  card.appendChild(ctaBtn)

  const dismissBtn = document.createElement('button')
  dismissBtn.textContent = 'Maybe later'
  setStyles(dismissBtn, {
    display: 'block',
    width: '100%',
    background: 'none',
    border: 'none',
    color: dismissColor,
    fontSize: '12px',
    cursor: 'pointer',
    padding: '4px',
    textAlign: 'center',
    marginBottom: '12px',
    transition: 'color 0.15s ease',
  })
  dismissBtn.addEventListener('mouseenter', () => { dismissBtn.style.color = textSecondary })
  dismissBtn.addEventListener('mouseleave', () => { dismissBtn.style.color = dismissColor })
  dismissBtn.addEventListener('click', callbacks.onDismiss)
  card.appendChild(dismissBtn)

  const trust = document.createElement('div')
  setStyles(trust, {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '4px',
    color: trustColor,
    fontSize: '11px',
  })
  trust.innerHTML = `${LOCK_SVG}<span>Secure &middot; Unsubscribe anytime</span>`
  card.appendChild(trust)

  container.appendChild(card)
  return container
}

const MOBILE_BREAKPOINT = 640

const createBarBanner = (
  siteConfig: SiteConfig,
  bannerConfig: Required<BannerConfig>,
  callbacks: BannerCallbacks
): HTMLElement => {
  const { branding, logoUrl, name } = siteConfig
  const primaryColor = branding.primaryColor || '#6366f1'
  const headline = branding.headline || `Get updates from ${name || 'us'}`
  const description = branding.description || 'Be the first to know about new content and offers.'
  const buttonText = branding.buttonText || 'Enable Notifications'
  const isDark = bannerConfig.theme === 'dark'
  const isTop = bannerConfig.position === 'top'

  const bg = isDark ? '#18181b' : '#ffffff'
  const textPrimary = isDark ? '#fafafa' : '#09090b'
  const textSecondary = isDark ? 'rgba(255,255,255,0.55)' : '#71717a'
  const borderColor = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)'
  const dismissColor = isDark ? 'rgba(255,255,255,0.35)' : '#a1a1aa'
  const btnTextColor = isLight(primaryColor) ? '#000000' : '#ffffff'

  const container = document.createElement('div')
  container.id = 'pushary-banner'
  container.dataset.style = 'bar'
  container.dataset.position = bannerConfig.position
  setStyles(container, {
    position: 'fixed',
    [isTop ? 'top' : 'bottom']: '0',
    left: '0',
    right: '0',
    zIndex: '2147483647',
    padding: '0',
    pointerEvents: 'none',
    transform: isTop ? 'translateY(-100%)' : 'translateY(100%)',
    transition: 'transform 0.4s cubic-bezier(0.16, 1, 0.3, 1)',
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
    background: bg,
    borderTop: isTop ? 'none' : `1px solid ${borderColor}`,
    borderBottom: isTop ? `1px solid ${borderColor}` : 'none',
    boxShadow: isTop
      ? '0 4px 16px rgba(0,0,0,0.08)'
      : '0 -4px 16px rgba(0,0,0,0.08)',
  })

  const inner = document.createElement('div')

  const iconEl = (() => {
    if (logoUrl) {
      const logo = document.createElement('img')
      logo.src = logoUrl
      logo.alt = name
      setStyles(logo, { width: '36px', height: '36px', borderRadius: '8px', objectFit: 'cover', flexShrink: '0' })
      return logo
    }
    const iconBox = document.createElement('div')
    setStyles(iconBox, {
      width: '36px',
      height: '36px',
      borderRadius: '8px',
      background: primaryColor,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: '0',
      color: btnTextColor,
    })
    iconBox.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>`
    return iconBox
  })()
  inner.appendChild(iconEl)

  const textWrap = document.createElement('div')

  const headlineEl = document.createElement('div')
  headlineEl.textContent = headline
  textWrap.appendChild(headlineEl)

  const descEl = document.createElement('div')
  descEl.textContent = description
  textWrap.appendChild(descEl)

  inner.appendChild(textWrap)

  const actions = document.createElement('div')

  const ctaBtn = document.createElement('button')
  const safeButtonText = escapeHtml(buttonText)
  const bellSvg14 = `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>`
  const ctaDefaultHtml = `<span style="display:inline-flex;align-items:center;gap:6px;">${bellSvg14}<span>${safeButtonText}</span></span>`
  ctaBtn.innerHTML = ctaDefaultHtml
  const barSkeuo = skeuoBtnStyles(primaryColor)
  setStyles(ctaBtn, {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    ...barSkeuo,
    borderRadius: '10px',
    fontWeight: '600',
    lineHeight: '1',
    cursor: 'pointer',
    whiteSpace: 'nowrap',
    transition: 'opacity 0.15s ease',
    boxSizing: 'border-box',
  })
  ctaBtn.addEventListener('mouseenter', () => { ctaBtn.style.opacity = '0.92' })
  ctaBtn.addEventListener('mouseleave', () => { ctaBtn.style.opacity = '1' })

  let ctaClicked = false
  ctaBtn.addEventListener('click', async () => {
    if (ctaClicked) return
    ctaClicked = true
    ctaBtn.innerHTML = `<span style="display:inline-flex;align-items:center;gap:6px;">${SPINNER_SVG}<span>Setting up...</span></span>`
    ctaBtn.style.opacity = '0.65'
    ctaBtn.style.cursor = 'default'
    try {
      await callbacks.onAllow()
      ctaBtn.innerHTML = `<span style="display:inline-flex;align-items:center;gap:6px;">${CHECK_SVG}<span>You&apos;re all set!</span></span>`
      ctaBtn.style.background = '#16a34a'
      ctaBtn.style.color = '#ffffff'
      ctaBtn.style.opacity = '1'
      setTimeout(() => hideBanner(container, true), 2000)
    } catch {
      ctaClicked = false
      ctaBtn.innerHTML = ctaDefaultHtml
      ctaBtn.style.opacity = '1'
      ctaBtn.style.cursor = 'pointer'
    }
  })
  actions.appendChild(ctaBtn)

  const dismissBtn = document.createElement('button')
  dismissBtn.textContent = 'Not now'
  setStyles(dismissBtn, {
    background: 'none',
    border: 'none',
    color: dismissColor,
    fontSize: '12px',
    cursor: 'pointer',
    whiteSpace: 'nowrap',
    transition: 'color 0.15s ease',
  })
  dismissBtn.addEventListener('mouseenter', () => { dismissBtn.style.color = textSecondary })
  dismissBtn.addEventListener('mouseleave', () => { dismissBtn.style.color = dismissColor })
  dismissBtn.addEventListener('click', callbacks.onDismiss)
  actions.appendChild(dismissBtn)

  inner.appendChild(actions)
  container.appendChild(inner)

  const applyLayout = () => {
    const isMobile = window.innerWidth < MOBILE_BREAKPOINT

    if (isMobile) {
      setStyles(inner, {
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'stretch',
        gap: '12px',
        padding: '16px 20px',
        paddingBottom: 'calc(16px + env(safe-area-inset-bottom, 0px))',
        pointerEvents: 'auto',
        position: 'relative',
      })

      const topRow = inner.querySelector('[data-bar-top]') as HTMLElement | null
      if (!topRow) {
        const row = document.createElement('div')
        row.setAttribute('data-bar-top', '')
        setStyles(row, { display: 'flex', alignItems: 'center', gap: '12px' })

        inner.insertBefore(row, inner.firstChild)
        row.appendChild(iconEl)
        row.appendChild(textWrap)
      }

      setStyles(textWrap, { flex: '1', minWidth: '0' })
      setStyles(headlineEl, { fontWeight: '600', fontSize: '14px', color: textPrimary, lineHeight: '1.3' })
      setStyles(descEl, { fontSize: '12px', color: textSecondary, lineHeight: '1.4', marginTop: '2px' })
      setStyles(actions, { display: 'flex', alignItems: 'center', gap: '12px' })
      setStyles(ctaBtn, { flex: '1', padding: '12px 16px', fontSize: '14px', textAlign: 'center', justifyContent: 'center' })
      setStyles(dismissBtn, { padding: '8px 12px', fontSize: '13px' })
    } else {
      const topRow = inner.querySelector('[data-bar-top]') as HTMLElement | null
      if (topRow) {
        inner.insertBefore(iconEl, inner.firstChild)
        inner.insertBefore(textWrap, actions)
        topRow.remove()
      }

      setStyles(inner, {
        display: 'flex',
        flexDirection: 'row',
        alignItems: 'center',
        gap: '14px',
        padding: '14px 24px',
        paddingBottom: '14px',
        pointerEvents: 'auto',
        position: 'relative',
      })

      setStyles(textWrap, { flex: '1', minWidth: '0' })
      setStyles(headlineEl, { fontWeight: '600', fontSize: '14px', color: textPrimary, lineHeight: '1.3' })
      setStyles(descEl, { fontSize: '12px', color: textSecondary, lineHeight: '1.4', marginTop: '1px' })
      setStyles(actions, { display: 'flex', alignItems: 'center', gap: '8px', flexShrink: '0' })
      setStyles(ctaBtn, { flex: '', padding: '8px 16px', fontSize: '13px', textAlign: '', justifyContent: '' })
      setStyles(dismissBtn, { padding: '4px 8px', fontSize: '12px' })
    }
  }

  applyLayout()
  window.addEventListener('resize', applyLayout)

  return container
}

export const createBannerElement = (
  siteConfig: SiteConfig,
  bannerConfig: Required<BannerConfig>,
  callbacks: BannerCallbacks
): HTMLElement => {
  if (bannerConfig.style === 'bar') {
    return createBarBanner(siteConfig, bannerConfig, callbacks)
  }
  return createPopoverBanner(siteConfig, bannerConfig, callbacks)
}

export const showBanner = (el: HTMLElement): void => {
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      if (el.dataset.style === 'popover') {
        el.style.transform = 'translateY(0)'
        el.style.opacity = '1'
      } else {
        el.style.transform = 'translateY(0)'
      }
    })
  })
}

export const hideBanner = (el: HTMLElement, remove = false): void => {
  if (el.dataset.style === 'popover') {
    el.style.transform = 'translateY(calc(100% + 24px))'
    el.style.opacity = '0'
  } else {
    const isTop = el.dataset.position === 'top'
    el.style.transform = isTop ? 'translateY(-100%)' : 'translateY(100%)'
  }
  if (remove) {
    setTimeout(() => el.remove(), 500)
  }
}

export const openSubscribePopup = (subscribeUrl: string): Promise<void> =>
  new Promise((resolve, reject) => {
    const url = `${subscribeUrl}${subscribeUrl.includes('?') ? '&' : '?'}popup=true`
    const popup = window.open(url, 'pushary', 'width=420,height=620,menubar=no,toolbar=no,location=no,status=no')

    if (!popup) {
      window.location.href = url
      resolve()
      return
    }

    const handleMessage = (event: MessageEvent) => {
      if (event.data?.type === 'pushary-subscribed') {
        cleanup()
        resolve()
      }
    }

    const pollClosed = setInterval(() => {
      if (popup.closed) {
        cleanup()
        reject(new Error('Popup closed'))
      }
    }, 500)

    const cleanup = () => {
      window.removeEventListener('message', handleMessage)
      clearInterval(pollClosed)
    }

    window.addEventListener('message', handleMessage)
  })
