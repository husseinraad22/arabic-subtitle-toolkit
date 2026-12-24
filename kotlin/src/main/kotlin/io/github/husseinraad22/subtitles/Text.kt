package io.github.husseinraad22.subtitles

// Android's regex engine gives \s and \d a wider meaning than desktop Java does,
// and requires a literal } to be escaped. Patterns in this library therefore spell
// out whitespace and digits, so they behave the same everywhere.

/** Whitespace except the line feed, for use inside a regex character class. */
internal const val INLINE_SPACE: String =
    """\t\u000B\u000C\r \u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF"""

/** All whitespace, for use inside a regex character class. */
internal const val SPACE: String = """\n$INLINE_SPACE"""

internal fun Char.isSpace(): Boolean = when (this) {
    in '\t'..'\r', ' ', '\u00A0', '\u1680', in '\u2000'..'\u200A',
    '\u2028', '\u2029', '\u202F', '\u205F', '\u3000', '\uFEFF' -> true
    else -> false
}

internal fun String.trimSpace(): String = trim { it.isSpace() }

internal fun String.isBlankLine(): Boolean = all { it.isSpace() }

/**
 * Visit every match with a single matcher. Kotlin's findAll, and its replace with a lambda, start a new matcher for
 * each match, and on Android each of those copies the whole input into native memory: a normal file ran out of memory.
 */
internal inline fun Regex.forEachMatch(text: String, action: (java.util.regex.Matcher) -> Unit) {
    val matcher = toPattern().matcher(text)
    while (matcher.find()) action(matcher)
}

/** Replace every match, with a single matcher for the same reason. */
internal inline fun Regex.replaceEach(text: String, change: (java.util.regex.Matcher) -> String): String {
    val result = StringBuilder(text.length)
    var end = 0
    forEachMatch(text) { match ->
        result.append(text, end, match.start()).append(change(match))
        end = match.end()
    }
    return if (end == 0) text else result.append(text, end, text.length).toString()
}

internal fun String.mapLines(change: (String) -> String): String =
    split('\n').joinToString("\n", transform = change)
