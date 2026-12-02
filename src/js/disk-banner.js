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
 * disk-banner.js — the banner saying the open file changed on disk, and the
 * Sync button that brings it back after Ignore. What it says and offers is
 * disk/disk-state.js's; this only draws it.
 */

export class DiskBanner {
  /**
   * @param root   the banner's element, empty and hidden
   * @param sync   the Sync button, hidden and disabled
   * @param onAction(id)  a button was pressed
   */
  constructor(root, sync, { onAction }) {
    this.root = root;
    this.sync = sync;
    this.onAction = onAction;
    sync.addEventListener("click", () => onAction("sync"));
  }

  /** There is an app to look at the disk again: Sync has something to do. */
  offerSync() {
    this.sync.hidden = false;
  }

  canSync(on) {
    this.sync.disabled = !on;
    this.sync.title = on ? "This file changed on disk, and you ignored it: look again" : "Nothing to sync: no change on disk has been ignored";
  }

  /** Show `view` (DiskState's: { tone, message, details, actions }), or hide it. */
  show(view) {
    if (!view) {
      this.root.hidden = true;
      this.root.replaceChildren();
      this.drawn = null;
      return;
    }
    // Redrawn as the user types: a banner saying the same thing stays as it
    // is, so it is not announced again and a button being pressed survives.
    const drawn = [view.tone, view.message, ...view.details, ...view.actions.map((a) => a.id)].join("\n");
    if (drawn === this.drawn) return;
    this.drawn = drawn;

    const text = document.createElement("div");
    text.className = "yh-disk-text";
    const message = document.createElement("span");
    message.className = "yh-disk-message";
    message.textContent = view.message;
    text.append(message);
    for (const detail of view.details) {
      const line = document.createElement("span");
      line.className = "yh-disk-detail";
      line.textContent = detail;
      text.append(line);
    }

    const actions = document.createElement("div");
    actions.className = "yh-disk-actions";
    for (const { id, label, primary } of view.actions) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = primary ? "yh-btn yh-btn--primary" : "yh-btn";
      button.textContent = label;
      button.addEventListener("click", () => this.onAction(id));
      actions.append(button);
    }

    this.root.classList.toggle("yh-disk--info", view.tone === "info");
    this.root.replaceChildren(text, actions);
    this.root.hidden = false;
  }
}
