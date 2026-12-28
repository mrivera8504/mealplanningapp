import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useToast } from '../context/ToastContext'
import { useIngredients } from '../hooks/useIngredients'
import { usePantry } from '../hooks/usePantry'
import { useMyRecipes } from '../hooks/useMyRecipes'
import { useSavedRecipes } from '../hooks/useSavedRecipes'
import { HOUSE_RECIPES } from '../lib/houseRecipes'
import { HOUSE_DESSERTS, HOUSE_SIDES } from '../lib/houseExtras'
import { normalizeName } from '../lib/grocery'
import PantryScanner from '../components/PantryScanner'
import Icon from '../components/Icon'
import { orderedSections, sectionFor } from '../lib/sections'
import { fmtShort } from '../lib/dates'

const listNames = (names) =>
  names.length <= 2 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`

/**
 * What's already in the house. Have or don't have, no counts. The grocery
 * list asks "Still have this?" about anything here before it goes on the
 * list, and dinner suggestions lean toward recipes that use it.
 */
export default function PantryView() {
  const toast = useToast()
  const pantry = usePantry()
  const ingredients = useIngredients()
  const { mine } = useMyRecipes()
  const { saved } = useSavedRecipes()
  const [text, setText] = useState('')
  const [scanning, setScanning] = useState(false)

  // Names the app already knows, from her ingredients, her pantry and every
  // recipe it has: offered as she types, and used to shorten scanned names.
  const known = useMemo(() => {
    const names = new Map() // key -> name, so "Eggs" and "eggs" show once
    const put = (name) => {
      const key = normalizeName(name)
      if (key && !names.has(key)) names.set(key, name.trim())
    }
    for (const [key, item] of Object.entries(ingredients.items)) put(item.name || key)
    for (const entry of Object.values(pantry.items)) put(entry.name)
    for (const recipe of [...mine, ...saved, ...HOUSE_RECIPES, ...HOUSE_SIDES, ...HOUSE_DESSERTS]) {
      for (const ing of recipe.ingredients || []) put(normalizeName(ing.name))
    }
    return [...names.values()].sort((a, b) => a.localeCompare(b))
  }, [ingredients.items, pantry.items, mine, saved])

  const groups = useMemo(() => {
    const bySection = new Map()
    for (const [key, entry] of Object.entries(pantry.items)) {
      const section = sectionFor({ chosen: ingredients.items[key]?.section, name: entry.name })
      if (!bySection.has(section)) bySection.set(section, [])
      bySection.get(section).push({ key, ...entry })
    }
    return orderedSections(ingredients.sectionOrder)
      .filter((s) => bySection.has(s))
      .map((section) => ({ section, rows: bySection.get(section).sort((a, b) => a.name.localeCompare(b.name)) }))
  }, [pantry.items, ingredients.items, ingredients.sectionOrder])

  const count = Object.keys(pantry.items).length

  const add = (e) => {
    e.preventDefault()
    const { added, already } = pantry.add(text, ingredients.aliases)
    if (!added.length && !already.length) return
    setText('')
    if (added.length) toast(`Added ${listNames(added)} to your pantry.`)
    else toast(`${listNames(already)} ${already.length === 1 ? 'is' : 'are'} already in your pantry.`)
  }

  /** From the scanner: add it (if it's new) and remember what she called that barcode. */
  const addScanned = (name, code) => {
    const { added } = pantry.add(name, ingredients.aliases)
    pantry.rememberScan(code, name)
    toast(added.length ? `Added ${name} to your pantry.` : `${name} is already in your pantry.`)
  }

  const remove = (row) => {
    pantry.remove(row.key)
    toast(`Took ${row.name} out of your pantry.`)
  }

  return (
    <div className="pantry-view">
      <div className="page-head">
        <div className="page-head-main">
          <h1 className="page-title">Pantry</h1>
          <p className="page-sub">
            What you already have{count > 0 && ` · ${count} item${count === 1 ? '' : 's'}`}
          </p>
        </div>
      </div>

      <form className="panel pantry-add" onSubmit={add}>
        <label htmlFor="pantry-add" className="panel-title">
          Add what you have
        </label>
        <div className="grocery-add">
          <input
            id="pantry-add"
            className="input"
            list="pantry-known"
            placeholder="Eggs, rice, chicken broth…"
            value={text}
            onChange={(e) => setText(e.target.value)}
            autoComplete="off"
          />
          <button type="submit" className="btn btn-primary">
            Add
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => setScanning(true)}>
            <Icon name="scan" size={16} />
            Scan
          </button>
        </div>
        <datalist id="pantry-known">
          {known.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
        <p className="muted pantry-hint">
          Add several at once with commas, or scan a barcode with your phone’s camera. When you open <Link to="/groceries">Groceries</Link>, anything here asks
          “Still have this?” before it goes on the list.
        </p>
      </form>

      {!pantry.loaded ? (
        <p className="muted">Opening the pantry…</p>
      ) : count === 0 ? (
        <div className="empty-state">
          <p className="empty-state-title">Your pantry is empty</p>
          <p className="muted">Add the things you keep buying twice, like eggs or rice.</p>
        </div>
      ) : (
        groups.map((group) => (
          <section key={group.section} className="grocery-group">
            <h3 className="grocery-section-head">
              <span>{group.section}</span>
            </h3>
            <ul className="grocery-list">
              {group.rows.map((row) => (
                <li key={row.key} className="grocery-row">
                  <span className="grocery-text pantry-text">
                    <span className="grocery-name">{row.name}</span>
                    <span className="grocery-meta muted">
                      {row.checkedAt ? `Still had it ${fmtShort(new Date(row.checkedAt))}` : `Added ${fmtShort(new Date(row.addedAt))}`}
                    </span>
                  </span>
                  <div className="grocery-controls">
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => remove(row)} aria-label={`Used up ${row.name}`}>
                      Used it up
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}

      {scanning && (
        <PantryScanner barcodes={pantry.barcodes} known={known} onAdd={addScanned} onClose={() => setScanning(false)} />
      )}
    </div>
  )
}
