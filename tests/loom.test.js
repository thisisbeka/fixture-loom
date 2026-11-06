import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {generate} from '../loom.js';

const schema = JSON.parse(readFileSync('examples/dispatch.json', 'utf8'));
const make = (spec, opt) => [...generate(spec, opt)].join('');
const single = fields => JSON.parse(make({fields}, {count: 1}))[0];

test('known seed, column order and inclusive leap day', () => {
  const expected = 'id,depot,boxes,pickup,insured,label\r\n' +
    'D-0041,east,4,2024-02-27,true,east/D-0041\r\n' +
    'D-0042,west,2,2024-02-29,true,west/D-0042\r\n';
  assert.equal(make(schema, {seed: 'harbor', format: 'csv', count: 2}), expected);
});

test('same records across JSON and JSONL', () => {
  const rows = JSON.parse(make(schema));
  assert.deepEqual(make(schema, {format: 'jsonl'}).trim().split('\n').map(JSON.parse), rows);
  assert.notDeepEqual(JSON.parse(make(schema, {seed: 'other'})), rows);
});

test('CSV escaping', () => {
  const spec = {fields: [{name:'x', type:'choice', values:['"a",\nb']}]};
  assert.equal(make(spec, {format:'csv', count:1}), 'x\r\n"""a"",\nb"\r\n');
});

test('constant ranges, probability edges and template', () => {
  const row = single([
    {name:'id', type:'sequence', start:0},
    {name:'value', type:'decimal', min:-0.1, max:-0.1},
    {name:'active', type:'boolean', probability:0},
    {name:'other', type:'boolean', probability:1},
    {name:'when', type:'date', from:'2000-02-29', to:'2000-02-29'},
    {name:'key', type:'template', text:'{active}-{value}-{id}'}
  ]);
  assert.deepEqual(row, {id:0,value:-0.1,active:false,other:true,when:'2000-02-29',key:'false--0.1-0'});
});

test('bad fields fail before first byte', () => {
  for (const bad of [
    {type:'choice',values:[]}, {type:'integer',min:3,max:2},
    {type:'decimal',min:0,max:2.556}, {type:'template',text:'{future}'},
    {type:'date',from:'2023-02-29',to:'2024-01-01'},
    {type:'sequence',width:100}, {type:'boolean',probability:1.01}, {type:'boolean',typo:true},
  ]) {
    assert.throws(() => generate({fields:[{name:'foo', ...bad}]}).next(), /foo:/);
  }
});

test('zero count and invalid count', () => {
  assert.deepEqual(JSON.parse(make(schema, {count:0})), []);
  assert.equal(make(schema, {format:'jsonl', count:0}), '');
  assert.throws(() => make(schema, {count:100001}));
});

test('field names must be unique', () => {
  assert.throws(() => make({fields:[schema.fields[0], schema.fields[0]]}), /repeated/);
});

test('CLI diagnostics', () => {
  const result = spawnSync(process.execPath, ['cli.js', 'examples/dispatch.json', '--count', '2.5']);
  assert.equal(result.status, 2);
  assert.equal(result.stdout.length, 0);
  assert.match(result.stderr.toString(), /count/);
});
