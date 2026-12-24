import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import {
  convertPunctuationOrder,
  convertSubtitle,
  decodeSubtitle,
  detectPunctuationOrder,
  embedRtl,
  fixSubtitle,
  formatSubtitle,
  parseSubtitle,
  plainText,
  repairMojibake,
  retime,
  sortCues,
  stripDirectionMarks,
  useArabicPunctuation,
} from '../src/index.js';

const fixtures = JSON.parse(readFileSync(new URL('./fixtures.json', import.meta.url), 'utf8'));
const HELLO = 'السلام عليكم';
const HELLO_1256 = Buffer.from(fixtures.encodings[0].hex, 'hex');
const srt = (...texts) =>
  texts.map((text, i) => `${i + 1}\n00:00:0${i + 1},000 --> 00:00:0${i + 1},500\n${text}\n`).join('\n');
const utf8 = (text) => new TextEncoder().encode(text);

test('fixtures: single-byte encodings are told apart', () => {
  for (const { encoding, hex, text } of fixtures.encodings) {
    assert.deepEqual(decodeSubtitle(Buffer.from(hex, 'hex')), { text, encoding, guessed: true });
  }
});

test('fixtures: garbled text is repaired and good text is left alone', () => {
  for (const { input, output } of fixtures.mojibake) {
    assert.equal(repairMojibake(input), output);
    assert.equal(repairMojibake(srt(input)), srt(output));
  }
});

test('fixtures: punctuation order converts both ways and is safe to repeat', () => {
  for (const { logical, legacy } of fixtures.roundTrips) {
    assert.equal(convertPunctuationOrder(legacy, { from: 'legacy', to: 'logical' }), logical);
    assert.equal(convertPunctuationOrder(logical, { from: 'logical', to: 'legacy' }), legacy);
    assert.equal(convertPunctuationOrder(logical, { from: 'logical', to: 'logical' }), logical);
    assert.equal(convertPunctuationOrder(legacy, { from: 'legacy', to: 'legacy' }), legacy);
  }
  for (const { from, input, output } of fixtures.toLogical) {
    assert.equal(convertPunctuationOrder(input, { from, to: 'logical' }), output);
  }
});

test('fixtures: punctuation order is detected for a whole file', () => {
  for (const { texts, order } of fixtures.detect) assert.equal(detectPunctuationOrder(texts).order, order);
});

test('fixtures: plain text', () => {
  for (const { input, output } of fixtures.plain) assert.equal(plainText(input), output);
});

test('decodes UTF-8 and UTF-16, with or without a byte order mark', () => {
  assert.deepEqual(decodeSubtitle(utf8(HELLO)), { text: HELLO, encoding: 'utf-8', guessed: false });
  const text = srt(HELLO);
  for (const [mark, guessed] of [['\uFEFF', false], ['', true]]) {
    const little = decodeSubtitle(Buffer.from(mark + text, 'utf16le'));
    const big = decodeSubtitle(Buffer.from(mark + text, 'utf16le').swap16());
    assert.deepEqual(little, { text, encoding: 'utf-16le', guessed });
    assert.deepEqual(big, { text, encoding: 'utf-16be', guessed });
  }
});

test('reads SRT with CRLF, missing numbers, blank lines and Arabic digits in times', () => {
  const doc = parseSubtitle(
    '\uFEFF1\r\n00:00:01,000 --> 00:00:02,000\r\nأول\r\n\r\nسطر\r\n\r\n' +
      '00:00:03,000-->00:00:04,5\r\n1990\r\n\r\n' +
      '3\r\n٠٠:٠٠:٠٥,٠٠٠ --> ٠٠:٠٠:٠٦,٥٠٠\r\nثالث\u2028رابع',
  );
  assert.deepEqual(doc.cues.map((c) => c.text), ['أول\n\nسطر', '1990', 'ثالث\nرابع']);
  assert.equal(doc.cues[1].end, 4500);
  assert.deepEqual([doc.cues[2].start, doc.cues[2].end], [5000, 6500]);
  assert.match(formatSubtitle(doc), /^1\n00:00:01,000 --> 00:00:02,000\nأول\nسطر\n\n2\n/);
});

test('keeps VTT header, notes, ids and settings', () => {
  const vtt =
    'WEBVTT - title\n\nSTYLE\n::cue { color: red }\n\nintro\n00:00:01.000 --> 00:00:02.000 line:0\nأ\n\n' +
    'NOTE\n00:00:09.000 --> 00:00:10.000\nold cue\n\n01:00:03.000 --> 01:00:04.000\nب\n\nNOTE end\n';
  const doc = parseSubtitle(vtt);
  assert.equal(doc.cues.length, 2);
  assert.equal(formatSubtitle(doc), vtt);
});

test('reads VTT with missing blank lines or a leading blank line', () => {
  const doc = parseSubtitle('\nWEBVTT\nX-MAP=1\n1\n00:01.500 --> 00:02.000\na\n2\n00:03.000 --> 00:04.000\nb');
  assert.equal(doc.format, 'vtt');
  assert.equal(doc.header, 'WEBVTT\nX-MAP=1');
  assert.deepEqual(doc.cues.map((c) => [c.id, c.start, c.text]), [['1', 1500, 'a'], ['2', 3000, 'b']]);
  assert.equal(parseSubtitle('WEBVTT\n00:01.000 --> 00:02.000\nx').cues[0].text, 'x');
});

test('rejects input with no cues', () => {
  assert.throws(() => parseSubtitle('hello'), /No subtitle cues/);
  assert.throws(() => parseSubtitle(''), /No subtitle cues/);
  assert.throws(() => parseSubtitle('WEBVTT\n'), /No subtitle cues/);
});

