import { expect, it, vi } from "vitest";
import hljs from "highlight.js/lib/core";

it("falls back only for the failed block", async () => {
  const instance = hljs.newInstance();
  const highlight = instance.highlight.bind(instance);
  vi.spyOn(instance, "highlight").mockImplementation((code, options) => {
    if (code.includes("FAIL_HIGHLIGHT")) throw new Error("highlight failed");
    return highlight(code, options);
  });
  vi.spyOn(hljs, "newInstance").mockReturnValue(instance);
  const { createDocfilly } = await import("../src");
  const source =
    '```js\nconst value = "FAIL_HIGHLIGHT & < >";\n```\n\n```js\nconst value = 42;\n```';
  const view = createDocfilly(source, "md", { syntaxHighlighting: true });
  const blocks = view.output.querySelectorAll("code");
  expect(blocks[0]?.textContent).toBe('const value = "FAIL_HIGHLIGHT & < >";\n');
  expect(blocks[0]?.querySelector("span")).toBeNull();
  expect(blocks[1]?.querySelector(".hljs-keyword")).not.toBeNull();
  expect(view.diagnostics).toEqual([]);
});
