import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

const bin = resolve(import.meta.dirname, "..", "bin", "moldings.mjs");

function run(args, env = {}) {
  const result = spawnSync(process.execPath, [bin, ...args], {
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

test("CLI plan / route / kb / init work end to end", () => {
  const plan = run(["plan", "--score", "72", "--model", "deepseek-v4.1-flash", "--json"]);
  assert.equal(plan.status, 0, plan.stderr);
  const planJson = JSON.parse(plan.stdout);
  assert.equal(planJson.mode, "swarm");
  assert.equal(planJson.agents, 4);
  assert.equal(planJson.parts, 8);

  const single = run(["plan", "--score", "72", "--model", "gemini-3-pro", "--json"]);
  assert.equal(JSON.parse(single.stdout).mode, "single");

  const route = run(["route", "--model", "chatgpt-astra-preview", "--json"]);
  assert.equal(JSON.parse(route.stdout).mode, "single");

  const kbDir = mkdtempSync(join(tmpdir(), "moldings-cli-kb-"));
  try {
    const env = { MOLDINGS_KB_DIR: kbDir };
    const add = run(["kb", "add", "--title", "Bevel edges", "--text", "Tiny bevels catch highlights; add 0.01-0.02m chamfers on hard edges.", "--tags", "hard-surface,detail"], env);
    assert.equal(add.status, 0, add.stderr);
    const search = run(["kb", "search", "how do I make hard edges look good", "--json"], env);
    assert.equal(search.status, 0, search.stderr);
    const hits = JSON.parse(search.stdout);
    assert.equal(hits.length, 1);
    assert.match(hits[0].title, /Bevel/);
  } finally {
    rmSync(kbDir, { recursive: true, force: true });
  }

  const initDir = mkdtempSync(join(tmpdir(), "moldings-cli-init-"));
  try {
    const init = run(["init", initDir, "--score", "35", "--model", "claude-sonnet-4", "--name", "Test model", "--json"]);
    assert.equal(init.status, 0, init.stderr);
    const out = JSON.parse(init.stdout);
    assert.equal(out.complexity, 35);
    assert.equal(out.mode, "swarm");
  } finally {
    rmSync(initDir, { recursive: true, force: true });
  }
});

test("CLI reports errors with non-zero exit", () => {
  const bad = run(["plan", "--score", "500"]);
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /between 0 and 100/);
  const unknown = run(["frobnicate"]);
  assert.notEqual(unknown.status, 0);
  assert.match(unknown.stderr, /unknown command/);
});
