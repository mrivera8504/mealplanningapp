import { describe, expect, it } from 'vitest'
import { cleanBarcode, lookupBarcode, productNameFrom } from './barcode'

describe('cleanBarcode', () => {
  it('keeps grocery-length runs of digits', () => {
    expect(cleanBarcode(' 0 78742 37008 0 ')).toBe('078742370080')
    expect(cleanBarcode('1234')).toBeNull()
    expect(cleanBarcode('')).toBeNull()
  })
})

describe('productNameFrom', () => {
  it('puts the brand in front unless the name has it', () => {
    expect(productNameFrom({ product_name: 'Large White Eggs', brands: 'Great Value, Walmart' })).toBe('Great Value Large White Eggs')
    expect(productNameFrom({ product_name: 'Great Value Eggs', brands: 'Great Value' })).toBe('Great Value Eggs')
    expect(productNameFrom({ product_name_en: 'Rice', product_name: 'Riz' })).toBe('Rice')
    expect(productNameFrom({})).toBeNull()
  })
})

describe('lookupBarcode', () => {
  const answer = (status, body) => async () => ({ status, ok: status < 400, json: async () => body })
  it('returns the product name when found', async () => {
    expect(await lookupBarcode('123', answer(200, { status: 1, product: { product_name: 'Eggs' } }))).toBe('Eggs')
  })
  it('returns null when the database has no such product', async () => {
    expect(await lookupBarcode('123', answer(404, {}))).toBeNull()
    expect(await lookupBarcode('123', answer(200, { status: 0 }))).toBeNull()
  })
  it('throws when the lookup fails', async () => {
    await expect(lookupBarcode('123', answer(500, {}))).rejects.toThrow()
  })
})
