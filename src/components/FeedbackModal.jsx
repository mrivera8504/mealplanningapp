import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'

// Submissions go to Netlify Forms; the hidden twin of this form lives in
// index.html so Netlify's build bot can detect the field names.
const FORM_NAME = 'feedback'

const KINDS = [
  { id: 'bug', label: 'Something’s broken' },
  { id: 'idea', label: 'I have an idea' },
]

export default function FeedbackModal({ onClose }) {
  const { user } = useAuth()
  const toast = useToast()
  const location = useLocation()
  const [kind, setKind] = useState('bug')
  const [message, setMessage] = useState('')
  const [email, setEmail] = useState(user?.email || '')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const firstField = useRef(null)

  useEffect(() => {
    firstField.current?.focus()
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const submit = async (e) => {
    e.preventDefault()
    if (!message.trim()) return
    setBusy(true)
    setError(null)
    try {
      const body = new URLSearchParams({
        'form-name': FORM_NAME,
        kind,
        message: message.trim(),
        email: email.trim(),
        page: location.pathname,
        userAgent: navigator.userAgent,
      })
      const res = await fetch('/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      })
      if (!res.ok) throw new Error(`status ${res.status}`)
      toast('Thanks -- your note is on its way.')
      onClose()
    } catch {
      setError('That didn’t send -- check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="modal-scrim" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal feedback-modal" role="dialog" aria-modal="true" aria-label="Send feedback">
        <button type="button" className="btn btn-ghost modal-close" onClick={onClose} aria-label="Close">
          ✕
        </button>
        <h2 className="auth-title">Notes for the kitchen</h2>
        <p className="muted">Found a bug or wish the app did something? Tell me here.</p>

        <form onSubmit={submit} className="auth-form">
          <div className="seg" role="radiogroup" aria-label="Kind of feedback">
            {KINDS.map((k) => (
              <button
                key={k.id}
                type="button"
                role="radio"
                aria-checked={kind === k.id}
                className={`seg-btn${kind === k.id ? ' seg-btn-on' : ''}`}
                onClick={() => setKind(k.id)}
              >
                {k.label}
              </button>
            ))}
          </div>
          <div className="field">
            <label htmlFor="feedback-message">
              {kind === 'bug' ? 'What happened? What did you expect?' : 'What would you like it to do?'}
            </label>
            <textarea
              id="feedback-message"
              ref={firstField}
              className="input feedback-message"
              rows={6}
              required
              maxLength={5000}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="feedback-email">Your email (optional, if you’d like a reply)</label>
            <input
              id="feedback-email"
              className="input"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button type="submit" className="btn btn-primary" disabled={busy || !message.trim()}>
            {busy ? 'Sending…' : 'Send'}
          </button>
        </form>
      </div>
    </div>
  )
}
