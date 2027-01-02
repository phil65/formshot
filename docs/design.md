# formshot: design

What was decided, and why. Begun 2026-12-28.

## Why

An agent that works outside the owner's apps (a coding agent, a swarm in an eval) had no quick way to a picture of a house or a
person: each would write a page with three.js, start a browser and take a screenshot. Three hosts did exactly that, each with
its own flags. The gains here are:

- no render code written by the agent;
- the graphics card instead of software: formhouse measured 4.5 s for a first picture on SwiftShader and 0.7 s after, on a
  Radeon 780M 0.6 s and 15 to 20 ms (its `docs/scenery.md`);
- a process that stays warm and keeps a built scene for the next camera.

## Layers

`Studio` draws jobs. `shoot` is one job, the command and the MCP server are thin around `shoot`, and the daemon is a `Studio`
behind a socket. So everything works without the daemon, only slower.

**Who starts the daemon**: every client, when none answers. The brief for the command said both "uses the daemon when one
answers" and "the client starts it when none answers"; starting it is what makes the second picture quick. When it can't be
started the picture is drawn in the client's own process, and the facts say so. `--no-daemon` asks for that.

## The page contract

A kind is a page entry: browser code that exports `build` (`src/contract.ts` has the types).

```ts
export const build = async (input, host) => {        // once for each input
  const logo = await host.file('logo.svg')           // files the input names, from its folder; null: there is none
  return {
    look: (look, frame) => ({ picture: canvas, says: [], missing: [] }),   // for every camera, cheap
    says: ['what was built'], warnings: [], rows: [{ who: 0, label: 'Anna' }],
  }
}
```

- **Building and looking are apart**, so a page is kept for (bundle, input, options, folder) and the next look costs a frame.
  `look` gives the same picture whatever was drawn before; a test compares a kept scene with a fresh one, byte for byte.
- `look` is a plain object. A view that was given as a word is `{view: word}`, and only the kind knows what it means.
- `frame.all` has all looks of the sheet: people are drawn at one scale. `rows` are what the input consists of; the rows that
  were asked for (poses) are multiplied with them.
- **What only a browser draws** (SVG, HTML) has no canvas: `host.photograph({width, height})` gives the page as it looks now, as an
  `ImageBitmap`. It is Playwright's screenshot, asked for like a file (`/-/photograph`), and answered to the page only, not to a
  frame in it. 50 ms on a card, some 200 in software.
- **`size`** is what it measures by itself: that of a picture when nobody asked for one, and with one side asked for the other follows.
- **`views`** are the columns of the sheet when nobody asks for any, in a row neither (`view`).
- An `Error` that is thrown is for the caller, and its message is all they see. A `TypeError` and its like are bugs: they come
  with their stack, and the scene is thrown away.
- An entry **without** `build` just draws and sets `window.ready = true`. It is photographed as it is and has no views.
- **A page that moves** says `moves: true` beside its `look`, and `look` then gets the second to show as `at`. In a clip `frame.clip.looks`
  has this same picture in all frames (`at` says which one is meant), so a camera can go along evenly; `frame.all` has all pictures
  of all frames, for one scale. An entry that prepares all of them before the first (people are posed) lets go in between and ends
  with `frame.clip.signal`. Every frame begins on clean paper: a picture may be clear in places.
  Something with an end of its own (a film) says so by `lasts(look)`: `{seconds, moments, fps, goesOn, says, warnings}`. A clip then
  needs no seconds and is never longer (unless it `goesOn`: a new round, or its end that stays), has its `fps` when nobody asks
  for others, and its stills are the `moments`. A picture in which nothing can be seen may say `dark: true`.
  What a page draws by `requestAnimationFrame` or a clock can't be asked for its seconds, so it has no clips, and neither has a
  page without `build`.

  ```ts
  export const build = async () => {
    const { renderer, scene, camera, cube } = make()   // three.js, once
    return {
      moves: true,
      look({ at = 0 }, { width, height }) {            // every second by itself, in any order
        cube.rotation.y = at * Math.PI
        renderer.setSize(width, height, false)
        renderer.render(scene, camera)
        return { picture: renderer.domElement }
      },
    }
  }
  ```

