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
 * keep-place.js — where a position in one text is in the next, when the text
 * is replaced by a version of itself (reloaded, merged), so that the caret
 * and the scroll can stay on what the user was looking at.
 *
 * The same file in JsonHippo, YamlHippo and MarkHippo (but for the licence
 * note).
 *
 * Pure JS: no DOM. Runs in Node under `node --test`.
 */

import { diffSequences } from "./merge3.js";

/** Line counts past this are mapped by their common start and end alone. */
const MAX_LINES = 20000;

/**
 * A function from 1-based lines of `before` to those of `after`. A line that
 * changed or went maps to where it was.
 */
export function lineMap(before, after) {
  const a = before.split("\n");
  const b = after.split("\n");
  const hunks = diffSequences(a, b, a.length + b.length > MAX_LINES ? 100 : 1000) ?? [commonEnds(a, b)];
  return (line) => {
    let shift = 0;
    for (const h of hunks) {
      if (line - 1 < h.a0) break;
      if (line - 1 < h.a1) return Math.min(h.b0 + (line - 1 - h.a0), Math.max(h.b0, h.b1 - 1)) + 1;
      shift = h.b1 - h.a1;
    }
    return Math.max(1, Math.min(line + shift, b.length));
  };
}

function commonEnds(a, b) {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let a1 = a.length;
  let b1 = b.length;
  while (a1 > start && b1 > start && a[a1 - 1] === b[b1 - 1]) {
    a1--;
    b1--;
  }
  return { a0: start, a1, b0: start, b1 };
}

/** A function from offsets in `before` to offsets in `after`: the same column of the same line. */
export function offsetMap(before, after) {
  const line = lineMap(before, after);
  const starts = [0];
  for (let i = after.indexOf("\n"); i !== -1; i = after.indexOf("\n", i + 1)) starts.push(i + 1);
  return (offset) => {
    const start = offset <= 0 ? 0 : before.lastIndexOf("\n", offset - 1) + 1;
    let number = 1;
    for (let i = before.indexOf("\n"); i !== -1 && i < start; i = before.indexOf("\n", i + 1)) number++;
    const to = line(number) - 1;
    const end = to + 1 < starts.length ? starts[to + 1] - 1 : after.length;
    return Math.min(starts[to] + (offset - start), end);
  };
}
