export const urlBase64ToUint8Array = (base64String: string): Uint8Array<ArrayBuffer> => {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding)
    .replace(/-/g, '+')
    .replace(/_/g, '/')

  const rawData = atob(base64)
  const outputArray = new Uint8Array(rawData.length)

  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i)
  }

  return outputArray as Uint8Array<ArrayBuffer>
}

export const createLogger = (
  prefix: string,
  debug: boolean
): ((...args: unknown[]) => void) => {
  if (!debug) {
    return () => {} // No-op
  }
  return (...args: unknown[]) => console.log(prefix, ...args)
}

export const safeJsonParse = <T>(json: string): T | null => {
  try {
    return JSON.parse(json) as T
  } catch {
    return null
  }
}

export const delay = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms))

export const withTimeout = <T>(
  promise: Promise<T>,
  timeoutMs: number,
  timeoutValue: T
): Promise<T> =>
  Promise.race([
    promise,
    delay(timeoutMs).then(() => timeoutValue),
  ])

export const withRetry = async <T>(
  operation: () => Promise<T>,
  maxAttempts: number,
  delayMs: number = 1000
): Promise<T> => {
  let lastError: Error | undefined

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation()
    } catch (error) {
      lastError = error as Error
      if (attempt < maxAttempts) {
        await delay(delayMs * attempt) // Exponential backoff
      }
    }
  }

  throw lastError
}

export const noop = (): void => {}

export const identity = <T>(value: T): T => value
