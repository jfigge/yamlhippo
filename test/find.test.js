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

// Find and Replace: what the options mean (find/search.js), and its keys
// (find-bar.js).

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { compileQuery, escapeRegex, findMatches, firstFrom, matchAt, replaceEvery, replacementAt, step } from "../src/js/find/search.js";
import { findKey } from "../src/js/find-bar.js";

const find = (text, query, options) => findMatches(text, compileQuery(query, options).re).matches.map(([a, b]) => text.slice(a, b));
const replace = (text, query, template, options = {}) => replaceEvery(text, compileQuery(query, options).re, template, options);

describe("finding", () => {
  test("literal text, in any case unless asked", () => {
    assert.deepEqual(find("Port port PORT", "port"), ["Port", "port", "PORT"]);
    assert.deepEqual(find("Port port PORT", "port", { caseSensitive: true }), ["port"]);
    assert.deepEqual(find("ÉTÉ été", "été"), ["ÉTÉ", "été"]);
  });

  test("literal means literal, whatever the characters", () => {
    const all = "\\^$.*+?()[]{}|/-\"'`~!@#%&=,<>:; _aZ09é😀";
    for (const ch of [...all, all]) assert.deepEqual(find(`x${ch}y`, ch, { caseSensitive: true }), [ch], ch);
    for (const ch of [...all, all]) assert.deepEqual(find(`x${ch}y`, escapeRegex(ch), { caseSensitive: true, regex: true }), [ch], ch);
  });

  test("no query is nothing to find; an unfinished pattern says why", () => {
    assert.equal(compileQuery("", { regex: true }), null);
    const { error } = compileQuery("a(", { regex: true });
    assert.ok(error && !error.startsWith("Invalid regular expression"), error);
    assert.ok(compileQuery("a/(", { regex: true }).error);
  });

  test("patterns: lines, groups, whole characters, and escapes people write", () => {
    assert.deepEqual(find("a1\nb2\n", "^\\w", { regex: true }), ["a", "b"]);
    assert.deepEqual(find("a1\nb2", "\\d$", { regex: true }), ["1", "2"]);
    assert.deepEqual(find("😀", ".", { regex: true }), ["😀"]);
    assert.deepEqual(find('say "hi"', '\\"', { regex: true }), ['"', '"']);
    assert.deepEqual(find("a\nb", "a\\nb", { regex: true }), ["a\nb"]);
  });

  test("a match of nothing is found once in each place, and ends", () => {
    const re = compileQuery("^", { regex: true }).re;
    assert.deepEqual(findMatches("a\n\n😀", re).matches, [[0, 0], [2, 2], [3, 3]]);
    assert.deepEqual(findMatches("😀b", compileQuery("x*", { regex: true }).re).matches, [[0, 0], [2, 2], [3, 3]]);
  });

  test("no more than the limit, saying there are more", () => {
    const re = compileQuery("a").re;
    assert.deepEqual(findMatches("aaa", re, 2), { matches: [[0, 1], [1, 2]], more: true });
    assert.equal(findMatches("aa", re, 2).more, false);
  });
});

describe("going from match to match", () => {
  const matches = [[2, 4], [6, 8], [10, 12]];
  test("next and previous, from a match, between matches, and round the ends", () => {
    assert.equal(step(matches, [2, 4], 1), 1);
    assert.equal(step(matches, [10, 12], 1), 0);
    assert.equal(step(matches, [2, 4], -1), 2);
    assert.equal(step(matches, [5, 5], 1), 1);
    assert.equal(step(matches, [5, 5], -1), 0);
    assert.equal(step(matches, [20, 20], 1), 0);
    assert.equal(step(matches, [20, 20], -1), 2);
    assert.equal(step(matches, [0, 0], -1), 2);
    assert.equal(step([], [0, 0], 1), -1);
  });

  test("the match a selection is", () => {
    assert.equal(matchAt(matches, [6, 8]), 1);
    assert.equal(matchAt(matches, [6, 7]), -1);
    assert.equal(firstFrom(matches, 13), -1);
  });
});

