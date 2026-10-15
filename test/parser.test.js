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
import { parse, MAX_DEPTH } from "../src/js/parser/parser.js";
import { Linter } from "../src/js/lint/linter.js";
import { makeDeep, makeLargeText, makeLargeYaml } from "./fixtures/generate.js";
import { bestTime, fixtures, oracle, toJS } from "./helpers.js";

const docs = (text) => parse(text).documents.map((d) => toJS(d.ast));
const one = (text) => toJS(parse(text).ast);

describe("the yaml package as the oracle", () => {
  for (const [name, text] of fixtures("valid")) {
    test(`valid/${name} matches the oracle`, () => {
      assert.deepStrictEqual(docs(text), oracle(text));
    });
  }

  test("a 5 MB generated YAML document matches the oracle", () => {
    const text = makeLargeYaml(5 * 1024 * 1024, 42);
    assert.deepStrictEqual(docs(text), oracle(text));
  });
});

describe("JSON is YAML", () => {
  for (const [name, text] of fixtures("json-valid")) {
    test(`json-valid/${name} matches JSON.parse`, () => {
      assert.deepStrictEqual(one(text), JSON.parse(text));
    });
  }

  test("a 5 MB generated JSON document matches JSON.parse", () => {
    const text = makeLargeText(5 * 1024 * 1024, 42);
    assert.deepStrictEqual(one(text), JSON.parse(text));
  });

  test('{"a":1} — a ":" straight after a quoted key is a value indicator, even on the next line', () => {
    assert.deepStrictEqual(one('{"a":1,"b":[true,null]}'), { a: 1, b: [true, null] });
    assert.deepStrictEqual(one('{"a"\n: 1}'), { a: 1 });
    // …but after a plain scalar it is part of the text (YAML 1.2)
    assert.deepStrictEqual(one("[a:1]"), ["a:1"]);
  });
});

describe("tree shape and positions", () => {
  test("node shapes, positions and styles", () => {
    const { ast } = parse('top:\n  list: [1, "x", true, ~]\n  name: plain text\n');
    assert.equal(ast.kind, "object");
    assert.equal(ast.style, "block");
    assert.deepEqual(ast.start, { line: 1, column: 1, offset: 0 });

    const [top] = ast.entries;
    assert.equal(top.key, "top");
    assert.equal(top.keyToken.raw, "top");
    assert.deepEqual([top.keyToken.line, top.keyToken.column, top.keyToken.offset, top.keyToken.endOffset], [1, 1, 0, 3]);
    assert.equal(top.keyNode.kind, "string");

    const list = top.value.entries[0].value;
    assert.equal(list.kind, "array");
    assert.equal(list.style, "flow");
    assert.deepEqual(list.start, { line: 2, column: 9, offset: 13 });
    assert.deepEqual(list.end, { line: 2, column: 26, offset: 30 });
    assert.deepEqual(
      list.items.map((n) => [n.kind, n.value, n.raw, n.style, n.start.column, n.end.column]),
      [
        ["number", "1", "1", "plain", 10, 11],
        ["string", "x", '"x"', "double", 13, 16],
        ["boolean", true, "true", "plain", 18, 22],
        ["null", null, "~", "plain", 24, 25],
      ],
    );
    // A block collection ends where its last child does.
    assert.deepEqual(top.value.end, { line: 3, column: 19, offset: 49 });
  });

  test("numbers keep their source text, and their exact JSON form", () => {
    const { ast } = parse("[0x1F, 0o17, +5, 007, .5, 1., 1e3, 12345678901234567890, .inf, -.Inf, .nan]");
    assert.deepEqual(
      ast.items.map((n) => [n.value, n.json]),
      [
        ["0x1F", "31"],
        ["0o17", "15"],
        ["+5", "5"],
        ["007", "7"],
        [".5", "0.5"],
        ["1.", "1"],
        ["1e3", "1e3"],
        ["12345678901234567890", "12345678901234567890"],
        [".inf", null],
        ["-.Inf", null],
        [".nan", null],
      ],
    );
  });

  test("the YAML 1.2 core schema: yes, no, on, 0755 read as written", () => {
    assert.deepStrictEqual(one("[yes, no, on, off, y, n, NO, 0755, 1:30, 1_000]"), ["yes", "no", "on", "off", "y", "n", "NO", 755, "1:30", "1_000"]);
    assert.deepStrictEqual(one("[true, True, TRUE, false, null, Null, NULL, ~, '']"), [true, true, true, false, null, null, null, null, ""]);
  });

  test("keys keep their node: numbers, booleans, null and collections can be keys", () => {
    const { ast } = parse("1: a\ntrue: b\n~: c\n[x, y]: d\n? {k: v}\n: e\n");
    assert.deepEqual(
      ast.entries.map((e) => [e.key, e.keyNode.kind]),
      [
        ["1", "number"],
        ["true", "boolean"],
        ["null", "null"],
        ["[x, y]", "array"],
        ["{k: v}", "object"],
      ],
    );
  });

  test("duplicate keys are kept, in source order", () => {
    const { ast } = parse("a: 1\nb: 2\na: 3\n");
    assert.deepEqual(
      ast.entries.map((e) => [e.key, e.value.value]),
      [
        ["a", "1"],
        ["b", "2"],
        ["a", "3"],
      ],
    );
  });

  test("comments are collected, own-line or trailing", () => {
    const { comments } = parse("# head\na: 1 # tail\n  # indented\nb: 2\n");
    assert.deepEqual(
      comments.map((c) => [c.text, c.line, c.column, c.ownLine]),
      [
        [" head", 1, 1, true],
        [" tail", 2, 6, false],
        [" indented", 3, 3, true],
      ],
    );
  });

  test("CRLF and a byte order mark", () => {
    const { ast } = parse("\ufeffa: 1\r\nb:\r\n  - x\r\n");
    assert.deepStrictEqual(toJS(ast), { a: 1, b: ["x"] });
    assert.deepEqual([ast.entries[1].keyToken.line, ast.entries[1].keyToken.column], [2, 1]);
  });

  test("stats", () => {
    const { stats } = parse("a:\n  b: [1, 2]\n---\nc: 3\n");
    assert.deepEqual(stats, { nodes: 7, keys: 3, depth: 3, documents: 2 });
  });
});

