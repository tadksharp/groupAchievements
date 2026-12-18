// The fictional sample world for `npm run seed`: plain data only, no SQL (seed.js turns it into rows).
// Rows refer to each other by short string keys. An achievement is 'gameKey:apiName'. `daysAgo` is
// turned into a date in SQL (now() minus that many days) so the data always looks recent; null = unknown time.

// Real Steam app ids stay far below these, and the 17-digit SteamIDs start with zeros, so none of this is real.
export const SAMPLE_APP_ID_MIN = 2000000001;
export const SAMPLE_STEAM_IDS = ['00000000000000001', '00000000000000002', '00000000000000003'];

// The demo user is not listed here: it is the row with is_demo (created as POST /api/auth/demo does).
export const users = [
  { key: 'author', steamId: SAMPLE_STEAM_IDS[0], name: 'Sample Author' },
  { key: 'player', steamId: SAMPLE_STEAM_IDS[1], name: 'Sample Player' },
  { key: 'rival', steamId: SAMPLE_STEAM_IDS[2], name: 'Sample Rival' },
];

// Steam-kind games. `owners` get a user_games row (every user with an unlock here); playtime and last sync are per owner.
export const games = [
  { key: 'emberfall', appId: 2000000001, name: 'Emberfall', owners: { demo: [2400, 3], author: [1200, 20], player: [800, 6], rival: [450, 9] } },
  { key: 'tidewrack', appId: 2000000002, name: 'Tidewrack Station', owners: { demo: [900, 5], author: [300, 20], player: [500, 7] } },
  { key: 'lanternwood', appId: 2000000003, name: 'Lanternwood', owners: { demo: [150, 8], author: [60, 20] } },
  { key: 'cinder', appId: 2000000004, name: 'Cinder Circuit', owners: { author: [2000, 20], rival: [350, 11] } }, // not in the demo library
];

// Mods: each has its own games row (kind 'mod') under its parent Steam game. Key plaintexts are thrown away.
export const mods = [
  {
    key: 'deepembers', author: 'demo', parent: 'emberfall', name: 'Deep Embers',
    description: 'A sample mod that adds a cave system under the Ashen Bridge.',
    keys: [{ label: 'Test server', revokedDaysAgo: null }, { label: 'Old build', revokedDaysAgo: 10 }],
  },
  {
    key: 'nightshift', author: 'author', parent: 'tidewrack', name: 'Night Shift',
    description: 'A sample mod where the station runs on emergency power.',
    keys: [{ label: 'Playtest', revokedDaysAgo: null }],
  },
];

