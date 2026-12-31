# formshot

Pictures and videos from small text files, for agents: a house or a piece of furniture ([formhouse](https://github.com/phil65/formhouse)), people
([formfolk](https://github.com/phil65/formfolk)), an SVG that moves, or any page of code that draws. One command, a PNG, and what there is to
say about it. No page to write, no browser to drive.

```bash
bun add -g formshot                 # needs Bun, and Google Chrome or playwright's headless shell

formshot villa.house.json --view south-east,ground,kitchen -o villa.png
formshot '{body: {build: woman}}' --view front,face -o p.png
formshot anna.person.yaml bruno.person.yaml --pose stand,sit
formshot chair.prop.ts
formshot scene.ts --size 1400x900
formshot anna.person.yaml --view side --order 'go: {to: [0, 0, 3]}' --clip 0..3 -o walk.mp4
formshot tour.film.yaml -o tour.mp4
formshot arch.svg --at 0,1.5 -o arch.png
```

It prints the absolute path of the picture, then the facts:

```
/work/villa.png
house "villa", 2048 x 790, 2 pictures
floors (rooms): ground (kitchen, hall), attic (attic)
things: table, chair, stove
- south-east: outside, seen from the south-east, all of it
- chair: outside, seen from the north, close; MISSING "chair" is behind a wall or roof here: look from another side …
1.9 s: scene was there, 2 pictures 1.9 s
ANGLE (AMD, AMD Radeon 780M Graphics …); Google Chrome 159.0; formhouse 0.12.0, three 0.188.0
```

A file with errors is not drawn: the message says what to write instead. `--json` gives the facts as data.

## Views

Several with commas are the columns of one sheet. Words, or objects in braces.

**House**

| View | What |
| --- | --- |
| `outside` | the default, a little from the side |
| `south`, `north-east`, … | outside, from there |
| `above` | from straight above, north is up |
| `ground` | the id of a floor: cut open, from above |
| `kitchen`, `sofa`, `front-door` | the id of a room or a thing, close |
| `kitchen@above` | one of these from a side |
| `{eyes: sofa, focus: stove}` | as if one sat on the sofa and looked at the stove |
| `{focus: sofa, around: [table]}` | with more things in the picture |
| `{focus: sofa, alone: true}` | without the house, from the front and from behind; with `from: east` from there |
| `{view: ground, lines: true}` | with the cables and pipes in the walls |

Files a house names (pictures, props) are read from its folder and nowhere else. When it names one outside (`../logo.svg`),
`--root ..` allows a wider folder that has both. The same goes for a page. Files of a workspace that calls its
folder `/files` name others like that: `--root . --root-as /files`.

**Person**: `front` (default), `side`, `back`, `three-quarter`, `above`, `face`, `face-side`, `face-three-quarter`,
`face-back`, `face-above`, `bust`, `hand`, `feet`. Whole bodies on one sheet are drawn at one scale.

Rows, each value one: `--pose` (a, stand, arms-up, squat, sit, stride, twist), `--mood` (calm, smile, laugh, angry, sad,
surprised, asleep, disgusted), `--shading` (smooth, flat, toon: flat paint and an ink line), `--shape jaw_drop=0.6`. What they do, as stills:
`--order 'go: {to: [0, 0, 3]}' --at 0,0.5,1`.

**Piece of furniture**, see [below](#a-piece-of-furniture): `front`, `back`, `left`, `right`, `above`, `three-quarter`.

**Village or city**, see [below](#a-village-or-a-city): `map`, `above`, a side, `square`, or the id of a way, a plot or a thing.

**Page**: a `.ts` or `.js` file that draws into the page and then sets `window.ready = true`. `three` can be imported without
installing it, files beside it load by their name, the network is off. With `export const build` it has views and an input of
its own, and is a kind like the others: `formshot thing.yaml --kind my-kind.ts --view a,b`
([docs/design.md](docs/design.md), "The page contract").

## A village or a city

A [scenery](https://github.com/phil65/formhouse/blob/main/docs/scenery.md) is a few lines from which formhouse grows a whole place:

```yaml
# old.scenery.yaml
style: fachwerk
ground: { hills: 6 }
village: { houses: 45, ways: [Mill Lane, Church Way, Castle Road] }
water: { river: Mill Brook }
```

```bash
formshot old.scenery.yaml --view map,above,square,mill-lane --wrap 2 -o old.png
formshot old.scenery.yaml --view map --row '{seed: 1}' --row '{seed: 2}' --row '{seed: 3}' --across --size 400x400
```

- `map` is the plan, north up: ways, plots (dashed: free), houses with their ridges and a blue line at their front, water and lines of equal
  height. Nothing is built for it, so it is the cheap way to judge a layout. `{view: map, focus: square, wide: 80, ids: true}` is a part of it, with ids.
- `layout` is the streets, their ends, open places, sites of churches and the plots alone, which takes some milliseconds: for work on formhouse's algorithms. `{view: layout, before: before.json}`
  lays over it in magenta what `bun scripts/layouts.ts x.scenery.yaml --keep before.json` of formhouse has kept.
- `above` shows all of it from its best side, `south-east` from there. `square`, `mill-lane`, `mill-lane-l3` look as somebody who stands
  there, `mill-lane@south` from above, `mill-lane:40` looks along it from its 40th metre. `{focus: [20, -35], wide: 60, from: west}` and `{eyes: [0, 0], focus: mill-lane, high: 12}` take points,
  east and north in metres. `time: evening` or `night` lights the windows.
- `{focus: fountain, alone: true}` is something that stands outside by itself, from its front right, or `from` a side.
- **A row is another version**: any field of the file. `null` takes one away; a `city` takes the place of the `village`.
- The facts say what formhouse says of the place, and of each version how many houses and plots it has and what it cost.

## A piece of furniture

A [piece](https://github.com/phil65/formhouse/blob/main/docs/props.md) that is a program in a file of its own, alone on plain ground, while
one writes it:

```bash
formshot chair.prop.ts                                             # front, right and three-quarter
formshot chair.prop.ts --view front,right,back,left,above,three-quarter --wrap 3
formshot chair.prop.ts --row '{options: {width: 0.4}}' --row '{options: {width: 0.6}}'      # both ends of an option
formshot shelf.prop.ts --view front --row '{seed: 1}' --row '{seed: 2}' --row '{seed: 3}' --across
formshot chair.prop.ts --row '{look: {wood: "#86512f"}}' --row '{look: oak.look.json}' --row '{grey: true}'
formshot wardrobe.prop.ts --row '{}' --row '{open: true}'            # shut, and all its doors open
```

```
piece "arclamp", 1440 x 622, 3 pictures
Arc lamp: 0.34 m wide, 1.14 m deep, 1.81 m high; 6 parts
options: height 1.4 to 2.1 by 0.05 (1.8), reach 0.4 to 1.3 by 0.05 (0.8), …, wood a color (#b38a5e)
```

- All views but `three-quarter` are straight on and without perspective, and everything on a sheet has one scale: what looks larger is
  larger. Below the line is the floor. `left` and `right` are those of somebody who stands before it.
- A row may set `options`, `seed`, `look` (its values, a whole look, or the name of a file), `grey: true` (every part in one grey, to
  judge the form), `high`, the height of the room, and `open`: `true` for all doors, drawers and lids, `0.5` for half, `["left door"]` for
  these, or `{"left door": 0.5}`. The facts name what opens. Where its size is another one the facts say so, and what is wrong only there.
- Errors and warnings are those of formhouse's `checkProp`, with their lines. A piece with an error is not drawn.
- What it puts on itself, and a look, are read from its folder, or from `--root`.
- Whoever works on formhouse itself names the checkout: `--lib ~/dev/formhouse`. Its sources are taken as they are, without a build. It has to be 0.11 or newer.

## Over a drawing

`--over DRAWING` lays each picture over a drawing: a character sheet, a sketch, or an earlier picture of the same thing.

```bash
formshot '{body: {build: woman}}' --view front --size 400x640 -o woman.png
formshot '{body: {build: man}}' --view front --size 300x480 --over woman.png -o man-over.png
# over woman.png, at 0.75 of its size: the figures agree in 86.0 %, 7.3 % is only in the drawing (cyan), 6.8 % only in the picture (red)
formshot anna.person.yaml --view side --over sheet.png@400,0,800,900     # the second figure of a sheet
```

Both figures are found before their backgrounds, the drawing is brought to the picture's height and slid to where the two
match best. The answer is grey where they agree; lines that only the drawing has are cyan, those that only the picture has
red. Change the number that is wrong and look again.

- The drawing is a PNG, JPEG, WebP or GIF; `@left,top,right,bottom` takes one figure out of a sheet, in its pixels.
- Both need a plain background (a soft gradient from top to bottom is one). Without a figure in either, the whole drawing lies
  over the whole picture, and the answer says so.
- Look from where the drawing does (`--view front`, `side`). Heights are made equal, so it shows proportions, not size.
- Not for clips; single seconds are pictures: `--at 0.5`.

## Clips

What moves can be a video: `--clip 0..3` are its seconds, `--fps` its frames a second (24). It prints two paths:

```
/work/walk.mp4
stills: /work/walk.stills.png
person "anna", stills 1600 x 1324
clip from 0 to 3 s: 72 frames, 24 a second, 400 x 640; MP4, H.264 (avc1.64001f), 296 kB
stills at 0.00, 0.42, 0.83, 1.25, 1.71, 2.13, 2.54, 2.96 s
```

Look at the video if you can see one, else at the stills: up to eight frames, evenly spaced, each with its second. For a single
moment `--at 1.25` is cheaper. Every frame is drawn for its second and not filmed, so a slow computer gives the same clip.

- **People** need `--order`; the camera goes along with them. A row without orders just stands beside them. Several are beside each other: `formshot anna.person.yaml
  bruno.person.yaml --order … --clip 0..3`. Several views are in the same video, too.
- **A page** has to `export const build`, whose answer says `moves: true`; its `look` gets the second as `at`
  ([docs/design.md](docs/design.md), "A page that moves").
- **Houses** have films, and **an SVG** that moves is a clip by itself, see below.
- `.mp4` is H.264, which only Google Chrome writes; `.webm` is VP9 and always works. Without `-o` it is an MP4 where that is
  possible. Two billion pixels in 3600 frames are the most: 32 seconds of 1920 x 1080 at 30 a second.

## Films of a house

A film is a text that says where the camera goes, and what changes meanwhile:

```yaml
# tour.film.yaml
version: 1
show: villa.house.json # beside the film
size: [1280, 720] # left out: 1920 x 1080
in: 0.8 # seconds out of black, and into black at the end
out: 1
shots:
  - keys:
      - { focus: house, from: south-west, height: 4 }
      - { orbit: 90, seconds: 6, say: Our garden house }
  - blend: 0.8
    keys:
      - { at: [2, -3.5, 1.6], look: front-door }
      - { at: [2, 1, 1.6], look: table, seconds: 4 }
things:
  - { what: roof, shot: 1, after: 3, seconds: 2, to: { opacity: 0, up: 2 } }
```

```bash
formshot tour.film.yaml -o tour.mp4                             # all of it, 24 frames a second
formshot villa.house.json --film tour.film.yaml --clip 4..8     # a part of it, of a house named here
formshot tour.film.yaml --at 4.5,12 -o look.png                 # single seconds, as pictures
formshot villa.house.json --film '[{focus: house, from: south-west}, {orbit: 180, seconds: 8}]' -o around.mp4
```

The last one is the short way to a flight: the keys as they are, without a file. A second key can as well be another place
(`{focus: front-door, from: south, seconds: 4}`).

Shots, keys and things are formhouse's own words, those of its `film()`; `filmGuide()` of `formhouse/agent` has all of them.
formhouse draws the frames, too, with blends, fades, doors that open for the camera, and the words (`say`) at the lower edge.
A film with an error is not drawn, and every shot that has one is named. The facts say what else is wrong with it: through which
wall the camera goes and when, where it is too fast, which change nobody sees, and from which second to which it is nearly
black. The stills are its keys, up to sixteen; when it has few, some in between. `--film "A tour"` plays one that the house keeps itself (`films` in its file).

A film of 30 seconds in 1280 x 720 takes a graphics card 10 to 60 seconds, by the size of the house. Software needs one to six
seconds for each frame: there take a rate like `--fps 2` for a look at all of it, or single seconds (`--at`).

## SVG that moves

An SVG that moves by itself (SMIL like `<animateMotion>`, or CSS `@keyframes` in a `<style>`), and the clips of
[formmotion](https://github.com/phil65/formmotion):

```bash
formshot arch.svg -o arch.png                  # in its own size; one that builds itself up when that is done
formshot arch.svg --at 0.4,1.5 -o arch.png     # these seconds, below each other
formshot arch.svg --clip 0..3 -o arch.mp4      # a video, and arch.stills.png
formshot intro.html -o intro.mp4               # the page `formmotion intro.clip.js` has written: all of it, as it is meant
formshot '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40">…</svg>' --size 400x400 -o icon.png
```

```
svg "arch", stills 1600 x 1152
clip from 0 to 3 s: 72 frames, 24 a second, 960 x 320; MP4, H.264 (avc1.64001f), 38 kB
stills at 0.00, 0.42, 0.83, 1.25, 1.71, 2.13, 2.54, 2.96 s
960 x 320, moves in rounds, the longest of 3 s; all of them begin anew together every 24 s
title: One pool, many agents
texts: One pool, many agents | Web UI | CLI | IDE plugin | agentpool | router | Claude | Codex | Gemini
```

- **Time is set, not waited for**: the same second is the same picture. Without a second a drawing is shown when what moves
  only once has come to rest, so one that builds itself up is whole; the facts name that second. A clip page is at second 0.
- Without `--clip`, `-o x.mp4` goes until everything has moved once (a video that repeats without a jump needs the longer time
  that the facts name). A clip page has its own size, length and frames a second, and is never longer.
- When something begins with something else (`begin="a.end"`) the length isn't known, and `--clip` has to say it.
- **No script in it runs**, and nothing is loaded but files of its own folder (`--root` for a wider one). A page of HTML
  that formmotion hasn't made is refused.
- A picture inside it that moves by itself (a GIF, another SVG that moves) goes by the clock.
- formmotion's sources (`x.draw.yaml`, `x.draw.ts`, `x.clip.js`) are drawn in one step when `--lib` names a folder that has it: a
  checkout, or a project. It does not come with formshot; without it run `formmotion` first.

## Which kind, which version

A file named `x.house.json`, `x.haus`, `x.prop.ts`, `x.person.yaml`, `x.svg` or `x.ts` says what it is, otherwise what is in it does; `--kind house`
says it for sure. formhouse, formfolk and three come with formshot. `--lib folder` takes them from there instead: a project with
another version, or a checkout, whose sources are used as they are, without a build. The facts say which versions drew. formhouse 0.6.3 and formfolk 0.2 are the
oldest that were tried and work.

## The card, or software

With Chrome and a graphics card the card draws, else SwiftShader does, which takes seconds. `--software` asks for that:
the same input gives the same bytes on every run, where cards differ a little. The facts name what drew. There is never a
window.

## The daemon

The first picture starts a process that keeps the browser and the last eight scenes: the next look at the same thing skips the
start, the bundle and the build. It is for this user only and ends after ten minutes without work. `formshot daemon status`,
`formshot daemon stop`, and `--no-daemon` for a picture without it.

## MCP

`formshot mcp` is a server over stdio with one tool, `take_picture`: the picture and the facts. The picture is made for a
model: at most 1568 pixels on its long side (`longest`), and JPEG where a PNG would be large. `save` writes the whole one as
PNG. With `clip: {to: 3}` the picture is the stills, and the text has the path of the video: `save`, or a
temporary file. Of those the last ten stay, until the server ends. A film is `{what: villa.house.json, film: tour.film.yaml}`.

Codex's sandbox lets no program listen on a socket, so neither the command, nor its daemon, nor a browser starts in it: there
use the MCP server, which Codex starts outside.

```json
{ "mcpServers": { "formshot": { "command": "bunx", "args": ["formshot", "mcp"] } } }
```

<!-- mcp-name: io.github.phil65/formshot -->

Text in a picture should be at least 12 px high in the font size that arrives at the model: from there on nine models of three makers copy it
practically without a mistake ([measured](docs/legibility.md)).

## From code

```ts
import { factsText, readRequest, shoot, Studio } from 'formshot'

const { png, facts } = await shoot({ what: 'villa.house.json', views: ['south', 'ground'] }, { daemon: true })
await Bun.write('villa.png', png)
console.log(factsText(facts))

// `video` has the bytes of a clip, and `png` its stills.
const orders = [{ go: { to: [0, 0, 3] } }]
const { video } = await shoot({ what: 'anna.person.yaml', rows: [{ orders }], clip: { to: 3, format: 'webm' } })

// Without the daemon, for several: one browser that is yours.
const studio = new Studio()
await studio.shoot(readRequest({ what: '{body: {build: man}}', rows: [{ pose: 'sit' }], software: true }))
await studio.close()
```

## Licence

MIT. Videos are put into their files by [mediabunny](https://mediabunny.dev) (MPL-2.0), an npm package that is used as it is.
