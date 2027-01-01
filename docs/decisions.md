# Decisions

## 2027-01-01 · Deploy with Vercel's Git connection (family-tree-v1)
Decision: Vercel's Git integration deploys every push to `main`. `next.config.ts` falls back to `VERCEL_GIT_COMMIT_SHA`, and the GitHub Actions deploy workflow runs only by hand.
Why: The owner set up Vercel auto-deploy and prefers it to the workflow and manual `CODE_SHA` releases.
Rejected: Keep the workflow with owner-approved `CODE_SHA`, which stops code pushed with a stolen app token from going live, and does not depend on relatives having Vercel access for their saves to redeploy.
Link: docs/design/family-tree-v1.md (Summary, Risks)

## 2027-01-01 · Fix QA try 2 findings before release (family-tree-v1)
Decision: Fix F14 (lines overlap when a couple spans two generations) and F16 (browser save request has no time limit) before the docs and ship steps, even though QA try 2 passed.
Why: A wrong parent on screen matters in a family tree, and a stalled save could lock the panel.
Rejected: Fix only F16 and carry F14. Accept as is and carry both.
Link: .work/family-tree-v1/qa.md (local), QA try 2

## 2026-12-31 · Approve family-tree-v1 design with two additions
Decision: The design is approved. "Sign out" is added to the first release (spec criterion 29), and sign-in emails come from a domain the owner buys when setting up Vercel.
Why: Sessions last 30 days and relatives may use shared computers. Resend needs a verified domain, and the owner prefers a real domain over a send-only Gmail account.
Rejected: No sign-out button. A separate Gmail account with nodemailer for sign-in emails.
Link: docs/design/family-tree-v1.md

## 2026-12-31 · First release scope for the family tree (family-tree-v1)
Decision: Build a private, invite-only web tree for one family of about 50 relatives, as a Next.js app on Vercel with the tree and invite list in two JSON files in this repo. Sign-in with Google and one-time email links; a few in-app admins manage invites.
Why: The owner wants the interactive tree first, private to the family, with several relatives editing, and chose a data-file approach over a database.
Rejected: A managed backend with a database (Supabase). Customizing open-source genealogy software (Gramps Web, webtrees). Sign in with Apple and Facebook, moved to a later release.
Link: .work/family-tree-v1/spec.md (local), docs/design/family-tree-v1.md
