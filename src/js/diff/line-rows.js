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
 * line-rows.js — two texts laid out side by side line by line, as they are
 * written: for the Diff tab's panes when what they mean cannot be compared
 * (one does not parse) or does not differ (only comments, order or spacing).
 *
 * Pure JS: no DOM. Runs in Node under `node --test`.
 */

import { diffSequences } from "../disk/merge3.js";
import { PLACEHOLDER } from "./align.js";

/**
 * @returns {{ rows: [left, right][], classes: { left: Map, right: Map }, differences }}
 *   as alignDocuments() (align.js) gives; `differences` counts the changed places.
 */
export function lineRows(leftText, rightText) {
  const left = leftText.split("\n");
  const right = rightText.split("\n");
  // Too far apart to match up: line against line, all different.
  const hunks = diffSequences(left, right) ?? [{ a0: 0, a1: left.length, b0: 0, b1: right.length }];
  const rows = [];
  const classes = { left: new Map(), right: new Map() };
  let l = 0;
  let r = 0;
  const same = (until) => {
    while (l < until) rows.push([++l, ++r]);
  };
  for (const h of hunks) {
    same(h.a0);
    while (l < h.a1 || r < h.b1) {
      const hasLeft = l < h.a1;
      const hasRight = r < h.b1;
      const cls = hasLeft && hasRight ? "changed" : hasLeft ? "missing" : "added";
      if (hasLeft) classes.left.set(++l, cls);
      if (hasRight) classes.right.set(++r, cls);
      rows.push([hasLeft ? l : PLACEHOLDER, hasRight ? r : PLACEHOLDER]);
    }
  }
  same(left.length);
  return { rows, classes, differences: hunks.length };
}