// Achievements per game (or mod). Steam ones look like Steam's (ACH_...); mod ones are lower snake case.
// pct is the global unlock percentage (null = unknown). A hidden achievement has an empty description,
// except a mod's, whose description only its author and players who unlocked it can read.
const a = (apiName, name, description, pct, hidden = false) => ({ apiName, name, description, pct, hidden });
export const achievements = {
  emberfall: [
    a('ACH_FIRST_LIGHT', 'First Light', 'Light the first brazier.', 92.4),
    a('ACH_EMBER_WALKER', 'Ember Walker', 'Cross the Ashen Bridge without falling.', 71.3),
    a('ACH_FORGE_HEART', 'Heart of the Forge', 'Reach the forge at the bottom of the mountain.', 38.5),
    a('ACH_ASH_COLLECTOR', 'Ash Collector', 'Collect 100 cinders.', 14.2),
    a('ACH_PHOENIX', 'Phoenix Rising', '', 3.1, true),
    a('ACH_LAST_FLAME', 'The Last Flame', 'Finish the story.', 45),
  ],
  tidewrack: [
    a('ACH_DOCK_ARRIVAL', 'Dock Arrival', 'Arrive at the station.', 88),
    a('ACH_POWER_UP', 'Power Up', 'Restore power to the main deck.', 64.5),
    a('ACH_FLOODED_DECK', 'Flooded Deck', 'Pump out the lower deck.', 52),
    a('ACH_SALVAGE_10', 'Scavenger', 'Salvage 10 parts.', 31),
    a('ACH_SIGNAL_LOST', 'Signal Lost', 'Reach the antenna in the storm.', 22.7),
    a('ACH_DEEP_SCAN', 'Deep Scan', 'Scan every room on the station.', 9.8),
    a('ACH_NO_LEAKS', 'Watertight', 'Finish a day with no new leaks.', 4.2),
    a('ACH_STATION_GHOST', 'Station Ghost', '', null, true),
  ],
  lanternwood: [
    a('ACH_FIRST_LANTERN', 'First Lantern', 'Light your first lantern.', 95),
    a('ACH_WANDERER', 'Wanderer', 'Walk 5 km through the woods.', 67.8),
    a('ACH_FOX_FRIEND', 'Fox Friend', 'Befriend the fox.', 26),
    a('ACH_MOONLIT_PATH', 'Moonlit Path', 'Follow the path at night.', 11.5),
    a('ACH_HOLLOW_TREE', 'Hollow Tree', 'Find the hollow tree.', 0.07), // under 0.1%
    a('ACH_WOODS_AWAKE', 'The Woods Awake', '', 0.9, true),
  ],
  cinder: [
    a('ACH_BOOT_SEQUENCE', 'Boot Sequence', 'Start your first race.', 90),
    a('ACH_FIRST_LAP', 'First Lap', 'Complete a lap.', 61.2),
    a('ACH_OVERCLOCK', 'Overclock', 'Hold top speed for 10 seconds.', 33),
    a('ACH_PERFECT_SYNC', 'Perfect Sync', 'Chain 5 perfect corners.', 12.6),
    a('ACH_NO_BRAKES', 'No Brakes', 'Win a race without braking.', 4.8),
    a('ACH_CIRCUIT_MASTER', 'Circuit Master', 'Win every circuit.', 1.7),
    a('ACH_GHOST_LAP', 'Ghost Lap', '', 0.5, true),
  ],
  deepembers: [
    a('forge_ember', 'Ember Forged', 'Forge your first ember blade.', null),
    a('cave_diver', 'Cave Diver', 'Reach the bottom of the new caves.', null),
    a('lava_walker', 'Lava Walker', 'Cross the lava lake.', null),
    a('secret_vein', 'The Secret Vein', 'Find the vein hidden behind the waterfall.', null, true),
  ],
  nightshift: [
    a('night_owl', 'Night Owl', 'Survive a full night shift.', null),
    a('lights_out', 'Lights Out', 'Finish a shift with the lights off.', null),
    a('last_signal', 'The Last Signal', 'Hear the final transmission from the lower deck.', null, true),
  ],
};

