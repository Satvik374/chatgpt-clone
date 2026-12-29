# ChatGPT front-end replica

A pixel-measured rebuild of ChatGPT's web UI, built for study. Plain HTML, CSS and JavaScript.
No framework, no build step, no npm packages.

Every page, menu and button in the replica is wired and keeps its state in the browser. Chat replies
and images come from any OpenAI-compatible API through a small Node server, so the API key stays on
the server and never reaches the page.

![Signed-in home, captured at 1440 px](clones/chatgpt/shots/app-home-1440.png)

## How it was built

The interface was reconstructed by observing the rendered public pages in a browser: computed styles,
box sizes and screenshots. No HTML, CSS, JavaScript, fonts or image files were taken from the original
site. The measurements and the comparison report are in
[clones/chatgpt/DESIGN.md](clones/chatgpt/DESIGN.md) and
[clones/chatgpt/REPORT.md](clones/chatgpt/REPORT.md).

## Quick start

```bash
cp .env.example .env      # add OPENAI_API_KEY, or set OPENAI_REQUIRE_KEY=false for a local model
node server.mjs
# open http://localhost:3000
```

Node 18 or newer is needed (the server uses the global `fetch`). There is nothing to install.

## What works today

| Area | State |
| --- | --- |
| Logged-out home, sign-in and sign-up pages | Works, all three pages match the measured layout |
| Signed-in shell: sidebar, greeting, composer, suggestions | Works |
| Conversation threads with streaming replies | Works with a configured provider |
| Image prompts (`Create an image of …`, `Draw …`) | Works when `OPENAI_IMAGE_MODEL` is set, else answers in text |
| Explore (GPTs), My GPTs, Library, Scheduled, Plugins, Skills, Projects, Settings, Search, Images, Research | Works, each one stores its data in the browser |
| Temporary chat | Works, the thread is not saved |
| Dictation and read-aloud | Works through the browser speech APIs, where the browser has them |
| Real accounts and OpenAI sign-in | Not built. Sign-in is local to this browser only |

The chat list, projects, plugins, skills and settings are saved per account in `localStorage`.

## Provider configuration

Replies and image generation go through any **OpenAI-compatible** API. The endpoint is set in `.env`
and may be a root base URL or a full endpoint:

```bash
OPENAI_API_KEY=sk-...
# a base URL …
OPENAI_BASE_URL=https://api.openai.com/v1
# … or a full endpoint
# OPENAI_BASE_URL=https://api.openai.com/v1/chat/completions

OPENAI_MODEL=gpt-4o-mini
OPENAI_IMAGE_MODEL=gpt-image-1   # leave empty to disable image generation
OPENAI_REQUIRE_KEY=true          # false for a keyless local server
PORT=3000
HOST=127.0.0.1                   # bind address; the API is local-only by default
# ALLOW_REMOTE_API=true          # let same-site browsers on other devices use the API
```

Tested with OpenAI, OpenRouter, Groq, Together, Ollama (`http://127.0.0.1:11434/v1`), LM Studio
(`http://127.0.0.1:1234/v1`), vLLM and similar.

The static server only serves an allowlist: the three pages plus `css/`, `js/` and `assets/`. `.env`,
`server.mjs`, `worker.js`, `tests/` and the `clones/` captures are never served. `/api/chat`,
`/api/images` and `/api/config` answer loopback or same-site requests only, so another website cannot
spend your key through your browser. The server binds `127.0.0.1` by default. Set `HOST=0.0.0.0` with
`ALLOW_REMOTE_API=true` to reach it from another device on your network. There is no server-side
authentication, so anyone who can reach it can spend the key.

| Endpoint | What it does |
| --- | --- |
| `POST /api/chat` | Streams a reply as server-sent events. Body: `{ messages, system?, think? }`. Providers that ignore `stream` and answer with plain JSON are handled too |
| `POST /api/images` | Generates an image with `OPENAI_IMAGE_MODEL`, stores it under `data/images/` and returns a same-origin URL so it survives a reload |
| `GET /api/config` | Reports the configured model and provider, never the key or the base URL |

## Tests

```bash
node --test tests/*.test.mjs
```

