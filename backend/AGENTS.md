# Backend — agent instructions

Read the root `AGENTS.md` first. This file adds the backend's rules and
never relaxes the root's. Stack: Node 22, Express 5, TypeScript (ESM,
`module: nodenext`), Prisma 7 with the `@prisma/adapter-pg` driver adapter,
PostgreSQL 16, Zod 4, pino, Vitest + supertest. `tsx` runs the source in
development and the one-off scripts. Production runs compiled `dist/`
(`tsc -p tsconfig.build.json`) with plain `node`: NEVER `tsx` and never
`--enable-source-maps` in the container. tsx keeps transformed `node_modules`
and source maps in memory, and importing a PDF ran the 512 MB instance out
of heap.

## 1. Layout

```
src/
  server.ts            boot: Sentry first, DB check, listen, reminder jobs, graceful shutdown
  instrument.ts        Sentry init (imported before everything else)
  app.ts               middleware order, CORS, `/` and `/heartbeat`, /v1 mount, final error handler
  router.ts            mounts every feature router under /v1
  config/              env.ts (the only reader of process.env), logger.ts, http-logger.ts,
                       request-context.ts, redaction.ts, sentry.ts, prisma.config.ts (exports `prisma`),
                       database-ssl.ts (TLS settings from DATABASE_URL)
  middleware/          auth.ts (requireAuth), role.ts (requireRole), rate-limit.ts,
                       admin.ts (requireActiveAdmin, requireSuperAdmin)
  features/<name>/     routes.ts · schemas.ts · service.ts (+ feature-local helpers)
  utils/               cross-feature helpers: coach-access, coach-approval, calendar, weight,
                       http-error, jwt, password, push, mailer, email, reset-code, google/apple identity,
                       apple-tokens (Sign in with Apple code exchange and revocation), ai-consent
  jobs/                subscription-reminders.ts (hourly)
  constants/ types/
prisma/schema.prisma, prisma/migrations/
scripts/               seed.ts, seed-demo.ts, create-admin.ts, library-data.ts, backfill-plan-cycles.ts
tests/                 *.test.ts + helpers.ts
```

Features: `account`, `admin`, `admin-access`, `ai`, `auth`, `client`,
`early-access`, `explore`, `invite`, `library`, `notification`,
`nutrition`, `plan`, `plan-import`, `profile`, `session`, `subscription`,
`tracking`, `upload`.

`ai` is the model seam: call models only through `getAiProvider()`, never
`fetch` a provider directly. AI consent: only three call sites may call
`getAiProvider()`, and each checks the user's `aiConsentAt`
(`utils/ai-consent.ts`) first. `estimateMeal` (client meal photos) and
`importPlan` (coach plan files) throw `AI_CONSENT_REQUIRED` (403) before
reading anything; `parseMeals` runs only the regex parse without consent.
A new AI feature needs the same check, and its own line in the privacy
policy. Every result other than `ok` must fall back
to manual entry, and prompts and replies are never logged. Put routes
that call it behind `createAiRateLimit()`. `nutrition/food-table.ts` is
the IFCT 2017 lookup (`@ifct2017/compositions`, MIT). Never add the
umbrella `ifct2017` package: it is AGPL. In `nutrition`, numbers come
from the table, the coach, or the plan. A model only splits meal text into
foods and judges what share of each planned food a photo shows. It never
produces a number itself. A `MealMacros` row with source `COACH` is final:
later estimates leave it alone.

`plan-import` turns a coach's file into a `PlanDraft` and writes nothing:
the coach saves through the normal plan routes. It reads the upload once,
deletes it, and sends the model only the file's text or page images,
never who the coach is. The prompt says to copy only what is written.

## 2. Feature module contract

Every feature lives in `src/features/<name>/`, and the split is strict:

- **`schemas.ts`** holds the Zod schemas for request bodies **and** query
  strings. Nothing else.
- **`routes.ts`** holds Express routers. Per handler: authenticate, check
  the role, `safeParse` the input, call the service, map thrown codes to
  statuses, send the response. NEVER put a Prisma call or business logic
  here.
