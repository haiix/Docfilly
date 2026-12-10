import { describe, expect, it } from "vitest";
import { createDocfilly, Docfilly, updateDocfillyDefaults } from "../src";
import { evaluateDocument } from "../src/document-evaluation";
import { compileTemplate } from "../src/template";

const samples: [string[], string][] = [
  [["javascript", "js"], "const answer = 42;"],
  [["typescript", "ts"], "const answer: number = 42;"],
  [["json"], '{"answer": 42}'],
  [["html", "xml"], '<div class="test">Hello</div>'],
  [["css"], ".test { color: red; }"],
  [["bash", "sh", "shell"], 'echo "$HOME"'],
  [["python", "py"], "def answer(): return 42"],
  [["yaml", "yml"], "answer: true"],
  [["markdown", "md"], "# Heading"],
  [["sql"], "SELECT * FROM users;"],
];
const fence = (language: string, code: string): string => `\`\`\`${language}\n${code}\n\`\`\``;

describe("syntax highlighting", () => {
  for (const [aliases, code] of samples) {
    for (const alias of aliases) {
      it.each([alias, `${alias.toUpperCase()} title=example`])("supports %s", (info) => {
        const view = createDocfilly(fence(info, code), "md", { syntaxHighlighting: true });
        expect(view.output.querySelector(".hljs span[class^=hljs-]")).not.toBeNull();
        expect(view.output.querySelector("code")?.textContent).toBe(`${code}\n`);
        view.destroy();
      });
    }
  }

  it.each([undefined, false, true])("applies %s through both public constructors", (enabled) => {
    for (const create of [
      createDocfilly,
      (source: string, type: "md", options: object) => new Docfilly(source, type, options),
    ]) {
      const view = create(fence("js", "const n = 1;"), "md", { syntaxHighlighting: enabled });
      expect(view.output.querySelector(".hljs") !== null).toBe(enabled === true);
      expect(view.output.querySelector("button")).toBeNull();
      view.destroy();
    }
  });

  it.each(["", "unknown", "text", "txt", "plaintext", "jsx", "zsh", "js-nope"])(
    "leaves %s unhighlighted without auto detection",
    (language) => {
      const view = createDocfilly(fence(language, "const n = 1;"), "md", {
        syntaxHighlighting: true,
      });
      expect(view.output.querySelector("span")).toBeNull();
      expect(view.output.querySelector("code")?.textContent).toBe("const n = 1;\n");
    },
  );

  it("excludes indented blocks, inline code, author HTML, and plain text", () => {
    const source =
      '    const n = 1;\n\n`const n = 1;`\n\n<pre><code class="language-js">const n = 1;</code></pre>';
    for (const sourceType of ["md", "text"] as const) {
      const view = createDocfilly(source, sourceType, { syntaxHighlighting: true });
      expect(view.output.querySelector(".hljs")).toBeNull();
      expect(view.output.querySelector("span")).toBeNull();
    }
  });

  it("preserves special characters and entity-like strings in multiple and empty blocks", () => {
    const code = `<tag a="'"> & &amp; &lt; &#39; &#x3c; </script>`;
    const source = [fence("html", code), fence("js", ""), fence("js", "const n = 1;\n\n")].join(
      "\n\n",
    );
    const plain = createDocfilly(source, "md");
    const highlighted = createDocfilly(source, "md", { syntaxHighlighting: true });
    expect(
      [...highlighted.output.querySelectorAll("code")].map((code) => code.textContent),
    ).toEqual([...plain.output.querySelectorAll("code")].map((code) => code.textContent));
    expect(highlighted.outputSource).toBe(source);
    expect(highlighted.output.querySelector("script")).toBeNull();
  });

  it("updates evaluated code and conditions safely while keeping saved sources undecorated", () => {
    const source =
      "#!docfilly\nname = Alice\nshow = [x]\n---\n[[#if show]]\n" +
      fence("js", 'const name = "[[name]]";') +
      "\n[[#else]]\n" +
      fence("python", "print(42)") +
      "\n[[#endif]]\n<script>alert(1)</script>\n[[name]]";
    const view = createDocfilly(source, "md", { syntaxHighlighting: true });
    const plain = createDocfilly(source, "md");
    const value = '<img src=x onerror="alert(1)"> &amp; \' < >';
    for (const instance of [view, plain]) {
      instance.form.querySelector<HTMLInputElement>('[name="name"]')!.value = value;
      instance.render();
    }
    expect(view.output.querySelector("code")?.textContent).toBe(
      plain.output.querySelector("code")?.textContent,
    );
    expect(view.output.querySelector(".hljs-string")).not.toBeNull();
    expect(view.output.querySelector("img, script")).toBeNull();
    expect(view.outputSource).toBe(plain.outputSource);
    expect(view.outputSource).not.toContain("hljs");
    expect(updateDocfillyDefaults(source, view.values).source).not.toContain("hljs");
    view.form.querySelector<HTMLInputElement>('[name="show"]')!.checked = false;
    view.render();
    expect(view.output.querySelector(".language-python")?.textContent).toBe("print(42)\n");
    expect(view.output.querySelectorAll("pre")).toHaveLength(1);
  });

  it("does not decorate a Markdown conversion fallback", () => {
    const source = fence("js", "const n = 1;");
    const result = evaluateDocument(
      {
        compiledTemplate: compileTemplate(source, []),
        values: new Map(),
        sourceType: "md",
        locale: "en",
        parseDiagnostics: [],
        syntaxHighlighting: true,
      },
      {
        markdownToSafeHtml: () => {
          throw new Error("conversion failed");
        },
      },
    );
    expect(result.payload).toEqual({ kind: "text", text: source, fallback: true });
  });
});
