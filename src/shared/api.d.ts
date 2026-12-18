import type { CcliBridge } from './protocol'

declare global {
  interface Window {
    ccli: CcliBridge
  }
}

export {}