- **`service.ts`** holds plain async functions that take and return plain
  objects. This is where Prisma calls, access checks, transactions and
  logging of state changes go. On an expected failure it does
  `throw new Error("SOME_CODE")`, a short `UPPER_SNAKE` constant. It NEVER
  touches `request` or `response`, and never picks an HTTP status.

Mount a new router in `src/router.ts` under a role-prefixed path:
`/coach/…`, `/client/…`, `/admin/…`. Routers are exported in pairs when
roles differ (`coachInviteRouter`, `clientInviteRouter`). Every admin
route must be mounted under `/admin`, below the `requireActiveAdmin` line in
`src/router.ts`: that line is what stops a deactivated admin. `/`,
`/heartbeat` and `/v1/health` are infrastructure probes. Never add real
endpoints there.

### Handler template. Copy this shape exactly

```ts
import { Router } from "express";

import { getLogger } from "../../config/logger.js";
import { requireAuth } from "../../middleware/auth.js";
import { requireRole } from "../../middleware/role.js";
import { COACH_NOT_APPROVED_STATUS } from "../../utils/coach-approval.js";
import { sendError } from "../../utils/http-error.js";
import { createThingSchema } from "./schemas.js";
import { createThing } from "./service.js";

export const coachThingRouter: ReturnType<typeof Router> = Router();
coachThingRouter.use(requireAuth);

coachThingRouter.post("/", async (request, response) => {
  const user = requireRole(request, response, "COACH");
  if (!user) return; // requireRole already sent 401/403 and logged why

  const parsed = createThingSchema.safeParse(request.body);
  if (!parsed.success) {
    getLogger().debug({ issues: parsed.error.flatten() }, "POST /coach/things: rejected — invalid request body");
    sendError(response, 400);
    return;
  }

  try {
    response.status(201).json({ message: "Thing created successfully.", thing: await createThing(user.id, parsed.data) });
  } catch (error) {
    const code = error instanceof Error ? error.message : "INTERNAL_ERROR";
    if (code === "COACH_NOT_APPROVED") {
      sendError(response, COACH_NOT_APPROVED_STATUS);
    } else if (code === "NOT_YOUR_CLIENT") {
      sendError(response, 403);
    } else {
      getLogger().error({ err: error, url: request.originalUrl }, "thing: unexpected error");
      sendError(response, 500);
    }
  }
});
```

When several handlers in a file map the same codes, factor the mapping into
one `respondTo<Feature>Error(response, request, error)` function
(precedent: `features/invite/routes.ts`). Every mapping ends in an `else`
that logs at `error` and sends 500.

## 3. Response contract

**Success** is JSON with a human `message` plus named data keys:
`response.status(201).json({ message: "Invite sent successfully.", invite })`.
Use 201 for creates and 200 otherwise. Name the key after the resource
(`invite`, `invites`, `plan`). Never return a bare array or a bare object
with no `message`.

**Failure** is a bare status code with **no body**, always through
`sendError(response, status)` from `utils/http-error.ts`. The apps choose
their wording from the status and the endpoint (`mobile/*/src/lib/api-errors.ts`),
so the status code is the whole contract. Don't reuse a status for a
different meaning on the same endpoint. NEVER put an error message, a code
or validation detail in the body. It goes to the log.

