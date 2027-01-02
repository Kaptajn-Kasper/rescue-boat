# Rescue Boat

Game: plan a rescue boat's route with limited fuel and compare it with the computer's.
Angular app, Node server and SQLite in one container.
Built and deployed by the shared pipeline in the
[infrastructure](https://github.com/Kaptajn-Kasper/infrastructure) repo. Modelled on
[home-keeper](https://github.com/Kaptajn-Kasper/home-keeper).

## Repository structure

- `docs/architecture.md` — how the game is built and hosted, for outsiders; update it when a change makes it wrong
- `docs/battles.md` — design for playing against a friend by link; decisions and rules. Read it before working on battles, and update it when a change makes it wrong
- `shared/src/sea.ts` — the rules: makes a sea from a seed, measures routes, plays as the computer; for both browser and server
- `shared/src/index.ts` — API schemas (TypeBox); the web app only imports types from it, to stay small
- `server/src/app.ts` — Fastify: API, headers and the built Angular app
- `server/src/db/` — all database code (`node:sqlite`, plain SQL)
- `server/migrations/` — database changes; read its README before adding one
- `server/src/routes.ts` — the API for battles; `server/src/battles.ts` decides the result and what each player may see; `server/src/live.ts` tells browsers about changes as they happen
- `web/src/app/screens/` — `solo` and `battle`, chosen by address in `app.ts`; they share `screen.scss`
- `web/src/app/services/planner.ts` — planning a route: undo, fuel and messages. The base of the next two, and all the board knows
- `web/src/app/services/game.service.ts` — a solo game: sailing, and the computer's route
- `web/src/app/services/battle.service.ts` — a battle: clock, saving the route, and retrying without a connection
- `web/src/app/services/daily.service.ts` — daily results and days in a row; saved in the browser
- `web/src/app/services/keep-focus.ts` — moves the keyboard on when the control it was on disappears
- `web/src/app/board/` — the sea: `sea-board` handles taps, drags and sailing; `scenery` is the drawing that never changes
- `web/src/icons/` — the game's own icon. `icon.svg` is the full drawing, also rendered as `apple-touch-icon.png` (no rounded corners); `favicon.svg` is simplified for small sizes, also rendered as `favicon.ico`
- `web/src/assets/i18n/` — Danish and English texts
- `web/src/styles.scss` — page colours, buttons and focus
- `e2e/` — Playwright regression tests
- `.github/workflows/ci.yml` — PR checks; the gate before an automatic prod deploy
- `.github/workflows/pipeline.yml` — calls the infrastructure repo's reusable pipeline

## Conventions

- The same seed must give the same sea and computer route in every browser and release, or people
  get different daily puzzles. A change to `sea.ts` that breaks the pinned test changes the puzzles.
- The page has the logo's background colour, in light and dark (follows the system). Page colours are
  brand tokens; only the drawing of the sea has colours of its own.
- Dragging measures the distance to the route itself: phones move a touch on a line to the nearest spot.
- Saved results are in people's browsers: keep the key and format, or convert them.
- Brand colours, type, spacing, font and logo come from `@kaptajn-kasper/brand`, wired up in `web/angular.json`.
  Don't copy them into this repo. Upgrade by hand: change the
  [release](https://github.com/Kaptajn-Kasper/brand-identity/releases) URL in `web/package.json` and run `npm install`.
- No requests to other sites. The Content Security Policy blocks them, and the e2e tests check it.
- Solo games never use the API. The e2e tests check this.
- Errors are codes from `ERROR_CODES` in `shared/`, each with a text in both language files.
- Secrets are stored only as hashes (`server/src/secrets.ts`).
- Development runs the server's TypeScript directly in Node: import with `.ts`, and no enums or parameter properties.
- `npm run build` bundles the server to one file; the image has no `node_modules`.
- A migration must leave the database usable by the previous version of the app.

## Layout

- One set of HTML in reading order; only CSS moves things. The sizes are at the top of `screen.scss`.
- Below 680 px wide the main buttons stay at the bottom, if the window is at least 600 px tall. A lower window
  gets a compact header beside a sea at least 320 px wide.
- `e2e/layout.spec.ts` checks that the buttons are in view at each size, and that focus isn't lost.

## Deployment

Do not deploy manually. **Merging a PR ships it to prod**, via dev and preprod, with no
manual approval. Every PR must pass `ci.yml` first. Run the `pipeline` workflow manually
from another branch to deploy that branch to dev.

The compose file and hostnames live in the infrastructure repo (`apps/rescue-boat/`).

## Tests

- `npm test` — unit tests, including that the daily puzzle hasn't changed
- `npm run e2e` — end-to-end tests against the dev servers, or against `BASE_URL` if set.
  They use only visible text and roles: a refactor should pass them unchanged.

## URLs

| Environment | URL |
|-------------|-----|
| Prod | `https://rescue-boat.kaptajnkasper.net` |
| Preprod | `https://rescue-boat-preprod.kaptajnkasper.net` (basic auth) |
| Dev | `https://rescue-boat-dev.kaptajnkasper.net` (basic auth) |

## Container constraints

Read-only rootfs, no capabilities, non-root user, port 8080. The server only writes to
`/data`, a Docker volume. There are no backups.

`bin/deploy` in the infrastructure repo sets `ORIGIN`, the environment's address. It is the
only setting, and the server doesn't start without it.
