import test from "node:test";
import assert from "node:assert/strict";
import {
  createNebiusProvider,
  planDigest,
  NEBIUS_DEFAULT_BASE_URL,
  NEBIUS_DEFAULT_MODEL,
} from "./nebius.js";
import { summarize, summarizeWithProvider } from "./summarize.js";
import { buildPlan } from "./plan.js";
import type { KitOutputs } from "./kit.js";

function fixturePlan() {
  const outputs: KitOutputs = {
    triage: {
      repo: "demo/maintainer-kit",
      applied: false,
      results: [
        { number: 45, title: "Crash on startup", labels: ["bug"], priority: "P0", reason: "Crash.", changes: [], duplicates: [{ number: 44, title: "Crash on startup (again)", score: 0.9 }], closedAsDuplicate: null },
      ],
    },
    stale: { issues: [], prs: [], daysIssue: 60, daysPR: 30 },
    releaseNotes: { version: "v0.4.0", features: [], fixes: [], docs: [], other: [], breaking: [], contributors: [], firstTimers: [] },
    health: { score: 88, areas: {}, topContributorShare: 0.5, busFactorRisk: false, inputs: {} },
    reviewQueue: {
      repo: "demo/maintainer-kit",
      limit: 10,
      queue: [
        {
          number: 51, title: "Refactor audit output", author: "bob",
          createdAt: "2026-11-10T14:30:00Z", updatedAt: "2026-11-10T14:30:00Z",
          additions: 64, deletions: 48, changedFiles: 3, reviews: [],
          checks: { state: "unknown", total: 0 }, score: 51, reasons: ["no reviews yet (+15)"],
        },
      ],
    },
    firstIssues: {
      repo: "demo/maintainer-kit",
      limit: 10,
      issues: [
        { number: 47, title: "Typo in README quick start", score: 85, reasons: ["label 'good-first-issue' (+25)"] },
      ],
    },
    contributors: {
      repo: "demo/maintainer-kit",
      since: null,
      window: "all time (latest 300 commits)",
      contributors: [
        { login: "alice", commits: 6, firstSeen: "2026-11-18T14:10:00Z", lastSeen: "2026-11-28T15:00:00Z" },
      ],
    },
  };
  return buildPlan("demo/maintainer-kit", outputs);
}

function okResponse(content: string): Response {
  return new Response(
    JSON.stringify({ choices: [{ message: { role: "assistant", content } }] }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

test("no provider is created without an API key", () => {
  assert.equal(createNebiusProvider({}), undefined);
  assert.equal(createNebiusProvider({ NEBIUS_API_KEY: "   " }), undefined);
});

test("provider is created with a key, default model, and env overrides", () => {
  const provider = createNebiusProvider({ NEBIUS_API_KEY: "test-key" });
  assert.ok(provider);
  assert.equal(provider.source, "nebius");
  assert.equal(provider.model, NEBIUS_DEFAULT_MODEL);
  const custom = createNebiusProvider({ NEBIUS_API_KEY: "test-key", NEBIUS_MODEL: "some/model" });
  assert.equal(custom?.model, "some/model");
});

test("sends an OpenAI-compatible chat completions request to Token Factory", async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchFn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return okResponse("Review PR #51 first, then fix the crash in #45.");
  }) as typeof fetch;
  const provider = createNebiusProvider({ NEBIUS_API_KEY: "test-key" }, { fetchFn });
  assert.ok(provider);
  const text = await provider.run(fixturePlan());
  assert.equal(text, "Review PR #51 first, then fix the crash in #45.");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `${NEBIUS_DEFAULT_BASE_URL}/chat/completions`);
  assert.equal(calls[0].init.method, "POST");
  const headers = calls[0].init.headers as Record<string, string>;
  assert.equal(headers.authorization, "Bearer test-key");
  const body = JSON.parse(String(calls[0].init.body)) as {
    model: string;
    messages: { role: string; content: string }[];
  };
  assert.equal(body.model, NEBIUS_DEFAULT_MODEL);
  assert.equal(body.messages[0].role, "system");
  const digest = JSON.parse(body.messages[1].content) as {
    repo: string;
    topIssues: { number: number }[];
    reviewQueue: { number: number }[];
  };
  assert.equal(digest.repo, "demo/maintainer-kit");
  assert.equal(digest.topIssues[0].number, 45);
  assert.equal(digest.reviewQueue[0].number, 51);
  // The key itself is never part of the request body.
  assert.ok(!String(calls[0].init.body).includes("test-key"));
});

