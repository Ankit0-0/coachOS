# Mobile apps — agent instructions

This file is identical in `mobile/coaches/AGENTS.md` and
`mobile/clients/AGENTS.md`. Edit both together and keep them byte-identical.
Rules that apply to one app only are labelled **Coach app** or **Client
app**. Read the root `AGENTS.md` first. This file adds rules and never
relaxes the root's.

## 1. Stack

Expo SDK 57, React Native 0.86, React 19.2, expo-router with typed routes,
TypeScript `strict`. **React Compiler is on** (`experiments.reactCompiler`),
so components must be pure: never mutate props, state or values created
during a previous render, and don't add `useMemo` / `useCallback` /
`React.memo` by reflex, because the compiler memoises. Web runs through
`react-native-web` as a single-page app (`web.output: "single"`) and is
deployed from `pnpm build:web` (`expo export --platform web`).

The compiler **silently skips** a whole component or hook, leaving it with
no memoisation at all, when it or any callback, effect or handler defined
inside it contains:

- a `try` with a `finally`, a `try` with no `catch`, or a `throw` inside
  `try`/`catch`;
- a conditional (`a ? b : c`), `&&`, `||`, `??`, optional chaining
  (`a?.b`, `f?.()`) or a loop directly in a `try` block;
- a manual `useCallback` / `useMemo` whose dependencies differ from the
  ones it infers;
- a property named like a hook (`styles.useRow`).

Fix it without changing behaviour. If nothing in the `try` or `catch`
returns, throws, breaks or continues, move the `finally` body to just after
the `try`/`catch`. Otherwise wrap the work in `withPending` from
`src/lib/async-task.ts`, which owns the `finally` at module level. Work out
values before the `try`, or in a module-level function, and replace
`f?.()` with `if (f) f()`. Module-level functions aren't compiled, so they
may use any of these. `pnpm check:compiler` (repo root) fails CI on any
skipped function.

Native modules in use include `expo-secure-store`, `expo-notifications`,
`expo-image-picker`, `expo-apple-authentication`,
`@react-native-google-signin/google-signin`, `@sentry/react-native`,
`expo-symbols`, `expo-image` (signed photos use `signedImageSource` from
the theme with `cachePolicy="disk"`) and `expo-image-manipulator`
(`image-upload.ts` shrinks photos before upload), and in the **coach app**
`expo-document-picker` (plan import). `expo-dev-client` and `expo-updates`
are **not** installed (§13).

## 2. Layout

```
src/
  app/                 expo-router routes: thin files only (see below)
  pages/<screen>/      screen implementations (index.tsx + screen-local pieces)
  components/<area>/   components grouped by area (auth, home, client-detail, workout, …)
  components/ui/       re-exports of @coachos/theme primitives plus a few app wrappers
  lib/                 api.ts, pure helpers (+ *.test.ts), platform glue (*.web.ts variants)
  hooks/               use-theme.ts (re-exports useTheme / useAppearance / useDesktopLayout), …
  contexts/auth.tsx    session: user, sign in/up/out, Google/Apple, delete account
  constants/           theme.ts (re-exports static tokens), links.ts
```

- Import with the `@/` alias (`@/lib/api`, `@/components/ui/card`), never
  long relative paths across folders.
- **Route files stay thin.** A file in `src/app/` reads route params, wraps
  the screen, and renders a component from `src/pages/`. No data fetching,
  state or styles there:

  ```tsx
  import { useLocalSearchParams } from 'expo-router';
  import { RequireApproval } from '@/components/require-approval';
  import { ClientDetailScreen } from '@/pages/client-detail';

  export default function ClientDetailRoute() {
    const { id, name, email } = useLocalSearchParams<{ id: string; name: string; email: string }>();
    return (
      <RequireApproval>
        <ClientDetailScreen clientId={id} name={name} email={email} />
      </RequireApproval>
    );
  }
  ```

- **Coach app:** wrap every tab screen in `<RequireApproval>`, except
  `profile.tsx`, which a pending coach must still reach. Until an admin
  approves the coach, the API answers actions on clients, plans and the
  library with 423, and `RequireApproval` shows `PendingApprovalState`
  instead.
- **Client app:** tabs are the route groups `(home)`, `(explore)` and
  `(profile)`. Screens reachable from more than one tab live in shared
  groups (`(home,explore)/my-coach.tsx`, `(home,profile)/history.tsx`).
  Keep that pattern rather than duplicating a route.

