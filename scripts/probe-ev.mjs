/**
 * Quick sanity probe for the value model: where do specific codes land in their country's learn order?
 * Run after compute-code-ev.mjs:  node scripts/probe-ev.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (slug) => JSON.parse(fs.readFileSync(path.join(root, 'data', `${slug}.json`), 'utf8'));

const CASES = {
  'mx-3digit': {
    note: 'Mexico: 476 should be far down; 6x/8x/9x and the big cities near the top',
    codes: ['55/56', '81', '33', '664/663', '999/990', '998', '662', '614', '442/446', '444/440', '449', '477/479', '476', '443', '722/729', '777', '744', '951'],
  },
  'ar-3digit': {
    note: 'Argentina: 29x (Patagonia) before 23x (Buenos Aires province)',
    codes: ['11', '351', '261', '294', '297', '299', '296', '2901', '223', '221', '230', '236', '237', '2964'],
  },
  'ru-3digit': {
    note: 'Russia: 411/413/424 individually, 47x/48x not so much',
    codes: ['495-499', '812', '411', '413', '424', '423', '421', '471', '473', '474', '475', '472', '486', '487', '483'],
  },
  br: { note: 'Brazil: everything high', codes: ['11', '21', '31', '41', '51', '61', '71', '81', '85', '91', '92', '12', '13', '19', '68', '69'] },
  us: { note: 'US: biggest/farthest first, Midwest later', codes: ['212/917/646/332', '213', '907', '808', '206', '312/872', '305/786/645', '415', '404', '617'] },
};

for (const [slug, spec] of Object.entries(CASES)) {
  const q = read(slug);
  const byCode = new Map(q.features.map((f) => [f.code, f]));
  console.log(`\n== ${slug} (${q.features.length} codes) ${spec.note}`);
  for (const code of spec.codes) {
    const f = byCode.get(code) || q.features.find((x) => String(x.code).split('/').includes(code));
    if (!f) {
      console.log(`  ${code.padEnd(16)} (not in dataset)`);
      continue;
    }
    console.log(
      `  ${String(f.code).slice(0, 16).padEnd(16)} #${String(f.evRank).padStart(3)}  EV ${String(f.evScore).padStart(2)} [${f.evGrade}]  pop ${(f.pop / 1e6).toFixed(2)}M  ${f.areaKm2.toLocaleString('en-US').padStart(9)} km2  ${(f.placeName || '').slice(0, 30)}`
    );
  }
}
