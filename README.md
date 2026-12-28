# formshot

Pictures of 3D things from small text files, for agents: a house ([formhouse](https://github.com/phil65/formhouse)), people
([formfolk](https://github.com/phil65/formfolk)), or any page of code that draws. One command, a PNG, and what there is to
say about it. No page to write, no browser to drive.

```bash
bun add -g formshot                 # needs Bun, and Google Chrome or playwright's headless shell

formshot villa.house.json --view south-east,ground,kitchen -o villa.png
formshot '{body: {build: woman}}' --view front,face -o p.png
formshot anna.person.yaml bruno.person.yaml --pose stand,sit
formshot scene.ts --size 1400x900
formshot anna.person.yaml --view side --order 'go: {to: [0, 0, 3]}' --clip 0..3 -o walk.mp4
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
ANGLE (AMD, AMD Radeon 780M Graphics …); Google Chrome 159.0; formhouse 0.9.1, three 0.188.0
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
| `{focus: sofa, alone: true}` | without the house, from the front and from behind |
| `{view: ground, lines: true}` | with the cables and pipes in the walls |

Files a house names (pictures, props) are read from its folder and nowhere else. When it names one outside (`../logo.svg`),
`--root ..` allows a wider folder that has both. The same goes for a page.

**Person**: `front` (default), `side`, `back`, `three-quarter`, `above`, `face`, `face-side`, `face-three-quarter`,
`face-back`, `face-above`, `bust`, `hand`, `feet`. Whole bodies on one sheet are drawn at one scale.

Rows, each value one: `--pose` (a, stand, arms-up, squat, sit, stride, twist), `--mood` (calm, smile, laugh, angry, sad,
surprised, asleep, disgusted), `--shading` (smooth, flat), `--shape jaw_drop=0.6`. What they do, as stills:
`--order 'go: {to: [0, 0, 3]}' --at 0,0.5,1`.

**Page**: a `.ts` or `.js` file that draws into the page and then sets `window.ready = true`. `three` can be imported without
installing it, files beside it load by their name, the network is off. With `export const build` it has views and an input of
its own, and is a kind like the others: `formshot thing.yaml --kind my-kind.ts --view a,b`
([docs/design.md](docs/design.md), "The page contract").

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
- **Houses** have no clips yet.
- `.mp4` is H.264, which only Google Chrome writes; `.webm` is VP9 and always works. Without `-o` it is an MP4 where that is
  possible. Two billion pixels in 3600 frames are the most: 32 seconds of 1920 x 1080 at 30 a second.

## Which kind, which version

A file named `x.house.json`, `x.haus`, `x.person.yaml` or `x.ts` says what it is, otherwise what is in it does; `--kind house`
says it for sure. formhouse, formfolk and three come with formshot. `--lib folder` takes them from there instead: a project with
another version, or a checkout that is built. The facts say which versions drew. formhouse 0.6.3 and formfolk 0.2 are the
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
temporary file. Of those the last ten stay, until the server ends.

```json
{ "mcpServers": { "formshot": { "command": "bunx", "args": ["formshot", "mcp"] } } }
```

<!-- mcp-name: io.github.phil65/formshot -->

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
