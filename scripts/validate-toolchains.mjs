#!/usr/bin/env node
/**
 * Validates the toolchain YAML database files.
 *
 * Checks performed:
 *   - YAML parses without errors
 *   - Every version entry has a non-empty `url` and `sha256`
 *   - `sha256` is exactly 64 lowercase hex characters
 *   - URL points to a reachable host (HTTP HEAD, follows redirects)
 *
 * Usage:
 *   node scripts/validate-toolchains.mjs [--no-network] [--file <path>]
 *
 * Flags:
 *   --no-network        Skip URL reachability checks (structure + sha256 only)
 *   --file <path>       Validate a single file instead of all three defaults
 *   --concurrency       Max parallel HEAD requests (default: 20)
 *   --skip-known <ref>  Only check URLs not already in the database at git <ref>
 *                       (a PR checks its own new entries, not upstream's state)
 *   --prune             Remove entries whose URL is gone upstream (HTTP 404/410)
 *                       from the YAML files instead of failing on them. Other
 *                       unreachable URLs are reported but don't fail the run.
 *   --out <path>        With --prune, write a Markdown report there
 *
 * With --prune in GitHub Actions ($GITHUB_OUTPUT set), writes
 * `pruned=true|false` and `unreachable=true|false`.
 */

import { readFileSync, readdirSync, writeFileSync, appendFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import https from "node:https";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const yaml = require("js-yaml");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.join(__dirname, "..");

const SHA256_RE = /^[0-9a-f]{64}$/;

// ── CLI args ──────────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
const noNetwork = args.includes("--no-network");
const fileIdx = args.indexOf("--file");
const singleFile = fileIdx !== -1 ? args[fileIdx + 1] : null;
const concurrencyIdx = args.indexOf("--concurrency");
const concurrency = concurrencyIdx !== -1 ? parseInt(args[concurrencyIdx + 1], 10) : 20;
const skipKnownIdx = args.indexOf("--skip-known");
const skipKnownRef = skipKnownIdx !== -1 ? args[skipKnownIdx + 1] : null;
const prune = args.includes("--prune");
const outIdx = args.indexOf("--out");
const outPath = outIdx !== -1 ? args[outIdx + 1] : null;

// Upstream deleted the file: the entry can never install again.
const GONE_STATUSES = new Set([404, 410]);
const pruned = []; // { file, loc, url }
const unreachable = []; // { file, loc, url, why }

const TOOLCHAINS_DIR = path.join(REPO_ROOT, "toolchains");

const DB_FILES = singleFile
  ? [singleFile]
  : readdirSync(TOOLCHAINS_DIR)
    .filter((name) => /\.ya?ml$/.test(name))
    .sort()
    .map((name) => path.join(TOOLCHAINS_DIR, name));

// ── Helpers ───────────────────────────────────────────────────────────────────

function red(s) { return `\x1b[31m${s}\x1b[0m`; }
function yellow(s) { return `\x1b[33m${s}\x1b[0m`; }
function green(s) { return `\x1b[32m${s}\x1b[0m`; }
function dim(s) { return `\x1b[2m${s}\x1b[0m`; }

/** Single HEAD request, no redirect handling. Returns {statusCode, location} or {error}. */
function singleHeadRequest(url) {
  return new Promise((resolve) => {
    const scheme = new URL(url).protocol;
    const mod = scheme === "https:" ? https : scheme === "http:" ? http : null;
    if (!mod) {
      resolve({ error: `unsupported URL scheme "${scheme}" — only http/https are downloadable by the action` });
      return;
    }
    const req = mod.request(url, { method: "HEAD", timeout: 15000 }, (res) => {
      res.resume();
      resolve({ statusCode: res.statusCode, location: res.headers.location });
    });
    req.on("error", (e) => resolve({ error: e.message }));
    req.on("timeout", () => { req.destroy(); resolve({ error: "timeout" }); });
    req.end();
  });
}

const REQUEST_DELAY_MS = 200;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** HEAD request following up to 5 redirects. Returns {ok, status, finalUrl}. */
async function headRequestOnce(url) {
  let current = url;
  for (let redirectsLeft = 5; redirectsLeft >= 0; redirectsLeft--) {
    const result = await singleHeadRequest(current);
    await sleep(REQUEST_DELAY_MS);
    if (result.error !== undefined) return { ok: false, status: 0, error: result.error };
    const { statusCode, location } = result;
    if (statusCode >= 300 && statusCode < 400 && location && redirectsLeft > 0) {
      current = new URL(location, current).href;
      continue;
    }
    return { ok: statusCode < 400, status: statusCode, finalUrl: current };
  }
  return { ok: false, status: 0, error: "too many redirects" };
}

const MAX_ATTEMPTS = 3;

/** headRequestOnce with retries on network errors (not on HTTP status codes). */
async function headRequest(url) {
  let result;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    result = await headRequestOnce(url);
    if (result.error === undefined) return result;
  }
  return result;
}

