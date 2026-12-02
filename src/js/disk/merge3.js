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
 * merge3.js — a three-way merge: what changed from `base` to `mine`, and what
 * changed from `base` to `disk`, put together where the two do not clash.
 *
 * mergeSequences() works on any arrays of strings or numbers (lines of text;
 * the ids of array elements, in JsonHippo and YamlHippo). mergeLines() is it
 * over a text's lines.
 *
 * Two changes clash when they touch the same part of the base and are not the
 * same change, or both insert at the same place. Changes to neighbouring
 * parts are separate changes when `adjacent` is true: JSON and YAML can say
 * so because their result is checked against the structure afterwards. For
 * prose nothing checks it, so there neighbouring changes clash, as in git.
 *
 * The same file in JsonHippo, YamlHippo and MarkHippo (but for the licence
 * note), with the same fixtures, test/fixtures/merge3.json.
 *
 * Pure JS: no DOM. Runs in Node under `node --test`.
 */

/**
 * Two versions needing more edits than this are not compared: the search
 * costs its square. The merge is then refused, never guessed.
 */
export const MAX_EDITS = 2500;

/**
 * What changed from `a` to `b`: [{ a0, a1, b0, b1 }], half-open ranges, in
 * order, with something unchanged between each and the next. Null when they
 * are more than `maxEdits` apart. Myers's greedy algorithm.
 */
export function diffSequences(a, b, maxEdits = MAX_EDITS) {
  let start = 0;
  let aEnd = a.length;
  let bEnd = b.length;
  while (start < aEnd && start < bEnd && a[start] === b[start]) start++;
  while (aEnd > start && bEnd > start && a[aEnd - 1] === b[bEnd - 1]) {
    aEnd--;
    bEnd--;
  }
  const n = aEnd - start;
  const m = bEnd - start;
  if (n === 0 && m === 0) return [];
  if (n === 0 || m === 0) return [{ a0: start, a1: aEnd, b0: start, b1: bEnd }];

  const max = Math.min(n + m, maxEdits);
  const offset = max + 1;
  const v = new Int32Array(2 * max + 3);
  const trace = []; // per d: v[-d..d] as it was before step d
  let found = -1;
  for (let d = 0; d <= max && found < 0; d++) {
    trace.push(v.slice(offset - d, offset + d + 1));
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1]) ? v[offset + k + 1] : v[offset + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[start + x] === b[start + y]) {
        x++;
        y++;
      }
      v[offset + k] = x;
      if (x >= n && y >= m) {
        found = d;
        break;
      }
    }
  }
  if (found < 0) return null;

  // Back along the path, one insertion or deletion at a time.
  const hunks = []; // last first
  let x = n;
  let y = m;
  for (let d = found; d > 0; d--) {
    const before = trace[d];
    const at = (k) => (k < -d || k > d ? -1 : before[k + d]);
    const k = x - y;
    const down = k === -d || (k !== d && at(k - 1) < at(k + 1));
    const prevK = down ? k + 1 : k - 1;
    const px = at(prevK);
    const py = px - prevK;
    const a0 = start + px;
    const b0 = start + py;
    const a1 = down ? a0 : a0 + 1;
    const b1 = down ? b0 + 1 : b0;
    const next = hunks[hunks.length - 1];
    if (next && next.a0 === a1 && next.b0 === b1) {
      next.a0 = a0;
      next.b0 = b0;
    } else {
      hunks.push({ a0, a1, b0, b1 });
    }
    x = px;
    y = py;
  }
  return hunks.reverse();
}

const sameRange = (xs, x0, x1, ys, y0, y1) => {
  if (x1 - x0 !== y1 - y0) return false;
  for (let i = 0; i < x1 - x0; i++) if (xs[x0 + i] !== ys[y0 + i]) return false;
  return true;
};

/**
 * Merge three sequences. Null if either version is too far from the base to
 * compare; else the merge as chunks, in order:
 *
 *   { from: "base" | "mine" | "disk" | "both" | "conflict",
 *     base: [start, end], mine: [start, end], disk: [start, end] }
 *
 * where the ranges are the same stretch in each version. "base" is unchanged
 * in both, "both" the same change made twice.
 */
