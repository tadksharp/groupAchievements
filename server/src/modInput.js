// Pure checks for mod and mod-achievement request bodies (no database, no Express). Return { fields } or { error }.
// The schema's CHECK constraints are the second line of defence; these give friendly messages first.
import { isText, length } from './challengeInput.js';

const MAX_ID = 2147483647; // the largest value of a Postgres integer column
const API_NAME_PATTERN = /^[A-Za-z0-9_.-]{1,64}$/;

// Each checker returns { value } or { error }.
const textChecker = (min, max, message) => (v) => {
  if (!isText(v)) return { error: message }; // not a string, or contains NUL
  const text = v.trim();
  return length(text) >= min && length(text) <= max ? { value: text } : { error: message };
};
const checkName = textChecker(1, 100, 'Name must be 1 to 100 characters');
const checkDescription = textChecker(0, 1000, 'Description must be 1000 characters or fewer');
const checkParentAppId = (v) =>
  Number.isInteger(v) && v >= 1 && v <= MAX_ID ? { value: v } : { error: 'Pick a game from your library' };
// Not trimmed: a name with spaces is refused instead of silently changed, because mods send it back verbatim.
const checkApiName = (v) =>
  typeof v === 'string' && API_NAME_PATTERN.test(v)
    ? { value: v }
    : { error: 'API name must be 1 to 64 characters: letters, numbers, underscores, dots and hyphens' };
const checkAchievementName = textChecker(1, 100, 'Achievement name must be 1 to 100 characters');
const checkAchievementDescription = textChecker(0, 500, 'Achievement description must be 500 characters or fewer');
const checkHidden = (v) => (typeof v === 'boolean' ? { value: v } : { error: 'hidden must be true or false' });
const checkKeyLabel = textChecker(0, 50, 'Label must be 50 characters or fewer');

// key -> [checker, default used on create when the key is missing (undefined = required), error for this key on partial]
const MOD_FIELDS = {
  name: [checkName],
  description: [checkDescription, ''],
  parentAppId: [checkParentAppId, undefined, "A mod's game cannot be changed"],
};
const ACHIEVEMENT_FIELDS = {
  apiName: [checkApiName, undefined, "An achievement's API name cannot be changed"],
  name: [checkAchievementName],
  description: [checkAchievementDescription, ''],
  hidden: [checkHidden, false],
};

// partial: false = create (missing keys get defaults, required keys must be present); true = update (only sent keys count).
function parseFields(body, specs, { partial }) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'Request body must be a JSON object' };
  }
  const fields = {};
  for (const [key, [check, fallback, lockedMessage]] of Object.entries(specs)) {
    if (!(key in body)) {
      if (partial) continue;
      if (fallback === undefined) return check(undefined); // required: reports that key's error
      fields[key] = fallback;
      continue;
    }
    if (partial && lockedMessage) return { error: lockedMessage };
    const result = check(body[key]);
    if (result.error) return { error: result.error };
    fields[key] = result.value;
  }
  return { fields };
}

export const parseModFields = (body, { partial }) => parseFields(body, MOD_FIELDS, { partial });
export const parseAchievementFields = (body, { partial }) => parseFields(body, ACHIEVEMENT_FIELDS, { partial });

// A key's label is optional free text so an owner can remember what a key is for.
export function parseKeyLabel(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return { error: 'Request body must be a JSON object' };
  if (!('label' in body)) return { label: '' };
  const result = checkKeyLabel(body.label);
  return result.error ? { error: result.error } : { label: result.value };
}
