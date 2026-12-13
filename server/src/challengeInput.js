// Pure checks for challenge request bodies and the browse query string (no database, no Express). Return { fields } / { items } / { filters } or { error }.
// The schema's CHECK constraints are the second line of defence; these give friendly messages first.

import { parseId, POSTGRES_INTEGER_MAX } from './ids.js';

// Postgres length() counts code points, so count the same way ([...text] splits by code point, not UTF-16 unit).
export const length = (text) => [...text].length;
// Postgres text cannot store a NUL character (it would be a 500), so treat it as invalid text.
export const isText = (value) => typeof value === 'string' && !value.includes('\0');

export const TAG_PATTERN = /^[a-z0-9][a-z0-9-]{0,29}$/;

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
const checkIsGroup = (v) => (typeof v === 'boolean' ? { value: v } : { error: 'isGroup must be true or false' });
const checkTags = (v) => {
  const badTag = { error: 'Tags are 1 to 30 characters: letters, numbers and hyphens, starting with a letter or number' };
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
  isGroup: [checkIsGroup, false],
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
    if (!Number.isInteger(id) || id < 1 || id > POSTGRES_INTEGER_MAX) return { error: 'Each item needs a valid achievementId' };
    const note = item.note === undefined ? '' : item.note;
    if (!isText(note) || length(note.trim()) > 500) return { error: 'Notes must be 500 characters or fewer' };
    if (seen.has(id)) return { error: 'An achievement can only appear once in a challenge' };
    seen.add(id);
    items.push({ achievementId: id, note: note.trim() });
  }
  return { items };
}

// GET /api/challenges query string -> { filters: { tag, appId, difficulty, joined } } or { error }.
// A filter that was not given is null (the SQL skips it); joined is always a real boolean.
export function parseBrowseQuery(query) {
  const filters = { tag: null, appId: null, difficulty: null, joined: false };
  for (const key of Object.keys(filters)) {
    const raw = query[key];
    if (raw === undefined) continue;
    // Express gives a repeated parameter as an array: not a single filter value. (a[b]=c is just an unknown key named "a[b]" and is ignored.)
    if (typeof raw !== 'string') return { error: 'Invalid filter' };
    if (raw === '') continue; // an empty box in a form means "no filter"
    if (key === 'tag') {
      const tag = raw.trim().toLowerCase();
      if (!TAG_PATTERN.test(tag)) return { error: 'Invalid tag' };
      filters.tag = tag;
    } else if (key === 'appId') {
      filters.appId = parseId(raw);
      if (filters.appId === null) return { error: 'Invalid app id' };
    } else if (key === 'difficulty') {
      // exactly one character 1-5, so "1.5", "01" and "10" are refused
      if (!/^[1-5]$/.test(raw)) return { error: 'Invalid difficulty' };
      filters.difficulty = Number(raw);
    } else {
      if (raw !== '1') return { error: 'Invalid joined filter' };
      filters.joined = true;
    }
  }
  return { filters };
}
