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
 * find-bar.js — the Find and Replace bar, at the bottom of the page.
 *
 * It finds in a target: whichever text the page is showing (an editor, a Diff
 * pane, read-only text), which the page names each time —
 *
 *   text                   what is searched
 *   readOnly               nothing can be replaced
 *   selection              [start, end) in `text`
 *   select(start, end)     select it and scroll to it, without taking the focus
 *   focus()
 *   mark(matches, current) show the matches, `current` (an index, or -1) apart; null: none
 *   replace(start, end, insert)
 *   replaceAll({ from, to, insert, text, count })
 *   selectedText()         what is selected, to find next
 *
 * What the query means is find/search.js's. Find Next and Find Previous work
 * with the bar closed too, from the last query.
 *
 * The same file in JsonHippo, YamlHippo and MarkHippo (but for the licence
 * note).
 */

import { compileQuery, escapeRegex, findMatches, firstFrom, matchAt, replaceEvery, replacementAt, step } from "./find/search.js";

/** Up to this many characters an edit is searched at once; above it, after a pause. */
const LIVE_LIMIT = 256 * 1024;
const PAUSE_MS = 250;
/** A longer selection, or one over several lines, is not taken as what to find. */
const MAX_PREFILL = 200;

export class FindBar {
  /**
   * @param root    the bar's element
   * @param target  () → the target, or null when the page shows nothing to find in
   */
  constructor(root, { target }) {
    this.root = root;
    this.target = target;
    const part = (name) => root.querySelector(`[data-find="${name}"]`);
    this.query = part("query");
    this.template = part("template");
    this.count = part("count");
    this.prevButton = part("previous");
    this.nextButton = part("next");
    this.caseButton = part("case");
    this.regexButton = part("regex");
    this.toggleButton = part("toggle");
    this.replaceRow = part("replace-row");
    this.replaceButton = part("replace");
    this.allButton = part("replace-all");

    this.matches = [];
    this.more = false;
    this.error = null;
    this.compiled = null;
    this.anchor = 0; // where finding as you type starts from
    this.marked = null; // the target showing matches
    this.message = null; // said instead of the count, until something changes
    this.timer = null;
    this.bind();
  }

  get isOpen() {
    return !this.root.hidden;
  }

  // ── Commands: the Edit menu's, and the keyboard's ────────────────────────

  /** "find", "next", "previous" or "replace". */
  command(name) {
    if (name === "find") this.open();
    else if (name === "replace") this.open({ replace: true });
    else if (name === "next") this.go(1);
    else if (name === "previous") this.go(-1);
  }

  open({ replace = false } = {}) {
    const target = this.target();
    if (!target) return;
    const inBar = this.root.contains(document.activeElement);
    if (!inBar) {
      const selected = target.selectedText();
      if (selected !== "" && selected.length <= MAX_PREFILL && !selected.includes("\n")) {
        this.query.value = this.regex ? escapeRegex(selected) : selected;
      }
      this.anchor = target.selection[0];
    }
    this.root.hidden = false;
    if (replace) this.showReplace(true);
    const field = replace && inBar ? this.template : this.query;
    field.focus();
    field.select();
    this.search({ reveal: true });
  }

  close() {
    if (!this.isOpen) return;
    const hadFocus = this.root.contains(document.activeElement);
    this.hide();
    if (hadFocus) this.target()?.focus();
  }

  hide() {
    clearTimeout(this.timer);
    this.root.hidden = true;
    this.unmark();
  }

  /** The page shows another text. */
  retarget() {
    if (!this.isOpen) return;
    if (!this.target()) this.hide();
    else this.search();
  }

  /** The text being searched changed. */
  changed() {
    if (!this.isOpen) return;
    clearTimeout(this.timer);
    this.message = null;
    if ((this.target()?.text.length ?? 0) <= LIVE_LIMIT) this.search();
    else this.timer = setTimeout(() => this.search(), PAUSE_MS);
  }

  // ── Finding ──────────────────────────────────────────────────────────────

  get caseSensitive() {
    return this.caseButton.getAttribute("aria-pressed") === "true";
  }

  get regex() {
    return this.regexButton.getAttribute("aria-pressed") === "true";
  }

  /** Find again. `reveal`: go to the first match from where finding began. */
  search({ reveal = false } = {}) {
    clearTimeout(this.timer);
    const target = this.target();
    const compiled = compileQuery(this.query.value, { caseSensitive: this.caseSensitive, regex: this.regex });
    this.compiled = compiled?.re ?? null;
    this.error = compiled?.error ?? null;
    const found = target && this.compiled ? findMatches(target.text, this.compiled) : { matches: [], more: false };
    this.matches = found.matches;
    this.more = found.more;
    if (reveal && this.matches.length > 0) {
      const i = firstFrom(this.matches, this.anchor);
      target.select(...this.matches[i < 0 ? 0 : i]);
    }
    this.show();
  }

  /** The next match (1) or the one before (-1). */
  go(by) {
    const target = this.target();
    if (!target) return;
    if (this.query.value === "") {
      this.open();
      return;
    }
    this.message = null;
    this.search();
    const i = step(this.matches, target.selection, by);
    if (i < 0) {
      // Nothing to go to: say so where it can be seen.
      if (!this.isOpen) this.open();
      return;
    }
    // With the bar closed, the selection is all there is to see.
    if (!this.isOpen) target.focus();
    target.select(...this.matches[i]);
    this.anchor = this.matches[i][0];
    this.show();
  }

