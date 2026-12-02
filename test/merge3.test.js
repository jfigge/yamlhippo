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

// The line merge (disk/merge3.js). The fixtures are the same file in
// JsonHippo, YamlHippo and MarkHippo, as the module is: they must not drift.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { diffSequences, mergeLines, mergeSequences } from "../src/js/disk/merge3.js";

const FIXTURES = JSON.parse(readFileSync(new URL("./fixtures/merge3.json", import.meta.url), "utf8"));

/** A repeatable random source: a failure can be run again. */
function random(seed) {
  let x = seed;
  return (n) => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return Math.floor((x / 4294967296) * n);
  };
}

const apply = (a, b, hunks) => {
  const out = [];
  let at = 0;
  for (const h of hunks) {
    out.push(...a.slice(at, h.a0), ...b.slice(h.b0, h.b1));
    at = h.a1;
  }
  return [...out, ...a.slice(at)];
};

describe("diffSequences", () => {
  test("its changes turn one into the other", () => {
    const pick = random(1);
    const sequence = () => Array.from({ length: pick(9) }, () => "abc"[pick(3)]);
    for (let k = 0; k < 5000; k++) {
      const a = sequence();
      const b = sequence();
      assert.deepEqual(apply(a, b, diffSequences(a, b)), b, `${a} → ${b}`);
    }
  });

  test("gives up on two that are too far apart, rather than take for ever", () => {
    assert.equal(diffSequences([1, 2, 3, 4], [5, 6, 7, 8], 3), null);
    assert.deepEqual(mergeLines("a\nb\nc\n", "1\n2\n3\n", "4\n5\n6\n", { maxEdits: 2 }), {
      ok: false,
      conflicts: [{ message: "the two versions are too different to merge" }],
    });
  });
});

describe("mergeLines", () => {
  for (const f of FIXTURES) {
    for (const [adjacent, text, lines] of [
      [false, f.text, f.lines],
      [true, f.adjacent ?? f.text, f.adjacentLines],
    ]) {
      test(`${f.name}${adjacent ? " (neighbours may both change)" : ""}`, () => {
        const merged = mergeLines(f.base, f.mine, f.disk, { adjacent });
        if (text === undefined) assert.deepEqual(merged.conflicts.map((c) => c.lines), lines);
        else assert.deepEqual(merged, { ok: true, text });
      });
    }
  }

  test("a change on one side only is that side, whatever it is", () => {
    const pick = random(2);
    const text = () => Array.from({ length: pick(8) }, () => "abc"[pick(3)]).join("\n") + (pick(2) ? "\n" : "");
    for (let k = 0; k < 2000; k++) {
      const base = text();
      const other = text();
      for (const adjacent of [false, true]) {
        assert.equal(mergeLines(base, other, base, { adjacent }).text, other);
        assert.equal(mergeLines(base, base, other, { adjacent }).text, other);
      }
    }
  });

  test("which side is which does not change a merge that has no conflict", () => {
    const pick = random(3);
    const text = () => Array.from({ length: pick(8) }, () => "abc"[pick(3)]).join("\n");
    for (let k = 0; k < 3000; k++) {
      const [base, mine, disk] = [text(), text(), text()];
      for (const adjacent of [false, true]) {
        const one = mergeLines(base, mine, disk, { adjacent });
        const two = mergeLines(base, disk, mine, { adjacent });
        assert.equal(one.ok, two.ok, JSON.stringify([base, mine, disk]));
        if (one.ok) assert.equal(one.text, two.text);
      }
    }
  });
});

describe("mergeSequences", () => {
  test("its chunks cover all three versions, and say truly where each came from", () => {
    const pick = random(4);
    const sequence = () => Array.from({ length: pick(9) }, () => "abc"[pick(3)]);
    const same = (xs, r, ys, q) => assert.deepEqual(xs.slice(...r), ys.slice(...q));
    for (let k = 0; k < 5000; k++) {
      const [base, mine, disk] = [sequence(), sequence(), sequence()];
      const ends = [0, 0, 0];
      for (const chunk of mergeSequences(base, mine, disk, { adjacent: k % 2 === 0 })) {
        assert.deepEqual([chunk.base[0], chunk.mine[0], chunk.disk[0]], ends);
        ends.splice(0, 3, chunk.base[1], chunk.mine[1], chunk.disk[1]);
        if (chunk.from === "base" || chunk.from === "disk") same(base, chunk.base, mine, chunk.mine);
        if (chunk.from === "base" || chunk.from === "mine") same(base, chunk.base, disk, chunk.disk);
        if (chunk.from === "both") same(mine, chunk.mine, disk, chunk.disk);
      }
      assert.deepEqual(ends, [base.length, mine.length, disk.length]);
    }
  });
});
