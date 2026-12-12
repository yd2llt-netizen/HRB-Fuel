import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { initPwa } from './pwa'
import { initTheme } from './theme'
import './styles.css'
import './hrb-v06.css'
import './fuellog-mobile.css'
import './theme-navy.css'
import './fast.css'
import './mobile.css'
import './ui2.css'
import './pro.css'
import './admin-dark.css'
import './admin-dark.extra.css'
import './theme-pro.css'
import { initMobileTables } from './mobileTables'
import { initOrientation } from './orientation'
import { ErrorBoundary } from './Boot'

initTheme()
initPwa()
initMobileTables()
initOrientation()

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><ErrorBoundary><App /></ErrorBoundary></React.StrictMode>
)
