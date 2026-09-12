import { createPushary, type PusharyInstance } from '../client/pushary'

declare global {
  interface Window {
    createPushary: typeof createPushary
    PUSHARY_API?: string
  }
}

window.createPushary = createPushary

export { createPushary, type PusharyInstance }
