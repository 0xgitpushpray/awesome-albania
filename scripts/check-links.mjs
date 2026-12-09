// Checks every resource URL and records the result in data/link-status.json.
// The site reads that file to stamp each entry "checked <date>".
//
//   node scripts/check-links.mjs            check all, write status, exit 1 on dead links
//   node scripts/check-links.mjs --dry      check all, print only
//   node scripts/check-links.mjs --dry --changed origin/main
//                                           only URLs added since that git ref (used on PRs)
import { readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import yaml from 'js-yaml';
import { loadData } from './lib/data.mjs';

const STATUS_FILE = new URL('../data/link-status.json', import.meta.url);
const DRY = process.argv.includes('--dry');
const changedIdx = process.argv.indexOf('--changed');
const SINCE = changedIdx > -1 ? process.argv[changedIdx + 1] : null;
const CONCURRENCY = 8;
const TIMEOUT_MS = 25_000;
const UA =
  'Mozilla/5.0 (compatible; awesome-albania-linkcheck/1.0; +https://github.com/0xgitpushpray/awesome-albania)';

// Some sites filter on the user agent: ickosovo.com answers our bot UA (and Chrome UAs)
// with a Cloudflare 520 while serving Firefox normally. Before calling a link dead,
// ask once more the way a visitor's browser would.
const BROWSER_UA = 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0';
// One-off timeouts and 5xx answers recur only some weeks; re-check failures after a pause.
const RETRY_DELAY_MS = 10_000;

// Sites that answer bots with 401/403/429 are alive; a human can open them.
const ALIVE_BUT_GUARDED = new Set([401, 403, 429]);

async function request(url, method, ua) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method,
      redirect: 'follow',
      signal: ctrl.signal,
      headers: { 'user-agent': ua, accept: 'text/html,*/*' },
    });
    res.body?.cancel().catch(() => {});
    return { code: res.status, ok: res.ok };
  } catch (err) {
    return { code: 0, ok: false, error: err.cause?.code || err.name };
  } finally {
    clearTimeout(timer);
  }
}

async function check(url) {
  // HEAD is cheapest, but many servers reject it; retry with GET.
  const head = await request(url, 'HEAD', UA);
  if (head.ok) return { ok: true, code: head.code };
  const get = await request(url, 'GET', UA);
  if (get.ok) return { ok: true, code: get.code };
  if (ALIVE_BUT_GUARDED.has(get.code)) return { ok: true, code: get.code, guarded: true };
  const browser = await request(url, 'GET', BROWSER_UA);
  if (browser.ok) return { ok: true, code: browser.code, guarded: true };
  return { ok: false, code: get.code, error: get.error };
}

let { resources } = await loadData();
if (SINCE) {
  let before = [];
  try {
    before = yaml.load(execFileSync('git', ['show', `${SINCE}:data/resources.yml`], { encoding: 'utf8' })).resources;
  } catch {}
  const known = new Set(before.map((r) => r.url));
  resources = resources.filter((r) => !known.has(r.url));
  console.log(`${resources.length} new or changed URL(s) since ${SINCE}.`);
}
let previous = {};
try {
  previous = JSON.parse(await readFile(STATUS_FILE, 'utf8'));
} catch {}

const today = new Date().toISOString().slice(0, 10);
const results = {};
let dead = [];

function record(r, res, label) {
  const mark = res.ok ? (res.guarded ? 'guarded' : 'ok') : 'DEAD';
  console.log(`${label}${mark.padEnd(7)} ${String(res.code).padStart(3)}  ${r.url}${res.error ? `  (${res.error})` : ''}`);
  if (res.ok) {
    results[r.url] = { checked: today, code: res.code };
  } else {
    dead.push({ ...r, res });
    // keep the last good date so a flaky run doesn't erase history
    results[r.url] = { ...(previous[r.url] || {}), failed: today, code: res.code };
  }
}

const queue = [...resources];
await Promise.all(
  Array.from({ length: CONCURRENCY }, async () => {
    while (queue.length) {
      const r = queue.shift();
      record(r, await check(r.url), '');
    }
  }),
);

if (dead.length) {
  console.log(`\nRetrying ${dead.length} failed link(s) in ${RETRY_DELAY_MS / 1000}s…`);
  await new Promise((done) => setTimeout(done, RETRY_DELAY_MS));
  const failed = dead;
  dead = [];
  for (const r of failed) record(r, await check(r.url), 'retry ');
}

const sorted = Object.fromEntries(Object.keys(results).sort().map((k) => [k, results[k]]));
if (!DRY) await writeFile(STATUS_FILE, JSON.stringify(sorted, null, 2) + '\n');

console.log(`\n${resources.length - dead.length}/${resources.length} reachable.`);
if (dead.length) {
  console.log('Unreachable:');
  for (const r of dead) console.log(`  - ${r.name}: ${r.url}  (${r.res.error || `HTTP ${r.res.code}`})`);
  process.exitCode = 1;
}
