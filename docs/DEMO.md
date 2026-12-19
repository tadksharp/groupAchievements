# Demo walkthrough

A script to follow when showing the platform to someone. It takes about 12 minutes and touches every feature. Nobody needs a Steam account: every step uses the built-in demo accounts.

Site: https://group-achievements.vercel.app

## The demo accounts

All four are on the landing page. None has a password; one click signs you in.

| Account | How to sign in | What it is for |
| --- | --- | --- |
| **Demo Player** | **Try the demo account** | The main account for the demo. Owns three sample games, the mod "Deep Embers" and two challenges. |
| **Sample Player** | under "Or sign in as a sample player" | A second person, used to join a group by invite link. Leads the "Tide Tamer" group. |
| **Sample Author** | same row | Created most of the sample challenges, including the group "Tide Tamer". Use it to show what a creator can do. |
| **Sample Rival** | same row | A third person. Good for showing that a private challenge is hidden from outsiders. |

Everything these accounts own is made-up sample data (the games Emberfall, Tidewrack Station, Lanternwood and Cinder Circuit do not exist).

## Before you start

1. Open two browser windows that do not share cookies: a normal window (**Window A**) and a private or incognito window (**Window B**). That lets you be two people at once.
2. In Window A, open the site, click **Try the demo account**, open **Library** and press **Reset sample data**. This puts the sample world back to its starting state, in case someone used the shared demo account before you. It can be pressed once every two minutes.

A reset signs out anyone signed in as a sample player, so do it before signing in to Window B.

## The walkthrough

### 1. Landing page and sign-in (1 minute)

- Sign out (top right) to show the landing page: the two sign-in buttons, the feature cards and the section for mod authors.
- Point out **Sign in with Steam**. Say: real Steam sign-in uses OpenID and the server verifies every login with Steam; for this demo we use the demo account, which has no Steam account behind it.
- Click **Try the demo account**. You land on **Home**.

### 2. Home (1 minute)

- **Your groups** shows "Tide Tamer" with "Rank 2 of 4" and "Leader: Sample Player (4)".
- **Recent activity** lists the latest unlocks by the people in your groups.
- **In progress** lists challenges you joined and have not finished.

### 3. Library and a game page (2 minutes)

- Open **Library**. Three games: Emberfall is complete (6 / 6), Tidewrack Station is half way (4 / 8), Lanternwood has not been started (0 / 6).
- Type in the filter box, then change the sort to "Lowest completion".
- Say: a Steam user also sees **Sync library** and **Sync achievements** here, which copy their real games and unlocks from the Steam Web API into the database. The demo account has no sync buttons because it has no SteamID.
- Open **Emberfall**. Show the **Show** menu (Locked, Unlocked, Hidden), the **Sort** menu (rarest first) and the search box. "Phoenix Rising" is a hidden achievement; each row shows what percent of players have it.
- Scroll down to **Mod achievements**: achievements added by the mod "Deep Embers" appear on the game's page too.

### 4. Browse and open a challenge (2 minutes)

