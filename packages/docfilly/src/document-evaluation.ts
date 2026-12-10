import DOMPurify from "dompurify";
import { marked, Renderer, type Token, type Tokens } from "marked";
import { diagnosticMessage } from "./messages";
import { highlightCodeBlock } from "./syntax-highlighting";
import { escapeHtml, type CompiledTemplate } from "./template";
import type { DocfillyDiagnostic, DocfillySourceType, SupportedLocale } from "./types";

export type DocumentRenderPayload =
  | { kind: "html"; html: string; codeBlocks?: CodeBlockDescriptor[] }
  | { kind: "text"; text: string; fallback: boolean };

export interface CodeBlockDescriptor {
  marker: string;
  origin: string;
  language: string;
}

export interface DocumentEvaluationResult {
  outputSource: string;
  payload: DocumentRenderPayload;
  diagnostics: readonly DocfillyDiagnostic[];
}

interface DocumentEvaluationInput {
  syntaxHighlighting?: boolean;
  copyCodeBlocks?: boolean;
  compiledTemplate: CompiledTemplate;
  values: ReadonlyMap<string, string>;
  sourceType: DocfillySourceType;
  locale: SupportedLocale;
  parseDiagnostics: readonly DocfillyDiagnostic[];
}

interface DocumentEvaluationDependencies {
  markdownToSafeHtml(
    source: string,
    syntaxHighlighting?: boolean,
    blocks?: CodeBlockDescriptor[],
    origins?: string[],
  ): string;
}

const defaultDependencies: DocumentEvaluationDependencies = {
  markdownToSafeHtml: (source, syntaxHighlighting, blocks, origins) => {
    const renderer = new Renderer();
    const renderMarkdownLink = renderer.link.bind(renderer);
    renderer.link = (token) => {
      const html = renderMarkdownLink(token);
      if (!/^(?:https?:)?\/\//i.test(token.href)) return html;
      return html.replace("<a ", '<a target="_blank" rel="noopener noreferrer" ');
    };
    const tokens = marked.lexer(source);
    const positions = new Map<Tokens.Code, number>();
    if (blocks) locateCodeBlocks(tokens, source.split("\n"), 0, positions);
    const renderCode = renderer.code.bind(renderer);
    renderer.code = (token) => {
      const html =
        (syntaxHighlighting ? highlightCodeBlock(token) : undefined) ?? renderCode(token);
      if (!blocks) return html;
      // A fresh marker prevents author HTML from impersonating generated blocks.
      const marker = crypto.getRandomValues(new Uint32Array(4)).join("-");
      const line = positions.get(token);
      blocks.push({
        marker,
        origin: line === undefined ? `unmapped:${marker}` : (origins?.[line] ?? `line:${line}`),
        language: token.lang?.trim().split(/\s+/)[0]?.toLowerCase() ?? "",
      });
      return html.replace("<pre>", `<pre data-docfilly-copy="${marker}">`);
    };
    const html = marked.parser(tokens, { async: false, renderer });
    return DOMPurify.sanitize(html, { ADD_ATTR: ["target"] });
  },
};

/** Tracks source lines through blockquote/list token trees without trusting author HTML. */
function locateCodeBlocks(
  tokens: Token[],
  lines: string[],
  start: number,
  positions: Map<Tokens.Code, number>,
): void {
  let cursor = start;
  for (const token of tokens) {
    const first = token.raw.split("\n")[0].trimStart();
    if (!first) continue;
    let line = cursor;
    const rawLines = token.raw.trimEnd().split("\n");
    while (
      line < lines.length &&
      (!lines[line].trimEnd().endsWith(first.trimEnd()) ||
        (token.type === "code" &&
          !rawLines.every((text, index) => lines[line + index]?.trimEnd().endsWith(text.trim()))))
    )
      line += 1;
    if (line === lines.length) continue;
    if (token.type === "code") positions.set(token as Tokens.Code, line);
    if (token.type === "list") {
      let itemLine = line;
      for (const item of (token as Tokens.List).items) {
        locateCodeBlocks(item.tokens, lines, itemLine, positions);
        itemLine += item.raw.split("\n").length - 1;
      }
    } else if (token.type === "blockquote") {
      locateCodeBlocks((token as Tokens.Blockquote).tokens, lines, line, positions);
    }
    cursor = line + token.raw.split("\n").length - 1;
  }
}

/** Evaluates a compiled document without reading from or writing to the rendered DOM. */
export function evaluateDocument(
  input: DocumentEvaluationInput,
  dependencies: DocumentEvaluationDependencies = defaultDependencies,
): DocumentEvaluationResult {
  const renderDiagnostics: DocfillyDiagnostic[] = [];
  const outputSource = input.compiledTemplate.render(input.values, undefined, (diagnostic) => {
    renderDiagnostics.push(diagnostic);
  });
  const diagnostics = [...input.parseDiagnostics, ...renderDiagnostics];

  if (input.sourceType === "text") {
    return {
      outputSource,
      payload: { kind: "text", text: outputSource, fallback: false },
      diagnostics,
    };
  }

  try {
    const origins: string[] = [];
    let renderedLine = 0;
    const safeTemplate = input.compiledTemplate.render(
      input.values,
      escapeHtml,
      undefined,
      input.copyCodeBlocks
        ? (text, origin) => {
            text.split("\n").forEach((_line, index) => {
              origins[renderedLine + index] = `${origin}:${index}`;
            });
            renderedLine += text.split("\n").length - 1;
          }
        : undefined,
    );
    const codeBlocks = input.copyCodeBlocks ? ([] as CodeBlockDescriptor[]) : undefined;
    const html = dependencies.markdownToSafeHtml(
      safeTemplate,
      input.syntaxHighlighting,
      codeBlocks,
      origins,
    );
    return {
      outputSource,
      payload: {
        kind: "html",
        html,
        ...(codeBlocks ? { codeBlocks } : {}),
      },
      diagnostics,
    };
  } catch {
    if (!diagnostics.some((diagnostic) => diagnostic.code === "markdown-render-fallback")) {
      diagnostics.push({
        code: "markdown-render-fallback",
        severity: "warning",
        message: diagnosticMessage(input.locale, "markdown-render-fallback", {}),
      });
    }
    return {
      outputSource,
      payload: { kind: "text", text: outputSource, fallback: true },
      diagnostics,
    };
  }
}
