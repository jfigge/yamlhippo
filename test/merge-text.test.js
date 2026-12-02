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

// Bringing a change on disk and unsaved changes together (disk/merge-text.js
// and disk/structural-merge.js).

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { mergeText } from "../src/js/disk/merge-text.js";

const BASE = `# settings
port: 8080
host: a   # where

tags:
  - x
  - y
db:
  user: sam
  pool: 5
`;
const edit = (text, ...pairs) =>
  pairs.reduce((t, [from, to]) => {
    assert.ok(t.includes(from), from);
    return t.replace(from, to);
  }, text);
const merge = (mine, disk, base = BASE) => mergeText(base, mine, disk);
const conflicts = (mine, disk, base = BASE) => {
  const merged = merge(mine, disk, base);
  assert.equal(merged.ok, false, merged.text);
  return merged.conflicts;
};

describe("changes that do not clash", () => {
  test("neighbouring entries, each changed on one side: comments, blank lines and order stay", () => {
    const merged = merge(edit(BASE, ["host: a", "host: B"]), edit(BASE, ["8080", "9090 # new"]));
    assert.deepEqual(merged, { ok: true, text: edit(BASE, ["host: a", "host: B"], ["8080", "9090 # new"]) });
  });

  test("a comment changed on disk, a value here", () => {
    const merged = merge(edit(BASE, ["pool: 5", "pool: 6"]), edit(BASE, ["# settings", "# the settings"]));
    assert.equal(merged.text, edit(BASE, ["pool: 5", "pool: 6"], ["# settings", "# the settings"]));
  });

  test("a whole block added on each side", () => {
    const merged = merge(edit(BASE, ["tags:", "more:\n  a: 1\ntags:"]), `${BASE}extra:\n  b: 2\n`);
    assert.equal(merged.text, `${edit(BASE, ["tags:", "more:\n  a: 1\ntags:"])}extra:\n  b: 2\n`);
  });

  test("each document of a stream merges on its own", () => {
    const base = "a: 1\nz: 1\n---\nb: 1\nz: 1\n";
    assert.equal(merge(edit(base, ["a: 1", "a: 2"]), edit(base, ["b: 1", "b: 2"]), base).text, "a: 2\nz: 1\n---\nb: 2\nz: 1\n");
  });
});

describe("changes that clash", () => {
  test("the same value, named by its path and line", () => {
    assert.deepEqual(conflicts(edit(BASE, ["8080", "1"]), edit(BASE, ["8080", "2"])), [
      { path: "$.port", lines: [2, 2], message: "changed both here and on disk" },
    ]);
  });

  test("in a stream, the document is named too", () => {
    const base = "a: 1\n---\nb: 1\n";
    assert.equal(conflicts(edit(base, ["b: 1", "b: 2"]), edit(base, ["b: 1", "b: 3"]), base)[0].path, "document 2, $.b");
  });

  test("a block moved deeper on one side, where the other added to it", () => {
    const base = "a:\n  x: 1\nb:\n  y: 1\n";
    const mine = "a:\n  x: 1\n  b:\n    y: 1\n";
    const disk = "a:\n  x: 1\nb:\n  y: 1\n  z: 2\n";
    assert.equal(merge(mine, disk, base).ok, false);
  });

  test("the same key added twice", () => {
    assert.match(conflicts(`new: 1\n${BASE}`, `${BASE}new: 1\n`)[0].message, /same part of the text/);
    assert.deepEqual(conflicts(`new: 1\n${BASE}`, `${BASE}new: 2\n`).map((c) => c.path), ["$.new"]);
  });

  test("keys are told apart by type, as YAML does: 1 is not \"1\"", () => {
    const base = "a: 0\nb: 0\nc: 0\n";
    const merged = merge(`1: x\n${base}`, `${base}"1": y\n`, base);
    assert.equal(merged.text, `1: x\n${base}"1": y\n`);
  });

  test("1 and 1.0 are different, as is a tag", () => {
    const base = "a: 1\nb: 1\n";
    assert.equal(merge("a: 1.0\nb: 1\n", "a: +1\nb: 1\n", base).ok, false);
    assert.equal(merge("a: !x 1\nb: 1\n", "a: !y 1\nb: 1\n", base).ok, false);
  });

  test("a %TAG directive changed on one side changes what the other's tags mean", () => {
    const base = "%TAG !e! tag:one,2000:\n---\na: !e!x 1\nb: 1\n";
    assert.equal(merge(edit(base, ["tag:one", "tag:two"]), edit(base, ["b: 1", "b: !e!y 1"]), base).ok, false);
  });

  test("a block scalar's lines are one value", () => {
    const base = "text: |\n  one\n  two\n  three\n";
    assert.equal(conflicts(edit(base, ["one", "ONE"]), edit(base, ["three", "THREE"]), base)[0].path, "$.text");
  });
});

describe("anchors and aliases", () => {
  const base = "base: &x\n  v: 1\nq: 1\none: *x\nend: 1\n";

  test("a change elsewhere merges", () => {
    assert.ok(merge(edit(base, ["v: 1", "v: 2"]), edit(base, ["end: 1", "end: 2"]), base).ok);
  });

  test("one side changes the anchor, the other uses it in a new place", () => {
    const [c] = conflicts(edit(base, ["v: 1", "v: 2"]), `${base}two: *x\n`, base);
    assert.equal(c.message, "one side changed the anchor &x, the other where *x is used");
    assert.match(conflicts(`${base}two: *x\n`, edit(base, ["v: 1", "v: 2"]), base)[0].message, /&x/);
  });

  test("a merge key counts as a use", () => {
    assert.equal(merge(edit(base, ["v: 1", "v: 2"]), `${base}two:\n  <<: *x\n`, base).ok, false);
  });

  test("an anchor defined twice is not second-guessed", () => {
    const twice = "a: &x 1\nb: *x\nc: &x 2\nd: *x\ne: 1\nf: 1\n";
    assert.match(conflicts(edit(twice, ["e: 1", "e: 2"]), edit(twice, ["f: 1", "f: 2"]), twice)[0].message, /more than once/);
  });

  test("a recursive alias does not loop for ever", () => {
    const loop = "a: &x\n  self: *x\n  v: 1\nb: 1\n";
    assert.ok(merge(edit(loop, ["v: 1", "v: 2"]), edit(loop, ["b: 1", "b: 2"]), loop).ok);
  });
});

describe("text that is not YAML", () => {
  test("on disk", () => {
    assert.match(conflicts(edit(BASE, ["8080", "1"]), "a: [1, 2\nb: 3\n")[0].message, /^the version on disk is not valid YAML/);
  });

  test("here", () => {
    assert.match(conflicts("a: [1\n", edit(BASE, ["8080", "1"]))[0].message, /^your version is not valid YAML/);
  });

  test("nothing but comments on disk", () => {
    assert.equal(merge(edit(BASE, ["8080", "1"]), "# gone\n").ok, false);
  });
});
