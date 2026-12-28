/**
 * Where the grocery list goes. Each store has one way of taking the list,
 * because the big chains don't share one:
 *
 * - 'walmart-cart': Walmart's add-to-cart link, fed by the Match items
 *   picker (pasted walmart.com links). Works with no keys.
 * - 'instacart': the Instacart Developer Platform builds a shopping list page
 *   from the item names (see netlify/functions/instacart.mts). The shopper
 *   picks the store on Instacart and signs in there. Needs INSTACART_API_KEY;
 *   without it the list is copied instead.
 * - 'search': no outside app can fill these carts without a partner deal or a
 *   developer sign-up, so each item links to the store's own search, and the
 *   whole list can be copied or shared.
 * - 'list': any other store. Copy, share or print.
 */

export const STORES = [
  {
    id: 'walmart',
    name: 'Walmart',
    route: 'walmart-cart',
    blurb: 'Match each item to a Walmart product once, then send the whole list to your Walmart cart.',
  },
  {
    id: 'instacart',
    name: 'A store on Instacart',
    route: 'instacart',
    blurb:
      'Instacart carries many chains, such as Costco, Aldi and Meijer, depending on where you live. The list opens on Instacart, where you pick your store and sign in.',
  },
  {
    id: 'kroger',
    name: 'Kroger',
    route: 'search',
    blurb: 'Each item links to its search on kroger.com, and you can copy or share the whole list.',
    searchUrl: (q) => `https://www.kroger.com/search?${new URLSearchParams({ query: q })}`,
  },
  {
    id: 'target',
    name: 'Target',
    route: 'search',
    blurb: 'Each item links to its search on target.com, and you can copy or share the whole list.',
    searchUrl: (q) => `https://www.target.com/s?${new URLSearchParams({ searchTerm: q })}`,
  },
  {
    id: 'amazonfresh',
    name: 'Amazon Fresh',
    route: 'search',
    blurb: 'Each item links to its search in Amazon Fresh, and you can copy or share the whole list.',
    searchUrl: (q) => `https://www.amazon.com/s?${new URLSearchParams({ k: q, i: 'amazonfresh' })}`,
  },
  {
    id: 'other',
    name: 'Somewhere else',
    route: 'list',
    blurb: 'Copy, share or print the list to take to any store.',
  },
]

const BY_ID = Object.fromEntries(STORES.map((s) => [s.id, s]))

/** The chosen store. Nothing chosen yet means Walmart, which is how the app has always worked. */
export function storeFor(id) {
  return BY_ID[id] || BY_ID.walmart
}

/** Label for the send button, e.g. "Send 12 to Instacart". */
export function sendLabel(store, count) {
  if (store.route === 'walmart-cart') return `Send ${count} to Walmart cart`
  if (store.route === 'instacart') return `Send ${count} to Instacart`
  return null
}

/**
 * Instacart line items. The name is Instacart's search term; the app's own
 * amounts ("2 cups, 1 lb") are shown alongside instead of guessed into
 * Instacart's units, so the shopper sees what the recipes call for.
 */
export function instacartLineItems(rows) {
  const seen = new Set()
  const out = []
  for (const r of rows) {
    const name = (r.name || '').trim()
    if (!name) continue
    const key = name.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    const qty = (r.quantities || '').trim()
    out.push(qty ? { name, display_text: `${name} (${qty})` } : { name })
  }
  return out
}

export class StoreError extends Error {
  constructor(code) {
    super(code)
    this.code = code
  }
}

/** Ask the server for an Instacart shopping list link. Resolves to the link. */
export async function createInstacartList(title, rows, linkback) {
  const res = await fetch('/api/instacart', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title, items: instacartLineItems(rows), linkback }),
  })
  // Without the function running (plain `vite` dev), the SPA fallback answers with HTML.
  if (!(res.headers.get('content-type') || '').includes('json')) throw new StoreError('not_configured')
  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data.url) throw new StoreError(data.error || 'upstream_error')
  return data.url
}

/** Share sheet where the device has one (most phones), otherwise false so the caller can copy instead. */
export async function shareText(title, text) {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return false
  try {
    await navigator.share({ title, text })
    return true
  } catch (err) {
    // Closing the share sheet counts as handled; anything else falls back to copying.
    return err?.name === 'AbortError'
  }
}
