// runSeed(pool): resets the demo account and the fictional sample world, then recreates it (data lives in seedData.js).
// One transaction, so a failure leaves the database exactly as it was. Safe to run again at any time.
import { clearStaleCompletions, stampCompletions } from './completions.js';
import { newSecret } from './secrets.js';
import {
  SAMPLE_APP_ID_MIN, SAMPLE_STEAM_IDS, users, games, mods, achievements, unlocks, challenges, ratings, comments,
} from './seedData.js';

// Any number works; it only has to be the same in every seed run. Two seeds take turns on this lock.
export const SEED_LOCK_ID = 2610;

// "Sample users" below are the demo user plus the three fixed SteamIDs ($1 in those statements).

// Undo everything a previous run created, in an order the foreign keys allow.
async function reset(client) {
  // 1. Challenges made by the demo and sample users. Their items, tags and participants go with them (ON DELETE CASCADE),
  //    so real users' joins and completions in those challenges are lost too.
  //    This must come before the games are deleted: challenge_items.achievement_id is ON DELETE RESTRICT.
  await client.query(
    `DELETE FROM challenges WHERE creator_id IN (SELECT u.id FROM users u WHERE u.is_demo OR u.steam_id = ANY($1))`,
    [SAMPLE_STEAM_IDS]);

  // 2. Other users' challenges may still hold sample achievements (a real user added one to their own challenge).
  //    RESTRICT would block deleting the games, so remove just those items first: a real user's challenge loses them.
  //    "Doomed" games are the sample Steam games, mods under them (whoever wrote them: they go by cascade) and mods written by the demo or sample users.
  //    The remaining items keep their positions, which may now have gaps: allowed, positions must be unique, not contiguous.
  const removed = await client.query(
    `DELETE FROM challenge_items
      WHERE achievement_id IN (
        SELECT a.id FROM achievements a JOIN games g ON g.id = a.game_id
         WHERE g.steam_appid >= $2
            OR g.parent_game_id IN (SELECT id FROM games WHERE steam_appid >= $2)
            OR g.id IN (SELECT m.game_id FROM mods m JOIN users u ON u.id = m.author_id
                          WHERE u.is_demo OR u.steam_id = ANY($1)))
      RETURNING challenge_id`,
    [SAMPLE_STEAM_IDS, SAMPLE_APP_ID_MIN]);
  // Someone who had finished such a challenge may no longer be complete, or the challenge may now be empty.
  for (const id of new Set(removed.rows.map((r) => r.challenge_id))) await clearStaleCompletions(client, id);

  // 3. Games of mods written by the demo or sample users. Cascades to the mod, its achievements, keys, link tokens
  //    and unlocks: real users lose their link tokens for these mods and their unlocks of these mods' achievements.
  await client.query(
    `DELETE FROM games WHERE id IN (
       SELECT m.game_id FROM mods m JOIN users u ON u.id = m.author_id WHERE u.is_demo OR u.steam_id = ANY($1))`,
    [SAMPLE_STEAM_IDS]);

  // 4. The sample Steam games (real app ids are far below the sample range). Cascades to their achievements,
  //    to everyone's user_games and unlocks of them, and to any mod registered on them.
  await client.query('DELETE FROM games WHERE steam_appid >= $1', [SAMPLE_APP_ID_MIN]);

  // 5. The three sample users, after their challenges and mods are gone. Never the demo user: sessions point at it.
  await client.query('DELETE FROM users WHERE steam_id = ANY($1)', [SAMPLE_STEAM_IDS]);

  // 6. What the demo user collected (the sample users' rows went with them in step 5). Last, because it needs nothing above.
  await client.query('DELETE FROM user_games WHERE user_id IN (SELECT id FROM users WHERE is_demo)');
  await client.query('DELETE FROM user_achievements WHERE user_id IN (SELECT id FROM users WHERE is_demo)');
  await client.query('DELETE FROM challenge_participants WHERE user_id IN (SELECT id FROM users WHERE is_demo)');
  await client.query('DELETE FROM link_tokens WHERE user_id IN (SELECT id FROM users WHERE is_demo)');
  // The demo user is kept, so their ratings and comments stay behind unless removed here (including ones on real
  // users' challenges). The sample users' and sample challenges' rows were already removed by the cascades above.
  await client.query('DELETE FROM challenge_ratings WHERE user_id IN (SELECT id FROM users WHERE is_demo)');
  await client.query('DELETE FROM challenge_comments WHERE user_id IN (SELECT id FROM users WHERE is_demo)');
}

// Dates below are `now() - make_interval(days => $n::int)`: computed in SQL so the data always looks recent,
// and a null number gives NULL (unknown time).

