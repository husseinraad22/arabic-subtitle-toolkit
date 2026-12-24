package io.github.husseinraad22.subtitles

import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.nio.charset.Charset

private val CP1252_BYTES = byteMap(CP1252)
private val CP1256_BYTES = byteMap(CP1256)

private fun byteMap(table: String): Map<Char, Byte> =
    table.withIndex().associate { (i, char) -> char to (i + 128).toByte() }

private fun isRtlLetter(char: Char): Boolean =
    // Hebrew letters, then Arabic letters including the Persian, Urdu and Kurdish additions.
    char in '\u05D0'..'\u05EA' || char in '\u0621'..'\u064A' || char in '\u0671'..'\u06D3'

/** Turn text back into single bytes, or null if a character does not fit. */
private fun toBytes(text: String, map: Map<Char, Byte>): ByteArray? {
    val bytes = ByteArray(text.length)
    text.forEachIndexed { i, char ->
        bytes[i] = if (char.code < 128) char.code.toByte() else map[char] ?: return null
    }
    return bytes
}

private fun decodeStrictUtf8(bytes: ByteArray): String? =
    try {
        // A new decoder reports malformed input instead of replacing it.
        Charsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes)).toString().removePrefix("\uFEFF")
    } catch (_: CharacterCodingException) {
        null
    }

private fun isAsciiLetter(byte: Byte?): Boolean =
    byte != null && (byte in 0x41..0x5A || byte in 0x61..0x7A)

/** Guess a single-byte encoding from which letter bytes are used. */
private fun guessSingleByte(bytes: ByteArray): String {
    var letters = 0
    var besideAscii = 0
    var lowRange = 0 // 0xC0-0xDF: over half the Arabic alphabet, only vowel points in Hebrew
    var isoOnly = 0 // 0xE7-0xEB: ه و ى ي in ISO-8859-6, French accents in windows-1256
    for (i in bytes.indices) {
        val value = bytes[i].toInt() and 0xFF
        if (value < 0xC0) continue
        letters++
        if (isAsciiLetter(bytes.getOrNull(i - 1)) || isAsciiLetter(bytes.getOrNull(i + 1))) besideAscii++
        if (value <= 0xDF) lowRange++
        if (value in 0xE7..0xEB) isoOnly++
    }
    return when {
        letters == 0 -> "windows-1256"
        besideAscii.toDouble() / letters > 0.5 -> "windows-1252"
        lowRange.toDouble() / letters < 0.1 -> "windows-1255"
        isoOnly.toDouble() / letters > 0.05 -> "iso-8859-6"
        else -> "windows-1256"
    }
}

private fun decodeNamed(bytes: ByteArray, encoding: String): String {
    val table = when (encoding.lowercase()) {
        "windows-1252" -> CP1252
        "windows-1255" -> CP1255
        "windows-1256" -> CP1256
        "iso-8859-6" -> ISO_8859_6
        else -> return String(bytes, Charset.forName(encoding)).removePrefix("\uFEFF")
    }
    val chars = CharArray(bytes.size) { i ->
        val value = bytes[i].toInt() and 0xFF
        if (value < 128) value.toChar() else table[value - 128]
    }
    return String(chars)
}

/** UTF-16 without a byte order mark: digits and line breaks leave zeros on one side. */
private fun guessUtf16(bytes: ByteArray): String? {
    val zeros = IntArray(2)
    bytes.forEachIndexed { i, byte -> if (byte == 0.toByte()) zeros[i % 2]++ }
    val total = zeros[0] + zeros[1]
    return when {
        total == 0 || total < bytes.size * 0.1 -> null
        zeros[1] >= total * 0.9 -> "utf-16le"
        zeros[0] >= total * 0.9 -> "utf-16be"
        else -> null
    }
}

/** UTF-8 that was read as windows-1252 ("Ø§Ù„") or windows-1256 ("ط§ظ„"). */
private fun repairUtf8Line(line: String): String {
    if (line.all { it.code < 128 }) return line
    for (map in listOf(CP1252_BYTES, CP1256_BYTES)) {
        val decoded = toBytes(line, map)?.let(::decodeStrictUtf8) ?: continue
        // Two letters at least: one valid pair can occur by chance in good text.
        if (decoded != line && decoded.count(::isRtlLetter) >= 2) return decoded
    }
    return line
}

/** A right-to-left single-byte encoding that was read as windows-1252 ("ÇáÓáÇã"). */
private fun looksReadAs1252(text: String): Boolean {
    if (text.any(::isRtlLetter)) return false
    var words = 0
    var accentedOnly = 0
    var i = 0
    while (i < text.length) {
        val start = i
        var plain = false
        while (i < text.length) {
            val char = text[i]
            val ascii = char in 'A'..'Z' || char in 'a'..'z'
            if (!ascii && char !in '\u00C0'..'\u00FF') break
            if (ascii) plain = true
            i++
        }
        if (i == start) {
            i++
            continue
        }
        words++
        // European words mix accents with plain letters; these words have no plain letters.
        if (!plain && i - start > 1) accentedOnly++
    }
    return accentedOnly > 0 && accentedOnly * 2 >= words
}

/** Repair text that was decoded with the wrong encoding. Good text is returned unchanged. */
public fun repairMojibake(text: String): String {
    val repaired = text.mapLines(::repairUtf8Line)
    if (!looksReadAs1252(repaired)) return repaired
    val lines = repaired.split('\n').map { it to toBytes(it, CP1252_BYTES) }
    val sample = lines.flatMap { (_, bytes) -> (bytes ?: ByteArray(0)).asList() + 10.toByte() }.toByteArray()
    val encoding = guessSingleByte(sample)
    return lines.joinToString("\n") { (line, bytes) -> if (bytes == null) line else decodeNamed(bytes, encoding) }
}

/**
 * Decode subtitle bytes. Without an explicit [encoding]: byte order mark, UTF-16
 * pattern, strict UTF-8, then a guess between windows-1256, ISO-8859-6,
 * windows-1255 and windows-1252.
 *
 * @throws IllegalArgumentException if [encoding] is not a known encoding name.
 */
@JvmOverloads
public fun decodeSubtitle(bytes: ByteArray, encoding: String? = null): DecodedSubtitle {
    fun result(name: String, guessed: Boolean) = DecodedSubtitle(decodeNamed(bytes, name), name, guessed)
    if (encoding != null) return result(encoding, false)
    if (bytes.size >= 2) {
        if (bytes[0] == 0xFF.toByte() && bytes[1] == 0xFE.toByte()) return result("utf-16le", false)
        if (bytes[0] == 0xFE.toByte() && bytes[1] == 0xFF.toByte()) return result("utf-16be", false)
    }
    guessUtf16(bytes)?.let { return result(it, true) }
    decodeStrictUtf8(bytes)?.let { return DecodedSubtitle(it, "utf-8", false) }
    return result(guessSingleByte(bytes), true)
}
