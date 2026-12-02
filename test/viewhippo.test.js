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
import { FORMATS, createHippoViewer, exportText, diskHost, installHippoViewer, textChanged } from "../src/js/viewhippo.js";

describe("exportAs", () => {
  test('"yaml": block-style YAML, so JSON loaded here comes out as YAML', () => {
    assert.deepEqual(exportText('{"name": "web", "ports": [80, 443], "env": {"MODE": "prod"}}', "yaml"), {
      text: "name: web\nports:\n  - 80\n  - 443\nenv:\n  MODE: prod\n",
      dropped: [],
    });
  });

  test('"yaml" keeps what YAML has: comments, tags, anchors, aliases, every document', () => {
    const { text, dropped } = exportText("# c\na: &x !T [1]\nb: *x\nq: 'keep: quoted'\n---\nc: 2\n", "yaml", { indent: 4 });
    assert.equal(text, "# c\n---\na: !T &x\n    - 1\nb: *x\nq: 'keep: quoted'\n---\nc: 2\n");
    assert.deepEqual(dropped, []);
  });

  test('"json": exact numbers, and nothing to report for plain data', () => {
    assert.deepEqual(exportText("a: 0x1F\nb: [x, 12345678901234567890]\n", "json"), {
      text: '{\n  "a": 31,\n  "b": [\n    "x",\n    12345678901234567890\n  ]\n}\n',
      dropped: [],
    });
  });

  test('"json" reports every kind of loss, with where it is', () => {
    const yaml = ["# settings", "base: &b {x: 1}", "use: *b", "ref: !Ref thing", "1: one", "n: .inf", "---", "second: doc", ""].join("\n");
    const { text, dropped } = exportText(yaml, "json");
    assert.equal(text, '{\n  "base": {\n    "x": 1\n  },\n  "use": {\n    "x": 1\n  },\n  "ref": "thing",\n  "1": "one",\n  "n": null\n}\n');
    assert.deepEqual(dropped, [
      { what: "A comment was dropped", where: "line 1" },
      { what: "An anchor was dropped (&b)", where: "line 2" },
      { what: "An alias was copied out in full (*b)", where: "line 3" },
      { what: "A tag was dropped (!Ref)", where: "line 4" },
      { what: "A key that is not a string was turned into a string (1)", where: "line 5" },
      { what: ".inf has no JSON form and became null", where: "line 6" },
      { what: "Only document 1 of 2 was converted", where: "line 7" },
    ]);
  });

  test("text that does not parse throws an Error the user can act on", () => {
    assert.throws(() => exportText("a:\n  b: 1\n   c: 2\n", "json"), { message: "Line 3, col 1: indented 3 spaces but siblings use 2 (in $.a)" });
  });

  test("a format it does not write is refused", () => {
    assert.throws(() => exportText("a: 1", "markdown"), /can't export markdown/);
  });
});

describe("window.hippoViewer", () => {
  const fakeApp = () => {
    const app = { text: "", indent: 2, theme: "system", loads: [], abouts: 0 };
    app.load = async (text, name) => {
      app.loads.push(name);
      app.text = text;
    };
    app.setTheme = (t) => (app.theme = t);
    app.showAbout = () => app.abouts++;
    return app;
  };

  test("formats, as the brief's table has them", () => {
    assert.deepEqual(createHippoViewer(fakeApp()).formats, { reads: ["yaml", "json"], writes: ["yaml", "json"] });
    assert.deepEqual(FORMATS, { reads: ["yaml", "json"], writes: ["yaml", "json"] });
  });

  test("load then getText round-trips; exportAs uses the app's indent", async () => {
    const app = fakeApp();
    const viewer = createHippoViewer(app);
    await viewer.load("a:\n  b: 1\n", { name: "x.yaml" });
    assert.equal(viewer.getText(), "a:\n  b: 1\n");
    assert.deepEqual(app.loads, ["x.yaml"]);
    app.indent = 4;
    assert.equal(viewer.exportAs("yaml").text, "a:\n    b: 1\n");
  });

  test("setTheme drives the app's theme, and refuses an unknown one", () => {
    const app = fakeApp();
    const viewer = createHippoViewer(app);
    viewer.setTheme("dark");
    assert.equal(app.theme, "dark");
    assert.throws(() => viewer.setTheme("purple"), /Unknown theme/);
  });

  test("showAbout opens the app's About, and returns nothing to clone", () => {
    const app = fakeApp();
    assert.equal(createHippoViewer(app).showAbout(), undefined);
    assert.equal(app.abouts, 1);
  });

  test("installed on the target, then hippoviewer-ready", () => {
    const target = new EventTarget();
    let ready = false;
    target.addEventListener("hippoviewer-ready", () => {
      ready = typeof target.hippoViewer?.load === "function";
    });
    installHippoViewer(fakeApp(), target);
    assert.equal(ready, true);
  });

  test("what it returns is plain data the host can clone", async () => {
    const viewer = createHippoViewer(fakeApp());
    await viewer.load("a: &x [1]\nb: *x\n");
    const out = viewer.exportAs("json");
    assert.deepEqual(structuredClone(out), out);
  });
});

describe("textChanged", () => {
  test("tells ViewHippo's bridge, when there is one", () => {
    let calls = 0;
    textChanged({ changed: () => calls++ });
    textChanged({ changed: () => calls++ });
    assert.equal(calls, 2);
  });

  test("does nothing without one: a browser tab, or an older ViewHippo", () => {
    assert.doesNotThrow(() => textChanged(undefined));
    assert.doesNotThrow(() => textChanged({}));
    assert.doesNotThrow(() => textChanged());
  });
});

describe("the file changing on disk", () => {
  test("is passed to the App's disk state, and its answers back", () => {
    const calls = [];
    const app = {};
    app.disk = {
      diskChanged: (m) => calls.push(["changed", m]),
      checkMerge: (m) => (calls.push(["check", m]), { ok: true, conflicts: [] }),
      applyMerge: (m) => (calls.push(["apply", m]), { ok: false }),
    };
    const viewer = createHippoViewer(app);
    assert.equal(viewer.diskChanged({ rev: 1 }), undefined);
    assert.deepEqual(viewer.checkMerge({ rev: 2 }), { ok: true, conflicts: [] });
    assert.deepEqual(viewer.applyMerge({ rev: 3 }), { ok: false });
    assert.deepEqual(calls, [["changed", { rev: 1 }], ["check", { rev: 2 }], ["apply", { rev: 3 }]]);
  });

  test("how it was settled, and asking for another look, go to ViewHippo's bridge", () => {
    const told = [];
    const host = diskHost({ diskResolved: (...a) => told.push(a), checkDisk: () => told.push("check") });
    assert.equal(host.canCheck, true);
    host.diskResolved(4, "merge");
    host.checkDisk();
    assert.deepEqual(told, [[4, "merge"], "check"]);
  });

  test("without the bridge there is no Sync, and nothing to tell", () => {
    for (const bridge of [undefined, {}]) {
      const host = diskHost(bridge);
      assert.equal(host.canCheck, false);
      assert.doesNotThrow(() => host.diskResolved(1, "reload"));
      assert.doesNotThrow(() => host.checkDisk());
    }
  });
});

test("the host's Find commands go to the app; any other is refused", () => {
  const got = [];
  const api = createHippoViewer({ findCommand: (name) => got.push(name) });
  for (const name of ["find", "next", "previous", "replace"]) api.find(name);
  assert.deepEqual(got, ["find", "next", "previous", "replace"]);
  assert.throws(() => api.find("all"), /Unknown find command/);
});
