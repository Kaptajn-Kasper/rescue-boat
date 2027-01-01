# Migrations

SQL files that change the database, named `001-what-it-does.sql`, `002-…` and so on. The
server runs new ones when it starts (`src/db/database.ts`).

- **Never edit one that has been released.** Add a new one.
- **The previous version of the app must still work afterwards.** If a deploy fails, the old
  version comes back, but the database stays changed. Add first, and remove in a later release.
  A new column must be able to be empty or have a default, as the old version doesn't fill it in.
- Each file runs in a transaction, so don't use `BEGIN` or `COMMIT`.
- Before changing an existing database, the server copies it to `before-migration.db` next to it.
