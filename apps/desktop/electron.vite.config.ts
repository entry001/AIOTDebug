import { resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'

const sharedEntry = resolve('../../packages/shared/src/index.ts')
const sharedNodeEntry = resolve('../../packages/shared/src/node.ts')
const pluginApiEntry = resolve('../../packages/plugin-api/src/index.ts')
const protocolEntry = resolve('../../packages/protocol/src/index.ts')
const protocolViewEntry = resolve('../../packages/protocol/src/view.ts')
const protocolOnvifEntry = resolve('../../packages/protocol/src/onvif.ts')
const protocolWebrtcEntry = resolve('../../packages/protocol/src/webrtc.ts')

const workspaceAlias = [
  { find: '@aiotdebug/protocol/onvif', replacement: protocolOnvifEntry },
  { find: '@aiotdebug/protocol/webrtc', replacement: protocolWebrtcEntry },
  { find: '@aiotdebug/protocol/view', replacement: protocolViewEntry },
  { find: '@aiotdebug/protocol', replacement: protocolEntry },
  { find: '@aiotdebug/shared/node', replacement: sharedNodeEntry },
  { find: '@aiotdebug/plugin-api', replacement: pluginApiEntry },
  { find: '@aiotdebug/shared', replacement: sharedEntry }
]

const workspacePackages = ['@aiotdebug/shared', '@aiotdebug/plugin-api', '@aiotdebug/protocol']

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin({ exclude: workspacePackages })],
    resolve: { alias: workspaceAlias }
  },
  preload: {
    plugins: [externalizeDepsPlugin({ exclude: workspacePackages })],
    resolve: { alias: workspaceAlias }
  },
  renderer: {
    plugins: [react(), tailwindcss()],
    resolve: { alias: workspaceAlias }
  }
})
