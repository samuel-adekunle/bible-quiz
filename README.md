# Bible Trivia

Real-time multiplayer Bible Trivia game powered by React 19, Vite, strict TypeScript, Firebase Realtime Database, and Cloudflare Workers Static Assets.

Live demo: [biblequiz.samuel-adekunle.software](https://biblequiz.samuel-adekunle.software)

## Configuration

1. Copy `.env.example` to `.env.local` and supply your Firebase web app config (`VITE_FIREBASE_*`).
2. In the Firebase Console for your project, enable **Authentication -> Sign-in method -> Anonymous** and add your production domain (plus `localhost`) under **Authentication -> Settings -> Authorized domains**.
3. Optionally set `VITE_FONT_CSS_URL` to an `https://` stylesheet URL to load custom web fonts (`Outfit` and `Inter`); otherwise the app falls back to system fonts.
4. Copy `wrangler.example.jsonc` to `wrangler.jsonc` to deploy static assets to your Cloudflare account (`wrangler.jsonc` and `.env.local` are gitignored).

## Development

```bash
bun install
bun run dev
```

## Verification

```bash
bun run typecheck
bun test
bun run build
```

## Production Build & Deployment

```bash
bun run deploy
```

Builds `./dist` with Vite and deploys static assets to Cloudflare Workers via your local `wrangler.jsonc`.
