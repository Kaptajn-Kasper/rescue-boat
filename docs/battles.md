# Battles: design

Status: agreed. Steps 1 and 2 of the [order of work](#order-of-work) are built: everything but
the live race.

## What it is

You challenge a friend by sending a link. You both get the same sea and the same time to plan
a route, and whoever rescues most people wins. Afterwards you see both routes and the
computer's.

There are two ways to play, chosen when making the battle:

- **Play when you like:** each of you starts your own clock, in any order.
- **Live race:** you start together after a countdown, and see how many people the other has
  on their route.

## Decisions

| Topic | Decision | Why |
|---|---|---|
| Players | Guests: a nickname, and a secret cookie in the browser | Nothing to sign up for. Passkeys can be added later |
| Server | Node + TypeScript, Fastify, as in home-keeper | One language, so the server uses the same rules (`sea.ts`) as the browser |
| Database | SQLite, one file, through `node:sqlite` | As in home-keeper |
| Live updates | Server-sent events to the browser, ordinary requests back | Built into browsers, which reconnect by themselves. No WebSocket library |
| Scores | Worked out by the server from the route | The browser can't just claim a score |
| Solo games | Never use the API | They work as today if the API has problems |

## Rules

- Calm, choppy or stormy, never today's sea: that one is known in advance.
- Each player has **3 minutes**, on every sea. You can change the route as often as you like
  until you press *Done* or time runs out. Then the latest saved route counts.
- **Most people wins. If equal, the one who used least time.** If that is equal too, it's a draw.
- While playing live, you see the other's number of people, but not their route. In *Play when
  you like* you only see whether they have finished.
- Both routes and the computer's are shown when both have finished.
- **The sea is hidden until your own clock starts.** Otherwise you could plan for free.
- Times count in whole seconds, as they are shown.

Not included: more than two players, a public leaderboard, being matched with strangers, chat
and notifications.

### Cheating

The computer player runs in the browser, so someone determined can copy its answer. That can't
be prevented, and is acceptable between friends. It is why there is no leaderboard.

## Links and players

- The link is `/battle/<id>#<secret>`. Browsers don't send the part after `#` to the server.
- **Opening the link doesn't join.** The friend writes a nickname and presses a button. Chat
  apps open links to make previews, and must not take the place.
- The link works for one person. Others are told that the battle is full.
- A player is tied to one browser. Opening the link in another browser, such as the one inside
  a chat app, makes you someone else. Clearing the browser's data loses your battles.
- The browser remembers the links you have made, so that you can send them again. The server
  can't show them, as it only has a hash.

## How a battle runs

```mermaid
stateDiagram-v2
    [*] --> Waiting: made, link sent
    Waiting --> Ready: friend joins
    Ready --> Playing: live, both press Ready, 5 second countdown
    Waiting --> Playing: play when you like, first player starts
    Ready --> Playing: play when you like, first player starts
    Playing --> Finished: both done, or out of time
    Finished --> [*]: deleted 30 days after it was made
```

- **The server's clock decides.** It saves when each player started, and sends its own time
  along, as the clocks on phones can be wrong.
- **The state is worked out from the saved times**, not from timers in memory. A restart in the
  middle of a battle therefore loses nothing. Timers only decide when to send an update.
- The browser saves the route on the server after each change. A route that arrives up to 3
  seconds late still counts, to allow for slow connections.
- **Every update has the whole state** the player may see. After a lost connection the browser
  just gets the latest, so there are no missed messages to catch up on.
- The page also reconnects when it is shown again, as phones cut connections in the background.

## Data

| Table | Contents |
|---|---|
| `player` | Hash of the cookie's secret |
| `battle` | The sea, hash of the link's secret, when it was made |
| `entry` | Battle + player: nickname, started, done, and the latest route |

The live race adds whether a battle is live, and who is ready.

**The whole sea is saved, not only its seed.** A later change to `sea.ts` then can't change a
battle that is under way.

There are no backups. Rebuilding the server loses the battles.

## API

| Path | What for |
|---|---|
| `GET /api/health` | Health check, including that the database answers |
| `POST /api/battles` | Make a battle |
| `GET /api/battles` | Your battles |
| `POST /api/battles/:id/look` | Who sent the link, with its secret. Doesn't join |
| `POST /api/battles/:id/join` | Join, with the link's secret |
| `GET /api/battles/:id` | The state |
| `GET /api/battles/:id/events` | The state, sent again at every change (live race, not built) |
| `POST /api/battles/:id/ready` | Ready for a live race (not built) |
| `POST /api/battles/:id/start` | Start your own clock in *Play when you like* |
| `PUT /api/battles/:id/route` | Save the route |
| `POST /api/battles/:id/done` | Finish early, with the last route |

Until the live race is built, the page asks for news every 10 seconds while waiting.

## Security

- The cookie is `__Host-`, `HttpOnly`, `Secure` and `SameSite=Strict`. Changes also require the
  right `Origin`. Secrets are stored only as hashes.
- To anyone but its two players, a battle doesn't exist (404), except for joining.
- What a player may see is decided in one function, with tests that the other's route is never
  sent early.
- The server checks that a route has only real stops, each once, and is within the fuel.
- Anyone can make battles, so making and joining are rate limited per address, and open
  connections are limited per player.

## Hosting

- One Node container replaces nginx, and serves the game and the API. It needs a volume on
  `/data`, 256 MB of memory instead of 128, and `ORIGIN`, which `bin/deploy` already provides.
- **Caddy needs no changes.** Tested with 2.11.9 and the site's own configuration: updates
  arrive at once, also compressed and behind the password on dev and preprod, and connections
  survive a configuration reload.
- **A deploy interrupts a live race for a few seconds.** The clock keeps running and the browser
  reconnects. The server must close the open connections itself when it stops, or stopping hangs.
- A prototype with 1,000 open connections and 190 saved routes a second used 65 MB of memory and
  7% of a processor core. That was on a test machine and without Caddy, so only a rough guide.

## Order of work

Each step can go to prod by itself.

1. **Server:** in the infrastructure repo, the volume, memory, `ORIGIN` and health check. Then
   here, `web/`, `server/` and `shared/` as in home-keeper, with Node instead of nginx. The game
   is unchanged. **The infrastructure change must be applied first**, or the release fails and
   is rolled back.
2. **Play when you like:** nickname, link, clock, result and deleting old battles.
3. **Live race:** ready, countdown, live updates, reconnecting, and a rematch button.

Steps 1 and 2 also change `architecture.md`, `README.md` and `CLAUDE.md`, which say that the
game has no server.
