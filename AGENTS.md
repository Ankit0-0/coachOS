# CoachFolio — agent instructions (repo root)

Written for coding agents, not people. Rules are imperative. **MUST** and
**NEVER** mark invariants: breaking one loses user data, breaks production,
or breaks a store listing. Each rule carries its reason so you can apply it
to cases it doesn't name. When a rule conflicts with the task you were
given, stop and say so in your reply instead of silently picking one.

## 0. Before you change anything

1. Confirm the repository: `git remote get-url origin` must be
   `https://github.com/feyn-hq/coachfolio` (case-insensitive, `.git`
   optional). If it isn't, stop and say so. `Ankit0-0/coachOS` is the old,
   non-production copy. Agents have run this project's tasks in the
   wrong repository before.
2. Read the AGENTS.md nearest each file you will touch, in addition to this
   one: `backend/AGENTS.md`, `mobile/coaches/AGENTS.md` and
   `mobile/clients/AGENTS.md` (identical to each other), and
   `landing-page/AGENTS.md`. `admin-website/` has none; §8 covers it. A
   package file adds rules. It never relaxes one here.
3. Start a new branch from current `origin/main` (§10).
4. If part of the task can only be done in a dashboard or console (§9), do
   the code part, then list the manual steps in the PR description. Never
   stand in for one with a hardcoded value, a stub, or a committed secret.
5. If code and an AGENTS.md disagree, the code is the truth. Follow the
   code, fix the doc in the same PR, and say so in the PR.

## 1. Repo map

| Directory | pnpm name (`--filter`) | What it is | How it ships |
|---|---|---|---|
| `backend/` | `backend` | Express 5 + Prisma 7 API on PostgreSQL | Render web service (Docker), auto-deploys on push to `main` |
| `mobile/coaches/` | `coaches` | Coach app, Expo SDK 57 / React Native 0.86 | EAS builds (manual, see §6) and a Render static site of its web build |
| `mobile/clients/` | `clients` | Client app, same stack | Same as the coach app |
| `admin-website/` | `admin-website` | Vite + React admin dashboard | Render static site |
| `landing-page/` | `coachos-landing` | Next.js static export, the site at coachfolio.in | Render static site |
| `packages/theme/` | `@coachos/theme` | Design tokens and shared React Native components | Source-only; both apps compile it |
| `docs/` | — | `store-release.md`, `web-apps-deploy.md`, `brand/` (icon SVG sources), `theme-screens/` | — |
| `scripts/build-icons.mjs` | — | Draws every app icon; also writes `docs/brand/*.svg` | — |
| `marketing/` | — | Launch posts and captions | — |
| `mobile/dummy-data/` | — | Unused fixtures. Nothing imports it; don't start | — |

`--filter` matches the **package name**, not the directory:
`--filter coachos-landing`, never `--filter landing-page`.

Toolchain: Node 22, pnpm 11.13.1 (pinned by `packageManager` in the root
`package.json`), Turborepo for `dev` / `build` / `lint` / `typecheck` fan-out.

## 2. Commands

**Install** from the repo root only: `pnpm install`.
- NEVER use npm or yarn, and never commit `package-lock.json` or `yarn.lock`.
  A stray lockfile makes Render and CI resolve differently from your machine.
- Add a dependency with `pnpm --filter <name> add <pkg>`. In an Expo app,
  run `npx expo install <pkg>` inside the app directory instead, so the
  version matches SDK 57.
- Commit `pnpm-lock.yaml` in the same commit as the `package.json` change.
  CI installs with `--frozen-lockfile` and fails on a mismatch.
- The root `package.json` lists `nativewind` and `tailwindcss` as
  dependencies. They are leftovers that nothing in the mobile apps uses.
  Don't import them (see the mobile AGENTS.md).

**Checks.** Run these for every package you touched. They are what CI runs:

| Package | Commands |
|---|---|
| `backend` | `pnpm --filter backend typecheck` then `pnpm --filter backend test`. Tests need local Postgres up and migrated: see `backend/AGENTS.md` §11 |
| `coaches` / `clients` | `pnpm --filter <app> typecheck`, `pnpm --filter <app> test`, `pnpm --filter <app> build:web`, and `pnpm check:compiler` from the root. Typecheck needs generated Expo types: see the mobile AGENTS.md §12 |
| `@coachos/theme` | `pnpm --filter @coachos/theme typecheck`, then all four mobile checks for **both** apps. Every theme change ships in both |
| `admin-website` | `pnpm --filter admin-website typecheck`, `lint`, `build` |
| `coachos-landing` | `pnpm --filter coachos-landing build`, then confirm `landing-page/out/index.html` exists |

CI lives in `.github/workflows/{backend,mobile,admin,landing}-ci.yml` and is
filtered by path. NEVER make CI pass by deleting or skipping a test,
loosening a compiler flag, or editing a workflow to drop a step. Fix the
cause.

## 3. Product: what CoachFolio is

CoachFolio is the app online fitness coaches in India run their business
on. Today they coach across WhatsApp, PDFs, spreadsheets and memory. The
coach app holds the roster, workout and diet plans, daily check-ins,
progress and fees. The client app shows each client today's plan and sends
what they did back to the coach.

These principles settle product questions. If a task seems to contradict
one, stop and ask instead of building it.

- **The coach stays at the centre.** Plans come only from the coach, or
  from the admin's starter plans and library. The app gives no medical,
  diet or training advice of its own. NEVER generate, suggest or
  auto-adjust a plan, calories, weights or reps.
- **Private between coach and client.** Check-ins, weight and photos are
  visible only to the client and their *current* coach. Listing in
  Explore is opt-in (`listedInExplore`).
- **Fit how coaches already work.** WhatsApp stays for talking, and the
  apps link to it. CoachFolio holds plans and progress. Don't build in-app
  chat.
- **Money never passes through CoachFolio.** Clients pay the coach's own
  UPI ID. NEVER add a payment gateway, card or wallet fields, payouts, or a
  commission.
- **Built with coaches.** Early access is a small group of coaches using it
  with real clients. Their feedback decides what comes next. Don't add
  speculative features.
- **Only claim what ships.** The landing page, store listings, in-app copy
  and posts never promise an unbuilt feature. Show no user counts, ratings
  or testimonials until real ones exist.

## 4. Invariants that span packages

### 4.1 Data

- **Client history is permanent while the account exists.** Never delete a
  `CheckIn`, `WeightEntry`, progress photo or `PlanAssignment` row from a
  coach, client or admin action. End things with a status change. `CheckIn`
  cascades from `PlanAssignment`, and `PlanAssignment` cascades from `Plan`,
  so deleting an assignment, or a plan that has ever been assigned, silently
  wipes a client's logged history. Deleting a used plan archives it instead
  (`archivedAt`). The one deletion of a person's data is
  account deletion (`backend/src/features/account/service.ts`), which also
  removes their S3 objects.
- **One coach per client.** A coach may read or act on a client only while
  an `ACCEPTED` `CoachClientInvite` links them. `findAcceptedInvite` in
  `backend/src/utils/coach-access.ts` is the only "is this my client" check.
  Accepting a new coach ends the previous relationship in the same
  transaction.
- **Dates are calendar dates.** Check-ins, weigh-ins and subscription
  periods are `YYYY-MM-DD` date keys (`@db.Date`), not instants. The app
  decides what "today" is in the device's local time and sends the key. The
  backend does date arithmetic in UTC on those keys
  (`backend/src/utils/calendar.ts`). Mixing the two shifts a day for anyone
  near midnight in IST.
- **Body weight is 0 < kg ≤ 150.** `MAX_WEIGHT_KG` in
  `backend/src/utils/weight.ts` is mirrored in
  `mobile/clients/src/lib/weight.ts`. Change both or neither.

### 4.2 Identity values. NEVER change these