// The seed's work, run on a client that is already inside a transaction and holds the seed lock.
// Split out so POST /api/demo/reset can check its cooldown under the same lock, in the same transaction.
export async function seedWorld(client) {
  await reset(client);

  // key -> database id, so the data can refer to rows by key.
  const ids = { users: new Map(), games: new Map(), achievements: new Map(), challenges: new Map() };

  // The demo user: the same statement as POST /api/auth/demo, so it works whether or not the user exists yet.
  const demo = await client.query(
    `INSERT INTO users (display_name, is_demo) VALUES ('Demo Player', true)
     ON CONFLICT (is_demo) WHERE is_demo
     DO UPDATE SET display_name = users.display_name
     RETURNING id`);
  ids.users.set('demo', demo.rows[0].id);
  for (const u of users) {
    const { rows } = await client.query(
      'INSERT INTO users (steam_id, display_name) VALUES ($1, $2) RETURNING id', [u.steamId, u.name]);
    ids.users.set(u.key, rows[0].id);
  }

  // Steam games and who owns them. last_synced_at marks a game as synced, so the Library shows its progress.
  for (const g of games) {
    const { rows } = await client.query(
      `INSERT INTO games (kind, steam_appid, name) VALUES ('steam', $1, $2) RETURNING id`, [g.appId, g.name]);
    ids.games.set(g.key, { id: rows[0].id, kind: 'steam' });
    for (const [owner, [playtime, syncedDaysAgo]] of Object.entries(g.owners)) {
      await client.query(
        `INSERT INTO user_games (user_id, game_id, playtime_minutes, last_synced_at) VALUES ($1, $2, $3, now() - make_interval(days => $4::int))`,
        [ids.users.get(owner), rows[0].id, playtime, syncedDaysAgo]);
    }
  }
  // The owned-games list counts as fetched, which is what stops the Library asking for a first sync.
  // The demo user's is "now": POST /api/demo/reset measures its two-minute cooldown from it.
  await client.query(
    `UPDATE users SET library_synced_at = CASE WHEN id = $1 THEN now() ELSE now() - interval '1 day' END WHERE id = ANY($2)`,
    [ids.users.get('demo'), [ids.users.get('demo'), ids.users.get('author')]]);

  // Mods: a games row of kind 'mod' under the Steam game, a mods row, and API keys. Only hashes are stored;
  // the plaintext keys are never kept or shown, so nobody can use them (the Test Console makes fresh ones).
  for (const m of mods) {
    const game = await client.query(
      `INSERT INTO games (kind, parent_game_id, name) VALUES ('mod', $1, $2) RETURNING id`,
      [ids.games.get(m.parent).id, m.name]);
    ids.games.set(m.key, { id: game.rows[0].id, kind: 'mod' });
    const mod = await client.query(
      'INSERT INTO mods (author_id, game_id, description) VALUES ($1, $2, $3) RETURNING id',
      [ids.users.get(m.author), game.rows[0].id, m.description]);
    for (const k of m.keys) {
      const secret = newSecret('modkey');
      await client.query(
        `INSERT INTO api_keys (mod_id, key_hash, key_prefix, label, revoked_at) VALUES ($1, $2, $3, $4, now() - make_interval(days => $5::int))`,
        [mod.rows[0].id, secret.hash, secret.prefix, k.label, k.revokedDaysAgo]);
    }
  }

  // Achievements. The source column must match the game's kind (a composite foreign key enforces it).
  let achievementCount = 0;
  for (const [gameKey, list] of Object.entries(achievements)) {
    const game = ids.games.get(gameKey);
    for (const a of list) {
      const { rows } = await client.query(
        `INSERT INTO achievements (game_id, source, api_name, name, description, hidden, global_pct)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [game.id, game.kind, a.apiName, a.name, a.description, a.hidden, a.pct]);
      ids.achievements.set(`${gameKey}:${a.apiName}`, rows[0].id);
      achievementCount += 1;
    }
  }

  for (const u of unlocks) {
    await client.query(
      `INSERT INTO user_achievements (user_id, achievement_id, unlocked_at) VALUES ($1, $2, now() - make_interval(days => $3::int))`,
      [ids.users.get(u.user), ids.achievements.get(u.achievement), u.daysAgo]);
  }

  // Challenges with their items (positions start at 0), tags and participants.
  for (const c of challenges) {
    const { rows } = await client.query(
      `INSERT INTO challenges (creator_id, name, quote, difficulty, is_public, is_group, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, now() - make_interval(days => $7::int), now() - make_interval(days => $7::int)) RETURNING id`,
      [ids.users.get(c.creator), c.name, c.quote, c.difficulty, c.isPublic, c.isGroup ?? false, c.daysAgo]);
    const id = rows[0].id;
    ids.challenges.set(c.key, id);
    for (const [position, item] of c.items.entries()) {
      await client.query(
        'INSERT INTO challenge_items (challenge_id, achievement_id, position, note) VALUES ($1, $2, $3, $4)',
        [id, ids.achievements.get(item.achievement), position, item.note ?? '']);
    }
    for (const tag of c.tags) {
      await client.query('INSERT INTO challenge_tags (challenge_id, tag) VALUES ($1, $2)', [id, tag]);
    }
    for (const j of c.joins) {
      await client.query(
        `INSERT INTO challenge_participants (challenge_id, user_id, joined_at) VALUES ($1, $2, now() - make_interval(days => $3::int))`,
        [id, ids.users.get(j.user), j.daysAgo]);
    }
  }

  for (const r of ratings) {
    await client.query(
      'INSERT INTO challenge_ratings (challenge_id, user_id, rating) VALUES ($1, $2, $3)',
      [ids.challenges.get(r.challenge), ids.users.get(r.user), r.stars]);
  }
  for (const c of comments) {
    await client.query(
      `INSERT INTO challenge_comments (challenge_id, user_id, body, created_at) VALUES ($1, $2, $3, now() - make_interval(days => $4::int))`,
      [ids.challenges.get(c.challenge), ids.users.get(c.user), c.body, c.daysAgo]);
  }

  // completed_at is never written by hand: the same statement the app uses decides who has finished what.
  await stampCompletions(client, {});

  return { games: games.length, achievements: achievementCount, challenges: challenges.length, mods: mods.length };
}

export async function runSeed(pool) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Two seeds at once would interleave their deletes and inserts; this makes the second wait for the first.
    // Released automatically at COMMIT or ROLLBACK.
    await client.query('SELECT pg_advisory_xact_lock($1)', [SEED_LOCK_ID]);
    const counts = await seedWorld(client);
    await client.query('COMMIT');
    return counts;
  } catch (err) {
    // If the connection already dropped, ROLLBACK fails too; that must not hide the original error.
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
