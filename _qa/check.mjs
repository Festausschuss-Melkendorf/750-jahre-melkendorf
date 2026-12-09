import { readFileSync, lstatSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { HtmlValidate } from "html-validate";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const baseCommit = "7284066563e52b22eb5c14c981f75efa1d090c10";
const version = "11.27.0";
const hash = value => createHash("sha256").update(value).digest("hex");
const configText = readFileSync(join(here, ".htmlvalidate.json"), "utf8");
const configHash = hash(configText);
const installed = JSON.parse(readFileSync(join(here, "node_modules/html-validate/package.json"), "utf8"));
if (installed.version !== version) throw new Error("Unexpected validator version");
const lockHash = hash(readFileSync(join(here, "package-lock.json")));
const git = args => execFileSync("git", args, { cwd: root, encoding: "utf8" });
const mode = process.argv.slice(2);
if (mode.length > 1 || (mode.length === 1 && mode[0] !== "--capture")) {
  throw new Error("Usage: node _qa/check.mjs [--capture]");
}
const capture = mode[0] === "--capture";
if (capture && (git(["rev-parse","HEAD"]).trim() !== baseCommit ||
  git(["status","--porcelain","--untracked-files=no"]).trim() !== "")) {
  throw new Error("Capture requires the clean reviewed base commit");
}

function compareFindings(baseline, current) {
  if (!Array.isArray(baseline) || !Array.isArray(current)) throw new Error("Invalid findings arrays");
  const counts = new Map();
  for (const f of baseline) {
    if (typeof f.key !== "string" || !f.key) throw new Error("Invalid baseline fingerprint");
    counts.set(f.key, (counts.get(f.key) || 0) + 1);
  }
  const added = [];
  let known = 0;
  for (const f of current) {
    if (typeof f.key !== "string" || !f.key) throw new Error("Invalid current fingerprint");
    const count = counts.get(f.key) || 0;
    if (count > 0) {
      counts.set(f.key, count - 1);
      known++;
    } else {
      added.push(f);
    }
  }
  return { known, added, resolved: [...counts.values()].reduce((a,b) => a+b, 0) };
}

const files = git(["ls-files","-z","--","*.html","*.htm"])
  .split("\0").filter(Boolean).filter(file => !file.split("/").some(
    part => /^[_.#]/.test(part) || part.endsWith("~") || part === "node_modules" || part === "vendor"
  )).sort();
for (const required of ["index.html","dorfarchiv.html","impressum.html","datenschutz.html"]) {
  if (!files.includes(required)) throw new Error("Expected website file missing: " + required);
}
const validator = new HtmlValidate(JSON.parse(configText));
const findings = [];
for (const file of files) {
  const path = join(root,file);
  if (!lstatSync(path).isFile()) throw new Error("Not a regular HTML file: " + file);
  const source = readFileSync(path,"utf8");
  const lines = source.split(/\r?\n/);
  const report = await validator.validateString(source);
  const messages = report.results.flatMap(result => result.messages);
  if (messages.length !== report.errorCount + report.warningCount) throw new Error("Incomplete validation report: " + file);
  for (const m of messages) {
    if (![1,2].includes(m.severity) || typeof m.message !== "string" || !Number.isInteger(m.line) || m.line < 1 ||
        !Number.isInteger(m.column) || m.column < 1 || lines[m.line-1] === undefined) {
      throw new Error("Unexpected diagnostic format: " + file);
    }
    const identity = [file, m.ruleId ?? null, m.severity, m.selector ?? null, m.message, m.column, lines[m.line-1]];
    findings.push({ key: hash(JSON.stringify(identity)), file, rule: m.ruleId ?? null, severity: m.severity,
      selector: m.selector ?? null, line: m.line, column: m.column, message: m.message });
  }
}
if (capture) {
  console.log(JSON.stringify({baseCommit, version, configHash, lockHash, files, findings}, null, 2));
} else {
  const baseline = JSON.parse(readFileSync(join(here, "baseline.json"), "utf8"));
  if (baseline.baseCommit !== baseCommit || baseline.version !== version ||
      baseline.configHash !== configHash || baseline.lockHash !== lockHash) {
    throw new Error("Baseline provenance/configuration mismatch; separate review required");
  }
  const result = compareFindings(baseline.findings, findings);
  console.log(JSON.stringify({checkedFiles: files, total: findings.length, known: result.known,
    resolved: result.resolved, newFindings: result.added.length}));
  for (const finding of result.added) console.log("NEW " + JSON.stringify(finding));
  if (result.added.length) process.exitCode = 1;
}