| Value | Where | What breaks if it changes |
|---|---|---|
| `in.coachfolio.coach`, `in.coachfolio.client` | `app.json` android `package`, ios `bundleIdentifier` | Becomes a different app: installs orphaned, store listing lost, OAuth SHA-1 and Apple audience stop matching |
| Expo `slug` (`coaches`, `clients`) and `extra.eas.projectId` | `app.json` | Detaches the EAS project, its credentials and build history |
| URL schemes `coachfolio-coach`, `coachfolio-client` (plus the bundle-ID scheme) | `app.json` `scheme` | Auth redirects and deep links |
| Package names `backend`, `coaches`, `clients`, `admin-website`, `coachos-landing`, `@coachos/theme` | each `package.json` | `--filter` in CI and in Render's build commands; every `@coachos/theme` import |
| JWT issuer `coachos-api` | `backend/src/constants/auth.ts` | Every signed-in session becomes invalid at once |
| Token storage keys `coachos.coach.access_token`, `coachos.client.access_token` | `mobile/*/src/lib/token-storage.ts` | Signs every user out |
| S3 key layout `users/{userId}/{purpose}/{id}.{ext}` | `backend/src/features/upload/service.ts` | Ownership checks and account-deletion cleanup |
| Applied migration folders | `backend/prisma/migrations/` | `prisma migrate deploy` fails on boot and production goes down |
| Environment variable **names** | `env.ts`, `eas.json`, `.env.example` files | The values set in Render and EAS stop being read |
| `*.onrender.com` hostnames, including the API at `https://coachfolio-backend-production.onrender.com/v1` | `eas.json`, docs, `CLIENT_URL` | Installed builds and live CORS entries point there. Builds from before 25 December 2026 call the previous API, `https://coachos-fxor.onrender.com/v1` |

The `coachos` strings left in these identifiers are deliberate. Don't
"finish the rename."

### 4.3 API compatibility with installed apps

`expo-updates` is not installed, so there are no over-the-air updates. An
installed build keeps calling the API with the request and response shapes
it shipped with until the person installs a new build.

- Make API changes **additive**. New request fields are optional. Never
  remove or rename a response field, route, query parameter or enum value
  an app reads.
- When a shape must change, accept both the old and the new form, and mark
  the legacy one in a comment (precedent: `durationMonths` in
  `backend/src/features/invite/schemas.ts`).
- An API change is one PR: the backend route, its tests, and
  `src/lib/api.ts` in every app that calls it (and
  `admin-website/src/lib/api.ts` for admin routes).

### 4.4 Copy and brand

- The brand is **CoachFolio**, one word, in UI, docs and store text. The
  app names are "CoachFolio Coach" and "CoachFolio Client". "CoachOS"
  never appears anywhere a user can see.
- Pricing is undecided. NEVER state a price, call the app free, or mention
  plans or tiers.
- Indian market: rupees as `₹` with `en-IN` grouping (`₹1,50,000`), weight
  in kg, short dates like "12 Oct", phone numbers normalised by each app's
  `src/lib/phone.ts`.
- Never show a person an HTTP status, an error code, or a stack trace.

### 4.5 Secrets

- NEVER commit a `.env` file. Only `.example.env` / `.env.example` with
  placeholders.
- `EXPO_PUBLIC_*`, `NEXT_PUBLIC_*` and `VITE_*` values are compiled into
  public bundles. They NEVER hold a secret.
- Never log a credential, token, password, reset code or email address. The
  backend's redaction list is a backstop, not a licence.
- Never paste a secret value into a PR, commit message, comment or your
  reply. Refer to it by variable name.

## 5. Backend deployment facts

- Render builds `backend/Dockerfile` with the **repo root** as the build
  context. The container runs `prisma migrate deploy && node dist/server.js`
  (compiled JS; never `tsx` in production, see `backend/AGENTS.md`),
  so every migration merged to `main` runs against production on the next
  deploy. A failing migration takes the API down. See `backend/AGENTS.md`
  §10 before writing one.
- The database is Aiven PostgreSQL (free tier, 20 connections). The pool is
  capped at 5 (`DB_POOL_MAX`). Don't raise it.
- `CLIENT_URL` is the **CORS allowlist**: comma-separated exact origins with
  no trailing slash. A new browser origin (a domain, a static site) needs
  its origin added there in Render, or every request from it fails CORS.
- Render build commands, rewrite rules and env values live in the Render
  dashboard, not in the repo, and are documented in
  `docs/web-apps-deploy.md`. If you change a build script name, an output
  directory, or how a static site builds, update that doc and flag the
  dashboard change in the PR.
- The admin site and both web apps are SPAs and need Render's rewrite
  `/* → /index.html`, or a page refresh on a nested route 404s.

