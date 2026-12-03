# ShayStreams

A family music library for MP3s, published Suno songs, Kinescope videos, and lyrics. Browse and play without signing in; sign in with an account created in Supabase to add, edit, or remove content.

## Run locally

1. Install Node.js 22 or newer.
2. From this folder, run `npm install`.
3. Copy `.env.example` to `.env.local` and replace `your_publishable_key` with the publishable key from your Supabase project's API settings.
4. Run `npm run dev`, then open the local URL printed by Vite.

The project URL is prefilled from your message. The app treats `your_publishable_key` as an unconfigured placeholder, so the library and management tools stay in setup mode until you replace it with the real key.

## Supabase setup

1. Create a Supabase project.
2. In **Project Settings → API**, copy the project URL and publishable/anon key to `.env.local`. Never put a `service_role` key in this frontend.
3. In the Supabase SQL Editor, run [`supabase/schema.sql`](./supabase/schema.sql).
4. In **Authentication → Providers / Sign Up**, disable public sign-ups. Create each family editor account yourself in **Authentication → Users**.
5. Restart the Vite server after editing `.env.local`.

The SQL makes the library metadata readable without signing in and allows only authenticated users to change it. The `family-media` storage bucket is public so anyone with access to the site can stream its MP3s and view cover art. Public Suno songs are embedded from Suno and do not need to be uploaded. Upload, replacement, and deletion require a signed-in account. Do not upload audio or artwork that should remain private.

## Deploy to GitHub Pages

The included workflow builds and deploys the site from the `main` branch. In the GitHub repository settings, add the Supabase publishable key as an Actions secret named `VITE_SUPABASE_ANON_KEY`, then enable **Settings → Pages → GitHub Actions**. The project URL is set in the workflow. The site is served from the domain root at `https://shaystream.github.io/`.

The publishable key is included in the public browser bundle at build time; this is expected for Supabase client apps. Never use a `service_role` or secret API key here.

## What is saved

Track details, Suno links, and lyrics live in Supabase and are cached in the browser's local storage for a quicker return visit. The selected theme, current track, playback position, and volume are also saved locally. MP3 and artwork files are stored in Supabase Storage rather than browser storage; Kinescope videos stay hosted by Kinescope and are embedded by video ID; Suno songs use Suno's public embed player.
