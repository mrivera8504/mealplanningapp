import { describe, expect, it } from 'vitest'
import { STORES, instacartLineItems, sendLabel, storeFor } from './stores'

describe('storeFor', () => {
  it('falls back to Walmart when nothing is chosen', () => {
    expect(storeFor(undefined).id).toBe('walmart')
    expect(storeFor('nope').id).toBe('walmart')
  })

  it('finds a chosen store', () => {
    expect(storeFor('target').name).toBe('Target')
  })

  it('gives every search store a search link', () => {
    for (const s of STORES.filter((x) => x.route === 'search')) {
      const url = new URL(s.searchUrl('green onions & garlic'))
      expect(url.protocol).toBe('https:')
      expect(url.search).toContain('green+onions+%26+garlic')
    }
  })
})

describe('sendLabel', () => {
  it('names the store that takes a list', () => {
    expect(sendLabel(storeFor('walmart'), 3)).toBe('Send 3 to Walmart cart')
    expect(sendLabel(storeFor('instacart'), 1)).toBe('Send 1 to Instacart')
    expect(sendLabel(storeFor('target'), 2)).toBeNull()
  })
})

describe('instacartLineItems', () => {
  it('keeps the app amounts as display text and drops blanks and repeats', () => {
    expect(
      instacartLineItems([
        { name: 'Eggs', quantities: '12' },
        { name: 'eggs', quantities: '6' },
        { name: '  ', quantities: '1' },
        { name: 'Salt', quantities: '' },
      ])
    ).toEqual([{ name: 'Eggs', display_text: 'Eggs (12)' }, { name: 'Salt' }])
  })
})
