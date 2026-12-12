# NUChat V1
A messenger for NUTECH students. Plain HTML, CSS and JavaScript with Supabase. Everything shown comes from the database:
accounts, profiles, pictures, chats, Explorer posters, connection requests and anonymous matching.
This browser only keeps a copy of your own details and chat list so pages open fast.

Run: `python -m http.server 8000` in this folder, then open http://localhost:8000/ (it opens `login.html`).
Set your Supabase URL and publishable key in `js/config.js`. Never put a service_role key in the code.

## SQL (run in Supabase > SQL Editor, in this order)
1. `schema.sql`, `update.sql`, `broadcast.sql` and `anon.sql` (your original setup)
2. `blocking.sql` (real blocking)
3. `profile-save.sql` (saving profile details)
4. `connect.sql` (Explorer requests)
5. `real-data.sql` (account deletion, and a check of what is in the database)

## Not built yet
Groups, file attachments, calls, read receipts, and server-side enforcement of the Privacy settings.

## Anonymous chat: what the backend must do
- Never store the anonymous session, its messages, or who was matched with whom once the chat ends.
- Do not log matches.
- Write to the database only when BOTH students accept a contact request. Then create a normal conversation.
- A waiting request stores only the two ids and is deleted when it is answered or withdrawn.