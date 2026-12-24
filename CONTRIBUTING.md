# Contributing

1. Make your change, with a test in `test/`.
2. For text or encoding changes, add the case to `test/fixtures.json` so ports in other languages can use it.
3. Run `npm test`. There is nothing to install. For the Kotlin version, see [kotlin/README.md](kotlin/README.md).
4. Open a pull request that says what was wrong and shows a before and after line.

If a subtitle file is repaired badly, open an issue with a few lines you wrote yourself that show the same problem. Please do not upload whole film or series subtitles, which are usually under copyright.

A change to how text is repaired should be made in both versions. If you only know one of the languages, say so in the pull request and someone can help with the other.

## Good first tasks

- Read ASS/SSA files (`src/formats.js`)
- Read MicroDVD `.sub` files (`src/formats.js`)
- Move misplaced brackets and quotation marks (`src/rtl.js`)
- Convert between `0-9` and `٠-٩` as an option (`src/rtl.js`)
- Add test lines for Persian, Urdu or Kurdish
- Check for overlapping cues and cues that are too short to read
- Process a whole folder from the command line (`bin/arsub.js`)
- Report which TVs and players need `--embed-rtl` or `--bom`
- Translate the README into Arabic
