# How Rescue Boat is built and hosted

## At a glance

You plan a route for a rescue boat, and the game compares it with the computer's. The game
runs in the browser. There are no user accounts, and it makes no requests to other sites.

A small server delivers the game's files, and keeps the battles between two friends. Playing
alone only needs the files. [battles.md](battles.md) describes the battles.

```mermaid
flowchart TB
    browser["<b>Browser</b><br/>Runs the whole game (Angular), the computer player too<br/>Keeps results and language on the device"]
    subgraph server["One Hetzner server with Docker"]
        caddy["<b>Caddy</b><br/>Handles HTTPS and sends each address to the right copy"]
        dev["<b>dev</b><br/>For trying out a change<br/>Password required"]
        preprod["<b>preprod</b><br/>Last stop before prod<br/>Password required"]
        prod["<b>prod</b><br/>The real game<br/>Open to everyone"]
    end
    github["<b>GitHub</b><br/>Tests every change, builds the game and releases it"]

    browser -->|asks for the game's files| caddy
    caddy --> dev & preprod & prod
    prod --- db[("<b>Database</b><br/>Battles, for 30 days. dev and preprod have their own")]
    github -->|new versions| server
```

## Inside the game

There are two screens: one for playing alone, and one for battles.

| Part | What it does |
|---|---|
| `sea.ts` | The rules: makes a sea, measures routes and plays as the computer |
| `Planner` | The route being planned, in both kinds of game |
| `GameService` | A game alone: sailing, and the computer's route |
| `BattleService` | A battle: the clock, and everything to and from the server |
| `DailyService` | Remembers the daily results |
| `SeaBoard` | Draws the sea, handles taps and drags, and sails the boat |
| `LanguageService` | Danish or English |
| `StorageService` | Saves to the browser |

- **The date decides the daily sea.** It is the starting number for the random numbers that
  place the people, so every browser makes the same sea without asking a server. The
  computer's route is worked out the same way.
- **The computer isn't proven to be unbeatable.** It removes a third of its stops at random,
  fills up again, and carries on from the new route if it is at least as good. It does this
  4,500 times, which takes a fraction of a second.
- **Seeing the computer's route locks the daily result.** You can keep playing that sea, but
  it no longer counts.
- **Results stay on the device.** They don't follow you to another phone.
- **Live races use a connection that stays open**, where the server tells about every change. If
  it is cut, the browser connects again and gets the latest.
- **The server judges battles.** It keeps the time, and works out the scores from the routes
  with the same rules as the browser.

## Hosting and releases

The code has three parts: `web/` is the game, `server/` the server, and `shared/` the rules,
which both can use. The server is written in TypeScript with Fastify, and the database is
SQLite: a single file, which survives releases but has no backup.

Releases work as for the Map Guesser Game, whose
[architecture document](https://github.com/Kaptajn-Kasper/map-guesser-game/blob/main/docs/architecture.md)
describes it in more detail. In short:

1. **Pull request:** GitHub runs the unit tests, builds the container, and plays the game in
   a real browser against that container.
2. **Merge to `main`:** GitHub builds the container again and releases it to dev, then
   preprod, then prod, with no manual approval.
3. **Health check:** each step waits until the new server answers, its database included. If it
   doesn't, the previous version is put back and the release stops.

The addresses and the container's limits are in `apps/rescue-boat/` in the
[infrastructure](https://github.com/Kaptajn-Kasper/infrastructure) repository.
