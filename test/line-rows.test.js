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

// Two texts side by side line by line, as they are written (diff/line-rows.js).

import { test } from "node:test";
import assert from "node:assert/strict";
import { lineRows } from "../src/js/diff/line-rows.js";
import { PLACEHOLDER as GAP } from "../src/js/diff/align.js";
import { needsLayOut } from "../src/js/diff/session.js";

test("the same text: every line beside itself", () => {
  const { rows, classes, differences } = lineRows("a\nb", "a\nb");
  assert.deepEqual(rows, [[1, 1], [2, 2]]);
  assert.equal(differences, 0);
  assert.equal(classes.left.size + classes.right.size, 0);
});

test("changed, missing and added lines are marked, and a gap stands opposite", () => {
  const { rows, classes, differences } = lineRows("a\nb\nc\nd", "a\nB\nd\ne");
  assert.deepEqual(rows, [[1, 1], [2, 2], [3, GAP], [4, 3], [GAP, 4]]);
  assert.deepEqual([...classes.left], [[2, "changed"], [3, "missing"]]);
  assert.deepEqual([...classes.right], [[2, "changed"], [4, "added"]]);
  assert.equal(differences, 2);
});

test("every line of both sides is there once, in order", () => {
  const left = "a\nb\na\nc\nd\n";
  const right = "b\nb\nc\nx\n\nd";
  const { rows } = lineRows(left, right);
  const lines = (side) => rows.map((r) => r[side]).filter((n) => n !== GAP);
  assert.deepEqual(lines(0), left.split("\n").map((_, i) => i + 1));
  assert.deepEqual(lines(1), right.split("\n").map((_, i) => i + 1));
});

test("text is shown as written unless members share lines", () => {
  assert.equal(needsLayOut('{"a": 1, "b": 2}'), true);
  assert.equal(needsLayOut('{\n    "a": [1, 2],\n    "b": {"c": 1}\n}'), false);
  assert.equal(needsLayOut("[]"), false);
  assert.equal(needsLayOut('{ "a": '), false);
});
