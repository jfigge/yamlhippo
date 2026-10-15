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
import { inferTypes, typeOf } from "../src/js/catalogue/infer-types.js";
import { PALETTE_SIZE, assignTagColors, customTags, preferredColor } from "../src/js/tag-colors.js";
import { searchAst } from "../src/js/tree-search.js";

const PEOPLE = `
people:
  - !Person {name: Ada, age: 36, email: ada@example.com}
  - !Person {name: Grace, age: forty}
  - !Person
    name: Alan
    age: 41
    address: !Address {city: London}
refs: [!Ref a, !Ref b, !Ref 3]
---
extra: !Person {name: Edsger, age: ~}
`;

describe("inferTypes", () => {
  const types = inferTypes(parse(PEOPLE).documents);
  const person = types.find((t) => t.name === "!Person");

  test("every custom tag, in order of first appearance, across all documents", () => {
    assert.deepEqual(
      types.map((t) => [t.name, t.count]),
      [
        ["!Person", 4],
        ["!Address", 1],
        ["!Ref", 3],
      ],
    );
  });

  test("fields: always vs optional, and their types", () => {
    assert.deepEqual(
      person.fields.map((f) => [f.key, f.always, f.present]),
      [
        ["name", true, 4],
        ["age", true, 4],
        ["email", false, 1],
        ["address", false, 1],
      ],
    );
    assert.deepEqual(person.fields.find((f) => f.key === "address").types, [{ type: "!Address", count: 1 }]);
  });

  test("a field that is a number in some uses and a string in others is flagged, with the odd ones out", () => {
    const age = person.fields.find((f) => f.key === "age");
    assert.equal(age.inconsistent, true);
    assert.equal(age.nullable, true);
    assert.deepEqual(
      age.odd.map((o) => [o.type, o.node.start.line]),
      [["string", 4]],
    );
    assert.equal(person.inconsistent, true);
    assert.equal(person.fields.find((f) => f.key === "name").inconsistent, false);
  });

  test("scalar-tagged types list their value types and examples", () => {
    const ref = types.find((t) => t.name === "!Ref");
    assert.deepEqual(ref.kinds, [{ kind: "scalar", count: 3 }]);
    assert.deepEqual(ref.values.examples, ["a", "b", "3"]);
    assert.equal(ref.values.inconsistent, true);
  });

  test("a tag on different kinds of node is flagged", () => {
    const [t] = inferTypes(parse("a: !T {x: 1}\nb: !T scalar\n").documents);
    assert.equal(t.inconsistent, true);
    assert.deepEqual(t.kinds.map((k) => k.kind).sort(), ["mapping", "scalar"]);
  });

  test("integers and other numbers are one type for consistency", () => {
    const [t] = inferTypes(parse("- !P {v: 1}\n- !P {v: 1.5}\n").documents);
    assert.equal(t.fields[0].inconsistent, false);
  });

  test("typeOf", () => {
    const ast = parse("[1, 1.5, s, true, ~, {a: 1}, [], !X y, &a z, *a]").ast;
    assert.deepEqual(ast.items.map(typeOf), ["integer", "number", "string", "boolean", "null", "mapping", "list", "!X", "string", "string"]);
  });

  test("only tagged nodes: untagged documents have no types", () => {
    assert.deepEqual(inferTypes(parse("a: {b: 1}\n").documents), []);
  });
});

describe("tag colours", () => {
  test("the same name always prefers the same colour", () => {
    assert.equal(preferredColor("!Ref"), preferredColor("!Ref"));
    assert.ok(preferredColor("!Ref") < PALETTE_SIZE);
  });

  test("names that collide in one document are moved apart", () => {
    const names = Array.from({ length: PALETTE_SIZE }, (_, i) => `!T${i}`);
    const colors = assignTagColors(names);
    assert.equal(new Set(colors.values()).size, PALETTE_SIZE);
  });

  test("customTags: counts, keys included, and the colours", () => {
    const tags = customTags(parse(PEOPLE).documents);
    assert.deepEqual(
      tags.map((t) => [t.name, t.count]),
      [
        ["!Person", 4],
        ["!Address", 1],
        ["!Ref", 3],
      ],
    );
    assert.equal(new Set(tags.map((t) => t.color)).size, 3);
  });
});

describe("filtering the tree by tag", () => {
  test("a query naming a tag matches every node with it", () => {
    const r = searchAst(parse(PEOPLE).ast, "!Person");
    assert.equal(r.mode, "tag");
    assert.equal(r.matches.length, 3);
    assert.deepEqual(
      r.matches.map((m) => m.segments),
      [
        ["people", 0],
        ["people", 1],
        ["people", 2],
      ],
    );
  });

  test("standard tags too; and a !-query in regex mode is just a regex", () => {
    assert.equal(searchAst(parse("a: !!str 1\nb: 2\n").ast, "!!str").matches.length, 1);
    assert.equal(searchAst(parse("a: '!x'\n").ast, "!x", { regex: true }).mode, "regex");
  });
});
