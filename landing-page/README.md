# CoachFolio landing page

The marketing site for CoachFolio: Next.js (App Router), built as a static
export and served by Render. It sends coaches and clients to the two web apps
and calls no API.

## Local development

From the repo root:

```bash
pnpm install
cp landing-page/.env.example landing-page/.env.local   # set the two web-app URLs
pnpm --filter coachos-landing dev
```

The "Open the … app" links show only once both web-app URLs are real ones.

## Build

```bash
pnpm --filter coachos-landing build   # writes static files to out/
```

## Layout

- `app/`: the page, the legal pages, fonts and global styles
- `components/sections/`: one file per page section
- `components/mockups/`: the phone screens, coach-app panels and "scattered
  tools", drawn in HTML/CSS
- `components/app-link.tsx`: the one call to action
- `lib/web-apps.ts`: where the two web apps live

See `AGENTS.md` for conventions.
