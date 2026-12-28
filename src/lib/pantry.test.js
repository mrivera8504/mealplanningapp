import { describe, expect, it } from 'vitest'
import {
  addToPantry,
  markChecked,
  pantryEntryFor,
  pantryHits,
  rememberBarcode,
  removeFromPantry,
  singularKey,
  splitByPantry,
  suggestPantryName,
} from './pantry'

describe('singularKey', () => {
  it('drops plural endings word by word', () => {
    expect(singularKey('eggs')).toBe('egg')
    expect(singularKey('tomatoes')).toBe('tomato')
    expect(singularKey('berries')).toBe('berry')
    expect(singularKey('green beans')).toBe('green bean')
    expect(singularKey('peaches')).toBe('peach')
    expect(singularKey('swiss')).toBe('swiss')
    expect(singularKey('rice')).toBe('rice')
  })
})

describe('addToPantry', () => {
  it('adds several items typed with commas or new lines', () => {
    const { data, added } = addToPantry({ items: {} }, 'Eggs, rice\nchicken broth', {}, 5)
    expect(added).toEqual(['Eggs', 'rice', 'chicken broth'])
    expect(data.items.eggs).toEqual({ name: 'Eggs', addedAt: 5 })
    expect(Object.keys(data.items)).toHaveLength(3)
  })

  it('leaves alone what is already there, plural or not', () => {
    const start = { items: { eggs: { name: 'Eggs', addedAt: 1 } } }
    const { data, added, already } = addToPantry(start, 'egg', {}, 9)
    expect(added).toEqual([])
    expect(already).toEqual(['Eggs'])
    expect(data.items).toEqual(start.items)
  })

  it('files a merged ingredient under the name it was merged into', () => {
    const { data } = addToPantry({ items: {} }, 'yellow onion', { 'yellow onion': 'onion' }, 1)
    expect(Object.keys(data.items)).toEqual(['onion'])
  })

  it('keeps remembered barcodes', () => {
    const { data } = addToPantry({ items: {}, barcodes: { 123: 'eggs' } }, 'rice')
    expect(data.barcodes).toEqual({ 123: 'eggs' })
  })
})

describe('pantryEntryFor', () => {
  const items = { eggs: { name: 'Eggs' }, cheese: { name: 'Cheese' } }
  it('matches the same item, ignoring plurals', () => {
    expect(pantryEntryFor(items, 'egg')?.key).toBe('eggs')
  })
  it('never lets a general item answer for a specific one', () => {
    expect(pantryEntryFor(items, 'cream cheese')).toBeNull()
  })
})

describe('splitByPantry', () => {
  const rows = [
    { key: 'eggs', matchKey: 'eggs', name: 'eggs' },
    { key: 'milk', matchKey: 'milk', name: 'milk' },
    { key: 'rice', matchKey: 'rice', name: 'rice' },
    { key: 'extra-1', matchKey: 'butter', name: 'Butter' },
  ]
  const pantry = { egg: { name: 'egg' }, rice: { name: 'Rice' }, butter: { name: 'butter' } }

  it('asks about pantry items, leaves off what she has, and keeps the rest', () => {
    const { ask, have, rest } = splitByPantry(rows, pantry, { rice: 'have' })
    expect(ask.map((r) => r.key)).toEqual(['eggs', 'extra-1'])
    expect(ask[0].pantryKey).toBe('egg')
    expect(have.map((r) => r.key)).toEqual(['rice'])
    expect(rest.map((r) => r.key)).toEqual(['milk'])
  })

  it("doesn't ask about something already checked off", () => {
    const { ask, rest } = splitByPantry(rows, pantry, {}, { eggs: true })
    expect(ask.map((r) => r.key)).not.toContain('eggs')
    expect(rest.map((r) => r.key)).toContain('eggs')
  })

  it('shows the whole list when the pantry is empty', () => {
    expect(splitByPantry(rows, {}).rest).toHaveLength(4)
  })
})

describe('pantryHits', () => {
  const recipe = {
    ingredients: [{ name: 'large eggs' }, { name: 'sharp cheddar cheese' }, { name: 'cream cheese' }, { name: 'flour' }],
  }
  it('names the pantry items a recipe uses', () => {
    const items = { eggs: { name: 'Eggs' }, 'cheddar cheese': { name: 'Cheddar cheese' }, milk: { name: 'Milk' } }
    expect(pantryHits(recipe, items).sort()).toEqual(['Cheddar cheese', 'Eggs'])
  })
  it('is empty with an empty pantry', () => {
    expect(pantryHits(recipe, {})).toEqual([])
  })
})

describe('suggestPantryName', () => {
  const known = ['eggs', 'rice', 'brown rice', 'chicken broth']
  it('shortens a product name to a name the app knows', () => {
    expect(suggestPantryName('Great Value Large White Eggs, 12 Count', known)).toBe('eggs')
    expect(suggestPantryName('Minute Brown Rice', known)).toBe('brown rice')
  })
  it('gives null when nothing fits', () => {
    expect(suggestPantryName('Cheerios', known)).toBeNull()
  })
})

describe('small edits', () => {
  it('removes, marks checked and remembers barcodes', () => {
    const data = { items: { eggs: { name: 'Eggs', addedAt: 1 } } }
    expect(removeFromPantry(data, 'eggs').items).toEqual({})
    expect(markChecked(data, 'eggs', 7).items.eggs.checkedAt).toBe(7)
    expect(markChecked(data, 'nope', 7)).toBe(data)
    expect(rememberBarcode(data, '0123', 'Eggs').barcodes).toEqual({ '0123': 'Eggs' })
  })
})