describe("replacing", () => {
  test("literally, a template is what it says", () => {
    assert.equal(replace("a.b.c", ".", "$1\\n").text, "a$1\\nb$1\\nc");
  });

  test("with a pattern: groups, names, the match, a dollar, line breaks", () => {
    const options = { regex: true };
    assert.equal(replace("k=v", "(\\w)=(\\w)", "$2=$1", options).text, "v=k");
    assert.equal(replace("k=v", "(?<a>\\w)=(?<b>\\w)", "$<b>:$<a>", options).text, "v:k");
    assert.equal(replace("ab", "b", "[$&]$$\\t\\n\\\\", options).text, "a[b]$\t\n\\");
    assert.equal(replace("ab", "(a)b", "$12", options).text, "a2");
    assert.equal(replace("ab", "ab", "$1", options).text, "$1");
    assert.equal(replace("b", "(a)?b", "<$1>", options).text, "<>");
  });

  test("a pattern that looks around still matches when replaced one at a time", () => {
    const { re } = compileQuery("(?<=a)b", { regex: true });
    assert.equal(replacementAt("ab b", re, [1, 2], "c", { regex: true }), "c");
    assert.equal(replacementAt("ab b", re, [3, 4], "c", { regex: true }), null);
  });

  test("all of them, as one change from the first to the last", () => {
    const change = replace("one a two a three", "a", "bb");
    assert.deepEqual(change, { count: 2, from: 4, to: 11, insert: "bb two bb", text: "one bb two bb three" });
    assert.deepEqual(replace("xyz", "a", "b"), { count: 0, from: 0, to: 0, insert: "", text: "xyz" });
    assert.equal(replace("a\nb", "^", "  ", { regex: true }).text, "  a\n  b");
    assert.equal(replace("a".repeat(30000), "a", "").count, 30000);
  });

  test("all of them agrees with the language's own replace", () => {
    let seed = 3;
    const pick = (n) => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % n;
    for (let k = 0; k < 2000; k++) {
      const text = Array.from({ length: pick(12) }, () => ["a", "b", "\n", "😀"][pick(4)]).join("");
      for (const query of ["a", "a*", "^", "$", "(a)(b)?", "[^a]"]) {
        const { re } = compileQuery(query, { regex: true });
        assert.equal(replace(text, query, "<$1$&>", { regex: true }).text, text.replace(re, query.includes("(") ? "<$1$&>" : (m) => `<$1${m}>`), `${query} in ${text}`);
      }
    }
  });
});

describe("keys, in a browser", () => {
  const key = (code, mods = "", options = {}) =>
    findKey({ key: code, code, ctrlKey: mods.includes("c"), metaKey: mods.includes("m"), altKey: mods.includes("a"), shiftKey: mods.includes("s") }, options);

  test("on a Mac", () => {
    const mac = { mac: true };
    assert.equal(key("KeyF", "m", mac), "find");
    assert.equal(key("KeyF", "ma", mac), "replace");
    assert.equal(key("KeyG", "m", mac), "next");
    assert.equal(key("KeyG", "ms", mac), "previous");
    assert.equal(key("KeyF", "c", mac), null);
    assert.equal(key("KeyH", "m", mac), null);
  });

  test("elsewhere", () => {
    assert.equal(key("KeyF", "c"), "find");
    assert.equal(key("KeyH", "c"), "replace");
    assert.equal(key("F3"), "next");
    assert.equal(key("F3", "s"), "previous");
    assert.equal(key("KeyG", "c"), "next");
    assert.equal(key("KeyF", "m"), null);
    assert.equal(key("KeyF", "ca"), null);
    assert.equal(key("KeyF", "cs"), null);
  });

  test("pressed again in the bar, Find is the browser's", () => {
    assert.equal(key("KeyF", "c", { inBar: true }), null);
    assert.equal(key("KeyG", "c", { inBar: true }), "next");
  });
});
