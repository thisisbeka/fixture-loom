import {readFile} from 'node:fs/promises';
import {pipeline} from 'node:stream/promises';
import {parseArgs} from 'node:util';
import {generate} from './loom.js';

const usage = 'node cli.js SCHEMA.json [--count 10] [--seed demo] [--format json|jsonl|csv]';
try {
  const {positionals, values} = parseArgs({
    allowPositionals: true,
    options: {
      count: {type: 'string', default: '10'},
      seed: {type: 'string'},
      format: {type: 'string'},
      help: {type: 'boolean', short: 'h'}
    }
  });
  if (values.help) {
    console.log(usage);
  } else {
    if (positionals.length !== 1) throw Error(usage);
    if (!/^\d+$/.test(values.count)) throw Error('expected a non-negative count');
    const schema = JSON.parse(await readFile(positionals[0], 'utf8'));
    const chunks = generate(schema, {...values, count: Number(values.count)});
    await pipeline(chunks, process.stdout);
  }
} catch (err) {
  if (err.code !== 'EPIPE') {
    console.error('fixture-loom: ' + err.message);
    process.exitCode = 2;
  }
}
