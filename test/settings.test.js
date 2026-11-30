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
import { Settings } from "../src/js/settings.js";

/** A Storage stand-in: just getItem and setItem over a Map. */
function memoryStorage() {
  const map = new Map();
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), map };
}

describe("the tab to open on", () => {
  test("Text until another is chosen", () => {
    assert.equal(new Settings(memoryStorage()).tab, "text");
  });

  test("Tree, Text, Types and Schema are remembered", () => {
    const storage = memoryStorage();
    for (const tab of ["tree", "types", "schema", "text"]) {
      new Settings(storage).tab = tab;
      assert.equal(new Settings(storage).tab, tab);
    }
  });

  test("Diff is not: the last other tab stays", () => {
    const storage = memoryStorage();
    const settings = new Settings(storage);
    settings.tab = "schema";
    settings.tab = "diff";
    assert.equal(new Settings(storage).tab, "schema");
  });

  test("a stored value that is not a tab reads as Text", () => {
    const storage = memoryStorage();
    storage.setItem("yamlhippo.tab", "bogus");
    assert.equal(new Settings(storage).tab, "text");
  });
});

describe("the schema's format", () => {
  test("JSON by default, YAML when chosen, anything else ignored", () => {
    const storage = memoryStorage();
    const settings = new Settings(storage);
    assert.equal(settings.schemaFormat, "json");
    settings.schemaFormat = "yaml";
    assert.equal(new Settings(storage).schemaFormat, "yaml");
    settings.schemaFormat = "toml";
    assert.equal(new Settings(storage).schemaFormat, "yaml");
  });

  test("blocked storage: the defaults, and no throw", () => {
    const blocked = {
      getItem() {
        throw new Error("blocked");
      },
      setItem() {
        throw new Error("blocked");
      },
    };
    const settings = new Settings(blocked);
    settings.tab = "tree";
    assert.equal(settings.tab, "text");
    assert.equal(settings.schemaFormat, "json");
  });
});
