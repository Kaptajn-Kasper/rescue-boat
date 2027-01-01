# Rescue Boat

Angular game: plan a rescue boat's route with limited fuel and compare it with the computer's.
Built and deployed by the shared pipeline in the
[infrastructure](https://github.com/Kaptajn-Kasper/infrastructure) repo. Modelled on
[meal-planner](https://github.com/Kaptajn-Kasper/meal-planner).

## Repository structure

- `docs/architecture.md` — how the game is built and hosted, for outsiders; update it when a change makes it wrong
- `docs/battles.md` — design for playing against a friend by link; proposed, not built
- `src/app/game/sea.ts` — the rules: makes a sea from a seed, measures routes, plays as the computer; no Angular
- `src/app/services/game.service.ts` — the game being played: route, undo, phases and messages
- `src/app/services/daily.service.ts` — daily results and days in a row; saved in the browser
- `src/app/board/` — the sea: `sea-board` handles taps, drags and sailing; `scenery` is the drawing that never changes
- `src/icons/` — the game's own icon. `icon.svg` is the full drawing, also rendered as `apple-touch-icon.png` (no rounded corners); `favicon.svg` is simplified for small sizes, also rendered as `favicon.ico`
- `src/assets/i18n/` — Danish and English texts
- `src/styles.scss` — page colours, buttons and focus
- `e2e/` — Playwright regression tests
- `Dockerfile` — multi-stage build: Node build, then `nginx-unprivileged` serving on port 8080
- `.github/workflows/ci.yml` — PR checks; the gate before an automatic prod deploy
- `.github/workflows/pipeline.yml` — calls the infrastructure repo's reusable pipeline

## Conventions

- The same seed must give the same sea and computer route in every browser and release, or people
  get different daily puzzles. A change to `sea.ts` that breaks the pinned test changes the puzzles.
- The page has the logo's background colour, in light and dark (follows the system). Page colours are
  brand tokens; only the drawing of the sea has colours of its own.
- Dragging measures the distance to the route itself: phones move a touch on a line to the nearest spot.
- Saved results are in people's browsers: keep the key and format, or convert them.
- Brand colours, type, spacing, font and logo come from `@kaptajn-kasper/brand`, wired up in `angular.json`.
  Don't copy them into this repo. Upgrade by hand: `npm install` the newer
  [brand-identity release](https://github.com/Kaptajn-Kasper/brand-identity/releases) URL.
- No requests to other sites. The e2e tests check this.

## Deployment

Do not deploy manually. **Merging a PR ships it to prod**, via dev and preprod, with no
manual approval. Every PR must pass `ci.yml` first. Run the `pipeline` workflow manually
from another branch to deploy that branch to dev.

The compose file and hostnames live in the infrastructure repo (`apps/rescue-boat/`).

## Tests

- `npm test` — unit tests, including that the daily puzzle hasn't changed
- `npm run e2e` — end-to-end tests against the dev server, or against `BASE_URL` if set.
  They use only visible text and roles: a refactor should pass them unchanged.

## URLs

| Environment | URL |
|-------------|-----|
| Prod | `https://rescue-boat.kaptajnkasper.net` |
| Preprod | `https://rescue-boat-preprod.kaptajnkasper.net` (basic auth) |
| Dev | `https://rescue-boat-dev.kaptajnkasper.net` (basic auth) |

## Container constraints

The image runs with a read-only rootfs, no capabilities and a non-root user. It
must listen on 8080 and may only write to `/tmp`. It needs no runtime config.
