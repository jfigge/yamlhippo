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

/**
 * yaml-suite.test.js — the parser against the official YAML test suite
 * (github.com/yaml/yaml-test-suite, its data branch).
 *
 * Skipped unless YAML_TEST_SUITE names a checkout; `make suite` fetches one
 * into build/ and runs this. Each case is a directory with in.yaml and either
 * in.json (the documents it must produce) or a file named `error` (it must
 * not parse).
 *
 * Known gaps are listed below, each with why. YamlHippo is lenient in a few
 * places the spec is strict — a flow collection's continuation lines indented
 * no deeper than its key, a few tab placements — because real files do it,
 * every libyaml-based parser accepts it, and rejecting it would report an
 * error the user's tools do not.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { parse } from "../src/js/parser/parser.js";
import { toJS } from "./helpers.js";

const ROOT = process.env.YAML_TEST_SUITE;

// Accepted although the suite says they are errors (see the note above).
const LENIENT = new Set([
  "9C9N", // flow sequence lines not indented deeper than their key
  "VJP3/00", // flow mapping lines not indented deeper than their key
  "Y79Y/000", // a tab on an empty line in a block scalar's indentation
  "Y79Y/003", // a tab starting a flow collection's continuation line
  "S98Z", // a block scalar's leading empty line more indented than its first line
]);
// Parsed, but to a different value than in.json.
const KNOWN_DIFF = new Set([
  "JEF9/02", // a kept (|+) block scalar whose only content is a line of spaces at the end of input
]);

function cases(root) {
  const out = [];
  for (const id of readdirSync(root).sort()) {
    const dir = join(root, id);
    if (id === "name" || id === "tags" || !statSync(dir).isDirectory()) continue;
    if (existsSync(join(dir, "in.yaml"))) out.push([id, dir]);
    else for (const sub of readdirSync(dir).sort()) if (existsSync(join(dir, sub, "in.yaml"))) out.push([`${id}/${sub}`, join(dir, sub)]);
  }
  return out;
}

/** in.json may hold several JSON values, one per document, back to back. */
function jsonStream(text) {
  const values = [];
  let rest = text.trim();
  while (rest !== "") {
    let end = rest.length;
    for (;;) {
      try {
        values.push(JSON.parse(rest.slice(0, end)));
        break;
      } catch {
        end = rest.lastIndexOf("\n", end - 1);
        if (end <= 0) throw new Error("unreadable in.json");
      }
    }
    rest = rest.slice(end).trim();
  }
  return values;
}

test("the YAML test suite", { skip: ROOT ? false : "set YAML_TEST_SUITE (make suite)" }, async (t) => {
  for (const [id, dir] of cases(ROOT)) {
    const text = readFileSync(join(dir, "in.yaml"), "utf8");
    const title = existsSync(join(dir, "===")) ? readFileSync(join(dir, "==="), "utf8").trim() : "";
    await t.test(`${id} ${title}`, () => {
      if (existsSync(join(dir, "error"))) {
        if (LENIENT.has(id)) return;
        assert.throws(() => parse(text));
        return;
      }
      let result;
      try {
        result = parse(text);
      } catch (err) {
        if (err.code === "EMPTY_INPUT") return; // a stream of no documents
        throw err;
      }
      if (!existsSync(join(dir, "in.json")) || KNOWN_DIFF.has(id)) return;
      const want = jsonStream(readFileSync(join(dir, "in.json"), "utf8"));
      const got = JSON.parse(JSON.stringify(result.documents.map((d) => toJS(d.ast))));
      assert.deepStrictEqual(got, want);
    });
  }
});
