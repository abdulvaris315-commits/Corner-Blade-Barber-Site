# Operations, Runtime Portability, Migrations & Backups

## 1. Supported Node.js Runtime & Production Startup
- **Supported Node version**: `Node.js >= 22.18.0` (declared in `package.json#engines`).
- **Development**:
  ```bash
  npm run dev
  ```
- **Production Build (Client + Compiled Server Bundle)**:
  ```bash
  npm run build
  ```
  This builds the Vite SPA into `dist/` and bundles `server.ts` into a portable ES module at `dist/server.mjs` using `esbuild`.
- **Portable Production Startup**:
  ```bash
  npm run start:prod
  ```
  (`npm start` runs `node server.ts`, which is natively supported on Node 22.18+ and required by the AI Studio full-stack container.)

## 2. Environment Configuration
Never hardcode owner identities or secrets in source code. Configure these variables in your deployment environment:
- `OWNER_EMAIL`: Google email address granted the `owner` role automatically on sign-in.
- `GEMINI_API_KEY`: Server-side key for `/api/chat/hair-type`.
- `DATABASE_URL` (or `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER`, `PGPASSWORD`): Cloud SQL PostgreSQL connection settings.
- `NODE_ENV=production`

If `OWNER_EMAIL` is unset on a fresh database with zero owners, the first authenticated administrator can claim initial ownership once via `POST /api/admin/claim-owner`, after which the claim endpoint locks permanently.

## 3. Database Schema, Migrations & Overlap Protection
- Schema source of truth: `src/db/schema.ts` (Drizzle ORM).
- Drizzle configuration: `src/db/drizzle.config.ts`.
- Concurrency protection: `src/db/schema.ts` defines `booking_slots` with the PostgreSQL unique index `booking_slots_unique_slot_idx` on `(staff_id, booking_date, slot_minute)` (5-minute atomic slot locks), reinforced by transaction-scoped `pg_advisory_xact_lock` inside `POST /api/bookings` and `PATCH /api/bookings/:id/reschedule`.

Push schema updates in self-hosted environments:
```bash
npx drizzle-kit push --config=src/db/drizzle.config.ts
```

## 4. Automated PostgreSQL Backups & Point-in-Time Recovery
Use the provided backup script for encrypted logical snapshots (configure `DATABASE_URL` or `PG*` env vars):
```bash
chmod +x scripts/backup-db.sh
./scripts/backup-db.sh ./backups
```
For Cloud SQL managed instances, also enable automated daily backups and point-in-time recovery (PITR) in Google Cloud Console.

## 5. Automated Testing
- **Integration, Security & Concurrency Collision Suite**:
  ```bash
  npm run test:integration
  ```
- **Playwright End-to-End Tests**:
  ```bash
  npx playwright test
  ```
