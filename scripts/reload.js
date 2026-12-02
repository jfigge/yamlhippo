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
 * reload.js — `make debug`, in the page: reload when a file under src/ changes.
 *
 * serve.py --reload adds this to each HTML page it serves, with the stamp the
 * files had then, and sends the stamp again on each change. Any other stamp
 * means the page is out of date, so an edit made while the server was stopped
 * counts too.
 *
 * The document is kept, through the API ViewHippo uses (window.hippoViewer,
 * src/js/viewhippo.js). Dev tooling, not part of the app.
 */

(() => {
  const KEY = "yamlhippo-debug-text";
  const served = new URL(document.currentScript.src).searchParams.get("v");
  const events = new EventSource("/__debug/events");

  /** Put the document where the reloaded page finds it. False if it won't fit. */
  function stash() {
    // No API: the guide, or an edit that stopped the app booting. In that case
    // what an earlier reload stashed is still to be restored.
    if (!window.hippoViewer) return true;
    try {
      sessionStorage.setItem(KEY, window.hippoViewer.getText());
      return true;
    } catch {
      return false;
    }
  }

  window.addEventListener("hippoviewer-ready", () => {
    const text = sessionStorage.getItem(KEY);
    if (text) window.hippoViewer.load(text);
    sessionStorage.removeItem(KEY);
  });

  events.addEventListener("message", ({ data }) => {
    if (data === served) return;
    if (!stash()) {
      console.warn("[debug] src/ changed, but the document is too big to keep across a reload. Reload by hand to pick it up.");
      return;
    }
    events.close();
    location.reload();
  });
})();
