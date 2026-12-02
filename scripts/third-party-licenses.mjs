// Writes the notices for every bundled dependency into the extension, and fails
// when a dependency uses a license that has not been reviewed.
import { execFileSync } from "node:child_process";
import { readdir, readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";

const ALLOWED = new Set([
  "MIT",
  "ISC",
  "Apache-2.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "0BSD",
  "CC0-1.0",
  "Unlicense",
  "PSF-2.0",
  // DOMPurify is dual-licensed; it is used here under Apache-2.0.
  "(MPL-2.0 OR Apache-2.0)",
  // elkjs is dual-licensed; it is used here under EPL-2.0. Its source is
  // available at https://github.com/kieler/elkjs.
  "EPL-2.0 OR GPL-3.0-or-later",
]);

const output = "public/third-party-licenses.txt";
const listed = JSON.parse(
  execFileSync("pnpm", ["licenses", "list", "--prod", "--json"], { encoding: "utf8" }),
);

const unreviewed = Object.keys(listed).filter((license) => !ALLOWED.has(license));
if (unreviewed.length > 0) {
  for (const license of unreviewed) {
    const names = listed[license].map((dependency) => dependency.name).join(", ");
    console.error(`Unreviewed license "${license}": ${names}`);
  }
  process.exit(1);
}

async function licenseText(directory) {
  const files = await readdir(directory).catch(() => []);
  const file = files.find((name) => /^(licen[cs]e|copying)(\.|$)/i.test(name));
  return file ? (await readFile(path.join(directory, file), "utf8")).trim() : null;
}

const packages = Object.entries(listed)
  .flatMap(([license, dependencies]) =>
    dependencies.map((dependency) => ({ license, ...dependency })),
  )
  .sort((a, b) => a.name.localeCompare(b.name));

const sections = [];
for (const dependency of packages) {
  const versions = dependency.versions ?? [dependency.version];
  const text = await licenseText(dependency.paths?.[0] ?? dependency.path ?? "");
  sections.push(
    [
      `${dependency.name} ${versions.join(", ")}`,
      `License: ${dependency.license}`,
      dependency.homepage ? `Homepage: ${dependency.homepage}` : null,
      "",
      text ?? "(No license file shipped with the package; see the homepage.)",
    ]
      .filter((line) => line !== null)
      .join("\n"),
  );
}

const header = [
  "This extension bundles the following open-source packages.",
  "DOMPurify is used under the Apache-2.0 license.",
  "elkjs is used under the EPL-2.0 license; its source is available at https://github.com/kieler/elkjs.",
].join("\n");

await mkdir(path.dirname(output), { recursive: true });
await writeFile(output, `${header}\n\n${sections.join(`\n\n${"-".repeat(72)}\n\n`)}\n`);
console.log(`Wrote ${output} (${packages.length} packages)`);
