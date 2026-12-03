# UConsulting Network

A networking tracker for UConsulting members at UCLA: prep briefs and questions for every coffee chat, follow-up emails, check-in reminders, a personal network map, goals, a shared alumni directory, "who knows whom" across the club, and an officer dashboard.

- **Website:** static files on GitHub Pages (`index.html`, `app.js`, `config.js`)
- **Accounts and data:** Supabase (Google sign-in, Postgres with row-level security)
- **AI:** Supabase Edge Function `ai` calling the Claude API with web search

## Privacy model
- Only emails on the `members` list can read or write anything.
- Each member's contacts, notes and briefs are visible only to them.
- "Share with the club" on a contact shares only its name, firm and role.
- Officers see counts per member, never notes or contact names.

## Settings (Supabase → Edge Functions → Secrets)
| Name | What it does |
| --- | --- |
| `ANTHROPIC_API_KEY` | Required. The club's Claude API key. |
| `MONTHLY_BRIEF_CAP` | Optional. Briefs per member per month (default 30; email drafts get 3× this). |
| `ANTHROPIC_MODEL` | Optional. Defaults to `claude-sonnet-5-5`. |

Change the cap shown on the site in `config.js` to match.

## Adding members
Officers: open the site → **Officers** → paste emails → **Add to list**.
