// @vitest-environment node
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";

// Exercise the exact Workbox dependency used by the PWA plugin, including overrides.
const require = createRequire(import.meta.resolve("vite-plugin-pwa"));
const { getManifest } = require("workbox-build") as {
  getManifest: (options: {
    globDirectory: string;
    globPatterns: string[];
    globIgnores: string[];
  }) => Promise<{ manifestEntries: { url: string }[]; warnings: string[] }>;
};

test("PWA precaching respects exclusions in directories containing glob characters", async () => {
  const directory = await mkdtemp(join(tmpdir(), "docfilly-pwa-"));
  const output = join(directory, "build{a,b}");
  try {
    await mkdir(output);
    await writeFile(join(output, "index.html"), "<h1>Docfilly</h1>");
    await writeFile(join(output, "app.js"), "console.log('app');");
    await writeFile(join(output, "private.js"), "console.log('excluded');");

    const result = await getManifest({
      globDirectory: output,
      globPatterns: ["**/*.{html,js}"],
      globIgnores: ["**/private.js"],
    });

    expect(result.warnings).toEqual([]);
    expect(result.manifestEntries.map(({ url }) => url).sort()).toEqual(["app.js", "index.html"]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
