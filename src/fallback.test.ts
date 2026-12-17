import test from "node:test";
import assert from "node:assert/strict";
import { createApp, CACHE_TTL_MS, STALE_TTL_MS } from "./server.js";
import { RateLimitError, type KitOutputs } from "./kit.js";
import { loadSnapshots, type Snapshot } from "./snapshots.js";

delete process.env.NEBIUS_API_KEY;

function fakeOutputs(repo: string): KitOutputs {
  return {
    triage: { repo, applied: false, results: [] },
    stale: { issues: [], prs: [], daysIssue: 60, daysPR: 30 },
    releaseNotes: {
      version: "v1.0.0",
      features: [],
      fixes: [],
      docs: [],
      other: [],
      breaking: [],
      contributors: [],
      firstTimers: [],
    },
    health: { score: 90, areas: {}, topContributorShare: 0, busFactorRisk: false, inputs: {} },
    reviewQueue: { repo, limit: 10, queue: [] },
    firstIssues: { repo, limit: 10, issues: [] },
    contributors: { repo, since: null, window: "latest 300 commits", contributors: [] },
  };
}

function fakeSnapshot(repo: string): Snapshot {
  return {
    repo,
    generatedAt: "2026-12-17T10:00:00.000Z",
    source: "live",
    payload: {
      repo,
      demo: false,
      cached: false,
      plan: { healthScore: 42, counts: {}, prioritised: [] },
      releaseNotesDraft: "# Release\n",
      summary: "Snapshot summary.",
      summarySource: "rule-based",
      summaryModel: null,
      summaryLatencyMs: null,
      generatedAt: "2026-12-17T10:00:00.000Z",
    },
  };
}

interface Harness {
  base: string;
  close: () => Promise<void>;
  setNow: (ms: number) => void;
  setRunner: (fn: (repo: string) => Promise<KitOutputs>) => void;
  calls: () => number;
}

function listen(snapshots = new Map<string, Snapshot>()): Promise<Harness> {
  return new Promise((resolvePromise) => {
    let now = 1_700_000_000_000;
    let calls = 0;
    let runner: (repo: string) => Promise<KitOutputs> = async (repo) => fakeOutputs(repo);
    const app = createApp({
      snapshots,
      now: () => now,
      runAnalysisFn: async (repo) => {
        calls += 1;
        return runner(repo);
      },
    });
    app.listen(0, "127.0.0.1", () => {
      const address = app.address();
      if (!address || typeof address === "string") throw new Error("server did not bind");
      resolvePromise({
        base: `http://127.0.0.1:${address.port}`,
        close: () => new Promise((done) => app.close(() => done())),
        setNow: (ms) => {
          now = ms;
        },
        setRunner: (fn) => {
          runner = fn;
        },
        calls: () => calls,
      });
    });
  });
}

async function analyze(base: string, body: Record<string, unknown>) {
  const res = await fetch(`${base}/api/analyze`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, data: (await res.json()) as Record<string, unknown> };
}

test("fresh cache behavior unchanged: second request cached, not stale, runner called once", async () => {
  const h = await listen();
  try {
    const first = await analyze(h.base, { repoUrl: "facebook/react" });
    assert.equal(first.status, 200);
    assert.equal(first.data.cached, false);
    assert.equal(first.data.stale, false);
    assert.equal(first.data.snapshot, false);
    const second = await analyze(h.base, { repoUrl: "facebook/react" });
    assert.equal(second.status, 200);
    assert.equal(second.data.cached, true);
    assert.equal(second.data.stale, false);
    assert.equal(second.data.notice, null);
    assert.equal(typeof second.data.cachedAt, "string");
    assert.equal(h.calls(), 1);
  } finally {
    await h.close();
  }
});

test("stale-if-error: rate limit after fresh TTL serves labelled stale cache, not 429", async () => {
  const h = await listen();
  try {
    const first = await analyze(h.base, { repoUrl: "facebook/react" });
    assert.equal(first.status, 200);
    h.setNow(1_700_000_000_000 + CACHE_TTL_MS + 60_000);
    h.setRunner(async () => {
      throw new RateLimitError("GitHub API rate limit hit");
    });
    const res = await analyze(h.base, { repoUrl: "facebook/react" });
    assert.equal(res.status, 200);
    assert.equal(res.data.cached, true);
    assert.equal(res.data.stale, true);
    assert.equal(res.data.snapshot, false);
    assert.equal(res.data.rateLimited, true);
    assert.equal(res.data.cachedAt, new Date(1_700_000_000_000).toISOString());
    assert.match(String(res.data.notice), /Showing a cached result from .*GitHub rate limit reached, live data will refresh later/);
    assert.equal(res.data.generatedAt, first.data.generatedAt);
  } finally {
    await h.close();
  }
});

