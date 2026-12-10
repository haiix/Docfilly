import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

test("highlights evaluated Markdown, follows themes, scrolls at 320px, and exports plain source", async ({
  page,
}, testInfo) => {
  const source = [
    "#!docfilly",
    "name | 名前 = Alice",
    "show | 詳細を表示 = [x]",
    "---",
    "# Syntax highlighting",
    "[[#if show]]",
    "```JS example.js",
    'const greeting = "Hello, [[name]]!";',
    "console.log(greeting);",
    "```",
    "[[#else]]",
    "```python",
    'print("Hello, [[name]]!")',
    "```",
    "[[#endif]]",
    "```json",
    '{"enabled": true, "count": 42}',
    "```",
    "```text",
    "const plain = true;",
    "```",
    "<pre><code>const authorHtml = true;</code></pre>",
  ].join("\n");
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("./");
  await page.getByLabel("ファイルを開く").setInputFiles({
    name: "highlight.md",
    mimeType: "text/markdown",
    buffer: Buffer.from(source),
  });
  const keyword = page.locator(".hljs-keyword").first();
  const code = page.locator("code.language-javascript");
  await expect(keyword).toHaveCSS("color", "rgb(255, 180, 171)");
  await expect(page.locator("code.language-text span")).toHaveCount(0);
  await expect(page.locator("pre code").last().locator("span")).toHaveCount(0);
  await page.getByLabel("名前", { exact: true }).fill("Docfilly");
  await expect(code).toHaveText('const greeting = "Hello, Docfilly!";\nconsole.log(greeting);\n');
  await page.locator(".docfilly").screenshot({ path: testInfo.outputPath("highlight-light.png") });

  await page.emulateMedia({ colorScheme: "dark" });
  await expect(keyword).toHaveCSS("color", "rgb(255, 155, 206)");
  await page.locator(".docfilly").screenshot({ path: testInfo.outputPath("highlight-dark.png") });
  for (const theme of ["light", "dark"]) {
    await page
      .locator(".docfilly")
      .evaluate((element, theme) => element.setAttribute("data-docfilly-theme", theme), theme);
    await expect(keyword).toHaveCSS(
      "color",
      theme === "light" ? "rgb(255, 180, 171)" : "rgb(255, 155, 206)",
    );
  }
  await page
    .locator(".docfilly")
    .evaluate((element) => element.removeAttribute("data-docfilly-theme"));
  await page.emulateMedia({ colorScheme: "light" });
  await expect(keyword).toHaveCSS("color", "rgb(255, 180, 171)");

  await page.setViewportSize({ width: 320, height: 800 });
  const longValue = "Long<&amp;" + "x".repeat(300);
  await page.getByLabel("名前", { exact: true }).fill(longValue);
  await expect(code).toContainText("x".repeat(300));
  const layout = await code.evaluate((element) => {
    const pre = element.parentElement!;
    pre.scrollLeft = 100;
    return {
      pageWidth: document.documentElement.scrollWidth,
      viewport: innerWidth,
      width: pre.clientWidth,
      scrollWidth: pre.scrollWidth,
      scrollLeft: pre.scrollLeft,
    };
  });
  expect(layout.pageWidth).toBeLessThanOrEqual(layout.viewport);
  expect(layout.scrollWidth).toBeGreaterThan(layout.width);
  expect(layout.scrollLeft).toBeGreaterThan(0);

  // Use the desktop toolbar for the existing export actions.
  await page.setViewportSize({ width: 1280, height: 900 });
  for (const action of ["表示結果を書き出す", "Docfilly形式で保存"]) {
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: action, exact: true }).first().click();
    const download = await downloadPromise;
    const content = await readFile(await download.path(), "utf8");
    expect(content).not.toMatch(/hljs|<span|docfilly-syntax/);
    expect(content).toContain(longValue);
    expect(content).toContain("```JS example.js");
  }
  await page.getByLabel("詳細を表示", { exact: true }).uncheck();
  await expect(page.locator("code.language-python .hljs-built_in")).toHaveText("print");
  await expect(code).toHaveCount(0);
});