- Open **Challenges**. Each card shows difficulty, how many achievements and members, the games, the tags and a star rating such as `★ 4.0 (3)`.
- Filter by the tag "exploration" or a difficulty, then reload the page: the filter is still there, because it lives in the address.
- Press **Clear filters** and open **Tide Tamer**.
- Show "Your progress": 2 of 5 unlocked, 40%.
- **Rate it.** Under "Your rating" three stars are lit (the demo account's rating). Press the fifth star: the pill changes from `★ 4.0 (3 ratings)` to `★ 4.7 (3 ratings)`. Press **Clear rating**: it becomes `★ 4.5 (2 ratings)`.
- **Comment.** Scroll to **Comments**, type something, press **Post comment**. It appears at the top. Press **Delete**, then **Confirm delete**.
- Open the **Members (4)** tab: four members with rank badges, Sample Player first with 4 of 5, and a **Recent unlocks** list underneath.

### 5. Build a challenge (2 minutes)

- Open **My challenges** and press **New challenge**.
- Fill in a name (for example "Demo night"), a quote, a difficulty and a tag. Leave **Public** unticked and tick **Group challenge: invite friends with a link**. Create it.
- In the picker choose **Emberfall**, add two or three achievements, and add one that carries a "Mod: Deep Embers" pill. One challenge can mix Steam and mod achievements, and achievements from different games.
- Write a note on one item, move one up or down, then press **Save changes**.
- Click **View challenge**. Say: the creator cannot rate their own challenge, so there are no stars here.

### 6. Invite a friend to the group (2 minutes)

- Still on your new challenge in Window A, open the **Members (1)** tab and press **Create invite link**. Copy the link. Say: the link is shown once, because the database stores only a hash of it.
- In **Window B**, open the site and click **Sample Player**. Paste the invite link into the address bar.
- The invite page shows the challenge's name, creator and counts. Opening the link did not join anyone. Press **Join challenge**.
- Back in Window A, reload: **Members (2)**, both players listed with their progress.
- Optional: in Window B, sign out and sign in as **Sample Rival**, then open the same challenge address. It says "Challenge not found": a private challenge looks like it does not exist to someone who is not in it.
- Optional: in Window A press **Remove** on Sample Player's card, then **Confirm remove**. Then press **Revoke link** and reload the invite link in Window B: "This invite link is no longer valid".

### 7. Mods and the mod API (3 minutes)

This is the part a game mod would do. The Test console plays the mod's role so nothing has to be installed.

- In Window A open **Mods**, then **Deep Embers** (your mod). Show the **Mod dashboard**: the mod's details, its custom achievements (one is hidden) and its API keys.
- Optional: press **Add achievement** and add one (an API name like `demo_badge`, a display name).
- Click **Open the test console for this mod**.
- Press **Create a key for me**. Say: this is the mod's API key; it identifies the mod, is shown once and only its hash is stored.
- Press **Generate a link token for me**. Say: this is the player's token; it identifies which player the mod is reporting for.
- Choose `lava_walker` and press **Send unlock**. The log shows the request as a `curl` command, then `200 OK` with `newlyUnlocked: true`.
- Press **Send unlock** again: still 200, now `newlyUnlocked: false`. Unlocking twice changes nothing.
- Press **Get status** to see the mod's achievements for this player.
- Open **Challenges**, then **Deep Embers Run**: it now shows a "Completed" pill. That unlock was the last achievement it needed, and the API call completed the challenge.

### 8. Leaderboards (1 minute)

- Open **Leaderboards**.
- **Rarest collections**: each unlock is worth 100 minus the percent of players who have it, so rare achievements count most. Any real Steam users who have synced appear here beside the sample players.
- **Fastest completions**: time from joining a public challenge to finishing it. "Deep Embers Run" by Demo Player is now on the board, because you just completed it in step 7.

### 9. Wrap up

- Open **Home** again: your new group is in **Your groups**, and your unlock is in the activity list.
- Open **Library** and press **Reset sample data** so the next person starts clean.

## If something looks different

- **The numbers do not match this script.** Someone else used the shared demo account. Press **Reset sample data** (Library page) and start again.
- **"The sample data was reset less than two minutes ago."** Wait and press it again.
- **Window B was signed out.** A reset signs out the sample players. Sign in again.
- **`lava_walker` answers `newlyUnlocked: false` the first time.** It was already unlocked before your demo. Reset the sample data, or add a new achievement to the mod and unlock that one instead.

## What to say about Steam

The tester will not sign in with their own Steam account, so the Steam side is shown by description:

- **Sign-in** is OpenID 2.0 written by hand. The server confirms every login with Steam before trusting it and never accepts a SteamID from the browser.
- **Sync** copies owned games, achievements, unlock times and global unlock rates from the Steam Web API into the app's own tables, one game per request.
- **A private Steam profile** returns no data; the page says so and nothing breaks.
- It has been used with a real Steam account on the live site, which is why a real player appears on the leaderboard.

The demo account exists so that everything above can be checked without Steam.