## 6. Mobile release facts

- Native builds come from EAS (`npx eas-cli@latest build`, run inside the
  app directory). Profiles in each `eas.json`: `preview` (internal APK),
  `production` (store AAB, `autoIncrement`), and `development` (unusable:
  `expo-dev-client` is not installed). Version numbers live on EAS servers
  (`appVersionSource: remote`).
- A merged mobile change reaches phones only through a new EAS build and
  install. The web builds redeploy from `main` on their own.
- The Sentry DSNs in both `eas.json` files are still `REPLACE_WITH_…`
  placeholders. Leave them. They are filled in outside the repo.

## 7. Where new code goes

| You are adding… | Put it in |
|---|---|
| An API endpoint | `backend/src/features/<feature>/` (routes, schemas, service), mounted in `backend/src/router.ts` |
| A cross-feature backend helper | `backend/src/utils/` |
| A DB field or table | `backend/prisma/schema.prisma` plus a new migration |
| A screen | Route file in `mobile/<app>/src/app/…`, implementation in `mobile/<app>/src/pages/<screen>/` |
| A visual primitive both apps need | `packages/theme/src/components/`, exported from its `index.ts` |
| Pure logic in an app (formatting, dates, maths) | `mobile/<app>/src/lib/` with a `*.test.ts` beside it |
| A call to the API from an app | A typed function in `mobile/<app>/src/lib/api.ts` |
| An admin page | `admin-website/src/pages/`, with its route in `src/App.tsx` |

## 8. Admin website (no AGENTS.md of its own)

- Vite + React 19 + `react-router-dom`, plain CSS in `src/index.css`. No UI
  library, no Tailwind, no icon packs.
- The look is black and white: minimal, structured, clean tables and
  forms. The only images are the library's exercise and diet-item images.
- It calls only `/v1/admin/*`, `/v1/admin-invites/*` (accepting an
  invite), `/v1/auth/login`, `/v1/auth/forgot-password`,
  `/v1/auth/reset-password`, `/v1/me` and `/v1/uploads/presign` (library
  images, the same presign → PUT → store-the-key flow as the apps), all
  through `src/lib/api.ts`, with the API URL from
  `VITE_API_URL`.
- Super admins invite, deactivate and reactivate admins at `/admins`. An
  invited person chooses their own password at `/accept-invite`. Only
  `pnpm --filter backend admin:create -- --super` grants super admin: NEVER
  let a request set `isSuperAdmin`, and never let `/v1/auth/register`
  accept `ADMIN`.
- Lint is `oxlint`. Warnings don't fail it; errors do.

## 9. Things you cannot do from the repo

These need a person with access. Do the code side, then list the step in
the PR under "Manual steps":

Render (env vars, build commands, rewrites, custom domains, redeploys) ·
Aiven (database, credentials, power state) · GoDaddy DNS for coachfolio.in ·
Google Cloud (OAuth clients, SHA-1s, authorised origins) · Apple Developer
(Sign in with Apple, bundle IDs) · Firebase (`google-services.json` for
Android push) · Expo/EAS (credentials, environment variables, builds) ·
Resend (domain verification) · Sentry (DSNs, projects) · AWS (S3 bucket
policy and CORS, IAM) · Play Console and App Store Connect.

## 10. Git and pull requests

```bash
git fetch origin
git switch -c <type>/<short-kebab-name> origin/main
# … work, run the checks for each package you touched (§2) …
git add -A && git commit -m "<type>(<scope>): <what changed>"
git push -u origin <type>/<short-kebab-name>
gh pr create --base main --fill   # then edit the body to the rules below
```

- Branch types: `feat/`, `fix/`, `chore/`, `docs/`, `ci/`.
- Commit scopes: `backend`, `mobile` (both apps), `coach`, `client`,
  `theme`, `admin`, `landing`, `ci`, `docs`. Example:
  `fix(backend): keep check-in history when a plan is deleted`.
- NEVER commit to `main` directly, force-push `main`, or merge your own PR
  unless told to. `main` auto-deploys, so it must always be deployable.
