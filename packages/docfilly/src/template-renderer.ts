import { interpolate } from "./template-interpolation";
import type {
  DiagnosticReporter,
  IfCondition,
  TemplateNode,
  ValueTransform,
  RenderObserver,
} from "./template-types";
import type { SupportedLocale } from "./types";

function evaluateCondition(condition: IfCondition, values: ReadonlyMap<string, string>): boolean {
  const value = values.get(condition.name) ?? "";
  if (!condition.operator) return value === "true";
  const equals = value === condition.expected;
  return condition.operator === "=" ? equals : !equals;
}

/** Evaluates a parsed template tree and interpolates placeholders in selected text nodes. */
export function renderTemplate(
  nodes: readonly TemplateNode[],
  values: ReadonlyMap<string, string>,
  transform: ValueTransform,
  reportDiagnostic: DiagnosticReporter | undefined,
  lineOffset: number,
  locale: SupportedLocale,
  observe?: RenderObserver,
  path = "",
): string {
  return nodes
    .map((node, index) => {
      const origin = `${path}/${index}`;
      if (node.type === "raw") {
        observe?.(node.value, origin);
        return node.value;
      }
      if (node.type === "text") {
        const text = interpolate(
          node.value,
          values,
          transform,
          reportDiagnostic,
          lineOffset + node.line - 1,
          locale,
        );
        observe?.(text, origin);
        return text;
      }
      const branch = evaluateCondition(node.condition, values) ? node.thenNodes : node.elseNodes;
      return renderTemplate(
        branch,
        values,
        transform,
        reportDiagnostic,
        lineOffset,
        locale,
        observe,
        `${origin}/${branch === node.thenNodes ? "then" : "else"}`,
      );
    })
    .join("");
}
