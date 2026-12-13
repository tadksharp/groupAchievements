// Controlled form for a challenge's details; the parent owns the values. `children` (a submit row) renders as the card's last row.
import { DIFFICULTIES } from '../lib/messages.js';

export default function ChallengeDetailsForm({ value, onChange, children }) {
  // Copy the old values and replace one field, so the parent always gets a new object.
  const set = (field) => (e) => onChange({ ...value, [field]: e.target.value });

  return (
    <div className="form">
      <label className="field">
        Name
        <input type="text" value={value.name} onChange={set('name')} maxLength={100} required />
      </label>
      <label className="field">
        Quote
        <textarea value={value.quote} onChange={set('quote')} maxLength={280} rows={3} />
        <span className="muted">{value.quote.length} / 280</span>
      </label>
      <label className="field">
        Difficulty
        <select value={value.difficulty} onChange={set('difficulty')}>
          {DIFFICULTIES.map((label, i) => (
            <option key={label} value={i + 1}>{label}</option>
          ))}
        </select>
      </label>
      <label className="field">
        Tags
        <input type="text" value={value.tagsText} onChange={set('tagsText')} />
        <span className="muted">Up to 10, letters, numbers and hyphens, e.g. soulslike, no-hit</span>
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={value.isPublic}
          onChange={(e) => onChange({ ...value, isPublic: e.target.checked })}
        />
        Public: anyone can find and join this challenge
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={value.isGroup}
          onChange={(e) => onChange({ ...value, isGroup: e.target.checked })}
        />
        Group challenge: invite friends with a link
      </label>
      <p className="muted">Members can see each other's progress.</p>
      {children}
    </div>
  );
}