test("stale-if-error: non-rate-limit kit failure also serves labelled stale cache", async () => {
  const h = await listen();
  try {
    await analyze(h.base, { repoUrl: "facebook/react" });
    h.setNow(1_700_000_000_000 + CACHE_TTL_MS + 60_000);
    h.setRunner(async () => {
      throw new Error("maintainer-kit failed: boom");
    });
    const res = await analyze(h.base, { repoUrl: "facebook/react" });
    assert.equal(res.status, 200);
    assert.equal(res.data.stale, true);
    assert.equal(res.data.rateLimited, false);
    assert.match(String(res.data.notice), /the live analysis failed/);
  } finally {
    await h.close();
  }
});

test("snapshot fallback: rate limit with no cache serves labelled preloaded snapshot", async () => {
  const snapshots = new Map([["facebook/react", fakeSnapshot("facebook/react")]]);
  const h = await listen(snapshots);
  try {
    h.setRunner(async () => {
      throw new RateLimitError("GitHub API rate limit hit");
    });
    const res = await analyze(h.base, { repoUrl: "https://github.com/facebook/react" });
    assert.equal(res.status, 200);
    assert.equal(res.data.snapshot, true);
    assert.equal(res.data.stale, false);
    assert.equal(res.data.rateLimited, true);
    assert.equal(res.data.snapshotGeneratedAt, "2026-12-17T10:00:00.000Z");
    assert.match(
      String(res.data.notice),
      /Preloaded example snapshot generated on 2026-12-17 — GitHub rate limit reached, so this is not live data/,
    );
  } finally {
    await h.close();
  }
});

test("expired stale cache falls through to snapshot, then to 429 without one", async () => {
  const snapshots = new Map([["facebook/react", fakeSnapshot("facebook/react")]]);
  const h = await listen(snapshots);
  try {
    await analyze(h.base, { repoUrl: "facebook/react" });
    h.setNow(1_700_000_000_000 + STALE_TTL_MS + 60_000);
    h.setRunner(async () => {
      throw new RateLimitError("GitHub API rate limit hit");
    });
    const res = await analyze(h.base, { repoUrl: "facebook/react" });
    assert.equal(res.status, 200);
    assert.equal(res.data.snapshot, true);
    assert.equal(res.data.stale, false);
  } finally {
    await h.close();
  }

  const h2 = await listen();
  try {
    await analyze(h2.base, { repoUrl: "facebook/react" });
    h2.setNow(1_700_000_000_000 + STALE_TTL_MS + 60_000);
    h2.setRunner(async () => {
      throw new RateLimitError("GitHub API rate limit hit");
    });
    const res = await analyze(h2.base, { repoUrl: "facebook/react" });
    assert.equal(res.status, 429);
    assert.equal(res.data.rateLimited, true);
  } finally {
    await h2.close();
  }
});

test("429 still returned on rate limit when neither cache nor snapshot exists", async () => {
  const h = await listen();
  try {
    h.setRunner(async () => {
      throw new RateLimitError("GitHub API rate limit hit");
    });
    const res = await analyze(h.base, { repoUrl: "someone/unknown-repo" });
    assert.equal(res.status, 429);
    assert.equal(res.data.rateLimited, true);
    assert.match(String(res.data.error), /preloaded example or Demo mode/);
  } finally {
    await h.close();
  }
});

test("explicit snapshot request serves labelled snapshot without running analysis", async () => {
  const snapshots = new Map([["facebook/react", fakeSnapshot("facebook/react")]]);
  const h = await listen(snapshots);
  try {
    const res = await analyze(h.base, { repoUrl: "facebook/react", snapshot: true });
    assert.equal(res.status, 200);
    assert.equal(res.data.snapshot, true);
    assert.equal(res.data.rateLimited, false);
    assert.match(String(res.data.notice), /Preloaded example snapshot generated on 2026-12-17 — not live data/);
    assert.equal(h.calls(), 0);
    const missing = await analyze(h.base, { repoUrl: "someone/else", snapshot: true });
    assert.equal(missing.status, 404);
  } finally {
    await h.close();
  }
});

test("page carries the stale/snapshot labels and preloaded example buttons", async () => {
  const h = await listen();
  try {
    const res = await fetch(`${h.base}/`);
    const html = await res.text();
    assert.match(html, /Try a preloaded example \(snapshot, not live data\)/);
    assert.match(html, /data-repo="facebook\/react"/);
    assert.match(html, /Showing a cached result from/);
    assert.match(html, /GitHub rate limit reached, live data will refresh later/);
    assert.match(html, /Preloaded example snapshot generated on/);
    assert.match(html, /this is not live data/);
    assert.match(html, /freshness-notice/);
  } finally {
    await h.close();
  }
});

test("bundled snapshots load and are real live analyses with generation dates", () => {
  const snapshots = loadSnapshots();
  for (const slug of ["facebook/react", "mq050831/maintainer-kit", "mq050831/maintainer-copilot"]) {
    const snapshot = snapshots.get(slug);
    assert.ok(snapshot, `missing bundled snapshot for ${slug}`);
    assert.equal(snapshot.source, "live");
    assert.match(snapshot.generatedAt, /^\d{4}-\d{2}-\d{2}T/);
    assert.equal(snapshot.payload.repo, slug);
    assert.equal(snapshot.payload.demo, false);
  }
});
