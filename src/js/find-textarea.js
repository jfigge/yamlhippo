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
 * find-textarea.js — Find's target (find-bar.js) for a <textarea> that does
 * not wrap its lines: the Text tab, the Schema tab's and the Diff panes'.
 *
 * A textarea cannot mark part of its text, and one without the focus does not
 * even show its selection. So the matches are drawn behind it: for each line
 * on screen that has any, the line again, its text transparent, with the
 * matches marked — laid out as the textarea lays it out, whatever the
 * characters. A very long line (a minified document is one) is too slow to
 * draw that way: there only the match gone to is marked, placed by measuring
 * up to it.
 *
 * A Diff pane's textarea has rows that are not in its text (diff-pane.js).
 * `rows` converts: what is searched is the text without them.
 */

import { putText } from "./put-text.js";

/** A longer line is not drawn again for its matches. */
const LONG_LINE = 5000;

export class TextareaTarget {
  /**
   * @param input    the <textarea>; its parent is positioned, and clips
   * @param options  {
   *   rows?         { text(), toRaw() → (offset) → offset, toText(offset) }
   *   replaceAll?   (change) — instead of putting it in the textarea
   * }
   */
  constructor(input, { rows = null, replaceAll = null } = {}) {
    this.input = input;
    this.rows = rows;
    this.replaceAllWith = replaceAll;
    this.layer = document.createElement("div");
    this.layer.className = "yh-find-marks";
    this.layer.setAttribute("aria-hidden", "true");
    this.layer.hidden = true;
    this.mirror = document.createElement("div");
    this.mirror.className = "yh-mirror";
    this.mirror.setAttribute("aria-hidden", "true");
    input.parentElement.prepend(this.layer, this.mirror);
    this.matches = null; // in `text`
    this.current = -1;
    this.drawn = null; // { value, starts, raw }: the lines, and the matches, of the textarea's value
    this.queued = false;
    input.addEventListener("scroll", () => this.schedule());
    new ResizeObserver(() => this.schedule()).observe(input);
  }

  get text() {
    return this.rows ? this.rows.text() : this.input.value;
  }

  get readOnly() {
    return this.input.readOnly;
  }

  get selection() {
    const { selectionStart, selectionEnd } = this.input;
    if (!this.rows) return [selectionStart, selectionEnd];
    return [this.rows.toText(selectionStart), this.rows.toText(selectionEnd)];
  }

  selectedText() {
    const [start, end] = this.selection;
    return this.text.slice(start, end);
  }

  toRaw(offset) {
    return this.rows ? this.rows.toRaw()(offset) : offset;
  }

  focus() {
    this.input.focus({ preventScroll: true });
  }

  select(start, end) {
    const [a, b] = [this.toRaw(start), this.toRaw(end)];
    this.input.setSelectionRange(a, b);
    this.reveal(a, b);
    // A focused textarea scrolls to its selection after this frame, its own way.
    if (document.activeElement === this.input) requestAnimationFrame(() => this.reveal(a, b));
  }

  reveal(start, end) {
    const ta = this.input;
    const { lineHeight, padTop, padLeft } = this.metrics();
    const { row, from } = this.lineOf(start);
    const top = padTop + row * lineHeight;
    if (top < ta.scrollTop || top + lineHeight > ta.scrollTop + ta.clientHeight) ta.scrollTop = Math.max(0, top - ta.clientHeight / 3);
    const { x0, x1 } = this.measure(from, start, end);
    const left = padLeft + x0;
    const right = padLeft + Math.min(x1, x0 + ta.clientWidth / 2);
    if (left < ta.scrollLeft + padLeft || right > ta.scrollLeft + ta.clientWidth - padLeft) {
      ta.scrollLeft = right <= ta.clientWidth - padLeft ? 0 : Math.max(0, left - ta.clientWidth / 3);
    }
    this.schedule();
  }

  // ── Replacing ────────────────────────────────────────────────────────────

  replace(start, end, insert) {
    putText(this.input, this.toRaw(start), this.toRaw(end), insert);
  }

  replaceAll(change) {
    if (this.replaceAllWith) {
      this.replaceAllWith(change);
      return;
    }
    const { scrollTop, scrollLeft, selectionStart } = this.input;
    putText(this.input, change.from, change.to, change.insert);
    const caret = Math.min(selectionStart, this.input.value.length);
    this.input.setSelectionRange(caret, caret);
    this.input.scrollTop = scrollTop;
    this.input.scrollLeft = scrollLeft;
  }

  // ── Marking ──────────────────────────────────────────────────────────────

  mark(matches, current) {
    this.matches = matches;
    this.current = current;
    this.drawn = null;
    this.render();
  }