## 3. Two apps, one theme, copied helpers

- `packages/theme` (`@coachos/theme`) is the only shared package: tokens,
  themes, the appearance provider, and the UI primitives in §8. Something
  both apps render goes there, exported from `packages/theme/src/index.ts`.
- **Same-name files in `src/lib/` of both apps are copies.** These must stay
  byte-identical: `age-gate.ts`, `api-errors.ts`, `apple-web.ts`, `async-task.ts`, `call.ts`, `confirm.ts`, `day-detail.ts`,
  `image-upload.ts`, `legal.ts`, `macros.ts`, `payment.ts`, `phone.ts`, `photo-viewer.ts`,
  `plan-units.ts`, `push-notifications.ts` (+ `.web.ts`), `reminders.ts`
  (+ `.web.ts`), `sentry.ts`, `sessions.ts`, `weight-range.ts`,
  `weight-summary.ts`, `whatsapp.ts`, and their `*.test.ts`. A change to
  one is made to both in the same PR. Check from the repo root:

  ```bash
  for f in $(comm -12 <(ls mobile/coaches/src/lib) <(ls mobile/clients/src/lib)); do
    cmp -s mobile/coaches/src/lib/$f mobile/clients/src/lib/$f || echo "differs: $f"; done
  ```

  The only expected output is `api.ts`, `dates.ts`, `dates.test.ts`,
  `reminder-definitions.ts` and `token-storage.ts`, which differ on purpose
  (each app's endpoints, date helpers, reminders, and storage key). Don't
  merge them into a shared package unless asked.

## 4. Talking to the backend

- Every request goes through a typed function in **`src/lib/api.ts`**. Add
  one per endpoint, with typed input and output. Never call `fetch` for the
  API anywhere else. (The only other `fetch` calls are in `image-upload.ts`
  and, in the coach app, `document-upload.ts`, which PUT to a presigned S3
  URL.)
- `API_BASE_URL` comes from `EXPO_PUBLIC_API_URL`. On Android emulators it
  rewrites `localhost` to `10.0.2.2`. Don't hardcode a URL.
- The backend answers a failure with a **bare status code and no body**. A
  failed call throws `ApiError` with `.status` (0 means no connection). The
  words a person sees come from `src/lib/api-errors.ts`, chosen by status
  **and** endpoint context (a 401 at login means wrong credentials;
  anywhere else it means the session expired). When an endpoint gets a new
  failure status, add its copy there, in both apps.
- NEVER show a status code, an error code or a raw `error.message` from the
  network to a person.
- **Coach app:** handle 423 (coach not approved) wherever an action can hit
  it, with approval-specific copy (precedent: `PlanPickerModal.tsx`,
  `LibraryPicker.tsx`).
- The backend must stay compatible with installed builds (root §4.3). When
  you change what the app sends, the old build's request must still work.
  Never rely on a backend change shipping at the same moment as the app.
- Images: get a presigned URL from the API, PUT the file to S3 with
  `src/lib/image-upload.ts`, then send the returned **key** (never a URL)
  to the API. Display images only from the signed URLs the API returns.
- `console.log` is allowed for debugging failed requests, as `api.ts` does.
  Never log tokens, passwords or reset codes.

## 5. Session and storage

- The token is stored by `src/lib/token-storage.ts`: SecureStore on native,
  `localStorage` on web, with an in-memory fallback. The keys
  `coachos.coach.access_token` and `coachos.client.access_token` NEVER
  change, or every user is signed out.
- Read the session through `useAuth()` from `src/contexts/auth.tsx`. Sign
  out through its `signOut()`, which also signs out of Google. Don't store
  user data anywhere else. After a `/me` call that returns the user (age
  confirmation, AI consent), put it in the session with `setUser`.
- **18+ only.** The root layout holds a signed-in user whose `ageConfirmed`
  is false at `app/confirm-age.tsx` (`lib/age-gate.ts`). Sign-up sends
  `ageConfirmed: true` from a required checkbox.
- **AI consent.** Nothing goes to the AI provider until the person allows
  it in `components/ai-consent-sheet.tsx` or with Profile's AI toggle
  (`user.aiConsent`). The server answers 403 without it. A new AI feature
  asks the same way. Legal URLs live in `src/lib/legal.ts`.
- **Client app:** iOS never shows a UPI ID or Pay with UPI
  (`lib/upi.ts`, App Store guideline 3.1.3(d)).
- Appearance (light or dark) is stored by the theme package. Don't
  add a second theme store.

## 6. Platforms: native and web

Both apps ship on Android, iOS and web from the same code. CI runs
`build:web`, which fails on a native-only import with no web variant.

- When a module has no web support, add a **`.web.ts(x)` sibling** with the
  same exports (precedents: `push-notifications.web.ts`, `reminders.web.ts`,
  `app-tabs.web.tsx`, `notifications-bridge.web.tsx`,
  `auth/google-sign-in-button.web.tsx`,
  `auth/apple-sign-in-button.web.tsx`, `animated-icon.web.tsx`). Use
  `Platform.OS === 'web'` only for a line or two.
- `Alert.alert` **does nothing on web**. Ask before destructive actions with
  `confirmDestructive()` from `src/lib/confirm.ts`. Show failures inline
  with `InlineNotice` or `Callout`, not an alert. (`Alert` stays acceptable
  only inside files that have a `.web` variant.)
- Accessibility state: use `aria-checked`, `aria-selected`,
  `aria-disabled`, never `accessibilityState`. React Native Web drops the
  latter. Give every pressable an `accessibilityLabel` when its text isn't
  self-explanatory.
- Links out: call `Linking.openURL` directly for `https:`, `tel:` and
  WhatsApp links. NEVER gate them with `Linking.canOpenURL`: on Android 11+
  and iOS it answers false for undeclared schemes and hides links that
  would have worked. Use `src/lib/whatsapp.ts` and `src/lib/call.ts`.
- Keyboard: put forms in `KeyboardForm` (from the theme). Don't hand-roll
  `KeyboardAvoidingView`.
- Icons: `expo-symbols` names given per platform, `{ ios, android, web }`
  (precedents: `CALL_ICON`, `EDIT_ICON` in the theme's `controls.tsx`).

## 7. Dates, numbers and units

- "Today" is the **device's local date**. Build and parse date keys only
  with `src/lib/dates.ts` (`formatDateKey`, `parseDateKey`, `addDays`, and
  in the client app `todayKey`), which use local-time parts. NEVER use
  `toISOString().slice(0, 10)` for a local date: in IST that returns
  yesterday until 05:30.
- Send dates to the API as `YYYY-MM-DD`. Display them with the existing
  helpers ("12 Oct").
- Money: format with `src/lib/payment.ts` (₹, `en-IN` grouping). Weight is
  in kg. Validate it with `src/lib/weight-range.ts` (both apps) and, in the
  **client app**, `src/lib/weight.ts`, whose `MAX_WEIGHT_KG` mirrors the
  backend's 150.
- Phone numbers go through `src/lib/phone.ts` (Indian numbers normalised to
  +91).
- Unit tests run with `TZ=Asia/Kolkata` (`vitest.config.mts`), so date
  tests mean the same locally and on UTC CI.

## 8. Styling conventions

Plain React Native `StyleSheet` with the typed design tokens and
primitives of `@coachos/theme`. **NEVER introduce NativeWind, Tailwind,
styled-components, Tamagui, a component kit, or any other styling
library.** The root `package.json` still lists `nativewind` and
`tailwindcss` as leftovers. Nothing here uses them, and nothing should.

- **Never hardcode a colour.** Read colours from `useTheme()`
  (`@/hooks/use-theme`): `theme.bg`, `theme.surface`, `theme.surfaceInset`,
  `theme.border`, `theme.textHeading`, `theme.textPrimary`,
  `theme.textSecondary`, `theme.textMuted`, `theme.primary`,
  `theme.onPrimary`, `theme.accentWorkout`, `theme.accentDiet`,
  `theme.success` / `warning` / `partial` / `danger`, the `chip*` and
  `chart*` roles, and the rest of the `Theme` type in
  `packages/theme/src/themes.ts`. Need a new role? Add it to the `Theme`
  type and to both `light` and `dark`, so a missing value is a compile
  error. No hex, `rgb()` or named colour anywhere under `mobile/*/src`.
  Don't read `Palette` directly. It is raw material for themes, plus the
  fixed splash colour.
- **Check contrast** whenever you add or change a colour. Every
  text/background pair meets WCAG AA in **both** themes: 4.5:1 for body
  text, 3:1 for large text and UI glyphs.
- **Never hardcode a spacing number.** Use `Spacing`: `half` 2, `one` 4,
  `two` 8, `twoHalf` 12, `three` 16, `threeHalf` 20, `four` 24, `five` 32,
  `fiveHalf` 44, `six` 64. The screen gutter is `ScreenPadding` (20). If no
  step fits, add a named step to `Spacing` in
  `packages/theme/src/tokens.ts`. Don't inline a number.
- **Radii by role** (`Radii`): `sm` 10 small controls, `md` 14 buttons,
  inputs and rows, `lg` 20 inset panels and icon tiles, `xl` 24 cards,
  `pill` chips and avatars. Never inline a radius.
- **Touch targets are at least 44×44** (`HitTarget`), through size or
  `hitSlop`.
- **Use the shared primitives first.** All are exported from
  `@coachos/theme` and re-exported by `src/components/ui/*`:
  - Surfaces: `Card`, `InsetPanel`, `Row`, `ListRow`, `Section`,
    `SectionHeader`, `FieldRow`
  - Text and views: `ThemedText`, `ThemedView`
  - Controls: `Button`, `IconButton`, `Checkbox`, `Toggle`,
    `SegmentedControl`, `Select`, `TextField`, `PasswordInput`
  - Chips and badges: `Chip`, `Pill`, `CountBadge`, `NumberBadge`,
    `Avatar`, `IconTile`
  - Feedback: `Callout`, `InlineNotice`, `ProgressBar`
  - Layout: `Screen`, `KeyboardForm`, `PhoneColumn`, `useDesktopLayout`
  - Other: `PhotoViewer`, `AppearanceSection`

  Never build a local card, button, chip, input or modal. If a primitive
  lacks something, extend it in the theme package, which changes both apps
  deliberately.
- **Typefaces are the landing page's.** DM Sans for text and Manrope for
  headings, referenced only through `Fonts` (`sans`, `sansMedium`,
  `sansSemibold`, `sansBold`, `display`, `displaySemibold`). Never write a
  font-family string or use a system font. `Fonts.mono` is for the dev
  build badge only.
- **Weight comes from the family, never `fontWeight`.** Use
  `Fonts.sansSemibold`, not `fontWeight: '600'`. A numeric weight on a
  runtime-loaded family gets a synthesised bold on some platforms.
  `fontWeight` must not appear in either app.
- **Use a `ThemedText` type, not a bespoke text style:** `display` 28
  (screen titles), `subtitle` 20 (section titles), `heading` 17 (card
  titles), `default` 15, `small`, `smallBold`, `label`, `meta`, `chip`,
  `numeric`, `link`, `linkPrimary` (also `title` and `code`). Each pairs a
  size with its family and default colour. A local text style may set only
  layout (`marginTop`, `textAlign`, `flex`).
- Component styles go in one `StyleSheet.create({...})` at the bottom of the
  file. No inline style objects, except to merge in a theme colour or the
  caller's `style` prop.

## 9. Visual language

The apps look like the landing page: a warm off-white page, white cards,
deep forest green, and sage and terracotta accents. Light is the primary
look. Dark is a warm version of the same palette. Users switch Dark mode
on or off in Profile.

- **Cards on a warm page.** An outer `Card` is white, radius 24, with a 1px
  border and a very soft shadow in light mode only. Dark mode uses the
  border alone. Rows inside a card sit in an `InsetPanel` (the cream tray,
  radius 20) as white `Row`s, radius 14, 8 apart.
- **Primary is for actions and selection.** Forest (sage in dark) fills
  primary buttons, checked boxes, the selected segment and the active tab
  label. Never use it for decoration.
- **Hues carry meaning.** Sage and green mean workout and coaches.
  Terracotta means diet and clients. Chips, avatars, icon tiles and chart
  series follow this. Status uses the `success`, `warning`, `partial` and
  `danger` tones.
- **Hierarchy through type, not colour.** Headings are Manrope in
  `textHeading`. Body copy is `textSecondary`. Hints and units are
  `textMuted`. No all-caps eyebrows: use a `Chip` or a muted label.
- **Give it room.** Prefer the next `Spacing` step up for card padding and
  for the gap between a section heading and its content.
- Every screen must work at 320pt width and in both themes. Check both
  before calling UI work done.

## 10. Desktop layout (coach app only)

On web at ≥ 960px (`DesktopBreakpoint`), `useDesktopLayout()` is true and
always false on native. The coach app then swaps tabs for a sidebar
(`SidebarWidth`, in `components/app-tabs.web.tsx`) and widens content
(`WideContentWidth`, via the theme's `Screen`). Screens that stay
phone-shaped use `PhoneColumn`. When
you add a coach screen, check it at desktop width too. The client app has
no desktop layout. Keep it phone-shaped on every platform.

## 11. Copy

- Write for the person, not the developer: plain words, sentence case, no
  jargon or codes.
- Coach-facing copy says "client", and client-facing copy says "coach". The
  product is "CoachFolio".
- No advice of the app's own: never suggest calories, weights, reps or
  health guidance. Show only what the coach entered.
- Never mention a price, "free", or anything unbuilt.
- Error copy lives in `src/lib/api-errors.ts` or next to the screen. It
  tells the person what to do next.

## 12. Checks

Run from the repo root, for each app you touched (both, if you touched
`packages/theme` or a copied helper):

```bash
# Typecheck needs Expo's generated types (expo-env.d.ts, .expo/types/router.d.ts),
# which only the dev server writes. Generate them once:
cd mobile/<app> && CI=1 pnpm exec expo start --offline --port 8081   # wait until .expo/types/router.d.ts exists, then stop it
cd ../..
pnpm --filter <app> typecheck
pnpm --filter <app> test        # vitest: src/**/*.test.ts, pure helpers only
pnpm --filter <app> build:web   # what Render deploys; catches native-only imports
pnpm --filter <app> lint        # expo lint (not in CI; run it anyway)
```

- Tests cover pure logic in `src/lib/` and run in Node: no React, no
  native modules, no DOM. New logic that formats, computes or decides goes
  in a `src/lib/` module with a `*.test.ts` beside it, not inside a
  component.
- Don't add React Native testing libraries or snapshot tests unless asked.

## 13. Native builds and configuration

- `app.json` holds static config. `app.config.ts` adds what depends on
  build-time variables (the Google iOS URL scheme, `google-services.json`).
  The identity fields (`android.package`, `ios.bundleIdentifier`, `slug`,
  `scheme`, `extra.eas.projectId`) NEVER change (root §4.2).
- `eas.json` profiles: `preview` (internal APK), `production` (store AAB).
  `development` is unusable, because `expo-dev-client` isn't installed. Any
  change that adds or upgrades a native module, a config plugin, a
  permission or an `app.json` native field needs a new EAS build to reach a
  phone, so say so in the PR. Pure JS changes reach the web build on merge
  and phones only with the next build.
- In Expo Go, native Google sign-in is unavailable and the button explains
  why. Don't "fix" that by removing the native module.
- Environment: only `EXPO_PUBLIC_*` variables reach the app, and they are
  **public** in the bundle. NEVER put a secret in one. Build values live in
  each `eas.json` profile's `env`. Local values go in `.env` (copied from
  `.env.example`, never committed). A new variable goes in `.env.example`,
  both `eas.json` profiles, and the PR's manual steps. One only the web
  build reads (`EXPO_PUBLIC_APPLE_SERVICE_ID`) goes in
  `docs/web-apps-deploy.md` instead of `eas.json`.
- Permissions: declare only what a feature uses, with a specific purpose
  string in the plugin config in `app.json`. Store review rejects vague or
  unused permissions. Neither app asks for the camera or microphone. Photos
  come from the library (`cameraPermission: false`). Adding the camera is
  a deliberate change with its own purpose string.
- Icons and splash are generated by `scripts/build-icons.mjs`, which draws the
  logo and also writes `docs/brand/*.svg`. Edit the script and rerun it.
  Never hand-edit those SVGs or the PNGs in `assets/images/`. The splash
  colour is in three places that must match: the script, `app.json` and
  `SplashBackground`.

## 14. Before you open the PR

- [ ] typecheck, test and build:web pass for each touched app (both apps
      for theme or copied-helper changes).
- [ ] Copied helpers in `src/lib/` still match (§3), and both AGENTS.md
      copies match.
- [ ] No hex colour, raw spacing or radius number, `fontWeight`,
      `accessibilityState`, `Alert.alert` outside a `.web`-paired file, or
      `canOpenURL` gate.
- [ ] Works on web (no native-only import without a `.web` variant) and in
      both themes. **Coach app:** checked at desktop width.
- [ ] Every new API call is a typed function in `api.ts`, its failure
      statuses have copy in `api-errors.ts`, and older app builds keep
      working against the new backend.
- [ ] The PR says whether a new EAS build is needed.