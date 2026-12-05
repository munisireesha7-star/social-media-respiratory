# Connectly

Connectly is a full-stack social application with a plain HTML/CSS/JavaScript frontend, an Express API, and SQLite persistence. It includes account registration and login, a protected feed, posts with images, likes, comments, profiles, follows, Explore, notifications, and private messages.

The root `public/index.html` is a Closeby-themed authentication UI prototype. Its sign-in, sign-up, social login, and password reset controls are not connected to the Connectly account API; the existing functional Connectly login remains at `/login.html`.

## Project structure

```text
Connectly/
├── .env.example
├── .gitignore
├── README.md
├── database.js
├── package.json
├── railway.json
├── server.js
├── data/                         # Local runtime data; Railway uses the mounted /data volume
├── middleware/
│   ├── require-authentication.js
│   └── require-csrf-token.js
├── public/
│   ├── forgot-password.html
│   ├── home.html
│   ├── icons.svg
│   ├── index.html
│   ├── login.html
│   ├── register.html
│   ├── feed.html
│   ├── explore.html
│   ├── profile.html
│   ├── notifications.html
│   ├── messages.html
│   ├── css/
│   │   ├── closeby-auth.css
│   │   └── style.css
│   └── js/
│       ├── app.js
│       ├── auth.js
│       ├── closeby-auth.js
│       ├── explore.js
│       ├── forgot-password.js
│       ├── feed.js
│       ├── messages.js
│       ├── notification-indicator.js
│       ├── notifications.js
│       ├── profile.js
│       └── ui.js
├── routes/
│   ├── auth.js
│   ├── explore.js
│   ├── feed.js
│   ├── index.js
│   ├── messages.js
│   ├── notifications.js
│   └── profiles.js
├── scripts/
│   └── verify-database.js
├── uploads/                      # Local uploads; Railway stores these under /data/uploads
└── utils/
    ├── image-files.js
    └── storage-paths.js
```

## Requirements

- Node.js 22 or later and npm
- Visual Studio Code (recommended)

## Install and configure

Run these commands in the project folder using the VS Code PowerShell terminal:

```powershell
node --version
npm --version
npm install
Copy-Item .env.example .env
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
npm audit
```

Use Node.js 22 or later. If Node.js was just installed and `node` or `npm` is not recognized, open a new terminal or restart VS Code so it reloads the updated PATH.

Copy the generated secret into `.env` as the value for `SESSION_SECRET`. Keep it private and do not commit `.env`. The example file sets `PORT=3000` and `NODE_ENV=development`; change these only if needed. The server refuses to start if the session secret is missing or shorter than 32 characters.

The dependency tree uses audited overrides for `tar`, `glob`, and `@tootallnate/once`. Use Node.js 22 or later because the pinned `tar` version requires it.

## Database setup

The application creates `data/connectly.sqlite` and its required tables on startup. It also creates a separate SQLite session store at `data/sessions.sqlite`. The app database contains `users`, `posts`, `comments`, `likes`, `followers`, `notifications`, `conversations`, and `messages`.

Initialize and verify the schema before starting the server:

```powershell
npm run db:verify
```

The verifier checks required tables, primary/unique keys, foreign keys, foreign-key enforcement, and referential integrity. Older databases with `post_likes`, `post_comments`, or `user_follows` are migrated to the current table names when the application opens them.

## Run the application

Development mode (automatic restart on file changes):

```powershell
npm run dev
```

Standard mode:

```powershell
npm start
```

Open <http://localhost:3000>. Register or log in, then use the protected feed. Uploaded JPEG, PNG, and WebP images are limited to 5 MB and are served only to authenticated users.

For production, set `NODE_ENV=production`, use a long random `SESSION_SECRET`, and serve the application over HTTPS so session cookies are marked `Secure`.

## Deploy to Railway

The application and frontend are served by the same Express service. Frontend API calls use relative `/api/...` URLs, so they automatically use the deployed Connectly host; no localhost URL or separate backend URL is configured.

