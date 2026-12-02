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

// What the banner offers when the open file changes on disk, and what each
// choice does (disk/disk-state.js). The same test in JsonHippo, YamlHippo and
// MarkHippo: the module is the same.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { DiskState, describeConflict } from "../src/js/disk/disk-state.js";
import { mergeLines } from "../src/js/disk/merge3.js";
import { lineMap, offsetMap } from "../src/js/disk/keep-place.js";

/** A page holding `text`, opened as `base`, and a host that records what it is told. */
function setup(text, base = text) {
  const app = {
    text,
    view: null,
    sync: false,
    compared: [],
    replace(t) {
      this.text = t;
    },
    merge: (b, m, d) => mergeLines(b, m, d, { adjacent: true }),
    show(view) {
      this.view = view;
    },
    canSync(on) {
      this.sync = on;
    },
    compare(disk) {
      this.compared.push(disk);
    },
    compareChanged(disk) {
      this.compared.push(`again: ${disk}`);
    },
    compareEnded() {
      this.compared.push("ended");
    },
  };
  const told = [];
  const host = {
    diskResolved: (rev, how) => told.push([rev, how]),
    checkDisk: () => told.push("check"),
  };
  const state = new DiskState(app, host);
  const changed = (rev, disk, more = {}) => state.diskChanged({ rev, kind: "changed", base, text: disk, ...more });
  const offered = () => app.view?.actions.map((a) => a.id) ?? null;
  return { app, state, told, changed, offered };
}

const BASE = "a\nb\nc\n";

describe("with no unsaved changes", () => {
  test("Reload and Ignore are offered, and nothing changes by itself", () => {
    const { app, told, changed, offered } = setup(BASE);
    changed(1, "a\nB\nc\n");
    assert.deepEqual(offered(), ["reload", "ignore"]);
    assert.equal(app.text, BASE);
    assert.deepEqual(told, []);
  });

  test("Reload takes the version on disk, and can be undone", () => {
    const { app, state, told, changed, offered } = setup(BASE);
    changed(1, "disk\n");
    state.act("reload");
    assert.equal(app.text, "disk\n");
    assert.deepEqual(told, [[1, "reload"]]);
    assert.deepEqual(offered(), ["undo", "dismiss"]);
    state.act("undo");
    assert.equal(app.text, BASE);
    assert.deepEqual(told, [[1, "reload"], [1, "undo"]]);
    assert.equal(app.view, null);
  });

  test("typing after Reload takes Undo away: it would throw the typing away", () => {
    const { app, state, told, changed } = setup(BASE);
    changed(1, "disk\n");
    state.act("reload");
    app.text = "disk, edited\n";
    state.edited();
    assert.equal(app.view, null);
    state.act("undo");
    assert.equal(app.text, "disk, edited\n");
    assert.deepEqual(told, [[1, "reload"]]);
  });

  test("typing before the click turns Reload into the question about unsaved changes", () => {
    const { app, state, told, changed, offered } = setup(BASE);
    changed(1, "a\nb\nC\n");
    app.text = "A\nb\nc\n"; // not yet noticed
    state.act("reload");
    assert.equal(app.text, "A\nb\nc\n");
    assert.deepEqual(offered(), ["merge", "disk", "mine"]);
    assert.deepEqual(told, []);
  });

  test("a read-only document is only ever reloaded", () => {
    const { changed, offered } = setup(BASE);
    changed(1, "disk\n", { readOnly: true });
    assert.deepEqual(offered(), ["reload", "ignore"]);
  });
});

