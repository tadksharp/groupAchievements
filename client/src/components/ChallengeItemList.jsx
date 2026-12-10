// The challenge's ordered achievements, with a note box and move/remove buttons on each.
// Never changes `items` itself: every edit builds a new array and hands it to onChange.

export default function ChallengeItemList({ items, onChange }) {
  function move(index, step) {
    const next = [...items]; // copy first: state arrays must not be mutated
    const [item] = next.splice(index, 1);
    next.splice(index + step, 0, item);
    onChange(next);
  }

  function setNote(index, note) {
    onChange(items.map((item, i) => (i === index ? { ...item, note } : item)));
  }

  if (items.length === 0) return <p className="muted">No achievements yet. Add some below.</p>;

  return (
    <ol className="item-list">
      {items.map((item, index) => (
        <li key={item.achievementId} className="item-row">
          {item.iconUrl ? (
            <img className="achievement-icon" src={item.iconUrl} alt="" width="48" height="48" loading="lazy" />
          ) : (
            <span className="achievement-icon achievement-icon-placeholder" />
          )}
          <div className="achievement-body">
            <h3 className="achievement-name">{item.name}</h3>
            <p className="muted">{item.gameName}</p>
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
            <button type="button" className="secondary" disabled={index === 0}
              aria-label={`Move up: ${item.name}`} onClick={() => move(index, -1)}>Move up</button>
            <button type="button" className="secondary" disabled={index === items.length - 1}
              aria-label={`Move down: ${item.name}`} onClick={() => move(index, 1)}>Move down</button>
            <button type="button" className="secondary"
              aria-label={`Remove: ${item.name}`} onClick={() => onChange(items.filter((_, i) => i !== index))}>Remove</button>
          </div>
        </li>
      ))}
    </ol>
  );
}
