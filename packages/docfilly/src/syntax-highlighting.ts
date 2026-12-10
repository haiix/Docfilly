import hljs from "highlight.js/lib/core";
import bash from "highlight.js/lib/languages/bash";
import css from "highlight.js/lib/languages/css";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import markdown from "highlight.js/lib/languages/markdown";
import python from "highlight.js/lib/languages/python";
import sql from "highlight.js/lib/languages/sql";
import typescript from "highlight.js/lib/languages/typescript";
import xml from "highlight.js/lib/languages/xml";
import yaml from "highlight.js/lib/languages/yaml";
import type { Tokens } from "marked";

const highlighter = hljs.newInstance();
const languages = { javascript, typescript, json, xml, css, bash, python, yaml, markdown, sql };
for (const [name, language] of Object.entries(languages)) {
  highlighter.registerLanguage(name, language);
}

// Deliberately independent of highlight.js's broader built-in alias lists.
const aliases = new Map([
  ["javascript", "javascript"],
  ["js", "javascript"],
  ["typescript", "typescript"],
  ["ts", "typescript"],
  ["json", "json"],
  ["html", "xml"],
  ["xml", "xml"],
  ["css", "css"],
  ["bash", "bash"],
  ["sh", "bash"],
  ["shell", "bash"],
  ["python", "python"],
  ["py", "python"],
  ["yaml", "yaml"],
  ["yml", "yaml"],
  ["markdown", "markdown"],
  ["md", "markdown"],
  ["sql", "sql"],
]);

/** Returns only display markup; a failed or unsupported block uses marked's normal renderer. */
export function highlightCodeBlock(token: Tokens.Code): string | undefined {
  if (token.codeBlockStyle === "indented") return;
  const language = aliases.get(token.lang?.trim().split(/\s+/)[0].toLowerCase() ?? "");
  if (language === undefined) return;
  try {
    // Match marked's trailing-newline normalization before adding any markup.
    const code = token.text ? token.text.replace(/\n$/, "") + "\n" : "";
    const html = highlighter.highlight(code, { language, ignoreIllegals: true }).value;
    return `<pre><code class="hljs language-${language}">${html}</code></pre>\n`;
  } catch {
    return;
  }
}
