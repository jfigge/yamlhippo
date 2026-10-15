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
import { Linter, MAX_WARNINGS } from "../src/js/lint/linter.js";
import { RULES } from "../src/js/lint/rules.js";

const lint = (text) => parse(text, { lint: new Linter() });
const codes = (text) => lint(text).warnings.map((w) => [w.code, w.line, w.column]);

describe("type-coercion traps: what a YAML 1.1 parser would read differently", () => {
  test("the Norway problem: yes/no/on/off/y/n, as values and as keys", () => {
    const { warnings } = lint("country: NO\nenabled: yes\non: push\nok: 'no'\nfine: true\n");
    assert.deepEqual(
      warnings.map((w) => [w.code, w.line, w.becomes]),
      [
        ["YAML11_BOOLEAN", 1, "false"],
        ["YAML11_BOOLEAN", 2, "true"],
        ["YAML11_BOOLEAN", 3, "true"],
      ],
    );
    assert.match(warnings[0].message, /'NO' is a string here \(YAML 1\.2\), but a YAML 1\.1 parser reads it as false/);
    assert.match(warnings[2].message, /the key 'on'/);
  });

  test("sexagesimal numbers: 1:30 is 90 in base 60", () => {
    const { warnings } = lint("time: 1:30\nport: 22:22\nquoted: '1:30'\nclock: 12:30:00\n");
    assert.deepEqual(
      warnings.map((w) => [w.code, w.becomes]),
      [
        ["SEXAGESIMAL", "90"],
        ["SEXAGESIMAL", "1342"],
        ["SEXAGESIMAL", "45000"],
      ],
    );
  });

  test("0755 is octal in 1.1; 1_000 is a number in 1.1", () => {
    const { warnings } = lint("mode: 0755\nok: 0o755\ncount: 1_000\n");
    assert.deepEqual(
      warnings.map((w) => [w.code, w.becomes]),
      [
        ["YAML11_NUMBER", "493"],
        ["YAML11_NUMBER", "1000"],
      ],
    );
  });

  test("versions written as numbers lose their trailing zero", () => {
    const { warnings } = lint('python: 3.10\nversion: 1.2\nnode: "18.10"\nratio: 0.5\nv: 2\n');
    assert.deepEqual(
      warnings.map((w) => [w.code, w.line, w.becomes]),
      [
        ["VERSION_NUMBER", 1, "3.1"],
        ["VERSION_NUMBER", 2, "1.2"],
      ],
    );
    assert.match(warnings[0].message, /3\.10 is the number 3\.1/);
  });
});

describe("structure", () => {
  test("duplicate keys point back at the first", () => {
    const { warnings } = lint("a: 1\nb:\n  a: 2\n  a: 3\na: 4\n");
    assert.deepEqual(
      warnings.map((w) => [w.code, w.line, w.first.line]),
      [
        ["DUPLICATE_KEY", 4, 3],
        ["DUPLICATE_KEY", 5, 1],
      ],
    );
  });

  test("duplicate keys are per mapping, flow and block, and never in lists", () => {
    assert.deepEqual(codes("- a: 1\n- a: 2\n"), []);
    assert.deepEqual(codes("{a: 1, a: 2}"), [["DUPLICATE_KEY", 1, 8]]);
  });

  test("an anchor defined twice", () => {
    assert.deepEqual(codes("a: &x 1\nb: &x 2\n"), [["DUPLICATE_ANCHOR", 2, 4]]);
  });

  test("a run-on value that looks like a new entry", () => {
    assert.deepEqual(codes("- a\n   - b\n"), [["RUN_ON_VALUE", 1, 3]]);
    assert.deepEqual(codes("text: a long\n  sentence\n"), []);
  });

  test("an empty key", () => {
    assert.deepEqual(codes('"": 1\n'), [["EMPTY_KEY", 1, 1]]);
  });

  test("numbers that lose precision as 64-bit floats", () => {
    const { warnings } = lint("big: 12345678901234567890\nhex: 0x1FFFFFFFFFFFFFFF\nok: 9007199254740991\n");
    assert.deepEqual(
      warnings.map((w) => [w.code, w.line]),
      [
        ["NUMBER_PRECISION", 1],
        ["NUMBER_PRECISION", 2],
      ],
    );
  });
});

describe("the linter", () => {
  test("warnings carry position, path and target", () => {
    const [w] = lint("a:\n  b: no\n").warnings;
    assert.deepEqual([w.line, w.column, w.offset, w.endOffset, w.path], [2, 6, 8, 10, "$.a.b"]);
    assert.equal(w.target.kind, "string");
  });

  test("no linter, no lint work: warnings are empty", () => {
    const r = parse("a: no\n");
    assert.deepEqual([r.warnings, r.warningTotal], [[], 0]);
  });

  test(`the list stops at ${MAX_WARNINGS}; the count does not`, () => {
    const text = Array.from({ length: MAX_WARNINGS + 5 }, (_, i) => `k${i}: no`).join("\n");
    const r = lint(text);
    assert.equal(r.warnings.length, MAX_WARNINGS);
    assert.equal(r.warningTotal, MAX_WARNINGS + 5);
  });

  test("a rule is one object: adding one needs no other change", () => {
    const shouting = {
      code: "SHOUTING",
      label: "Shouting",
      create: (report) => ({ value: (node) => node.kind === "string" && /^[A-Z]{3,}$/.test(node.value) && report(node, "all caps") }),
    };
    const r = parse("a: HELLO\nb: hi\n", { lint: new Linter([...RULES, shouting]) });
    assert.deepEqual(
      r.warnings.map((w) => w.code),
      ["SHOUTING"],
    );
  });
});
