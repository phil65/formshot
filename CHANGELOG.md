# Changelog

## [Unreleased]

- A sheet of more than 24 versions of a scenery grows each once: 25 small villages take 1.5 s and not 17.
- An SVG whose stylesheet is missing, imports itself or is switched off is drawn, where it ran into the time limit; what is missing is
  named in the warnings. One that is slow is waited for.
- `--at` goes with a page entry of your own, and `--row` refuses what has no fields (`null`, `sit`, a list).
- What could only crash says what is wrong: a film's size beyond 16 to 8192, an SVG without a height, no people at all, an unknown field
  in the view of a film, a `before` that is no JSON.
- `formshot daemon stop` fails, with the process, when the daemon goes on; `FORMSHOT_DIR` may be a relative path.
- Each MCP server has its own temporary clips, removed when that server ends and not only with its process; once ended it
  neither reads nor writes.
- `formshot old.scenery.yaml` draws a place that formhouse grows, a village or a city: `--view map` is its plan, north up, with ways,
  plots, fronts and heights, without building anything; `above`, a side, `square` and the ids of ways, plots and things look at it in 3D,
  with `time: evening` or `night` as well. `layout` has streets and plots alone, without growing a house, and with `before` what they were
  before a change; `mill-lane:40` looks along a way from its 40th metre. Rows are other versions, `--row '{seed: 2}'`: ten villages as maps take 2 to 3 seconds. The facts have what
  formhouse says of the place, its warnings, and for each version houses, plots, seconds and triangles.
- `{focus: fountain, alone: true}` draws something that stands outside in a scenery by itself.
- `--root-as /files` (`rootAs`): what the files themselves call the root, for those of a workspace like contexter's.
- A project can take formshot from GitHub: Bun runs its sources, nothing has to be built.
- The facts as text name the graphics card and the browser only when there was no card.
- `--lib` (`lib`) with a checkout takes its sources, `src/x.ts` for `dist/x.js`: it needs no build any more, and no picture shows
  what the code was before the last change.
- `formshot chair.prop.ts` draws a piece of furniture by itself, from the program that formhouse makes it of: from the front, the right and
  a corner, or `--view front,back,left,right,above,three-quarter`, straight on, without perspective and at one scale. Rows set `options`,
  `seed`, a `look` or `grey: true`. The facts have its size, its parts, its options with their ranges and what formhouse's `checkProp` finds,
  with the lines. Such a file was run as a page of code before, which it isn't.
- A row of a piece may say what stands open: `open: true` for all doors, drawers and lids, `0.5` for half, names, or each so far. The facts
  name what opens.
- A page entry of your own can say which `views` are shown when nobody asks for any.
- A row that switches something on is called by its name (`grey`, not `true`).
- `{focus: sofa, alone: true, from: east}` is one picture from the east. `from` was ignored without a word; without it, it is the
  front and the back as before.
- `--wrap N` counts the views when a sheet has one row, with and without `--across`: `--view a,b,c,d --wrap 2` is two by two. With
  `--across` that was a strip one picture wide, without it nothing.
- formfolk 0.12 comes with formshot: people `jog`, `run` and `sprint` (`--order 'go: {to: [0, 0, 20], gait: sprint}'`; `run` is
  faster than it was, the old one is `jog`), hands have a thumb and fingers that close, and `--shading toon` draws them with
  flat paint and an ink line. formhouse 0.28 comes with it, too: parts that repeat, wheels, cloth, and grass with blades around a camera near it.
- `--over sheet.png` (`over` in a request and in the MCP tool) lays each picture over a drawing: both figures are found before
  their backgrounds and brought to one scale and place; what only the drawing has is cyan, what only the picture has red, and
  the answer says how far the figures agree. A part of a sheet: `sheet.png@left,top,right,bottom`. An earlier picture of the
  same thing is a drawing, too: what a change did.
- `formshot arch.svg --at 0,1.5 -o arch.png` and `-o arch.mp4`: SVG is a kind, still or moving (SMIL, CSS animations), in its own size,
  each second set and not filmed. So is the page that formmotion makes of a clip (`x.html`), with its own size, length and
  frames a second. No script in them runs and nothing is loaded but files of their folder. With `--lib` naming a formmotion that is
  built its sources (`x.draw.yaml`, `x.clip.js`) are drawn at once.
- An SVG that builds itself up is shown, when no second is asked for, at the second where that is done, not at an empty
  second 0; the answer names it.
- What knows its end needs no `--clip`: `-o x.mp4` is all of it. For a page entry of your own: `size`, `fps` and `goesOn` say
  what it is made for, and `host.photograph` gives a picture of what the page shows.
- formfolk 0.8 comes with formshot: people run, start and stop with a shift of weight, roll their feet and stand on slopes
  as it moves them now, step back and aside to a place near them (`--order 'go: {to: [0, 0, -0.4]}'`) and turn on the spot
  in four steps; tops hang, and long hair stays whole when head or trunk turn. A way takes about a second longer than
  with 0.2; `--order 'go: {to: [0, 0, 4], seconds: 6}'` gives it its time. A person who says `look: puppet` is drawn as
  a simple round figure.
- formhouse 0.13 comes with formshot: a house can name one of its 18 standard pieces (`from: sofa`) without a file.
- Codex sees the MCP tool: a discovery (`server/discover`, MCP 2026-07-28) now says `resultType`, `ttlMs` and `cacheScope`,
  which Codex's client requires; without them it dropped the server without a word.
- The project begins: `formshot villa.house.json --view south-east,ground -o villa.png` draws a house (formhouse), one or
  several people (formfolk), or a page of code, on the graphics card when there is one, and says what is in the picture.
- Several views and rows (poses, faces, seconds) come as one sheet.
- `--clip 0..3 -o walk.mp4`: a video of people who do something, or of a page that moves (`moves: true`), as MP4 (H.264) or WebM
  (VP9), and a sheet of stills beside it. Each frame is drawn for its second.
- `formshot tour.film.yaml -o tour.mp4`: a film of a house (formhouse's `film()`, as a file, as keys in place, or one that the
  house keeps) as a video, drawn by formhouse, with stills at its keys, what formhouse finds wrong with its way, and from when
  to when it is nearly black. `--at 4.5` shows a single second. Houses come from formhouse 0.12.
- A daemon keeps the browser and the built scenes, so a second look at the same thing costs only the picture. The first who
  asks starts it; it ends after ten minutes without work.
- `formshot mcp`: an MCP server over stdio with one tool, `take_picture`. Its picture has a size that models take; `save` writes the whole one.
- `shoot(request)` and `Studio` for other programs.
- A page and a house read files from the input's folder only; `--root folder` allows a wider one.
- `--lib folder` takes formhouse, formfolk and three from a project or a checkout; the facts say which versions drew.
