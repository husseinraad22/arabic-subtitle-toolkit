package io.github.husseinraad22.subtitles

private const val TIME = """(?:([0-9]{1,6}):)?([0-9]{1,2}):([0-9]{2})[,.]([0-9]{1,3})"""
private val TIMING_LINE = Regex("""[$SPACE]*$TIME[$SPACE]*-->[$SPACE]*$TIME([^\n]*)""")
private val TIMING_MARKS = Regex("""[\u200E\u200F\u202A-\u202E]""")

private class Timing(val startMs: Long, val endMs: Long, val settings: String)

private fun toAsciiDigits(text: String): String {
    if (text.none { it in '\u0660'..'\u0669' || it in '\u06F0'..'\u06F9' }) return text
    return buildString(text.length) {
        for (char in text) {
            append(
                when (char) {
                    in '\u0660'..'\u0669' -> '0' + (char - '\u0660')
                    in '\u06F0'..'\u06F9' -> '0' + (char - '\u06F0')
                    else -> char
                },
            )
        }
    }
}

private fun toMs(hours: String, minutes: String, seconds: String, fraction: String): Long =
    (hours.toLongOrNull() ?: 0) * 3_600_000 + minutes.toLong() * 60_000 + seconds.toLong() * 1000 +
        fraction.padEnd(3, '0').toLong()

private fun parseTiming(line: String): Timing? {
    if ("-->" !in line) return null
    // Direction marks and Arabic digits both turn up in timing lines of damaged files.
    val clean = toAsciiDigits(line).let { if (it.all { char -> char.code < 128 }) it else it.replace(TIMING_MARKS, "") }
    val match = TIMING_LINE.matchEntire(clean) ?: return null
    val g = match.groupValues
    return Timing(toMs(g[1], g[2], g[3], g[4]), toMs(g[5], g[6], g[7], g[8]), g[9].trimSpace())
}

private fun isNumber(line: String): Boolean =
    line.trimSpace().let { trimmed -> trimmed.isNotEmpty() && trimmed.all { it in '0'..'9' } }

private fun parseSrt(lines: List<String>): List<Cue> {
    // Split on timing lines, not blank lines: blank lines inside a cue are common.
    class Found(val timing: Timing, val line: Int, val from: Int)
    val found = lines.mapIndexedNotNull { i, line ->
        parseTiming(line)?.let { timing ->
            val hasIndex = i > 0 && isNumber(toAsciiDigits(lines[i - 1]))
            Found(timing, i, if (hasIndex) i - 1 else i)
        }
    }
    return found.mapIndexed { i, cue ->
        // An index line can itself follow directly after a timing line, leaving no text.
        val end = maxOf(cue.line + 1, found.getOrNull(i + 1)?.from ?: lines.size)
        val text = lines.subList(cue.line + 1, end)
            .dropWhile { it.isBlankLine() }
            .dropLastWhile { it.isBlankLine() }
            .joinToString("\n")
        Cue((i + 1).toString(), cue.timing.startMs, cue.timing.endMs, text)
    }
}

private fun startsWithWord(text: String, word: String): Boolean =
    text.startsWith(word) && (text.length == word.length || text[word.length].isSpace())

private fun isVttComment(block: List<String>): Boolean =
    block.isNotEmpty() && listOf("NOTE", "STYLE", "REGION").any { startsWithWord(block[0], it) }

/** Group VTT lines into blocks. Blank lines separate them, and so does a second timing line. */
private fun splitVttBlocks(lines: List<String>): List<List<String>> {
    val blocks = mutableListOf<List<String>>()
    var block = mutableListOf<String>()
    var closed = true // the header, or a cue that already has its timing
    fun finish() {
        if (block.isNotEmpty()) blocks += block
        block = mutableListOf()
        closed = false
    }
    for (line in lines) {
        if (line.isBlankLine()) {
            finish()
            continue
        }
        if (parseTiming(line) != null && !isVttComment(block)) {
            if (closed && block.isNotEmpty()) {
                // Only a number is safely a cue id here; anything else is text or header.
                val id = if (block.size > 1 && isNumber(block.last())) block.removeAt(block.lastIndex) else null
                finish()
                if (id != null) block += id
            }
            closed = true
        }
        block += line
    }
    finish()
    return blocks
}

private fun parseVtt(lines: List<String>): SubtitleDocument {
    val blocks = splitVttBlocks(lines)
    val cues = mutableListOf<Cue>()
    var pending = mutableListOf<String>()
    for (block in blocks.drop(1)) {
        val at = if (parseTiming(block[0]) != null) 0 else 1
        val timing = if (isVttComment(block)) null else block.getOrNull(at)?.let(::parseTiming)
        if (timing == null) {
            pending += block.joinToString("\n")
            continue
        }
        cues += Cue(
            id = if (at == 1) block[0].trimSpace() else "",
            startMs = timing.startMs,
            endMs = timing.endMs,
            text = block.drop(at + 1).joinToString("\n"),
            settings = timing.settings,
            before = pending,
        )
        pending = mutableListOf()
    }
    return SubtitleDocument(SubtitleFormat.VTT, cues, blocks.first().joinToString("\n"), pending)
}

private val LINE_BREAK = Regex("""\r\n?|[\u2028\u2029]""")

/**
 * Parse SRT or WebVTT text.
 *
 * @throws SubtitleParseException if there are no cues in it.
 */
