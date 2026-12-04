# ShayStream

A family music library for MP3s, published Suno tracks, Kinescope videos, and lyrics. Songs can be assigned to Family and Others audiences. Admin accounts manage songs and account roles.

## Run locally

1. Install Node.js 22 or newer.
2. From this folder, run `npm install`.
3. Copy `.env.example` to `.env.local` and replace `your_publishable_key` with the publishable key from your Supabase project's API settings.
4. Run `npm run dev`, then open the local URL printed by Vite.

The project URL is prefilled from your message. The app treats `your_publishable_key` as an unconfigured placeholder, so the library and management tools stay in setup mode until you replace it with the real key.

## Supabase setup

1. Create a Supabase project.
2. In **Project Settings → API**, copy the project URL and publishable/anon key to `.env.local`. Never put a `service_role` key in this frontend.
3. In the Supabase SQL Editor, run [`supabase/schema.sql`](./supabase/schema.sql). It safely adds role policies, role-management functions, and account profiles to existing projects. Existing accounts keep their roles; profiles are populated from existing name metadata when available.
4. In **Authentication → Providers / Sign Up**, enable email sign-ups. Sign-up requires first name, last name, email, and password. New accounts default to Others.
5. In **Authentication → URL Configuration**, add `https://shaystream.github.io/**` to the Redirect URLs list so password-reset links return to the site. For local testing, also add `http://localhost:5173/**`.
6. Promote the owner's account to Admin once in the SQL Editor, replacing the email with the owner's account:

   ```sql
   update public.user_roles
   set role = 'Admin'
   where user_id = (
     select id from auth.users where lower(email) = lower('owner@example.com')
   );
   ```

7. After signing in as Admin, open the **Roles** tab to promote users to Admin or Family; everyone else stays Others.
8. Restart the Vite server after editing `.env.local`.

Admins can see all songs and manage the library. Only Admin accounts see the **Roles** tab, where they can change account roles. Family accounts can see all songs but cannot change site content. Others accounts (including signed-out visitors, who use the Others audience) see only songs assigned to Others. Only Admin accounts can add, edit, or remove songs or upload media. Account roles and song visibility are enforced by Supabase row-level security, not just by the interface. Website sign-ups require first and last names and default to Others. Admin-created Supabase accounts default to Others; users without saved names must complete their profile on first sign-in. The `family-media` storage bucket remains public so assigned MP3s and cover art can play in a browser; anyone with a direct media URL may still access it. Do not upload audio or artwork that should remain private. Public Suno tracks can be embedded and do not need to be uploaded.

## Deploy to GitHub Pages

The included workflow builds and deploys the site from the `main` branch. In the GitHub repository settings, add the Supabase publishable key as an Actions secret named `VITE_SUPABASE_ANON_KEY`, then enable **Settings → Pages → GitHub Actions**. The project URL is set in the workflow. The site is served from the domain root at `https://shaystream.github.io/`.

The publishable key is included in the public browser bundle at build time; this is expected for Supabase client apps. Never use a `service_role` or secret API key here.

## What is saved

Track details, Suno links, and lyrics live in Supabase and are cached in the browser's local storage for a quicker return visit. When an MP3 is selected, its embedded title, artist, album, and supported cover-art tags can fill in the track form; manually entered details and selected artwork take precedence. Items without cover art display the ShayStream AudioLines logo. The selected theme, current track, playback position, and volume are also saved locally. MP3 and artwork files are stored in Supabase Storage rather than browser storage; Kinescope videos stay hosted by Kinescope and are embedded by video ID; public Suno tracks use their service's embed player.
