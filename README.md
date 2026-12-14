# Han AI

Standalone Han AI website: https://chat-han.github.io

## Architecture
- Static frontend hosted by GitHub Pages.
- Supabase Auth and database use the existing Han/Rangers Supabase project so existing Rangers email/password accounts, profiles, plans, and usage records remain the same.
- The Han frontend calls the separate `han-ai` Edge Function. The existing Rangers `rangers-ai` function is left unchanged.

## Supabase setup required
1. In Supabase Dashboard → Authentication → URL Configuration, set the Site URL to `https://chat-han.github.io` (only do this if it will not disrupt other Supabase-authenticated sites; otherwise keep the current Site URL and add the Han URLs to Redirect URLs).
2. Add `https://chat-han.github.io/**` to the allowed Redirect URLs.
3. In Authentication → Providers → Google, enable Google and configure the Google OAuth client. Use this Supabase callback URL in Google Cloud:
   `https://hnhbavlgqbkxbvqdrlgh.supabase.co/auth/v1/callback`
4. Deploy the new function from this repository:
   `supabase functions deploy han-ai`
5. Ensure the existing function secrets are present: `OPENROUTER_API_KEY`, `HAN_GUEST_IP_PEPPER`. Supabase project URL, anon key, and service role key are supplied by the Supabase runtime.
6. Ensure the existing Han migrations have been applied, including the plans/support and guest-credit/usage migrations.

## Account behavior
- Existing Rangers users can sign in with the same email and password.
- Han and Rangers use separate browser sessions because they are different origins; signing in on one site does not automatically sign in on the other.
- Google sign-in requires the Google provider to be enabled in Supabase. Do not assume Google automatically links to an existing password account just because the email address matches; use the same established Supabase identity.
- No service-role key or provider API key is stored in the frontend.

## GitHub Pages
Enable GitHub Pages for the `main` branch, root folder, after reviewing and merging the PR.

## Han Code
- The desktop editor includes JavaScript, HTML, CSS, Python, Java, C++, and Go starters, plus local drafts and source downloads.
- HTML, CSS, and JavaScript run in a sandboxed preview. Python, Java, C++, and Go can be edited and downloaded; a language execution service is not connected yet.
- The preview blocks network requests and runs without access to the Han account session.

## Han Write, Research, and Files
- Write documents, research projects, and imported text files are stored in IndexedDB in the current browser profile. Browser storage is limited and can be cleared by the browser or by clearing site data; it is not unlimited cloud storage.
- Signed-in users can explicitly back up documents to private Han Cloud. A database trigger enforces a 50 MiB per-account quota and a 10 MiB per-document limit. RLS restricts rows to their owner. If the cap is reached, local copies remain available; users can download a backup or remove older cloud copies.
- Han Files can also save or restore one portable backup file in each user's OneDrive app folder. To enable it, register a Microsoft Entra single-page app that supports personal Microsoft accounts, add `https://chat-han.github.io/onedrive-redirect.html` as its redirect URI, grant delegated `Files.ReadWrite.AppFolder`, and put the public client ID in `onedrive-config.js`. Never add a client secret. This Graph app-folder permission is currently marked Preview for delegated personal-account use, so verify it with a test account before announcing the integration.
- Han Files keeps local copies in the current browser profile and offers a portable JSON backup. Cloud upload is optional and asks before sending files. A free account that completes its first successful Han Cloud backup receives a permanent increase from 30 to 40 messages per rolling 24 hours.
- To enable Han Cloud and the backup reward, apply the existing `20261207100000_han_cloud_documents_and_drive_reward.sql` migration and then `20261208100000_han_cloud_backup_reward.sql` to the existing Supabase project, then redeploy the `han-ai` Edge Function. The follow-up migration removes the old Drive reward system while preserving an already-earned reward.
- Han Write uses a document page layout with formatting, autosave, word count, print, and HTML download. Dark mode is the default, with a saved light/dark switch. It saves locally by default and can save an individual document to Han Cloud after confirmation.

## Checks
Run the regression checks with Node.js:

```sh
node --test tests/*.test.js
```


## Han Link
- Han Link supports unique usernames, exact-username friend search, accepted-friend direct messages, and private spaces joined by invite code. Messages are text-only and limited to 2,000 characters.
- Users can block and report people. Han admins can review submitted reports in Han Link.
- To enable messaging, apply `supabase/migrations/20261209100000_han_link_messaging.sql` to the existing Supabase project. Usernames and messages are private behind authenticated RPCs; email addresses are not exposed.

## Han Store installs and updates
- Add a Store app to your Han account to put its icon on your signed-in Han desktop. Apps open in a restricted Han window and are not downloaded as HTML files to the laptop.
- App creators can submit an icon photo and updates. Han admins review new apps, icons, and each update before publication; the current version remains available while an update is pending.
- After the original Store migration, apply `supabase/migrations/20261213100000_han_store_installs_icons_updates.sql` to enable account installs, private icon uploads, and admin-approved updates.
