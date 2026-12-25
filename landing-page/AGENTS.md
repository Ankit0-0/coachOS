# Landing page

The public marketing site: Next.js (App Router, static export) with
Tailwind. It has no users, no auth, no forms and no database.

## What it may talk to

Nothing. It makes no API calls: the web apps are only linked to. Nothing
here reads coach or client data or holds a credential — every
`NEXT_PUBLIC_` value ships to the browser. If a form is ever needed, its
endpoint belongs in `backend/`, not in a Next.js API route.

## Conventions

- `tailwind.config.ts` holds two palettes. The site's (`forest`,
  `cream`, `sage`, `terracotta`, `charcoal`, `muted`) is for the page.
  `app.*` is the mobile apps' light theme (`light` in
  `packages/theme/src/themes.ts`) and is only for the phone
  mockups, so they look like the real screens. Don't mix them, and
  don't change a value to suit one section. `terracotta` (3.2:1 on
  cream) is for fills and large type; body-size text uses
  `terracotta-deep`.
- Fonts: DM Sans (`font-sans`) for text, Manrope (`font-display`) for
  headings, via `next/font` in `app/layout.tsx`.
- The only call to action is opening a web app: `AppLink` ("Open the coach
  app" / "Open the client app") and the navbar's "Open the app" menu. All of
  them are hidden unless `NEXT_PUBLIC_COACH_APP_URL` and
  `NEXT_PUBLIC_CLIENT_APP_URL` are both real URLs (`lib/web-apps.ts`), so a
  deploy missing either has no call to action.
- The coach section (`sections/coaching-day.tsx`) is laid out like a
  calendar's day view: an hour, a rule, and the coach-app screen for that
  moment. A new coach feature goes in as an hour of the day, not a card grid.
- Headings stand alone: no eyebrow labels above them, and no highlighted
  words inside copy.
- Product visuals are coded mockups (`components/mockups/`), not
  screenshots: they scale to any width and carry no real data. Keep them
  faithful to the apps' real screens and wording, and keep the people
  and numbers in them made up.
- Only claim what the apps do today, and nothing about availability
  beyond "runs in the browser, not in the app stores yet". Features that
  depend on a server setting (plan import and meal-photo estimates need
  `AI_PROVIDER`) stay off the page until it is on in production. No
  testimonials, user counts or ratings until real ones exist.
- Motion: one entrance, the hero phones (`.rise-in` in `globals.css`), in
  CSS so nothing depends on hydration and nothing is hidden without
  JavaScript. Don't add scroll reveals. It honours
  `prefers-reduced-motion`.