test('converts SRT to VTT and back', () => {
  const vtt = convertSubtitle(parseSubtitle(srt('{\\an8}<i>A & B</i> <font color="red">1 < 2 &quot;</font>')), 'vtt');
  assert.equal(vtt.cues[0].text, '<i>A &amp; B</i> 1 &lt; 2 "');
  assert.equal(vtt.cues[0].settings, 'line:0');
  assert.equal(convertSubtitle(vtt, 'srt').cues[0].text, '<i>A & B</i> 1 < 2 "');
  const voiced = parseSubtitle('WEBVTT\n\n00:01.000 --> 00:02.000\n<v Sara><b.loud>x</b></v>');
  assert.equal(convertSubtitle(voiced, 'srt').cues[0].text, '<b>x</b>');
});

test('changes punctuation only after Arabic letters', () => {
  assert.equal(useArabicPunctuation('نعم, لماذا? Why? 1,000'), 'نعم، لماذا؟ Why? 1,000');
});

test('embeds RTL marks once, inside tags, including lines that start in English', () => {
  const once = embedRtl('<i>مرحبا.</i>\nJavaScript لغة\nHello');
  assert.equal(once, '<i>\u202Bمرحبا.\u202C</i>\n\u202BJavaScript لغة\u202C\nHello');
  assert.equal(embedRtl(once), once);
  assert.equal(stripDirectionMarks(once), '<i>مرحبا.</i>\nJavaScript لغة\nHello');
});

test('shifts, scales and sorts', () => {
  const cues = [{ start: 1000, end: 2000 }, { start: 2500, end: 4000 }];
  assert.deepEqual(retime(cues, { shift: -3000 }), [{ start: 0, end: 1000 }]);
  assert.deepEqual(retime(cues, { fromFps: 25, toFps: 50 })[1], { start: 1250, end: 2000 });
  assert.throws(() => retime(cues, { fromFps: 25 }), /both/);
  assert.throws(() => retime(cues, { fromFps: 25, toFps: 0 }), /greater than zero/);
  assert.deepEqual(sortCues([...cues].reverse()), cues);
});

test('fixSubtitle uses the order of the whole file', () => {
  const legacy = utf8(srt('.أول', '!ثان -', '...ثالث'));
  const fixed = fixSubtitle(legacy);
  assert.equal(fixed.text, srt('أول.', '- ثان!', 'ثالث...'));
  assert.equal(fixed.report.punctuation.order, 'legacy');
  assert.equal(fixed.report.movedPunctuation, 3);
  assert.equal(fixSubtitle(utf8(fixed.text), { order: 'legacy' }).text, srt('.أول', '!ثان -', '...ثالث'));
  assert.equal(fixSubtitle(legacy, { order: 'keep' }).text, srt('.أول', '!ثان -', '...ثالث'));

  const mixed = srt('.أول', 'ثان.', '...ثالث');
  assert.equal(fixSubtitle(utf8(mixed)).text, srt('أول.', 'ثان.', '...ثالث'));
  assert.equal(fixSubtitle(utf8(mixed), { order: 'legacy' }).text, mixed);
  assert.equal(fixSubtitle(utf8(mixed), { fromOrder: 'legacy' }).text, srt('أول.', 'ثان.', 'ثالث...'));
  assert.throws(() => fixSubtitle(legacy, { order: 'x' }), /Unknown punctuation order/);
  assert.throws(() => fixSubtitle(legacy, { order: 'legacy', embedRtl: true }), /logical order/);
});

test('fixSubtitle removes styling safely and reports sorting', () => {
  const input = '1\n00:00:05,000 --> 00:00:06,000\n{\\an8}<i>b</i> < c\n\n2\n00:00:01,000 --> 00:00:02,000\na\n';
  const { text, report } = fixSubtitle(utf8(input), { plain: true, to: 'vtt' });
  assert.match(text, /a\n\n1\n00:00:05\.000 --> 00:00:06\.000 line:0\nb &lt; c\n$/);
  assert.equal(report.reordered, true);
  assert.equal(fixSubtitle(utf8(srt('a', 'b'))).report.reordered, false);
});

test('command line writes a new file and never overwrites by accident', () => {
  const dir = mkdtempSync(join(tmpdir(), 'arsub-'));
  try {
    const input = join(dir, 'film.srt');
    const cue = (n) => Buffer.concat([Buffer.from(`${n}\n00:00:0${n},000 --> 00:00:0${n},500\n.`), HELLO_1256, Buffer.from('\n\n')]);
    const original = Buffer.concat([cue(1), cue(2)]);
    writeFileSync(input, original);
    const cli = fileURLToPath(new URL('../bin/arsub.js', import.meta.url));
    const run = (...args) => spawnSync(process.execPath, [cli, input, ...args], { encoding: 'utf8' });

    const first = run('--to', 'vtt', '--shift=500');
    assert.equal(first.status, 0, first.stderr);
    assert.match(first.stdout, /Punctuation order: legacy \(100%/);
    assert.equal(
      readFileSync(join(dir, 'film.fixed.vtt'), 'utf8'),
      `WEBVTT\n\n1\n00:00:01.500 --> 00:00:02.000\n${HELLO}.\n\n2\n00:00:02.500 --> 00:00:03.000\n${HELLO}.\n`,
    );
    assert.deepEqual(readFileSync(input), original);

    const second = run('--to', 'vtt');
    assert.equal(second.status, 1);
    assert.match(second.stderr, /already exists/);
    assert.equal(run('--to', 'vtt', '--force').status, 0);
    assert.match(run('--shift', 'abc').stderr, /needs a number/);
    assert.match(run('--to', 'ass').stderr, /Unknown format/);
  } finally {
    rmSync(dir, { recursive: true });
  }
});
