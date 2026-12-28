/** What a caller has to know of the kinds, in short: for `--help` and for the tool's description. */
export const VIEWS_GUIDE = `Views of a house: outside (default), a side or corner to look from (south, north-east, …), above, the id of a floor
(cut open from above), of a room or of a thing; with a side: kitchen@above. Or an object: {eyes: sofa, focus: stove} as if
one sat there, {focus: sofa, alone: true} without the house, {view: ground, lines: true} with the cables in the walls.
The facts name the ids there are.
Views of a person: front (default), side, back, three-quarter, above, face, face-side, face-three-quarter, face-back,
face-above, bust, hand, feet.`

export const ROWS_GUIDE = `Rows for people: pose (a, stand, arms-up, squat, sit, stride, twist), mood (calm, smile, laugh, angry, sad, surprised, asleep,
disgusted), shapes ({jaw_drop: 0.6}), shading (smooth, flat), or orders with at: what they do from second 0 on, and the
second to show ({orders: [{go: {to: [0, 0, 3]}}], at: 1.5}).`

export const CLIP_GUIDE = `A clip is a video of the sheet over some seconds, for what moves: people with orders ({to: 3}, and rows: [{orders: [{go: {to: [0, 0,
3]}}]}]), or a page whose build returns \`moves: true\`. The answer is the path of the video, and as the picture up to eight stills of it,
each with its second. A single moment is cheaper: orders with at.`

export const HELP = `formshot: pictures of 3D things from small text files.

  formshot villa.house.json --view south-east,ground,kitchen -o villa.png
  formshot '{body: {build: woman}}' --view front,face --mood smile -o anna.png
  formshot anna.person.yaml bruno.person.yaml --pose stand,sit
  formshot anna.person.yaml --order 'go: {to: [0, 0, 3]}' --clip 0..3 -o walk.mp4
  formshot scene.ts                 a page of your own: it draws, then sets window.ready = true
  formshot mcp                      a server with one tool, over stdio
  formshot daemon status|stop|run   the process that keeps the browser and the scenes

Prints the path of the picture (or of the video and its stills) and what there is to say about it. What is drawn: a house (formhouse), one or several
people (formfolk), or a file of code; as a file, or as the text itself in braces.

  -o, --out FILE      default: the name of the input with .png, in this folder
  --view A,B          the columns of the sheet; words, or objects: '{focus: sofa, from: above}'
  --size 800x600      of one picture
  --kind KIND         house, person, page, or the file of a page entry of your own
  --lib FOLDER        take formhouse, formfolk and three from there: a project with another version, or a checkout
  --root FOLDER       files are read from the input's own folder only; this allows a wider one (for ../logo.svg)
  --software          without the graphics card: slower, the same picture on every run
  --no-daemon         draw in this process, in a browser for this picture only
  --clip 0..3         a video of these seconds: people with --order, or a page that moves; -o walk.mp4 (H.264) or
                      walk.webm (VP9), and beside it walk.stills.png, up to eight frames with their seconds; --fps 24
  --background COLOR  behind people
  --labels, --no-labels   what each picture shows, written under it (default: with more than one)
  --across            rows side by side, their views below each other; --wrap N: so many side by side.
                      A clip of several people does that by itself
  --row '{…}'         a row of the sheet: what is different in it; several times
  --timeout SECONDS   default 60, for a clip and one more for each frame
  --json              the facts as JSON

For people, each value a row (several with commas):
  --pose, --mood, --shading, --shape jaw_drop=0.6,lip_corner_puller_l=1 (one face), --body fine|coarse
  --order 'go: {to: [0, 0, 3]}' (several times), --at 0,0.5,1

${VIEWS_GUIDE}`
