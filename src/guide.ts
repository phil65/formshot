/** What a caller has to know of the kinds, in short: for `--help` and for the tool's description. */
export const VIEWS_GUIDE = `Views of a house: outside (default), a side or corner to look from (south, north-east, …), above, the id of a floor
(cut open from above), of a room or of a thing; with a side: kitchen@above. Or an object: {eyes: sofa, focus: stove} as if
one sat there, {focus: sofa, alone: true} without the house (also with from), {view: ground, lines: true} with the cables in the walls.
The facts name the ids there are.
Views of a person: front (default), side, back, three-quarter, above, face, face-side, face-three-quarter, face-back,
face-above, bust, hand, feet.`

export const PIECE_GUIDE = `A piece of furniture (chair.prop.ts, a program for formhouse) stands alone on plain ground. Views: front, back, left, right, above
(all straight on and at one scale), three-quarter; default: a sheet of front, right, three-quarter. Rows: options ({width: 1.2}), seed,
look (its values {wood: "#86512f"}, or a file), grey: true for the form alone, open: true for its doors and drawers
(or 0.5, ["left door"], {"left door": 0.5}). The facts have its size, parts, what opens, options with their ranges, and errors and warnings with their lines.`

export const SCENERY_GUIDE = `A scenery (x.scenery.yaml, a village or a city that formhouse grows from a few lines). Views: layout (streets, their ends and plots
alone, north up: grows in a moment, for work on how places are laid out), map (the plan with houses, trees and heights; both have a blue line
at each front), above (default, from its best side), a side (south-east), square, the id of a way, plot, thing or bridge: as if one stood
there; with a side from above it: way-1@south; a way at so many metres: way-1:40. Or an object with focus (an id or [east, north] in metres) and wide (metres to be seen) for
layout, map and above, from (a side) for above, eyes and focus and high (metres above the ground) for a place to stand, ids: true for the
flat ones, time: evening or night for the others: {view: layout, focus: square, wide: 80, ids: true}, {focus: [20, -35], from: west, wide: 60},
{eyes: way-1, focus: square, high: 12}. {view: inside, focus: north} stands at what has the name of a view. {focus: fountain, alone: true} is a thing by itself, from its front right, or from a side. before: before.json draws in magenta what bun scripts/layouts.ts --keep of formhouse wrote. Rows: any
field of the file, {seed: 3}, {style: timber, options: {...}}; null takes one away. A sheet of seeds: rows [{seed: 1}, ...], across, wrap: 5,
400 x 400. The facts have numbers for each layout, and all ids when there is one place.`

export const ROWS_GUIDE = `Rows for people: pose (a, stand, arms-up, squat, sit, stride, twist), mood (calm, smile, laugh, angry, sad, surprised, asleep,
disgusted), shapes ({jaw_drop: 0.6}), shading (smooth, flat, toon), or orders with at: what they do from second 0 on, and the
second to show ({orders: [{go: {to: [0, 0, 3]}}], at: 1.5}).`

export const FILM_GUIDE = `A film of a house: a file ({version: 1, show: villa.house.json, size: [1280, 720], in: 1, out: 1, shots: [{keys: […]}], things:
[…]}), its text or its data, or only the keys of one shot: [{focus: house, from: south-west}, {orbit: 180, seconds: 8}]. A key says where
the camera is (at: [x, y, z] or a room or door; or focus: id with from: south, height; or orbit: degrees), what it looks at (look: id or ahead),
seconds to get there, hold, lens, say: words on the picture. A shot begins with a cut, blend: 1 or fade: 1. Things change meanwhile:
{what: roof, shot: 2, after: 1, seconds: 2, to: {opacity: 0, up: 2}}, {what: scene, keys: [{sun: {month: 6, hour: 9}}, {sun: {month: 6, hour: 21},
seconds: 8}]}. Metres; x east, y north, z up. Doors open for the camera; the facts say where it goes through a wall.
All of it is a clip (clip takes a part of it); with at it is a picture of single seconds.`

export const SVG_GUIDE = `SVG, still or moving by itself (SMIL, CSS animations): a file (x.svg) or its text, or the page that formmotion makes of a clip
(x.html from \`formmotion x.clip.js\`). No views. The picture has its own size (one side asked for: the other follows). Without at
it is shown where what moves once has come to rest (a clip page at second 0, where it may be empty); the facts name that second and how
long it moves. Its clip needs no seconds. No script in it runs, and it loads only files of its folder. formmotion's sources (x.draw.yaml, x.clip.js) are drawn at once with lib: a folder that has formmotion, built.`