| Status | Use for | Thrown codes that map here |
|---|---|---|
| 400 | Body or query failed Zod; input is well formed but invalid | `PERIOD_ENDED`, `INVALID_DATE_RANGE`, `CONTENT_TYPE_MISMATCH`, `INVALID_SESSION_TIME`, `WINDOW_TOO_WIDE` |
| 401 | No token, bad token, wrong credentials | `INVALID_CREDENTIALS` (unknown email and wrong password alike), `INVALID_GOOGLE_TOKEN`, `INVALID_APPLE_TOKEN`; a deactivated account (`ACCOUNT_DEACTIVATED`, `requireActiveAdmin`) |
| 403 | Authenticated, but not allowed | wrong role (from `requireRole`), `FORBIDDEN`, `NOT_YOUR_CLIENT`, `FORBIDDEN_KEY`, `ADMIN_ACCOUNT`, `AI_CONSENT_REQUIRED` |
| 404 | The resource doesn't exist | `*_NOT_FOUND` |
| 409 | Conflicts with current state | `INVALID_STATUS`, `PLAN_IN_USE`, `PLAN_LIMIT_REACHED`, `NAME_TAKEN`, `INVITE_ALREADY_EXISTS`, `ASSIGNMENT_NOT_ACTIVE`, `NO_FEE`, `NOTHING_TO_PAY`, `SESSION_OVERLAP`, `SESSION_HAS_HISTORY`, `EMAIL_IN_USE`, `INVITE_EXISTS`, `SUPER_ADMIN_PROTECTED` |
| 410 | Existed but can no longer be used | `INVITE_PERIOD_ENDED` |
| 423 | The coach is not approved yet. Use the `COACH_NOT_APPROVED_STATUS` constant | `COACH_NOT_APPROVED` |
| 429 | Rate limited (express-rate-limit sends it) | — |
| 503 | Something the route needs isn't configured on this server | `GOOGLE_NOT_CONFIGURED`, `APPLE_NOT_CONFIGURED`, `ADMIN_APP_URL_NOT_SET` |
| 500 | Anything unexpected, logged at `error` | everything else |

Reuse an existing code before inventing one. A new status meaning on an
existing endpoint needs a matching case in both apps' `api-errors.ts`.

## 4. Logging

- Write with `getLogger()` from `config/logger.ts`. Inside a request it
  returns the request-scoped child, so the line carries the request id and,
  after `requireAuth`, the user id. Outside a request (boot, jobs, scripts)
  it returns the root logger. NEVER use `console.*`.
- Pass structured fields first and a fixed message second:
  `getLogger().info({ coachId, planId }, "deletePlan: plan deleted")`. Start
  the message with the function or route and say what happened:
  `"<fn>: rejected — <why>"` for refusals, `"<fn>: <what changed>"` for
  changes.
