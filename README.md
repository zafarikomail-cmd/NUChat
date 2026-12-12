# NUChat V1: frontend prototype
Demo only: no backend, no real accounts, no messages are delivered.
Everything you type is saved in your own browser only (localStorage).

Run: open `index.html` in a browser, or run `python -m http.server 8000` in this folder and open http://localhost:8000/. The index page opens the app at `login.html`.

Log in with any @nutech.edu.pk email and any password (a demo account is made for that email).
Or create an account: any 6 digits work as the code, because no email is sent.

Pages: `login.html` (log in, sign up, 6-digit code, forgot password, new password), `chat.html`, `groups.html`, `profile.html`, `settings.html`.
In New chat, try the demo NUChat IDs 6318470259 and 5839201746.

`backend-later/` holds the earlier Supabase code. The frontend does not use it.

## Anonymous chat: what the real backend must do
The frontend keeps a live anonymous chat only in memory. Skipping someone (Next, End, Back, a new search, reload, closing the tab) removes them completely: no messages, no id, no Active/Requests/Archived entry, no unread dot. No blocked list is kept for skipping.
Only two things may stay: people you added as contacts (they become normal contacts), and contact requests that are still waiting (a waiting request keeps no messages).

The real backend must do the same:
- Never store the anonymous session, its messages, or who was matched with whom, once the chat ends. Keep the live chat in a short-lived store (for example a realtime channel with no table behind it) and delete it on Next, End, disconnect or time-out.
- Do not log matches.
- Write to the database only when BOTH students accept a contact request. Then create a normal conversation (members, messages) for them.
- A waiting request stores only the two ids and is deleted when it is answered or withdrawn.
