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

// theme.js, the classic <head> script: the saved theme, and ViewHippo's
// ?chrome= copied to <html data-viewhippo-chrome> before first paint
// (hippoherd's features/viewhippo-app-build-brief.md, "Host chrome").

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const SOURCE = readFileSync(new URL("../src/js/theme.js", import.meta.url), "utf8");

/** Run theme.js against a stand-in page; returns <html>'s dataset. */
function run({ search = "", saved = null } = {}) {
  const dataset = {};
  const window = {
    location: { search },
    localStorage: { getItem: (key) => (key === "yamlhippo.theme" ? saved : null) },
  };
  vm.runInNewContext(SOURCE, { window, document: { documentElement: { dataset } }, URLSearchParams });
  return dataset;
}

describe("host chrome", () => {
  test("on the web there is no parameter, and no attribute", () => {
    assert.deepEqual(run(), {});
    assert.deepEqual(run({ search: "?desktop=1.0.0" }), {});
  });

  test("ViewHippo's tabs and full are copied to the root element", () => {
    assert.equal(run({ search: "?desktop=0.1.0&host=viewhippo&chrome=tabs" }).viewhippoChrome, "tabs");
    assert.equal(run({ search: "?host=viewhippo&chrome=full" }).viewhippoChrome, "full");
  });

  test("anything else is ignored", () => {
    assert.equal(run({ search: "?chrome=none" }).viewhippoChrome, undefined);
    assert.equal(run({ search: "?chrome=" }).viewhippoChrome, undefined);
  });

  test("the saved theme still applies alongside it", () => {
    assert.deepEqual(run({ search: "?chrome=tabs", saved: "dark" }), { theme: "dark", viewhippoChrome: "tabs" });
  });
});
