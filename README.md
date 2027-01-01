# Rescue Boat

A route puzzle game. Rescue as many people as you can, get back to harbour before the fuel
runs out, and see how close you came to the computer. In Danish (as *Bring dem hjem*) and
English.

- A new sea every day, the same for everyone
- Three practice levels with as many seas as you like
- Tap people to add them to the route, or drag the route onto someone to fit them in
- Results are saved in the browser. There are no accounts
- Challenge a friend with a link: the same sea and 3 minutes each, whenever it suits you.
  [docs/battles.md](docs/battles.md) has the rules and what is coming

The puzzle is known as the *orienteering problem*. The idea comes from earlier work on
[planning search and rescue routes for drones](https://github.com/Rosenkrands/sar-path-planning).

## Getting started

Needs Node 26.

```bash
npm install
npm start          # http://localhost:4200
```

Or with Docker: `docker compose -f docker-compose.dev.yml up`

## Tests

```bash
npm run typecheck                 # server and shared code
npm test                          # unit tests
npx playwright install chromium   # once
npm run e2e                       # end-to-end tests
```

## Deployment

Merging to `main` releases to [rescue-boat.kaptajnkasper.net](https://rescue-boat.kaptajnkasper.net)
automatically. See [docs/architecture.md](docs/architecture.md).
