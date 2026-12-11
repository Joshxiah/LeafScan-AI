#!/usr/bin/env node
/**
 * English <-> Cebuano sync check for LeafScan AI.
 *
 *   node scripts/check-translation-sync.mjs
 *
 * 1. APP STRINGS  (mobile/src/i18n/translations.ts)
 *    Every key in `en` must exist in `ceb` and the other way round, with
 *    no empty text. (TypeScript already refuses to compile a missing key;
 *    this also catches empty strings and text left untranslated.)
 *
 * 2. DATABASE  (diseases + treatment_recommendations, the Library text)
 *    Every English column must have its *_ceb twin filled in, and the
 *    other way round. Rows the CAO typed in the admin platform are
 *    English-only (the admin has no Cebuano field) - they are listed on
 *    their own, as "needs a Cebuano translation". Also checks that every
 *    disease has its Level 5 (planning) rows in both languages.
 *    Uses the backend/.env database settings; override with
 *    DB_HOST / DB_PORT / DB_USER / DB_PASSWORD / DB_NAME. If the database
 *    cannot be reached, this part is skipped (and says so).
 *
 * 3. CONTENT RULES  (both of the above)
 *    No brand names, no "mix chemicals" wording, none of the old Cebuano
 *    words the content review replaced.
 *
 * Exit code 1 when anything FAILS; "info" lines never fail the run.
 */

import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const requireFrom = (dir) => createRequire(path.join(root, dir, 'noop.js'));

let failures = 0;
const fail = (msg) => {
  failures += 1;
  console.log(`  FAIL  ${msg}`);
};
const info = (msg) => console.log(`  info  ${msg}`);

// ------------------------------------------------------------------
// Content rules (the December 2026 review). Each: [pattern, why]
// ------------------------------------------------------------------
const RULES = [
  [/Etiage|Armure|SC 300/i, 'brand / trade name (use the active ingredient only)'],
  [/gisagol|alone or combined|mga kombinasyon niini|combinations of these/i, 'tells farmers to mix chemicals (no cocktails)'],
  [/Pag-ilis-ilis|pag-ilis og|ili-ilis/i, 'old crop-rotation wording (now "Pag puli-puli")'],
  [/\b[Ii]daro\b/, 'old word "idaro" (now "daruhon")'],
  // 2026-12-11: the reviewed content file deliberately uses "ani" (harvest, in the
  // insurance text and the 1953 outbreak sentence) and "Pagbantay sa Uma" (the
  // Field Monitoring card title), so those two rules were removed.
];
function checkRules(where, text) {
  for (const [pattern, why] of RULES) {
    if (pattern.test(text)) fail(`${where}: ${why} -> "${text.slice(0, 90).replace(/\s+/g, ' ')}..."`);
  }
}

// ------------------------------------------------------------------
// 1. App strings
// ------------------------------------------------------------------
console.log('\n1. App strings - mobile/src/i18n/translations.ts');
{
  const ts = requireFrom('mobile')('typescript');
  const source = readFileSync(path.join(root, 'mobile/src/i18n/translations.ts'), 'utf8');
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', js)(mod, mod.exports, () => ({}));
  const { en, ceb } = mod.exports;

  const flatten = (value, prefix = '', out = new Map()) => {
    if (typeof value === 'function') value = value('<disease>'); // e.g. reaction(disease)
    if (typeof value === 'string') out.set(prefix, value);
    else if (Array.isArray(value)) value.forEach((v, i) => flatten(v, `${prefix}[${i}]`, out));
    else if (value && typeof value === 'object')
      for (const [k, v] of Object.entries(value)) flatten(v, prefix ? `${prefix}.${k}` : k, out);
    return out;
  };
  const enMap = flatten(en);
  const cebMap = flatten(ceb);

  for (const key of enMap.keys()) if (!cebMap.has(key)) fail(`only in English, missing in Cebuano: ${key}`);
  for (const key of cebMap.keys()) if (!enMap.has(key)) fail(`only in Cebuano, missing in English: ${key}`);
  for (const [lang, map] of [['en', enMap], ['ceb', cebMap]])
    for (const [key, text] of map) {
      if (text.trim() === '') fail(`empty ${lang} text: ${key}`);
      checkRules(`${lang}:${key}`, text);
    }

  // Identical in both languages = probably left untranslated (info only:
  // loanwords such as "OPV", "Hybrid", "Email" are legitimately the same).
  const same = [...enMap].filter(([k, v]) => cebMap.get(k) === v && /[A-Za-z]{4,}/.test(v));
  info(`${enMap.size} English / ${cebMap.size} Cebuano strings compared`);
  if (same.length) {
    info(`${same.length} strings are identical in both languages (check they are meant to be):`);
    for (const [k, v] of same.slice(0, 25)) console.log(`          ${k} = "${v.slice(0, 60)}"`);
    if (same.length > 25) console.log(`          ... and ${same.length - 25} more`);
  }
}

