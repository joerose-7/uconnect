# UConnect

A networking tracker for UConsulting members at UCLA: prep briefs and questions for every coffee chat, follow-up emails, check-in reminders, a personal network map, goals, a shared alumni directory, "who knows whom" across the club, in-app intro requests, and an officer dashboard.

- **Website:** static files on GitHub Pages (`index.html`, `app.js`, `config.js`)
- **Accounts and data:** Supabase (Google sign-in, Postgres with row-level security)
- **AI:** Supabase Edge Function `ai` (`supabase/functions/ai/index.ts`) calling the Claude API with web search
- **Database setup:** `supabase/schema.sql` (everything, for a new project) and `supabase/migrations/` (updates for the running project)

## Who owns what

Everything currently runs on **Joe Rose's personal accounts**. If the club adopts UConnect, move each one to a club-owned Google account that officers hand down each year (see the Pilot Plan in the board packet).

| Piece | Where it lives | Owner today | What it costs |
| --- | --- | --- | --- |
| Website code | GitHub repo `joerose-7/uconnect` (GitHub Pages) | Joe Rose | Free |
| Database, sign-in, AI server function | Supabase project `bqogbmizqhkybfccsiwh` (region US West) | Joe Rose's Supabase account | Free plan |
| AI key | Claude Console (console.anthropic.com), saved in Supabase as the `API_KEY` secret | Joe Rose's Claude Console account and card | Pay per use; capped per member each month |
| Google sign-in setup | Google Cloud project with the OAuth client used by Supabase | Joe Rose's Google account | Free |
| Daily keep-alive | GitHub Actions in this repo | Joe Rose | Free |

Only the Supabase project owner can see the database directly. Officers manage members from the site; they can't read anyone's notes.

## Privacy model
- Only emails on the `members` list can read or write anything.
- Each member's contacts, notes and briefs are visible only to them.
- "Share with the club" on a contact shares only its name, firm and role. Shared contacts of removed members are hidden automatically.
- Officers see counts per member, never notes or contact names.
- Members can delete their own account and data from **About me → Delete my account and data**.
- These rules live in the database itself (`supabase/schema.sql`), not just the website.

## Settings (Supabase → Edge Functions → Secrets)
| Name | What it does |
| --- | --- |
| `API_KEY` (or `ANTHROPIC_API_KEY`) | Required. The club's Claude API key. Either name works. |
| `MONTHLY_BRIEF_CAP` | Optional. Briefs per member per month (default 30; email drafts get 3× this). Months follow Los Angeles time. |
| `ANTHROPIC_MODEL` | Optional. Standard model. Defaults to `claude-sonnet-5-5`. |
| `ECONOMY_MODEL` | Optional. Economy model. Defaults to `claude-haiku-5-5`. |

Change the cap shown on the site in `config.js` to match. The cap is enforced by the database (`claim_usage`), so double clicks or two tabs can't go past it, and a brief that fails doesn't count.

## Adding and removing members
Officers: open the site → **Officers**.
- **Add:** paste emails → **Add to list**.
- **Remove:** click **Remove** next to an email and confirm. They lose access right away, their shared contacts disappear from "who knows whom", and open intro requests they were part of are closed. Tick "Also delete their account" to erase their data too.
- **Officers:** change anyone's role in the list. The club always keeps at least one officer, so the last officer can't step down until they make someone else an officer.

## Updating the database
When a pull request adds a file to `supabase/migrations/`, run it once in Supabase **before** merging: Supabase → SQL Editor → New query → paste the file → Run. Migrations are safe to run twice.

| Migration | What it adds |
| --- | --- |
| `2026-12-13_spending_cap_and_member_removal.sql` | Airtight AI cap, LA-time months, member removal, delete-my-account, last-officer guard, intro expiry, keep-alive |

## Keep-alive over breaks
Free Supabase projects pause after about a week with no activity. `.github/workflows/keepalive.yml` calls the database once a day so that doesn't happen, and expires intro requests with no reply after 30 days. To check it: GitHub → **Actions** → **Keep Supabase awake** → **Run workflow**. GitHub turns off scheduled jobs in repos with no commits for 60 days; if that happens, it emails the repo owner and the job can be turned back on from the Actions tab.

If the project does pause: Supabase dashboard → the project → **Restore project**.

## Rebuild from scratch
Use this to set UConnect up in a brand-new Supabase project (for example, when moving it to a club-owned account). It takes about 20 minutes and needs no coding.

1. **Create the project.** supabase.com → sign in with the club account → **New project**. Pick a name, a strong database password (save it somewhere safe) and the region closest to LA (US West). Wait until it says the project is ready.
2. **Create the database.** Open `supabase/schema.sql` in this repo and change `CHANGE-ME@gmail.com` near the bottom to the Google email of the first officer. In Supabase → **SQL Editor** → **New query**, paste the whole file and click **Run**. It should finish with "Success. No rows returned".
3. **Turn on Google sign-in.** In Google Cloud Console (with the club account), create an OAuth client (type: Web application). Add `https://<your-project-ref>.supabase.co/auth/v1/callback` as an authorized redirect URI. Then Supabase → **Authentication** → **Sign In / Providers** → **Google** → turn it on and paste the client ID and secret. Under **Authentication** → **URL Configuration**, set the Site URL to the website address (for example `https://<github-user>.github.io/uconnect/`) and add the same address followed by `**` to Redirect URLs.
4. **Add the AI server function.** Supabase → **Edge Functions** → **Deploy a new function** → **Via editor**. Name it `ai`, replace the sample code with all of `supabase/functions/ai/index.ts`, and click **Deploy**. Keep "Verify JWT" on.
5. **Add the AI key.** Create a key at console.anthropic.com (with a monthly spend limit). Supabase → **Edge Functions** → **Secrets** → add `API_KEY` with the key as its value. Paste it with the copy button; don't retype it.
6. **Point the website at the new project.** Supabase → **Project Settings** → **API**: copy the Project URL and the `anon` public key into `config.js` in this repo and commit.
7. **Publish the website.** GitHub repo → **Settings** → **Pages** → deploy from the `main` branch, root folder. The site appears at `https://<github-user>.github.io/<repo>/`.
8. **Check it.** Sign in with the first officer's email, add members on the Officers page, and build one brief.

To bring data across from an old project, ask the old project's owner for a database backup (Supabase → Database → Backups) before deleting it. Members can also download their own data from **People → Download**.