describe("anchors and aliases", () => {
  test("an alias is the anchored node itself, not a copy", () => {
    const { ast } = parse("base: &b {x: 1}\nuse: *b\n");
    const [base, use] = ast.entries;
    assert.equal(base.value.anchor, "b");
    assert.deepEqual([base.value.anchorToken.line, base.value.anchorToken.column], [1, 7]);
    assert.equal(use.value.kind, "alias");
    assert.equal(use.value.name, "b");
    assert.equal(use.value.target, base.value);
    assert.deepEqual(toJS(ast), { base: { x: 1 }, use: { x: 1 } });
  });

  test("a later anchor of the same name takes over", () => {
    assert.deepStrictEqual(one("- &a 1\n- *a\n- &a 2\n- *a\n"), [1, 1, 2, 2]);
  });

  test("an alias inside its own anchor is marked recursive", () => {
    const { ast } = parse("&a [1, *a]");
    assert.equal(ast.items[1].recursive, true);
    assert.equal(ast.items[1].target, ast);
  });

  test("anchors and tags on keys, on empty values, and in either order", () => {
    const { ast } = parse("&k key: &v !Person\n!t &a other: x\n");
    assert.equal(ast.entries[0].keyNode.anchor, "k");
    assert.equal(ast.entries[0].value.anchor, "v");
    assert.equal(ast.entries[0].value.tag.name, "!Person");
    assert.equal(ast.entries[0].value.value, "");
    assert.equal(ast.entries[1].keyNode.tag.name, "!t");
    assert.equal(ast.entries[1].keyNode.anchor, "a");
  });

  test("<< is an ordinary key (merge keys are YAML 1.1)", () => {
    assert.deepStrictEqual(one("a: &a {x: 1}\nb:\n  <<: *a\n"), { a: { x: 1 }, b: { "<<": { x: 1 } } });
  });
});

describe("multi-document streams", () => {
  test("---, ... and a bare document after '...'", () => {
    const r = parse("--- a\n...\n--- b\n---\nc: 1\n...\nd\n");
    assert.deepStrictEqual(r.documents.map((d) => toJS(d.ast)), ["a", "b", { c: 1 }, "d"]);
    assert.deepEqual(
      r.documents.map((d) => [d.explicitStart, d.explicitEnd]),
      [
        [true, true],
        [true, false],
        [true, true],
        [false, false],
      ],
    );
  });

  test("an empty document is null; directives are kept per document", () => {
    const r = parse("%YAML 1.2\n%TAG !e! tag:example.com,2026:\n---\n!e!thing x\n...\n---\n");
    assert.deepEqual(r.documents[0].version, [1, 2]);
    assert.deepEqual(r.documents[0].tags, { "!e!": "tag:example.com,2026:" });
    assert.equal(r.documents[0].ast.tag.full, "tag:example.com,2026:thing");
    assert.equal(r.documents[1].ast.kind, "null");
  });

  test("anchors do not carry across documents", () => {
    assert.throws(() => parse("a: &x 1\n---\nb: *x\n"), /not defined/);
  });
});

