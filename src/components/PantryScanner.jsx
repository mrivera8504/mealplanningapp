import { useCallback, useEffect, useRef, useState } from 'react'
import { cameraAvailable, cleanBarcode, lookupBarcode, makeDetector } from '../lib/barcode'
import { suggestPantryName } from '../lib/pantry'

/**
 * Scan a barcode with the phone's camera and add the product to the pantry.
 * The name is looked up (or remembered from an earlier scan), shortened to a
 * name the app already knows when one fits, and shown for her to confirm or
 * change before it's added. Typing the barcode's digits works too, for when
 * the camera can't be used.
 *
 * barcodes: { [code]: name } she's used before. known: ingredient names to
 * shorten to. onAdd(name, code) adds it.
 */
export default function PantryScanner({ barcodes, known, onAdd, onClose }) {
  const video = useRef(null)
  const stream = useRef(null)
  const timer = useRef(null)
  const detector = useRef(null)
  const [phase, setPhase] = useState(cameraAvailable() ? 'starting' : 'typing') // starting | scanning | looking | confirm | typing
  const [error, setError] = useState(cameraAvailable() ? null : 'This browser can’t use the camera here.')
  const [found, setFound] = useState(null) // { code, scanned, name, note }
  const [typed, setTyped] = useState('')
  const [lastAdded, setLastAdded] = useState(null)

  const stopCamera = useCallback(() => {
    clearTimeout(timer.current)
    timer.current = null
    stream.current?.getTracks().forEach((t) => t.stop())
    stream.current = null
  }, [])

  const handleCode = useCallback(
    async (code) => {
      stopCamera()
      if (barcodes[code]) {
        setFound({ code, scanned: null, name: barcodes[code], note: 'You’ve scanned this one before.' })
        setPhase('confirm')
        return
      }
      setPhase('looking')
      let scanned = null
      let note = null
      try {
        scanned = await lookupBarcode(code)
        if (!scanned) note = 'I couldn’t find that product. What is it?'
      } catch {
        note = 'The product lookup didn’t answer. What is it?'
      }
      const short = scanned ? suggestPantryName(scanned, known) : null
      setFound({ code, scanned, name: short || scanned || '', note })
      setPhase('confirm')
    },
    [barcodes, known, stopCamera]
  )

  const startCamera = useCallback(async () => {
    setError(null)
    setFound(null)
    setPhase('starting')
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
      if (!video.current) return
      video.current.srcObject = stream.current
      await video.current.play().catch(() => {})
      detector.current ||= await makeDetector()
      setPhase('scanning')
      const tick = async () => {
        if (!stream.current || !video.current) return
        try {
          if (video.current.readyState >= 2) {
            const codes = await detector.current.detect(video.current)
            const code = codes.map((c) => cleanBarcode(c.rawValue)).find(Boolean)
            if (code) {
              handleCode(code)
              return
            }
          }
        } catch {
          /* a frame that couldn't be read; try the next one */
        }
        timer.current = setTimeout(tick, 250)
      }
      tick()
    } catch (e) {
      stopCamera()
      setPhase('typing')
      setError(
        e?.name === 'NotAllowedError'
          ? 'The camera is blocked for this site. You can allow it in your browser’s settings, or type the barcode’s numbers.'
          : 'The camera didn’t start. You can type the barcode’s numbers instead.'
      )
    }
  }, [handleCode, stopCamera])

  useEffect(() => {
    if (cameraAvailable()) startCamera()
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      stopCamera()
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const submitTyped = (e) => {
    e.preventDefault()
    const code = cleanBarcode(typed)
    if (!code) {
      setError('A grocery barcode is 8 to 13 numbers.')
      return
    }
    setTyped('')
    handleCode(code)
  }

  const add = (e) => {
    e.preventDefault()
    const name = found?.name.trim()
    if (!name) return
    onAdd(name, found.code)
    setLastAdded(name)
    setFound(null)
    if (cameraAvailable()) startCamera()
    else setPhase('typing')
  }

  const scanning = phase === 'starting' || phase === 'scanning'

  return (
    <div className="modal-scrim" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal scan-modal" role="dialog" aria-modal="true" aria-label="Scan into the pantry">
        <button type="button" className="btn btn-ghost modal-close" onClick={onClose} aria-label="Close">
          ✕
        </button>
        <h2 className="auth-title">Scan into the pantry</h2>
        {lastAdded && <p className="scan-added">Added {lastAdded}. Scan the next one, or close when you’re done.</p>}

        <div className={`scan-view${scanning ? '' : ' scan-view-hidden'}`}>
          <video ref={video} className="scan-video" playsInline muted autoPlay />
          <span className="scan-frame" aria-hidden="true" />
        </div>
        {phase === 'starting' && <p className="muted">Starting the camera…</p>}
        {phase === 'scanning' && <p className="muted">Hold the barcode inside the box.</p>}
        {phase === 'looking' && <p className="muted">Looking it up…</p>}

        {phase === 'confirm' && found && (
          <form className="auth-form" onSubmit={add}>
            {found.note && <p className="muted">{found.note}</p>}
            {found.scanned && found.scanned !== found.name && <p className="muted scan-product">Scanned: {found.scanned}</p>}
            <div className="field">
              <label htmlFor="scan-name">Name in your pantry</label>
              <input
                id="scan-name"
                className="input"
                autoFocus
                value={found.name}
                onChange={(e) => setFound({ ...found, name: e.target.value })}
                placeholder="Eggs, rice…"
                list="pantry-known"
              />
            </div>
            <div className="panel-buttons">
              <button type="submit" className="btn btn-primary" disabled={!found.name.trim()}>
                Add to pantry
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => (cameraAvailable() ? startCamera() : setPhase('typing'))}>
                Scan again
              </button>
            </div>
          </form>
        )}

        {(phase === 'typing' || scanning) && (
          <form className="grocery-add scan-typed" onSubmit={submitTyped}>
            <input
              className="input"
              inputMode="numeric"
              placeholder="Or type the barcode’s numbers"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              aria-label="Barcode numbers"
            />
            <button type="submit" className="btn btn-secondary">
              Look up
            </button>
          </form>
        )}
        {error && <p className="scan-error">{error}</p>}
      </div>
    </div>
  )
}
