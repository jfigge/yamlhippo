/*
 * Copyright 2026 Jason Figge
 *
 * This file is part of YamlHippo.
 *
 * YamlHippo is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free
 * Software Foundation, either version 3 of the License, or (at your option)
 * any later version.
 *
 * YamlHippo is distributed in the hope that it will be useful, but WITHOUT
 * ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or
 * FITNESS FOR A PARTICULAR PURPOSE. See the GNU General Public License for
 * more details.
 *
 * You should have received a copy of the GNU General Public License along
 * with YamlHippo. If not, see <https://www.gnu.org/licenses/>.
 */

/**
 * find-dom.js — Find's target (find-bar.js) for what the page shows as a
 * document rather than in an editor: read only.
 *
 * The text is its text as laid out, a line per block. Matches are shown with
 * the browser's highlights (CSS.highlights, ::highlight()), so the document
 * itself is not touched; where the browser has none, the match gone to is
 * selected instead.
 */

/** Elements whose text is not shown as text. */
const SKIPPED = "script, style, svg, annotation, template, [hidden]";
const HIGHLIGHTS = ["find", "find-current"];

export const canHighlight = () => typeof Highlight === "function" && Boolean(globalThis.CSS?.highlights);

/** Show `ranges` as found, and `current` (a Range, or null) as the one gone to. */
export function highlightRanges(ranges, current) {
  if (!canHighlight()) return;
  for (const name of HIGHLIGHTS) CSS.highlights.delete(name);
  if (ranges.length > 0) CSS.highlights.set("find", new Highlight(...ranges));
  if (current) {
    const highlight = new Highlight(current);
    highlight.priority = 1;
    CSS.highlights.set("find-current", highlight);
  }
}

export class DomTarget {
  /** `onChange()`: the document shown is another one. */
  constructor(root, { onChange }) {
    this.root = root;
    this.readOnly = true;
    this.selection = [0, 0];
    this.cache = null; // { text, nodes: [{ node, start }] }
    this.marks = null; // { matches, current }
    new MutationObserver(() => {
      this.cache = null;
      onChange();
    }).observe(root, { childList: true, subtree: true, characterData: true });
  }

  get text() {
    return this.read().text;
  }

  read() {
    if (this.cache) return this.cache;
    const nodes = [];
    let text = "";
    let block = null;
    const walker = document.createTreeWalker(this.root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, (node) => {
      if (node.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
      return node.matches(SKIPPED) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
    });
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.data === "") continue;
      const own = blockOf(node, this.root);
      if (block !== null && own !== block && !text.endsWith("\n")) text += "\n";
      block = own;
      nodes.push({ node, start: text.length });
      // A line break in the source of a paragraph is a space as it is laid out.
      text += getComputedStyle(node.parentElement).whiteSpace.startsWith("pre") ? node.data : node.data.replace(/\n/g, " ");
    }
    this.cache = { text, nodes };
    return this.cache;
  }

  /** [start, end) as a Range, or null if there is nothing there to show. */
  range(start, end) {
    const { nodes } = this.read();
    if (nodes.length === 0) return null;
    const at = (offset, atEnd) => {
      let lo = 0;
      let hi = nodes.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        // The end of a match belongs to the node it ends in, not the next.
        if (atEnd ? nodes[mid].start < offset : nodes[mid].start <= offset) lo = mid;
        else hi = mid - 1;
      }
      const { node, start: from } = nodes[lo];
      return [node, Math.min(node.length, Math.max(0, offset - from))];
    };
    const range = document.createRange();
    range.setStart(...at(start, false));
    range.setEnd(...at(end, end > start));
    return range;
  }

  select(start, end) {
    this.selection = [start, end];
    const range = this.range(start, end);
    if (!range) return;
    reveal(range, this.root);
    if (!canHighlight()) {
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    }
  }

  selectedText() {
    const selection = window.getSelection();
    return selection.rangeCount > 0 && this.root.contains(selection.anchorNode) ? selection.toString() : "";
  }

  focus() {
    // With the bar closed nothing is marked: the match is left selected.
    const range = this.range(...this.selection);
    if (!range || this.selection[0] === this.selection[1]) return;
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }

  mark(matches, current) {
    if (!matches) {
      highlightRanges([], null);
      return;
    }
    const ranges = matches.map(([start, end]) => this.range(start, end)).filter(Boolean);
    highlightRanges(ranges, current >= 0 ? this.range(...matches[current]) : null);
  }

  replace() {}

  replaceAll() {}
}

/** The nearest ancestor laid out as a block (a cell, a list item, a paragraph …). */
function blockOf(node, root) {
  let el = node.parentElement;
  while (el && el !== root && /^(inline|contents|math|none)/.test(getComputedStyle(el).display) && !/^inline-(block|flex|grid)$/.test(getComputedStyle(el).display)) el = el.parentElement;
  return el;
}

/** Scroll what holds `range`, up to `root` and what it scrolls in, until it shows. */
export function reveal(range, root) {
  const rect = range.getClientRects()[0] ?? range.getBoundingClientRect();
  let el = range.startContainer.parentElement;
  for (; el && el !== document.body; el = el.parentElement) {
    const scrolls = el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY);
    if (scrolls) {
      const view = el.getBoundingClientRect();
      if (rect.top < view.top + rect.height || rect.bottom > view.bottom - rect.height) {
        el.scrollTop += rect.top - view.top - el.clientHeight / 3;
      }
      if (el === root || el.contains(root)) break;
    }
  }
}
