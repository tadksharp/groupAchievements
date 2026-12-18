// Pure checks for rating and comment request bodies (no database, no Express). Return { rating } / { body } or { error }.
// The schema's CHECK constraints are the second line of defence; these give friendly messages first.
import { length, isText } from './challengeInput.js';

const isObject = (body) => body !== null && typeof body === 'object' && !Array.isArray(body);

// { rating: 4 } -> { rating: 4 }. Only a real JSON number that is a whole number from 1 to 5 passes ("4" does not).
export function parseRating(body) {
  if (!isObject(body)) return { error: 'Request body must be a JSON object' };
  const { rating } = body;
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return { error: 'Rating must be a whole number from 1 to 5' };
  return { rating };
}

// { body: '  hi  ' } -> { body: 'hi' }: trimmed, then 1 to 1000 characters with no NUL.
export function parseComment(input) {
  if (!isObject(input)) return { error: 'Request body must be a JSON object' };
  const text = isText(input.body) ? input.body.trim() : '';
  if (length(text) < 1 || length(text) > 1000) return { error: 'Comment must be 1 to 1000 characters' };
  return { body: text };
}
