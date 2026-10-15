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
import { describeDropped, lossiness, toJson } from "../src/js/json-export.js";
import { fixtures, toJS } from "./helpers.js";

const json = (text, options) => toJson(parse(text).documents[0], options);

describe("toJson", () => {
  // (Not the two with non-string keys: those are written as their source
  // text, 3.0 → "3.0", where the oracle's String() gives "3".)
  for (const [name, text] of fixtures("valid").filter(([n]) => n !== "complex-keys.yaml" && n !== "tags.yaml")) {
    test(`valid/${name}: the JSON reads back as the same values (inf and nan aside)`, () => {
      const doc = parse(text).documents[0];
      const { text: out } = toJson(doc);
      const expected = JSON.parse(JSON.stringify(toJS(doc.ast), (_k, v) => (typeof v === "number" && !Number.isFinite(v) ? null : v)));
      assert.deepStrictEqual(JSON.parse(out), expected);
    });
  }

  test("numbers are written exactly, never through a double", () => {
    assert.equal(json("[0x1F, 0o17, 12345678901234567890, .5, +7]", { indent: "" }).text, "[31,15,12345678901234567890,0.5,7]");
  });

  test("aliases are copied out, and the copy is reported", () => {
    const { text, dropped } = json("a: &x [1, 2]\nb: *x\nc: *x\n", { indent: "" });
    assert.equal(text, '{"a":[1,2],"b":[1,2],"c":[1,2]}');
    assert.deepEqual(dropped, [
      { kind: "anchor", count: 1, example: "&x", at: { line: 1, column: 4, offset: 3, endOffset: 5 } },
      { kind: "alias", count: 2, example: "*x", at: { line: 2, column: 4, offset: 16 } },
    ]);
  });

  test("a recursive alias becomes null", () => {
    const { text, dropped } = json("&a [1, *a]", { indent: "" });
    assert.equal(text, "[1,null]");
    assert.deepEqual(
      dropped.map((d) => d.kind),
      ["anchor", "recursive"],
    );
  });

  test("tags, non-string keys, .inf and comments are reported", () => {
    const { text, dropped } = json("t: !Ref x\n1: one\nn: .inf\ns: !!str 5\n", { indent: "", comments: 2, documents: 3 });
    assert.equal(text, '{"t":"x","1":"one","n":null,"s":"5"}');
    assert.deepEqual(
      dropped.map((d) => [d.kind, d.count]),
      [
        ["key", 1],
        ["tag", 1],
        ["special", 1],
        ["comment", 2],
        ["documents", 3],
      ],
    );
    const lines = describeDropped(dropped, { documents: 3, current: 2 });
    assert.equal(lines.length, 5);
    assert.match(lines[1], /a tag was dropped \(!Ref\)/);
    assert.match(lines[4], /only document 2 of 3/);
  });

  test("pretty-printed with the indent asked for", () => {
    assert.equal(json("a: [1]\n", { indent: "    " }).text, '{\n    "a": [\n        1\n    ]\n}');
  });

  test("a billion laughs stops at the alias budget instead of hanging", () => {
    let text = "a0: &a0 [x, x, x, x, x, x, x, x, x, x]\n";
    for (let i = 1; i < 9; i++) text += `a${i}: &a${i} [${Array(10).fill(`*a${i - 1}`).join(", ")}]\n`;
    const t0 = performance.now();
    const { budgetExceeded } = json(text, { indent: "" });
    assert.equal(budgetExceeded, true);
    assert.ok(performance.now() - t0 < 10000);
  });
});

describe("lossiness", () => {
  const entries = parse("a: *x\nb: !Ref y\nc: .nan\n1: k\nd: !!str ok\ne: &x plain\n".replace("a: *x\n", "") + "a: *x\n").ast.entries;
  const at = (key) => entries.find((e) => e.key === key);

  test("aliases, custom tags, .inf/.nan and non-string keys are lossy", () => {
    assert.match(lossiness(at("a").value)[0], /alias \*x/);
    assert.match(lossiness(at("b").value)[0], /tag !Ref/);
    assert.match(lossiness(at("c").value)[0], /no JSON form/);
    assert.match(lossiness(at("1").value, at("1"))[0], /key 1 is a number/);
  });

  test("standard scalar tags and anchors are not", () => {
    assert.deepEqual(lossiness(at("d").value), []);
    assert.deepEqual(lossiness(at("e").value), []);
  });
});
