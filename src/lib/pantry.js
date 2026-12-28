import { canonicalKey, normalizeName } from './grocery'

/**
 * The pantry: what the household already has on hand, so the grocery list
 * can ask "Still have this?" before buying it again, and dinner suggestions
 * can lean toward recipes that use it. Have / don't have only, no counts.
 *
 * Stored as one doc, meta/pantry:
 *   { items: { [key]: { name, addedAt, checkedAt? } }, barcodes?: { [code]: name } }
 * keyed like the grocery list (normalizeName, then merged-ingredient
 * aliases), so a pantry "Eggs" lines up with a recipe's "large eggs".
 */

export const EMPTY_PANTRY = { items: {} }

/** One word without its plural ending: eggs → egg, tomatoes → tomato, berries → berry. */
function singularWord(w) {
  if (w.length <= 3 || w.endsWith('ss') || w.endsWith('us')) return w
  if (w.endsWith('ies')) return `${w.slice(0, -3)}y`
  if (w.endsWith('oes') || /(ch|sh|x|z)es$/.test(w)) return w.slice(0, -2)
  if (w.endsWith('s')) return w.slice(0, -1)
  return w
}

/** A key with each word made singular, so "eggs" and "egg" are the same thing. */
export function singularKey(key) {
  return (key || '').split(' ').filter(Boolean).map(singularWord).join(' ')
}

/** The pantry key for a name typed in or taken from a recipe. */
export function pantryKey(name, aliases = {}) {
  const own = normalizeName(name)
  return own ? canonicalKey(own, aliases) : ''
}

/**
 * The pantry entry that is the same item as `key` (a grocery row's key), or
 * null. Exact match after plurals, so "cheese" in the pantry never answers
 * for "cream cheese" on the list.
 */
export function pantryEntryFor(items, key, aliases = {}) {
  if (!key) return null
  const want = singularKey(canonicalKey(key, aliases))
  for (const [k, entry] of Object.entries(items || {})) {
    if (singularKey(canonicalKey(k, aliases)) === want) return { key: k, ...entry }
  }
  return null
}

/**
 * Add one or more items, typed as "eggs, rice" or one per line. Items
 * already there are left alone. Returns { data, added: [names], already: [names] }.
 */
export function addToPantry(data, text, aliases = {}, now = Date.now()) {
  const items = { ...(data?.items || {}) }
  const added = []
  const already = []
  for (const raw of (text || '').split(/[,\n]/)) {
    const name = raw.trim().replace(/\s+/g, ' ')
    const key = pantryKey(name, aliases)
    if (!key) continue
    const existing = pantryEntryFor(items, key, aliases)
    if (existing) {
      already.push(existing.name)
      continue
    }
    items[key] = { name, addedAt: now }
    added.push(name)
  }
  return { data: { ...data, items }, added, already }
}

export function removeFromPantry(data, key) {
  const { [key]: _gone, ...items } = data?.items || {}
  return { ...data, items }
}

/** Note that she said she still has it, so the pantry page can show when it was last checked. */
export function markChecked(data, key, now = Date.now()) {
  const entry = data?.items?.[key]
  if (!entry) return data
  return { ...data, items: { ...data.items, [key]: { ...entry, checkedAt: now } } }
}

/**
 * Split grocery rows by the pantry:
 *  - ask: rows that match a pantry item and haven't been answered this week
 *    (and aren't checked off already), each with its `pantryKey`
 *  - have: rows she said she still has this week; they come off the list
 *  - rest: everything else, the list as it shows
 * answers: { [rowKey]: 'have' }, kept with the week's grocery state.
 */
export function splitByPantry(rows, pantryItems, answers = {}, checked = {}, aliases = {}) {
  const ask = []
  const have = []
  const rest = []
  for (const row of rows) {
    if (answers[row.key] === 'have') {
      have.push(row)
      continue
    }
    const entry = checked[row.key] ? null : pantryEntryFor(pantryItems, row.matchKey || row.key, aliases)
    if (entry) ask.push({ ...row, pantryKey: entry.key })
    else rest.push(row)
  }
  return { ask, have, rest }
}

/**
 * Which pantry items a recipe uses, by name. Looser than the grocery check:
 * a pantry "cheddar cheese" counts for "sharp cheddar cheese", since this
 * only nudges suggestions and never changes what gets bought.
 */
export function pantryHits(recipe, pantryItems, aliases = {}) {
  const entries = Object.entries(pantryItems || {}).map(([k, e]) => ({ name: e.name, key: singularKey(canonicalKey(k, aliases)) }))
  if (!entries.length) return []
  const hits = new Set()
  for (const ing of recipe?.ingredients || []) {
    const own = singularKey(pantryKey(ing.name, aliases))
    if (!own) continue
    for (const e of entries) {
      if (own === e.key || own.endsWith(` ${e.key}`)) hits.add(e.name)
    }
  }
  return [...hits]
}

/**
 * A short pantry name for a scanned product, taken from names the app
 * already knows: "Great Value Large White Eggs, 12 ct" → "eggs" when "eggs"
 * is in her ingredients. The longest known name whose words all appear in
 * the product name wins. Null when nothing fits; she types one instead.
 */
export function suggestPantryName(productName, knownNames = []) {
  const words = new Set(singularKey(normalizeName(productName)).split(' ').filter(Boolean))
  if (!words.size) return null
  let best = null
  let bestLen = 0
  for (const name of knownNames) {
    const key = singularKey(normalizeName(name))
    const parts = key.split(' ').filter(Boolean)
    if (!parts.length || !parts.every((w) => words.has(w))) continue
    if (key.length > bestLen) {
      best = name
      bestLen = key.length
    }
  }
  return best
}

/** Barcodes she has scanned before, so the same product comes back with her name for it. */
export function rememberBarcode(data, code, name) {
  if (!code || !name) return data
  return { ...data, barcodes: { ...(data?.barcodes || {}), [code]: name } }
}
