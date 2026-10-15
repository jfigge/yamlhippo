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

import { test } from "node:test";
import assert from "node:assert/strict";
import { Scanner, TokenType as T } from "../src/js/parser/scanner.js";

/** Every token up to the end: [type, value?, line, column]. */
function tokens(text) {
  const sc = new Scanner(text);
  const out = [];
  for (;;) {
    const t = sc.next();
    const row = [t.type];
    if (t.value !== undefined) row.push(t.value);
    row.push(t.start.line, t.start.column);
    out.push(row);
    if (t.type === T.STREAM_END) return out;
  }
}

test("a block mapping: the indentation stack opens and closes blocks", () => {
  assert.deepEqual(tokens("a:\n  b: 1\nc: 2\n"), [
    ["BLOCK_MAPPING_START", 1, 1],
    ["KEY", 1, 1],
    ["SCALAR", "a", 1, 1],
    ["VALUE", 1, 2],
    ["BLOCK_MAPPING_START", 2, 3],
    ["KEY", 2, 3],
    ["SCALAR", "b", 2, 3],
    ["VALUE", 2, 4],
    ["SCALAR", "1", 2, 6],
    ["BLOCK_END", 3, 1],
    ["KEY", 3, 1],
    ["SCALAR", "c", 3, 1],
    ["VALUE", 3, 2],
    ["SCALAR", "2", 3, 4],
    ["BLOCK_END", 4, 1],
    ["STREAM_END", 4, 1],
  ]);
});

test("a dedent closes every block deeper than it, one BLOCK_END each", () => {
  const types = tokens("a:\n  b:\n    c: 1\nd: 2\n").map((t) => t[0]);
  const at = types.indexOf("BLOCK_END");
  assert.deepEqual(types.slice(at, at + 3), ["BLOCK_END", "BLOCK_END", "KEY"]);
});

test("block sequences, indented and not", () => {
  assert.deepEqual(
    tokens("- a\n- b\n").map((t) => t[0]),
    ["BLOCK_SEQUENCE_START", "BLOCK_ENTRY", "SCALAR", "BLOCK_ENTRY", "SCALAR", "BLOCK_END", "STREAM_END"],
  );
  // A list at its key's own indentation opens no block of its own.
  assert.deepEqual(
    tokens("k:\n- a\n").map((t) => t[0]),
    ["BLOCK_MAPPING_START", "KEY", "SCALAR", "VALUE", "BLOCK_ENTRY", "SCALAR", "BLOCK_END", "STREAM_END"],
  );
});

test("flow collections, and JSON's adjacent ':'", () => {
  assert.deepEqual(
    tokens('{"a":[1,2]}').map((t) => t[0]),
    ["FLOW_MAPPING_START", "KEY", "SCALAR", "VALUE", "FLOW_SEQUENCE_START", "SCALAR", "FLOW_ENTRY", "SCALAR", "FLOW_SEQUENCE_END", "FLOW_MAPPING_END", "STREAM_END"],
  );
});

test("scalar styles and values", () => {
  const sc = new Scanner("- plain text\n- 'it''s'\n- \"tab\\there\"\n- |\n  lit\n- >-\n  fold\n  ed\n");
  const scalars = [];
  for (let t = sc.next(); t.type !== T.STREAM_END; t = sc.next()) if (t.type === T.SCALAR) scalars.push([t.style, t.value]);
  assert.deepEqual(scalars, [
    ["plain", "plain text"],
    ["single", "it's"],
    ["double", "tab\there"],
    ["literal", "lit\n"],
    ["folded", "fold ed"],
  ]);
});

test("anchors, aliases and tags", () => {
  const sc = new Scanner("- &a !!str x\n- *a\n- !Ref y\n- !e!z w\n- !<tag:x,2026:y> v\n");
  const props = [];
  for (let t = sc.next(); t.type !== T.STREAM_END; t = sc.next()) {
    if (t.type === T.ANCHOR || t.type === T.ALIAS) props.push([t.type, t.value]);
    if (t.type === T.TAG) props.push([t.type, t.handle, t.suffix]);
  }
  assert.deepEqual(props, [
    ["ANCHOR", "a"],
    ["TAG", "!!", "str"],
    ["ALIAS", "a"],
    ["TAG", "!", "Ref"],
    ["TAG", "!e!", "z"],
    ["TAG", null, "tag:x,2026:y"],
  ]);
});

test("document markers and directives", () => {
  assert.deepEqual(
    tokens("%YAML 1.2\n---\na\n...\n").map((t) => t[0]),
    ["DIRECTIVE", "DOC_START", "SCALAR", "DOC_END", "STREAM_END"],
  );
});

test("columns count UTF-16 units; CR, LF and CRLF each end a line", () => {
  const t = tokens("é: 😀\r\nb: x\rc: y\n");
  assert.deepEqual(t[4], ["SCALAR", "😀", 1, 4]);
  assert.deepEqual(t.find((r) => r[1] === "b").slice(2), [2, 1]);
  assert.deepEqual(t.find((r) => r[1] === "c").slice(2), [3, 1]);
});

test("comments are collected and are never tokens", () => {
  const sc = new Scanner("a: 1 # one\n# two\n");
  while (sc.next().type !== T.STREAM_END);
  assert.deepEqual(
    sc.comments.map((c) => [c.text, c.ownLine]),
    [
      [" one", false],
      [" two", true],
    ],
  );
});

test("tabs: fine as separation and in flow, an error as block indentation", () => {
  assert.doesNotThrow(() => tokens("a:\tb\n"));
  assert.doesNotThrow(() => tokens("[\n\t1\n]\n"));
  assert.throws(() => tokens("a:\n\tb: 1\n"), (err) => err.code === "TAB_INDENT" && err.line === 2 && err.column === 1);
});
