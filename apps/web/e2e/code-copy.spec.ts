import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

test("copies current code by keyboard, keeps the header visible at 320px, and exports clean source", async ({
  page,
  context,
}, testInfo) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.addInitScript(() => {
    const writes: string[] = [];
    const write = navigator.clipboard.writeText.bind(navigator.clipboard);
    Object.defineProperty(navigator.clipboard, "writeText", {
      value: (text: string) => {
        writes.push(text);
        return write(text);
      },
    });
    Object.defineProperty(window, "__copyWrites", { get: () => writes });
  });
  const lastWrite = () =>
    page.evaluate(() => (window as unknown as { __copyWrites: string[] }).__copyWrites.at(-1));
  const source = [
    "#!docfilly",
    "name | 名前 = Alice",
    "show | 表示 = [x]",
    "---",
    "[[#if show]]",
    "```JS example.js",
    'const name = "[[name]]";',
    "```",
    "[[#endif]]",
    "```" + "LONG".repeat(100),
    "x".repeat(500),
    "```",
    "    indented & 日本語  ",
    "",
    "```",
    "```",
    "<pre><code>author</code></pre>",
  ].join("\n");
  await page.goto("./");
  await page
    .getByLabel("ファイルを開く")
    .setInputFiles({ name: "copy.md", mimeType: "text/markdown", buffer: Buffer.from(source) });
  const buttons = page.locator(".docfilly__code-copy");
  await expect(buttons).toHaveCount(4);
  await expect(page.locator(".docfilly__code-language").first()).toHaveText("js");
  await page.getByLabel("名前", { exact: true }).fill("Bob <& 日本語");
  // Click in the same browser task as the input event, before the debounce can run.
  await page.locator('.docfilly input[name="name"]').evaluate((input: HTMLInputElement) => {
    input.value = "Latest <& 日本語";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    document.querySelector<HTMLButtonElement>(".docfilly__code-copy")!.click();
  });
  await expect(buttons.first()).toHaveText("コピーしました");
  const expected = await page.locator("pre code").first().textContent();
  expect(await lastWrite()).toBe(expected);
  // Windows normalizes line endings when reading from the system clipboard.
  expect((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, "\n")).toBe(
    expected,
  );
  expect(expected).toContain("Latest");

  await buttons.nth(2).focus();
  await page.keyboard.press("Enter");
  await expect(buttons.nth(2)).toHaveText("コピーしました");
  expect(await lastWrite()).toBe(await page.locator("pre code").nth(2).textContent());
  await expect(buttons.nth(2)).toBeFocused();
  await expect(buttons.nth(2)).toHaveCSS("outline-style", "solid");
  await page.keyboard.press("Tab");
  await expect(buttons.nth(3)).toBeFocused();
  await page.keyboard.press("Space");
  await expect(buttons.nth(3)).toHaveText("コピーしました");
  expect(await lastWrite()).toBe("");
  await expect(page.locator('[aria-live="polite"]').last()).toHaveText("コピーしました");
  await expect(buttons.nth(3)).toHaveText("コピー", { timeout: 4000 });

  await page.setViewportSize({ width: 320, height: 800 });
  for (const theme of ["light", "dark"]) {
    await page
      .locator(".docfilly")
      .evaluate((element, value) => element.setAttribute("data-docfilly-theme", value), theme);
    const layout = await page
      .locator(".docfilly__code-block")
      .nth(1)
      .evaluate((block) => {
        const pre = block.querySelector("pre")!;
        const header = block.querySelector(".docfilly__code-header")!;
        const button = block.querySelector("button")!;
        const before = button.getBoundingClientRect();
        pre.scrollLeft = 200;
        return {
          page: document.documentElement.scrollWidth,
          viewport: innerWidth,
          headerBottom: header.getBoundingClientRect().bottom,
          codeTop: pre.getBoundingClientRect().top,
          buttonRight: before.right,
          afterLeft: button.getBoundingClientRect().left,
          beforeLeft: before.left,
          scrollLeft: pre.scrollLeft,
          buttonWidth: before.width,
        };
      });
    expect(layout.page).toBeLessThanOrEqual(layout.viewport);
    expect(layout.headerBottom).toBeLessThanOrEqual(layout.codeTop);
    expect(layout.buttonRight).toBeLessThanOrEqual(layout.viewport);
    expect(layout.buttonWidth).toBeGreaterThan(30);
    expect(layout.scrollLeft).toBeGreaterThan(0);
    expect(layout.afterLeft).toBe(layout.beforeLeft);
    await page
      .locator(".docfilly")
      .screenshot({ path: testInfo.outputPath(`copy-${theme}-320.png`) });
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  for (const action of ["表示結果を書き出す", "Docfilly形式で保存"]) {
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: action, exact: true }).first().click();
    const content = await readFile(await (await downloadPromise).path(), "utf8");
    expect(content).not.toMatch(/docfilly__code|data-docfilly-copy|コピーしました/);
    expect(content).toContain("Latest <& 日本語");
  }
  await page.getByLabel("表示", { exact: true }).uncheck();
  await expect(buttons).toHaveCount(3);
});

test.describe("English copy controls", () => {
  test.use({ locale: "en-US" });
  test("follows browser locale and an explicit language change", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-write"]);
    await page.goto("./");
    await page.getByLabel("Open file").setInputFiles({
      name: "copy.md",
      mimeType: "text/markdown",
      buffer: Buffer.from("```\nhello\n```"),
    });
    const button = page.locator(".docfilly__code-copy");
    await expect(button).toHaveText("Copy");
    await button.click();
    await expect(button).toHaveText("Copied");
    await page.getByRole("button", { name: "Settings", exact: true }).first().click();
    await page.getByLabel("Language").selectOption("ja");
    await page.keyboard.press("Escape");
    await expect(button).toHaveText("コピー");
    await button.click();
    await expect(button).toHaveText("コピーしました");
  });
});

test("reports clipboard rejection and still permits manual code selection", async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: () => Promise.reject(new DOMException("Denied", "NotAllowedError")),
      },
    }),
  );
  await page.goto("./");
  await page.getByLabel("ファイルを開く").setInputFiles({
    name: "copy.md",
    mimeType: "text/markdown",
    buffer: Buffer.from("```\nmanual selection\n```"),
  });
  await page.locator(".docfilly__code-copy").click();
  await expect(page.locator(".docfilly__code-copy")).toHaveText("コピーできませんでした");
  await page.locator("pre code").evaluate((code) => {
    const range = document.createRange();
    range.selectNodeContents(code);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
  });
  expect(await page.evaluate(() => getSelection()!.toString())).toBe("manual selection");
});