- **Push the branch and confirm it reached the remote**
  (`git status -sb` shows `[origin/<branch>]`, or
  `git ls-remote --heads origin <branch>` prints it). An unpushed branch
  shows "There isn't anything to compare" on GitHub, and this has happened
  repeatedly.
- One concern per PR. No drive-by reformatting, renames or dependency
  upgrades outside the task.

**PR description.** Keep it to a few short bullet points: what changed, and
anything that needs a decision or a follow-up (including "Manual steps"
from §9). Do NOT write long descriptions, restate the task, walk through
files one by one, list every test added, or explain reasoning already
visible in the diff and its comments. Keep it under 300 words.

## 11. Definition of done

- [ ] The checks in §2 pass for every touched package, and you ran them
      rather than assumed them.
- [ ] New backend behaviour has a test. New pure app logic has a
      `*.test.ts`.
- [ ] Any API change is reflected in every caller (§4.3) and stays
      compatible with installed builds.
- [ ] No §4 invariant is broken, and no secret is in the diff.
- [ ] Same-name files shared by both apps still match, or the difference is
      intended (mobile AGENTS.md §3).
- [ ] The Status section below and any affected AGENTS.md are updated.
- [ ] The branch is pushed and the PR is open, with a short description and
      any manual steps.
- [ ] Your final reply says what changed, which checks ran and their
      results, and any manual steps left for a person.

## 12. Status

Pre-launch (as of October 2026). The first release is built but not yet in
the app stores. Update this section in the same PR when a feature merges or
a launch step is done.

### Done

**Coach app**
- Email, Google and Apple sign-in, and password reset by emailed code. New
  coaches wait for admin approval: the API answers 423 until approved.
- Clients: invite by email, accept requests from Explore, cancel invites,
  remove a client (their history is kept). The roster puts clients who need
  attention first, marked with a red dot, and the client's page names why:
  gone quiet, no plan, renewal due, expired, payment to confirm or overdue.
- Plans: workout and diet plans that rotate over 1–31 days, built with
  exercise and meal pickers from the shared library. Coaches also see the
  admin's starter plans. Limit of 10 plans per type. Assign, unassign, and
  customise a plan for one client.
- Client page: month calendar of check-ins, day detail with per-set and
  per-meal comments, weight trend, a "Profile and goals" screen, and a
  paged photo gallery. Months and chart ranges already viewed are cached,
  and no photo loads until the gallery opens.
- Subscription periods with fees paid by UPI: mark paid, confirm or reject
  the client's "I've paid", and share receipts.
- Calendar: a month view of one-off calls and weekly classes with one or
  more clients. Cancel or move a single class, edit or end the series.
  Each session saves to Google Calendar from a prefilled link. Automatic
  Google sync is a stub (`features/session/google-sync.ts`, off behind
  `GOOGLE_CALENDAR_ENABLED`).
- Meal macros: diet plan meals carry kcal, protein, carbs, fat and fibre,
  worked out from the meal text with the IFCT table (labelled an estimate)
  or typed by the coach. The client page's day detail shows the day's ring
  and lets the coach correct what a meal came to.
- Plan import: a new plan can start from a PDF, photo, XLSX or CSV. The
  builder opens filled in for the coach to check; nothing saves until they
  press Save. Needs `AI_PROVIDER`.
- Desktop layouts on web.

**Client app**
- Same sign-in options. One active coach at a time.
- Today's workout (weight and reps per set, last session's numbers,
  comments) and today's meals. Where the coach's plan has numbers, a ring shows
  protein, carbs and fat eaten of planned (Home, Diet, History), and a
  meal photo adjusts that meal's numbers as a labelled estimate.
- History calendar, weight log, progress photos.
- Schedule: the classes and calls the coach booked with them, read-only,
  and the next one on Home.
- My coach: subscription, Pay with UPI, "I've paid", receipts, WhatsApp.
- Explore coaches and send a request to join one.

**Both apps:** the "Shared bar" barbell logo (forest for coaches, cream for
clients) on icons and splash. Google and Apple first on the welcome screen, then email
(Apple on iOS and the web builds, not in the Android app). Weight trend over
a range or month by month, push notifications and local reminders, light and
dark themes, account deletion, Sentry, web builds. 18+ only: a checkbox on sign-up and an age
confirmation screen for Google, Apple and older accounts. AI features
(meal estimates, plan import) ask for consent first, the server refuses
without it, and Profile has an AI toggle plus Privacy policy and Terms
rows. The client app hides Pay with UPI and the UPI ID on iOS.