describe("Ignore and Sync", () => {
  test("Ignore hides the banner and enables Sync, which asks the host to look again", () => {
    const { app, state, told, changed, offered } = setup(BASE);
    changed(1, "disk\n");
    assert.equal(app.sync, false);
    state.act("ignore");
    assert.equal(app.view, null);
    assert.equal(app.sync, true);
    state.act("sync");
    assert.deepEqual(told, [[1, "ignore"], "check"]);
    // The host looks, and says what it finds.
    changed(2, "disk\n");
    assert.deepEqual(offered(), ["reload", "ignore"]);
    assert.equal(app.sync, false);
  });

  test("typing while ignored does not bring the banner back; Sync then offers Merge", () => {
    const { app, state, changed, offered } = setup(BASE);
    changed(1, "a\nb\nC\n");
    state.act("ignore");
    app.text = "A\nb\nc\n";
    state.edited();
    assert.equal(app.view, null);
    assert.equal(app.sync, true);
    changed(2, "a\nb\nC\n");
    assert.deepEqual(offered(), ["merge", "disk", "mine"]);
  });

  test("another change on disk after Ignore is not ignored", () => {
    const { app, state, changed, offered } = setup(BASE);
    changed(1, "disk\n");
    state.act("ignore");
    changed(2, "disk again\n");
    assert.deepEqual(offered(), ["reload", "ignore"]);
    assert.equal(app.sync, false);
  });

  test("the disk going back to what was opened clears it all", () => {
    const { app, state, changed } = setup(BASE);
    changed(1, "disk\n");
    state.act("ignore");
    state.diskChanged({ rev: 2, kind: "clear" });
    assert.equal(app.sync, false);
    assert.equal(app.view, null);
  });

  test("a page loaded again is told what had been ignored: Sync, and no banner", () => {
    const { app, changed } = setup(BASE);
    changed(3, "disk\n", { ignored: true });
    assert.equal(app.view, null);
    assert.equal(app.sync, true);
  });
});

describe("with unsaved changes", () => {
  test("Merge, when they do not overlap; the result can be undone", () => {
    const { app, state, told, changed, offered } = setup("A\nb\nc\n", BASE);
    changed(1, "a\nb\nC\n");
    assert.deepEqual(offered(), ["merge", "disk", "mine"]);
    state.act("merge");
    assert.equal(app.text, "A\nb\nC\n");
    assert.deepEqual(told, [[1, "merge"]]);
    state.act("undo");
    assert.equal(app.text, "A\nb\nc\n");
    assert.deepEqual(told[1], [1, "undo"]);
  });

  test("Merge merges what is there at the click", () => {
    const { app, state, changed } = setup("A\nb\nc\n", BASE);
    changed(1, "a\nb\nC\n");
    app.text = "AA\nb\nc\n";
    state.act("merge");
    assert.equal(app.text, "AA\nb\nC\n");
  });

  test("a clash: Compare, Use Disk, Keep Mine, saying where, and the text untouched", () => {
    const { app, changed, offered } = setup("a\nX\nc\n", BASE);
    changed(1, "a\nY\nc\n");
    assert.deepEqual(offered(), ["compare", "disk", "mine"]);
    assert.deepEqual(app.view.details, ["line 2: changed both here and on disk"]);
    assert.equal(app.text, "a\nX\nc\n");
  });

  test("text that can't be merged (not valid UTF-8, say) never offers it", () => {
    const { changed, offered } = setup("A\nb\nc\n", BASE);
    changed(1, "a\nb\nC\n", { mergeable: false });
    assert.deepEqual(offered(), ["compare", "disk", "mine"]);
  });

  test("Use Disk replaces the text, and can be undone", () => {
    const { app, state, told, changed } = setup("a\nX\nc\n", BASE);
    changed(1, "a\nY\nc\n");
    state.act("disk");
    assert.equal(app.text, "a\nY\nc\n");
    state.act("undo");
    assert.equal(app.text, "a\nX\nc\n");
    assert.deepEqual(told, [[1, "disk"], [1, "undo"]]);
  });

  test("Keep Mine settles it, and does not enable Sync", () => {
    const { app, state, told, changed } = setup("a\nX\nc\n", BASE);
    changed(1, "a\nY\nc\n");
    state.act("mine");
    assert.equal(app.text, "a\nX\nc\n");
    assert.equal(app.view, null);
    assert.equal(app.sync, false);
    assert.deepEqual(told, [[1, "mine"]]);
  });

  test("Compare leaves the banner up, follows the disk, and ends when settled", () => {
    const { app, state, changed, offered } = setup("a\nX\nc\n", BASE);
    changed(1, "a\nY\nc\n");
    state.act("compare");
    assert.deepEqual(offered(), ["compare", "disk", "mine"]);
    changed(2, "a\nZ\nc\n");
    state.act("mine");
    assert.deepEqual(app.compared, ["a\nY\nc\n", "again: a\nZ\nc\n", "ended"]);
  });

  test("editing until the text is what is on disk settles it", () => {
    const { app, state, told, changed } = setup("a\nX\nc\n", BASE);
    changed(1, "a\nY\nc\n");
    app.text = "a\nY\nc\n";
    state.edited();
    assert.equal(app.view, null);
    assert.deepEqual(told, [[1, "same"]]);
  });

  test("undoing one's own edits goes back to Reload", () => {
    const { app, state, changed, offered } = setup("a\nX\nc\n", BASE);
    changed(1, "a\nY\nc\n");
    app.text = BASE;
    state.edited();
    assert.deepEqual(offered(), ["reload", "ignore"]);
  });
});

