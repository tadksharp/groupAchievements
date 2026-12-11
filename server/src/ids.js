// parseId: turn a URL segment into a safe integer id, or null if it is not one.

export const POSTGRES_INTEGER_MAX = 2147483647;

export function parseId(text) {
  // Digits only, no leading zero, at most 10 digits.
  if (!/^[1-9]\d{0,9}$/.test(text)) return null;
  const id = Number(text);
  // Postgres INTEGER columns are 4 bytes; a bigger number would make the query fail.
  return id <= POSTGRES_INTEGER_MAX ? id : null;
}
