import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { getAccessToken, hasLiveToken, preloadCalendarAuth } from '../lib/calendar'

// The OAuth app isn't verified by Google, so the consent popup opens on a
// scary "Google hasn't verified this app" page. Until someone has connected
// once, show a heads-up screen first explaining how to get past it.
const INTRO_DONE_KEY = 'wfd:cal-intro-done'

function introDone() {
  try { return localStorage.getItem(INTRO_DONE_KEY) === '1' } catch { return false }
}

function markIntroDone() {
  try { localStorage.setItem(INTRO_DONE_KEY, '1') } catch {}
}

const CalendarAccessContext = createContext(getAccessToken)

export function CalendarAccessProvider({ children }) {
  const [pending, setPending] = useState(null) // { resolve, reject } while the intro is open

  const request = useCallback(async () => {
    if (!hasLiveToken() && !introDone()) {
      await new Promise((resolve, reject) => setPending({ resolve, reject }))
    }
    const token = await getAccessToken()
    markIntroDone()
    return token
  }, [])

  const close = (proceed) => {
    if (proceed) pending.resolve()
    else pending.reject(new Error('popup_closed'))
    setPending(null)
  }

  return (
    <CalendarAccessContext.Provider value={request}>
      {children}
      {pending && <CalendarIntro onContinue={() => close(true)} onCancel={() => close(false)} />}
    </CalendarAccessContext.Provider>
  )
}

function CalendarIntro({ onContinue, onCancel }) {
  const continueBtn = useRef(null)

  useEffect(() => {
    continueBtn.current?.focus()
    preloadCalendarAuth()
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      e.stopImmediatePropagation()
      onCancel()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onCancel])

  return (
    <div className="modal-scrim" onClick={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="modal calendar-intro" role="dialog" aria-modal="true" aria-labelledby="calendar-intro-title">
        <h2 id="calendar-intro-title" className="auth-title">Connecting your calendar</h2>
        <p>
          Google will ask you to let What’s for Dinner see your calendars and add dinners to them.
        </p>
        <p>
          Because this is a small personal app, Google may first say it <strong>hasn’t verified</strong> it.
          That’s expected. To continue:
        </p>
        <ol className="calendar-intro-steps">
          <li>Click <strong>Advanced</strong></li>
          <li>Click <strong>Go to What’s for Dinner (unsafe)</strong></li>
          <li>Allow calendar access</li>
        </ol>
        <p className="muted">You’ll only see this once. You can remove access anytime in your Google Account.</p>
        <div className="calendar-intro-actions">
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            Not now
          </button>
          <button ref={continueBtn} type="button" className="btn btn-primary" onClick={onContinue}>
            Continue to Google
          </button>
        </div>
      </div>
    </div>
  )
}

export function useCalendarAccess() {
  return useContext(CalendarAccessContext)
}
