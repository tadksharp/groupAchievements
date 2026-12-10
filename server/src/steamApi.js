// The only module that talks to the Steam Web API: turns Steam's JSON into small plain objects
// and Steam's failures into one error type. No database, no Express; fetch is injectable for tests.
import { config } from './env.js';

const BASE = 'https://api.steampowered.com';

// kind: 'not_configured' | 'bad_key' | 'rate_limited' | 'unavailable'
export class SteamApiError extends Error {
  constructor(kind, message) {
    super(message ?? kind);
    this.name = 'SteamApiError';
    this.kind = kind;
  }
}

// GET one Steam endpoint. Messages never include the URL or the underlying error: both can hold the key.
async function steamGet(path, params, fetchImpl = fetch) {
  if (!config.steamApiKey) throw new SteamApiError('not_configured', 'STEAM_API_KEY is not set');
  const url = `${BASE}${path}?${new URLSearchParams({ key: config.steamApiKey, ...params })}`;
  let res;
  try {
    res = await fetchImpl(url, { signal: AbortSignal.timeout(8000) });
  } catch {
    throw new SteamApiError('unavailable', 'Could not reach Steam');
  }
  if (res.status >= 500) throw new SteamApiError('unavailable', 'Steam is having problems');
  if (res.status === 429) throw new SteamApiError('rate_limited', 'Steam is rate limiting requests');
  // 400 and 403 mean different things per endpoint, so they go back to the caller. Steam sometimes
  // answers with an HTML or empty body; treat anything that is not JSON as {}.
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body: body ?? {} };
}

// 401/403 normally means Steam rejected our key.
function rejectBadKey({ status }) {
  if (status === 401 || status === 403) throw new SteamApiError('bad_key', 'Steam rejected the API key');
}

export async function getPlayerSummary(steamId, fetchImpl) {
  const res = await steamGet('/ISteamUser/GetPlayerSummaries/v2/', { steamids: steamId }, fetchImpl);
  rejectBadKey(res);
  const player = res.body.response?.players?.[0];
  if (!player) return null;
  return { displayName: player.personaname, avatarUrl: player.avatarfull ?? null };
}

export async function getOwnedGames(steamId, fetchImpl) {
  const res = await steamGet('/IPlayerService/GetOwnedGames/v1/',
    { steamid: steamId, include_appinfo: '1', include_played_free_games: '1' }, fetchImpl);
  rejectBadKey(res);
  const games = res.body.response?.games;
  if (!games) return null; // a private games list gives an empty response object
  return games.map((g) => ({
    appId: g.appid,
    name: g.name,
    iconUrl: g.img_icon_url
      ? `https://media.steampowered.com/steamcommunity/public/images/apps/${g.appid}/${g.img_icon_url}.jpg`
      : null,
    playtimeMinutes: g.playtime_forever ?? 0, // already minutes
  }));
}

export async function getGameSchema(appId, fetchImpl) {
  const res = await steamGet('/ISteamUserStats/GetSchemaForGame/v2/', { appid: String(appId), l: 'english' }, fetchImpl);
  rejectBadKey(res);
  const list = res.body.game?.availableGameStats?.achievements ?? [];
  return list.map((a) => ({
    apiName: a.name,
    name: a.displayName ?? a.name,
    description: a.description ?? '', // Steam omits the description of hidden achievements
    hidden: a.hidden === 1,
    iconUrl: a.icon ?? null,
  }));
}

// Rarity is optional, so any non-200 answer (even 403) gives an empty Map instead of failing the sync.
export async function getGlobalPercentages(appId, fetchImpl) {
  const res = await steamGet('/ISteamUserStats/GetGlobalAchievementPercentagesForApp/v2/', { gameid: String(appId) }, fetchImpl);
  const percentages = new Map();
  if (res.status !== 200) return percentages;
  for (const a of res.body.achievementpercentages?.achievements ?? []) {
    const percent = Number(a.percent); // arrives as a string on some games and a number on others
    if (Number.isFinite(percent)) percentages.set(a.name, Math.min(100, Math.max(0, percent)));
  }
  return percentages;
}

export async function getPlayerAchievements(steamId, appId, fetchImpl) {
  const res = await steamGet('/ISteamUserStats/GetPlayerAchievements/v1/',
    { steamid: steamId, appid: String(appId) }, fetchImpl);
  // Here 403 with an error text means "profile is not public", not a bad key.
  if (res.status === 403 && res.body.playerstats?.error) return null;
  rejectBadKey(res);
  if (res.status === 400) return []; // the game has no stats
  if (res.status !== 200) throw new SteamApiError('unavailable', 'Steam sent an unexpected answer');
  return (res.body.playerstats?.achievements ?? [])
    .filter((a) => a.achieved === 1)
    .map((a) => ({
      apiName: a.apiname,
      // unlocktime 0 means Steam does not know when it was unlocked
      unlockedAt: a.unlocktime ? new Date(a.unlocktime * 1000) : null,
    }));
}