- Levels mean something. Pick by them:
  - `debug`: an expected client mistake (failed validation, not found,
    wrong state).
  - `warn`: a refused access attempt (wrong role, not your client, coach
    not approved, bad token) and other suspicious input.
  - `info`: a state change worth an audit trail (created, assigned,
    cancelled, deleted, relationship ended).
  - `error`: unexpected failures only. **Every `error` line is also sent to
    Sentry** (the logger's `logMethod` hook), so never log an expected
    outcome at `error`.
- Log ids, never personal data: no email addresses (use `emailDomain()`
  from `utils/email.ts` when the domain matters), names, phone numbers,
  notes, tokens, passwords or reset codes. `config/redaction.ts` censors the
  common field names and is shared with Sentry. A new sensitive field name
  goes in that list.
- Per-request logging is already global (`config/http-logger.ts`). Don't add
  per-route "request received" lines.

## 5. Auth, roles and access gates

Apply these in this order for any route that touches another person's data:

1. **`requireAuth`** (`middleware/auth.ts`) on the router. It verifies the
   Bearer JWT and sets `request.user = { id, email, name, role }`.
2. **`requireRole(request, response, "COACH" | "CLIENT" | "ADMIN")`**
   (`middleware/role.ts`). It is a helper, not middleware: call it first in
   the handler, then `if (!user) return;`. It sends 401 or 403 itself. Use
   its return value, never `request.user!`.
3. **`assertCoachApproved(coachId)`** (`utils/coach-approval.ts`) in the
   service, for any coach action that affects someone else (invites, plans,
   assignments, library writes, subscriptions). It throws
   `COACH_NOT_APPROVED`, which maps to 423. A pending coach may still read
   and edit their own profile.
4. **`findAcceptedInvite(coachId, clientId)`** (`utils/coach-access.ts`) in
   the service, before any coach reads or writes a client's data. No
   accepted invite means `NOT_YOUR_CLIENT` (403). It is the only "is this my
   client" check. Never infer the relationship from assignments,
   subscriptions or requests.
5. **Ownership** of the row itself, e.g. `plan.createdById === coachId`,
   `assignment.coachId === coachId`, `isOwnedKey(key, userId)` for S3 keys.
   Fail with `FORBIDDEN`.

Fixed rules:
- `registerSchema` accepts only `COACH` and `CLIENT`. NEVER widen it. Admins
  come from `scripts/create-admin.ts` (`pnpm admin:create`) or from accepting
  a super admin's invite (`features/admin-access`), never from sign-up.
- `isSuperAdmin` is a flag on `User`; the role stays `ADMIN`. Only
  `create-admin.ts --super` grants it. NEVER read it from a request or a
  token.
- `/v1/admin/*` runs `requireAuth`, then `requireActiveAdmin`
  (`middleware/admin.ts`), which checks role and `deactivatedAt` in the
  database on every request and sets `request.admin`. `requireSuperAdmin`
  goes on a router only super admins may use. Keep calling
  `requireRole(…, "ADMIN")` in the handlers.
- A deactivated account (`deactivatedAt`) can't sign in, reset its password,
  restore a session or presign an upload. A new sign-in path, or a new route
  outside `/admin` that admins use, needs the same check. Super admins can't
  be deactivated through the API.
- Never log an admin invite's token or link, in any environment.
- Login answers the same 401 for an unknown email and a wrong password.
  Forgot-password answers the same for a known and an unknown address. Never
  add a response that reveals whether an account exists.
- Passwords use `hashPassword` / `verifyPassword` (`utils/password.ts`,
  scrypt). Tokens use `createAccessToken` / `verifyAccessToken`
  (`utils/jwt.ts`). Don't add bcrypt, argon2, sessions or refresh tokens
  without being asked.
- Google and Apple tokens are verified server-side against
  `GOOGLE_CLIENT_ID` (a comma-separated list of audiences) and
  `APPLE_BUNDLE_IDS` (the two bundle IDs, plus the web apps' Services ID).
  Never trust a client-sent email or profile without
  that verification.
- Sign in with Apple: when the app sends an `authorizationCode` and
  `APPLE_TEAM_ID`, `APPLE_KEY_ID` and `APPLE_PRIVATE_KEY` are set, sign-in
  exchanges it for a refresh token (`Account.appleRefreshToken`; a web code
  also needs the `redirectUri` it was issued for), and
  account deletion revokes it (`utils/apple-tokens.ts`). Neither step ever
  fails the sign-in or the deletion. The token is a credential: never log
  it or return it from a route.
- A client has **one active coach**. Accepting a coach (an invite or a
  request) must call `endPreviousCoaching(tx, clientId, newCoachId)` inside
  the same transaction. Removing a client uses `endCoachingBetween`.

## 6. Data rules

- **Never delete history.** Never call `delete` or `deleteMany` on
  `PlanAssignment`, `CheckIn` or `WeightEntry` outside account deletion.
  End an assignment by setting `status: "CANCELLED" | "COMPLETED"` and
  `endDate`. Relationships end by status (`ENDED`). `CheckIn` cascades from
  `PlanAssignment` and `PlanAssignment` cascades from `Plan`, so deleting a
  `Plan` that has **any** assignment destroys check-ins too. So
  `deletePlan` and `deleteDefaultPlan` refuse an `ACTIVE` one, archive
  (`archivedAt`) a plan with any other assignment, and delete only a plan
  that was never assigned (`removeOrArchivePlan`). Archived plans are
  hidden from plan lists, the limit, the library's recent items,
  `GET`/`PATCH` and new assignments, but anything read through an
  assignment (history, check-ins, client detail) still shows them. A new
  query that lists or picks plans adds `archivedAt: null`.
- **Coach sessions** end, they aren't deleted, once one has started: set
  `cancelledAt` (`POST /coach/sessions/:id/end`). `deleteSession` refuses
  with `SESSION_HAS_HISTORY`. Occurrences are never stored: they are
  expanded from the rule and its `SessionException` rows by the pure
  `features/session/expand.ts`.
- **Account deletion** (`features/account/service.ts`) is the only path
  that hard-deletes a person's rows. It runs in one transaction and then
  deletes their S3 objects (`deleteUserObjects`). A new model holding user
  data must be added to it, and to `tests/account-deletion*.test.ts`.
- **Transactions**: use `prisma.$transaction(async (tx) => …)` whenever two
  or more writes must agree (accepting an invite, ending coaching, payment
  confirmation). Inside an interactive transaction, run queries one after
  another (`await` each). Never use `Promise.all`: it runs on one
  connection. Pass `tx` down. Never mix `tx` and `prisma` in one unit of
  work.
- **Dates**: check-in, weigh-in and subscription dates are `@db.Date`
  columns. Accept them as `YYYY-MM-DD` strings (validate with the existing
  `DATE_PATTERN` schemas) and do all arithmetic with
  `utils/calendar.ts` (`parseDateKey`, `dateKeyOf`, `addDays`,
  `daysBetween`, `eachDate`), which works in UTC on date keys. The client
  sends its own local "today". Never compute a client's today from
  `new Date()` on the server, never use local-time `Date` methods, and
  never compare a `@db.Date` with a timestamp.
- **Plan content** is JSON in `Plan.content`. Its shapes are defined in
  `features/plan/content.ts`. Read it only through
  `normalizePlanContent` / `planDays` / `dayItemIds`, never by indexing raw
  JSON.
  - Workout: `{ focus, summary, difficulty, days: [{ dayIndex, label, isRestDay, duration, exercises: [{ id, name, note, sets, reps?, rest? }] }] }`
  - Diet: `{ focus, summary, days: [{ dayIndex, label, calories, meals: [{ id, label }] }] }`
  - `cycleLengthDays` is a column (1–31, `MIN_`/`MAX_CYCLE_LENGTH_DAYS`).
  - **Item ids are join keys.** `CheckIn.completedItemIds`, `itemNotes`,
    `setLogs` and `photoKeys` refer to meal ids and to per-set ids
    `` `${exercise.id}-set${n}` ``. When editing a plan, keep existing ids
    stable. Never regenerate them, or past check-ins stop matching their
    items.
- **Limits** live as named constants next to their feature:
  `PLAN_LIMIT_PER_TYPE = 10` (custom per-client copies don't count),
  `MAX_WEIGHT_KG = 150` (mirrored in the client app). Change a limit in one
  place and in its mirror.
- **Custom per-client plans** (`customForClientId`) are copies made by
  `customizeAssignment`. They are hidden from the coach's library and
  limit, and editing one affects only that client.
- Default (starter) plans have `isDefault: true` and are managed only
  through `/v1/admin/plans`. Coaches can assign them but never edit or
  delete them.
- Library items (`Exercise`, `DietItem`): global ones have
  `createdById = null` and are unique by name through a partial unique
  index in SQL. Per-coach ones are unique by `(name, createdById)`.

## 7. Uploads and S3

- The client asks `POST /v1/uploads/presign` with
  `{ contentType, purpose }`. The server **generates the key**
  (`buildObjectKey` → `users/{userId}/{purpose}/{cuid}.{ext}`) and returns a
  presigned PUT URL that pins the content type
  (`signableHeaders: new Set(["content-type"])`).
- NEVER accept a key, path or filename from the client for a new object.
  `presignSchema` has no such field on purpose.
- Wherever a client sends back a key to store (photo keys on check-ins,
  weight entries, avatars), verify `isOwnedKey(key, user.id)` first, and
  fail with `FORBIDDEN_KEY` otherwise.
- Allowed types are `image/jpeg`, `image/png` and `image/webp`, plus PDF,
  XLSX and CSV for the `plan-import` purpose only (`ALLOWED_CONTENT_TYPES`,
  `PURPOSE_CONTENT_TYPES`). Purposes are `weight`, `diet`, `avatar`,
  `exercise`, `diet-item` and `plan-import` (`UPLOAD_PURPOSES`). Adding
  either means adding to those constants. A key stored as a photo must
  also pass `isImageKey`, so a document never lands in an image field.
- Store keys in the database. Never store URLs. Sign read URLs at response
  time (`getSignedUrl`, short TTL).
- Account deletion and photo removal delete objects by their known keys.
  When you add a column that holds S3 keys, include it in the key collection
  in `features/account/service.ts`, or deleted accounts leave images behind.
- The IAM user has only `PutObject`, `GetObject` and `DeleteObject` on one
  bucket, with **no `ListBucket`**. Don't write code that lists the bucket.
  Delete by known keys.
- AWS variables are optional. Without them, upload routes fail cleanly
  while the rest of the server boots, and tests run without AWS. Keep it
  that way: check `isS3Configured()` and don't `required()` them.

## 8. Environment variables

- Read configuration only through `env` in `src/config/env.ts`. Never touch
  `process.env` anywhere else.
- Use `required("NAME")` only for what the server cannot run without (today
  `DATABASE_URL` and `JWT_SECRET`). Everything else is optional with a safe
  default, parsed with the existing `boolean()` / `positiveInt()` helpers,
  so CI and tests boot with just those two.
- Every new variable needs: a doc comment in `env.ts`, a placeholder in
  `backend/.example.env`, a test override in `vitest.config.ts` if it
  changes behaviour under test, and a line in the PR's "Manual steps" for
  setting it on Render.
- Production-only warnings for missing optional settings go in
  `warnAboutProductionConfig()` in `server.ts`.
- `ADMIN_APP_URL` is the admin website's address, used in admin invite links.
  It defaults to the local dev server except in production, where inviting
  answers 503 until it is set.
- `CLIENT_URL` is the CORS allowlist (comma-separated exact origins). In
  development any `localhost` / `127.0.0.1` port is allowed automatically.
- Database TLS is decided in `src/config/database-ssl.ts`, never by pg's
  reading of the URL. `DATABASE_URL` for Aiven needs `?sslmode=require`
  (`uselibpqcompat` is ignored). That alone encrypts without verifying the
  certificate. Set `DATABASE_CA_CERT` to the PEM text from Aiven → service →
  Overview → "CA certificate" to verify it fully (a literal `\n` is read as a
  newline). Migrations don't use this: `prisma.config.ts` passes the raw
  `DATABASE_URL` to Prisma's own engine.

## 9. TypeScript and imports

- `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`,
  `verbatimModuleSyntax` and `isolatedModules` are on. Fix type errors
  properly. NEVER loosen a flag, use `any`, `as unknown as X`, `@ts-ignore`
  or `@ts-expect-error` to silence one.
- Every relative import ends in **`.js`**, even though the file is `.ts`
  (`import { env } from "../config/env.js"`). Without it the import fails at
  runtime.
- Type-only imports use `import type` (`verbatimModuleSyntax` requires it).
- With `exactOptionalPropertyTypes`, add optional fields conditionally:
  `...(input.x !== undefined ? { x: input.x } : {})`, as
  `features/plan/service.ts` does. Never assign `undefined`.
- Import Prisma enums and types from `@prisma/client`, and the client
  instance as `prisma` from `src/config/prisma.config.ts`.

## 10. Database and migrations

Migrations run automatically against **production** on the next deploy
after merge (`prisma migrate deploy` in the container's start command). A
failed migration means the API doesn't start.

- Change `prisma/schema.prisma`, then create the migration locally against
  the docker database:
  `pnpm --filter backend exec prisma migrate dev --name <snake_case_name>`.
  Commit the schema and the new `prisma/migrations/<timestamp>_<name>/`
  folder together. Run `pnpm --filter backend db:generate` if types look
  stale.
- NEVER edit, rename or delete a migration that is on `main`. You may edit
  a migration you just generated and haven't merged, to add SQL Prisma
  can't express (precedent: the partial unique indexes in
  `20260929050140_exercise_and_diet_library`).
- Migrations must succeed on a table that already holds production rows:
  - A new required column needs a `@default(...)`, or a migration that adds
    it nullable, backfills, then sets `NOT NULL`.
  - Data fixes go in the migration's SQL (precedents:
    `backfill_existing_coaches_approved`, `normalize_bare_coach_phones`).
  - Never drop or rename a column or table that a released app build still
    reads. Add the new one, migrate callers, and drop it in a later PR.
- New relations to `User` holding user data: choose `onDelete` on purpose,
  and add the model to account deletion (§6). Never add `onDelete: Cascade`
  from anything into `CheckIn`, `WeightEntry` or `PlanAssignment` that a
  normal action could trigger.
- Index every foreign key you query by (`@@index([...])`).
- Never run raw SQL against any database outside a migration. Never connect
  to the production database from a script or test.

## 11. Tests

Setup, once per machine:

```bash
cd backend
docker compose up -d                 # Postgres 16 on localhost:5432 (user/pass/db: coachos)
cp .example.env .env                 # DATABASE_URL points at that container
pnpm db:migrate                      # apply migrations
pnpm test                            # vitest run
```

- Tests hit a **real Postgres** that is never reset. Isolation comes from
  data: `registerUser`, `registerPendingCoach`, `createAdmin` and
  `createAcceptedInvite` in `tests/helpers.ts` create fresh users with
  unique `@vitest.local` emails. Use them. Never assume an empty table or
  count rows globally. Scope assertions to the users your test made.
- Files run serially (`fileParallelism: false`) and share one app instance.
  Clean up what you create in `afterAll` when it would affect other files.
- NEVER run the suite with `DATABASE_URL` pointing at Aiven or any shared
  database. It writes and deletes rows.
- Push sending, S3 and provider calls are disabled or mocked under test
  (`vitest.config.ts` env, `vi.mock`). Never let a test reach the network.
- Every new route gets tests for: the success path, 401 without a token,
  403 for the wrong role, 403 or 404 for another coach's client or
  resource, 400 for a bad body, and 423 for a pending coach where it
  applies. A bug fix gets a test that fails before the fix.
- Assert status codes and response JSON keys through `api` (supertest), and
  database effects through `prisma`.

## 12. Runtime facts

- **Boot** (`server.ts`): Sentry loads first (`instrument.ts`), then
  `PrismaService.connect()` runs `SELECT 1` so a bad `DATABASE_URL` fails
  the deploy instead of every request. Then the server listens and starts
  the reminder job.
- **Shutdown**: on SIGTERM it stops accepting requests, drains, closes the
  pool and flushes Sentry within 10 seconds. Render's limit is 30. Don't add
  long work to shutdown.
- **Health**: `/heartbeat` is the Docker liveness probe and must never
  touch the database. `/` and `/v1/health` are also cheap probes.
- **Jobs**: `jobs/subscription-reminders.ts` runs hourly with
  `setInterval`, in-process, only where `REMINDERS_ENABLED` isn't false. A
  job must be idempotent: mark what it sent (`*ReminderSentAt` columns) so a
  restart or a second instance never sends twice.
- **Rate limits** (`middleware/rate-limit.ts`): a per-IP backstop on all of
  `/v1`, plus tighter limits on sign-in, password reset and early access.
  `trust proxy` is 1 (Render's proxy). Don't change it, or every visitor
  shares one IP. New unauthenticated endpoints need their own limiter.
- **Pool**: max 5 connections (`DB_POOL_MAX`), against Aiven's limit of 20
  across the app, migrations, a second instance during deploys, and psql.
- **Docker**: the image is built from the repo root. The runtime calls
  `./node_modules/.bin/prisma` and `exec node dist/server.js` directly
  (`exec` makes node PID 1, so SIGTERM reaches the shutdown handler). NEVER
  run pnpm, npm or corepack in the runtime stage or the start command.
  Dev dependencies are deliberately kept, because the `prisma` CLI runs
  `migrate deploy` on boot. Don't prune them.
- **Push**: Expo push through `utils/push.ts`. Copy lives in
  `features/notification/messages.ts`. Push copy never includes health
  data, weights or notes, because lock screens show it.

## 13. Before you open the PR

- [ ] `pnpm --filter backend typecheck` passes.
- [ ] `pnpm --filter backend test` passes against local Postgres.
- [ ] Each new route follows the §2 template, the §5 gates, and has the
      §11 tests.
- [ ] No new `delete` on history tables. Any new plan or relationship
      removal is a status change.
- [ ] A schema change has a committed migration that is safe on populated
      tables.
- [ ] A new environment variable is in `env.ts`, `.example.env`, and the
      PR's manual steps.
- [ ] Every app that calls a changed endpoint is updated in the same PR,
      and old app builds still work.