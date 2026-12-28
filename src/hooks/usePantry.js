import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { EMPTY_PANTRY, addToPantry, markChecked, pantryEntryFor, rememberBarcode, removeFromPantry } from '../lib/pantry'

/**
 * What's already on hand (see lib/pantry). One doc, meta/pantry:
 *   { items: { [key]: { name, addedAt, checkedAt? } }, barcodes?: { [code]: name } }
 */
export function usePantry() {
  const { repo } = useAuth()
  const [data, setData] = useState(EMPTY_PANTRY)
  const [loaded, setLoaded] = useState(false)
  const ref = useRef(data)
  ref.current = data

  useEffect(() => {
    let alive = true
    repo.loadPantry().then((doc) => {
      if (!alive) return
      setData({ ...EMPTY_PANTRY, ...(doc || {}), items: { ...(doc?.items || {}) } })
      setLoaded(true)
    })
    return () => {
      alive = false
    }
  }, [repo])

  /** Apply `fn` to the current data, store it, and save it. */
  const write = useCallback(
    (fn) => {
      const next = fn(ref.current)
      ref.current = next
      setData(next)
      return repo.savePantry(next).catch(() => {})
    },
    [repo]
  )

  /** Add "eggs, rice" (or one per line). Returns { added, already } by name. */
  const add = useCallback(
    (text, aliases) => {
      const result = addToPantry(ref.current, text, aliases)
      if (result.added.length) write(() => result.data)
      return { added: result.added, already: result.already }
    },
    [write]
  )

  /** Add one item under a key the app already uses (a grocery row's), unless it's there. Returns its pantry key. */
  const addKey = useCallback(
    (key, name, aliases) => {
      const existing = pantryEntryFor(ref.current.items, key, aliases)
      if (existing) return existing.key
      write((d) => ({ ...d, items: { ...d.items, [key]: { name, addedAt: Date.now() } } }))
      return key
    },
    [write]
  )

  const rememberScan = useCallback((code, name) => write((d) => rememberBarcode(d, code, name)), [write])

  const remove = useCallback((key) => write((d) => removeFromPantry(d, key)), [write])
  const confirm = useCallback((keys) => write((d) => keys.reduce((acc, k) => markChecked(acc, k), d)), [write])

  return { items: data.items, barcodes: data.barcodes || {}, loaded, add, addKey, remove, confirm, rememberScan }
}