describe("block scalars", () => {
  const cases = [
    ["literal, clip", "v: |\n  a\n  b\n\n", "a\nb\n"],
    ["literal, strip", "v: |-\n  a\n  b\n\n", "a\nb"],
    ["literal, keep", "v: |+\n  a\n  b\n\n", "a\nb\n\n"],
    ["folded, clip", "v: >\n  a\n  b\n\n  c\n", "a b\nc\n"],
    ["folded, more-indented lines kept", "v: >\n  a\n    b\n  c\n", "a\n  b\nc\n"],
    ["indentation indicator", "v: |2\n    lead\n  x\n", "  lead\nx\n"],
    ["indicator and chomping, either order", "v: |-2\n   x\n", " x"],
    ["no line break at the end of the input", "v: |\n  last", "last\n"],
    ["empty", "v: |\nw: 1\n", ""],
    ["header comment", "v: | # note\n  x\n", "x\n"],
    ["top level, zero indentation", "--- |\nfoo\n# not a comment\n", "foo\n# not a comment\n"],
  ];
  for (const [name, text, value] of cases) {
    test(name, () => {
      const r = parse(text);
      const node = r.ast.kind === "object" ? r.ast.entries[0].value : r.ast;
      assert.equal(node.value, value);
    });
  }

  test("style, chomping and indentation are kept on the node", () => {
    const node = parse("v: >-\n    x\n").ast.entries[0].value;
    assert.deepEqual([node.style, node.chomping, node.blockIndent], ["folded", "strip", 4]);
  });
});

describe("tags", () => {
  test("standard tags set the type", () => {
    assert.deepStrictEqual(one('[!!str 12, !!int "7", !!float 1, !!bool "true", !!null "", ! 12]'), ["12", 7, 1, true, null, "12"]);
  });

  test("custom tags are kept, not acted on", () => {
    const { ast } = parse("a: !Ref name\nb: !Person {n: 1}\nc: !<tag:x.com,2026:y> z\n");
    assert.deepEqual(
      ast.entries.map((e) => [e.value.tag.name, e.value.tag.custom, e.value.kind]),
      [
        ["!Ref", true, "string"],
        ["!Person", true, "object"],
        ["!<tag:x.com,2026:y>", true, "string"],
      ],
    );
    assert.equal(ast.entries[0].value.tag.full, "!Ref");
  });

  test("tag position", () => {
    const tag = parse("a: !Ref x\n").ast.entries[0].value.tag;
    assert.deepEqual([tag.token.line, tag.token.column, tag.token.offset, tag.token.endOffset], [1, 4, 3, 7]);
  });
});

describe("depth and size", () => {
  test(`nesting to MAX_DEPTH (${MAX_DEPTH.toLocaleString("en-US")}) parses; one more is MAX_DEPTH`, () => {
    assert.equal(parse(makeDeep(MAX_DEPTH)).stats.depth, MAX_DEPTH);
    assert.throws(() => parse(makeDeep(MAX_DEPTH + 1)), (err) => err.code === "MAX_DEPTH");
  });

  test("deep block nesting does not use the call stack", () => {
    let text = "";
    for (let i = 0; i < 3000; i++) text += `${" ".repeat(i)}k:\n`;
    assert.equal(parse(text).stats.depth, 3000);
  });

  test("5 MB of YAML parses in under a second (best of 3)", () => {
    const text = makeLargeYaml(5 * 1024 * 1024, 42);
    const ms = bestTime(() => parse(text));
    assert.ok(ms < 1000, `took ${ms.toFixed(0)} ms`);
  });

  test("5 MB of JSON parses in under a second, linted too (best of 3)", () => {
    const text = makeLargeText(5 * 1024 * 1024, 42);
    const ms = bestTime(() => parse(text, { lint: new Linter() }));
    assert.ok(ms < 1000, `took ${ms.toFixed(0)} ms`);
  });
});