// ------------------------------------------------------------------
// 2. Database
// ------------------------------------------------------------------
console.log('\n2. Database - diseases + treatment_recommendations');
{
  let conn;
  try {
    requireFrom('backend')('dotenv').config({ path: path.join(root, 'backend/.env'), quiet: true });
    const mysql = requireFrom('backend')('mysql2/promise');
    conn = await mysql.createConnection({
      host: process.env.DB_HOST || 'localhost',
      port: Number(process.env.DB_PORT || 3306),
      user: process.env.DB_USER || 'root',
      password: process.env.DB_PASSWORD ?? '',
      database: process.env.DB_NAME || 'leafscan_ai',
      connectTimeout: 4000,
    });
  } catch (error) {
    info(`database not reachable (${error.code || error.message}) - skipped. Start MySQL, or set DB_PORT.`);
  }

  if (conn) {
    const blank = (v) => v === null || v === undefined || String(v).trim() === '';
    const pair = (table, id, label, en, ceb, who) => {
      if (blank(en) && blank(ceb)) return;
      if (!blank(en) && blank(ceb)) {
        (who === 'cao' ? caoRows : failRows).push(`${table} #${id} ${label}: Cebuano missing`);
      } else if (blank(en) && !blank(ceb)) {
        failRows.push(`${table} #${id} ${label}: English missing`);
      } else if (en === ceb && /[A-Za-z]{4,}/.test(en)) {
        info(`${table} #${id} ${label}: identical in both languages`);
      }
      for (const text of [en, ceb]) if (!blank(text)) checkRules(`${table} #${id} ${label}`, text);
    };
    const failRows = [];
    const caoRows = [];

    const [diseases] = await conn.query(
      'SELECT id, class_label, is_healthy, description, description_ceb, symptoms, symptoms_ceb FROM diseases ORDER BY id'
    );
    for (const d of diseases) {
      pair('diseases', d.id, `${d.class_label}.description`, d.description, d.description_ceb);
      pair('diseases', d.id, `${d.class_label}.symptoms`, d.symptoms, d.symptoms_ceb);
    }

    const [rows] = await conn.query(
      `SELECT tr.id, d.class_label, tr.control_level, tr.created_by, tr.is_active, tr.title, tr.title_ceb,
              tr.recommendation_text, tr.recommendation_text_ceb, tr.application_method, tr.application_method_ceb,
              tr.preventive_measures, tr.preventive_measures_ceb
       FROM treatment_recommendations tr JOIN diseases d ON d.id = tr.disease_id
       WHERE tr.is_active = 1 ORDER BY d.id, tr.id`
    );
    for (const r of rows) {
      const who = r.created_by === null ? 'starter' : 'cao';
      const tag = `${r.class_label}/${r.title}`;
      pair('treatment', r.id, `${tag}.title`, r.title, r.title_ceb, who);
      pair('treatment', r.id, `${tag}.text`, r.recommendation_text, r.recommendation_text_ceb, who);
      pair('treatment', r.id, `${tag}.method`, r.application_method, r.application_method_ceb, who);
      pair('treatment', r.id, `${tag}.prevention`, r.preventive_measures, r.preventive_measures_ceb, who);
    }

    // Level 5 must exist, in both languages, for every real disease.
    for (const d of diseases.filter((x) => !x.is_healthy)) {
      const l5 = rows.filter((r) => r.class_label === d.class_label && r.control_level === 'planning');
      const has = (word) => l5.some((r) => r.title.includes(word) && !blank(r.recommendation_text) && !blank(r.recommendation_text_ceb));
      if (!has('Insurance')) fail(`${d.class_label}: Level 5 crop insurance row missing (English + Cebuano)`);
      if (!has('Rotation')) fail(`${d.class_label}: Level 5 rotation-crops row missing (English + Cebuano)`);
    }

    failRows.forEach(fail);
    if (caoRows.length) {
      info(`${caoRows.length} text fields written by the CAO in the admin platform have no Cebuano yet (needs a translation):`);
      caoRows.slice(0, 15).forEach((m) => console.log(`          ${m}`));
    }
    info(`${diseases.length} diseases, ${rows.length} active treatment rows compared`);
    await conn.end();
  }
}

console.log(failures === 0 ? '\nOK - English and Cebuano are in sync.\n' : `\n${failures} problem(s) found.\n`);
process.exit(failures === 0 ? 0 : 1);
