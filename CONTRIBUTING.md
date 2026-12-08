# Contributing to Clip Cutter

Thanks for wanting to help! Every contribution counts: code, translations, docs, bug reports and ideas.
First PR ever? You're welcome here too, and issues labelled
[`good first issue`](https://github.com/Sliim-Bouzidi/ClipCutter/labels/good%20first%20issue) are a good place to start.

## Ways to help

- **Translate the site** into your language (no coding needed beyond editing a JSON file).
- **Fix a bug** or pick an issue labelled `good first issue` or `help wanted`.
- **Improve the docs**: if something in the README confused you, it will confuse others.
- **Report a bug**: open an issue with the video URL type (YouTube, Twitch, Kick…), the times you entered,
  what you expected and what happened.

Before starting something big, open an issue first so we can agree on the approach.

## Run it locally

You need [Docker](https://docs.docker.com/get-docker/) with Compose.

```bash
git clone https://github.com/<your-username>/ClipCutter.git && cd ClipCutter
cp .env.example .env    # set SECRET_KEY to a long random value
docker compose up --build
```

Open http://localhost:3000. Generate a `SECRET_KEY` with
`python -c "import secrets; print(secrets.token_urlsafe(48))"`.

**Working on the website only?** Keep `docker compose up` running for the API, and run the site with hot reload:

```bash
cd web
corepack enable pnpm
pnpm install
pnpm run dev
```

## Project layout

| Folder            | What's inside                                                        |
| ----------------- | -------------------------------------------------------------------- |
| `web/`            | The website (Next.js, TypeScript)                                    |
| `backend/clipper` | API (FastAPI) and the worker that downloads and cuts (yt-dlp, ffmpeg) |
| `backend/tests`   | Backend tests (pytest)                                               |
| `docs/`           | Architecture notes and images                                       |

## Run the tests

```bash
# backend, inside Docker (includes real ffmpeg encodes)
docker compose run --rm --no-deps api test

# website: tests, types and build, the same as CI
cd web && pnpm install --frozen-lockfile && pnpm test && pnpm run build
```

CI runs these on every pull request, so it's worth running them before you push.

## Making a pull request

1. Fork the repo and create a branch: `git checkout -b fix-time-parsing`.
2. Keep the PR focused on one thing. Small PRs get reviewed and merged faster.
3. Add or update a test when you change behaviour.
4. Write a clear title and say *why* in the description. Link the issue (`Fixes #12`).
5. Open the PR. A maintainer usually replies within a day or two.

Don't worry about getting everything perfect: we'll help you get it over the line.

## Translations

Translations are the easiest way to make a first contribution. Look for issues titled
**"Translate the site into …"**. Each language is one file; copy the English file, translate the values
(not the keys) and open a PR. Please translate yourself rather than pasting machine translation unchecked:
native speakers will read it.

## Code style

- TypeScript in `web/`, Python 3 in `backend/`. Follow the style of the code around you.
- Keep user-facing text short and plain.
- Never show a real streamer or channel in screenshots, demos or test fixtures: use placeholders.

## License

Clip Cutter is licensed under the [AGPL-3.0](LICENSE). By contributing, you agree that your contribution is
released under the same license.

## Be kind

Be respectful and patient with each other. Harassment or personal attacks aren't tolerated.