test("digest carries counts and titles only, no bodies or health internals", () => {
  const digest = planDigest(fixturePlan());
  const serialized = JSON.stringify(digest);
  assert.ok(!serialized.includes("topContributorShare"));
  assert.ok(!serialized.includes("busFactorRisk"));
  assert.match(serialized, /Crash on startup/);
});

test("HTTP errors, malformed replies, and timeouts fall back to rule-based", async () => {
  const plan = fixturePlan();

  const httpError = createNebiusProvider(
    { NEBIUS_API_KEY: "test-key" },
    { fetchFn: (async () => new Response("nope", { status: 401 })) as typeof fetch },
  );
  const r1 = await summarizeWithProvider(plan, httpError);
  assert.equal(r1.source, "rule-based");
  assert.equal(r1.text, summarize(plan));

  const malformed = createNebiusProvider(
    { NEBIUS_API_KEY: "test-key" },
    {
      fetchFn: (async () =>
        new Response(JSON.stringify({ choices: [] }), { status: 200 })) as typeof fetch,
    },
  );
  const r2 = await summarizeWithProvider(plan, malformed);
  assert.equal(r2.source, "rule-based");

  const slow = createNebiusProvider(
    { NEBIUS_API_KEY: "test-key" },
    {
      timeoutMs: 20,
      fetchFn: ((_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () =>
            reject(new DOMException("timed out", "TimeoutError")),
          );
        })) as typeof fetch,
    },
  );
  const r3 = await summarizeWithProvider(plan, slow);
  assert.equal(r3.source, "rule-based");
  assert.equal(r3.text, summarize(plan));
});

test("provider failures are logged with HTTP status and category, never the key", async () => {
  const plan = fixturePlan();
  const lines: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => lines.push(args.join(" "));
  try {
    const unauthorized = createNebiusProvider(
      { NEBIUS_API_KEY: "test-key" },
      {
        fetchFn: (async () =>
          new Response(
            JSON.stringify({ error: { type: "authentication_error", message: "bad key test-key" } }),
            { status: 401 },
          )) as typeof fetch,
      },
    );
    const result = await summarizeWithProvider(plan, unauthorized);
    assert.equal(result.source, "rule-based");
    assert.equal(lines.length, 1);
    assert.match(lines[0], /HTTP 401/);
    assert.match(lines[0], /authentication_error/);
    assert.match(lines[0], /falling back to rule-based/);
    assert.ok(!lines[0].includes("test-key"));

    const noCredit = createNebiusProvider(
      { NEBIUS_API_KEY: "test-key" },
      {
        fetchFn: (async () =>
          new Response(JSON.stringify({ error: { code: "insufficient_balance" } }), {
            status: 402,
          })) as typeof fetch,
      },
    );
    await summarizeWithProvider(plan, noCredit);
    assert.equal(lines.length, 2);
    assert.match(lines[1], /HTTP 402/);
    assert.match(lines[1], /insufficient_balance/);
    assert.ok(!lines[1].includes("test-key"));
  } finally {
    console.error = original;
  }
});

test("a successful Nebius summary is labelled with source and model", async () => {
  const provider = createNebiusProvider(
    { NEBIUS_API_KEY: "test-key", NEBIUS_MODEL: "some/model" },
    { fetchFn: (async () => okResponse("Model summary.")) as typeof fetch },
  );
  const result = await summarizeWithProvider(fixturePlan(), provider);
  assert.equal(result.text, "Model summary.");
  assert.equal(result.source, "nebius");
  assert.equal(result.model, "some/model");
});