// What each user has unlocked. The demo user has all of Emberfall, half of Tidewrack Station and none of Lanternwood.
const unlock = (user, achievement, daysAgo) => ({ user, achievement, daysAgo });
export const unlocks = [
  unlock('demo', 'emberfall:ACH_FIRST_LIGHT', 40),
  unlock('demo', 'emberfall:ACH_EMBER_WALKER', 38),
  unlock('demo', 'emberfall:ACH_FORGE_HEART', 30),
  unlock('demo', 'emberfall:ACH_ASH_COLLECTOR', 25),
  unlock('demo', 'emberfall:ACH_PHOENIX', 20),
  unlock('demo', 'emberfall:ACH_LAST_FLAME', null), // unlocked, time unknown (Steam reports 0 for some old ones)
  unlock('demo', 'tidewrack:ACH_DOCK_ARRIVAL', 33),
  unlock('demo', 'tidewrack:ACH_POWER_UP', 30),
  unlock('demo', 'tidewrack:ACH_FLOODED_DECK', 12),
  unlock('demo', 'tidewrack:ACH_SALVAGE_10', 9),
  // Two of the demo mod's four: challenge E needs exactly one more (lava_walker) to be complete.
  unlock('demo', 'deepembers:forge_ember', 6),
  unlock('demo', 'deepembers:cave_diver', 4),
  // Sample Player finishes challenge A and has made some progress elsewhere.
  unlock('player', 'emberfall:ACH_EMBER_WALKER', 15),
  unlock('player', 'emberfall:ACH_ASH_COLLECTOR', 14),
  unlock('player', 'tidewrack:ACH_DOCK_ARRIVAL', 13),
  unlock('player', 'tidewrack:ACH_DEEP_SCAN', 11),
  unlock('player', 'tidewrack:ACH_FLOODED_DECK', 10),
  unlock('player', 'tidewrack:ACH_SALVAGE_10', 9),
  unlock('player', 'tidewrack:ACH_SIGNAL_LOST', 8),
  unlock('player', 'emberfall:ACH_FIRST_LIGHT', 7),
  // Sample Author has one Tide Tamer achievement, so its four members have 4, 2, 1 and 0 of 5.
  unlock('author', 'tidewrack:ACH_FLOODED_DECK', 21),
  // Sample Rival is part way through D and E.
  unlock('rival', 'emberfall:ACH_EMBER_WALKER', 18),
  unlock('rival', 'cinder:ACH_BOOT_SEQUENCE', 17),
  unlock('rival', 'cinder:ACH_FIRST_LAP', 16),
  unlock('rival', 'emberfall:ACH_FIRST_LIGHT', 15),
  unlock('rival', 'emberfall:ACH_FORGE_HEART', 12),
  unlock('rival', 'deepembers:forge_ember', 5),
];

