# Private family tree, first release

Card: none · Status: Approved · Copies: none

## Summary
A private web app where about 50 relatives view and edit one family tree. The tree and the invite list are two JSON files in this repo. Each save is a git commit, and each commit redeploys the site on Vercel. There is no database.

**One finding changes the setup.** Vercel's built-in Git connection will not work here. [Vercel's docs](https://vercel.com/docs/git#deploying-private-git-repositories) say a commit in a private repo deploys only if its author has access to the Vercel project, and our commits are authored by relatives. On the free Hobby plan, Vercel also cannot deploy from a private repo owned by a GitHub organization, which this one is. So a small GitHub Actions workflow deploys each commit instead.

**Deploys changed after release (2027-01-01).** The owner connected the repo to Vercel's Git integration, so every push to `main` now deploys, code included, and the workflow below runs only by hand. `next.config.ts` takes the SHA from Vercel's `VERCEL_GIT_COMMIT_SHA` when `COMMIT_SHA` is not set. This gives up the `CODE_SHA` protection described below; see Risks. The sections below describe the workflow as it still stands for a manual deploy.

**Only the owner puts code live.** Each deploy takes the two data files from the newest commit, and the code from a commit the owner has approved. The app's GitHub token can still push code to `main`, and its commits look like the owner's. So before each release the owner reads every code change since the last release. Code pushed with a stolen token goes live only if the owner misses it in that diff.

## How it works

### Stack
| Choice | Why |
|---|---|
| Next.js 16, React 19, TypeScript 6 | Pages, server functions, and a check in front of every request in one project. TypeScript stays on 6.0.x because `eslint-config-next` 16.5.3 does not accept 7. |
| `next-auth` 4.24 | Handles Google sign-in and signed session cookies with no database. Version 5 is still beta. |
| `@dagrejs/dagre` | Works out where each person goes. Took 12 to 22 ms for a generated 300-person tree on the development Mac. |
| `@xyflow/react` (React Flow) | Drag, pinch, zoom, and "centre on this person". Can draw only what is on screen. |
| `zod` | One set of data checks, used in the browser and on the server. |
| Resend, called with `fetch` | Sends sign-in emails. The free plan allows 100 a day. Needs a domain the owner controls. |
| Vitest and Playwright | Unit tests and browser tests. |
| ESLint 9.39.5 | Not 10, because the React, import, and accessibility plugins inside `eslint-config-next` do not accept it. |

The email-link token is signed with HMAC-SHA256 from `node:crypto`, so it needs no extra package. `next-auth` itself uses `jose` for session cookies. `jose` has one npm maintainer, which breaks the usual rule for security packages. That risk comes with `next-auth` and is accepted with it.

Use Node 24. Vitest 5 does not support Node 25, which is on the owner's machine now. `package.json` sets `"type": "module"`, so Playwright and `node e2e/fake-services.ts` can load the TypeScript test helpers.

### Request check: `proxy.ts`
`proxy.ts` is Next.js 16's name for middleware. It runs on every request except `/_next/static/*` and the favicon, in this order:

1. **Host.** If the request's `Host` is not the host in `NEXTAUTH_URL`, redirect to the real site. Vercel keeps old deployments reachable at their own URLs, with the old invite list and old tree inside. Without this step, a removed relative could sign in there. The redirect copies `request.nextUrl` and sets only its protocol, host, and port from `NEXTAUTH_URL`. It never joins the path onto a base URL, because a path starting with `//` would then replace the host and send the visitor to another site.
2. **Open paths.** Let through `/signin`, `/signin/link`, `/api/auth/*`, and `/api/signin-link`.
3. **Session.** Read the email from the session cookie. The cookie holds no role.
4. **Invite list.** Look the email up with `findRelative(email)` in `lib/invites.ts`, which uses the list built into this deployment. If it is missing, pages redirect to `/signin` and API calls get 401.

A removed relative's cookie may still be valid, but step 4 refuses it on the first request after the redeploy.

**Pages check again.** `proxy.ts` is not the only guard, because a proxy bug or a wrong matcher would otherwise serve the whole tree. `requireRelative()` in `lib/auth.ts` reads the session with `getServerSession()`, looks the email up with `findRelative()`, and redirects to `/signin` if either fails. `app/page.tsx` and `app/admin/page.tsx` call it before they read any family data. Reading the session also makes both pages dynamic, so Next.js never prerenders them into build output.

**Admin page.** After `requireRelative()`, `app/admin/page.tsx` calls `notFound()` unless the caller's role is `admin`. It reads `data/invites.json` only after that check, so a member never receives invite data. `/admin` gives a member a 404. `/admin?_rsc=1` can answer 200, because Next.js sends the 404 inside the payload.

Family data must never reach a public file:
- `data/` is outside `public/`, so no data file URL exists. `/data/tree.json` shows the sign-in screen, or a 404 when signed in.
- `app/page.tsx` reads the tree on the server and passes it to the browser inside the checked page, sent with `Cache-Control: private, no-store`.
- `lib/data.ts` and `lib/invites.ts` import `server-only`, so the build fails if browser code imports them.

### Sign-in
**Google.** The `signIn` callback in `lib/auth.ts` requires `email_verified` from Google and an email on the invite list. Emails are trimmed and lowercased before comparing. next-auth's error page is set to `/signin`, so a refused person sees: "This email is not on the family list. Try another account, or ask a family admin to add it."

**Email link.**
1. `POST /api/signin-link` always gives the same reply: "If that email is invited, a link is on its way." The lookup and the sending happen after the reply, using Next.js `after()`, so timing gives nothing away.
2. The link holds a token: email, random ID, and a 15-minute expiry, signed with HMAC-SHA256 using `SIGNIN_LINK_SECRET`. The signature is checked with `timingSafeEqual`.
3. The link opens `/signin/link`, which shows a "Sign in" button. Only pressing it uses the token. Mail scanners that open links therefore do not use them up.
4. The button calls a `next-auth` credentials provider. It checks the signature, the expiry, and the invite list, then calls `claimLinkOnce()`.

**How single use is enforced.** `claimLinkOnce()` in `lib/signin-link.ts` asks GitHub to create a git ref (a named pointer) in this repo: `refs/signin-used/<expiry>-<token ID>`. A ref name can exist only once. The first request gets 201 and signs in. Any later or simultaneous request gets 422 and is refused. Any reply other than 201, including a timeout, also refuses.

The ref points at `COMMIT_SHA`, the commit this deployment was built from. GitHub refuses a ref that points at a commit it does not have, so the value must be real. The workflow passes it with `--build-env`, and `next.config.ts` copies it into the server code through its `env` setting, because a build-only value is gone when the sign-in route runs. The build stops if `COMMIT_SHA` is missing or is not a 40-character SHA.

Used refs are not deleted. A few hundred a year cost nothing, and `git fetch` skips them by default. The expiry in the name lets a later chore prune them if needed. These refs are not branches, so they start no deploy.

### Saving: `PUT /api/save`
The body is `{ file: "tree" | "invites", baseSha, data }`, where `data` is the whole new file.

1. **Two files only.** `file` is looked up in a fixed map to `data/tree.json` or `data/invites.json`. Anything else gets 400, and so does a missing or malformed `baseSha`. The caller never sends a path.
2. **Who.** Read the invite list live from GitHub and look the caller up. A removed or demoted person is therefore blocked from saving before the redeploy finishes. `file: "invites"` needs the admin role, or 403.
3. **Valid data.** `validateTree()` or `validateInvites()` runs on the server. Failures get 422 with a plain message.
4. **Commit.** Write the file as `JSON.stringify(data, null, 2)` plus a final newline. Call GitHub's "create or update file contents" endpoint on `main` with `sha: baseSha`. The author is the relative's name and sign-in email. The committer is the token's owner.
5. **Stale check.** `baseSha` is the git fingerprint (blob SHA) of the file the editor loaded. GitHub answers 409 if the file has changed since. The server then reads the live file:
   - Fingerprint still equals `baseSha`: only the other file changed at the same moment. Retry, up to 3 times.
   - Fingerprint differs: return 409 with the latest data and its `baseSha`.

**Where `baseSha` comes from.** Vercel has no `.git` folder, so `lib/data.ts` reads the raw bytes of each data file and computes the git blob hash itself: SHA-1 of `"blob <byte length>\0"` followed by the bytes. It never hashes re-formatted JSON, because any byte difference gives a different hash. `next.config.ts` bundles both data files with the server. That setting does not reach `proxy.ts`, so `lib/data.ts` reads the fixed path `data/` when `DATA_DIR` is unset, which lets the build trace the files into every server bundle. `app/page.tsx` passes the tree's `baseSha` to the browser, and `app/admin/page.tsx` passes the invite list's the same way.

On success the reply holds the new `baseSha`, taken from GitHub's reply. The browser keeps the new data and shows it at once.

`lib/github.ts` is the only code that uses `GITHUB_TOKEN`. It never logs request headers or the token.

**Cycles.** `validateTree()` walks the parent links and refuses any loop, including a person as their own parent. The browser runs the same function first for a quick message.

### Redeploy: `.github/workflows/deploy.yml`
- Runs by hand (`workflow_dispatch`) only. Vercel's Git connection deploys each push to `main`.
- **Code and data come from different commits.** The code comes from the commit named in the repo variable `CODE_SHA`. Only `data/tree.json` and `data/invites.json` come from the commit that started the run.
- **Why.** `GITHUB_TOKEN` can write any file on `main`. If each push deployed its own code, whoever stole the token could ship code that reads `NEXTAUTH_SECRET` and forge a session for any email. The token gets only the Contents permission, so it cannot change repo variables or workflow files. Only the owner can choose which code runs, and the owner's diff check in "Releasing code" is what keeps token-pushed code out. Two other options were weaker. Making the app commit to a separate `data` branch depends on protecting `main` from the token, and protected branches on a private organization repo need a paid GitHub plan. Refusing to deploy a token push that changes code still leaves that code on `main`, where the owner's next push would deploy it.
- **Steps.** First, fail unless `CODE_SHA` is exactly 40 lowercase hex characters (`^[0-9a-f]{40}$`). Checkout would look up a shorter value as a branch or tag name, and the token can create both. Check out `CODE_SHA`. Fetch the run's commit with `git fetch --depth=1 origin "$RUN_SHA"`, because checkout fetches only `CODE_SHA`. Fail unless `git ls-tree "$RUN_SHA" -- data/tree.json data/invites.json` shows exactly two entries, both mode `100644` and type `blob`. Without this, a token commit could put a symlink at either path, and the server would read whatever file it points to. Copy the two data files from it with `git checkout "$RUN_SHA" -- data/tree.json data/invites.json`. Remove the `.git` folder. Run a pinned Vercel CLI: `vercel deploy --prod --build-env COMMIT_SHA="$RUN_SHA"`.
- Removing `.git` means no relative is attached to the deploy as its author. The deploy runs as the owner of `VERCEL_TOKEN`.
- One deploy runs at a time. GitHub keeps only the newest waiting run, so an older commit cannot replace a newer one, and a burst of saves shares deploys.
- **Locked down.** Every `uses:` is pinned to a full commit SHA. `permissions: contents: read` is set at the top. `VERCEL_TOKEN`, `VERCEL_ORG_ID`, and `VERCEL_PROJECT_ID` are `env` on the deploy step only. The only values that reach `run:` lines are `github.sha` and `vars.CODE_SHA`, and they arrive through `env`. Commit messages and author names, which relatives control, never appear in the workflow.

**Releasing code.** A code change goes live only when the owner approves it. Git cannot tell the owner's commits from the token's, so the owner checks what will deploy, not who wrote it:
1. Merge the code into `main` as usual.
2. Run `git checkout main && git pull`, then `git rev-parse HEAD`. This prints the new full SHA.
3. Run `git diff --text <old SHA> <new SHA> -- . ':(exclude)data/tree.json' ':(exclude)data/invites.json'` and read all of it. It leaves out only the two data files, because the deploy ships every other file, including anything else under `data/`. `--text` shows the content of files that `.gitattributes` marks as binary. The old SHA comes from `gh variable get CODE_SHA`. Go on only if every line is a change you meant to ship. If anything is unexpected, stop and replace the app's GitHub token.
4. Run `gh variable set CODE_SHA --body <new SHA>`.
5. Run `gh workflow run deploy.yml`.

### Tree view
- **Layout.** `lib/layout.ts` puts each connected group of partners in one box. Most boxes hold one couple. A person with more than one partner has them on alternating sides, moving outward in the order the links were added: first on the right, second on the left, third further right. For a chain (A with B, B with C), people sit in chain order, so each couple is side by side. Dagre then places boxes by generation, with an edge from each parent's box to the child's box. A child's line starts at the midpoint between its two parents only when their cards sit next to each other in the same box. In every other case, one line runs from each parent's card to the child. This covers a third partner, who never sits next to the person, and two parents in different boxes, for example with no partner link. So a line never starts from the card of someone who is not the child's parent, and half-siblings hang from the right parents.
- **Lines kept apart.** A parent set is the parent or couple a line starts from. A line runs down, along a level bar, and down into the child.
  - In each gap between rows, bars of different parent sets that would touch or overlap sit at different heights.
  - If a child's line would run down another parent set's drop, it enters the child 16 px toward its own parents, or to the right when the child sits straight under them.
  - When the parents are more than one row above the child, the line runs along a bar under the parents, then down through a gap clear of every card and of other such lines, then along its bar above the child.
- **Opening view.** Readable zoom, centred on the top generation. A 300-person tree can be about 30,000 px wide, so fitting it all on a phone would be unreadable.
- **Empty tree.** The screen says "No one here yet. Add the first person." with an "Add person" button.
- **Toolbar.** Always visible: search, "Add person" (a new person with no links), "+", "-", and "Back to top", which returns to the opening view. After "Add person" saves, the view leaves focus and centres on the new person. Admins also see an "Invite list" link. On narrow screens, search and "Add person" sit in a top bar, "+", "-", and "Back to top" sit in a floating group at a bottom corner, and "Invite list" and "Sign out" move into a "Menu" button in the top bar. The menu closes on Escape or a tap outside it. Both leave room for the phone's safe area. Zoom stops at limits set so a few generations fit on a phone screen at the closest zoom-out, and names stay readable at the opening zoom.
- **Search.** Matches part of a name, ignoring case and accents. Each result shows the birth year, so people with the same name can be told apart. With no match: "No one found. Check the spelling." If the picked person is hidden by focus or a collapsed branch, the view leaves focus or opens the branch first, then centres on them.
- **Focus.** Shows the selected person's ancestors and descendants. Each person with children has a button to collapse or expand their branch, and the pressed card stays in place on screen. Choosing "Focus" closes the panel, so a phone shows the focused view. While focused, a bar says "Showing Ada Example's family" with a "Show everyone" button.
- **Details panel.** Shows all fields, with parents, partners, and children as links. An empty date and place says "Not recorded", and an empty list says "None recorded." The buttons are "Edit", "Focus", "Add parent", "Add partner", "Add child", "Delete", and "Remove link" next to each relative. Each change is one save.

### Editing
- **Panel and forms on a phone.** On narrow screens the details panel and forms open as a full-screen sheet with a visible Close button, their own scroll, and padding for the phone's safe area. On wide screens they open as a side panel. Opening one adds a browser history entry, so Back or the iPhone back swipe closes it instead of leaving the app. Closing a form with unsaved changes, or opening another person or "Add person" over it, asks "Discard your changes?" with "Discard" and "Keep editing". Each time a form opens it starts fresh.
- **Adding relatives.** The panel offers "Add parent", "Add partner", and "Add child". Each asks whether it is "Someone already in the tree" (a search box labelled "Find them by name", then "Save" or "Pick someone else") or "A new person" (the person form). A new person and the link are saved together in one save. Before saving, the panel says the link in words, for example "Ada Example is the parent of Ben Example".
- **Dates.** Each date is three fields: Year (number keypad), Month (an optional list of month names), and Day (optional). The empty month choice reads "No month". Errors show next to the field, for example "Pick a month before adding a day." When Save fails a field check, focus moves to the first wrong field. The form turns the fields into the stored `YYYY`, `YYYY-MM`, or `YYYY-MM-DD` text.
- **Delete and unlink ask first.** Delete: "Delete Ada Example? This also removes 3 links. This cannot be undone in the app." with "Delete" and "Cancel". With one link it says "1 link", and with none the middle sentence is left out. Unlink: "Remove the link: Ada Example is the parent of Ben Example?" with "Remove" and "Cancel". In every confirmation "Cancel" (or "Keep editing") takes focus first, and the confirm button uses the danger style.
- **While saving.** The save, delete, and unlink buttons are disabled and show "Saving...". A second tap sends nothing. On success: "Saved. Others will see it in a few minutes." Until the result arrives the panel stays as it is: Close, Escape, Back, Focus, "Add person", opening another person, tapping a relative's name, and Cancel on a changed form do nothing. If Back closes a panel that has a confirmation open, the confirmation closes with it.
- **Messages.** While a panel is open, save messages show inside it, under the Close button. Opening a panel clears the status message. Closing one clears the error and "Load latest".
- **Stale save.** The message is "Not saved yet. The tree changed since you opened it. Load the latest, then save again. Your typing is kept." The "Load latest" button uses the data in the 409 reply, so there is no wait for the redeploy. An open form then keeps only the fields the editor changed, and fills every other field from the latest data, so a field someone else changed is never written back with its old value. A field counts as changed when it differs from the value the form opened with, and after the merge the latest data becomes that starting point. If both people changed the same field, the form keeps the editor's value and shows the latest one under it, for example "Someone else changed this to: Leeds." If the latest value is empty, the note says "Someone else cleared this." Each date counts as one field: its stored `YYYY`, `YYYY-MM`, or `YYYY-MM-DD` text. So if both people changed a date, the form keeps the editor's whole date and shows the latest one, for example "Someone else changed this to: March 1932." The editor checks and presses Save again. A new person's form keeps everything typed. `mergeLatest()` in `lib/merge.ts` does this for the person form and the admin page. If the person they were editing was deleted, the form says "Ada Example was deleted by someone else. Your changes were not saved." For a delete, link, or unlink, the editor does it again on the latest tree. If the latest tree no longer has the focused person, the view leaves focus. If it no longer has the person in an open details panel, the panel closes. When Living is picked, notes about the death date or place show under "Living or deceased", because those fields are hidden.
- **Other failed saves.** The form always stays open with the typing kept. Offline, or a server or GitHub error: "Could not save. Check your connection and press Save again." A 401 because the session ended: "You are signed out. Sign in in a new tab, then press Save again."
- **No answer.** The browser stops waiting after 25 seconds and shows the "Could not save" message. A save that commits makes two GitHub calls of up to 10 seconds each, so the limit is longer than both.
- **Retrying an add.** The save may have committed even though the browser gave up. An add form keeps the new person's ID until it is closed. Save then reports a stale tree, and after "Load latest" the next Save edits that person. For "Add parent", "Add partner", or "Add child", it adds the link only if it is missing.

The admin page uses the same saving, stale, and error states, with these differences:
- Each save adds, changes, or removes one relative. Name, role, and the email list each count as one field.
- The stale message is "Not saved yet. The invite list changed since you opened it. Load the latest, then save again. Your typing is kept."
- After "Load latest", the relative being edited is matched to the latest entry that holds any of the emails that relative had when the form opened, then merged field by field as above. A form adding a new relative is not matched and keeps everything typed, as the person form does. If no entry matches, or more than one does: "Ada Example was changed or removed by someone else. Your changes were not saved. Check the list before adding them again."

### Admin page
- Reached from the admin-only "Invite list" link in the toolbar. It has a "Back to tree" link. "Add relative" and each row's "Edit" open a form below the list, with "Add another email", "Save", and "Cancel".
- On phones each relative is a card, stacked one above another. On wide screens it is a table.
- Removing a relative asks "Remove Ada Example from the family list? They will lose access after the site updates." Changing your own role to member asks "Make yourself a member? You will lose access to this page." with "Make me a member" and "Cancel".

### Sign-in screens
- The "Send link" button is disabled and shows "Sending..." while the request runs.
- On `/signin/link`, the "Sign in" button is disabled after the first press and shows "Signing in...". After "Could not sign you in. Try again, or use Google.", it is enabled again and shows "Sign in".
- If the link request fails: "Could not send the link. Try again." With no connection: "Could not send the link. Check your connection and try again."
- When the firewall limit answers 429: "Too many tries. Wait a minute."
- On `/signin/link`, an expired or used link (including a 422 from GitHub) shows "This link no longer works. Ask for a new one." An email that is not on the list shows "This email is not on the family list. Ask a family admin to add it." Any other failure shows "Could not sign you in. Try again, or use Google."
- Under the Google button: "If Google sign-in fails, open this page in Safari or Chrome, or use the email link." Google refuses sign-in inside many chat and mail apps' built-in browsers.
- "Sign out" sits in the toolbar on desktop and in the menu on phones. It calls `next-auth`'s `signOut()`, which clears the session cookie on that browser, then shows `/signin`.

### Accessibility and phones
- Each person in a box is their own button, labelled with their name and years, for example "Ada Example, 1932 to 2001". At the opening zoom each is at least 44 by 44 px on screen.
- Collapse buttons are the same size and say what they do, for example "Hide Ada Example's descendants".
- Every other tappable control and list row is at least 44 by 44 px too, including toolbar buttons, Close, "Show everyone", search results, and the relative links in the panel.
- Status messages, such as "Saving...", "Saved", and "No one found", are in a `role="status"` region, so screen readers announce them. On the tree page, save messages are announced by one visually hidden region that stays on the page, and the visible copy is plain text. Save errors, and the messages that a person or relative is gone, are in a `role="alert"` region. Each field error, and each "Someone else ..." note after "Load latest", is tied to its field with `aria-describedby`. After "Load latest", the status region also says how many fields both people changed, for example "Someone else also changed 2 fields. Check them, then press Save again." With one it says "1 field", and with none it says nothing extra.
- The panel and forms take keyboard focus when they open and each "Add relative" step takes focus too. Escape closes them. Focus then returns to the person's button, or to "Add person" if there is no card on screen. After a delete it goes to a relative of the deleted person, and after a toolbar search pick it goes to the picked card. A closed confirmation returns focus to the button that opened it. On the admin page, Save and Cancel return it to that row's "Edit" or to "Add relative". Tab moves through the toolbar, then the people on screen.
- Text is at least 16 px with a contrast ratio of at least 4.5 to 1. Living or deceased is shown with words or years, not by color alone.
- Inputs are 16 px, so iPhone Safari does not zoom in. Email fields use `type="email"`. The sign-in email field uses `autocomplete="email"`. Invite email fields and the name fields in the person and invite forms use `autocomplete="off"`, because they hold other people's details and the browser would offer the user's own. Name fields also use `autocapitalize="words"`. The year field uses `inputmode="numeric"`. Forms scroll so that Save can be reached with the phone keyboard open.

## Changes
Everything is new.

| Area | File | Purpose |
|---|---|---|
| Access | `proxy.ts`, `lib/auth.ts`, `lib/invites.ts`, `lib/signin-link.ts` | Request check, sign-in, page checks, roles, single-use links |
| Endpoints | `app/api/auth/[...nextauth]/route.ts`, `app/api/signin-link/route.ts`, `app/api/save/route.ts` | See above |
| Pages | `app/page.tsx`, `app/admin/page.tsx`, `app/signin/page.tsx`, `app/signin/link/page.tsx` | Tree, invite list, sign-in, link button |
| UI | `components/TreeView.tsx`, `Toolbar.tsx`, `PersonPanel.tsx`, `PersonForm.tsx`, `DateFields.tsx`, `SearchBox.tsx`, `InviteEditor.tsx`, `ConfirmDialog.tsx` | Browser code |
| Logic | `lib/schema.ts`, `lib/tree.ts`, `lib/layout.ts`, `lib/dates.ts`, `lib/merge.ts` | Checks, edits, focus, layout, date display, stale-save merge (`mergeRelative()` and `relativeFields()` are the admin page's part) |
| Saving from the browser | `lib/save.ts` | The one call to `PUT /api/save`, its time limit, and its messages, used by both pages |
| Repo access | `lib/data.ts`, `lib/github.ts` | Read the built data files and their blob SHAs; the only code that uses the GitHub token |
| Data | `data/tree.json`, `data/invites.json` | Both start empty |
| Test support | `e2e/fixtures/`, `e2e/fake-services.ts`, `e2e/server.ts`, `e2e/test.ts` | Fixture data files, the fake GitHub and Resend, starting a test's own server, and shared fixtures |
| Setup | `.github/workflows/deploy.yml`, `next.config.ts`, `.gitattributes`, `.gitignore`, `.env.example` | `next.config.ts` bundles both data files with the server and copies `COMMIT_SHA` into the server code. `.gitattributes` stops line-ending changes that would alter the SHA. |

**Keeping development away from real data.** One setting, `DATA_DIR` (default `data`), tells `lib/data.ts`, `lib/invites.ts`, and `next.config.ts` where to read the data files. Tests and local development set it to `e2e/fixtures`, so real family data is never copied into fixtures, and fixtures are never written over the real files. `lib/data.ts` and `lib/invites.ts` read `DATA_DIR` when the server runs, not only at build time, so the test setup sets it for `next build` and for each `next start`. `DATA_DIR` changes only where files are read. The save function always commits to `data/tree.json` or `data/invites.json` in the repo. `.env.example` sets `GITHUB_API_URL` and `RESEND_API_URL` to `e2e/fake-services.ts` and says local development never uses a real `GITHUB_TOKEN`, so a local save cannot commit to the real `main`. `.env.example` and the Playwright setup set `COMMIT_SHA` to one fixed 40-character fake SHA, and `e2e/fake-services.ts` treats it as a known commit. So `npm run dev`, `npm run build`, and the email-link tests work on a developer's machine.

`commands` in `.claude/phantom-crew.json`:

| Key | Command | Runs |
|---|---|---|
| `test` | `npm test` | `vitest run && playwright test` |
| `lint` | `npm run lint` | `eslint . && tsc --noEmit` |
| `build` | `npm run build` | `next build` |
| `run` | `npm run dev` | `next dev` |
| `audit` | `npm audit --audit-level=high` | Fails on high or critical. 0 found in the packages above on 2026-12-31. |

## Data and APIs

`data/tree.json`
```json
{
  "people": [
    {
      "id": "p_x1", "givenName": "Ada", "familyName": "Example",
      "birthDate": "1932-03", "birthPlace": "Leeds",
      "deathDate": "2001", "deathPlace": "York", "living": false
    },
    { "id": "p_x2", "givenName": "Ben", "familyName": "Example", "living": true }
  ],
  "parentChild": [{ "parentId": "p_x1", "childId": "p_x2" }],
  "partners": []
}
```
- Required: `id`, `givenName`, `familyName`, `living`. The rest are left out when unknown.
- Dates are text: `YYYY`, `YYYY-MM`, or `YYYY-MM-DD`, and must be real dates. The length says how much is known, so "1932" never turns into 1 January. `1932-03` shows as "March 1932".
- `partners` entries are `{ "a": id, "b": id }`, in either order.
- Refused: unknown fields, links to missing people, duplicate links, self-links, parent loops, and a living person with death details.

`data/invites.json`
```json
{ "relatives": [{ "name": "Ada Example", "role": "admin", "emails": ["ada@example.com"] }] }
```
- `role` is `admin` or `member`. Each relative has at least one email. An email appears only once in the file.
- At least one admin must remain, or the save is refused: "The family needs at least one admin."
- **First admin.** While the list is empty, `lib/invites.ts` treats it as one admin with the email in `FIRST_ADMIN_EMAIL`. The admin page shows that entry, so the first save writes it to the file. After that the setting is ignored.

## Owner setup, once
1. **Vercel.** Create a project without connecting the Git repo. Turn off Skew Protection if the plan has it, because it can send requests to an older deployment.
2. **Google Cloud.** Create an OAuth web client with redirect URL `<site>/api/auth/callback/google`. Publish the consent screen.
3. **Resend.** Verify a domain by adding its DNS records, then create a send-only API key. Leave click tracking and open tracking off for the domain, so sign-in links are not rewritten through Resend's tracking domain.
4. **GitHub token for the app.** Create a fine-grained token for this repo only, with Contents read and write and no other permission. The organization must allow these tokens. If `main` is protected, the token's owner must be allowed to push to it. Note the expiry date.
5. **GitHub Actions secrets and variable.** Add the secrets `VERCEL_TOKEN`, `VERCEL_ORG_ID`, and `VERCEL_PROJECT_ID`. Add the repo variable `CODE_SHA`, set to the full SHA of the first release of the app code, from `git rev-parse HEAD`.
6. **Vercel settings, Production only.** Add `NEXTAUTH_URL`, `NEXTAUTH_SECRET`, `SIGNIN_LINK_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `RESEND_API_KEY`, `EMAIL_FROM`, `GITHUB_TOKEN`, and `FIRST_ADMIN_EMAIL`.
7. **Vercel Firewall.** Limit `/api/signin-link` to 5 requests a minute per IP address. Hobby includes one such rule.
8. **First run.** Run `gh workflow run deploy.yml`, sign in with the owner's Gmail, and add relatives on `/admin`.

## Error cases
| Case | Result |
|---|---|
| GitHub is down or the token expired | Saves fail with "Could not save. Check your connection and press Save again." The form stays open. Email links fail with "Could not sign you in. Try again, or use Google." Google sign-in and viewing still work. |
| Session ended during an edit | The save gets 401 and the form stays open: "You are signed out. Sign in in a new tab, then press Save again." |
| Resend fails | Logged on the server. The visitor sees the usual message, because a different one would reveal who is invited. |
| Link expired or already used | "This link no longer works. Ask for a new one." |
| Too many link requests | The firewall answers 429: "Too many tries. Wait a minute." |
| Deploy fails | The old site, with the old invite list, stays live. The workflow run shows as failed in GitHub Actions. |

## Testing
Unit tests (U) use Vitest. Browser tests (B) use Playwright on a production build made with `DATA_DIR=e2e/fixtures`. A small fake server, `e2e/fake-services.ts`, stands in for GitHub and Resend through the test-only settings `GITHUB_API_URL` and `RESEND_API_URL`. The fake GitHub refuses a ref that points at a commit it does not know, like the real one. The build runs once. Tests that only read share one `next start` server on the default fixtures. A Playwright fixture gives every test that saves, redeploys, or needs other starting data (such as row 14's empty tree, row 24's 300 people, or row 8's empty invite list) its own `next start` server on a free port. That server has its own temporary `DATA_DIR` folder, copied from the fixture files the test names, and its own copy of `e2e/fake-services.ts` on another free port. "Redeploy" in a test means copying the files that test's fake GitHub now holds into a new temporary folder, pointing that test's server at it with `DATA_DIR`, and restarting only that server, with no rebuild. Committed fixtures are never written. Manual checks (M) run on the live site during QA, including on one iPhone. Rows 24 to 28 run on a Chromium phone profile and on Playwright's WebKit iPhone profile.

| # | Criterion | Test |
|---|---|---|
| 1 | Not signed in | B: `/`, `/admin`, `/data/tree.json`, and `/api/save` return no fixture names. Also search `.next/static` and the prerendered files in `.next/server/app` for those names. U: `app/page.tsx` and `app/admin/page.tsx` with no session redirect to `/signin`, and `lib/data.ts` is not read. |
| 2 | Not invited | U: `signIn` refuses Google and link sign-in. B: a valid session for an unlisted email is refused; `/signin?error=AccessDenied` shows the "not on the family list" message. |
| 3 | Google sign-in | U: a verified, listed email passes; an unverified one fails. M: real Google sign-in. |
| 4 | Email link | B: the link signs in once; a second use fails; two at once give one success. U: refused after 15 minutes; the build stops without a valid `COMMIT_SHA`. M: a real email arrives and its link signs in. |
| 5 | Form reveals nothing | B: same status and body for listed and unlisted; the fake Resend gets no email for unlisted. |
| 6 | Two emails | U and B: both emails reach the tree. |
| 7 | Removed relative | B: remove, redeploy, and the same cookie is refused. U: a wrong `Host` is redirected to the real host, and `//evil.example/login` on a wrong host stays on the real host. M: an old deployment URL redirects. |
| 8 | First admin | B: with an empty list, `FIRST_ADMIN_EMAIL` opens `/admin`. |
| 9 | Add an email | B: add a member and an admin, redeploy, both get their role. |
| 10 | Change a role | B: change both ways, redeploy, check `/admin` access. |
| 11 | Last admin | U: `validateInvites` refuses removal and demotion. B: the message shows. |
| 12 | Member blocked from admin | B: `/admin` gives 404; `/admin?_rsc=1` gives a 404 status or a 404 payload; neither holds invite data; an invites save gets 403. |
| 13 | Other files | U: other `file` values, including paths, get 400 and GitHub is not called. |
| 14 | Add a person | B: starting from an empty tree, use "Add person", fill in every field, save, see the person in the tree. |
| 15 | Partial dates | U: all three forms save and display as entered. B: enter year and month in the date fields, and "March 1932" shows. |
| 16 | Parent and child | U: the child is placed below the parent. B: "Add child" with an existing person shows "Ada Example is the parent of Ben Example", saves, and Ben is under Ada. |
| 17 | Partners | U: same row, side by side, with shared children linked to both. U: one person with two partners and a child with each; each child's line starts between its own parents. U: one person with three partners on alternating sides and a child with the third partner; that child gets one line from each of its parents' cards, and no line from the first partner's card. U: a child of two parents with no partner link gets a line from each parent's card. U: compare every pair of line segments from different parent sets to different children, over their whole length: none runs along or ends on another. This covers couples across generations in shuffled add orders and 400 seeded random trees, where no line crosses a card either. B: link two people. |
| 18 | Delete a person | U: the person and their links go; everyone else stays. B: delete through the panel, confirm, and the person is gone; "Cancel" keeps them. |
| 19 | Edit a person | B: edit, save, see the new details. |
| 20 | Own ancestor | U: self, 2-step, and long loops refused. B: a direct API call gets 422 and the message shows in the app. |
| 21 | Commit and instant view | U: the computed blob SHA of a fixture file equals `git hash-object` for that file. B: the fake GitHub receives the right author email; the change shows without a reload; a double tap on Save sends one request. M: check a real commit. |
| 22 | Others see it | B: save, redeploy, a second user reloads and sees it. M: time a real save on the live site. |
| 23 | Stale save | B: A and B open the same person; B changes the birth place and saves; A changes the name, saves, and is refused with the message; B's change stays. After "Load latest", A's form has A's name and B's birth place, and A's next save keeps both. The same on the admin page for one relative's role. U: the retry when only the other file changed; `mergeLatest()` with changed, unchanged, and both-changed fields, a date both people changed (the editor's whole date is kept, never a mix of the two), and a field the other person cleared; the admin page's match by the emails the form opened with; more than one matching entry is no match; a stale admin add keeps everything typed. |
| 24 | 300 people | B: usable within 3 seconds with a 300-person fixture, phone screen, and 4G speed. On Chromium with 4x CPU slowdown, 95% of frames while panning take under 33 ms. WebKit has no CPU slowdown, so it checks only the 3 seconds. M: a real mid-range Android phone and an iPhone. |
| 25 | Drag and pinch | B: drag and two-finger touch change the view; "+", "-", and "Back to top" work. |
| 26 | Search | B: type part of a name, pick it, and the person is centred, including one inside a collapsed branch; a name with no match shows "No one found". |
| 27 | Focus | U: the right ancestors and descendants. B: collapse and expand a branch; "Show everyone" leaves focus. |
| 28 | Details | B: all fields show, and the relative links work. |
| 29 | Sign out | B: after "Sign out", the session cookie is gone, and `/` and `/data/tree.json` show the sign-in screen with no fixture names. |
| - | Save errors | B: a 401 and a network failure keep the form open with the typing and show their messages. |
| - | Save with no answer | U: a save that takes both GitHub time limits still counts as saved. B, with a fake clock: after 25 seconds the typing is kept and the panel closes again; retrying an add that had committed leaves one person and one link. |
| - | While saving | B: Close, Escape, Back, Focus, other people, "Add person", and relative names do nothing until the result. |
| - | Phone Back | B: on a phone profile, Back closes the panel and stays on the tree. |

## Risks and open questions

**Check first, before building the rest**
- A relative-authored commit deploys through the workflow. This follows from Vercel's docs but is untested. If it fails, the redeploy design must change.
- GitHub accepts `refs/signin-used/...`, and 20 simultaneous creates of one name give exactly one 201. If the custom name is refused, use `refs/tags/signin-used-...`.
- A push by the app's token that changes a file outside `data/` deploys the data but not the code, and the token is refused when it tries to change `.github/workflows/` or the `CODE_SHA` variable.

**Owner answers**
- Sign-in email domain: the owner will buy a domain when connecting the site to Vercel, and verify it in Resend then. Email-link sign-in cannot be tested with real email until that is done; Google sign-in and the fake Resend in tests do not need it.

**Risks**
- **Vercel Git deploys ship any code on `main`.** The app's GitHub token can write any file on `main`. With Vercel's Git connection, code pushed with a stolen token goes live with every production secret, with no owner check. Keep the token's expiry short and replace it at any sign of misuse.
- **Relatives' saves may not redeploy.** Vercel's docs say a commit to a private repo deploys only if its author has access to the Vercel project, and save commits are authored by relatives. Check this on the live site; if saves do not redeploy, others see changes only after the owner's next push.
- **Redeploy time.** The spec says about a minute. The workflow adds start-up time, and the total is not measured yet.
- **Deploy limit.** Hobby allows 100 deploys a day. Past that, saves still commit, but other relatives do not see them, and a removed relative can still view the tree until the next deploy.
- **GitHub Actions minutes.** On GitHub Free, an organization's private repos get 2,000 Actions minutes a month. Each deploy run waits for the Vercel build, about 2 billed minutes. A normal month of a few saves a day uses under 200 minutes. A busy first week of data entry can reach 100 runs a day, or 200 minutes a day, because deploys are shared only while one is running. When the minutes run out, deploys stop with no warning in the app: saves commit, no one sees them, and removed relatives keep access. The owner should check the organization's plan and watch usage in the organization's Settings, under Billing.
- **Failed deploy after a removal.** The removed relative can still view the tree until a deploy succeeds. Rolling back in Vercel also brings back the old invite list.
- **Email flooding.** Someone who knows a relative's address can request many emails from different IP addresses and use up the daily 100. Google sign-in still works.
- **GitHub token.** It can write to any file in the repo, and only `lib/github.ts` limits it to the two data files and the sign-in refs. GitHub has no per-file tokens. A stolen token can change family data, including the invite list. It can also push code to `main` that looks like the owner's, and that code goes live if the owner misses it in the release diff.
- **Code releases need the owner.** Code reaches the live site only when the owner updates `CODE_SHA`. If a data format change is released, the owner must release the code before or with the first data in the new format.
- **Code branches.** They must not change `data/`, or they will conflict with relatives' saves.
- **Layout limits.** A marriage across generations that closes a loop can put a couple below their own child, or a parent and child in one box. Lines then cross cards or run inside a box. Lines of different parent sets may cross at a right angle. The tests find none running along or ending on each other outside those two shapes, but a line moved 16 px could still meet one that is already there.
- **Retrying an invite add.** If "Add relative" committed but the answer was lost, the retry says the email is on the list more than once. The list holds one entry.

## Options considered
- Vercel's Git connection: blocked for relative-authored commits, as explained in the Summary.
- App commits to a `data` branch, with `main` protected: needs a paid GitHub plan for protected branches on a private organization repo.
- Deploy refuses a token push that changes code: the code stays on `main`, and the owner's next push deploys it.
- Upstash Redis for used links: works and expires records by itself, but adds another account and secret for one small job.
- `next-auth`'s own email sign-in: needs a database.
- Sending single edits instead of the whole file: smaller requests, but needs merge logic the spec does not ask for.
- A ready-made family tree library: not evaluated in depth. Dagre with couple boxes already covers couples and shared children.

## Decision log
| Date | Change | Why |
|---|---|---|
| 2026-12-31 | First draft | - |
| 2026-12-31 | `COMMIT_SHA` is copied into server code through `next.config.ts` `env`, and the build stops without it | A build-only value is undefined at runtime, so every email-link sign-in would fail |
| 2026-12-31 | "Add person" in the toolbar and an empty-tree message | A new site has no one to select, so no first person could be added |
| 2026-12-31 | Pages call `requireRelative()` before reading data; `/admin` returns 404 for members | `proxy.ts` alone is one point of failure, and no role check existed for viewing `/admin` |
| 2026-12-31 | Deploys take code from the owner-set `CODE_SHA` and only the two data files from the new commit | A stolen app token could otherwise deploy code that reads all production secrets |
| 2026-12-31 | Deploy workflow pins actions by SHA, reads only, and keeps relative-typed text out of `run:` | A retagged action or shell injection would reach `VERCEL_TOKEN` |
| 2026-12-31 | `baseSha` is the git blob hash of the raw bytes, for both files | Without a defined source, saves would always conflict and invite saves had no base |
| 2026-12-31 | Layout rule for people with more than one partner | Remarriages and half-siblings had no placement rule |
| 2026-12-31 | `DATA_DIR` setting and fake services for local development | A local save could commit to the real `main`, and fixtures could overwrite real data |
| 2026-12-31 | Editing, admin page, sign-in screen, and accessibility behavior defined | Phone Back, linking, confirmations, save states, stale saves, errors, dates, and screen reader use were undefined |
| 2026-12-31 | Used sign-in refs are kept, not deleted | The cleanup added a second write path for no user-visible gain |
| 2026-12-31 | Email-link token signed with `node:crypto` instead of `jose` | The standard library does the job, with one less direct security dependency |
| 2026-12-31 | Resend tracking off; Actions minutes added to risks; iPhone and frame-time limits added to tests | Each closed a gap found in review |
| 2026-12-31 | "Sign out" added (spec criterion 29) | Owner asked for it at design approval; sessions last 30 days and relatives may use shared computers |
| 2026-12-31 | Sign-in emails from a domain the owner buys with the Vercel setup | Owner chose this at design approval over the separate-Gmail fallback |
| 2026-12-31 | After "Load latest", a form keeps only the fields the editor changed and shows the latest value where both people changed one | Keeping the whole form wrote the other person's change back with its old value, so it was silently lost |
| 2026-12-31 | The workflow fetches the run's commit before copying the data files | Checkout fetches only `CODE_SHA`, so every save's deploy would fail |
| 2026-12-31 | Layout places three or more partners on alternating sides, and gives a child of parents in different boxes a line from each | The earlier rule had no place for a third partner or for children of unlinked parents |
| 2026-12-31 | Releasing code checks the diff outside `data/` between the old and new `CODE_SHA` | Token commits look like the owner's, so checking by author could not find them |
| 2026-12-31 | The workflow refuses a `CODE_SHA` that is not 40 lowercase hex characters, and releases use `git rev-parse HEAD` | A short SHA could match a branch or tag the token created |
| 2026-12-31 | Gender-free confirmations, admin stale message, name field autofill off, narrow toolbar layout, 44 px for all targets, screen reader announcements, single-press "Sign in" | Each closed a gap found in review |
| 2026-12-31 | A fixed fake `COMMIT_SHA` for development and tests; `DATA_DIR` read at run time; test redeploys use a temporary folder | Local builds failed without `COMMIT_SHA`, and test servers could read real data or overwrite fixtures |
| 2026-12-31 | A child's line starts between its parents only when their cards are next to each other; otherwise one line runs from each parent's card | A child of a third partner hung from the first partner's card |
| 2026-12-31 | The workflow refuses the run unless both data paths in the run's commit are plain files (mode `100644`, type `blob`) | A token commit could put a symlink there and make the server read another file |
| 2026-12-31 | The release diff leaves out only the two data files and uses `--text` | Leaving out all of `data/` hid new code files that the deploy ships, and `-diff` in `.gitattributes` could hide a file's content |
| 2026-12-31 | A date is one field in `mergeLatest()`; a cleared field gets its own note; both-changed notes are announced to screen readers | A merge could save a date no one entered, and some notes were empty or silent |
| 2026-12-31 | The admin merge matches on the emails the form opened with; a new relative is not matched | A stale add lost the typing, and a changed email was reported as a removal |
| 2026-12-31 | Tests build once and give each test that needs its own data its own server; a test redeploy only restarts that server | A rebuild of the shared server broke tests running in parallel |
| 2027-01-01 | Vercel's Git connection deploys each push; `COMMIT_SHA` falls back to `VERCEL_GIT_COMMIT_SHA`; the workflow is manual only | Owner chose Vercel auto-deploy; gives up the `CODE_SHA` check |
| 2026-12-31 | "Sign in" on `/signin/link` is enabled again after a failed check | The message said "Try again" next to a button that could not be pressed |
| 2027-01-01 | Single use is `claimLinkOnce()`, not `useLinkOnce()` | The React hooks lint rule treats a `use*` function as a hook |
| 2027-01-01 | A member's `/admin?_rsc=1` may answer 200 with a 404 payload | Next.js sends RSC payloads with status 200; no invite data is in it |
| 2027-01-01 | `lib/data.ts` reads a fixed `data/` path when `DATA_DIR` is unset | The build then traces the data files into the `proxy.ts` bundle too |
| 2027-01-01 | Added `lib/save.ts`, `ConfirmDialog.tsx`, and `e2e/server.ts`; the admin merge is `mergeRelative()` | Both pages share one save call and one dialog, and tests need their own servers |
| 2027-01-01 | `package.json` is an ES module; ESLint stays on 9.39.5 | Test helpers load directly; plugins in `eslint-config-next` do not accept ESLint 10 |
| 2027-01-01 | The admin merge treats more than one matching entry as no match | Merging into the wrong entry could give one relative another's changes |
| 2027-01-01 | Button labels and messages written down as built | The design did not name them |
| 2027-01-01 | "Focus" closes the panel | On a phone the full-screen panel hid the focused view |
| 2027-01-01 | Messages show inside the open panel and clear on open and close; one hidden status region stays on the page | The message bar covered the panel, and a newly added region is often not read out |
| 2027-01-01 | "Cancel" takes focus first in confirmations; the confirm button uses the danger style | A stray Enter could delete a person |
| 2027-01-01 | Collapsing a branch keeps the pressed card in place | The card and its undo button could move off screen |
| 2027-01-01 | Death-field notes show under "Living or deceased" while Living is picked | The note was on a hidden field |
| 2027-01-01 | Where focus goes after each action is defined | Focus fell to the page body, so keyboard users started over |
| 2027-01-01 | The phone menu closes on Escape or a tap outside | It stayed open over the cards |
| 2027-01-01 | A form asks before it is replaced, and every form opens fresh | A card or "Add person" threw away typing or kept another person's details |
| 2027-01-01 | Bars of different parent sets sit at different heights | Lines of two couples merged, so children looked shared |
| 2027-01-01 | A line that would run down another set's drop enters its child 16 px aside | It read as one line from the wrong parent |
| 2027-01-01 | A line from parents more than one row up runs through a gap clear of cards | It could cross cards or run on another couple's line |
| 2027-01-01 | The panel stays as it is while a save runs, and Back also closes a confirmation | Closing mid-save could leave the app or drop typing, and a dialog left open could still delete |
| 2027-01-01 | The browser stops waiting for a save after 25 seconds | A stalled connection locked the panel |
| 2027-01-01 | An add form keeps its new person's ID across retries | A retry after a lost answer added the person and link twice |