describe("the file going", () => {
  test("says that Save puts it back; dismissing it lasts", () => {
    const { app, state } = setup(BASE);
    state.diskChanged({ rev: 1, kind: "gone" });
    assert.match(app.view.message, /deleted or moved. Save puts it back/);
    state.act("dismiss");
    state.edited();
    assert.equal(app.view, null);
  });

  test("coming back as it was clears it; coming back different is a change", () => {
    const { app, state, changed, offered } = setup(BASE);
    state.diskChanged({ rev: 1, kind: "gone" });
    state.diskChanged({ rev: 2, kind: "clear" });
    assert.equal(app.view, null);
    state.diskChanged({ rev: 3, kind: "gone" });
    changed(4, "new\n");
    assert.deepEqual(offered(), ["reload", "ignore"]);
  });
});

describe("what the host says", () => {
  test("an older message than the last is dropped; the same one again is harmless", () => {
    const { app, changed, offered } = setup(BASE);
    changed(5, "new\n");
    changed(4, "old\n");
    assert.equal(app.view.message, "This file changed on disk.");
    changed(5, "new\n");
    assert.deepEqual(offered(), ["reload", "ignore"]);
  });

  test("a clear after a save takes Undo away: it would undo past the save", () => {
    const { app, state, changed } = setup(BASE);
    changed(1, "disk\n");
    state.act("reload");
    state.diskChanged({ rev: 2, kind: "clear" });
    state.act("undo");
    assert.equal(app.text, "disk\n");
  });

  test("Save asks whether a merge would work, then has it done", () => {
    const { app, state, told } = setup("A\nb\nc\n", BASE);
    assert.deepEqual(state.checkMerge({ base: BASE, text: "a\nb\nC\n" }), { ok: true, conflicts: [] });
    assert.deepEqual(state.checkMerge({ base: BASE, text: "X\nb\nc\n" }), { ok: false, conflicts: ["line 1: changed both here and on disk"] });
    assert.equal(app.text, "A\nb\nc\n");
    assert.deepEqual(state.applyMerge({ rev: 3, base: BASE, text: "X\nb\nc\n" }), { ok: false });
    assert.deepEqual(state.applyMerge({ rev: 3, base: BASE, text: "a\nb\nC\n" }), { ok: true });
    assert.equal(app.text, "A\nb\nC\n");
    assert.deepEqual(told, [], "the host asked, so it is not told");
  });
});

test("conflicts are named by path, by lines, or by neither", () => {
  assert.equal(describeConflict({ path: "$.a", lines: [2, 2], message: "x" }), "$.a (line 2): x");
  assert.equal(describeConflict({ lines: [2, 4], message: "x" }), "lines 2–4: x");
  assert.equal(describeConflict({ lines: [2, 1], message: "x" }), "before line 2: x");
  assert.equal(describeConflict({ message: "x" }), "x");
});

describe("keeping the reader's place", () => {
  test("a line moves with what is inserted above it, and not with what is below", () => {
    const map = lineMap("a\nb\nc\n", "new\na\nb\nc\nd\n");
    assert.deepEqual([1, 2, 3].map(map), [2, 3, 4]);
    assert.equal(lineMap("a\nb\nc\nd", "a\nd")(3), 2, "one that went: where it was");
  });

  test("an offset keeps its line and column", () => {
    const before = "one\ntwo\nthree\n";
    const after = "zero\none\ntwo\nthree\n";
    const map = offsetMap(before, after);
    assert.equal(after.slice(map(before.indexOf("wo"))), "wo\nthree\n");
    assert.equal(map(before.length), after.length);
    assert.equal(offsetMap("long line", "x")(9), 1, "a shorter line: its end");
    assert.equal(offsetMap("abc", "")(2), 0);
  });
});
