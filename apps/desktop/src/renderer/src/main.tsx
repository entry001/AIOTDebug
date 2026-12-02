import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { ConfigProvider } from 'tdesign-react'
import { App } from './App'
import { applyTheme, readTheme } from './theme'
import './styles.css'

applyTheme(readTheme())

const root = document.getElementById('root')
if (!root) throw new Error('找不到根节点')

createRoot(root).render(
  <StrictMode>
    <ConfigProvider globalConfig={{}}>
      <App />
    </ConfigProvider>
  </StrictMode>
)
