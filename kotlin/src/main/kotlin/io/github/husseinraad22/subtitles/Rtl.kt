package io.github.husseinraad22.subtitles

import io.github.husseinraad22.subtitles.PunctuationOrder.LEGACY
import io.github.husseinraad22.subtitles.PunctuationOrder.LOGICAL

// One line is weak evidence of the punctuation order, so it is decided for a whole file.

private val MARKS = Regex("""[\u200E\u200F\u202A-\u202E\u2066-\u2069]|&(?:lrm|rlm);""")

// A tag, a WebVTT timestamp, an ASS code, a direction entity, or one character.
private val TOKEN = Regex("""</?[A-Za-z][^>]*>|<[0-9][0-9:.]*>|\{\\[^}]*\}|&(?:lrm|rlm);|[\s\S]""")

// The Arabic question mark and semicolon are strongly right-to-left, so at the end
// of a line they display correctly either way. Only at the front are they misplaced.
private const val END_PUNCTUATION = ".,:!?\u060C\u2026"
private const val START_PUNCTUATION = "$END_PUNCTUATION\u061B\u061F"
private const val DASHES = "-\u2013\u2014"

private fun isRtlChar(char: Char): Boolean =
    char in '\u0590'..'\u08FF' || char in '\uFB1D'..'\uFDFF' || char in '\uFE70'..'\uFEFC'

private fun isHidden(token: String): Boolean =
    if (token.length == 1) {
        token[0].let { it == '\r' || it == '\u200E' || it == '\u200F' || it in '\u202A'..'\u202E' || it in '\u2066'..'\u2069' }
    } else {
        // Every longer token is markup, except a character outside the basic plane.
        token[0] == '<' || token[0] == '{' || token[0] == '&'
    }

private fun tokenize(line: String): List<String> {
    val tokens = ArrayList<String>(line.length)
    TOKEN.forEachMatch(line) { tokens += it.group() }
    return tokens
}

private class Line(
    val open: String,
    val startDash: String,
    val startMarks: String,
    val core: String,
    val endMarks: String,
    val endDash: String,
    val close: String,
)

/** Split a line into its movable edges. Null if its text does not start in an RTL script. */
private fun analyseLine(line: String): Line? {
    // Nothing to move in lines without right-to-left text, which are common.
    if (line.none(::isRtlChar)) return null
    val tokens = tokenize(line)
    val visible = tokens.indices.filter { !isHidden(tokens[it]) }
    var start = 0
    var end = visible.lastIndex
    fun at(i: Int) = tokens[visible[i]]
    fun isOneOf(i: Int, chars: String) = at(i).length == 1 && at(i)[0] in chars
    fun isSpaceAt(i: Int) = at(i).length == 1 && at(i)[0].isSpace()
    fun skipSpaces(): Boolean {
        val before = start
        while (start <= end && isSpaceAt(start)) start++
        return start > before
    }
    fun skipSpacesBack(): Boolean {
        val before = end
        while (end >= start && isSpaceAt(end)) end--
        return end < before
    }

    skipSpaces()
    skipSpacesBack()
    val first = start
    val last = end
    var startDash = ""
    var endDash = ""
    var startMarks = ""
    var endMarks = ""
    if (start <= end && isOneOf(start, DASHES)) {
        startDash = at(start++)
        if (skipSpaces()) startDash += " "
    }
    while (start <= end && isOneOf(start, START_PUNCTUATION)) startMarks += at(start++)
    if (startMarks.isNotEmpty()) skipSpaces()
    if (end > start && isOneOf(end, DASHES)) {
        endDash = at(end--)
        if (skipSpacesBack()) endDash += " "
    }
    while (end > start && isOneOf(end, END_PUNCTUATION)) endMarks = at(end--) + endMarks
    if (endMarks.isNotEmpty()) skipSpacesBack()
    if (start > end || !isRtlChar(at(start)[0])) return null

    fun join(from: Int, to: Int) = tokens.subList(from, to).joinToString("")
    fun hidden(from: Int, to: Int) = tokens.subList(from, to).filter(::isHidden).joinToString("")
    return Line(
        open = join(0, visible[first]) + hidden(visible[first], visible[start]),
        startDash = startDash,
        startMarks = startMarks,
        core = join(visible[start], visible[end] + 1),
        endMarks = endMarks,
        endDash = endDash,
        close = hidden(visible[end] + 1, visible[last] + 1) + join(visible[last] + 1, tokens.size),
    )
}

