// Loads, saves and deletes one challenge for the editor page, and holds its editable state.
// Kept out of ChallengeEditor.jsx so the page file stays about layout.
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';

export const EMPTY_DETAILS = { name: '', quote: '', difficulty: 3, isPublic: false, isGroup: false, tagsText: '' };

// The form's text box holds "a, b"; the API wants ["a", "b"]. The server does the real validation.
function parseTags(text) {
  return text.split(',').map((tag) => tag.trim()).filter((tag) => tag !== '');
}

export function detailsToBody(details) {
  return {
    name: details.name,
    quote: details.quote,
    difficulty: Number(details.difficulty), // a <select> gives a string
    isPublic: details.isPublic,
    isGroup: details.isGroup,
    tags: parseTags(details.tagsText),
  };
}

function toDetails(challenge) {
  const { name, quote, difficulty, isPublic, isGroup, tags } = challenge;
  return { name, quote, difficulty, isPublic, isGroup, tagsText: tags.join(', ') };
}

// Keep only what the editor shows and edits; the server's items carry more.
function toItems(challenge) {
  return challenge.items.map(({ achievementId, note, name, iconUrl, gameName }) => ({
    achievementId, note, name, iconUrl, gameName,
  }));
}

export default function useChallengeEditor(id) {
  const { refresh } = useAuth();
  const navigate = useNavigate();
  const [isOwner, setIsOwner] = useState(false);
  const [details, setDetails] = useState(null); // null until loaded
  const [items, setItems] = useState([]);
  const [loadError, setLoadError] = useState(null); // { message, notFound }
  const [reloadCount, setReloadCount] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null); // { text, error }
  const [deleting, setDeleting] = useState(false);

  function applyChallenge(challenge) {
    setIsOwner(challenge.isOwner);
    setDetails(toDetails(challenge));
    setItems(toItems(challenge));
    setDirty(false);
  }

  useEffect(() => {
    let cancelled = false; // the page may unmount before the response arrives
    api(`/challenges/${id}`)
      .then((result) => {
        if (cancelled) return;
        applyChallenge(result.challenge);
        setLoadError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        if (err.status === 401) refresh();
        setLoadError({ message: err.message, notFound: err.status === 404 || err.status === 400 });
      });
    return () => {
      cancelled = true;
    };
  }, [id, reloadCount]); // refresh is only called here, never a reason to reload

  // While there are unsaved changes, ask the browser to confirm a reload or tab close.
  // In-app links are not blocked (that would need React Router's data router).
  useEffect(() => {
    if (!dirty) return;
    const warn = (event) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn); // runs when dirty changes or on unmount
  }, [dirty]);

  // Every edit marks the form dirty and clears the old "Saved." or error line.
  function edited() {
    setDirty(true);
    setMessage(null);
  }
  function changeDetails(next) {
    setDetails(next);
    edited();
  }
  function changeItems(next) {
    setItems(next);
    edited();
  }

  async function save() {
    setSaving(true);
    setMessage(null);
    let detailsSaved = false;
    try {
      await api(`/challenges/${id}`, { method: 'PATCH', body: detailsToBody(details) });
      detailsSaved = true;
      const result = await api(`/challenges/${id}/items`, {
        method: 'PUT',
        body: { items: items.map(({ achievementId, note }) => ({ achievementId, note })) },
      });
      applyChallenge(result.challenge);
      setMessage({ text: 'Saved.', error: false });
    } catch (err) {
      if (err.status === 401) refresh();
      else {
        // The PATCH is already stored when only the PUT failed, so say so.
        const text = detailsSaved
          ? `Details saved, but the achievement list was not: ${err.message}`
          : err.message;
        setMessage({ text, error: true });
      }
    }
    setSaving(false);
  }

  async function remove() {
    setDeleting(true);
    setMessage(null);
    try {
      await api(`/challenges/${id}`, { method: 'DELETE' });
      navigate('/challenges/mine', { replace: true }); // replace: Back must not land on the deleted challenge's 404
    } catch (err) {
      if (err.status === 401) refresh();
      else setMessage({ text: err.message, error: true });
      setDeleting(false);
    }
  }

  function retry() {
    setLoadError(null);
    setReloadCount((n) => n + 1);
  }

  return { isOwner, details, items, loadError, dirty, saving, message, deleting, changeDetails, changeItems, save, remove, retry };
}
