package io.github.husseinraad22.subtitles

public enum class SubtitleFormat { SRT, VTT }

/** Where a file stores the punctuation that ends a right-to-left sentence. */
public enum class PunctuationOrder {
    /** "مرحبا!" Standard Unicode order, for players with right-to-left lines. */
    LOGICAL,

    /** "!مرحبا" Typed at the front, for old players with left-to-right lines. */
    LEGACY,
}

public data class Cue(
    val id: String,
    val startMs: Long,
    val endMs: Long,
    val text: String,
    /** WebVTT cue settings, such as "line:0". */
    val settings: String = "",
    /** WebVTT blocks (NOTE, STYLE, REGION) that come before this cue. */
    val before: List<String> = emptyList(),
)

public data class SubtitleDocument(
    val format: SubtitleFormat,
    val cues: List<Cue>,
    val header: String = "",
    val trailing: List<String> = emptyList(),
)

public data class DecodedSubtitle(
    val text: String,
    val encoding: String,
    /** True when the bytes do not prove the encoding. */
    val guessed: Boolean,
)

public data class PunctuationReport(
    /** Null when the file gives no clear answer. */
    val order: PunctuationOrder?,
    /** Share of telling lines that agree with the majority, from 0 to 1. */
    val confidence: Double,
    val logical: Int,
    val legacy: Int,
)

public data class FixOptions(
    /** Source encoding; detected when null. */
    val encoding: String? = null,
    /** Output format; same as the input when null. */
    val to: SubtitleFormat? = null,
    /** Milliseconds to add to every cue. */
    val shiftMs: Long = 0,
    val fromFps: Double? = null,
    val toFps: Double? = null,
    /** Punctuation order to produce; null leaves punctuation where it is. */
    val order: PunctuationOrder? = PunctuationOrder.LOGICAL,
    /** Order the file uses now; detected when null. */
    val fromOrder: PunctuationOrder? = null,
    /** Remove tags and ASS codes. */
    val plain: Boolean = false,
    /** Change ? , ; to their Arabic forms after Arabic letters. */
    val arabicPunctuation: Boolean = false,
    /** Add invisible right-to-left marks. */
    val embedRtl: Boolean = false,
)

public data class FixReport(
    val encoding: String,
    val encodingGuessed: Boolean,
    val repairedMojibake: Boolean,
    val from: SubtitleFormat,
    val to: SubtitleFormat,
    val droppedCues: Int,
    val reordered: Boolean,
    val punctuation: PunctuationReport,
    val movedPunctuation: Int,
)

public data class FixResult(val document: SubtitleDocument, val report: FixReport) {
    /** The repaired file as text, ready to save as UTF-8. */
    public fun toText(): String = formatSubtitle(document)
}

/** The input has no readable subtitle cues. */
public class SubtitleParseException(message: String) : Exception(message)
