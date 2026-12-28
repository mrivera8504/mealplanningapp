import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { usePlan } from '../hooks/usePlan'
import { useWalmartProducts } from '../hooks/useWalmartProducts'
import { useIngredients } from '../hooks/useIngredients'
import { usePantry } from '../hooks/usePantry'
import { useSettings } from '../context/SettingsContext'
import WalmartPicker from '../components/WalmartPicker'
import WalmartCartCheck from '../components/WalmartCartCheck'
import GroceryMergeDialog from '../components/GroceryMergeDialog'
import Menu, { MenuItem } from '../components/Menu'
import { mergeIngredients, splitIngredient } from '../lib/ingredientsPage'
import { buildGroceryItems, canonicalKey, groceryListText, normalizeName } from '../lib/grocery'
import { copyText } from '../lib/clipboard'
import { walmartCartUrl } from '../lib/walmart'
import { cartLinesFor, loadCartCheck, newCartCheck, saveCartCheck, toggleFound } from '../lib/cartCheck'
import { SECTIONS, orderedSections, sectionFor } from '../lib/sections'
import { SORT_MODES, arrangeRows, moveInOrder, shiftSection } from '../lib/groceryOrder'
import { fmtWeekRange, toISODate, weekDates, weekIdFor } from '../lib/dates'
import { dessertsOf } from '../lib/courses'
import { pantryEntryFor, splitByPantry } from '../lib/pantry'
import StorePicker from '../components/StorePicker'
import { createInstacartList, sendLabel, shareText, storeFor } from '../lib/stores'

/**
 * Grocery list for the current week. The generated list is derived from the
 * plan; checked-off state and manual extras persist per week. It can be shown
 * by store section (in the household's own section order), by name, or in a
 * manual order that carries over from week to week. Each item can
 * be matched to a remembered Walmart product, and everything matched and not
 * yet checked off can be sent to a Walmart cart in one go, with a checklist of
 * what was sent to tick off against the cart.
 *
 * Anything that's in the pantry asks "Still have these?" first, above the
 * list. "Have it" leaves it off the list (and out of the cart) for the week;
 * "Need it" keeps it on and takes it out of the pantry. The Walmart send
 * waits until every pantry item has an answer.
 */
