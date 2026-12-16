# Lead Finder (Node.js + React)

A small self-hosted tool for finding businesses in any Indian city through Google's official
Places API, keeping the ones worth contacting in one list, and messaging each one yourself on
WhatsApp or email.

**Stack:** Node.js 22.13+ with Express 5 for the API, Node's built-in SQLite (`node:sqlite`,
so nothing to compile), and React 19 built with Vite 7. One process serves both the API and
the React app. The only runtime dependency is Express.

## What it does

- **Search**: pick a business type (default "real estate agent"), a city (any city in India,
  with suggestions) and an optional area, e.g. "real estate agent in Sector 82, Gurgaon" or
  "interior designer in Baner, Pune". Shows name, address, rating, reviews, phone and website,
  up to 60 results per search (20 at a time, "More results" for the rest).
- **Leads**: save the results you like. Add your own label, contact person, phone, email,
  listings, a personal line and notes. Set a status: New, Messaged, Replied, Demo booked, Trial,
  Paid, Not interested. Filter by city, status or text. Each lead keeps a history.
- **Messages, one at a time**: the WhatsApp button opens `wa.me` with your template already
  filled in (name, city, area). The Email button opens your mail app with subject and body
  filled in. You read it and press send yourself. Opening a message marks the lead as
  Messaged and records the time.
- **Follow-ups**: leads you messaged 2 or more days ago that are still marked Messaged.
  The follow-up template is picked for you.
- **Templates**: edit, add or delete WhatsApp and email templates. Placeholders:
  `{name}`, `{city}`, `{area}`, `{personal_line}`, `{my_name}`.
- **CSV export** of your list (respects the current filters), ready to import into Go Pipely.
- **Login** with a single admin password, so it is safe to put on a public server.

What it does **not** do, on purpose: no bulk or automatic sending, and no scraping of Google
Maps, 99acres, MagicBricks or any other site. Bulk messaging people who never asked gets
WhatsApp numbers banned fast and breaks Google's and WhatsApp's terms.

## How Google data is handled

Google's Places API policies only allow you to store **place IDs**. Names, phone numbers,
addresses, ratings and websites may not be saved in your own database. So:

- Search results are shown live and never saved.
- When you save a lead, the tool stores only the place ID plus whatever **you** type
  (label, contact person, phone, email, notes, city, area).
- On the Leads page and each lead's page, the name and phone are loaded live from Google
  (Place Details). They are shown, not stored.
- If you type a phone number on a lead, the tool uses yours instead of Google's.
- Google doesn't provide email addresses. Add them yourself, for example from the business's
  website or after they reply.
- The CSV export contains your own fields, the place ID and a Google Maps link. Google's name
  and phone are not exported.

"Google Maps" attribution text is shown under any Google data, as the policy asks.

## Get a Places API key

1. Go to https://console.cloud.google.com/ and create a project (e.g. "lead-finder").
2. Set up billing for the project (Google asks for a card even within the free usage).
3. Go to **APIs & Services > Library**, search for **Places API (New)** and click **Enable**.
4. Go to **APIs & Services > Credentials > Create credentials > API key**.
5. Click the new key and restrict it:
   - **API restrictions**: Restrict key, tick only **Places API (New)**.
   - **Application restrictions**: IP addresses, and add your server's IP
     (for your Mac, add your home IP, or leave this for later).
6. In **Billing > Budgets & alerts**, create a budget (e.g. ₹500) with email alerts. Under
   **APIs & Services > Places API (New) > Quotas** you can also cap requests per day.
7. Put the key in `.env` as `PLACES_API_KEY`.

## What it costs

Every search and every details lookup asks for phone, website and rating, so Google bills
them at the **Enterprise** level. Prices from Google's pricing pages, read on 16 Dec 2026:

| Call | India pricing: free per month, then per 1,000 | Global pricing: free per month, then per 1,000 |
|---|---|---|
| Text Search (one page of up to 20 results) | 7,000 free, then $10.50 | 1,000 free, then $35 |
| Place Details (one saved lead shown) | 7,000 free, then $6.00 | 1,000 free, then $20 |

Your billing account's country decides which list applies. At 20 to 30 searches and a few
hundred lead views a day you stay inside the India free usage. Check your bill in the
Google Cloud console after the first week.

To spend less on details, set `AUTO_LOAD_DETAILS=false` in `.env`. The Leads page then shows
a "Load names and phones from Google" button instead of loading on every visit, and each
lead's own page still loads its details.

Without a key the tool runs in **demo mode** with fake businesses marked `[DEMO]`, so you can
try everything first.

## Set up on your Mac

You need Node.js 22.13 or newer (`node -v`). With Homebrew: `brew install node@22`, or use nvm.

```bash
cd ~/lead-finder-node            # wherever you unzipped it
npm install
cp .env.example .env
npm run hash-password -- "choose-a-password"
# paste the output into .env as ADMIN_PASSWORD_HASH, add your API key and name
npm start
```

Open http://127.0.0.1:3000 and log in.

The zip already contains the built React app in `client/dist`. If you change the React code,
run `npm run build` again, or use `npm run dev` while you work: it serves the app with hot
reload on the same port.

## Set up on CloudPanel

1. In CloudPanel, **Add Site > Create a Node.js Site**. Enter your domain, e.g.
   `leads.yourdomain.com`, pick **Node.js 22** (or newer) and set the **App Port** to `3000`
   (any free port works; use the same one in `.env`). Turn on Let's Encrypt SSL for the site.
   CloudPanel sets up Nginx in front of the app for you.
2. Upload the folder contents to `/home/<site-user>/htdocs/leads.yourdomain.com/`, so that
   `package.json`, `server/` and `client/` sit directly in it.
3. Over SSH as the site user:
   ```bash
   cd ~/htdocs/leads.yourdomain.com
   node -v                          # must be 22.13 or newer
   npm install --omit=dev           # only Express; the React app is already built
   cp .env.example .env
   npm run hash-password -- "choose-a-strong-password"
   nano .env                        # paste the hash, your API key, your name; PORT = the App Port
   ```
4. Keep it running with PM2:
   ```bash
   npm install -g pm2
   pm2 start npm --name lead-finder -- start
   pm2 save
   ```
   To start it again after a server reboot, run `crontab -e` and add this line, using the
   path that `which pm2` prints:
   ```
   @reboot /home/<site-user>/.nvm/versions/node/<version>/bin/pm2 resurrect
   ```
5. Open https://leads.yourdomain.com and log in.

After uploading a new version: `npm install --omit=dev` and `pm2 restart lead-finder`.

Keep `HOST=127.0.0.1` so the app is only reachable through CloudPanel's Nginx with SSL.

## Backups

Everything you save lives in `data/leads.sqlite`. Copy that file to back up (stop the app
first, or also copy the `-wal` file next to it). Delete it to start fresh; the templates are
seeded again on the next start.

## Files

```
.env.example            copy to .env
server/index.js         Express app: API routes, serves the React build
server/places.js        Google Places API (New) client + demo data
server/db.js            SQLite tables and seeded templates
server/auth.js          login sessions and request checks
client/src/             React app (pages/, shared.jsx, messaging.js)
client/dist/            built React app (made by npm run build)
scripts/hash-password.js
data/                   SQLite database (created on first run)
```

## Good habits for outreach

- Send 20 or so messages a day by hand, each with a personal line, not 200 copies.
- Stop messaging anyone who says no, and mark them Not interested.
- Keep the unsubscribe line in email templates.
