import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const TITLE_RE = /^Magneto — v(\d+\.\d+(?:\.\d+)?)$/;
const HARDCODED_TITLE = /Magneto — v\d/;

export function readAt(root, rev) {
  if (!rev) {
    return (rel) => fs.readFileSync(path.join(root, rel), "utf8");
  }
  return (rel) =>
    execFileSync("git", ["show", `${rev}:${rel}`], {
      cwd: root,
      encoding: "utf8",
    });
}

export function listCheckScripts(root, rev) {
  const names = rev
    ? execFileSync("git", ["ls-tree", "-r", "--name-only", rev], {
        cwd: root,
        encoding: "utf8",
      }).split("\n")
    : fs
        .readdirSync(path.join(root, "scripts"))
        .map((name) => `scripts/${name}`);
  return names
    .filter((rel) => /^scripts\/check-.*\.mjs$/.test(rel))
    .filter((rel) => rel !== "scripts/check-title-owner.mjs")
    .sort();
}

function windowTitle(confText) {
  let conf;
  try {
    conf = JSON.parse(confText);
  } catch (err) {
    return { error: `src-tauri/tauri.conf.json is not JSON (${err.message})` };
  }
  const windows = conf?.app?.windows;
  if (!Array.isArray(windows) || windows.length !== 1) {
    return {
      error:
        "src-tauri/tauri.conf.json app.windows must be the one owner of the window title",
    };
  }
  return { title: windows[0]?.title };
}

export function titleProblems(read, checkScripts) {
  const problems = [];
  const owned = windowTitle(read("src-tauri/tauri.conf.json"));
  if (owned.error) {
    problems.push(owned.error);
    return problems;
  }
  const title = owned.title;
  const match = TITLE_RE.exec(title ?? "");
  if (!match) {
    problems.push(
      `src-tauri/tauri.conf.json app.windows[0].title must be "Magneto — vX.Y" (found ${JSON.stringify(title)}). That field is the only title owner.`,
    );
    return problems;
  }
  const html = read("src/index.html");
  const titleTag = html.match(/<title>([^<]*)<\/title>/)?.[1];
  const h1 = html.match(/<h1>([^<]*)<\/h1>/)?.[1];
  const desktop = html.match(/desktop v(\d+\.\d+(?:\.\d+)?)/)?.[1];
  if (titleTag !== title) {
    problems.push(
      `src/index.html <title> is ${JSON.stringify(titleTag)} but src-tauri/tauri.conf.json app.windows[0].title is ${JSON.stringify(title)}. Change the HTML to the owner title.`,
    );
  }
  if (h1 !== title) {
    problems.push(
      `src/index.html <h1> is ${JSON.stringify(h1)} but src-tauri/tauri.conf.json app.windows[0].title is ${JSON.stringify(title)}. Change the HTML to the owner title.`,
    );
  }
  if (desktop !== match[1]) {
    problems.push(
      `src/index.html subtitle desktop token is ${JSON.stringify(desktop)} but src-tauri/tauri.conf.json app.windows[0].title is ${JSON.stringify(title)}.`,
    );
  }
  for (const rel of checkScripts) {
    let text;
    try {
      text = read(rel);
    } catch {
      continue;
    }
    if (HARDCODED_TITLE.test(text)) {
      problems.push(
        `${rel} hardcodes a window title. Delete that line. Own the title in src-tauri/tauri.conf.json app.windows[0].title and run node scripts/check-title-owner.mjs.`,
      );
    }
  }
  return problems;
}
