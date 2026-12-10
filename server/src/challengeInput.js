// Pure checks for challenge request bodies (no database, no Express). Return { fields } / { items } or { error }.
// The schema's CHECK constraints are the second line of defence; these give friendly messages first.

// Postgres length() counts code points, so count the same way ([...text] splits by code point, not UTF-16 unit).
const length = (text) => [...text].length;
const isText = (value) => typeof value === 'string';

const TAG_PATTERN = /^[a-z0-9][a-z0-9-]{0,29}$/;
const MAX_ID = 2147483647; // the largest value of a Postgres integer column

// Each checker returns { value } or { error }.
const checkName = (v) => {
  const text = isText(v) ? v.trim() : '';
  return length(text) >= 1 && length(text) <= 100 ? { value: text } : { error: 'Name must be 1 to 100 characters' };
};
const checkQuote = (v) =>
  isText(v) && length(v.trim()) <= 280 ? { value: v.trim() } : { error: 'Quote must be 280 characters or fewer' };
const checkDifficulty = (v) =>
  Number.isInteger(v) && v >= 1 && v <= 5 ? { value: v } : { error: 'Difficulty must be a whole number from 1 to 5' };
const checkIsPublic = (v) => (typeof v === 'boolean' ? { value: v } : { error: 'isPublic must be true or false' });
const checkTags = (v) => {
  const badTag = { error: 'Tags are 1 to 30 characters: letters, numbers and hyphens' };
  if (!Array.isArray(v)) return badTag;
  const tags = [];
  for (const raw of v) {
    if (!isText(raw)) return badTag;
    const tag = raw.trim().toLowerCase();
    if (!TAG_PATTERN.test(tag)) return badTag;
    if (!tags.includes(tag)) tags.push(tag); // duplicates are dropped, not an error
  }
  return tags.length > 10 ? { error: 'Use at most 10 tags' } : { value: tags };
};

// key in the body -> [checker, default used when creating and the key is missing]
// (name has no default: it is required).
const FIELDS = {
  name: [checkName],
  quote: [checkQuote, ''],
  difficulty: [checkDifficulty, 3],
  isPublic: [checkIsPublic, false],
  tags: [checkTags, []],
};

// partial: false = create (missing keys get defaults, name required); true = update (only sent keys count).
export function parseChallengeFields(body, { partial }) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'Request body must be a JSON object' };
  }
  const fields = {};
  for (const [key, [check, fallback]] of Object.entries(FIELDS)) {
    if (!(key in body)) {
      if (!partial) {
        if (key === 'name') return check(undefined); // required: reports the name error
        fields[key] = fallback;
      }
      continue;
    }
    const result = check(body[key]);
    if (result.error) return { error: result.error };
    fields[key] = result.value;
  }
  if (partial && Object.keys(fields).length === 0) return { error: 'Nothing to update' };
  return { fields };
}

// body.items = [{ achievementId, note? }, ...] -> { items: [{ achievementId, note }] }.
// Whether the achievements exist or are owned is checked later, against the database.
export function parseItems(body) {
  if (!body || !Array.isArray(body.items)) return { error: 'items must be a list' };
  if (body.items.length > 100) return { error: 'A challenge can have at most 100 achievements' };
  const items = [];
  const seen = new Set();
  for (const item of body.items) {
    const id = item?.achievementId;
    if (!Number.isInteger(id) || id < 1 || id > MAX_ID) return { error: 'Each item needs a valid achievementId' };
    const note = item.note === undefined ? '' : item.note;
    if (!isText(note) || length(note.trim()) > 500) return { error: 'Notes must be 500 characters or fewer' };
    if (seen.has(id)) return { error: 'An achievement can only appear once in a challenge' };
    seen.add(id);
    items.push({ achievementId: id, note: note.trim() });
  }
  return { items };
}
