// Turns the editor form's details into the request body for creating or updating a challenge.
// Plain functions, so they can be tested without a browser.

// The form's text box holds "a, b"; the API wants ["a", "b"]. The server does the real validation.
function parseTags(text) {
  return text.split(',').map((tag) => tag.trim()).filter((tag) => tag !== '');
}

// `loaded` is the details as last loaded or saved (same shape as `details`); leave it out when creating.
// isPublic / isGroup are sent only when the user changed them: otherwise an editor tab opened before
// another tab turned group on would switch it back off on any save (and revoke the invite link).
export function detailsToBody(details, loaded) {
  const body = {
    name: details.name,
    quote: details.quote,
    difficulty: Number(details.difficulty), // a <select> gives a string
    tags: parseTags(details.tagsText),
  };
  if (!loaded || details.isPublic !== loaded.isPublic) body.isPublic = details.isPublic;
  if (!loaded || details.isGroup !== loaded.isGroup) body.isGroup = details.isGroup;
  return body;
}
