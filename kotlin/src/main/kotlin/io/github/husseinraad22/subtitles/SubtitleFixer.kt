package io.github.husseinraad22.subtitles

/** Put cues in time order, which some players need. Cues that start together keep their order. */
public fun sortCues(cues: List<Cue>): List<Cue> = cues.sortedBy { it.startMs }

/**
 * Retime cues: first scale from one frame rate to another, then shift by
 * milliseconds. Cues that would end before zero are dropped.
 */
@JvmOverloads
public fun retime(cues: List<Cue>, shiftMs: Long = 0, fromFps: Double? = null, toFps: Double? = null): List<Cue> {
    require((fromFps == null) == (toFps == null)) { "Give both frame rates, or neither." }
    val ratio = if (fromFps == null || toFps == null) 1.0 else fromFps / toFps
    require(fromFps == null || (fromFps > 0 && ratio > 0 && !ratio.isInfinite())) {
        "Frame rates must be greater than zero."
    }
    fun move(time: Long) = Math.round(time * ratio + shiftMs)
    return cues
        .map { it.copy(startMs = maxOf(0, move(it.startMs)), endMs = move(it.endMs)) }
        .filter { it.endMs > 0 }
}

/**
 * Repair a subtitle file.
 *
 * @throws SubtitleParseException if the bytes hold no subtitle cues.
 * @throws IllegalArgumentException if the options are invalid.
 */
@JvmOverloads
@Throws(SubtitleParseException::class)
public fun fixSubtitle(bytes: ByteArray, options: FixOptions = FixOptions()): FixResult {
    require(!(options.order == PunctuationOrder.LEGACY && options.embedRtl)) {
        "Right-to-left marks need the logical order."
    }
    val decoded = decodeSubtitle(bytes, options.encoding)
    val repaired = repairMojibake(decoded.text)
    val input = parseSubtitle(repaired)
    var doc = convertSubtitle(input, options.to ?: input.format)
    if (options.plain) doc = removeStyling(doc)

    val detected = detectPunctuationOrder(doc.cues.map { it.text })
    // In the standard order a leading full stop is wrong in any file, so clear cases are fixed even in a mixed one.
    val from = options.fromOrder ?: detected.order
        ?: PunctuationOrder.LOGICAL.takeIf { options.order == PunctuationOrder.LOGICAL }
    val retimed = retime(doc.cues, options.shiftMs, options.fromFps, options.toFps)
    val sorted = sortCues(retimed)
    var moved = 0
    val cues = sorted.map { cue ->
        var text = cue.text
        if (options.order != null && from != null) text = convertPunctuationOrder(text, from, options.order)
        if (text != cue.text) moved++
        if (options.arabicPunctuation) text = useArabicPunctuation(text)
        if (options.embedRtl) text = embedRtl(text)
        cue.copy(text = text)
    }
    return FixResult(
        doc.copy(cues = cues),
        FixReport(
            encoding = decoded.encoding,
            encodingGuessed = decoded.guessed,
            repairedMojibake = repaired != decoded.text,
            from = input.format,
            to = doc.format,
            droppedCues = input.cues.size - cues.size,
            reordered = sorted.indices.any { sorted[it] !== retimed[it] },
            punctuation = detected,
            movedPunctuation = moved,
        ),
    )
}
