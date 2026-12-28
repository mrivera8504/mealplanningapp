/**
 * Where the grocery list goes. Each store has one way of taking the list,
 * because the big chains don't share one:
 *
 * - 'walmart-cart': Walmart's add-to-cart link, fed by the Match items
 *   picker (pasted walmart.com links). Works with no keys.

 * - 'search': no outside app can fill these carts without a partner deal or a
 *   developer sign-up, so each item links to the store's own search, and the
 *   whole list can be copied or shared.
 * - 'list': Instacart and any other store. Copy, share or print. Instacart's
 *   Developer Platform can build a list page from item names, but it needs an
 *   approved API key, so for now it works like the others.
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
    route: 'list',
    blurb:
      'Instacart carries many chains, such as Costco, Aldi and Meijer, depending on where you live. Share or copy the list, then add the items in Instacart.',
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
  return null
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
