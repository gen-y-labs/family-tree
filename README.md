# Family tree

A private, invite-only web app where relatives view and edit one family tree.

## Run it locally

Use Node 24.

```sh
npm ci
cp .env.example .env.local
npm run dev
```

Sign-in links and saves need the fake GitHub and Resend, in another terminal: `node e2e/fake-services.ts`.

## Checks

| What | Command |
|---|---|
| Tests | `npm test` |
| Lint and type check | `npm run lint` |
| Build | `npm run build` |
| Audit | `npm audit --audit-level=high` |

The browser tests need Playwright's browsers once: `npx playwright install chromium webkit`. `npm run build` needs `COMMIT_SHA`, which `.env.local` sets.

## Setup and releases

See [the design doc](docs/design/family-tree-v1.md): "Owner setup, once" and "Releasing code". Vercel's Git connection deploys every push to `main`, code and data, so only merge what you have reviewed.
