import type { CodeBlockDescriptor } from "./document-evaluation";
import { copyMessages } from "./messages";
import type { SupportedLocale } from "./types";

/** Owns only generated controls; cleanup invalidates outstanding clipboard promises. */
export class CodeCopyControls {
  private readonly controls = new Map<
    string,
    { button: HTMLButtonElement; copy: () => Promise<void> }
  >();
  private readonly cleanup: (() => void)[] = [];
  private active = true;

  constructor(
    output: HTMLElement,
    blocks: CodeBlockDescriptor[],
    locale: SupportedLocale,
    flush: (origin: string, focused: boolean) => void,
  ) {
    const messages = copyMessages[locale];
    const preByMarker = new Map<string, HTMLElement>();
    for (const pre of output.querySelectorAll<HTMLElement>("pre[data-docfilly-copy]")) {
      preByMarker.set(pre.dataset.docfillyCopy!, pre);
    }
    for (const block of blocks) {
      const pre = preByMarker.get(block.marker);
      const code = pre?.querySelector<HTMLElement>("code");
      if (!pre || !code) continue;
      pre.removeAttribute("data-docfilly-copy");
      const wrapper = document.createElement("div");
      wrapper.className = "docfilly__code-block";
      const header = document.createElement("div");
      header.className = "docfilly__code-header";
      const label = document.createElement("span");
      label.className = "docfilly__code-language";
      label.textContent = block.language;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "docfilly__code-copy";
      button.textContent = messages.idle;
      const status = document.createElement("span");
      status.className = "docfilly__code-status";
      status.setAttribute("aria-live", "polite");
      header.append(label, button, status);
      pre.replaceWith(wrapper);
      wrapper.append(header, pre);
      let busy = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const copy = async (): Promise<void> => {
        if (!this.active || busy) return;
        busy = true;
        if (timer !== undefined) clearTimeout(timer);
        button.textContent = messages.busy;
        button.setAttribute("aria-busy", "true");
        button.setAttribute("aria-disabled", "true");
        status.textContent = "";
        let result: string;
        try {
          if (!window.isSecureContext || !navigator.clipboard?.writeText)
            throw new Error("Clipboard unavailable");
          await navigator.clipboard.writeText(code.textContent ?? "");
          result = messages.success;
        } catch {
          result = messages.failure;
        }
        if (!this.active) return;
        busy = false;
        button.removeAttribute("aria-busy");
        button.removeAttribute("aria-disabled");
        button.textContent = result;
        status.textContent = result;
        timer = setTimeout(() => {
          button.textContent = messages.idle;
          status.textContent = "";
          timer = undefined;
        }, 2000);
      };
      const click = (): void => {
        if (!busy && this.active) flush(block.origin, document.activeElement === button);
      };
      button.addEventListener("click", click);
      this.controls.set(block.origin, { button, copy });
      this.cleanup.push(() => {
        button.removeEventListener("click", click);
        if (timer !== undefined) clearTimeout(timer);
      });
    }
  }

  copy(origin: string, focused: boolean): void {
    const control = this.controls.get(origin);
    if (!control) return;
    if (focused) control.button.focus({ preventScroll: true });
    void control.copy();
  }

  destroy(): void {
    this.active = false;
    this.cleanup.splice(0).forEach((cleanup) => cleanup());
    this.controls.clear();
  }
}
