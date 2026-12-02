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
 * disk-state.js — what to do when the open file changes on disk.
 *
 * The app hosting the page (ViewHippo, or MarkHippo's own desktop app)
 * watches the file and says what it finds, with diskChanged(); it also owns
 * saving. This decides what the banner offers, does what the user picks, and
 * tells the host how it was settled:
 *
 *   no unsaved changes    Reload, Ignore
 *   unsaved changes       Merge, Use Disk, Keep Mine — or, where the two
 *                         clash, Compare, Use Disk, Keep Mine
 *   the file has gone     that Save puts it back
 *
 * Nothing changes until the user says so. What they pick from is worked out
 * again at the click, with no pause before it is done, so typing in between
 * is never lost. Reload, Use Disk and Merge can be undone from the banner.
 * After Ignore, the Sync button asks the host to look again.
 *
 * Each thing the host finds has a number, `rev`; what the user decides is
 * about that one. `base` is the text last opened or saved (or otherwise
 * settled with the file), which unsaved changes are changes from; it is the
 * host's to move on, once told.
 *
 * The same file in JsonHippo, YamlHippo and MarkHippo (but for the licence
 * note).
 *
 * Pure JS: no DOM. Runs in Node under `node --test`.
 */

/** Above this many characters, typing does not work out the merge again; a click still does. */
export const LIVE_MERGE_LIMIT = 2 * 1024 * 1024;

/** The banner lists this many conflicts, then counts the rest. */
const SHOWN_CONFLICTS = 3;

const ACTIONS = {
  reload: { id: "reload", label: "Reload", primary: true },
  ignore: { id: "ignore", label: "Ignore" },
  merge: { id: "merge", label: "Merge", primary: true },
  compare: { id: "compare", label: "Compare", primary: true },
  disk: { id: "disk", label: "Use Disk" },
  mine: { id: "mine", label: "Keep Mine" },
  undo: { id: "undo", label: "Undo" },
  dismiss: { id: "dismiss", label: "Dismiss" },
};

/** "line 12", "lines 12–14", or "before line 12" for a place with no lines of its own. */
export function describeLines([first, last]) {
  if (last < first) return `before line ${first}`;
  return first === last ? `line ${first}` : `lines ${first}–${last}`;
}

/** One conflict as the banner says it: "$.port (line 2) changed both here and on disk". */
export function describeConflict({ path, lines, message }) {
  const where = path ? (lines ? `${path} (${describeLines(lines)})` : path) : lines ? describeLines(lines) : "";
  return where ? `${where}: ${message}` : message;
}

function describeConflicts(conflicts) {
  const shown = conflicts.slice(0, SHOWN_CONFLICTS).map(describeConflict);
  const more = conflicts.length - shown.length;
  if (more > 0) shown.push(`and ${more} more`);
  return shown;
}

export class DiskState {
  /**
   * @param app {
   *   text                         the document as Save would write it
   *   replace(text)                put `text` in its place, keeping the reader's
   *   merge(base, mine, disk)      → { ok, text, conflicts } (merge-text.js)
   *   show(view | null)            the banner: { tone, message, details, actions }
   *   canSync(on)                  enable or disable the Sync button
   *   compare(disk)                show the document beside the version on disk
   *   compareChanged?(disk)        that version has changed again
   *   compareEnded?()              it is settled
   * }
   * @param host { diskResolved(rev, how), checkDisk() }
   */
  constructor(app, host) {
    this.app = app;
    this.host = host;
    this.rev = 0;
    this.pending = null; // what the host found, not yet settled
    this.undoable = null; // { rev, before, after }: the last Reload, Use Disk or Merge
    this.comparing = false;
  }

  // ── From the host ────────────────────────────────────────────────────────

  /**
   * { rev, kind: "changed" | "gone" | "clear", base, text, mergeable, readOnly, ignored }
   * — `ignored` when this one was already ignored (the page was reloaded).
   */
  diskChanged({ rev, kind, base = "", text = "", mergeable = true, readOnly = false, ignored = false }) {
    if (!(rev >= this.rev)) return;
    this.rev = rev;
    this.undoable = null;
    if (kind === "clear") {
      this.settle();
      return;
    }
    this.pending = { rev, kind, base, text, mergeable, readOnly, ignored };
    this.app.canSync(kind === "changed" && ignored);
    if (kind === "changed" && this.comparing) this.app.compareChanged?.(text);
    this.refresh();
  }

  /** Whether a merge of these would work, for the host's Save. Changes nothing. */
  checkMerge({ base, text }) {
    const merged = this.app.merge(base, this.app.text, text);
    return merged.ok ? { ok: true, conflicts: [] } : { ok: false, conflicts: merged.conflicts.map(describeConflict) };
  }

  /** Merge them, for the host's Save, which has asked. */
  applyMerge({ rev = this.rev, base, text }) {
    const merged = this.app.merge(base, this.app.text, text);
    if (!merged.ok) return { ok: false };
    this.rev = Math.max(this.rev, rev);
    this.undoable = null;
    this.settle();
    if (merged.text !== this.app.text) this.app.replace(merged.text);
    return { ok: true };
  }

  // ── From the page ────────────────────────────────────────────────────────

  /** Another document is in the page: what was found was about the last one. */
  reset() {
    this.undoable = null;
    this.settle();
  }

  /** The user changed the text. */
  edited() {
    if (this.undoable && this.app.text !== this.undoable.after) {
      // Undo would throw the new edits away.
      this.undoable = null;
      if (!this.pending) this.app.show(null);
    }
    if (this.pending && !(this.app.text.length > LIVE_MERGE_LIMIT)) this.refresh();
  }

  /** A button on the banner, or Sync. */
  act(id) {
    if (id === "sync") {
      this.host.checkDisk();
      return;
    }
    if (id === "undo") {
      this.undo();
      return;
    }
    if (id === "dismiss") {
      this.app.show(null);
      if (!this.pending) this.undoable = null;
      else this.pending.dismissed = true;
      return;
    }
    const { pending } = this;
    if (!pending) return;
    // What is offered may have changed since the button was drawn.
    const now = this.offer();
    if (!now || !now.actions.some((a) => a.id === id)) {
      this.refresh();
      return;
    }
    switch (id) {
      case "reload":
        this.take(pending.text, "reload", "Reloaded the version on disk.");
        break;
      case "disk":
        this.take(pending.text, "disk", "Your text was replaced by the version on disk.");
        break;
      case "merge":
        this.take(now.merged, "merge", "Merged the changes on disk with yours. Not saved yet.");
        break;
      case "mine":
        this.settle();
        this.host.diskResolved(pending.rev, "mine");
        break;
      case "ignore":
        pending.ignored = true;
        this.app.show(null);
        this.app.canSync(true);
        this.host.diskResolved(pending.rev, "ignore");
        break;
      case "compare":
        this.comparing = true;
        this.app.compare(pending.text);
        break;
    }
  }

  // ── Deciding ─────────────────────────────────────────────────────────────

  /** Show what the situation offers now. Settles it if there is nothing left to decide. */
  refresh() {
    const { pending } = this;
    if (!pending || pending.ignored || pending.dismissed) return;
    const view = this.offer();
    if (view) {
      this.app.show(view);
      return;
    }
    this.settle();
    this.host.diskResolved(pending.rev, "same");
  }

  /** The banner for what is pending, or null when the text is already what is on disk. */
  offer() {
    const { pending } = this;
    const mine = this.app.text;
    if (pending.kind === "gone") {
      return {
        tone: "warn",
        message: "This file was deleted or moved. Save puts it back.",
        details: [],
        actions: [ACTIONS.dismiss],
      };
    }
    if (mine === pending.text) return null;
    if (mine === pending.base || pending.readOnly) {
      return { tone: "warn", message: "This file changed on disk.", details: [], actions: [ACTIONS.reload, ACTIONS.ignore] };
    }
    const merged = pending.mergeable
      ? this.app.merge(pending.base, mine, pending.text)
      : { ok: false, conflicts: [{ message: "the text on disk can't be merged" }] };
    if (merged.ok) {
      return {
        tone: "warn",
        message: "This file changed on disk while you have unsaved changes. They don’t overlap.",
        details: [],
        actions: [ACTIONS.merge, ACTIONS.disk, ACTIONS.mine],
        merged: merged.text,
      };
    }
    return {
      tone: "warn",
      message: "This file changed on disk while you have unsaved changes, and they can’t be merged.",
      details: describeConflicts(merged.conflicts),
      actions: [ACTIONS.compare, ACTIONS.disk, ACTIONS.mine],
    };
  }

  take(text, how, message) {
    const { rev } = this.pending;
    const before = this.app.text;
    this.settle();
    this.app.replace(text);
    this.undoable = { rev, before, after: this.app.text };
    this.app.show({ tone: "info", message, details: [], actions: [ACTIONS.undo, ACTIONS.dismiss] });
    this.host.diskResolved(rev, how);
  }

  /** Put the text back; the host puts back what it was to be compared with, and says so again. */
  undo() {
    const { undoable } = this;
    if (!undoable) return;
    this.undoable = null;
    this.app.show(null);
    if (this.app.text !== undoable.after) return;
    this.app.replace(undoable.before);
    this.host.diskResolved(undoable.rev, "undo");
  }

  settle() {
    this.pending = null;
    this.app.show(null);
    this.app.canSync(false);
    if (this.comparing) {
      this.comparing = false;
      this.app.compareEnded?.();
    }
  }
}
