# Changelog

## [Unreleased]

- The project begins: `formshot villa.house.json --view south-east,ground -o villa.png` draws a house (formhouse), one or
  several people (formfolk), or a page of code, on the graphics card when there is one, and says what is in the picture.
- Several views and rows (poses, faces, seconds) come as one sheet.
- A daemon keeps the browser and the built scenes, so a second look at the same thing costs only the picture. The first who
  asks starts it; it ends after ten minutes without work.
- `formshot mcp`: an MCP server over stdio with one tool, `take_picture`. Its picture has a size that models take; `save` writes the whole one.
- `shoot(request)` and `Studio` for other programs.
- A page and a house read files from the input's folder only; `--root folder` allows a wider one.
- `--lib folder` takes formhouse, formfolk and three from a project or a checkout; the facts say which versions drew.
