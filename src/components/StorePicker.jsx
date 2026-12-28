import { STORES } from '../lib/stores'

/**
 * Pick where the grocery list goes. Each choice says what linking to that
 * store means, since the stores don't all work the same way.
 */
export default function StorePicker({ value, onPick }) {
  return (
    <div className="store-picker" role="radiogroup" aria-label="Grocery store">
      {STORES.map((s) => {
        const on = value === s.id
        return (
          <button
            key={s.id}
            type="button"
            role="radio"
            aria-checked={on}
            className={`store-option${on ? ' store-option-on' : ''}`}
            onClick={() => onPick(s.id)}
          >
            <span className="store-option-name">{s.name}</span>
            <span className="store-option-blurb muted">{s.blurb}</span>
          </button>
        )
      })}
    </div>
  )
}
