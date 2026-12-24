# Arabic Subtitle Toolkit

Repairs Arabic and other right-to-left SRT and WebVTT subtitles. It is a command-line tool, a JavaScript library with no dependencies, and a [Kotlin library](kotlin/README.md) for Android apps.

| Problem | Before | After |
|---|---|---|
| Garbled encoding | `ÇáÓáÇã Úáíßã` | `السلام عليكم` |
| Garbled UTF-8 | `Ø§Ù„Ø³Ù„Ø§Ù…` | `السلام` |
| Punctuation stored in the old order | `!مرحبا` | `مرحبا!` |
| Codes shown as text | `{\an8}مرحبا` | `مرحبا` (with `--plain`) |

It also shifts timing, changes frame rate, sorts cues, converts between SRT and VTT, and renumbers damaged SRT files.

## Why punctuation order matters

Standard files store `مرحبا!` with the mark at the end. Older files store `!مرحبا` with the mark at the front, to suit players that treat every line as left-to-right. A player that shows one kind correctly shows the other kind wrongly.

This toolkit looks at the whole file to decide which kind it is. It writes the standard order by default, or the old one with `--order legacy`. When a file mixes both kinds, it only moves marks that are clearly in the wrong place.

## Use it

You need [Node.js](https://nodejs.org) 20 or newer. The package is not on npm yet, so download this repository and run the tool from its folder:

```
node bin/arsub.js film.srt
```

This writes `film.fixed.srt` in UTF-8. Your original file is not changed.

| Option | What it does |
|---|---|
| `-o, --out <file>` | Choose the output file |
| `--to <srt\|vtt>` | Convert to another format |
| `--shift <ms>` | Move all cues. Use `--shift=-500` for half a second earlier |
| `--fps <from:to>` | Change frame rate, for example `25:23.976` |
| `--encoding <name>` | Set the source encoding if detection is wrong |
| `--order <name>` | Punctuation order to write: `logical` (default), `legacy` or `keep` |
| `--from-order <name>` | Set the order the file uses now if detection is wrong |
| `--plain` | Remove tags and codes, for players that show them as text |
| `--punctuation` | Change `?` `,` `;` to `؟` `،` `؛` after Arabic letters |
| `--embed-rtl` | Add invisible marks for players that ignore right-to-left text |
| `--bom` | Add a UTF-8 byte order mark, which some TVs need |
| `-f, --force` | Replace the output file if it exists |

## Use it in code

```js
import { readFileSync } from 'node:fs';
import { fixSubtitle } from './src/index.js';

const { text, report } = fixSubtitle(readFileSync('film.srt'), { to: 'vtt', shift: -500 });
```

An app that only needs the punctuation order can use two functions:

```js
import { convertPunctuationOrder, detectPunctuationOrder } from './src/index.js';

const { order, confidence } = detectPunctuationOrder(cueTexts);
if (order === 'legacy') {
  cueTexts = cueTexts.map((text) => convertPunctuationOrder(text, { from: 'legacy', to: 'logical' }));
}
```

All functions and types are listed in [src/index.d.ts](src/index.d.ts).

## Limits

- A file that is not UTF-8 or UTF-16 is guessed to be windows-1256, ISO-8859-6, windows-1255 or windows-1252. Pass `--encoding` if the guess is wrong.
- Detection has been checked on 23 real Arabic files so far, 13 of which used the old order. Persian and Hebrew have only been tested on short samples.
- Garbled text can only be repaired if no characters were lost. Text already turned into `???` or `�` cannot be recovered.
- Quotation marks and brackets are not moved.
- `--embed-rtl` does not suit every player. Test it on yours.
- Converting to VTT removes font colors and SRT position codes, except top-of-screen. Converting to SRT removes VTT styles, notes and positions.

## Contributing

Small contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for ideas and [ROADMAP.md](ROADMAP.md) for the plan. Licensed under [MIT](LICENSE).