1. Push this project to a GitHub repository and create a Railway project from that repository. Do not include `.env`, `data/*.sqlite`, uploaded files, or `node_modules` in Git.
2. In the Railway service, add a **Volume** and set its mount path to `/data`. The application stores `connectly.sqlite`, `sessions.sqlite`, and uploaded images in this volume.
3. Add these service variables in Railway's **Variables** section:

   | Variable | Value |
   |---|---|
   | `NODE_ENV` | `production` |
   | `SESSION_SECRET` | Generate a unique secret as described below |
   | `CONNECTLY_DATA_DIR` | `/data` |
   | `PORT` | Leave unset; Railway injects the port |

   Generate a secret locally with `node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"` and paste the output directly into Railway's `SESSION_SECRET` variable. Never put the value in source control, this README, logs, or chat. The server requires at least 32 characters and refuses to start in production without `CONNECTLY_DATA_DIR`.
4. Deploy the service. `railway.json` configures `npm start`, automatic restart on failure, and the `/api/health` health check. Railway must report the health check as successful before the deploy is considered ready.
5. In Railway's **Networking** settings, generate a public domain. Railway provides HTTPS for its generated domain. Use the `https://` URL, register a test account, and verify `/api/health` returns `{"status":"ok","app":"Connectly"}`.
6. Run the production checks below, including creating a post and image, restarting the Railway service, then logging back in and confirming the post and uploaded image are still present.

The existing production configuration sets HTTP-only, same-site, secure session cookies, trusts Railway's TLS proxy, and enables HSTS and the other security headers. Use one service replica with SQLite and this volume; SQLite and a Railway volume are not a multi-replica shared database. Configure and test backups for the volume separately.

## API route reference

All feature API routes are mounted under `/api`. Protected feature routes require authentication; health, CSRF-token, session-status, registration, login, and logout endpoints follow their respective public/session rules. State-changing routes require the session CSRF token in `X-CSRF-Token`.

| Area | Routes |
|---|---|
| Health | `GET /api/health` |
| Authentication | `GET /api/auth/csrf-token`, `GET /api/auth/me`, `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout` |
| Feed and posts | `GET /api/feed`, `GET /api/feed/posts?page=1&limit=30`, `POST /api/posts`, `PUT`/`DELETE /api/posts/:postId/like`, `GET`/`POST /api/posts/:postId/comments`, `DELETE /api/posts/:postId/comments/:commentId` |
| Profiles and follows | `GET /api/profiles/:username`, `GET /api/profiles/:username/followers`, `GET /api/profiles/:username/following`, `PUT /api/profiles/me`, `PUT`/`DELETE /api/profiles/:username/follow` |
| Explore | `GET /api/explore`, `GET /api/explore/search?q=...` |
| Notifications | `GET /api/notifications`, `GET /api/notifications/unread-count`, `POST /api/notifications/:notificationId/read`, `POST /api/notifications/read-all` |
| Private messages | `GET /api/messages/users?q=...`, `GET /api/messages/conversations`, `POST /api/messages/conversations`, `GET`/`POST /api/messages/conversations/:conversationId/messages`, `GET /api/messages/unread-count` |

Profile and cover images are uploaded with `PUT /api/profiles/me` using multipart form data. The profile, cover, and post upload handlers limit file size and verify the actual image signature, not just the filename or browser-provided content type.

Feed pages at `GET /api/feed/posts` accept a 1-based `page` (default `1`) and `limit` (default `30`, maximum `50`). The response contains `posts` and `pagination` with `page`, `limit`, `hasMore`, and `nextPage`; this lightweight endpoint avoids reloading feed sidebar data for each batch. The initial `GET /api/feed` response remains unchanged apart from additive pagination metadata. The comments endpoint keeps its original unpaginated response when called without query parameters. To retrieve older comments in batches, pass `beforeCreatedAt`, `beforeId`, and an optional `limit` (maximum `50`); the response includes `pagination.hasMore` and a `nextCursor`. The UI initially shows the latest three comments and loads older batches as requested.

## Testing

There is currently no automated feature/integration test suite or `npm test` script in this project. `npm run db:verify` tests the database schema and referential integrity only; it does not test authentication or the feature APIs. Use the following manual end-to-end checklist after installing dependencies and starting the app.

During the latest verification, `npm audit` reported **0 vulnerabilities**. Database verification, registration and login/logout, protected-route checks, feed/comment pagination, likes, follows, and messaging passed. A valid PNG upload succeeded; an anonymous upload and spoofed image content were rejected. JavaScript syntax checks and an HTTP health check also passed. Clean-install SQLite native compilation and production HTTPS/HSTS behavior have not been verified.

### Smoke and authentication

