import test from "node:test";
import assert from "node:assert/strict";
import { parseRepoUrl } from "./parseRepo.js";

test("parses plain owner/repo", () => {
  assert.deepEqual(parseRepoUrl("mq050831/maintainer-kit"), { owner: "mq050831", repo: "maintainer-kit" });
});

test("parses full https URL with .git and trailing slash", () => {
  assert.deepEqual(parseRepoUrl("https://github.com/mq050831/maintainer-kit.git/"), {
    owner: "mq050831",
    repo: "maintainer-kit",
  });
});

test("parses host-only and http URLs, and strips query and fragment", () => {
  assert.deepEqual(parseRepoUrl("github.com/facebook/react"), { owner: "facebook", repo: "react" });
  assert.deepEqual(parseRepoUrl("http://github.com/facebook/react?tab=readme#readme"), {
    owner: "facebook",
    repo: "react",
  });
});

test("trims surrounding whitespace", () => {
  assert.deepEqual(parseRepoUrl("  microsoft/vscode  "), { owner: "microsoft", repo: "vscode" });
});

test("rejects non-repo inputs", () => {
  for (const bad of ["", "just-a-word", "owner/repo/extra", "https://example.com/owner/repo", "owner/", "/repo", "owner//repo"]) {
    assert.equal(parseRepoUrl(bad), null, bad);
  }
});
