import { readFileSync, writeFileSync } from 'node:fs';

const file = new URL('../src/render/scene.ts', import.meta.url).pathname;
const src = readFileSync(file, 'utf8');
const lines = src.split('\n');

const start = lines.findIndex((l) => l.startsWith('/** Is a point inside the outline of a parcel? */'));
if (start < 0) throw new Error('helper start not found');

// the helpers run to the end of clipToField
let end = -1;
for (let i = start; i < lines.length; i++) {
  if (lines[i].startsWith('function clipToField(')) {
    // find its closing brace at column 0
    for (let j = i; j < lines.length; j++) {
      if (lines[j] === '}') {
        end = j;
        break;
      }
    }
    break;
  }
}
if (end < 0) throw new Error('helper end not found');

const helpers = lines.splice(start, end - start + 1);

// trim a possible trailing blank line duplication
while (helpers.length && helpers[helpers.length - 1].trim() === '') helpers.pop();

while (lines.length && lines[lines.length - 1].trim() === '') lines.pop();
lines.push('', ...helpers, '');

writeFileSync(file, lines.join('\n'));
console.log(`moved helpers from ${start + 1}..${end + 1} to end of file`);