@Throws(SubtitleParseException::class)
public fun parseSubtitle(input: String): SubtitleDocument {
    val text = input.trimStart { it.isSpace() }.replace(LINE_BREAK, "\n")
    val lines = text.split('\n')
    val doc = if (startsWithWord(text, "WEBVTT")) parseVtt(lines) else SubtitleDocument(SubtitleFormat.SRT, parseSrt(lines))
    if (doc.cues.isEmpty()) {
        throw SubtitleParseException("No subtitle cues found: this is not a readable SRT or VTT file.")
    }
    return doc
}

private fun formatTime(ms: Long, separator: Char): String {
    val total = maxOf(0, ms)
    fun pad(value: Long, size: Int = 2) = value.toString().padStart(size, '0')
    return pad(total / 3_600_000) + ":" + pad(total / 60_000 % 60) + ":" +
        pad(total / 1000 % 60) + separator + pad(total % 1000, 3)
}

private val ENTITIES = mapOf(
    "amp" to "&", "lt" to "<", "gt" to ">", "quot" to "\"", "apos" to "'",
    "nbsp" to "\u00A0", "lrm" to "\u200E", "rlm" to "\u200F",
)
private val ENTITY = Regex("""&(?:#([0-9]+)|#[xX]([0-9A-Fa-f]+)|([A-Za-z]+));""")

private fun decodeEntities(text: String): String {
    if ('&' !in text) return text
    return ENTITY.replaceEach(text) { match ->
        val name = match.group(3)
        if (name != null) {
            ENTITIES[name.lowercase()] ?: match.group()
        } else {
            val code = match.group(1)?.toLongOrNull() ?: match.group(2)?.toLongOrNull(16)
            if (code != null && code in 1..0x10FFFF) String(Character.toChars(code.toInt())) else match.group()
        }
    }
}

private fun escapeVtt(text: String): String =
    text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")

private val ASS_CODE = Regex("""\{\\[^}]*\}""")
private val ANY_TAG = Regex("""</?[A-Za-z][^>]*>|<[0-9][0-9:.]*>""")
private val FONT_TAG = Regex("""</?[Ff][Oo][Nn][Tt]\b[^>]*>""")
private val BASIC_TAG = Regex("""</?[BbIiUu]>""")
private val VTT_BASIC_TAG = Regex("""<(/?)([biu])(?:[.$SPACE][^>]*)?>""")
private val VTT_OTHER_TAG = Regex("""<(?!/?[biu]>)[^>]*>""")
private val TOP_POSITION = Regex("""\{\\an[789]\}""")
private val INNER_BLANK_LINES = Regex("""\n(?:[$INLINE_SPACE]*\n)+""")

/** Text as a viewer should read it: no tags, no ASS codes, entities decoded. */
public fun plainText(text: String): String =
    decodeEntities(
        text.let { if ('{' in it) it.replace(ASS_CODE, "") else it }
            .let { if ('<' in it) it.replace(ANY_TAG, "") else it },
    )

/** Remove all styling from a document, for players that show tags as text. */
public fun removeStyling(doc: SubtitleDocument): SubtitleDocument =
    doc.copy(
        cues = doc.cues.map { cue ->
            val plain = plainText(cue.text)
            cue.copy(text = if (doc.format == SubtitleFormat.VTT) escapeVtt(plain) else plain)
        },
    )

private fun srtTextToVtt(text: String): String {
    val source = text.replace(ASS_CODE, "").replace(FONT_TAG, "")
    return buildString {
        var end = 0
        BASIC_TAG.forEachMatch(source) { tag ->
            append(escapeVtt(decodeEntities(source.substring(end, tag.start()))))
            append(tag.group().lowercase())
            end = tag.end()
        }
        append(escapeVtt(decodeEntities(source.substring(end))))
    }
}

private fun vttTextToSrt(text: String): String =
    decodeEntities(text.replace(VTT_BASIC_TAG, "<$1$2>").replace(VTT_OTHER_TAG, ""))

/** Convert a document to another format. Styling the target cannot hold is removed. */
public fun convertSubtitle(doc: SubtitleDocument, format: SubtitleFormat): SubtitleDocument {
    if (doc.format == format) return doc
    val toVtt = format == SubtitleFormat.VTT
    val cues = doc.cues.map { cue ->
        cue.copy(
            // {\an7}, {\an8} and {\an9} are the usual SRT way to ask for the top of the screen.
            settings = if (toVtt && TOP_POSITION.containsMatchIn(cue.text)) "line:0" else "",
            text = if (toVtt) srtTextToVtt(cue.text) else vttTextToSrt(cue.text),
            before = emptyList(),
        )
    }
    return SubtitleDocument(format, cues, header = if (toVtt) "WEBVTT" else "")
}

/** Write a document in its own format. SRT cues are renumbered from 1. */
public fun formatSubtitle(doc: SubtitleDocument): String {
    // A blank line would end the cue early for most players.
    fun body(cue: Cue) = cue.text.replace(INNER_BLANK_LINES, "\n")
    if (doc.format == SubtitleFormat.SRT) {
        return doc.cues.withIndex().joinToString("\n") { (i, cue) ->
            "${i + 1}\n${formatTime(cue.startMs, ',')} --> ${formatTime(cue.endMs, ',')}\n${body(cue)}\n"
        }
    }
    val blocks = mutableListOf(doc.header)
    for (cue in doc.cues) {
        val timing = "${formatTime(cue.startMs, '.')} --> ${formatTime(cue.endMs, '.')} ${cue.settings}".trimSpace()
        blocks += cue.before
        blocks += listOf(cue.id, timing, body(cue)).filter { it.isNotEmpty() }.joinToString("\n")
    }
    return (blocks + doc.trailing).joinToString("\n\n") + "\n"
}
