# ReCreate AI

ReCreate AI with private user accounts, prompt history, and a responsive image-to-prompt studio.

## Run locally

Requires Node.js 22 or newer. From this folder, run:

```powershell
npm.cmd start
```

Then open `http://127.0.0.1:3000`. The default database is created at `data/recreate.sqlite`. Set `PORT`, `HOST`, or `RECREATE_DB` to change the listen address or database path. Keep the database file private and backed up; it contains account data and prompt history. Passwords are stored as salted scrypt hashes.

## What the studio does

The dashboard accepts an image or a video up to 120 seconds. It prepares compressed image data or representative video frames in the browser, then sends them to the app server for Gemini vision analysis. The server reads `GEMINI_API_KEY` from the root `.env` file (or from its process environment) using Node's built-in environment-file loader. `GEMINI_VISION_MODEL` can select another supported vision model; the default is `gemini-3.8-flash`. Without a configured key, the app reports that analysis is unavailable and does not invent a result.

Uploaded media is held in browser memory and request memory only. The app does not save the source file. When the user starts analysis, the selected image or sampled video frames are sent from the backend to Gemini for analysis. Generated prompt text is saved in that user's SQLite history. Users can edit saved text, copy it, download it as TXT, or analyze the same selected media again to regenerate. The API key is read only by the backend and is never sent to the frontend.

Password reset still needs an email service configured.

For deployment, use HTTPS, set `NODE_ENV=production` (which enables the Secure session cookie), and configure email delivery before offering password recovery.

## Deploy to Netlify

The Netlify setup publishes the existing `public` folder and routes `/api/*` to the existing Node server in `netlify/server/index.mjs`. Netlify Server currently requires Node.js 24 or newer and is in Early Access; it is available on eligible credit-based plans. Enable Netlify Server for the site before deploying.

The local app continues to use SQLite. On Netlify, the backend connects to Netlify Database (Postgres); the schema is in `netlify/database/migrations`. Create or enable a database in the site's **Data & Storage → Database** settings. Configure `GEMINI_API_KEY` in the Netlify site's environment variables; do not upload the root `.env` file. Netlify does not copy accounts or prompt history from the local SQLite database, so hosted users will need to create accounts there.

After linking the Git repository to Netlify, the checked-in `netlify.toml` sets the publish directory. For local Netlify development, run `npm run dev:netlify` from this folder. That command runs Netlify CLI 27.17 or newer, which supports the Netlify Server entry point and local database environment.
