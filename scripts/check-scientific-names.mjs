// Fails if the mobile and admin-web copies of the scientific-name files differ.
//
// The list of known names and the parser that italicises them exist twice,
// byte-for-byte identical, because Metro/EAS (mobile) and Vite (admin-web)
// cannot safely import from outside their own project folder. Edit one,
// copy it over the other, then run:
//
//   node scripts/check-scientific-names.mjs
//
// Line endings are ignored, so a CRLF checkout does not trigger a false alarm.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const PAIRS = [
  ['mobile/src/constants/scientificNames.ts', 'admin-web/src/constants/scientificNames.ts'],
  ['mobile/src/utils/formatSciText.ts', 'admin-web/src/utils/formatSciText.ts'],
];

const read = (file) => readFileSync(join(root, file), 'utf8').replace(/\r\n/g, '\n');

let drifted = false;
for (const [mobile, admin] of PAIRS) {
  if (read(mobile) === read(admin)) {
    console.log(`ok       ${mobile}`);
  } else {
    drifted = true;
    console.error(`DIFFERS  ${mobile}\n         ${admin}`);
  }
}

if (drifted) {
  console.error('\nThe two copies must be identical. Copy the one you edited over the other.');
  process.exit(1);
}
