#!/usr/bin/env node
/**
 * Private CLI reader for community feedback notes stored in Cloudflare D1 (or local dev JSON).
 * Usage:
 *   node scripts/read-feedback.mjs          # reads live remote D1 table `community_feedback`
 *   node scripts/read-feedback.mjs --local  # reads local dev server `/tmp/lpc-local-feedback.json`
 */

import fs from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const LOCAL_FEEDBACK_PATH = '/tmp/lpc-local-feedback.json';

function parseWranglerJson(stdout) {
  const parsed = JSON.parse(stdout);
  if (Array.isArray(parsed) && parsed[0]?.results) return parsed[0].results;
  if (parsed?.results) return parsed.results;
  return [];
}

function formatRows(rows, label) {
  console.log(`=== Community Feedback (${label}): ${rows.length} note(s) ===\n`);
  if (!rows.length) {
    console.log('(No feedback submitted yet)');
    return;
  }
  for (const r of rows) {
    const scope = [r.country_slug, r.area_code ? `#${r.area_code}` : ''].filter(Boolean).join(' ') || 'general';
    const who = r.handle ? `@${r.handle}` : 'anonymous';
    console.log(`[#${r.id ?? '?'}] ${r.created_at || ''} | ${r.category} | ${scope} | ${who}`);
    console.log(`  ${r.message}\n`);
  }
}

async function main() {
  const isLocal = process.argv.includes('--local');
  if (isLocal) {
    let rows = [];
    try {
      const raw = await fs.readFile(LOCAL_FEEDBACK_PATH, 'utf8');
      const parsed = JSON.parse(raw);
      rows = Array.isArray(parsed) ? [...parsed].reverse().slice(0, 50) : [];
    } catch {
      rows = [];
    }
    formatRows(rows, 'local /tmp');
    return;
  }

  const sql =
    'SELECT id, category, country_slug, area_code, handle, message, created_at FROM community_feedback ORDER BY id DESC LIMIT 50;';
  const { stdout } = await execFileAsync(
    'npx',
    ['wrangler@3', 'd1', 'execute', 'areacodesgg-poll', '--remote', '--command', sql, '--json'],
    { maxBuffer: 1024 * 1024 }
  );
  const rows = parseWranglerJson(stdout);
  formatRows(rows, 'remote D1: areacodesgg-poll');
}

main().catch((err) => {
  console.error('Failed to read feedback:', err?.stderr || err?.message || err);
  process.exit(1);
});
