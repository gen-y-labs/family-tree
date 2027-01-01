# Decisions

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