export default function GroceryView() {
  const toast = useToast()
  const { repo } = useAuth()
  const startIso = toISODate(new Date())       // rolling window start for display
  const groceryKey = weekIdFor(new Date())     // stable Monday key for checked-state storage
  const { plan, loading } = usePlan()
  // pantry: { [rowKey]: 'have' }, this week's answers to "Still have these?"
  const [state, setState] = useState({ checked: {}, extras: [], pantry: {} })
  const [stateLoaded, setStateLoaded] = useState(false)
  const [newItem, setNewItem] = useState('')
  const walmart = useWalmartProducts()
  const ingredients = useIngredients()
  const pantry = usePantry()
  const { settings, update: updateSettings } = useSettings()
  const sortMode = settings.grocerySort || 'name'
  const store = storeFor(settings.groceryStore)
  const isWalmart = store.route === 'walmart-cart'
  const [sendingInstacart, setSendingInstacart] = useState(false)
  const dragKey = useRef(null)
  const [dropTarget, setDropTarget] = useState(null)
  const [pickerQueue, setPickerQueue] = useState(null)
  const [renames, setRenames] = useState({})
  const [editing, setEditing] = useState(null) // { key, draft }
  const [mergingRow, setMergingRow] = useState(null) // the row being merged into another
  const [cartCheck, setCartCheck] = useState(loadCartCheck) // the last send to Walmart, to tick off against the cart
  const [showCartCheck, setShowCartCheck] = useState(false)

  const meals = useMemo(
    () =>
      // Everything cooked this week: each night's dinner, its sides and its desserts.
      weekDates(startIso)
        .flatMap((d) => {
          const day = plan.days[d.iso]
          return [day?.dinner, ...(day?.sides || []), ...dessertsOf(day)]
        })
        .filter(Boolean),
    [plan, startIso]
  )

  const merge = useMemo(() => {
    const names = {}
    for (const [key, item] of Object.entries(ingredients.items)) if (item.name) names[key] = item.name
    return { aliases: ingredients.aliases, names }
  }, [ingredients.items, ingredients.aliases])

  const items = useMemo(() => buildGroceryItems(meals, renames, merge), [meals, renames, merge])

  useEffect(() => {
    let alive = true
    repo.loadGroceryNames().then((n) => alive && setRenames(n?.renames || {}))
    return () => {
      alive = false
    }
  }, [repo])

  useEffect(() => {
    let alive = true
    repo.loadGrocery(groceryKey).then((g) => {
      if (!alive) return
      if (g) setState({ checked: g.checked || {}, extras: g.extras || [], pantry: g.pantry || {} })
      setStateLoaded(true)
    })
    return () => {
      alive = false
    }
  }, [repo, groceryKey])

  const persist = (next) => {
    setState(next)
    repo.saveGrocery(groceryKey, next)
  }

  const toggle = (key) => {
    persist({ ...state, checked: { ...state.checked, [key]: !state.checked[key] } })
  }

  const addExtra = (e) => {
    e.preventDefault()
    const name = newItem.trim()
    if (!name) return
    persist({ ...state, extras: [...state.extras, { key: `extra-${Date.now()}`, name }] })
    setNewItem('')
  }

  const removeExtra = (key) => {
    const { [key]: _dropped, ...restChecked } = state.checked
    persist({ ...state, checked: restChecked, extras: state.extras.filter((x) => x.key !== key) })
  }

  /**
   * Recipe items: remembered per recipe + ingredient, so the fix sticks every
   * week that recipe is planned. Extras: just this week's entry.
   */
  const renameRow = (row, rawName) => {
    setEditing(null)
    const name = rawName.trim()
    const newKey = normalizeName(name)
    if (!newKey || name === row.name) return
    if (row.extra) {
      persist({ ...state, extras: state.extras.map((x) => (x.key === row.key ? { ...x, name } : x)) })
      return
    }
    const next = { ...renames }
    for (const source of row.sources) {
      // Renaming back to the recipe's own wording just drops the rename.
      if (source.endsWith(`::${newKey}`)) delete next[source]
      else next[source] = name
    }
    setRenames(next)
    repo.saveGroceryNames({ renames: next })
    if (state.checked[row.key]) persist({ ...state, checked: { ...state.checked, [newKey]: true } })
  }

  /** Keys merged into this row (from here or the Ingredients page), so they can be split out again. */
  const mergedInto = (row) =>
    row.extra ? [] : Object.entries(ingredients.aliases || {}).filter(([k, to]) => to === row.matchKey && k !== row.matchKey).map(([k]) => k)

  const nameOfKey = (key) => ingredients.items[key]?.name || key

  /** Merge `row` and `target` into one line, remembered every week (same store as the Ingredients page). */
  const mergeRows = (row, target, keptName) => {
    const keptKey = target.matchKey
    const { data, walmartCopy } = mergeIngredients(ingredients, walmart.matches, [row.matchKey, keptKey], keptKey, keptName)
    ingredients.write((d) => ({ ...d, items: data.items, aliases: data.aliases }))
    if (walmartCopy) walmart.put(keptKey, walmartCopy)
    if (state.checked[row.key] && !state.checked[target.key]) persist({ ...state, checked: { ...state.checked, [target.key]: true } })
    setMergingRow(null)
    toast(`${row.name} and ${target.name} are one line now: ${keptName}.`)
  }

  const splitRow = (row) => {
    const keys = mergedInto(row)
    ingredients.write((d) => keys.reduce((acc, k) => splitIngredient(acc, k), d))
    toast(`${row.name} is split back into ${keys.length + 1} lines.`)
  }

  const clearChecked = () => {
    persist({ ...state, checked: {} })
    toast('List reset — everything unchecked.')
  }

  const allRows = [
    ...items.map((it) => ({ ...it, matchKey: it.key, extra: false })),
    ...state.extras.map((x) => ({
      key: x.key,
      matchKey: canonicalKey(normalizeName(x.name), ingredients.aliases) || x.key,
      name: x.name,
      aisle: null,
      quantities: '',
      recipes: [],
      sources: [],
      renamedFrom: [],
      extra: true,
    })),
  ]
  // Pantry: rows to ask about first, rows she still has (off the list this
  // week), and the list itself.
  const fromPantry = splitByPantry(allRows, pantry.items, state.pantry, state.checked, ingredients.aliases)
  const listRows = fromPantry.rest
  const pantryKeyOf = (row) => pantryEntryFor(pantry.items, row.matchKey, ingredients.aliases)?.key || null
  const remaining = listRows.filter((r) => !state.checked[r.key]).length

  const haveIt = (rows) => {
    persist({ ...state, pantry: { ...state.pantry, ...Object.fromEntries(rows.map((r) => [r.key, 'have'])) } })
    pantry.confirm(rows.map((r) => r.pantryKey).filter(Boolean))
  }

  /** Not in the house after all: keep it on the list and take it out of the pantry. */
  const needIt = (row, pantryKey = row.pantryKey) => {
    if (pantryKey) pantry.remove(pantryKey)
    if (state.pantry[row.key]) {
      const { [row.key]: _gone, ...answers } = state.pantry
      persist({ ...state, pantry: answers })
    }
    toast(`${row.name} is on the list and out of your pantry.`)
  }

  /** From the row's menu: already have it, so add it to the pantry and leave it off this week. */
  const addRowToPantry = (row) => {
    const key = pantry.addKey(row.matchKey, row.name, ingredients.aliases)
    haveIt([{ ...row, pantryKey: key }])
    toast(`${row.name} is in your pantry and off this week's list.`)
  }

  // Walmart: only items still to get count toward matching and the cart.
  const openRows = listRows.filter((r) => !state.checked[r.key])
  const unmatched = openRows.filter((r) => !walmart.matches[r.matchKey])
  const cartLines = cartLinesFor(openRows, walmart.matches)
  // A send from the last week can still be checked against the cart.
  const recentCartCheck = cartCheck && Date.now() - cartCheck.sentAt < 7 * 24 * 60 * 60 * 1000 ? cartCheck : null

  const groups = arrangeRows(listRows, sortMode, ingredients)
  const shownKeys = [...new Set(groups.flatMap((g) => g.rows.map((r) => r.matchKey)))]

  /** Manual mode: put `key` just before or after `targetKey`, remembered across weeks. */
  const placeRow = (key, targetKey, side) => {
    if (!key || !targetKey || key === targetKey) return
    ingredients.setManualOrder(moveInOrder(ingredients.manualOrder, shownKeys, key, targetKey, side))
  }

  const nudgeRow = (key, delta) => {
    const i = shownKeys.indexOf(key)
    const target = shownKeys[i + delta]
    if (target) placeRow(key, target, delta < 0 ? 'before' : 'after')
  }

  const nudgeSection = (section, delta) =>
    ingredients.setSectionOrder(shiftSection(ingredients.sectionOrder, section, delta))

  const sectionOfRow = (row) =>
    sectionFor({ chosen: ingredients.items[row.matchKey]?.section, aisle: row.aisle, name: row.name })

  const openPicker = (rows) =>
    setPickerQueue(rows.map((r) => ({ key: r.matchKey, name: r.name, quantities: r.quantities })))

  /** Copy the unmatched items, in the order the list shows them, so they can be pasted elsewhere. */
  const copyUnmatched = async () => {
    const keys = new Set(unmatched.map((r) => r.key))
    const rows = groups.flatMap((g) => g.rows).filter((r) => keys.has(r.key))
    const copied = await copyText(groceryListText(rows))
    if (copied) toast(`Copied ${rows.length} item${rows.length === 1 ? '' : 's'}.`)
    else toast('Couldn’t copy to the clipboard. Try again, or use Print.', 'warn')
  }

  /** Walmart doesn't say which items it couldn't add, so list what was sent to tick off against the cart. */
  const sendToCart = () => {
    window.open(walmartCartUrl(cartLines), '_blank', 'noopener')
    const check = newCartCheck(cartLines, unmatched.length)
    saveCartCheck(check)
    setCartCheck(check)
    setShowCartCheck(true)
  }

  const toggleCartFound = (itemId) =>
    setCartCheck((check) => {
      const next = toggleFound(check, itemId)
      saveCartCheck(next)
      return next
    })

  /** The items still to get, in the order the list shows them. */
  const openInOrder = () => {
    const keys = new Set(openRows.map((r) => r.key))
    return groups.flatMap((g) => g.rows).filter((r) => keys.has(r.key))
  }

  const copyList = async () => {
    const rows = openInOrder()
    const copied = await copyText(groceryListText(rows))
    if (copied) toast(`Copied ${rows.length} item${rows.length === 1 ? '' : 's'}.`)
    else toast('Couldn’t copy to the clipboard. Try again, or use Print.', 'warn')
  }

  /** Phones get the share sheet (Messages, Notes, a store's app); elsewhere it copies. */
  const shareList = async () => {
    const shared = await shareText(`Groceries ${fmtWeekRange(startIso)}`, groceryListText(openInOrder()))
    if (!shared) await copyList()
  }

  /** Instacart builds a list page from the names; the shopper picks the store there. */
  const sendToInstacart = async () => {
    // Open the tab now, while the tap still counts, or phones block it as a pop-up.
    const tab = window.open('', '_blank')
    setSendingInstacart(true)
    try {
      const url = await createInstacartList(`Groceries ${fmtWeekRange(startIso)}`, openInOrder(), window.location.origin + '/groceries')
      if (tab) tab.location.href = url
      else window.location.href = url
    } catch (err) {
      tab?.close()
      const copied = await copyText(groceryListText(openInOrder()))
      const why = err?.code === 'not_configured' ? 'Instacart isn’t set up for this app yet' : 'Instacart didn’t answer'
      toast(`${why}, so I copied the list instead. Paste it into Instacart’s search.`, copied ? 'ok' : 'warn')
    } finally {
      setSendingInstacart(false)
    }
  }

  return (
    <div className="grocery-view">
      <div className="page-head">
        <div className="page-head-main">
          <h1 className="page-title">Groceries</h1>
          <p className="page-sub">
            {fmtWeekRange(startIso)}
            {listRows.length > 0 && ` · ${listRows.length} item${listRows.length === 1 ? '' : 's'}`}
          </p>
        </div>
      </div>

      {loading || !stateLoaded || !pantry.loaded ? (
        <p className="muted">Gathering the week’s ingredients…</p>
      ) : meals.length === 0 && state.extras.length === 0 ? (
        <div className="empty-state">
          <p className="empty-state-title">Nothing on the list yet</p>
          <p className="muted">
            Plan a few nights on <Link to="/">the weekly spread</Link> and every ingredient lands here, merged
            and ready for the store.
          </p>
        </div>
      ) : (
        <div className="grocery-layout">
          <div className="grocery-main">
          {!settings.groceryStore && (
            <section className="panel store-prompt" aria-labelledby="store-prompt-title">
              <h2 id="store-prompt-title" className="panel-title">
                Where do you shop?
              </h2>
              <p className="muted">Pick your store and the list will link to it. You can change it later in Settings.</p>
              <StorePicker value={null} onPick={(id) => updateSettings({ groceryStore: id })} />
            </section>
          )}
          {fromPantry.ask.length > 0 && (
            <section className="panel pantry-check" aria-labelledby="pantry-check-title">
              <div className="panel-row">
                <h2 id="pantry-check-title" className="panel-title">
                  Still have {fromPantry.ask.length === 1 ? 'this' : 'these'}?
                </h2>
                <Link to="/pantry" className="muted pantry-check-link">
                  From your pantry
                </Link>
              </div>
              <ul className="pantry-check-list">
                {fromPantry.ask.map((row) => (
                  <li key={row.key} className="pantry-check-row">
                    <span className="grocery-line pantry-check-name">
                      <span className="grocery-name">{row.name}</span>
                      {row.quantities && <span className="mono grocery-qty">{row.quantities}</span>}
                    </span>
                    <span className="pantry-check-buttons">
                      <button type="button" className="btn btn-soft btn-sm" onClick={() => haveIt([row])} aria-label={`Still have ${row.name}`}>
                        Have it
                      </button>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => needIt(row)} aria-label={`Need ${row.name}`}>
                        Need it
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
              {fromPantry.ask.length > 1 && (
                <button type="button" className="btn btn-ghost btn-sm pantry-check-all" onClick={() => haveIt(fromPantry.ask)}>
                  I have all {fromPantry.ask.length}
                </button>
              )}
            </section>
          )}

          <div className="grocery-sortbar">
            <span className="overline">Sort by</span>
            <div className="seg" role="radiogroup" aria-label="Sort the list">
              {SORT_MODES.map((m) => (
                <button
                  key={m.value}
                  type="button"
                  role="radio"
                  aria-checked={sortMode === m.value}
                  className={`seg-btn${sortMode === m.value ? ' seg-btn-on' : ''}`}
                  onClick={() => updateSettings({ grocerySort: m.value })}
                >
                  {m.label}
                </button>
              ))}
            </div>
            {sortMode === 'manual' && <span className="muted grocery-sort-hint">Drag items, or use the arrows. Your order carries over to next week.</span>}
          </div>

          {groups.map((group, gi) => (
            <section key={group.section || 'all'} className="grocery-group">
              {group.section && (
                <h3 className="grocery-section-head">
                  <span>{group.section}</span>
                  <span className="grocery-section-move">
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => nudgeSection(group.section, -1)}
                      disabled={orderedSections(ingredients.sectionOrder).indexOf(group.section) === 0}
                      aria-label={`Move ${group.section} up`}
                      title="Move section up"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => nudgeSection(group.section, 1)}
                      disabled={gi === groups.length - 1 && orderedSections(ingredients.sectionOrder).indexOf(group.section) === SECTIONS.length - 1}
                      aria-label={`Move ${group.section} down`}
                      title="Move section down"
                    >
                      ↓
                    </button>
                  </span>
                </h3>
              )}
              <ul className="grocery-list">
                {group.rows.map((row) => (
                  <li
                    key={row.key}
                    className={[
                      'grocery-row',
                      state.checked[row.key] && 'grocery-row-done',
                      sortMode === 'manual' && 'grocery-row-movable',
                      dropTarget === row.key && 'grocery-row-drop',
                    ].filter(Boolean).join(' ')}
                    draggable={sortMode === 'manual' && editing?.key !== row.key}
                    onDragStart={(e) => {
                      dragKey.current = row.matchKey
                      e.dataTransfer.effectAllowed = 'move'
                    }}
                    onDragOver={(e) => {
                      if (sortMode !== 'manual' || !dragKey.current) return
                      e.preventDefault()
                      setDropTarget(row.key)
                    }}
                    onDragLeave={() => setDropTarget((t) => (t === row.key ? null : t))}
                    onDrop={(e) => {
                      e.preventDefault()
                      setDropTarget(null)
                      const from = shownKeys.indexOf(dragKey.current)
                      const to = shownKeys.indexOf(row.matchKey)
                      placeRow(dragKey.current, row.matchKey, from < to ? 'after' : 'before')
                      dragKey.current = null
                    }}
                    onDragEnd={() => {
                      dragKey.current = null
                      setDropTarget(null)
                    }}
                  >
                    {editing?.key === row.key ? (
                      <form
                        className="grocery-rename"
                        onSubmit={(e) => {
                          e.preventDefault()
                          renameRow(row, editing.draft)
                        }}
                      >
                        <input
                          className="input"
                          autoFocus
                          value={editing.draft}
                          onChange={(e) => setEditing({ ...editing, draft: e.target.value })}
                          onKeyDown={(e) => e.key === 'Escape' && setEditing(null)}
                          aria-label={`New name for ${row.name}`}
                        />
                        <button type="submit" className="btn btn-primary btn-sm">
                          Save
                        </button>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(null)}>
                          Cancel
                        </button>
                      </form>
                    ) : (
                      <>
                        <label className="grocery-label">
                          <input
                            type="checkbox"
                            checked={Boolean(state.checked[row.key])}
                            onChange={() => toggle(row.key)}
                          />
                          <span className="grocery-text">
                            <span className="grocery-line">
                              <span className="grocery-name">{row.name}</span>
                              {row.quantities && <span className="mono grocery-qty">{row.quantities}</span>}
                            </span>
                            {(row.recipes.length > 0 || row.renamedFrom.length > 0 || mergedInto(row).length > 0) && (
                              <span className="grocery-meta muted" title={row.recipes.join(' · ')}>
                                {[
                                  row.renamedFrom.length > 0 && `was ${row.renamedFrom.join(', ')}`,
                                  mergedInto(row).length > 0 && `includes ${mergedInto(row).map(nameOfKey).join(', ')}`,
                                  row.recipes.length > 1 ? `${row.recipes.length} recipes` : row.recipes[0],
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </span>
                            )}
                          </span>
                        </label>
                        <div className="grocery-controls">
                          {isWalmart && walmart.loaded && !state.checked[row.key] && (
                            <BuyCount
                              name={row.name}
                              match={walmart.matches[row.matchKey]}
                              onQty={(q) => walmart.setQty(row.matchKey, q)}
                            />
                          )}
                          {store.searchUrl && !state.checked[row.key] && (
                            <a
                              className="btn btn-ghost btn-sm grocery-store-link"
                              href={store.searchUrl(row.name)}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`Find ${row.name} at ${store.name}`}
                            >
                              Find
                            </a>
                          )}
                          {sortMode === 'section' && (
                            <select
                              className="grocery-section-select"
                              value={sectionOfRow(row)}
                              onChange={(e) => ingredients.setSection(row.matchKey, e.target.value)}
                              aria-label={`Section for ${row.name}`}
                            >
                              {SECTIONS.map((sec) => (
                                <option key={sec} value={sec}>
                                  {sec}
                                </option>
                              ))}
                            </select>
                          )}
                          {sortMode === 'manual' && (
                            <span className="grocery-move">
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => nudgeRow(row.matchKey, -1)}
                                disabled={shownKeys.indexOf(row.matchKey) === 0}
                                aria-label={`Move ${row.name} up`}
                              >
                                ↑
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => nudgeRow(row.matchKey, 1)}
                                disabled={shownKeys.indexOf(row.matchKey) === shownKeys.length - 1}
                                aria-label={`Move ${row.name} down`}
                              >
                                ↓
                              </button>
                            </span>
                          )}
                          <Menu label={`Options for ${row.name}`} icon="more" iconOnly align="end" buttonClass="btn btn-ghost btn-icon btn-sm grocery-edit">
                            <MenuItem icon="pencil" onSelect={() => setEditing({ key: row.key, draft: row.name })}>
                              Rename
                            </MenuItem>
                            <MenuItem icon="jar" onSelect={() => addRowToPantry(row)}>
                              Have it, add to pantry
                            </MenuItem>
                            {!row.extra && (
                              <MenuItem icon="merge" onSelect={() => setMergingRow(row)}>
                                Merge with…
                              </MenuItem>
                            )}
                            {mergedInto(row).length > 0 && (
                              <MenuItem icon="move" onSelect={() => splitRow(row)}>
                                Split apart
                              </MenuItem>
                            )}
                            {row.extra && (
                              <MenuItem icon="trash" danger onSelect={() => removeExtra(row.key)}>
                                Remove
                              </MenuItem>
                            )}
                          </Menu>
                        </div>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}

          {fromPantry.have.length > 0 && (
            <div className="pantry-skipped">
              <span className="muted">Left off because you have {fromPantry.have.length === 1 ? 'it' : 'them'}:</span>
              {fromPantry.have.map((row) => (
                <button
                  key={row.key}
                  type="button"
                  className="chip chip-toggle"
                  onClick={() => needIt(row, pantryKeyOf(row))}
                  title="Put it back on the list"
                  aria-label={`Put ${row.name} back on the list`}
                >
                  {row.name} <span aria-hidden="true">↩</span>
                </button>
              ))}
            </div>
          )}

          </div>

          <aside className="grocery-aside" aria-label="List summary">
            <div className="panel">
              <div className="panel-row">
                <span className="panel-title">Progress</span>
                <span className="muted mono">
                  {listRows.length - remaining} of {listRows.length}
                </span>
              </div>
              <div
                className="progress"
                role="progressbar"
                aria-label="Items checked off"
                aria-valuemin={0}
                aria-valuemax={listRows.length}
                aria-valuenow={listRows.length - remaining}
              >
                <span style={{ width: `${listRows.length ? ((listRows.length - remaining) / listRows.length) * 100 : 0}%` }} />
              </div>
              {(isWalmart ? cartLines.length : store.route === 'instacart' ? openRows.length : 0) > 0 && fromPantry.ask.length > 0 && (
                <p className="muted">
                  Answer “Still have {fromPantry.ask.length === 1 ? 'this' : 'these'}?” first, then send the list to {isWalmart ? 'Walmart' : 'Instacart'}.
                </p>
              )}
              {store.route === 'instacart' && openRows.length > 0 && fromPantry.ask.length === 0 && (
                <button type="button" className="btn btn-primary panel-wide" onClick={sendToInstacart} disabled={sendingInstacart}>
                  {sendingInstacart ? 'Making your Instacart list…' : sendLabel(store, openRows.length)}
                </button>
              )}
              {store.route === 'search' && openRows.length > 0 && (
                <p className="muted">Tap Find next to an item to look it up at {store.name}.</p>
              )}
              {isWalmart && cartLines.length > 0 && fromPantry.ask.length === 0 && (
                <button type="button" className="btn btn-primary panel-wide" onClick={sendToCart}>
                  Send {cartLines.length} to Walmart cart
                </button>
              )}
              {isWalmart && recentCartCheck && (
                <button type="button" className="btn btn-ghost btn-sm panel-wide" onClick={() => setShowCartCheck(true)}>
                  Check the cart · {recentCartCheck.found.length} of {recentCartCheck.lines.length} found
                </button>
              )}
              {isWalmart && walmart.loaded && unmatched.length > 0 && (
                <p className="muted">
                  {unmatched.length} item{unmatched.length > 1 ? 's' : ''} still need{unmatched.length > 1 ? '' : 's'} a Walmart match.
                </p>
              )}
              <div className="panel-buttons">
                {!isWalmart && openRows.length > 0 && (
                  <>
                    <button type="button" className="btn btn-secondary" onClick={shareList} title="Send the list to another app, or copy it">
                      Share list
                    </button>
                    <button type="button" className="btn btn-secondary" onClick={copyList} title="Copy the items still to get, one per line">
                      Copy list
                    </button>
                  </>
                )}
                {isWalmart && walmart.loaded && unmatched.length > 0 && (
                  <>
                    <button type="button" className="btn btn-secondary" onClick={() => openPicker(unmatched)}>
                      Match items
                    </button>
                    <button type="button" className="btn btn-secondary" onClick={copyUnmatched} title="Copy the unmatched items, one per line">
                      Copy unmatched
                    </button>
                  </>
                )}
                <button type="button" className="btn btn-secondary" onClick={() => window.print()}>
                  Print
                </button>
              </div>
              {remaining < listRows.length && (
                <button type="button" className="btn btn-ghost btn-sm panel-wide" onClick={clearChecked}>
                  Uncheck all
                </button>
              )}
            </div>

            <form className="panel" onSubmit={addExtra}>
              <label htmlFor="grocery-extra" className="panel-title">
                Add something extra
              </label>
              <div className="grocery-add">
                <input
                  id="grocery-extra"
                  className="input"
                  placeholder="Coffee, paper towels…"
                  value={newItem}
                  onChange={(e) => setNewItem(e.target.value)}
                />
                <button type="submit" className="btn btn-soft">
                  Add
                </button>
              </div>
            </form>
          </aside>
        </div>
      )}

      {mergingRow && (
        <GroceryMergeDialog
          row={mergingRow}
          rows={allRows.filter((r) => !r.extra && r.key !== mergingRow.key)}
          onMerge={mergeRows}
          onClose={() => setMergingRow(null)}
        />
      )}

      {showCartCheck && recentCartCheck && (
        <WalmartCartCheck check={recentCartCheck} onToggle={toggleCartFound} onClose={() => setShowCartCheck(false)} />
      )}

      {pickerQueue && (
        <WalmartPicker
          queue={pickerQueue}
          matches={walmart.matches}
          onChoose={walmart.choose}
          onSkip={walmart.skip}
          onClose={() => setPickerQueue(null)}
        />
      )}
    </div>
  )
}

// How many to put in the Walmart cart. Only shown once an item has a match.
function BuyCount({ name, match, onQty }) {
  if (!match?.product || match.skip) return null
  const qty = match.qty || 1
  return (
    <span className="grocery-buy" aria-label={`Buy count for ${name}`} title="How many to add to the Walmart cart">
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => onQty(qty - 1)} disabled={qty <= 1} aria-label={`One fewer ${name}`}>
        −
      </button>
      <span className="mono">{qty}</span>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => onQty(qty + 1)} aria-label={`One more ${name}`}>
        +
      </button>
    </span>
  )
}