/** An ellipsis may belong at either end, so it says nothing about the order. */
private fun isClear(marks: String): Boolean =
    marks.isNotEmpty() && !(marks.length > 1 && marks.all { it == '.' }) && !marks.all { it == '\u2026' }

private fun lineOrder(line: Line?): PunctuationOrder? = when {
    line == null -> null
    isClear(line.startMarks) && line.endMarks.isEmpty() -> LEGACY
    isClear(line.endMarks) && line.startMarks.isEmpty() -> LOGICAL
    else -> null
}

/** Decide which punctuation order a file uses, from the text of all its cues. */
public fun detectPunctuationOrder(texts: Iterable<String>): PunctuationReport {
    var logical = 0
    var legacy = 0
    for (text in texts) {
        for (line in text.split('\n')) {
            when (lineOrder(analyseLine(line))) {
                LOGICAL -> logical++
                LEGACY -> legacy++
                null -> Unit
            }
        }
    }
    val total = logical + legacy
    val confidence = if (total == 0) 0.0 else maxOf(logical, legacy).toDouble() / total
    val winner = if (legacy > logical) LEGACY else LOGICAL
    return PunctuationReport(if (total >= 2 && confidence >= 0.8) winner else null, confidence, logical, legacy)
}

/**
 * Convert text between punctuation orders. [from] describes the whole file.
 * When it equals [to], only lines that clearly disagree with it are changed.
 */
public fun convertPunctuationOrder(text: String, from: PunctuationOrder, to: PunctuationOrder): String =
    text.mapLines { line -> convertLine(line, from, to) }

private fun convertLine(line: String, from: PunctuationOrder, to: PunctuationOrder): String {
    val parts = analyseLine(line) ?: return line
    val own = lineOrder(parts)
    if (own == to || (from == to && own == null)) return line

    var startDash = parts.startDash
    var endDash = parts.endDash
    if (to == LOGICAL && startDash.isEmpty()) {
        startDash = endDash
        endDash = ""
    } else if (to == LEGACY && endDash.isEmpty()) {
        endDash = startDash
        startDash = ""
    }
    if (endDash.endsWith(' ')) endDash = " " + endDash.dropLast(1)
    val result = parts.open + startDash + parts.endMarks.reversed() + parts.core +
        parts.startMarks.reversed() + endDash + parts.close
    // Direction marks would undo the point of the legacy order.
    return if (to == LEGACY) stripDirectionMarks(result) else result
}

/** Remove invisible direction marks. */
public fun stripDirectionMarks(text: String): String = text.replace(MARKS, "")

private val LATIN_PUNCTUATION = Regex("""([\u0621-\u0652])([$SPACE]*)([?,;])""")

/** Use Arabic forms of ? , ; when they follow an Arabic letter. */
public fun useArabicPunctuation(text: String): String =
    LATIN_PUNCTUATION.replaceEach(text) { match ->
        match.group(1).orEmpty() + match.group(2).orEmpty() + when (match.group(3)) {
            "?" -> "\u061F"
            "," -> "\u060C"
            else -> "\u061B"
        }
    }

/**
 * Mark every line that contains right-to-left text as a right-to-left line.
 * This also fixes the word order of lines that begin with an English word.
 * Not every player honours the marks, so test yours. Expects logical order.
 */
public fun embedRtl(text: String): String =
    stripDirectionMarks(text).mapLines { line ->
        val tokens = tokenize(line)
        if (tokens.none { !isHidden(it) && isRtlChar(it[0]) }) return@mapLines line
        val first = tokens.indexOfFirst { !isHidden(it) }
        val last = tokens.indexOfLast { !isHidden(it) }
        fun join(from: Int, to: Int) = tokens.subList(from, to).joinToString("")
        join(0, first) + "\u202B" + join(first, last + 1) + "\u202C" + join(last + 1, tokens.size)
    }