  schedule() {
    if (this.queued || !this.matches) return;
    this.queued = true;
    requestAnimationFrame(() => {
      this.queued = false;
      this.render();
    });
  }

  render() {
    this.layer.hidden = !this.matches;
    if (!this.matches) {
      this.layer.replaceChildren();
      return;
    }
    const ta = this.input;
    const { starts, raw, value } = this.lines();
    const { lineHeight, padTop, padLeft } = this.metrics();
    const first = Math.max(0, Math.floor((ta.scrollTop - padTop) / lineHeight));
    const last = Math.min(starts.length, first + Math.ceil(ta.clientHeight / lineHeight) + 2);
    const rows = [];
    let k = this.firstEndingFrom(raw, starts[first] ?? 0);
    for (let row = first; row < last; row++) {
      const from = starts[row];
      const to = row + 1 < starts.length ? starts[row + 1] - 1 : value.length;
      while (k < raw.length && raw[k][1] < from) k++;
      const top = padTop + row * lineHeight - ta.scrollTop;
      if (to - from > LONG_LINE) {
        const here = this.current >= 0 ? raw[this.current] : null;
        if (here && here[0] <= to && here[1] >= from) rows.push(this.box(top, this.measure(from, Math.max(from, here[0]), Math.min(to, here[1]))));
        continue;
      }
      const line = document.createElement("div");
      let at = from;
      for (let m = k; m < raw.length && raw[m][0] <= to; m++) {
        const start = Math.max(from, raw[m][0]);
        const end = Math.min(to, raw[m][1]);
        // Ended at the line break above.
        if (end === from && start === from && raw[m][0] < from) continue;
        const mark = document.createElement("mark");
        mark.className = m === this.current ? "yh-find-mark yh-find-mark--current" : "yh-find-mark";
        if (start === end) mark.classList.add("yh-find-mark--empty");
        mark.textContent = value.slice(start, end);
        line.append(value.slice(at, start), mark);
        at = end;
      }
      if (!line.hasChildNodes()) continue;
      line.className = "yh-find-line";
      line.style.top = `${top}px`;
      line.style.left = `${padLeft - ta.scrollLeft}px`;
      rows.push(line);
    }
    this.layer.replaceChildren(...rows);
  }

  /** The current match on a line too long to draw. */
  box(top, { x0, x1 }) {
    const { lineHeight, padLeft } = this.metrics();
    const el = document.createElement("div");
    el.className = "yh-find-box yh-find-mark--current";
    el.style.top = `${top}px`;
    el.style.height = `${lineHeight}px`;
    el.style.left = `${padLeft + x0 - this.input.scrollLeft}px`;
    el.style.width = `${Math.max(2, x1 - x0)}px`;
    return el;
  }

  firstEndingFrom(raw, offset) {
    let lo = 0;
    let hi = raw.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (raw[mid][1] < offset) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  /** Where the textarea's lines start, and the matches in it. */
  lines() {
    const { value } = this.input;
    if (this.drawn?.value === value) return this.drawn;
    const starts = [0];
    for (let i = value.indexOf("\n"); i !== -1; i = value.indexOf("\n", i + 1)) starts.push(i + 1);
    const toRaw = this.rows?.toRaw();
    const raw = toRaw ? this.matches.map(([start, end]) => [toRaw(start), toRaw(end)]) : this.matches;
    this.drawn = { value, starts, raw };
    return this.drawn;
  }

  /** The 0-based row of an offset, and where that row starts. */
  lineOf(offset) {
    const { value } = this.input;
    let row = 0;
    let from = 0;
    for (let i = value.indexOf("\n"); i !== -1 && i < offset; i = value.indexOf("\n", i + 1)) {
      row++;
      from = i + 1;
    }
    return { row, from };
  }

  metrics() {
    if (!this.style) {
      const style = getComputedStyle(this.input);
      this.style = { lineHeight: parseFloat(style.lineHeight) || 20, padTop: parseFloat(style.paddingTop) || 0, padLeft: parseFloat(style.paddingLeft) || 0 };
    }
    return this.style;
  }

  /** Where [start, end) of the line starting at `from` is drawn, in pixels along it. */
  measure(from, start, end) {
    const { value } = this.input;
    const newline = value.indexOf("\n", start);
    const stop = Math.min(end, newline === -1 ? value.length : newline);
    const token = document.createElement("span");
    token.textContent = value.slice(start, stop);
    this.mirror.replaceChildren(value.slice(from, start), token);
    const base = this.mirror.getBoundingClientRect().left;
    const box = token.getBoundingClientRect();
    this.mirror.replaceChildren();
    return { x0: box.left - base, x1: box.right - base };
  }
}
