import assert from "node:assert/strict";
import { test } from "node:test";
import {
  bandForScore,
  buildPlan,
  extractPromptScoreOverride,
  routeModel,
  validateScore,
} from "../src/plan.mjs";

test("exempt models route to single-agent: Claude Opus, any Gemini, ChatGPT Astra", () => {
  for (const model of [
    "claude-opus-4.6",
    "claude-3-opus",
    "opus",
    "gemini-3-pro",
    "gemini-2.5-flash",
    "Gemini-3-Flash-High",
    "chatgpt-astra",
    "gpt-5.2-astra-high",
    "Astra-1",
  ]) {
    const route = routeModel(model);
    assert.equal(route.mode, "single", `${model} should be single-agent (got ${route.mode})`);
    assert.equal(route.exempt, true);
  }
});

test("every other model routes to swarm", () => {
  for (const model of [
    "claude-sonnet-4.5",
    "claude-haiku-4.5",
    "deepseek-v4.1-flash",
    "gpt-5.2-codex",
    "gpt-5-mini",
    "grok-4",
    "qwen3-coder",
    "glm-5.4",
    "",
    undefined,
  ]) {
    const route = routeModel(model);
    assert.equal(route.mode, "swarm", `${String(model)} should be swarm (got ${route.mode})`);
  }
});

test("score validation", () => {
  assert.equal(validateScore(0), 0);
  assert.equal(validateScore(100), 100);
  assert.equal(validateScore("63"), 63);
  assert.equal(validateScore(41.6), 42);
  assert.throws(() => validateScore(-1), /between 0 and 100/);
  assert.throws(() => validateScore(101), /between 0 and 100/);
  assert.throws(() => validateScore("abc"), /must be a number/);
});

test("score bands map to parts / agents / cadence monotonically", () => {
  const low = bandForScore(5);
  const mid = bandForScore(50);
  const high = bandForScore(95);
  assert.equal(low.label, "simple");
  assert.equal(mid.label, "moderate");
  assert.equal(high.label, "intricate");
  assert.ok(low.parts < mid.parts && mid.parts < high.parts);
  assert.ok(low.agents < mid.agents && mid.agents < high.agents);
  assert.ok(low.reviewEverySeconds > mid.reviewEverySeconds);
  assert.ok(mid.reviewEverySeconds > high.reviewEverySeconds);
  assert.ok(low.workerTimeBudgetSec < high.workerTimeBudgetSec);
  assert.equal(bandForScore(20).label, "simple");
  assert.equal(bandForScore(21).label, "basic");
  assert.equal(bandForScore(100).label, "intricate");
});

test("buildPlan respects model mode and sets final 6-angle check", () => {
  const swarmPlan = buildPlan({ score: 72, model: "deepseek-v4.1-flash", prompt: "a dragon" });
  assert.equal(swarmPlan.mode, "swarm");
  assert.equal(swarmPlan.agents, 4);
  assert.equal(swarmPlan.parts, 8);
  assert.equal(swarmPlan.finalCheck.views, 6);
  assert.equal(swarmPlan.finalCheck.minSeparationDeg, 45);
  assert.equal(swarmPlan.prompt, "a dragon");

  const singlePlan = buildPlan({ score: 72, model: "claude-opus-4.6" });
  assert.equal(singlePlan.mode, "single");
  assert.equal(singlePlan.agents, 1);
  assert.equal(singlePlan.parts, 8);
});

test("user prompt can override the complexity score", () => {
  // explicit numbers
  assert.equal(extractPromptScoreOverride("score this to 100 complexity")?.score, 100);
  assert.equal(extractPromptScoreOverride("please score this to 37 complexity")?.score, 37);
  assert.equal(extractPromptScoreOverride("complexity: 85")?.score, 85);
  assert.equal(extractPromptScoreOverride("set complexity to 70")?.score, 70);
  assert.equal(extractPromptScoreOverride("make the complexity 55")?.score, 55);
  assert.equal(extractPromptScoreOverride("80 complexity")?.score, 80);

  // full-effort phrases force 100
  for (const phrase of [
    "i need you to give it your all",
    "go all out on this one",
    "maximum effort please",
    "don't hold back",
    "do not hold back on the details",
    "make it as detailed as possible",
    "maximum complexity",
    "give it your best",
    "mindent bele",
  ]) {
    assert.equal(
      extractPromptScoreOverride(phrase)?.score,
      100,
      `phrase should force 100: ${phrase}`,
    );
  }

  // ordinary prompts leave the score alone
  assert.equal(extractPromptScoreOverride("a simple red apple"), null);
  assert.equal(extractPromptScoreOverride("a medieval sword with a gem"), null);
  assert.equal(extractPromptScoreOverride("score this to 150 complexity"), null);

  // buildPlan applies the override and recomputes bands/agents
  const boosted = buildPlan({
    score: 12,
    model: "deepseek-v4.1-flash",
    prompt: "make a lantern. i need you to give it your all",
  });
  assert.equal(boosted.score, 100);
  assert.equal(boosted.requestedScore, 12);
  assert.equal(boosted.band, "intricate");
  assert.equal(boosted.parts, 12);
  assert.equal(boosted.agents, 6);
  assert.match(boosted.scoreOverride.reason, /full-effort/);

  const explicit = buildPlan({
    score: 12,
    model: "claude-sonnet-4",
    prompt: "score this to 45 complexity",
  });
  assert.equal(explicit.score, 45);
  assert.equal(explicit.band, "moderate");
  assert.equal(explicit.scoreOverride.requested, 12);
  assert.equal(explicit.scoreOverride.effective, 45);
});
