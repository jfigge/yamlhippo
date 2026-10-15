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
 * helpers.js — shared by the test files (not itself a test: `make test` runs
 * test/*.test.js only).
 */

import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import YAML from "yaml";
import { YamlHippoError } from "../src/js/parser/errors.js";
import { numberValue } from "../src/js/parser/resolve.js";

export const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "fixtures");

/** [name, text] for every file in fixtures/<dir>. */
export function fixtures(dir) {
  return readdirSync(join(FIXTURES, dir))
    .sort()
    .map((name) => [name, readFileSync(join(FIXTURES, dir, name), "utf8")]);
}

/**
 * The key a JS object gets for a YAML key, the way the `yaml` package (the
 * test oracle) writes it: scalars through String() of their value, null as
 * "", collections in flow style.
 */
function jsKey(node) {
  switch (node.kind) {
    case "string":
      return node.value;
    case "number":
      return String(numberValue(node));
    case "boolean":
      return String(node.value);
    case "null":
      return "";
    case "alias":
      return jsKey(node.target);
    default:
      return YAML.stringify(toJS(node), { flow: true }).trim();
  }
}

/**
 * The plain JS value a tree stands for — aliases followed, numbers through
 * Number(), later duplicate keys winning, and __proto__ as an ordinary own
 * property — so it can be compared with the oracle's, or JSON.parse's.
 */
export function toJS(node) {
  switch (node.kind) {
    case "object": {
      const out = {};
      for (const { keyNode, key, value } of node.entries) {
        const k = keyNode ? jsKey(keyNode) : key;
        Object.defineProperty(out, k, { value: toJS(value), enumerable: true, writable: true, configurable: true });
      }
      return out;
    }
    case "array":
      return node.items.map(toJS);
    case "number":
      return numberValue(node);
    case "alias":
      return toJS(node.target);
    default:
      return node.value;
  }
}

/** What the `yaml` package makes of the same text: one JS value per document. */
export function oracle(text) {
  const docs = YAML.parseAllDocuments(text, { schema: "core", uniqueKeys: false, merge: false, strict: false, logLevel: "silent" });
  if (!Array.isArray(docs)) return [];
  for (const doc of docs) {
    if (doc.errors.length > 0) throw new Error(`oracle rejects it: ${doc.errors[0].message}`);
  }
  return docs.map((doc) => doc.toJS({ maxAliasCount: -1 }));
}

/** The tree with positions stripped: what must survive a format round trip. */
export function shape(node) {
  switch (node.kind) {
    case "object":
      return { object: node.entries.map((e) => [e.key, shape(e.value)]) };
    case "array":
      return { array: node.items.map(shape) };
    case "alias":
      return { alias: node.name };
    case "number":
      return { number: node.json ?? node.value };
    default:
      return { [node.kind]: node.value };
  }
}

/** Run fn, which must throw a YamlHippoError, and return the error. */
export function catchError(fn) {
  try {
    fn();
  } catch (err) {
    if (err instanceof YamlHippoError) return err;
    throw err;
  }
  throw new Error("expected a YamlHippoError, but nothing was thrown");
}

/** Best of `runs` timings, in ms — the least noisy figure for a budget check. */
export function bestTime(fn, runs = 3) {
  let best = Infinity;
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    fn();
    best = Math.min(best, performance.now() - t0);
  }
  return best;
}
