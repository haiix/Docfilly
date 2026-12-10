import { marked, type Tokens } from "marked";
import { describe, expect, it } from "vitest";
import { locateCodeBlocks } from "../src/code-block-positions";

function positions(source: string): number[] {
  const result = new Map<Tokens.Code, number>();
  locateCodeBlocks(marked.lexer(source), 0, result);
  return [...result.values()];
}

describe("code-block source positions", () => {
  it("consumes separating whitespace before repeated fences with blank code bodies", () => {
    expect(positions("```\na\n```\n\n```\n\n```\n\n```\n\n```")).toEqual([0, 4, 8]);
  });

  it.each([
    [">\n> ```\n>\n> ```\n\n```\n\n```", [1, 5]],
    ["- [ ] task\n\n  ```\n\n  ```\n\n- [x] next\n\n  ```\n\n  ```\n\n```\nend\n```", [2, 8, 12]],
    ["- first\n  > ```\n  >\n  > ```\n\n- second\n\n  ```\n\n  ```", [1, 7]],
    ["paragraph\n\n    indented\n\n```\n\n```", [2, 4]],
  ] as const)("tracks nested containers and following blocks: %s", (source, expected) => {
    expect(positions(source)).toEqual(expected);
  });

  it.each([1000, 4000])(
    "handles %i checklist items, with and without a following block",
    (count) => {
      const checklist = Array.from({ length: count }, (_, index) => `- [ ] task ${index}`).join(
        "\n",
      );
      expect(positions(checklist)).toEqual([]);
      expect(positions(`${checklist}\n\n\`\`\`\nlast\n\`\`\``)).toEqual([count + 1]);
    },
  );
});
