// The challenge's ordered achievements, with a note box and move/remove buttons on each.
// Never changes `items` itself: every edit builds a new array and hands it to onChange.
// After a move or remove the focused button would vanish or go disabled, so the effect below puts focus on a neighbour.
import { useEffect, useRef } from 'react';
import { firstLetter } from '../lib/format.js';

export default function ChallengeItemList({ items, onChange }) {
  const boxRef = useRef(null);
  const focusNext = useRef(null); // data-focus values to try, in order, once the list has re-rendered

  useEffect(() => {
    if (focusNext.current === null) return;
    for (const name of focusNext.current) {
      const button = boxRef.current.querySelector(`[data-focus="${name}"]`);
      if (button && !button.disabled) {
        button.focus();
        break;
      }
    }
    focusNext.current = null;
  }, [items]);

  function move(index, step) {
    const id = items[index].achievementId;
    // Keep focus on the same kind of button of the moved row; at the top or bottom edge that one is disabled, so try the other.
    focusNext.current = step < 0 ? [`${id}-up`, `${id}-down`] : [`${id}-down`, `${id}-up`];
    const next = [...items]; // copy first: state arrays must not be mutated
    const [item] = next.splice(index, 1);
    next.splice(index + step, 0, item);
    onChange(next);
  }

  function setNote(index, note) {
    onChange(items.map((item, i) => (i === index ? { ...item, note } : item)));
  }

  // Remove: focus the row that takes its place (or the one above); an empty list gets focus on its message.
  function remove(index) {
    const neighbour = items[index + 1] ?? items[index - 1];
    focusNext.current = neighbour ? [`${neighbour.achievementId}-remove`] : ['empty'];
    onChange(items.filter((_, i) => i !== index));
  }

  // One wrapper for both states, so the ref exists whichever one is showing.
  return (
    <div ref={boxRef}>
      {items.length === 0 ? (
        <p className="muted" tabIndex={-1} data-focus="empty">No achievements yet. Add some below.</p>
      ) : (
        <ol className="stack-list">
          {items.map((item, index) => (
            <li key={item.achievementId} className="card item-row">
              {/* An achievement without an icon (a mod's) shows its first letter instead. */}
              <span className="icon-tile">
                {item.iconUrl ? (
                  <img src={item.iconUrl} alt="" width="48" height="48" loading="lazy" />
                ) : (
                  <span aria-hidden="true">{firstLetter(item.name)}</span>
                )}
              </span>
              <div className="achievement-card-body">
                <h3 className="achievement-name">{item.name}</h3>
                <p className="achievement-text">{item.gameName}</p>
                <input
                  type="text"
                  className="note-input"
                  value={item.note}
                  maxLength={500}
                  aria-label={`Note for ${item.name}`}
                  placeholder="Add a note (optional)"
                  onChange={(e) => setNote(index, e.target.value)}
                />
              </div>
              <div className="item-buttons">
                <button type="button" className="secondary compact" disabled={index === 0} data-focus={`${item.achievementId}-up`}
                  aria-label={`Move up: ${item.name}`} onClick={() => move(index, -1)}>Move up</button>
                <button type="button" className="secondary compact" disabled={index === items.length - 1} data-focus={`${item.achievementId}-down`}
                  aria-label={`Move down: ${item.name}`} onClick={() => move(index, 1)}>Move down</button>
                <button type="button" className="secondary compact" data-focus={`${item.achievementId}-remove`}
                  aria-label={`Remove: ${item.name}`} onClick={() => remove(index)}>Remove</button>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
