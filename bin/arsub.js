#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { extname } from 'node:path';
import { parseArgs } from 'node:util';
import { fixSubtitle } from '../src/index.js';

const HELP = `Usage: arsub <file> [options]

Repairs an Arabic SRT or VTT file and writes a new UTF-8 file next to it.
The original is never changed unless you name it with --out and add --force.

  -o, --out <file>       Output file (default: <name>.fixed.<format>)
      --to <srt|vtt>     Convert to this format
      --shift <ms>       Move all cues; use --shift=-500 for earlier
      --fps <from:to>    Change frame rate, for example 25:23.976
      --encoding <name>  Source encoding, if detection is wrong
      --order <name>     Punctuation order to write: logical (default), legacy
                         for old players, or keep
      --from-order <name>  Order the file uses now, if detection is wrong
      --plain            Remove styling, for players that show tags as text
      --punctuation      Change ? , ; to Arabic forms after Arabic letters
      --embed-rtl        Add invisible marks for players that ignore RTL
      --bom              Start the file with a UTF-8 byte order mark
  -f, --force            Replace the output file if it exists
  -h, --help             Show this help`;

function number(value, name) {
  const result = value.trim() === '' ? NaN : Number(value);
  if (!Number.isFinite(result)) throw new Error(`${name} needs a number, not "${value}".`);
  return result;
}

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: 'string', short: 'o' },
      to: { type: 'string' },
      shift: { type: 'string' },
      fps: { type: 'string' },
      encoding: { type: 'string' },
      order: { type: 'string' },
      'from-order': { type: 'string' },
      plain: { type: 'boolean' },
      punctuation: { type: 'boolean' },
      'embed-rtl': { type: 'boolean' },
      bom: { type: 'boolean' },
      force: { type: 'boolean', short: 'f' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) return console.log(HELP);
  if (positionals.length !== 1) throw new Error('Give exactly one subtitle file. See arsub --help.');

  const options = {
    to: values.to,
    encoding: values.encoding,
    arabicPunctuation: values.punctuation,
    embedRtl: values['embed-rtl'],
    order: values.order,
    fromOrder: values['from-order'],
    plain: values.plain,
  };
  if (values.shift !== undefined) options.shift = number(values.shift, '--shift');
  if (values.fps !== undefined) {
    const rates = values.fps.split(':');
    if (rates.length !== 2) throw new Error('--fps needs two rates, for example 25:23.976.');
    [options.fromFps, options.toFps] = rates.map((rate) => number(rate, '--fps'));
  }

  const [input] = positionals;
  const { text, report } = fixSubtitle(readFileSync(input), options);
  const base = input.slice(0, input.length - extname(input).length);
  const output = values.out ?? `${base}.fixed.${report.to}`;
  try {
    writeFileSync(output, (values.bom ? '\uFEFF' : '') + text, { flag: values.force ? 'w' : 'wx' });
  } catch (error) {
    if (error.code === 'EEXIST') throw new Error(`${output} already exists. Use --force to replace it.`);
    throw error;
  }

  console.log(`Wrote ${output}`);
  console.log(`  Encoding: ${report.encoding}${report.encodingGuessed ? ' (guessed; use --encoding if the text is wrong)' : ''}`);
  if (report.repairedMojibake) console.log('  Repaired garbled Arabic text');
  if (report.from !== report.to) console.log(`  Converted ${report.from} to ${report.to}`);
  const { order, confidence } = report.punctuation;
  if (values['from-order']) console.log(`  Punctuation order: ${values['from-order']} (set by you)`);
  else if (order === 'unclear') console.log('  Punctuation order: unclear, so only clearly misplaced marks were moved (use --from-order to set it)');
  else console.log(`  Punctuation order: ${order} (${Math.floor(confidence * 100)}% of telling lines)`);
  if (report.movedPunctuation) console.log(`  Moved punctuation in ${report.movedPunctuation} cues`);
  if (report.reordered) console.log('  Sorted cues into time order');
  if (report.droppedCues) console.log(`  Dropped ${report.droppedCues} cues that would end before 00:00`);
  console.log(`  Cues: ${report.cues}`);
}

try {
  main();
} catch (error) {
  console.error(`arsub: ${error.message}`);
  process.exitCode = 1;
}
