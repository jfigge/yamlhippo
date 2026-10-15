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
import { emitYaml, plainSafe } from "../src/js/yaml-emitter.js";
import { makeDeep } from "./fixtures/generate.js";
import { fixtures, shape, toJS } from "./helpers.js";

const format = (text, options) => emitYaml(parse(text), options);

describe("round trip", () => {
  for (const [name, text] of [...fixtures("valid"), ...fixtures("json-valid")]) {
    test(`${name}: same documents after Format, and Format is idempotent`, () => {
      const before = parse(text);
      const out = emitYaml(before);
      const after = parse(out);
      assert.deepStrictEqual(
        after.documents.map((d) => toJS(d.ast)),
        before.documents.map((d) => toJS(d.ast)),
      );
      assert.equal(emitYaml(after), out);
    });
  }
});

describe("what Format writes", () => {
  test("block style, lists indented under their key, 2 or 4 spaces", () => {
    const text = '{"a": {"b": [1, {"c": 2, "d": [3, [4]]}]}}';
    assert.equal(format(text, { flow: false }), "a:\n  b:\n    - 1\n    - c: 2\n      d:\n        - 3\n        - - 4\n");
    assert.equal(format("a:\n b:\n  c: 1\n", { indent: 4 }), "a:\n    b:\n        c: 1\n");
  });

  test("a short flow collection of scalars stays flow; a long or nested one does not", () => {
    assert.equal(format("ports: [80,443]\n"), "ports: [80, 443]\n");
    assert.equal(format(`list: [${"x".repeat(50)}, ${"y".repeat(40)}]\n`), `list:\n  - ${"x".repeat(50)}\n  - ${"y".repeat(40)}\n`);
    assert.equal(format("m: {a: [1]}\n"), "m:\n  a: [1]\n");
  });

  test("scalars keep their source text; quoted keys that need no quotes lose them", () => {
    assert.equal(format("\"big\": 12345678901234567890\nhex: 0x1F\ns: 'single'\nd: \"double\"\nn: ~\n"), "big: 12345678901234567890\nhex: 0x1F\ns: 'single'\nd: \"double\"\nn: ~\n");
    assert.equal(format('"needs: quotes": 1\n"123": 2\n'), '"needs: quotes": 1\n"123": 2\n');
  });

  test("a value over several lines goes on one", () => {
    assert.equal(format("a: this runs\n  on and on\nb: 'quoted\n  too'\n"), 'a: this runs on and on\nb: "quoted too"\n');
  });

  test("block scalars are re-indented line for line, chomping kept", () => {
    assert.equal(format("a:\n      b: |-\n          x\n            y\n"), "a:\n  b: |-\n    x\n      y\n");
    assert.equal(format("k: |+\n  t\n\n\nn: 1\n"), "k: |+\n  t\n\n\nn: 1\n");
    assert.equal(format("k: |2\n   lead\n  x\n"), "k: |2\n   lead\n  x\n");
  });

  test("comments stay — before their entry, or at the end of their line", () => {
    const text = "# top\na: 1   # one\nb:\n    # inside\n    - x  # item\n# end\n";
    assert.equal(format(text), "# top\na: 1 # one\nb:\n  # inside\n  - x # item\n# end\n");
    assert.equal(format(text, { comments: false }), "a: 1\nb:\n  - x\n");
  });

  test("tags, anchors and aliases stay", () => {
    assert.equal(format("a: &x !Person {n: 1}\nb: *x\nc: !!str 1\n"), "a: !Person &x {n: 1}\nb: *x\nc: !!str 1\n");
    assert.equal(format("p: !Person\n  name: Ada\n"), "p: !Person\n  name: Ada\n");
    assert.equal(format("- !T\n  a: 1\n- &l\n  - 2\n"), "- !T\n  a: 1\n- &l\n  - 2\n");
  });

  test("complex keys use '? '", () => {
    assert.equal(format("? [a, b]\n: v\n? |\n  k\n: w\n"), "? [a, b]\n: v\n? |\n  k\n: w\n");
  });

  test("streams: '---' between documents, directives kept", () => {
    assert.equal(format("a\n---\nb\n"), "---\na\n---\nb\n");
    assert.equal(format("%YAML 1.2\n---\nx: 1\n"), "%YAML 1.2\n---\nx: 1\n");
  });

  test("a document nested 5,000 deep formats without overflowing the stack", () => {
    const out = emitYaml(parse(makeDeep(5000)), { flow: false });
    assert.equal(parse(out).stats.depth, 5000);
  });

  test("Format keeps the tree's shape exactly", () => {
    const text = "a: [1, 2.50, x]\nb: {c: null, d: true}\n";
    assert.deepEqual(shape(parse(format(text)).ast), shape(parse(text).ast));
  });
});

describe("plainSafe", () => {
  const cases = [
    ["hello world", true],
    ["", false],
    ["123", false],
    ["true", false],
    ["null", false],
    ["- x", false],
    ["a: b", false],
    ["a #b", false],
    ["trailing ", false],
    ["@at", false],
    ["line\nbreak", false],
    ["a,b", true],
  ];
  for (const [text, safe] of cases) {
    test(JSON.stringify(text), () => assert.equal(plainSafe(text), safe));
  }
  test("in flow and as keys, flow indicators and ':' need quotes", () => {
    assert.equal(plainSafe("a,b", true), false);
    assert.equal(plainSafe("a:b", false, true), false);
  });
});
