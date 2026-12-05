# Lords of Catan — Family Leaderboard

A Catan-themed leaderboard for Gurshaan, Sahibjot, Gurman and Nirmal.

Without any setup it saves on the one device you use. Follow the steps below once to share
one live leaderboard across everyone's phones.

## 1. Create the database (Firebase, free)

1. Go to <https://console.firebase.google.com> and sign in with a Google account.
2. **Add project** → name it anything (e.g. `catan-leaderboard`) → you can turn Google Analytics off → **Create**.
3. In the left menu: **Build → Realtime Database → Create Database** → pick a location → **Start in locked mode** → **Enable**.
4. Open the **Rules** tab, replace everything with the contents of [`database.rules.json`](database.rules.json), and click **Publish**.
5. Go to **Project settings** (gear icon) → **General** → under *Your apps* click the **`</>`** (Web) icon →
   give it a nickname → **Register app** (skip Firebase Hosting).
6. It shows a `firebaseConfig = { ... }` block. Copy those values into [`firebase-config.js`](firebase-config.js).
   Make sure `databaseURL` is filled in — if it's missing, copy it from the top of the Realtime Database page.

## 2. Put the site online (GitHub Pages, free)

1. Commit and push these files to the `main` branch of this repo.
2. On GitHub: repo **Settings → Pages** → *Source*: **Deploy from a branch** → branch `main`, folder `/ (root)` → **Save**.
   (Pages on a free account needs the repo to be public. That's fine: the code holds no secrets.)
3. After a minute the site is at `https://<your-username>.github.io/CatanLeaderBoard/`.

## 3. Share the family link

1. Open the site once. It creates your family's board and adds `#board=...` to the address.
2. Open ⚙️ → **🔗 Copy family link** and send that link to everyone.
3. Everyone opens **that link** once (and adds it to their home screen). After that, the plain site address remembers the board too.

The `#board=...` part is the key to your data — only share it with family. Anyone who opens the
site without it gets their own empty board, not yours.

The pill next to *Log a Game* shows **● Live** when connected. When anyone logs a game and takes
the lead, the new-leader animation plays on every phone that has the site open.

If you already logged games on one device before setting this up, open the family link on that
device first: its games are uploaded automatically when the cloud board is still empty.
