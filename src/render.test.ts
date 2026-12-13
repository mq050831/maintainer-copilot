/**
 * Render-level regression tests for public/index.html.
 *
 * Two Merry Shipmas testers reported on v2:
 * 1. The duplicates table printed "#[object Object]" because duplicate
 *    refs are { number, title, score } objects, not bare numbers.
 * 2. A rate-limited first run was a dead end with no next step.
 * 3. The result (repo name + summary) was not visible without scrolling.
 */

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const html = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), "..", "public", "index.html"),
  "utf-8",
);

test("duplicates table renders ref number and title, not the raw object", () => {
  assert.match(html, /d\.duplicates\.map\(\(ref\)/);
  assert.match(html, /"#" \+ ref\.number/);
  assert.match(html, /esc\(ref\.title\)/);
  assert.doesNotMatch(html, /d\.duplicates\.map\(\(n\) => "#" \+ n\)/);
});

test("rate-limit error offers Demo mode as a next step", () => {
  assert.match(html, /err\.rateLimited/);
  assert.match(html, /try-demo-btn/);
  assert.match(html, /60 requests\/hour/);
});

test("result header shows the repo and scrolls into view", () => {
  assert.match(html, /id="result-repo"/);
  assert.match(html, /getElementById\("result-repo"\)\.textContent = data\.repo/);
  assert.match(html, /summary-card"\)\.scrollIntoView/);
});

test("summary label shows model and latency for Nebius summaries", () => {
  assert.match(html, /AI summary via Nebius Token Factory/);
  assert.match(html, /data\.summaryLatencyMs/);
  assert.match(html, /summaryLatencyMs \/ 1000\)\.toFixed\(2\)/);
});

test("demo badge stays hidden for real analyses", () => {
  // .demo-badge sets display:inline-block, which overrides the UA
  // [hidden] rule unless a [hidden] override is declared.
  assert.match(html, /\.demo-badge\[hidden\] \{ display: none; \}/);
  assert.match(html, /getElementById\("demo-badge"\)\.hidden = !data\.demo/);
});
