/* One-off codemod: retune the roof colours of the house palettes. */
import { readFileSync, writeFileSync } from 'node:fs';

const p = '/Users/alf/amsterdam-1665/src/world/materials.ts';
let s = readFileSync(p, 'utf8');

// [roof, roofAlt] per palette, in order
const roofs = [
  ['#4a4038', '#5b4f45'], // warm brick — brown pantile
  ['#3b3a3f', '#49484e'], // deep umber — grey slate
  ['#55423a', '#665046'], // pale blonde — red-brown tile
  ['#45464b', '#53545a'], // grey weathered
  ['#463a36', '#564643'], // oxblood
  ['#4e453b', '#5e5246'], // ochre
  ['#3d3f45', '#4b4e55'], // chalk plaster front
  ['#32343a', '#3e4148'], // sooted warehouse
];

let i = 0;
s = s.replace(/(\s+)roof: '#[0-9a-f]{6}',\n(\s+)roofAlt: '#[0-9a-f]{6}',/g, (_m, ind1, ind2) => {
  const [r, ra] = roofs[i % roofs.length];
  i += 1;
  return `${ind1}roof: '${r}',\n${ind2}roofAlt: '${ra}',`;
});

writeFileSync(p, s);
console.log('roofs retuned:', i);
