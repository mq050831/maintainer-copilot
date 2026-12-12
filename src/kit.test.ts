import test from "node:test";
import assert from "node:assert/strict";
import { defaultCliPath, isRateLimitMessage, RateLimitError } from "./kit.js";

test("default CLI path points at the vendored maintainer-kit copy", () => {
  const saved = process.env.MAINTAINER_KIT_CLI;
  delete process.env.MAINTAINER_KIT_CLI;
  try {
    assert.match(defaultCliPath(), /vendor[/\\]maintainer-kit[/\\]dist[/\\]cli\.js$/);
  } finally {
    if (saved !== undefined) process.env.MAINTAINER_KIT_CLI = saved;
  }
});

test("rate limit messages from maintainer-kit are recognised", () => {
  assert.equal(
    isRateLimitMessage("GitHub API rate limit hit (403) for /repos/a/b/issues. Resets at ..."),
    true,
  );
  assert.equal(isRateLimitMessage("maintainer-kit failed: not found"), false);
  const err = new RateLimitError("GitHub API rate limit hit");
  assert.equal(err.name, "RateLimitError");
  assert.ok(err instanceof Error);
});