- The checks of a file (`checkHouse`, `checkPerson`) run in the page, too: they are of the job's version of the library.
- `Math.random` begins at the same seed in every page. The network is off: requests are answered inside the browser's
  protocol (Playwright's routes), so there isn't even a local port that somebody else could ask for files.
- **Files come from one folder**, the one of the input (for a text: the working folder), checked on the real path, so a link
  doesn't lead out. Inputs come from models and strangers, and what a page reads could end up in a picture. The caller may name
  a wider folder (`--root`, `root`), the page never can. What was refused is in the facts, and a house that names such a file isn't
  drawn. The limit is for what a page loads while it runs: what a page entry `import`s is bundled before, wherever it is, like any
  code that somebody runs on their own computer.
- Files are read when the page asks. Which ones it read is remembered with the scene, and one that has changed builds it anew.

## Libraries

A kind's entry is bundled for each job (0.1 s; kept until a source changes on the disk). formhouse, formfolk and three come from
formshot's own dependencies, or from the folder a job names: evals compare published versions, and a daemon serves them all at
once. All imports of one of the three go to the same copy, because two three.js in a page don't know each other's classes. Bun
itself would silently take a package from its cache when a folder doesn't have it, so formshot looks for the folder by itself.

In `package.json` they are ranges like all others; the committed `bun.lock` fixes what a checkout and CI draw with. Whoever
installs formshot may get newer ones within the range, so the facts beside every picture say which versions drew it.

## Browser

Chrome on the card (`--use-angle=gl-egl`, as contexter found), without a window. When it doesn't start, or only finds a software
driver: SwiftShader, in Playwright's headless shell, else in Chrome. `software` asks for that at once.

Chromium's sandbox stays on. Ubuntu 24 and newer only let programs with an AppArmor profile have one: Chrome has it, the
headless shell in `~/.cache` does not and does not start. There formshot draws in Chrome with SwiftShader, and CI
switches the restriction off.

formhouse gives its pictures as JPEG only; they are taken at quality 1 and written as PNG.

## The daemon

- **Place**: `$XDG_RUNTIME_DIR/formshot/<version>.sock`, else `<tmp>/formshot-<uid>/`, or `FORMSHOT_DIR`; folder 0700, socket
  0600. Each version has its own, since an old daemon doesn't understand a new client.
- **Protocol**, HTTP with JSON: `GET /` says who it is and what goes on (`Status`); `POST /shoot` takes a `Job` and gives
  `{png: base64, facts}`, or `{error}` with 422 for what the caller can put right and 500 for a bug; `POST /stop` ends it.
- The client reads the input's file, and the daemon the files that the input names: both are the same user on the same computer.
- **One of it**: the daemon holds a lock (`<version>.lock`, an exclusive SQLite transaction, the one system lock Bun has
  everywhere). The system takes it back however the process ends, so whoever has it can remove a socket that was left behind. It
  listens under another name first and is then renamed: the known name appears at once, with its rights.
- One that is ending answers 503, and the client starts the next. A 500 is not tried again.
- Three jobs at once, the others wait. A job has 60 s, or what it asks for, for everything after the queue.
- Jobs with the same input share one scene, also while it is being built. A job that is late, or whose client has gone, just leaves
  where it waits. Only when it is its own drawing that takes too long, or nobody else waits for the building, is the page
  closed, and when the page doesn't let go, its browser. Whoever loses a page through somebody else is drawn anew, three times at
  most. A drawing that has begun is finished even when its client has gone: it is short, and the page stays usable. A clip ends
  between two frames then.
- Eight scenes stay, the one unused for longest goes first. After ten minutes without work the daemon ends.
- The command that asks it loads neither Playwright nor the bundler: a second look takes 0.13 s with everything, 1.1 s before.

## Clips

Models that see video read a file from the disk, the others need stills, and MCP has no content of that type. So the answer to a
clip is a path and a sheet of stills.

- **Time is virtual.** Every frame is `look` with its second, as `--at` asks for one. A clip is the same under load, and in
  software its frames are the same on every run.
- **The whole sheet moves**: a frame has all views and rows. The stills are copies of frames, not drawn again.
- A person's camera goes along by the middle of their body over half a second before and after, else it would sway with the arms, and
  a head that bobs would seem still.
- **The browser encodes** (WebCodecs), and mediabunny writes the file; no ffmpeg. In software always: contexter found that a card's
  encoder says it can and then fails midway on some computers. MP4 has H.264, which Google Chrome has and Playwright's Chromium
  has not; WebM has VP9, which both have. The name of the file chooses. Without one it is MP4 where that is possible.
- The encoder is not in the bundle of a page but a script of its own, so a picture pays nothing for it, and a scene that was built
  for a picture is there for a clip.
- Over MCP a clip without `save` is a temporary file: one folder for each server with the last ten, removed when it ends. A server that
  is killed leaves its folder to the system.
- The video stays in the page and is fetched in pieces of 4 MB. A page without a network has no other way out, and it is
  a few milliseconds.
- **Bounds**: 3600 frames, and two billion pixels in all of them. That is 32 seconds of 1920 x 1080 at 30 a second; more is a film and not a
  check, and the file is held in memory.
- **Time limit**: 60 s until it is known how many frames there are, and from then on 60 and one more for each frame (ten for a
  film that is drawn in software), unless `timeout` says otherwise. A card needs some 15 ms for a frame of a
  person, software up to about a second when the computer is busy, and a clip that is well should not end by a default. A frame of a house in software took one second
  (a hut, 1280 x 720) to six (a house with two floors and a hundred things, whatever the size: it is the shadows), on a computer
  with much else to do.

## A scenery

Whoever works on how formhouse lays out villages and cities has to see many of them, for one seed says little (2026-12-30). So
`x.scenery.yaml` is a kind, and a row is another version of the file.

- **The map is drawn from the data**, on a canvas of its own: growing takes 0.25 s (`fachwerk`) to 2 s (`downtown`), and nothing is built. What is wrong
  with a layout (streets that lead nowhere, houses that turn away, gaps) is seen there better than in 3D. All maps of a sheet have one scale.
- **Grown in the page** as a piece is, with the formhouse of the bundle: styles that are files run in its sandbox there.
- **24 versions stay grown, 3 stay built** (a city is some 100 MB); all are built by one `SceneryBuilder`. A larger sheet has all
  of its own until it is done.
- **The sources of a checkout** are bundled in the place of its `dist`. Building it first took 10 s each time, and whoever
  forgot it judged a picture of the old code. A package from npm has no `src` and is taken as before.
- The cameras are those of contexter's editor, a little simpler. They belong into formhouse, like the pages of the other kinds (Later).

## A piece of furniture

An agent that wrote six pieces for formhouse had to write a page for front and side views first, its largest detour (2026-12-30). So
`x.prop.ts` is a kind, `piece`.

- **The program runs in the page**, in formhouse's sandbox (an interpreter, psychoscript, that reaches only what it is given). The page has
  no network, no script but its bundle and only files of one folder, and the pieces that a house names have always run there. In
  formshot's own process it would be a second place for foreign code, beside other jobs, and with formshot's formhouse instead of the
  one that `lib` names. An endless program ends after formhouse's 3 s.
- **`checkProp`** says what is wrong, and nothing here checks anything a second time. A look file that is missing is an error here: formhouse
  warns and draws the piece without it, which would be a picture of something else.
- **Straight on is orthographic**, and all elevations of a sheet have one scale and stand on one line, also across rows: that is what
  makes both ends of an option comparable. `three-quarter` has a long lens (20°), and one distance for all.
- **The studio is that of the people** (`pages/studio.ts`): lamps only, quick in software, that turn with the camera, so the back is as well
  lit as the front. The lamps are set for somebody of two metres, so the largest piece of a sheet is scaled to that. Colours are close to
  those in a house but not the same: a house has a sky and tone mapping.
- **Grey** changes the surfaces of the parts, not the materials: textures, glow and glass go, too.
- **Next** (needed on 2026-12-30 by an agent that wrote a dresser and a wardrobe; their doors open since then, `open`): a light from the side or
  drawn edges for the straight views in grey, where slats and joints of drawers all but vanish; several pieces on one sheet to compare them.
- **Later, when somebody needs it**: `changes`.

## Films of a house

A clip of a house is a film in formhouse's own words (`film()`, read by its `readFilm`), and nothing else is one.

- **formhouse draws it**: `Projector.lend(film, width, height).draw(second)` gives any second, blends, fades and doors that open
  included, on a scene of its own that never touches the house on view. So the video is what an app with formhouse shows, and the
  words (`say`) are written over it as Contexter does.
- **A film is a view of the house** (`{film, at}`), so the scene that is kept serves every film of it, and a second of it as a
  picture (`--at`). Its text is not a part of the scene's key.
- **The file** is Contexter's `.film.yaml`: around the shots it has `version`, `show` (the house) and `size`. The core
  knows only these three (`src/film.ts`); the rest goes to the page as it is. `show` is a file like others that an input names: not
  from outside the film's folder without `--root`. A house that was given beside the film is taken instead of it.
- **How long it lasts** only the page knows, since it depends on the house: `lasts(look)` in the contract, asked before the
  first frame. It also says which moments are worth a still (each key, and the middle of a long way, as soon as no fade or blend
  lies over it; when these are few, more in between) and what is wrong (`checkFilm`). What would be wrong in any film without a program (`follow`, `way`,
  `from: before`) is refused.
- **Every film is made ready anew** for each clip and each single second: snow and shadows go on from the picture
  before, and the same film has to be the same whatever was drawn earlier. (Flakes have no place that belongs to a second, though: those of a clip
  that begins at 4 s are others than those in a whole film.) That costs a card a tenth of a second or two.
- **Nearly black** (`dark`) is measured in each frame with formhouse's own limit, less the film's own fades.
- **No flight between views** (`--view south,kitchen --clip 0..8`). formhouse's `fly` leads from one camera to
  another in a straight line around what it looks at, through walls where there are any, and a view that cuts the house open can't
  blend into one that doesn't. The keys of a film say the same in as many words (`--film '[{focus: house, from: south}, {focus:
  kitchen-door, from: south, seconds: 4}]'`), with a way that is checked and doors that open. So there is one language for a camera that moves.

## SVG that moves

- **One kind, `svg`**, for a file, for its text and for the page that formmotion makes of a clip: what is asked of them is the same,
  a second. formmotion's page is known by its `<meta name="formmotion-clip">`; other HTML is refused, since nobody could say when it has drawn.
- **Photographed, not drawn as an image.** `<img>` would be quicker and is closed to everybody, but it goes by the clock:
  nothing sets the time of an SVG in it. Writing down what each moment looks like (computed styles, SMIL's values) and drawing that would
  be a second browser with its own mistakes.
- **How the time is set.** SMIL: `pauseAnimations()` and `setCurrentTime(t)`. CSS: all animations are paused by a stylesheet,
  and their `animation-delay` is moved by `t` in the element's own style. Not `document.getAnimations()`, which does not have the
  animations of what `<use>` repeats; the copies take the style of their original. Transitions are off, and all of that is there before the SVG is, so the clock never moves anything. What is paused by the
  author stays so.
- **How long** is read from what is written. A round is the longest one; when all begin anew together is said beside it, since
  it can be eight times as long (3 s and 1.6 s: 24 s). With `begin="a.end"` or `end` it is not known, and that is said.
- **Without a second a drawing is shown where what moves once has come to rest** (owner left it to the builder, 2026-12-29):
  at second 0 a drawing that builds itself up is empty, and its end is what a reader keeps looking at. What goes in rounds has no
  such second and is at 0, as is a clip page, whose end may be a fade. The default video stays one longest round: the longer time
  after which all begin anew together is named beside it, with what a video of that length is good for.
- **Nothing in it runs.** The SVG is parsed as XML (broken: an error, where a browser shows half of it) and put into a frame with
  `sandbox="allow-same-origin"`: formshot's page may set its time, and no script, `onload` or link in it does anything. What it
  names is looked for like the files of any page (the frame has an address of its own, from which `../` can be seen): in its folder, not outside, never in the network, and what was refused is in the facts.
- **formmotion's page draws with its own script**, so that runs, shut in twice: in a frame with `sandbox="allow-scripts"`, which has no
  origin and can't reach formshot's page, and under a policy that formshot puts before the page's own (only the script with its
  nonce, nothing loaded but `data:`). After `__draw(t)` only the text of its `<svg>` comes out, and that is shown like any other SVG, in the
  frame where nothing runs. The one thing beside it is the colour behind it, and only a colour is taken.
- **formmotion's sources** are a kind of their own (`pages/formmotion.ts`): bundled with the formmotion of the folder that `--lib` names,
  as formhouse is, so its code runs in the page and not beside formshot. It makes the SVG or the page, and the rest is as above.
  formshot doesn't have it as a dependency, because it isn't on npm.
- **What is weak** (2026-12-29): a frame takes about 50 ms on the card and 200 ms in software, so long clips take minutes. A
  GIF or another moving SVG inside the SVG still goes by the clock; animations on `::before` / `::after` and those a class
  change starts later stay at their beginning; text is set with the machine's fonts unless one is embedded.

## Over a drawing

An agent that fits a figure to a drawing needs to see where the two differ, and a number that says whether a change helped.
`over` (2026-12-29) is a field of the job and not of a kind: `src/over.ts` reads the file (the caller named it, so it is not
bound to the input's folder; at most 20 MB, as base64 in the job), `pages/over.ts` compares in the page, where the pictures
are, and `paint` in `pages/runtime.ts` puts the result in the cell instead of the picture.

- The method is that of `compare.py` in [anime-pilot](https://github.com/andrewtdiz/anime-pilot) (MIT), written anew: a pixel
  belongs to the figure when it is more than 22 of 255 from the left edge of its row; what can't be reached from outside is
  filled in. The drawing gets the height of the picture's figure, feet on feet and middle on middle, and is then slid, at a
  height of 200 pixels, by up to a 15th of the height sideways and a 60th up and down to where the greys differ least.
- Red is the drawing's grey, green and blue the picture's: so what only the drawing has is cyan, what only the picture has red.
- The shares are of all pixels that either figure has.
- **What is weak**: the height decides the scale, so a hat or a shadow on the floor (people stand on one) moves it; a figure
  that fills more than nine tenths of its picture counts as none; the same drawing for every picture of a sheet, so a
  turnaround needs a call for each view. People are drawn with perspective, a sheet without.
- **Later, when somebody needs it**: two marks in each (crown and chin) instead of the height, for faces; a drawing for each
  view; a house over a photographed floor plan, which first has to be made straight (housewizard would be its user).

## The picture for a model

A sheet of a house can be 7 MB as PNG, which clients refuse, and models make pictures smaller anyway. So `take_picture`
answers with at most 1568 pixels on the long side, as PNG up to 500 KB (people before a plain background), else as JPEG. The
text says what was sent. The command and `save` write the whole PNG.

## Later

- **The daemon on the owner's server** (phil65.cloud): jobs would have to carry the files an input names, and `page` with its
  foreign code would need more walls than a local daemon.
- **The kinds' pages move into formhouse and formfolk**: each library knows its own cameras best, and a version would come with
  the page that fits it. formhouse could then hand over its canvas instead of a JPEG.
- **resvg for formmotion's clips**: frames that are SVG need no browser. Not now (owner, 2026-12-29): one renderer, no new dependency.
- **On npm**: the first publish needs the owner's login. Once formmotion is there too, its sources can be drawn without `--lib`.
- **formhouse #71 to #73** (snow at a given second, the stills and the dark limit of a film exported, `readFilm` naming all
  mistakes): when they are built, what `pages/house-film.ts` does in their place can go.
- **Not taken: a renderer in Rust (wgpu) over GLB.** It would be a second renderer whose look differs from what people see in
  three.js, for milliseconds that don't matter beside the time a model thinks.