/** Run tasks with bounded concurrency. tasks: array of () => Promise */
async function pool(tasks, limit) {
  const results = new Map();
  let idx = 0;
  async function worker() {
    // eslint-disable-next-line security-node/detect-unhandled-async-errors -- the await below is wrapped in try/catch, which rethrows through the Promise.all below
    while (idx < tasks.length) {
      const i = idx++;
      try {
        // eslint-disable-next-line security/detect-object-injection -- i is a bounded numeric loop counter, not external input
        results.set(i, await tasks[i]());
      } catch (err) {
        throw new Error(`task ${i} failed: ${err.message}`, { cause: err });
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
  return Array.from({ length: tasks.length }, (_, i) => results.get(i));
}

/** URLs in the database file as it was at git `ref` (empty if the file didn't exist). */
function knownUrlsAt(ref, filePath) {
  const rel = path.relative(REPO_ROOT, filePath).split(path.sep).join("/");
  let text;
  try {
    text = execFileSync("git", ["show", `${ref}:${rel}`], { cwd: REPO_ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return new Set();
  }
  return new Set([...text.matchAll(/^\s+url:\s*(\S+)\s*$/gm)].map((m) => m[1]));
}

/** Drops the version entry holding `url` (its key line plus deeper-indented lines), keeping all other formatting. */
function removeEntryByUrl(text, url) {
  const lines = text.split("\n");
  const urlLine = lines.findIndex((l) => l.trim() === `url: ${url}`);
  if (urlLine === -1) throw new Error(`url not found: ${url}`);
  const indentOf = (l) => l.length - l.trimStart().length;
  const urlIndent = indentOf(lines[urlLine]);
  let start = urlLine;
  // eslint-disable-next-line security/detect-object-injection -- start is a bounded numeric index
  while (start > 0 && indentOf(lines[start]) >= urlIndent) start--;
  let end = urlLine + 1;
  // eslint-disable-next-line security/detect-object-injection -- end is a bounded numeric index
  while (end < lines.length && lines[end].trim() !== "" && indentOf(lines[end]) >= urlIndent) end++;
  lines.splice(start, end - start);
  return lines.join("\n");
}

// ── Validation ────────────────────────────────────────────────────────────────

let totalErrors = 0;
let totalWarnings = 0;
let totalVersions = 0;

function error(msg) {
  console.error(`  ${red("✗")} ${msg}`);
  totalErrors++;
}

function validateStructure(db, filePath) {
  const urlEntries = []; // {path, url, sha256}

  if (typeof db !== "object" || db === null) {
    error(`Root is not a YAML mapping in ${filePath}`);
    return urlEntries;
  }

  for (const [vendor, vendorDef] of Object.entries(db)) {
    if (vendor === "platform") continue;
    if (typeof vendorDef !== "object" || vendorDef === null) {
      error(`${vendor}: expected object`);
      continue;
    }
    for (const [toolchain, tcDef] of Object.entries(vendorDef)) {
      const location = `${vendor}/${toolchain}`;
      if (typeof tcDef !== "object" || !tcDef.versions) {
        error(`${location}: missing 'versions'`);
        continue;
      }
      for (const [version, entry] of Object.entries(tcDef.versions)) {
        totalVersions++;
        const loc = `${location}@${version}`;

        if (!entry || typeof entry !== "object") {
          error(`${loc}: entry is not an object`);
          continue;
        }

        const { url, sha256 } = entry;

        if (!url || typeof url !== "string") {
          error(`${loc}: missing or empty 'url'`);
        } else {
          let scheme;
          try {
            scheme = new URL(url).protocol;
          } catch {
            error(`${loc}: url is not a valid URL: ${url}`);
            scheme = null;
          }
          if (scheme && scheme !== "http:" && scheme !== "https:") {
            error(`${loc}: unsupported URL scheme "${scheme}" — the action can only download over http/https: ${url}`);
          }
        }

        if (!sha256 || typeof sha256 !== "string") {
          error(`${loc}: missing sha256 — toolchain is unusable, action refuses to install without integrity verification`);
        } else if (!SHA256_RE.test(sha256)) {
          error(`${loc}: sha256 is not 64 hex chars: "${sha256}"`);
        }

        if (url) urlEntries.push({ loc, url, sha256: sha256 ?? "" });
      }
    }
  }

  return urlEntries;
}

async function validateFile(filePath) {
  const shortName = path.basename(filePath);
  console.log(`\n${dim("─".repeat(60))}`);
  console.log(`Validating ${shortName}`);

  let db;
  try {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- filePath comes from a hardcoded list or an operator-supplied CLI flag
    const content = readFileSync(filePath, "utf8");
    // nosemgrep: rules.lgpl.javascript.eval.rule-yaml-deserialize -- js-yaml 4+ load() is the safe function (safeLoad/safeDump were removed because the old unsafe constructors need an explicit opt-in Schema); JSON_SCHEMA further restricts to plain JSON-shaped values
    db = yaml.load(content, { schema: yaml.JSON_SCHEMA });
  } catch (e) {
    error(`Failed to parse YAML: ${e.message}`);
    return;
  }

  const urlEntries = validateStructure(db, filePath);

  if (noNetwork) {
    console.log(dim(`  (skipping ${urlEntries.length} URL checks — --no-network)`));
    return;
  }

  // Only check entries that have a URL and sha256 (others already warned above)
  const known = skipKnownRef ? knownUrlsAt(skipKnownRef, filePath) : new Set();
  const toCheck = urlEntries.filter((e) => e.url && !known.has(e.url));
  if (skipKnownRef) console.log(dim(`  (skipping ${urlEntries.length - toCheck.length} URLs already present at ${skipKnownRef})`));
  if (toCheck.length === 0) return;

  process.stdout.write(`  Checking ${toCheck.length} URLs`);

  let checked = 0;
  const tasks = toCheck.map((entry) => async () => {
    const result = await headRequest(entry.url);
    checked++;
    if (checked % 10 === 0 || checked === toCheck.length) {
      process.stdout.write(`\r  Checking ${toCheck.length} URLs — ${checked}/${toCheck.length}`);
    }
    return { entry, result };
  });

  const results = await pool(tasks, concurrency);
  process.stdout.write("\n");

  if (prune) {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- filePath comes from a hardcoded list or an operator-supplied CLI flag
    let text = readFileSync(filePath, "utf8");
    for (const { entry, result } of results) {
      if (result.ok) continue;
      if (GONE_STATUSES.has(result.status)) {
        text = removeEntryByUrl(text, entry.url);
        pruned.push({ file: shortName, loc: entry.loc, url: entry.url });
        console.log(`  ${yellow("-")} pruned ${entry.loc} (HTTP ${result.status})`);
      } else {
        const why = result.error ?? `HTTP ${result.status}`;
        unreachable.push({ file: shortName, loc: entry.loc, url: entry.url, why });
        console.log(`  ${yellow("!")} ${entry.loc}: unreachable (${why}), kept`);
      }
    }
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- filePath comes from a hardcoded list or an operator-supplied CLI flag
    if (pruned.some((p) => p.file === shortName)) writeFileSync(filePath, text);
    return;
  }

  for (const { entry, result } of results) {
    if (!result.ok) {
      error(
        `${entry.loc}: URL unreachable ` +
        (result.error ? `(${result.error})` : `(HTTP ${result.status})`) +
        `\n      ${entry.url}`
      );
    }
  }
}

// ── Main ──────────────────────────────────────────────────────────────────────

console.log(`Toolchain database validator`);
console.log(`Mode: ${noNetwork ? "structure + sha256 only" : "structure + sha256 + URL reachability"}`);
if (!noNetwork) console.log(`Concurrency: ${concurrency} parallel HEAD requests`);

for (const file of DB_FILES) {
  await validateFile(file);
}

if (prune) {
  const lines = [];
  if (pruned.length > 0) {
    lines.push("Removed in this PR — upstream deleted the file (HTTP 404/410):\n");
    for (const p of pruned) lines.push(`- **${p.loc}** (${p.file}): ${p.url}`);
    lines.push("");
  }
  if (unreachable.length > 0) {
    lines.push("Unreachable but kept (may be transient — check by hand):\n");
    for (const u of unreachable) lines.push(`- **${u.loc}** (${u.file}): ${u.why} — ${u.url}`);
    lines.push("");
  }
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- outPath is an operator-supplied CLI flag, not external input
  if (outPath) writeFileSync(outPath, lines.join("\n") + (lines.length ? "\n" : ""));
  if (process.env.GITHUB_OUTPUT) {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- GITHUB_OUTPUT is set by the CI runner itself
    appendFileSync(process.env.GITHUB_OUTPUT, `pruned=${pruned.length > 0}\nunreachable=${unreachable.length > 0}\n`);
  }
}

console.log(`\n${dim("─".repeat(60))}`);
console.log(`Scanned ${totalVersions} versions across ${DB_FILES.length} file(s)`);

if (totalErrors > 0 || totalWarnings > 0) {
  if (totalErrors > 0) console.log(red(`${totalErrors} error(s)`));
  if (totalWarnings > 0) console.log(yellow(`${totalWarnings} warning(s)`));
}

if (totalErrors === 0) {
  console.log(green(`\nAll checks passed${totalWarnings > 0 ? " (with warnings)" : ""}.`));
  process.exit(0);
} else {
  console.log(red(`\nValidation failed.`));
  process.exit(1);
}
