import type { Token, Tokens } from "marked";

/** Count only newlines actually consumed by a token, without discarding whitespace. */
function newlineCount(raw: string): number {
  let count = 0;
  for (const character of raw) {
    if (character === "\n") count += 1;
  }
  return count;
}

/** Track block-token consumption rather than searching for repeated fence or checkbox text. */
export function locateCodeBlocks(
  tokens: readonly Token[],
  start: number,
  positions: Map<Tokens.Code, number>,
): void {
  let line = start;
  for (const token of tokens) {
    if (token.type === "code") positions.set(token as Tokens.Code, line);
    if (token.type === "list") {
      let itemLine = line;
      for (const item of (token as Tokens.List).items) {
        // Each item's children consume only that item's content, with container prefixes removed.
        locateCodeBlocks(item.tokens, itemLine, positions);
        itemLine += newlineCount(item.raw);
      }
    } else if (token.type === "blockquote") {
      locateCodeBlocks((token as Tokens.Blockquote).tokens, line, positions);
    }
    line += newlineCount(token.raw);
  }
}
