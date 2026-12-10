import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDocfilly, Docfilly, updateDocfillyDefaults } from "../src";
import { evaluateDocument } from "../src/document-evaluation";
import { compileTemplate } from "../src/template";

const fence = (code = "const n = 1;", language = "JS title.js"): string =>
  `\`\`\`${language}\n${code}\n\`\`\``;
const buttons = (view: Docfilly): HTMLButtonElement[] => [
  ...view.output.querySelectorAll<HTMLButtonElement>(".docfilly__code-copy"),
];
const tick = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
};
let views: Docfilly[];
const create = (...args: Parameters<typeof createDocfilly>): Docfilly => {
  const view = createDocfilly(...args);
  views.push(view);
  document.body.append(view.element);
  return view;
};
const writeText = vi.fn<(text: string) => Promise<void>>();

beforeEach(() => {
  views = [];
  vi.useFakeTimers();
  vi.stubGlobal("isSecureContext", true);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  writeText.mockReset().mockResolvedValue();
});

afterEach(() => {
  views.forEach((view) => view.destroy());
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("code block copying", () => {
  it.each([undefined, false, true])("applies %s through both constructors", (copyCodeBlocks) => {
    for (const construct of [
      create,
      (source: string, type: "md", options: object) => {
        const view = new Docfilly(source, type, options);
        views.push(view);
        return view;
      },
    ]) {
      const view = construct(fence(), "md", { copyCodeBlocks });
      expect(buttons(view)).toHaveLength(copyCodeBlocks ? 1 : 0);
      expect(view.outputSource).toBe(fence());
    }
  });

  it.each([false, true])(
    "copies exact code text with highlighting %s",
    async (syntaxHighlighting) => {
      const source = [
        fence('  <tag a="\'"> & 日本語  \n\nlast  \n', "HTML"),
        fence("", "unknown"),
        "    indented\n    next",
        fence("plain", ""),
      ].join("\n\n");
      const view = create(source, "md", { copyCodeBlocks: true, syntaxHighlighting, locale: "en" });
      const codes = [...view.output.querySelectorAll("pre code")];
      expect(buttons(view)).toHaveLength(4);
      expect(
        [...view.output.querySelectorAll(".docfilly__code-language")].map(
          (label) => label.textContent,
        ),
      ).toEqual(["html", "unknown", "", ""]);
      for (const [index, button] of buttons(view).entries()) {
        button.click();
        await tick();
        expect(writeText).toHaveBeenLastCalledWith(codes[index].textContent);
        expect(button.textContent).toBe("Copied");
      }
      expect(writeText.mock.calls[0][0]).toBe('  <tag a="\'"> & 日本語  \n\nlast  \n\n');
      expect(updateDocfillyDefaults(source, view.values).source).toBe(source);
      expect(view.outputSource).toBe(source);
    },
  );

  it("excludes inline code, author HTML and author buttons, and plain text", () => {
    const source =
      '`inline`\n\n<pre data-docfilly-copy="forged"><code>author</code><button class="docfilly__code-copy">Fake</button></pre>\n\n' +
      fence();
    const view = create(source, "md", { copyCodeBlocks: true });
    expect(view.output.querySelectorAll(".docfilly__code-header")).toHaveLength(1);
    view.output.querySelector<HTMLButtonElement>("pre button")!.click();
    expect(writeText).not.toHaveBeenCalled();
    expect(buttons(create(source, "text", { copyCodeBlocks: true }))).toHaveLength(0);
  });

  it("treats language labels as literal lowercase text", () => {
    const view = create(fence("hello", "<IMG/SRC=x> title"), "md", { copyCodeBlocks: true });
    expect(view.output.querySelector(".docfilly__code-language")?.textContent).toBe("<img/src=x>");
    expect(view.output.querySelector("img")).toBeNull();
  });

  it("excludes Markdown conversion fallback", () => {
    const source = fence();
    const result = evaluateDocument(
      {
        compiledTemplate: compileTemplate(source, []),
        values: new Map(),
        sourceType: "md",
        locale: "en",
        parseDiagnostics: [],
        copyCodeBlocks: true,
      },
      {
        markdownToSafeHtml: () => {
          throw new Error("failed");
        },
      },
    );
    expect(result.payload).toEqual({ kind: "text", text: source, fallback: true });
  });

  it.each(["en", "ja"] as const)(
    "announces asynchronous success in %s, prevents repeats, and retains focus",
    async (locale) => {
      let resolve!: () => void;
      writeText.mockImplementation(
        () =>
          new Promise<void>((done) => {
            resolve = done;
          }),
      );
      const view = create(fence(), "md", { copyCodeBlocks: true, locale });
      const button = buttons(view)[0];
      expect(button.type).toBe("button");
      button.focus();
      vi.advanceTimersByTime(0);
      button.click();
      button.click();
      expect(writeText).toHaveBeenCalledOnce();
      expect(button.textContent).toBe(locale === "en" ? "Copying…" : "コピー中…");
      expect(button.getAttribute("aria-busy")).toBe("true");
      expect(view.output.querySelector('[aria-live="polite"]')?.textContent).toBe("");
      resolve();
      await tick();
      expect(button.textContent).toBe(locale === "en" ? "Copied" : "コピーしました");
      expect(button.hasAttribute("aria-busy")).toBe(false);
      expect(view.output.querySelector('[aria-live="polite"]')?.textContent).toBe(
        button.textContent,
      );
      expect(document.activeElement).toBe(button);
      vi.advanceTimersByTime(1999);
      expect(button.textContent).toBe(locale === "en" ? "Copied" : "コピーしました");
      vi.advanceTimersByTime(1);
      expect(button.textContent).toBe(locale === "en" ? "Copy" : "コピー");
    },
  );

  it.each(["denied", "throw", "missing", "insecure"])(
    "handles %s without diagnostics and permits retry",
    async (failure) => {
      if (failure === "denied")
        writeText.mockRejectedValueOnce(new DOMException("Denied", "NotAllowedError"));
      if (failure === "throw")
        writeText.mockImplementationOnce(() => {
          throw new Error("failed");
        });
      if (failure === "missing")
        Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
      if (failure === "insecure") vi.stubGlobal("isSecureContext", false);
      const view = create(fence(), "md", { copyCodeBlocks: true, locale: "ja" });
      const button = buttons(view)[0];
      button.click();
      await tick();
      expect(button.textContent).toBe("コピーできませんでした");
      expect(view.diagnostics).toEqual([]);
      expect(view.output.querySelector("code")?.textContent).toBe("const n = 1;\n");
      vi.advanceTimersByTime(2000);
      expect(button.textContent).toBe("コピー");
      vi.stubGlobal("isSecureContext", true);
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
      button.click();
      await tick();
      expect(button.textContent).toBe("コピーしました");
    },
  );

  it("flushes pending values and restores focus to the corresponding new button", async () => {
    const view = create("#!docfilly\nname = Alice\n---\n" + fence('"[[name]]"'), "md", {
      copyCodeBlocks: true,
    });
    const input = view.form.querySelector("input")!;
    input.value = "Bob <& 日本語";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    const old = buttons(view)[0];
    old.focus();
    old.click();
    await tick();
    expect(writeText).toHaveBeenCalledWith(view.output.querySelector("code")!.textContent);
    expect(writeText.mock.calls[0][0]).toContain("Bob");
    expect(buttons(view)[0]).not.toBe(old);
    expect(document.activeElement).toBe(buttons(view)[0]);
    vi.advanceTimersByTime(200);
    expect(buttons(view)[0].textContent).toMatch(/Copied|コピーしました/);
  });

  it.each([0, 1, 2])(
    "does not confuse block %s when a conditional block disappears",
    async (target) => {
      const view = create(
        "#!docfilly\nshow = [x]\n---\n[[#if show]]\n" +
          fence("same") +
          "\n[[#else]]\n" +
          fence("same") +
          "\n[[#endif]]\n\n" +
          fence("second") +
          "\n\n" +
          fence("third"),
        "md",
        { copyCodeBlocks: true },
      );
      const old = buttons(view)[target];
      const input = view.form.querySelector("input")!;
      input.checked = false;
      input.dispatchEvent(new Event("change", { bubbles: true }));
      old.click();
      await tick();
      if (target === 0) expect(writeText).not.toHaveBeenCalled();
      else expect(writeText).toHaveBeenCalledWith(target === 1 ? "second\n" : "third\n");
    },
  );

  it("copies nested list and blockquote blocks independently", async () => {
    const source = "> ```js\n> one\n> ```\n\n- item\n\n  ```js\n  two\n  ```\n\n" + fence("three");
    const view = create(source, "md", { copyCodeBlocks: true });
    expect(buttons(view)).toHaveLength(3);
    for (const button of buttons(view)) {
      button.click();
      await tick();
    }
    expect(writeText.mock.calls.map(([text]) => text)).toEqual(["one\n", "two\n", "three\n"]);
  });

  it("copies a blank-line block after the preceding conditional block disappears", async () => {
    const view = create(
      "#!docfilly\nshow = [x]\n---\n[[#if show]]\n```\nfirst\n```\n[[#endif]]\n\n```\n\n```",
      "md",
      { copyCodeBlocks: true },
    );
    const button = buttons(view)[1];
    const expected = view.output.querySelectorAll("code")[1].textContent;
    const input = view.form.querySelector("input")!;
    input.checked = false;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    button.click();
    await tick();
    expect(buttons(view)).toHaveLength(1);
    expect(writeText).toHaveBeenCalledExactlyOnceWith(expected);
    expect(writeText).toHaveBeenLastCalledWith(view.output.querySelector("code")!.textContent);
  });

  it("initializes many generated blocks with one output-wide query", async () => {
    const view = create(
      Array.from({ length: 100 }, (_, index) => fence(`block ${index}`)).join("\n\n"),
      "md",
      { copyCodeBlocks: true },
    );
    const queryOne = vi.spyOn(view.output, "querySelector");
    const queryAll = vi.spyOn(view.output, "querySelectorAll");
    view.render();
    expect(queryOne).not.toHaveBeenCalled();
    expect(queryAll).toHaveBeenCalledExactlyOnceWith("pre[data-docfilly-copy]");
    const controls = buttons(view);
    expect(controls).toHaveLength(100);
    for (const index of [0, 50, 99]) {
      controls[index].click();
      await tick();
      expect(writeText).toHaveBeenLastCalledWith(`block ${index}\n`);
    }
  });

  it.each(["render", "destroy"] as const)(
    "invalidates pending promises and removes listeners on %s",
    async (action) => {
      let resolve!: () => void;
      writeText.mockImplementation(
        () =>
          new Promise<void>((done) => {
            resolve = done;
          }),
      );
      const view = create(fence(), "md", { copyCodeBlocks: true });
      const button = buttons(view)[0];
      button.click();
      const pendingText = button.textContent;
      view[action]();
      resolve();
      await tick();
      expect(button.textContent).toBe(pendingText);
      button.click();
      expect(writeText).toHaveBeenCalledOnce();
      expect(vi.getTimerCount()).toBe(0);
      if (action === "render") expect(buttons(view)).toHaveLength(1);
    },
  );

  it("clears result timers on redraw and destroy", async () => {
    const view = create(fence(), "md", { copyCodeBlocks: true });
    buttons(view)[0].click();
    await tick();
    expect(vi.getTimerCount()).toBe(1);
    view.render();
    expect(vi.getTimerCount()).toBe(0);
    buttons(view)[0].click();
    await tick();
    view.destroy();
    expect(vi.getTimerCount()).toBe(0);
  });
});
