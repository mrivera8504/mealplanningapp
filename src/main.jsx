import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { AuthProvider } from './context/AuthContext'
import { SettingsProvider } from './context/SettingsContext'
import { RotationProvider } from './context/RotationContext'
import { ToastProvider } from './context/ToastContext'
import { CalendarAccessProvider } from './context/CalendarAccessContext'
import './styles/tokens.css'
import './styles/base.css'
import './styles/app.css'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <SettingsProvider>
          <RotationProvider>
            <ToastProvider>
              <CalendarAccessProvider>
                <App />
              </CalendarAccessProvider>
            </ToastProvider>
          </RotationProvider>
        </SettingsProvider>
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>
)
