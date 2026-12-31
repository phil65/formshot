# How small may text in a picture be?

Measured on 2026-12-31 with `bun evals/legibility.ts`: nine models of three makers, asked through agentpool with the logins of
their agents, at medium effort and without tools. **From 12 px on, all of them copy at least 97 % of words, numbers and codes
without a mistake. Accents that no word helps with take 14 to 24 px, and most models never get all of them.**

What counts is the size in the picture that arrives: 12 px in a screenshot 1920 wide are 9.8 px once it is made 1568 wide
(`src/for-model.ts`).

## What was asked

| | |
| --- | --- |
| Models | Haiku 5.5, Sonnet 5.6, Opus 5.6; GPT 6.1 Terra, 6.2 Sol, 6.3 Astra; Gemini 4 Hydrogen, Helium, 4 Neon |
| Font sizes | 5, 6, 7, 8, 9, 10, 12, 14, 18, 24 px, each a picture of its own, 1024 × 768 |
| Text | `words` of six languages, half with accents, in random order; `numbers` (`56,886.24`); `codes` (`gazZrkip`, without I, l and O); `accents` on made-up words (`kűgåbígú`) |
| Repeats | 4, with other text each time: 48 words of each kind for each size and model |
| Counted | `exact`: every letter, accent and capital; `clear`: right but for accents and capitals; letters right; how many wrong ones the model had marked with a `?` as unreadable |

## From which size on

The smallest size (px) from which on, up to 24, at least 97 % are right (at most one of 48 wrong):

| Model | words | numbers | codes | accents |
| --- | ---: | ---: | ---: | ---: |
| Opus | 5 | 5 | 6 | 14 |
| Sonnet | 5 | 5 | 7 | > 24 |
| Neon | 5 | 7 | 9 | 24 |
| Helium | 6 | 7 | 9 | > 24 |
| Hydrogen | 9 | 7 | 9 | > 24 |
| Astra | 7 | 8 | 12 | > 24 |
| Sol | 7 | 8 | 10 | > 24 |
| Terra | 8 | 8 | 12 | > 24 |
| Haiku | 12 | 10 | 10 | > 24 |

For words `clear` gives the same sizes as `exact`: who knows the word writes its accents, too, seen or not.

Accents on made-up words, exact (%):

| Model | 8 px | 9 px | 10 px | 12 px | 14 px | 18 px | 24 px |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Opus | 18 | 89 | 89 | 95 | 100 | 100 | 100 |
| Sonnet | 6 | 87 | 79 | 87 | 97 | 93 | 95 |
| Neon | 0 | 12 | 22 | 50 | 83 | 91 | 97 |
| Helium | 0 | 8 | 20 | 35 | 81 | 95 | 89 |
| Hydrogen | 0 | 16 | 29 | 35 | 85 | 95 | 95 |
| Astra | 0 | 0 | 0 | 18 | 39 | 68 | 95 |
| Sol | 0 | 2 | 0 | 6 | 16 | 77 | 91 |
| Terra | 0 | 0 | 4 | 4 | 6 | 22 | 43 |
| Haiku | 0 | 12 | 8 | 39 | 58 | 75 | 83 |

The step from 8 to 9 px is the font's: up to 8 px `é` and `è` are drawn almost alike (no pixel differs by more than 40 of 255).

**A mistake is mostly not admitted.** Told to write `?` for what they can't make out, the models do so where all is a blur (GPT and
Gemini at 5 to 8 px), but hardly ever from 10 px on, and Sonnet never did.

## How far this goes

- One font (Liberation Sans, as wide as Arial), dark on white, as PNG. Grey on grey, thin fonts and JPEG will need more: `--font` takes
  another font, the rest was not measured.
- 48 words can't tell 98 % from 100 %. Where a single wrong digit counts, give the number as text.
- The agents' clients may scale a picture before the model gets it; none said so.
- One round of all is 36 prompts and takes about 4 minutes. New models are a line in `MODELS`; answers are kept in
  `out/legibility/`, so only what is missing is asked.
