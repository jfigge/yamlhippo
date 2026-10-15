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

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { parse } from "../src/js/parser/parser.js";
import { detectAndFix } from "../src/js/smart-paste.js";
import { toJS } from "./helpers.js";

const kinds = (r) => r.fixes.map((f) => f.kind);

describe("characters", () => {
  test("tabs in the indentation become spaces, one level each", () => {
    const r = detectAndFix("a:\n\tb: 1\n\tc:\n\t\t- x\n");
    assert.deepEqual(kinds(r), ["tabs"]);
    assert.equal(r.text, "a:\n  b: 1\n  c:\n    - x\n");
  });

  test("tabs follow the document's own step when it has one", () => {
    const r = detectAndFix("a:\n    b: 1\nc:\n\td: 2\n");
    assert.equal(r.text, "a:\n    b: 1\nc:\n    d: 2\n");
  });

  test("curly double quotes always; curly single quotes only where they quote", () => {
    const r = detectAndFix("a: \u201cvalue\u201d\nb: it\u2019s fine\nc: \u2018x\u2019\n");
    assert.deepEqual(kinds(r), ["quotes"]);
    assert.equal(r.text, "a: \"value\"\nb: it\u2019s fine\nc: 'x'\n");
    assert.deepStrictEqual(toJS(parse(r.text).ast), { a: "value", b: "it\u2019s fine", c: "x" });
  });

  test("no-break spaces and invisible characters", () => {
    const r = detectAndFix("a:\u00a0\u00a01\nb: x\u200by\ufeff\n");
    assert.deepEqual(kinds(r), ["spaces", "invisible"]);
    assert.equal(r.text, "a:  1\nb: xy\n");
  });

  test("block scalar content is the author's: never touched", () => {
    assert.equal(detectAndFix("run: |\n  \tmake all\n  echo \u201chi\u201d\n"), null);
  });

  test("nothing to fix: null", () => {
    assert.equal(detectAndFix("a: 1\nb:\n  - x\n"), null);
  });
});

describe("indentation, only when it is what breaks the parse", () => {
  test("an over-indented sibling", () => {
    const r = detectAndFix("a:\n  b: 1\n   c: 2\n");
    assert.deepEqual(kinds(r), ["indent"]);
    assert.equal(r.text, "a:\n  b: 1\n  c: 2\n");
  });

  test("a dedent between two levels goes to the nearer one", () => {
    assert.equal(detectAndFix("a:\n    b: 1\n  c: 2\n").text, "a:\n    b: 1\n    c: 2\n");
    assert.equal(detectAndFix("next:\n   - a\n  - b\n").text, "next:\n  - a\n  - b\n");
  });

  test("list items with mappings keep their shape", () => {
    assert.equal(detectAndFix("list:\n- a: 1\n  b: 2\n-   c: 3\n     d: 4\n").text, "list:\n- a: 1\n  b: 2\n- c: 3\n  d: 4\n");
  });

  test("block scalars move with their key", () => {
    const r = detectAndFix("a:\n  b: 1\n   c: |\n     one\n       two\n");
    assert.equal(r.text, "a:\n  b: 1\n  c: |\n    one\n      two\n");
  });

  test("valid YAML is never re-indented", () => {
    assert.equal(detectAndFix("x:\n     - k: 1\n       j: 2\n"), null);
  });

  test("when re-indenting cannot make it parse, the indentation is left alone", () => {
    const r = detectAndFix("a: [1,\n\tb: \u201cx\u201d\n");
    assert.ok(!kinds(r).includes("indent"));
  });
});
