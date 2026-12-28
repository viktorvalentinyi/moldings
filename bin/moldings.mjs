#!/usr/bin/env node
// Moldings CLI entrypoint. See README.md / SKILL.md.

import { runCli } from "../src/cli.mjs";

try {
  await runCli(process.argv.slice(2));
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`moldings: ${message}\n`);
  if (process.env.MOLDINGS_DEBUG === "1" && error instanceof Error && error.stack) {
    process.stderr.write(`${error.stack}\n`);
  }
  process.exitCode = 1;
}
