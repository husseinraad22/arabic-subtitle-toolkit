# Kotlin version

The same subtitle repairs as the JavaScript version, for Android and other JVM apps. It needs only the Kotlin standard library and is compiled to Java 8 bytecode.

It is not on Maven Central yet. The full tests run on desktop Java. Decoding, parsing and punctuation repair have also been used in an app on one Android 12 TV, with English and Arabic SRT files.

## Add it to an app

Download this repository, then point your app's `settings.gradle.kts` at this folder:

```kotlin
includeBuild("../arabic-subtitle-toolkit/kotlin")
```

And in your app module's `build.gradle.kts`:

```kotlin
implementation("io.github.husseinraad22:arabic-subtitle-toolkit:0.2.0")
```

## Repair a downloaded file

```kotlin
import io.github.husseinraad22.subtitles.*

val result = fixSubtitle(bytes, FixOptions(plain = true))

for (cue in result.document.cues) {
    // cue.startMs, cue.endMs, cue.text
}
```

`plain = true` removes tags, which suits apps that draw captions themselves. For a player such as Media3, leave it out and pass `result.toText()` to the player as UTF-8.

`fixSubtitle` throws `SubtitleParseException` when the file has no cues. Call it off the main thread.

## Fix punctuation only

```kotlin
val order = detectPunctuationOrder(texts).order // null when unclear
if (order != null) {
    val fixed = texts.map { convertPunctuationOrder(it, from = order, to = PunctuationOrder.LOGICAL) }
}
// For a file that mixes both orders, from = LOGICAL fixes only the lines that are clearly wrong.
```

## Develop

With JDK 17 and Gradle 8.9 or newer 8.x, run `gradle test` in this folder. Text and encoding cases come from `../test/fixtures.json`, which both versions must pass.

Do not use Kotlin's `findAll`, or `replace` with a lambda, on subtitle text. They start a new matcher for every match, and on Android each one copies the whole input into native memory, which crashed a TV with a normal file. Use `forEachMatch` and `replaceEach` in `Text.kt`.
