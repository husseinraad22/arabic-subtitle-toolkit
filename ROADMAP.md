# Roadmap

## The problem worth solving

General subtitle tools already exist. [Subtitle Edit](https://github.com/SubtitleEdit/subtitleedit) covers most manual repair, and [ArabicSubKit](https://github.com/aulcard1/ArabicSubKit) is a similar JavaScript toolkit. This project focuses on what apps need while they are running:

**Work out how a right-to-left subtitle file was written, then give the player text it can show correctly.**

Files use two punctuation orders. No single paragraph direction shows both correctly, as the Android Media3 maintainers explain in [issue 3454](https://github.com/androidx/media/issues/3454). They fixed the standard order and are leaving the older one to apps.

## Done in 0.2

| Problem | Evidence |
|---|---|
| Detect the punctuation order of a whole file, and convert both ways | [Media3](https://github.com/androidx/media/issues/3454), [mpv](https://github.com/mpv-player/mpv/issues/18518), [Bazarr](https://github.com/morpheus65535/bazarr/issues/1732) |
| Keep tags and speaker dashes correct while converting | [Bazarr](https://github.com/morpheus65535/bazarr/pull/3300) |
| Mark right-to-left lines that begin with an English word | [mpv](https://github.com/mpv-player/mpv/issues/12978) |
| Tell windows-1256, ISO-8859-6, windows-1255 and windows-1252 apart | [ExoPlayer](https://github.com/google/ExoPlayer/issues/3869), [Plex](https://forums.plex.tv/t/problem-with-plex-experience-and-hebrew-subtitles-in-tvos-and-ios/931228) |
| Remove codes such as `{\an8}` that some TVs print | [Plex](https://forums.plex.tv/t/roku-ass-tags-on-srt-subtitles-display-problem/901727) |
| Sort cues that are out of order | [ExoPlayer](https://github.com/google/ExoPlayer/issues/3742) |

The Kotlin library in `kotlin/` does the same. Both versions run the cases in `test/fixtures.json`, and gave identical results on 6,000 randomly generated files.

## Next

1. **Test on more real files.** Of 23 Arabic files checked so far, 13 used the older order, 5 the standard one, and 5 gave no clear answer. Detection still needs measuring on Persian and Hebrew files, and `--embed-rtl` needs testing on real players.
2. **Test the Kotlin library on more Android devices.** So far it has run in an app on one Android 12 TV. Media3 1.12 is adding a hook for apps to supply their own encoding detector, which this could fill.
3. **Publish** to npm and Maven Central.

## Later

- Quotation marks and brackets in the legacy order
- ASS/SSA input
- Remove advert cues, always listing what was removed
- Two-point sync, for files that drift

## Not planned

Audio sync, translation and drawing subtitles on screen. Other projects do these well.

Urdu and Kurdish text should work, but we have found few reports of what goes wrong there. Examples are welcome.
