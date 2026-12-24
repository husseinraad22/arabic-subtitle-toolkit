package io.github.husseinraad22.subtitles

import com.google.gson.JsonObject
import com.google.gson.JsonParser
import io.github.husseinraad22.subtitles.PunctuationOrder.LEGACY
import io.github.husseinraad22.subtitles.PunctuationOrder.LOGICAL
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class ToolkitTest {
    private val fixtures = JsonParser.parseString(File("../test/fixtures.json").readText()).asJsonObject

    private fun cases(name: String): List<JsonObject> =
        fixtures.getAsJsonArray(name).map { it.asJsonObject }.also { assertTrue(it.isNotEmpty()) }

    private fun JsonObject.text(name: String): String = get(name).asString

    private fun order(name: String): PunctuationOrder? =
        if (name == "unclear") null else PunctuationOrder.valueOf(name.uppercase())

    private fun srt(vararg texts: String): String = texts.withIndex().joinToString("\n") { (i, text) ->
        "${i + 1}\n00:00:0${i + 1},000 --> 00:00:0${i + 1},500\n$text\n"
    }

    @Test
    fun `fixtures - single-byte encodings are told apart`() {
        for (case in cases("encodings")) {
            val bytes = case.text("hex").chunked(2).map { it.toInt(16).toByte() }.toByteArray()
            assertEquals(DecodedSubtitle(case.text("text"), case.text("encoding"), true), decodeSubtitle(bytes))
        }
    }

    @Test
    fun `fixtures - garbled text is repaired and good text is left alone`() {
        for (case in cases("mojibake")) {
            assertEquals(case.text("output"), repairMojibake(case.text("input")))
            assertEquals(srt(case.text("output")), repairMojibake(srt(case.text("input"))))
        }
    }

    @Test
    fun `fixtures - punctuation order converts both ways and is safe to repeat`() {
        for (case in cases("roundTrips")) {
            val logical = case.text("logical")
            val legacy = case.text("legacy")
            assertEquals(logical, convertPunctuationOrder(legacy, LEGACY, LOGICAL))
            assertEquals(legacy, convertPunctuationOrder(logical, LOGICAL, LEGACY))
            assertEquals(logical, convertPunctuationOrder(logical, LOGICAL, LOGICAL))
            assertEquals(legacy, convertPunctuationOrder(legacy, LEGACY, LEGACY))
        }
        for (case in cases("toLogical")) {
            assertEquals(
                case.text("output"),
                convertPunctuationOrder(case.text("input"), order(case.text("from"))!!, LOGICAL),
            )
        }
    }

    @Test
    fun `fixtures - punctuation order is detected for a whole file`() {
        for (case in cases("detect")) {
            val texts = case.getAsJsonArray("texts").map { it.asString }
            assertEquals(order(case.text("order")), detectPunctuationOrder(texts).order)
        }
    }

    @Test
    fun `fixtures - plain text`() {
        for (case in cases("plain")) assertEquals(case.text("output"), plainText(case.text("input")))
    }

    @Test
    fun `decodes UTF-8 and UTF-16, with or without a byte order mark`() {
        val text = srt("السلام عليكم")
        assertEquals(DecodedSubtitle(text, "utf-8", false), decodeSubtitle(text.toByteArray()))
        assertEquals(text, decodeSubtitle("\uFEFF$text".toByteArray()).text)
        for ((name, charset) in listOf("utf-16le" to Charsets.UTF_16LE, "utf-16be" to Charsets.UTF_16BE)) {
            assertEquals(DecodedSubtitle(text, name, false), decodeSubtitle("\uFEFF$text".toByteArray(charset)))
            assertEquals(DecodedSubtitle(text, name, true), decodeSubtitle(text.toByteArray(charset)))
        }
        assertEquals("", decodeSubtitle(ByteArray(0)).text)
    }

    @Test
    fun `reads damaged SRT`() {
        val doc = parseSubtitle(
            "\uFEFF1\r\n00:00:01,000 --> 00:00:02,000\r\nأول\r\n\r\nسطر\r\n\r\n" +
                "00:00:03,000-->00:00:04,5\r\n1990\r\n\r\n" +
                "3\r\n٠٠:٠٠:٠٥,٠٠٠ --> ٠٠:٠٠:٠٦,٥٠٠\r\nثالث\u2028رابع",
        )
        assertEquals(listOf("أول\n\nسطر", "1990", "ثالث\nرابع"), doc.cues.map { it.text })
        assertEquals(listOf(2000L, 4500L, 6500L), doc.cues.map { it.endMs })
        assertTrue(formatSubtitle(doc).startsWith("1\n00:00:01,000 --> 00:00:02,000\nأول\nسطر\n\n2\n"))
    }

    @Test
    fun `reads neighbouring timing lines without failing`() {
        val doc = parseSubtitle("00:00:01,000 --> 00:00:02,000\n00:00:03,000 --> 00:00:04,000\nb")
        assertEquals(listOf("", "b"), doc.cues.map { it.text })
    }

    @Test
    fun `keeps VTT header, notes, ids and settings`() {
        val vtt = "WEBVTT - title\n\nSTYLE\n::cue { color: red }\n\nintro\n00:00:01.000 --> 00:00:02.000 line:0\nأ\n\n" +
            "NOTE\n00:00:09.000 --> 00:00:10.000\nold cue\n\n01:00:03.000 --> 01:00:04.000\nب\n\nNOTE end\n"
        val doc = parseSubtitle(vtt)
        assertEquals(2, doc.cues.size)
        assertEquals(vtt, formatSubtitle(doc))
    }

    @Test
    fun `reads VTT with missing blank lines or a leading blank line`() {
        val doc = parseSubtitle("\nWEBVTT\nX-MAP=1\n1\n00:01.500 --> 00:02.000\na\n2\n00:03.000 --> 00:04.000\nb")
        assertEquals("WEBVTT\nX-MAP=1", doc.header)
        assertEquals(listOf("1" to "a", "2" to "b"), doc.cues.map { it.id to it.text })
    }

    @Test
    fun `rejects input with no cues`() {
        for (input in listOf("", "hello", "WEBVTT\n")) {
            assertThrows(SubtitleParseException::class.java) { parseSubtitle(input) }
        }
    }

    @Test
    fun `converts SRT to VTT and back`() {
        val source = parseSubtitle(srt("{\\an8}<I>A & B</I> <font color=\"red\">1 < 2 &quot;</font>"))
        val vtt = convertSubtitle(source, SubtitleFormat.VTT)
        assertEquals("<i>A &amp; B</i> 1 &lt; 2 \"", vtt.cues[0].text)
        assertEquals("line:0", vtt.cues[0].settings)
        assertEquals("<i>A & B</i> 1 < 2 \"", convertSubtitle(vtt, SubtitleFormat.SRT).cues[0].text)
    }

    @Test
    fun `embeds marks and Arabic punctuation`() {
        val once = embedRtl("<i>مرحبا.</i>\nJavaScript لغة\nHello")
        assertEquals("<i>\u202Bمرحبا.\u202C</i>\n\u202BJavaScript لغة\u202C\nHello", once)
        assertEquals(once, embedRtl(once))
        assertEquals("نعم، لماذا؟ Why? 1,000", useArabicPunctuation("نعم, لماذا? Why? 1,000"))
    }

    @Test
    fun `shifts, scales and sorts`() {
        val cues = listOf(Cue("1", 1000, 2000, "a"), Cue("2", 2500, 4000, "b"))
        assertEquals(listOf(Cue("2", 0, 1000, "b")), retime(cues, shiftMs = -3000))
        assertEquals(Cue("2", 1250, 2000, "b"), retime(cues, fromFps = 25.0, toFps = 50.0)[1])
        assertEquals(cues, sortCues(cues.reversed()))
        assertThrows(IllegalArgumentException::class.java) { retime(cues, fromFps = 25.0) }
        assertThrows(IllegalArgumentException::class.java) { retime(cues, fromFps = 25.0, toFps = 0.0) }
        assertThrows(IllegalArgumentException::class.java) { retime(cues, fromFps = Double.NaN, toFps = 25.0) }
    }

    @Test
    fun `fixSubtitle uses the order of the whole file`() {
        val legacy = srt(".أول", "!ثان -", "...ثالث")
        val fixed = fixSubtitle(legacy.toByteArray())
        assertEquals(srt("أول.", "- ثان!", "ثالث..."), fixed.toText())
        assertEquals(LEGACY, fixed.report.punctuation.order)
        assertEquals(3, fixed.report.movedPunctuation)
        assertFalse(fixed.report.reordered)
        assertEquals(legacy, fixSubtitle(legacy.toByteArray(), FixOptions(order = null)).toText())

        val mixed = srt(".أول", "ثان.", "...ثالث")
        assertEquals(srt("أول.", "ثان.", "...ثالث"), fixSubtitle(mixed.toByteArray()).toText())
        assertEquals(mixed, fixSubtitle(mixed.toByteArray(), FixOptions(order = LEGACY)).toText())
        assertThrows(IllegalArgumentException::class.java) {
            fixSubtitle(mixed.toByteArray(), FixOptions(order = LEGACY, embedRtl = true))
        }
    }

    /** On Android every matcher copies its whole input into native memory, so one matcher per match runs out of it. */
    @Test
    fun `never starts a matcher for each match`() {
        val sources = java.io.File("src/main/kotlin").walk().filter { it.extension == "kt" }.toList()
        check(sources.isNotEmpty())
        val bad = Regex("""\.findAll\(|[A-Z_]{3,}\.replace\(|\.next\(\)""")
        assertEquals(emptyList<String>(), sources.filter { bad.containsMatchIn(it.readText()) }.map { it.name })
    }
}