export function mergeSequences(base, mine, disk, { adjacent = false, maxEdits = MAX_EDITS } = {}) {
  const ours = diffSequences(base, mine, maxEdits);
  const theirs = ours && diffSequences(base, disk, maxEdits);
  if (!theirs) return null;

  const chunks = [];
  let i = 0;
  let j = 0;
  // Where the next unread element of each version is.
  let at = 0;
  let mineAt = 0;
  let diskAt = 0;
  const push = (from, length, mineLength, diskLength) => {
    chunks.push({ from, base: [at, at + length], mine: [mineAt, mineAt + mineLength], disk: [diskAt, diskAt + diskLength] });
    at += length;
    mineAt += mineLength;
    diskAt += diskLength;
  };

  while (i < ours.length || j < theirs.length) {
    // The change that starts first; of two starting together, an insertion.
    const oursFirst = j >= theirs.length || (i < ours.length && (ours[i].a0 < theirs[j].a0 || (ours[i].a0 === theirs[j].a0 && ours[i].a1 <= theirs[j].a1)));
    const first = oursFirst ? ours[i] : theirs[j];
    const lo = first.a0;
    let hi = first.a1;
    const i0 = i;
    const j0 = j;
    if (oursFirst) i++;
    else j++;
    // Then every change of either side's that clashes with what is gathered.
    const clashes = (h) => (adjacent ? h.a0 < hi || (lo === hi && h.a0 === hi && h.a1 === hi) : h.a0 <= hi);
    for (let grew = true; grew; ) {
      grew = false;
      if (i < ours.length && clashes(ours[i])) {
        hi = Math.max(hi, ours[i++].a1);
        grew = true;
      }
      if (j < theirs.length && clashes(theirs[j])) {
        hi = Math.max(hi, theirs[j++].a1);
        grew = true;
      }
    }

    if (lo > at) push("base", lo - at, lo - at, lo - at);
    const grown = (hunks, from, to) => {
      let length = hi - lo;
      for (let k = from; k < to; k++) length += hunks[k].b1 - hunks[k].b0 - (hunks[k].a1 - hunks[k].a0);
      return length;
    };
    const mineLength = grown(ours, i0, i);
    const diskLength = grown(theirs, j0, j);
    let from;
    if (j === j0) from = "mine";
    else if (i === i0) from = "disk";
    else if (sameRange(mine, mineAt, mineAt + mineLength, disk, diskAt, diskAt + diskLength)) from = "both";
    else from = "conflict";
    push(from, hi - lo, mineLength, diskLength);
  }
  if (base.length > at) push("base", base.length - at, base.length - at, base.length - at);
  return chunks;
}

/** A text as its lines, and whether it ends with a newline. */
export function splitLines(text) {
  if (text === "") return { lines: [], newline: false };
  const newline = text.endsWith("\n");
  return { lines: (newline ? text.slice(0, -1) : text).split("\n"), newline };
}

/**
 * Merge three texts line by line. Line endings are the caller's business:
 * all three are expected to use \n.
 *
 * @returns {{ ok: true, text } | { ok: false, conflicts: [{ lines?: [first, last], message }] }}
 *   `lines` are 1-based lines of `mine`; `first` > `last` where it has none
 *   there (it deleted them), the place being before `first`.
 */
export function mergeLines(base, mine, disk, options) {
  if (mine === disk || base === disk) return { ok: true, text: mine };
  if (base === mine) return { ok: true, text: disk };

  const b = splitLines(base);
  const m = splitLines(mine);
  const d = splitLines(disk);
  const chunks = mergeSequences(b.lines, m.lines, d.lines, options);
  if (!chunks) return { ok: false, conflicts: [{ message: "the two versions are too different to merge" }] };

  const conflicts = [];
  const out = [];
  for (const chunk of chunks) {
    if (chunk.from === "conflict") {
      const [from, to] = chunk.mine;
      conflicts.push({ lines: [from + 1, to], message: "changed both here and on disk" });
    }
    const [source, range] = chunk.from === "disk" ? [d.lines, chunk.disk] : [m.lines, chunk.mine];
    for (let k = range[0]; k < range[1]; k++) out.push(source[k]);
  }
  if (conflicts.length > 0) return { ok: false, conflicts };
  const newline = m.newline === d.newline || b.newline === d.newline ? m.newline : d.newline;
  return { ok: true, text: out.length === 0 ? "" : out.join("\n") + (newline ? "\n" : "") };
}
