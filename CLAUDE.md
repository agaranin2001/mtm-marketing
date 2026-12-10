# CLAUDE.md — mtm-marketing

Monetiseur's public marketing site (`monetiseur.pro`): a React/Vite SPA (landing page + Knowledge Hub launcher) with a VitePress docs site mounted at `/docs`. Two separate apps in one repo, served together in production by a single Express server.

> Sibling repos: `monetiseur-web` (the authenticated product app) and `monetiseur` (Java backend). This repo is the public-facing marketing/docs site only — no auth. The one server endpoint is the athlete form's voice fill (`server/voice-fill.js`, OpenAI API, needs `OPENAI_API_KEY`); form submissions go to a Google Apps Script (`integrations/athlete-form/`).

## Requirements

Node isn't on the default PATH — prepend it first:
```bash
export PATH="/Users/alekseigaranin/Documents/Talent Management Module/tmp/node/current/bin:$PATH"
```

## Setup & commands

```bash
npm install          # installs root deps + docs deps (postinstall runs `npm --prefix docs install`)
npm run dev           # Vite dev server for the React site (port 5173 by default)
npm run dev:hub       # VitePress dev server for the docs, own port 5174 (strictPort)
npm run build         # vite build (SPA) + vitepress build (docs) -> dist/ and dist/docs/
npm run start         # node server.js — serves the production build
npm run typecheck     # tsc --noEmit
```

Run `dev` and `dev:hub` **together** during local dev — the Vite dev server proxies `/docs` requests to `localhost:5174` (see `vite.config.ts`), so the React app's links to `/docs/guide/...` only resolve if the VitePress server is also running.

## Architecture

### React site (`src/`)
- **`src/routes/`** — TanStack Router pages: `index.tsx` (landing page), `overview.tsx`, `knowledge-hub.tsx` (links out to `/docs`), `__root.tsx` (root layout).
- **`src/components/`** — `LanguageModal.tsx`, `MonetiseurWordmark.tsx`, `MobileNavOverlay.tsx`.
- **`src/lib/`** — `assets.ts` (image path constants, e.g. `IMAGES.customers.*`), `branding.ts`, `countries.ts`, `i18n.ts` (i18next setup; flattens `locales/en/common.json` as the fallback catalog, tracks RTL locales, sets `<html lang/dir>`).
- **`src/locales/en/common.json`** — translation strings.
- Path alias `@/*` → `src/*` (see `vite.config.ts` / `tsconfig.app.json`).
- Styling: Tailwind CSS 4 via `@tailwindcss/vite`.

Customer/testimonial marquees (landing page and `overview.tsx`) are driven by a `GALLERY_IMAGES` array of `{ src, label, countryCode }` — **duplicated in both `src/routes/index.tsx` and `src/routes/overview.tsx`**. When adding/removing a person from one marquee, check whether the other should change too.

### Docs site (`docs/`) — VitePress, mounted at `/docs`
- **`docs/.vitepress/config.mts`** — `base: '/docs/'`, `outDir: '../dist/docs'` (build lands inside the SPA's `dist/` so one server can serve both), `cleanUrls: true`, own dev port `5174`.
- **`docs/.vitepress/theme/`** — fully custom theme (no default VitePress nav/sidebar). `Layout.vue`, `style.css`, `index.ts`, plus `components/`, `utils/`, `i18n/`, `data/`.
- **`docs/.vitepress/theme/data/guides.ts`** — **the single source of truth for all Knowledge Hub guide content**: `GUIDES` record keyed by guide id (e.g. `training-plans-management`), each with `sections[].lessons[]`. Each `Lesson` has `id`, `title`, `duration`, `type`, optional `videoUrl`, optional `steps[]` (written walkthrough).
  - `PLACEHOLDER_VIDEO_URL` (a rickroll, `dQw4w9WgXcQ`) is the **fallback used whenever a lesson has no `videoUrl` set** — a lesson missing its real video silently shows the placeholder instead of erroring. When adding a lesson, always set `videoUrl` or expect the placeholder.
- **`docs/guide/[id].md`** + **`[id].paths.js`** — dynamic route for a guide's course overview page.
- **`docs/guide/[id]/[lesson].md`** + **`[lesson].paths.js`** — dynamic route for a single lesson page; `paths.js` calls `flattenLessons(guide)` from `guides.ts` to enumerate every `{id, lesson}` pair at build time.
- **`docs/public/`** — static images (`knowledgehub/`, `features/`, `people/`) and fonts.

### Production serving (`server.js`)
Minimal Express static server for the built output:
- Serves `dist/` (React SPA) and `dist/docs/` (VitePress) from one process/port.
- Custom middleware runs *before* `express.static` to resolve extensionless VitePress `cleanUrls` requests (e.g. `/docs/guide/foo` → `foo.html`) — this must stay ahead of static serving or a same-named lessons directory shadows the guide page with a 301.
- Falls back to `dist/index.html` for any unmatched route (SPA deep-link support for TanStack Router, e.g. `/knowledge-hub`).

## Conventions

- TypeScript, ESLint. `npm run typecheck` before considering a change done.
- Image references go through `IMAGES` in `src/lib/assets.ts`, not raw string paths, in the React app.
- Labels for real people (athlete/coach names in marquees, guide content) are proper nouns — not translated.

## Gotchas

- Two independent `package.json`/`node_modules` (root and `docs/`) — `npm install` at root triggers `postinstall` to install `docs/` too; don't forget `docs/` when checking for a missing dependency.
- Ports are hardcoded and `strictPort`-enforced for the docs dev server (5174) — if that port is busy the VitePress dev server fails outright rather than picking another.
- A guide lesson with a missing `videoUrl` doesn't fail the build — it silently renders the `PLACEHOLDER_VIDEO_URL` rickroll in production. Grep `guides.ts` for lessons without `videoUrl` before shipping a new guide.
