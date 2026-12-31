import { execFileSync } from "node:child_process";

const output = execFileSync("npm", ["pack", "--dry-run", "--json"], {
  encoding: "utf8",
  stdio: ["ignore", "pipe", "inherit"],
});
const [packed] = JSON.parse(output);
if (!packed || !Array.isArray(packed.files)) {
  throw new Error("npm pack did not return its file manifest");
}

const allowed = (path) =>
  path === "package.json" ||
  path === "README.md" ||
  path === "LICENSE" ||
  path === "WEB-ACCESS.md" ||
  path === "CHANGELOG.md" ||
  path.startsWith("gui/");
const unexpected = packed.files.map((file) => file.path).filter((path) => !allowed(path));
if (unexpected.length) {
  throw new Error(`Unexpected release files: ${unexpected.join(", ")}`);
}

for (const required of [
  "package.json",
  "README.md",
  "LICENSE",
  "WEB-ACCESS.md",
  "CHANGELOG.md",
  "gui/plugin.toml",
  "gui/init.ts",
  "gui/controller.ts",
  "gui/panel-view.ts",
  "gui/fallback-policy.ts",
  "gui/auto-fallback-policy.ts",
  "gui/auto-fallback-runner.ts",
  "gui/session-routing.ts",
  "gui/icons/arrows-left-right.svg",
  "gui/icons/chevron-up.svg",
  "gui/icons/chevron-down.svg",
]) {
  if (!packed.files.some((file) => file.path === required)) {
    throw new Error(`Release package is missing ${required}`);
  }
}

console.log(`Package contents verified (${packed.files.length} files).`);