// Challenges A-G. Items are listed in order (position 0, 1, ...). `joins` are the participants.
// Completion is never written here: seed.js stamps it afterwards from the unlocks above.
export const challenges = [
  {
    key: 'A', creator: 'author', name: 'Ember and Tide Sampler', difficulty: 2, isPublic: true, daysAgo: 30,
    quote: 'A little of everything: two games, four achievements.',
    tags: ['speedrun', 'exploration'],
    items: [
      { achievement: 'emberfall:ACH_EMBER_WALKER' }, { achievement: 'emberfall:ACH_ASH_COLLECTOR' },
      { achievement: 'tidewrack:ACH_DOCK_ARRIVAL' }, { achievement: 'tidewrack:ACH_DEEP_SCAN', note: 'Check the cargo bay too.' },
    ],
    joins: [{ user: 'player', daysAgo: 16 }, { user: 'rival', daysAgo: 19 }],
  },
  {
    key: 'B', creator: 'author', name: 'Tide Tamer', difficulty: 3, isPublic: true, isGroup: true, daysAgo: 28,
    quote: 'Keep the station afloat.',
    tags: ['exploration'],
    items: [
      { achievement: 'tidewrack:ACH_FLOODED_DECK' }, { achievement: 'tidewrack:ACH_SALVAGE_10' },
      { achievement: 'tidewrack:ACH_SIGNAL_LOST' }, { achievement: 'tidewrack:ACH_DEEP_SCAN' },
      { achievement: 'tidewrack:ACH_NO_LEAKS', note: 'Rarest of the five.' },
    ],
    joins: [
      { user: 'author', daysAgo: 30 }, { user: 'demo', daysAgo: 7 }, { user: 'player', daysAgo: 12 }, { user: 'rival', daysAgo: 5 },
    ],
  },
  {
    key: 'C', creator: 'author', name: 'Ember Ascent', difficulty: 1, isPublic: true, daysAgo: 26,
    quote: 'The story of Emberfall, start to finish.',
    tags: ['speedrun', 'completionist'],
    items: [
      { achievement: 'emberfall:ACH_FIRST_LIGHT' }, { achievement: 'emberfall:ACH_EMBER_WALKER' },
      { achievement: 'emberfall:ACH_FORGE_HEART' }, { achievement: 'emberfall:ACH_LAST_FLAME' },
    ],
    joins: [{ user: 'demo', daysAgo: 22 }, { user: 'player', daysAgo: 9 }],
  },
  {
    key: 'D', creator: 'author', name: 'Cinder Crawl', difficulty: 4, isPublic: true, daysAgo: 24,
    quote: 'Needs Cinder Circuit, which is not in the demo library.',
    tags: ['exploration'],
    items: [
      { achievement: 'cinder:ACH_BOOT_SEQUENCE' }, { achievement: 'cinder:ACH_FIRST_LAP' },
      { achievement: 'cinder:ACH_PERFECT_SYNC' }, { achievement: 'lanternwood:ACH_FIRST_LANTERN' },
    ],
    joins: [{ user: 'rival', daysAgo: 18 }],
  },
  {
    key: 'E', creator: 'author', name: 'Deep Embers Run', difficulty: 5, isPublic: true, daysAgo: 20,
    quote: 'Steam achievements plus the Deep Embers mod. One unlock away from done.',
    tags: ['speedrun', 'completionist'],
    items: [
      { achievement: 'emberfall:ACH_FIRST_LIGHT' }, { achievement: 'emberfall:ACH_FORGE_HEART' },
      { achievement: 'deepembers:forge_ember' }, { achievement: 'deepembers:cave_diver' },
      { achievement: 'deepembers:lava_walker', note: 'Use the Test Console to unlock this one.' },
    ],
    joins: [{ user: 'demo', daysAgo: 3 }, { user: 'rival', daysAgo: 6 }],
  },
  {
    key: 'F', creator: 'demo', name: 'Lantern Walk', difficulty: 2, isPublic: true, daysAgo: 5,
    quote: 'A gentle stroll through Lanternwood.',
    tags: ['exploration'],
    items: [
      { achievement: 'lanternwood:ACH_FIRST_LANTERN' }, { achievement: 'lanternwood:ACH_WANDERER' },
      { achievement: 'lanternwood:ACH_FOX_FRIEND' },
    ],
    joins: [],
  },
  {
    key: 'G', creator: 'demo', name: 'My Private Picks', difficulty: 4, isPublic: false, daysAgo: 2,
    quote: 'Only I can see this one.',
    tags: ['completionist'],
    items: [{ achievement: 'emberfall:ACH_PHOENIX' }, { achievement: 'tidewrack:ACH_NO_LEAKS' }],
    joins: [],
  },
];

// Ratings (1-5): who rated which challenge. Nobody rates their own, so the creator's key never appears with their challenge.
// Challenge C has three different values (5, 4, 3), so its average is not a round number.
const rating = (challenge, user, stars) => ({ challenge, user, stars });
export const ratings = [
  rating('A', 'player', 5), rating('A', 'rival', 4), rating('A', 'demo', 4),
  rating('B', 'player', 4), rating('B', 'rival', 5), rating('B', 'demo', 3),
  rating('C', 'demo', 5), rating('C', 'rival', 4), rating('C', 'player', 3),
  rating('D', 'rival', 4), rating('D', 'demo', 2),
  rating('E', 'demo', 5),
  rating('F', 'author', 5), rating('F', 'player', 4),
];

// Comments: made-up and friendly. Each has its own daysAgo, so the order newest-first is always the same.
const comment = (challenge, user, daysAgo, body) => ({ challenge, user, daysAgo, body });
export const comments = [
  comment('A', 'player', 12, 'Nice mix of two games. Deep Scan took me a while!'),
  comment('A', 'rival', 15, 'Good first challenge to try with a friend.'),
  comment('C', 'demo', 18, 'Finished this one in a weekend. The forge was my favourite part.'),
  comment('C', 'author', 8, 'Thanks for trying it, Demo Player!'),
  comment('B', 'player', 6, 'Four of five so far. That last leak-free day is brutal.'),
  comment('F', 'author', 3, 'Cosy little list, I will walk it tonight.'),
];
