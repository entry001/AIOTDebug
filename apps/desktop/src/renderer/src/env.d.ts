/// <reference types="vite/client" />

import type { DesktopBridge } from '@aiotdebug/shared'

declare global {
  interface Window {
    desktop: DesktopBridge
  }
}

export {}