1. Run `npm run db:verify`, then `npm run dev`.
2. Visit `/api/health`; expect HTTP 200 and a JSON `status: "ok"` response.
3. Visit `/api/feed` in a signed-out browser; expect HTTP 401. Visit `/feed`; expect a redirect to login.
4. Register a first account. Try registering the same username or email again; expect a validation/conflict message.
5. Log out, log back in, refresh, and confirm the session persists.
6. Log out again and confirm protected pages no longer open without signing in.

### Feature flow with two accounts

Use two browser profiles or a private window so the accounts have separate sessions.

1. **Profile:** Edit the first account's name, username, bio, profile picture, and cover image. Refresh and verify the saved values. From the second account, open the profile, follow it, unfollow it, and check both follower lists and counts. Confirm self-follow is rejected.
2. **Posts and images:** Create a text post and a post with a JPEG, PNG, or WebP image. Confirm each appears in the feed and profile after refresh. With more than 30 posts, use “Load older posts” and confirm each post appears once. Try an unsupported image and an image larger than 5 MB; expect a visible validation error.
3. **Likes and comments:** From the second account, like and unlike the first account's post and confirm the counts update without duplicates. Add more than 23 comments, load multiple older comment batches, and verify chronological order. Delete a comment as its author and confirm a different account cannot delete it.
4. **Explore and search:** Search by username and full name. Clear the query, follow a search result, and verify the follow state and count update.
5. **Notifications:** Like, comment on, and follow the first account from the second account. Verify corresponding notifications, unread indicators, individual mark-as-read, mark-all-as-read, and links to the related profile or post.
6. **Messages:** Search for the other account, start a conversation, send messages in both directions, and verify timestamps and unread counts. Open the conversation to mark messages read. Confirm a third account cannot access either participant's conversation by substituting its conversation ID in the API URL.
7. **Database:** Run `npm run db:verify` again after the feature flow. Restart Connectly and confirm the test records persist.

### Responsive layout

Use browser developer tools to inspect `/`, `/login.html`, `/register.html`, `/feed`, `/explore`, `/profile`, `/notifications`, and `/messages` at mobile widths (for example 390 px) and desktop widths (for example 1440 px). Check navigation, forms, cards, dialogs, image previews, chat panels, and horizontal overflow.

## Implementation notes

- Passwords are stored as bcrypt hashes; sessions are stored in SQLite.
- SQLite queries bind user-provided values. Username/email uniqueness is case-insensitive.
- Likes and follows have composite keys to prevent duplicates. Foreign keys cascade dependent records; notification post references are set to `NULL` when a post is removed.
- Comment deletion checks ownership. Conversation routes check participant membership.
- Like, comment, and follow notifications are created by SQLite triggers.
- Message and notification navigation badges poll every 30 seconds. The visible messages inbox refreshes conversations every 15 seconds (or its active conversation and unread counts); polling pauses while the tab is hidden and refreshes when it becomes visible.
- Feed and profile post images use native lazy loading and asynchronous decoding to defer off-screen image work.
- Explore, profiles, notifications, and messages load from their Express APIs; the UI does not use mock records as a substitute for persisted feature data.

## Security audit and performance

- The initial dependency audit found 12 affected package entries (1 critical, 3 high, 6 moderate, and 2 low), primarily in the SQLite build/install dependency tree. The critical finding included vulnerable `tar@6.2.1`.
- Dependencies were updated with non-forced `npm audit fix`; pinned transitive overrides resolve `tar` to `8.0.2`, `glob` to `14.0.6`, and `@tootallnate/once` to `2.0.1`. `npm audit fix --force` was not used.
- The final `npm audit` result is **0 vulnerabilities**. There are no known outstanding npm audit findings at this verification; rerun `npm audit` after dependency changes.
- Express sends a Content Security Policy and security headers, disables `X-Powered-By`, and enables HSTS only in production. Sessions use HTTP-only, same-site cookies (secure in production); state-changing requests require CSRF tokens, and authentication routes are rate-limited.
- JSON request bodies are size-limited. Upload handlers restrict size and accepted image types and verify image signatures. Uploaded files are served only to authenticated users.
- Older feed posts use a separate paginated endpoint; older comments use cursor pagination. Message polling is reduced and pauses while the browser tab is hidden. Images are lazy-loaded and asynchronously decoded.
- The installed SQLite native module and database operations were tested in this environment. A clean-machine native rebuild/compile fallback was not tested; production TLS and HSTS must be validated in the deployment environment.