  show() {
    const target = this.target();
    const n = this.matches.length;
    const at = target ? matchAt(this.matches, target.selection) : -1;
    if (this.isOpen) {
      if (this.marked && this.marked !== target) this.unmark();
      this.marked = target;
      target?.mark(n > 0 ? this.matches : null, at);
    }

    const invalid = this.error !== null;
    this.query.setAttribute("aria-invalid", String(invalid));
    let text = "";
    if (this.message !== null) text = this.message;
    else if (invalid) text = this.error;
    else if (this.compiled) {
      const total = n.toLocaleString("en-US") + (this.more ? "+" : "");
      if (n === 0) text = "No results";
      else text = at >= 0 ? `${(at + 1).toLocaleString("en-US")} of ${total}` : `${total} found`;
    }
    if (this.count.textContent !== text) this.count.textContent = text;
    this.count.title = text;
    this.count.dataset.state = invalid ? "error" : this.compiled && n === 0 && this.message === null ? "none" : "";
    this.prevButton.disabled = n === 0;
    this.nextButton.disabled = n === 0;
    const fixed = !target || target.readOnly;
    this.replaceButton.disabled = fixed || n === 0;
    this.allButton.disabled = fixed || n === 0;
    this.template.disabled = fixed;
    this.template.placeholder = fixed ? "This text can’t be changed here" : "Replace with…";
  }

  unmark() {
    this.marked?.mark(null, -1);
    this.marked = null;
  }

  // ── Replacing ────────────────────────────────────────────────────────────

  /** Replace the match that is selected and go to the next; with none selected, go to one. */
  replace() {
    const target = this.target();
    if (!target || target.readOnly) return;
    this.search();
    const at = matchAt(this.matches, target.selection);
    if (at < 0) {
      this.go(1);
      return;
    }
    const [start, end] = this.matches[at];
    const insert = replacementAt(target.text, this.compiled, [start, end], this.template.value, { regex: this.regex });
    if (insert === null) return;
    const field = document.activeElement;
    target.replace(start, end, insert);
    this.refocus(field);
    this.search();
    // Not what was just put in, even if it matches too. A match of nothing is
    // gone past, or it would be found again in the same place.
    const i = firstFrom(this.matches, start + insert.length + (start === end ? 1 : 0));
    if (this.matches.length > 0) {
      const next = this.matches[i < 0 ? 0 : i];
      target.select(...next);
      this.anchor = next[0];
    }
    this.show();
  }

  replaceAll() {
    const target = this.target();
    if (!target || target.readOnly) return;
    this.search();
    if (!this.compiled) return;
    const change = replaceEvery(target.text, this.compiled, this.template.value, { regex: this.regex });
    if (change.count === 0) return;
    const field = document.activeElement;
    if (change.text !== target.text) target.replaceAll(change);
    this.refocus(field);
    this.search();
    this.message = `${change.count.toLocaleString("en-US")} replaced`;
    this.show();
  }

  refocus(field) {
    if (this.root.contains(field)) field.focus({ preventScroll: true });
  }

  // ── The bar ──────────────────────────────────────────────────────────────

  showReplace(on) {
    this.replaceRow.hidden = !on;
    this.toggleButton.setAttribute("aria-expanded", String(on));
    this.toggleButton.title = on ? "Hide Replace" : "Show Replace";
  }

  bind() {
    this.query.addEventListener("input", () => {
      this.message = null;
      this.search({ reveal: true });
    });
    for (const button of [this.caseButton, this.regexButton]) {
      button.addEventListener("click", () => {
        button.setAttribute("aria-pressed", String(button.getAttribute("aria-pressed") !== "true"));
        this.message = null;
        this.search({ reveal: true });
      });
    }
    this.prevButton.addEventListener("click", () => this.go(-1));
    this.nextButton.addEventListener("click", () => this.go(1));
    this.toggleButton.addEventListener("click", () => {
      this.showReplace(this.replaceRow.hidden);
      (this.replaceRow.hidden ? this.query : this.template).focus();
    });
    this.replaceButton.addEventListener("click", () => this.replace());
    this.allButton.addEventListener("click", () => this.replaceAll());
    this.root.querySelector('[data-find="close"]').addEventListener("click", () => this.close());
    this.root.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      if (e.key === "Escape") {
        e.preventDefault();
        this.close();
      } else if (e.key === "Enter" && e.target === this.query) {
        e.preventDefault();
        this.go(e.shiftKey ? -1 : 1);
      } else if (e.key === "Enter" && e.target === this.template) {
        e.preventDefault();
        this.replace();
      }
    });
  }
}

/**
 * The command a key asks for, or null. For a page in a browser: the desktop
 * apps have these in their Edit menu. `inBar`: Find is pressed in the bar
 * already, which is left to the browser's own.
 */
export function findKey({ key, code, ctrlKey, metaKey, altKey, shiftKey }, { mac = false, inBar = false } = {}) {
  if (key === "F3" && !ctrlKey && !metaKey && !altKey) return shiftKey ? "previous" : "next";
  if (mac ? !metaKey || ctrlKey : !ctrlKey || metaKey) return null;
  if (code === "KeyG" && !altKey) return shiftKey ? "previous" : "next";
  if (shiftKey) return null;
  if (mac ? code === "KeyF" && altKey : code === "KeyH" && !altKey) return "replace";
  if (code === "KeyF" && !altKey) return inBar ? null : "find";
  return null;
}

/** Those keys, in a browser tab; in a desktop app (`hosted`) its menu has them. */
export function bindFindKeys(bar, run, { hosted }) {
  if (hosted) return;
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  document.addEventListener("keydown", (e) => {
    if (document.querySelector("dialog[open]")) return;
    const command = findKey(e, { mac, inBar: bar.root.contains(document.activeElement) });
    if (!command) return;
    e.preventDefault();
    run(command);
  });
}
