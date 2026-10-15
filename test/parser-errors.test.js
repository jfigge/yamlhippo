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
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "../src/js/parser/parser.js";
import { ERROR_CODES } from "../src/js/parser/errors.js";
import { makeBadIndent } from "./fixtures/generate.js";
import { FIXTURES, catchError, fixtures } from "./helpers.js";

// [input, code, line, column, path]
const TABLE = [
  ["a:\n    b: 1\n  c: 2\n", "INDENT_MISMATCH", 3, 1, "$.a"],
  ["a:\n  b: 1\n   c: 2\n", "INDENT_MISMATCH", 3, 1, "$.a"],
  ["a:\n\tb: 1\n", "TAB_INDENT", 2, 1, "$.a"],
  ["- a\n-\t- b\n", "TAB_INDENT", 2, 2, "$[1]"],
  ["a: b: c\n", "MAPPING_VALUE_NOT_ALLOWED", 1, 5, "$"],
  ["foo\nbar: 1\n", "MAPPING_VALUE_NOT_ALLOWED", 2, 4, "$"],
  ["a: 1\nb\n", "EXPECTED_COLON", 2, 1, "$"],
  ["a: 1\n- b\n", "EXPECTED_KEY", 2, 1, "$"],
  ["- a\nb: 1\n", "EXPECTED_ENTRY", 2, 1, "$[1]"],
  ["key: - a\n", "ENTRY_NOT_ALLOWED", 1, 6, "$.key"],
  ["[1, , 2]", "EXPECTED_VALUE", 1, 5, "$[1]"],
  ['a: "abc\n', "UNTERMINATED_STRING", 1, 4, "$.a"],
  ["a: 'abc", "UNTERMINATED_STRING", 1, 4, "$.a"],
  ['a: "\\q"\n', "BAD_ESCAPE", 1, 5, "$.a"],
  ['a: "\\x4"\n', "BAD_ESCAPE", 1, 5, "$.a"],
  ["{a: 1 b: 2}", "EXPECTED_COMMA_OR_CLOSE", 1, 8, "$"],
  ["[1, 2}", "MISMATCHED_CLOSE", 1, 6, "$"],
  ["]", "MISMATCHED_CLOSE", 1, 1, "$"],
  ["a: [1, 2\n", "UNCLOSED_CONTAINER", 1, 4, "$.a"],
  ["a: [1, 2\nb: 3\n", "UNCLOSED_CONTAINER", 1, 4, "$.a"],
  ["[a, - b]", "BLOCK_IN_FLOW", 1, 5, "$"],
  ["[a, |]", "BLOCK_IN_FLOW", 1, 5, "$"],
  ["a: @foo\n", "RESERVED_CHAR", 1, 4, "$.a"],
  ["a: `cmd`\n", "RESERVED_CHAR", 1, 4, "$.a"],
  ["a: %x\n", "UNEXPECTED_CHAR", 1, 4, "$.a"],
  ['a: "b"#c\n', "UNEXPECTED_CHAR", 1, 7, "$"],
  ["a: |x\n  t\n", "BAD_BLOCK_HEADER", 1, 5, "$.a"],
  ["a: |0\n  t\n", "BAD_BLOCK_HEADER", 1, 5, "$.a"],
  ["a: & x\n", "BAD_ANCHOR", 1, 5, "$.a"],
  ["a: &x *y\n", "BAD_ANCHOR", 1, 4, "$.a"],
  ["a: *nope\n", "UNKNOWN_ALIAS", 1, 4, "$.a"],
  ["a: !!int abc\n", "BAD_TAG", 1, 10, "$.a"],
  ["a: !e!x 1\n", "BAD_TAG", 1, 4, "$.a"],
  ["a: !!seq x\n", "BAD_TAG", 1, 10, "$.a"],
  ["%YAML 2.0\n---\na\n", "BAD_DIRECTIVE", 1, 1, "$"],
  ["a: 1\n%YAML 1.2\n---\nb\n", "BAD_DIRECTIVE", 2, 1, "$"],
  ["%FOO\nbad\n", "BAD_DIRECTIVE", 2, 1, "$"],
  ["[1]\n[2]\n", "TRAILING_CONTENT", 2, 1, "$"],
  ["a: 1\n... x\n", "TRAILING_CONTENT", 2, 5, "$"],
  ["# only a comment\n", "EMPTY_INPUT", 1, 1, "$"],
  ["", "EMPTY_INPUT", 1, 1, "$"],
  ["[".repeat(10001) + "]".repeat(10001), "MAX_DEPTH", 1, 10001, null],
];