export const CLIP_GUIDE = `A clip is a video of the sheet, for what moves: people with orders ({to: 3}, and rows: [{orders: [{go: {to: [0, 0,
3]}}]}]), a house with a film, an SVG that moves ({}: all of it), or a page whose build returns \`moves: true\`. The answer is the path of the video, and as the picture up to eight stills of it,
each with its second. A single moment is cheaper: orders with at.`

export const HELP = `formshot: pictures and videos of 3D things and of SVG, from small text files.

  formshot villa.house.json --view south-east,ground,kitchen -o villa.png
  formshot '{body: {build: woman}}' --view front,face --mood smile -o anna.png
  formshot anna.person.yaml bruno.person.yaml --pose stand,sit
  formshot anna.person.yaml --order 'go: {to: [0, 0, 3]}' --clip 0..3 -o walk.mp4
  formshot chair.prop.ts --row '{options: {width: 0.6}}' --row '{options: {width: 1.4}}'     a piece of furniture
  formshot old.scenery.yaml --view map,above,square          a village or a city; --row '{seed: 2}' --row '{seed: 3}': others
  formshot tour.film.yaml -o tour.mp4          a film of the house that it names
  formshot arch.svg --at 0,1.5 -o arch.png     an SVG, still or moving; -o arch.mp4: a video of it
  formshot scene.ts                 a page of your own: it draws, then sets window.ready = true
  formshot mcp                      a server with one tool, over stdio
  formshot daemon status|stop|run   the process that keeps the browser and the scenes

Prints the path of the picture (or of the video and its stills) and what there is to say about it. What is drawn: a house, a piece of
furniture or a scenery (formhouse), one or several people (formfolk), an SVG or a clip of formmotion (x.html), or a file of code; as a file, or as the text itself in braces.

  -o, --out FILE      default: the name of the input with .png, in this folder
  --view A,B          the columns of the sheet; words, or objects: '{focus: sofa, from: above}'
  --size 800x600      of one picture; an SVG has its own
  --kind KIND         house, piece, scenery, person, svg, formmotion, page, or the file of a page entry of your own
  --film FILM         of a house: a file (tour.film.yaml), its keys '[{focus: house, from: south-west}, {orbit: 180, seconds: 8}]',
                      or the name of one it keeps; all of it, or --clip 4..8, or single seconds as pictures: --at 4.5,12
  --lib FOLDER        take formhouse, formfolk and three from there: a project with another version, or a checkout; formmotion too.
                      A checkout needs no build: its sources are taken as they are
  --root FOLDER       files are read from the input's own folder only; this allows a wider one (for ../logo.svg)
  --root-as /files    what the files call that folder: a name in them like /files/logo.svg is looked up there
  --software          without the graphics card: slower, the same picture on every run
  --no-daemon         draw in this process, in a browser for this picture only
  --clip 0..3         a video of these seconds: people with --order, a film, an SVG or a page that moves; -o walk.mp4 (H.264) or
                      walk.webm (VP9), and beside it walk.stills.png, up to eight frames with their seconds; --fps 24.
                      What knows its end (a film, an SVG) needs no --clip: -o x.mp4 is all of it
  --at 0,0.5,1        a picture of each of these seconds, of what moves
  --background COLOR  behind people, or an SVG that is clear in places
  --over DRAWING      lays each picture over a drawing (PNG, JPEG, WebP, GIF; a part of a sheet: sheet.png@left,top,right,bottom):
                      both figures at one scale, what only the drawing has cyan, what only the picture has red, grey where they
                      agree, and how far they agree as a number. Both need a plain background; look from where the drawing does
  --labels, --no-labels   what each picture shows, written under it (default: with more than one)
  --across            rows side by side, their views below each other. A clip of several people does that by itself
  --wrap N            so many side by side: the rows with --across, or the views when there is one row
  --row '{…}'         a row of the sheet: what is different in it; several times
  --timeout SECONDS   default 60, for a clip and one more for each frame, or ten for a film in software
  --json              the facts as JSON

For people, each value a row (several with commas):
  --pose, --mood, --shading, --shape jaw_drop=0.6,lip_corner_puller_l=1 (one face), --body fine|coarse
  --order 'go: {to: [0, 0, 3]}' (several times)

${VIEWS_GUIDE}

${PIECE_GUIDE}

${SCENERY_GUIDE}

${SVG_GUIDE}

${FILM_GUIDE}`
