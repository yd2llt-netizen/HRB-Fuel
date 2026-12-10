import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { initPwa } from './pwa'
import './styles.css'
import './hrb-v06.css'
import './fuellog-mobile.css'
import './theme-navy.css'
import './fast.css'
import './mobile.css'
import './ui2.css'
import { initMobileTables } from './mobileTables'

initPwa()
initMobileTables()

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><App /></React.StrictMode>
)
