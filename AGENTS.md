# AGENTS.md

Pictures and videos from small text files, for agents (houses, furniture, people, SVG, pages of code): a library, a command, a daemon and an MCP server over the same code.
This file is for working **on** formshot; for using it, `README.md`. What was decided and why, the page contract, the
daemon's protocol and what comes later: `docs/design.md`.

## Commands

```bash
bun install
bun test                      # all tests, in software and off screen; one file: bun test test/house.test.ts
bun run typecheck             # bun check
bun run lint                  # warnings fail
bun run fmt                   # single quotes, no semicolons, 120 columns
bun run build                 # dist/ with types (bun build --dts) and the command dist/cli.js
bun src/cli.ts villa.house.json --view south -o out/villa.png    # out/ is git-ignored
bun src/cli.ts daemon stop    # after a change in src/: a running daemon still has the code from before
```

`pages/` is bundled for every job, so a change there counts at once, also in a daemon that runs.

## Layout

- `src/contract.ts`: what a page entry and formshot have to do with each other (types only).
- `src/request.ts`: from what somebody writes (`Request`) to a `Job`: reads the files, finds the kind. `src/words.ts` makes
  a request of the command's words. `src/kinds.ts`: how to know a kind by its file; nothing else outside `pages/` knows one.
- `src/studio.ts`: draws jobs: the queue, the time limit, the browsers, the scenes that are kept. Below it `browser.ts` (which
  one, with which flags), `bundle.ts` and `libs.ts` (the entry with the right formhouse, formfolk and three), `scene.ts` (one
  page with one thing in it), `page-files.ts` (all a page can load; `root-of.ts`: from which folder), `sheet.ts` (where each picture goes, labels).
- `src/over.ts`: the drawing a picture is laid over, as it is read; `pages/over.ts` compares the two in the page.
- `src/clip.ts`: which frames and stills a clip has, and its bounds. `src/video.ts`: the files of an answer.
  `src/temporary.ts`: the names of clips that nobody named.
- `src/film.ts`: a film file as far as it is not the house's matter: what it shows, its size. `src/read.ts`: texts and files.
- `pages/`: code for the browser, shipped as it is. `runtime.ts` is in every page; `film.ts` (the encoder) is a script of its own
  that only a page with a clip loads, and a daemon bundles it once: after a change there stop it; `house.ts`, `piece.ts`, `scenery.ts` (with `scenery-map.ts`, `-views.ts` and `-stage.ts`) and `person.ts` are the kinds, `house-film.ts`
  plays formhouse's films, `studio.ts` is the room with lamps in which people and pieces stand. `svg.ts` with `svg-stage.ts` (the frame in which nothing runs), `svg-time.ts` (what moves, set to a second)
  and `svg-clip.ts` (formmotion's page); `formmotion.ts` makes formmotion's sources into one of these.
- `src/daemon/`: `place.ts` (the socket), `lock.ts` (only one daemon), `server.ts`, `client.ts` (asks, and starts one), `protocol.ts`.
- `src/shoot.ts`: with the daemon or without. `src/facts.ts`: the facts as text. `src/mcp.ts` with `src/for-model.ts` (the size of
  its picture), `src/cli.ts`.
- `evals/legibility.ts`: how small text may be for models to read it, asked through `agentpool-mcp`; costs quota, so only when
  asked for. Result: `docs/legibility.md`.
- `src/guide.ts`: the texts of `--help` and of the tool. They are the product as much as the code: keep them short and true, and
  change them with the views of a kind.

## Rules

- Bun does everything: install, tests, lint, format, type check, the package build. No Node-only scripts, no `tsc`.
- Runtime dependencies are `playwright-core`, `yaml`, `three`, `mediabunny` (videos; MPL-2.0, so it stays a dependency
  and no part of it is copied in here) and the two libraries, nothing else.
- All versions are ranges, so `bun update --latest` moves them; what fixes them is `bun.lock`, which is committed, and CI installs
  with `--frozen-lockfile`. After an update of formhouse, formfolk or three look at a house, a piece, a scenery and a person.
- The core knows no houses and no people. What a kind can do is in its page entry.
- What is wrong is said with what to write instead. A file with errors is not drawn as something else.
- Same input, same picture in software. `look` must not depend on what was drawn before.
- Never a window, never `--no-sandbox`, no network for a page, no open port.
- A clip never goes by the clock: each frame is asked for its second.
- A page can hang or crash: everything that waits for one goes through `Scene`, which hears of its end.
- What a file brings along never runs: an SVG is shown in a frame without scripts, formmotion's page draws in one that reaches nothing.
- A page is sent files of one folder, checked on the real path. Only the caller widens it (`root`), never a page.
- Asking the daemon has to stay light: what draws (`studio.ts`, `playwright-core`, `mcp.ts`, `daemon/server.ts`) is only
  reached by `await import(…)`. `playwright-core` alone takes a second to load.
- Write to stdout with `say` and wait for it: `process.exit` cuts off what a pipe has not taken yet.
- `Bun.spawn` gives a child the environment this process began with: pass `env: process.env` for the one it has now.
- Tests run in software (CI has no card) with small pictures, and set `FORMSHOT_DIR`, so they never meet a daemon in use.
- English. Relative imports in `src` end in `.js`. Comments are plain sentences and only where they say something the code
  doesn't. Short modules, small functions.
- User-visible changes get a line under `[Unreleased]` in `CHANGELOG.md`. A new version goes into `server.json`, too.

## Specs

| Spec | URL | Targets | Code | Update check |
| --- | --- | --- | --- | --- |
| MCP | https://modelcontextprotocol.io/specification | `NEWEST`, `OLDER` in `src/mcp.ts` | `src/mcp.ts` | the list of revisions |
