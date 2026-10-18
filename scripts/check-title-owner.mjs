#!/usr/bin/env node
import path from "node:path";
import { fileURLToPath } from "node:url";
import { listCheckScripts, readAt, titleProblems } from "./title-owner.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const revFlag = process.argv.indexOf("--rev");
const rev = revFlag === -1 ? null : process.argv[revFlag + 1];
if (revFlag !== -1 && !rev) {
  console.error("FAIL: --rev needs a commit SHA");
  process.exit(2);
}

const read = readAt(root, rev);
const problems = titleProblems(read, listCheckScripts(root, rev));
const where = rev ? ` at ${rev}` : "";
if (problems.length) {
  for (const problem of problems) console.error(`FAIL${where}: ${problem}`);
  process.exit(1);
}
console.log(`check-title-owner: ok${where}`);