describe("every error code, at its exact position", () => {
  for (const [input, code, line, column, path] of TABLE) {
    test(`${code}: ${JSON.stringify(input.length > 40 ? `${input.slice(0, 37)}…` : input)}`, () => {
      const err = catchError(() => parse(input));
      assert.equal(err.code, code);
      assert.deepEqual([err.line, err.column], [line, column]);
      if (path !== null) assert.equal(err.path, path);
      assert.ok(err.offset <= err.endOffset);
    });
  }

  test("the table covers every code", () => {
    const covered = new Set(TABLE.map((row) => row[1]));
    assert.deepEqual(
      ERROR_CODES.filter((c) => !covered.has(c)),
      [],
    );
  });
});

describe("invalid fixtures", () => {
  const expected = JSON.parse(readFileSync(join(FIXTURES, "invalid-expected.json"), "utf8"));
  for (const [name, text] of fixtures("invalid")) {
    test(`invalid/${name}`, () => {
      const want = expected[name];
      assert.ok(want, `${name} is listed in invalid-expected.json`);
      const err = catchError(() => parse(text));
      assert.deepEqual({ code: err.code, line: err.line, column: err.column, path: err.path }, want);
    });
  }

  test("every file in the manifest exists", () => {
    const names = new Set(fixtures("invalid").map(([n]) => n));
    for (const name of Object.keys(expected)) assert.ok(names.has(name), name);
  });

  test("every fixture is named after its code", () => {
    for (const [name] of fixtures("invalid")) {
      const code = name.replace(/(--.*)?\.yaml$/, "").toUpperCase().replaceAll("-", "_");
      assert.equal(expected[name].code, code, name);
    }
  });
});

describe("the message", () => {
  test("toString: line, column, message and path", () => {
    const err = catchError(() => parse("a:\n  b: 1\n   c: 2\n"));
    assert.equal(err.toString(), "Line 3, col 1: indented 3 spaces but siblings use 2 (in $.a)");
  });

  test("indentation errors say what was found, what the siblings use, and where they are", () => {
    const over = catchError(() => parse("a:\n  b: 1\n   c: 2\n"));
    assert.deepEqual(over.indent, { found: 3, expected: [2] });
    assert.deepEqual([over.opener.line, over.opener.column], [2, 3]);
    assert.match(over.hint, /continuation of the value on the line above/);

    const between = catchError(() => parse("a:\n    b: 1\n  c: 2\n"));
    assert.equal(between.message, "indented 2 spaces but siblings use 4");
    assert.deepEqual(between.indent, { found: 2, expected: [4, 0] });
    assert.match(between.hint, /the others open here use 0/);
    // The underline covers the indentation.
    assert.deepEqual([between.offset, between.endOffset], [12, 14]);

    const one = catchError(() => parse("a:\n  b:\n    c: 1\n x: 2\n"));
    assert.equal(one.message, "indented 1 space but siblings use 2");
  });

  test("an unclosed bracket points at the opener, and says what is still open", () => {
    const err = catchError(() => parse("a: {b: [1, {c: 2}\n"));
    assert.equal(err.code, "UNCLOSED_CONTAINER");
    assert.deepEqual([err.line, err.column], [1, 8]);
    assert.deepEqual(
      err.openStack.map((o) => [o.kind, o.column]),
      [
        ["object", 1],
        ["object", 4],
        ["array", 8],
      ],
    );
    assert.match(err.hint, /2 brackets still open/);
  });

  test("text straight after a closing quote asks about an unescaped quote", () => {
    assert.match(catchError(() => parse("a: 'it's'\n")).hint, /written ''/);
    assert.match(catchError(() => parse('a: "say "hi""\n')).hint, /write \\"/);
  });

  test("an alias to an anchor in an earlier document says why", () => {
    assert.match(catchError(() => parse("a: &x 1\n---\nb: *x\n")).hint, /earlier document/);
  });

  test("a missing closing quote is reported as that, not as indentation", () => {
    const err = catchError(() => parse('a: "x\nb: 1\n'));
    assert.equal(err.code, "UNTERMINATED_STRING");
  });

  test("errors after the first document know which document they are in", () => {
    assert.equal(catchError(() => parse("a: 1\n---\nb: [\n")).document, 1);
  });
});

describe("in a 5 MB document", () => {
  test("one over-indented line, 95,000 lines in, at its exact position", () => {
    const bad = makeBadIndent(5 * 1024 * 1024, 42, 4321);
    const err = catchError(() => parse(bad.text));
    assert.equal(err.code, "INDENT_MISMATCH");
    assert.deepEqual([err.line, err.column], [bad.line, 1]);
    assert.deepEqual(err.indent, { found: bad.found, expected: [bad.siblings] });
    assert.equal(err.path, "$.people[4321].address");
  });
});
