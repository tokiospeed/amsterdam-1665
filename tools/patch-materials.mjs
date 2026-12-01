/* One-off codemod: add `lead` and `bronze` to the material palette. */
import { readFileSync, writeFileSync } from 'node:fs';

const p = '/Users/alf/amsterdam-1665/src/world/materials.ts';
let s = readFileSync(p, 'utf8');

s = s.replace(
  '  thatch: string;\n  paint: string;\n}',
  '  thatch: string;\n  lead: string;\n  bronze: string;\n  paint: string;\n}',
);

s = s.replace(
  "  'thatch',\n  'paint',\n] as const;",
  "  'thatch',\n  'lead',\n  'bronze',\n  'paint',\n] as const;",
);

const lead = ['#5d646b', '#565d64', '#616870', '#4f565d', '#585f66', '#5e656c', '#5a6168', '#4b5259'];
const bronze = ['#5d7558', '#567052', '#5f7859', '#4f6b53', '#587054', '#5e7659', '#4e6c54', '#47614d'];
let i = 0;
s = s.replace(/(\s+thatch: '#[0-9a-f]{6}',)/g, (m, g1) => {
  const out = `${g1}\n      lead: '${lead[i]}',\n      bronze: '${bronze[i]}',`;
  i += 1;
  return out;
});

writeFileSync(p, s);
console.log('palettes patched:', i);
