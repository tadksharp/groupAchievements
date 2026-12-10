// Sample Steam Web API response bodies and a fake fetch for tests. Tests never call the real Steam.

export const summaryBody = { response: { players: [{ steamid: '76561198000000001', personaname: 'Tad', avatarfull: 'https://avatars.steamstatic.com/abc_full.jpg' }] } };
export const ownedGamesBody = { response: { game_count: 2, games: [
  { appid: 620, name: 'Portal 2', playtime_forever: 754, img_icon_url: '2e478fc6874d06ae5baf0d147f6f21203291aa02' },
  { appid: 440, name: 'Team Fortress 2', playtime_forever: 0, img_icon_url: '' } ] } };
export const privateOwnedGamesBody = { response: {} };
export const schemaBody = { game: { gameName: 'Portal 2', availableGameStats: { achievements: [
  { name: 'ACH.SURVIVE_CONTAINER_RIDE', displayName: 'Wake Up Call', hidden: 0, description: 'Survive the manual override', icon: 'https://cdn.example/a.jpg', icongray: 'https://cdn.example/a_gray.jpg' },
  { name: 'ACH.SECRET', displayName: 'Secret', hidden: 1, icon: 'https://cdn.example/s.jpg', icongray: 'https://cdn.example/s_gray.jpg' } ] } } };
export const noAchievementsSchemaBody = { game: {} };
export const percentagesBody = { achievementpercentages: { achievements: [
  { name: 'ACH.SURVIVE_CONTAINER_RIDE', percent: '92.4' }, { name: 'ACH.SECRET', percent: 0.004 } ] } };
export const playerAchievementsBody = { playerstats: { steamID: '76561198000000001', gameName: 'Portal 2', success: true, achievements: [
  { apiname: 'ACH.SURVIVE_CONTAINER_RIDE', achieved: 1, unlocktime: 1300000000 },
  { apiname: 'ACH.SECRET', achieved: 0, unlocktime: 0 } ] } };
export const privateAchievementsBody = { playerstats: { error: 'Profile is not public', success: false } }; // HTTP 403
export const noStatsBody = { playerstats: { error: 'Requested app has no stats', success: false } }; // HTTP 400

// routes: URL substring -> { status = 200, body } or (url) => { status, body }.
// The result records requested URLs in `.calls`; unmatched URLs get 404 and {}.
export function fakeSteam(routes) {
  const calls = [];
  const impl = async (url) => {
    calls.push(String(url));
    const key = Object.keys(routes).find((substring) => String(url).includes(substring));
    const route = key === undefined ? { status: 404, body: {} } : routes[key];
    const { status = 200, body } = typeof route === 'function' ? route(String(url)) : route;
    // A string body is sent as raw text (for non-JSON answers); anything else is sent as JSON.
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    return {
      status,
      ok: status >= 200 && status < 300,
      json: async () => JSON.parse(text),
      text: async () => text,
    };
  };
  impl.calls = calls;
  return impl;
}
