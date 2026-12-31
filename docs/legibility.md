# How small may text in a picture be?

**12 px is enough for every model: words, numbers and codes are copied practically without a mistake.** Below that it depends
on the model. Accents that no word helps with are much harder.

![Of 100 words, how many each model copies without a mistake, by font size: Opus and Sonnet from 5 px on 90 and more, all nine from 12 px on 99 and more; accents on made-up words only from 14 px on](legibility.svg)

- **12 px and up**: all nine are at 99 or 100.
- **9 and 10 px**: Opus, Sonnet and the three of Gemini at 99 or 100; GPT and Haiku have up to 13 of 100 wrong.
- **7 and 8 px**: only Opus and Sonnet can be relied on.
- **Mistakes are not admitted.** From 10 px on hardly any model marks what it can't read, and Sonnet never did. Where a single wrong digit
  counts, give the number as text.

What counts is the size in the picture that arrives: 12 px in a screenshot 1920 wide are 9.8 px once it is made 1568 wide
(`src/for-model.ts`). Rather a part of a dense picture than all of it larger, which is made smaller again.

Words, numbers and codes together, copied without a mistake (%), the best model first; rounded down, so 100 is all 144:

| Model | 5 px | 6 px | 7 px | 8 px | 9 px | 10 px | 12 px | 14 px | 18 px | 24 px |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Opus | 93 | 99 | 99 | 100 | 100 | 100 | 100 | 100 | 100 | 100 |
| Sonnet | 90 | 97 | 99 | 100 | 100 | 100 | 100 | 100 | 100 | 100 |
| Neon | 73 | 68 | 92 | 95 | 100 | 100 | 100 | 100 | 100 | 100 |
| Helium | 72 | 68 | 93 | 95 | 100 | 100 | 100 | 100 | 100 | 100 |
| Hydrogen | 68 | 63 | 88 | 91 | 100 | 99 | 100 | 100 | 100 | 100 |
| Sol | 54 | 52 | 77 | 90 | 96 | 99 | 100 | 99 | 99 | 100 |
| Astra | 39 | 48 | 76 | 90 | 93 | 97 | 100 | 100 | 99 | 100 |
| Haiku | 32 | 48 | 72 | 82 | 94 | 96 | 99 | 100 | 100 | 100 |
| Terra | 28 | 40 | 61 | 75 | 87 | 98 | 100 | 99 | 100 | 99 |

Measured on 2026-12-31 with `bun evals/legibility.ts`: nine models of three makers, asked through agentpool with the logins of
their agents, at medium effort and without tools. `--report --chart docs/legibility.svg` draws the chart anew.

## What was asked

| | |
| --- | --- |
| Models | Haiku 5.5, Sonnet 5.6, Opus 5.6; GPT 6.1 Terra, 6.2 Sol, 6.3 Astra; Gemini 4 Hydrogen, Helium, 4 Neon |
| Font sizes | 5, 6, 7, 8, 9, 10, 12, 14, 18, 24 px, each a picture of its own, 1024 × 768 |
| Text | `words` of six languages, half with accents, in random order; `numbers` (`56,886.24`); `codes` (`gazZrkip`, without I, l and O); `accents` on made-up words (`kűgåbígú`) |
| Repeats | 4, with other text each time: 48 words of each kind for each size and model |
| Counted | `exact`: every letter, accent and capital; `clear`: right but for accents and capitals; letters right; how many wrong ones the model had marked with a `?` as unreadable |

## By kind of text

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

The step from 8 to 9 px is the font's: up to 8 px `é` and `è` are drawn almost alike (no pixel differs by more than 40 of 255).

**A mistake is mostly not admitted.** Told to write `?` for what they can't make out, the models do so where all is a blur (GPT and
Gemini at 5 to 8 px), but hardly ever from 10 px on, and Sonnet never did.

## Is Claude really that much better?

The script was written by a Claude model, so its lead was checked on the same day with prompts of their own (not in the script), over the
pictures with 5 and 7 px:

- **No tools.** Told to run a command, all three agents do, and the script's way of recording sees it. None was recorded in the
  measurement. Claude had its tools switched off and can't read a file then; the others had theirs and didn't use them.
- **`?` is no handicap.** Told to guess rather than write `?`, GPT and Gemini get no more words right. Haiku then makes text up,
  reads the commas in numbers as points and stops after two or three of eight pictures.
- **The size of the picture matters.** Cut out to the text alone, Gemini is level with Claude at 5 px; GPT and Haiku get worse. So the gap between
  Claude and Gemini is partly how a large picture is taken in, and GPT's stays in every variant. Whether that is the model
  or what Codex does with a picture can't be told from here.

| Words, numbers and codes, exact (%) | 5 px, as measured | 5 px, cut out | 7 px, as measured | 7 px, cut out |
| --- | ---: | ---: | ---: | ---: |
| Opus | 93 | 86–88 | 99 | 97–99 |
| Sonnet | 90 | 79–84 | 99 | 97–99 |
| Neon | 73 | 90–91 | 92 | 93 |
| Helium | 72 | 87–89 | 93 | 93–94 |
| Hydrogen | 68 | 89–90 | 88 | 93–94 |
| Sol | 54 | 22–29 | 77 | 56–63 |
| Astra | 39 | 29–33 | 76 | 70–71 |
| Haiku | 32 | 15, told to guess 0 | 72 | 49, told to guess 0 |
| Terra | 28 | 0–2 | 61 | 25–26 |

Cut out: two or three prompts for each model, with and without the word to guess.

## How far this goes

- One font (Liberation Sans, as wide as Arial), dark on white, as PNG. Grey on grey, thin fonts and JPEG will need more: `--font` takes
  another font, the rest was not measured.
- 48 words can't tell 98 % from 100 %, and 144 not 99 % from 100 %.
- The agents' clients may scale a picture before the model gets it; none said so.
- One round of all is 36 prompts and takes about 4 minutes. New models are a line in `MODELS`; answers are kept in
  `out/legibility/`, so only what is missing is asked.
