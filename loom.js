// The sequence is fixed for reproducible tests, not for generating secrets.
function randomSource(seed) {
  let state = 2166136261;
  for (const byte of Buffer.from(seed, 'utf8')) {
    state = Math.imul(state ^ byte, 16777619) >>> 0;
  }
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let x = Math.imul(state ^ (state >>> 15), state | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return (x ^ (x >>> 14)) >>> 0;
  };
}

function range(lo, hi, random) {
  const size = hi - lo + 1;
  if (![lo, hi].every(Number.isSafeInteger) || size < 1 || size > 2 ** 32) {
    throw Error('expected ordered integer limits spanning at most 2^32 values');
  }
  const cutoff = Math.floor(2 ** 32 / size) * size;
  return () => {
    let raw;
    do { raw = random(); } while (raw >= cutoff);
    return lo + raw % size;
  };
}

function day(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw Error('date must use YYYY-MM-DD');
  }
  const ms = Date.parse(value);
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== value) {
    throw Error('invalid calendar date');
  }
  return ms / 86400000;
}

function rejectUnknown(obj, allowed) {
  for (const key of Object.keys(obj)) {
    if (!allowed.includes(key)) throw Error('unexpected option ' + key);
  }
}

function fieldGenerator(field, prior, random, count) {
  const check = (...allowed) => rejectUnknown(field, ['name', 'type', ...allowed]);
  switch (field.type) {
    case 'sequence': {
      check('start', 'width', 'prefix');
      const { start = 1, width = 0, prefix = '' } = field;
      if (!Number.isSafeInteger(start) || start < 0 || !Number.isSafeInteger(start + (count - 1))
        || !Number.isInteger(width) || width < 0 || width > 40 || typeof prefix !== 'string') {
        throw Error('invalid sequence settings');
      }
      if (!prefix && !width) return i => start + i;
      return i => prefix + String(start + i).padStart(width, '0');
    }
    case 'integer':
      check('min', 'max');
      return range(field.min, field.max, random);
    case 'decimal': {
      check('min', 'max', 'digits');
      const { min, max, digits = 2 } = field;
      if (!Number.isInteger(digits) || digits < 0 || digits > 6) throw Error('invalid precision');
      const factor = 10 ** digits;
      const scaled = n => {
        if (!Number.isFinite(n) || Number(n.toFixed(digits)) !== n) {
          throw Error('limits must fit precision');
        }
        return Math.round(n * factor);
      };
      const choose = range(scaled(min), scaled(max), random);
      return () => choose() / factor;
    }
    case 'choice': {
      check('values');
      const { values } = field;
      if (!Array.isArray(values) || !values.length ||
          !values.every(v => typeof v === 'string' || typeof v === 'boolean' || Number.isFinite(v))) {
        throw Error('expected a non-empty list of primitive choices');
      }
      const choose = range(0, values.length - 1, random);
      return () => values[choose()];
    }
    case 'date': {
      check('from', 'to');
      const choose = range(day(field.from), day(field.to), random);
      return () => new Date(choose() * 86400000).toISOString().slice(0, 10);
    }
    case 'boolean': {
      check('probability');
      const { probability = 0.5 } = field;
      if (!Number.isFinite(probability) || probability < 0 || probability > 1) {
        throw Error('probability must be between 0 and 1');
      }
      return () => random() < probability * 2 ** 32;
    }
    case 'template': {
      check('text');
      const placeholder = /\{([a-zA-Z_][a-zA-Z0-9_]*)\}/g;
      if (typeof field.text !== 'string' || /[{}]/.test(field.text.replace(placeholder, ''))) {
        throw Error('invalid placeholder');
      }
      for (const [, key] of field.text.matchAll(placeholder)) {
        if (!prior.has(key)) throw Error('unknown or forward reference ' + key);
      }
      return (_, row) => field.text.replace(placeholder, (_, key) => String(row[key]));
    }
    default:
      throw Error('unknown type ' + field.type);
  }
}

function csvRow(values) {
  return values.map(value => {
    const s = String(value);
    return /[",\r\n]/.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s;
  }).join(',') + '\r\n';
}

export function* generate(schema, {seed = 'demo', count = 10, format = 'json'} = {}) {
  if (!Number.isInteger(count) || count < 0 || count > 100000) throw Error('count must be 0..100000');
  if (!['json', 'jsonl', 'csv'].includes(format)) throw Error('format must be json, jsonl or csv');
  if (!Array.isArray(schema?.fields) || !schema.fields.length) throw Error('expected a fields array');
  rejectUnknown(schema, ['fields']);
  const random = randomSource(seed);
  const names = new Set();
  const plan = schema.fields.map(field => {
    const name = field?.name;
    if (typeof name !== 'string' || !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name) || names.has(name)) {
      throw Error('invalid or repeated field ' + name);
    }
    try {
      const produce = fieldGenerator(field, names, random, count);
      names.add(name);
      return {name, produce};
    } catch (err) {
      throw Error(name + ': ' + err.message);
    }
  });
  if (format === 'json') yield '[\n';
  if (format === 'csv') yield csvRow([...names]);
  for (let i = 0; i < count; i++) {
    const row = Object.create(null);
    for (const {name, produce} of plan) row[name] = produce(i, row);
    if (format === 'csv') yield csvRow(Object.values(row));
    else if (format === 'jsonl') yield JSON.stringify(row) + '\n';
    else yield '  ' + JSON.stringify(row) + (i + 1 < count ? ',\n' : '\n');
  }
  if (format === 'json') yield ']\n';
}