**Admin website:** coach approval, starter plans, the exercise and diet
library, early-access signups, forgot password. Super admins also invite,
deactivate and reactivate admins.

**Landing page:** coachfolio.in, which sends coaches and clients to the web
apps, with privacy, terms and account-deletion pages (18+, AI consent, DPDP
rights and a grievance contact).

**Backend:** rate limits, redacted request logs, S3 uploads, hourly renewal
and payment reminders, a Vitest suite on Postgres, a `requireRole` helper,
and a demo seeder for store reviewer accounts
(`backend/scripts/seed-demo.ts`). An optional AI provider seam
(`features/ai/`, OpenAI-compatible: Hugging Face or Gemini, off unless
`AI_PROVIDER` is set), the IFCT 2017 food composition lookup
(`features/nutrition/food-table.ts`), and the nutrition routes (parse
meals, photo estimate, day totals, coach corrections) that work without a
model. Plan import (`features/plan-import/`) reads a coach's file into a
draft and writes nothing. Deleting a plan clients have used archives it,
so their history stays. Account deletion revokes Sign in with Apple
(needs `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY`).

**CI and marketing:** GitHub Actions for every package. Eight launch posts
with captions are in `marketing/social-posts/`.

### To do

**Launch.** The code side is done. Each step needs an account, a console or
a secret: see `docs/store-release.md` and `docs/web-apps-deploy.md`.
- Verify coachfolio.in in Resend and send email from it (TODO in
  `backend/src/config/env.ts`). Until then, reset codes reach only the
  Resend account owner.
- Set up the Google OAuth clients for the `in.coachfolio.*` IDs, Firebase
  for Android push, and the EAS and Sentry variables.
- Google sign-in on the two web apps fails with `redirect_uri_mismatch` until
  their origins are added in Google Cloud. Apple sign-in on the web needs a
  Services ID, on Render as `EXPO_PUBLIC_APPLE_SERVICE_ID` and in
  `APPLE_BUNDLE_IDS`. Steps: `docs/web-apps-deploy.md` sections 4 and 5.
- Create a Sign in with Apple key and set `APPLE_TEAM_ID`, `APPLE_KEY_ID`
  and `APPLE_PRIVATE_KEY` on Render, so account deletion revokes Apple.
- Set `ADMIN_APP_URL` on Render, then make the first super admin with
  `admin:create -- --super`. Until then nobody can invite admins.
- Deploy the landing page and the two web apps. Have the privacy policy and
  terms reviewed, and confirm the operator, location and courts in
  `landing-page/lib/site.ts`. Make `support@coachfolio.in` receive mail:
  the legal pages and the account-deletion page send people there.
- Store listings and reviewer accounts. Create the reviewer accounts with
  `backend/scripts/seed-demo.ts --create-client` (see its header). Google
  Play first needs a closed test with 12 testers for 14 days.
- Rewrite the launch series before posting it: every post still asks for
  early access, which coachfolio.in no longer offers.

**Code**
- `/v1/coach/calls` is a legacy shim over coach sessions for builds made
  before recurring sessions (`legacyCoachCallRouter`). Remove it once no
  such build is installed.
- Early access is closed: the landing page no longer has the form. The
  backend route, its table and the admin page remain, holding the signups
  already collected. Remove them once those people have been emailed.
- Three components still use `accessibilityState`, which React Native Web
  drops. Convert them to `aria-*`: `CycleLengthPicker.tsx`,
  `pages/create-plan/index.tsx` (coach app),
  `components/workout/set-feedback-panel.tsx` (client app).
- `mobile/clients/src/pages/my-coach/index.tsx` reports four failures
  (load coach, accept invite, cancel request, decline invite) with
  `Alert.alert`, which does nothing on web. On the client web app those
  failures are silent. Show them inline instead.

**After launch.** Onboard the early-access coaches. The next phase isn't
scoped yet: it comes from their feedback.

**Undecided:** what coaches pay for CoachFolio. See §4.4.