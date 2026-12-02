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
 * put-text.js — change part of a <textarea> as if it had been typed, so that
 * the browser's Undo takes it back, in one step.
 *
 * The same file in JsonHippo, YamlHippo and MarkHippo (but for the licence
 * note).
 */

/** Inserting more lines than this as typing takes seconds: Chromium breaks each line apart from the last. */
const MAX_TYPED_LINES = 50;

const escapeHtml = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;");

/** Put `text` in place of [start, end). Fires `input`, as typing does. Leaves the focus on the textarea. */
export function putText(el, start, end, text) {
  const before = el.value;
  const after = before.slice(0, start) + text + before.slice(end);
  if (after === before) return;
  el.focus({ preventScroll: true });
  el.setSelectionRange(start, end);
  if (text === "") document.execCommand("delete");
  // Its HTML goes in as one piece of text, however long.
  else if (text.split("\n", MAX_TYPED_LINES + 1).length > MAX_TYPED_LINES) document.execCommand("insertHTML", false, escapeHtml(text));
  else document.execCommand("insertText", false, text);
  if (el.value === after) return;
  // A browser that does not do that, or not exactly.
  if (el.value !== before) el.value = before;
  el.setRangeText(text, start, end, "end");
  el.dispatchEvent(new Event("input", { bubbles: true }));
}