16 tests. They cover the markdown renderer (tables, task lists, strikethrough, code, links, raw HTML
stays inert), the static server and its aliases, path traversal and the file allowlist, the
same-site API check, and the worker's config route.

## Pages and routes

| Route | Surface |
| --- | --- |
| `/` | Logged-out home: sidebar, centred composer, suggestion chip, legal footer |
| `/auth.html`, `/auth.html?mode=signup` | Sign-in / sign-up: social buttons, email step, password step |
| `/app.html#/` | Signed-in home: greeting, composer, suggestions, temporary chat |
| `/app.html#/c/<id>` | Conversation thread with streaming replies |
| `/app.html#/gpts` | Explore: search, category tabs, featured and trending GPTs |
| `/app.html#/gpts/finances`, `maps`, `images`, `canva` | Explore category pages |
| `/app.html#/my-gpts` | My GPTs, including a create flow |
| `/app.html#/library` | Library: upload, tabs, search, filter, preview, favorites, download |
| `/app.html#/scheduled` | Scheduled tasks: create, list, remove, filter |
| `/app.html#/plugins`, `#/plugins/skills` | Plugins and skills: install/remove, details, collapse, search |
| `/app.html#/projects` | Projects: create a project and open its chats |
| `/app.html#/settings/account` | Settings shell with every sidebar section and editable values |
| `/app.html#/search` | Chat search overlay (also `Ctrl/Cmd+K`) |
| `/app.html#/images` | Generated image library |
| `/app.html#/research` | Deep research entry |

Every page is wired: chats can be renamed, shared (link copied), retried, rated, read aloud and
deleted. Composers attach text files, dictate through the browser and toggle "Think" and spoken
replies. Library files can be uploaded, previewed, favorited, downloaded and deleted. Plugins, skills,
projects, GPTs and scheduled tasks persist, and settings values are saved per account.

## Sign-in

Sign-in is **local to this browser**. A demo email is prefilled in `js/config.js`; any non-empty
password completes the flow and creates a session in `localStorage` (`cg.session`). Passwords are
stored as a SHA-256 hash in `cg.accounts` and are never sent anywhere. No OpenAI credentials are
involved or accepted. Each account gets its own chats, images, library, projects, plugins and
settings. "Delete" on the Account settings page removes that account's local data.

This is not a way to sign in to a real ChatGPT account. The replica has no server-side
authentication and does not collect or transmit passwords.

## Publishing (Freebuff Sites)

The hosted build runs the same UI from `dist/` plus [worker.js](worker.js), a Workers port of the API
routes: streaming chat, image generation stored in R2, and `GET /api/config`.

```bash
rm -rf dist && mkdir dist
cp index.html auth.html app.html dist/
cp -r css js assets dist/
```

Deploy [deploy.json](deploy.json), then add `OPENAI_API_KEY` (and optionally `OPENAI_BASE_URL`,
`OPENAI_MODEL`, `OPENAI_IMAGE_MODEL`) under Sites → Secrets. The local `node server.mjs` flow is
unchanged.

The worker rejects cross-site and origin-less API calls, which stops drive-by websites, but it is not
authentication. A public deployment can be spent on by anyone who finds it, so keep platform access
control in front of it unless that is what you want (`ALLOW_CROSS_SITE_API=true` turns the same-site
check off for a deliberate public API).

## Structure

```
index.html, auth.html, app.html   pages
css/                              tokens, base, home, auth, app, pages
js/                               content (all copy), icons (authored SVG), app, auth, copy,
                                  markdown (escape-first renderer: tables, task lists,
                                  strikethrough, code, links; unit-tested in tests/)
server.mjs                        static server + streaming chat and image proxy
worker.js                         Workers port of the API routes
assets/mark.svg                   authored brand mark / favicon
data/images/                      generated images (git-ignored)
clones/chatgpt/                   DESIGN.md, REPORT.md, reference captures, shots, diffs
```

All user-visible copy lives in `js/content.js`.

## Notice

This is a study replica of another product's interface. The ChatGPT name and the visual design belong
to OpenAI. The replica is not affiliated with or endorsed by them. Replace the brand name, copy and
marks before using it publicly. The logo-like mark and every icon here are original drawings.
