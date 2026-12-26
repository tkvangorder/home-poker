import type { PreActionChoice } from '../game/preAction'

/**
 * Shown while the player waits on others: what to do as soon as the action reaches them. Check
 * while they owe nothing; fold or call, one ticked at most, once they do. The boxes stand where the
 * action bar's matching buttons will be, so a click just as the turn arrives lands on the same action.
 */
export function PreActionBar({
  choice,
  toCall,
  allIn,
  money,
  choose,
}: {
  choice: PreActionChoice | null
  /** What the player owes right now; 0 when they could check. */
  toCall: number
  /** Calling would put the whole stack in. */
  allIn: boolean
  money: (cents: number) => string
  choose: (choice: PreActionChoice | null) => void
}) {
  const box = (value: PreActionChoice, label: string) => (
    <label className={value}>
      <input type="checkbox" checked={choice === value} onChange={(e) => choose(e.target.checked ? value : null)} />
      <span>{label}</span>
    </label>
  )
  return (
    <div className="actionBar preActions" role="group" aria-label="Choose your action ahead of your turn">
      <div className="choices">
        {toCall > 0 ? (
          <>
            {box('fold', 'Fold')}
            {box('call', (allIn ? 'All in ' : 'Call ') + money(toCall))}
          </>
        ) : (
          <>
            <span className="foldSpace" aria-hidden="true" />
            {box('check', 'Check')}
          </>
        )}
        <span className="raiseSpace" aria-hidden="true" />
      </div>
    </div>
  )
}
