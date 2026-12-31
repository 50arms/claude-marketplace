// The marketplace's plugins as the bump and the release install read them: marketplace.json is the one list of what is a plugin, each entry's
// `source` its directory, and `<dir>/.claude-plugin/plugin.json` its manifest, whose `version` is what the marketplace loader compares.
import fs from "node:fs";
import path from "node:path";

export const VERSION_RE = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;
export const RELEASE_SIZES = ["patch", "minor", "major"];

/** `{name, plugins: [{name, dir}]}` of the repo's marketplace.json; `dir` is relative to the repo root. */
export function readMarketplace(root) {
  const file = path.join(root, ".claude-plugin", "marketplace.json");
  const m = JSON.parse(fs.readFileSync(file, "utf8"));
  if (typeof m.name !== "string" || m.name === "") throw new Error(`${file} has no marketplace name`);
  if (!Array.isArray(m.plugins) || m.plugins.length === 0) throw new Error(`${file} declares no plugins`);
  return { name: m.name, plugins: m.plugins.map((p) => ({ name: p.name, dir: p.source.replace(/^\.\//, "") })) };
}

/** The manifest path of a plugin directory, relative to the repo root (forward slashes: it is also a git path). */
export const manifestPath = (dir) => `${dir}/.claude-plugin/plugin.json`;

/** The version a manifest's text names; a text with no strict `x.y.z` version is an error naming `where`. */
export function versionOf(manifestText, where) {
  const version = JSON.parse(manifestText).version;
  if (typeof version !== "string" || !VERSION_RE.test(version)) throw new Error(`${where} has no x.y.z version (found ${JSON.stringify(version)})`);
  return version;
}

/** Compares two `x.y.z` versions part by part as numbers, for a sort with the lowest first. */
export function compareVersions(a, b) {
  const [left, right] = [a, b].map((v) => v.split(".").map(Number));
  return left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
}

/** `version` raised by one release size. */
export function raise(version, size) {
  if (!RELEASE_SIZES.includes(size)) throw new Error(`the release size must be one of ${RELEASE_SIZES.join(", ")} (got ${JSON.stringify(size)})`);
  const [major, minor, patch] = version.split(".").map(Number);
  if (size === "major") return `${major + 1}.0.0`;
  if (size === "minor") return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}
