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
 * structural-merge.js — the key-by-key merge a line merge has to agree with.
 *
 * A line merge keeps comments, order and formatting, but knows nothing of
 * what the lines mean: two sides adding the same key on different lines merge
 * without a clash into a document with the key twice. So the three versions
 * are merged again as data, and the line merge's result counts only if it
 * reads as exactly the same data (merge-text.js).
 *
 *   objects    by key; a key deleted on one side and changed on the other
 *              clashes, as does one added on both with different values
 *   arrays     in order, by what their elements are; where both sides changed
 *              the same elements, one for one, each pair is merged in turn
 *   anything else is one value: changed on both sides, it clashes
 *
 * An object with a key twice in any version, or a collection whose tag or
 * anchor differs between versions, is one value too. Numbers are compared as
 * written (1 is not 1.0): a merge copies them, so it never needs to ask.
 *
 * Equality is by interned ids: two values have the same id exactly when they
 * are equal, so comparing is free and never guesses. (The Diff tab's hashes,
 * diff/json-diff.js, will not do: they take order in arrays to be no
 * difference.)
 *
 * YAML's extras (tags, anchors, aliases, typed keys, streams of documents)
 * are simply absent from JSON's trees, so this is the same file in JsonHippo
 * and YamlHippo (but for the licence note).
 *
 * Pure JS: no DOM. Runs in Node under `node --test`.
 */

import { mergeSequences } from "./merge3.js";
import { formatPath } from "../json-path.js";

/** Nested deeper than this, a document is not merged. */
export const MAX_MERGE_DEPTH = 500;

/** Thrown for a document nested too deep to merge. */
export class TooDeepError extends Error {}

const sized = (s) => `${s.length}:${s}`;

/** A collection's tag and anchor: part of what it is. */
function decoration(node) {
  return `${node.tag ? `!${sized(node.tag.full)}` : ""}${node.anchor ? `&${sized(node.anchor)}` : ""}`;
}

class Interner {
  constructor() {
    this.ids = new Map(); // what a value is, as text → its id
    this.memo = new Map(); // node → its id
    this.duplicates = new Set(); // objects with a key twice
  }

  intern(text) {
    let id = this.ids.get(text);
    if (id === undefined) this.ids.set(text, (id = this.ids.size + 1));
    return id;
  }

  keyId(entry, depth = 0) {
    return entry.keyNode ? this.id(entry.keyNode, depth) : this.intern(`s${sized(entry.key)}`);
  }

  id(node, depth = 0) {
    if (node === null || node === undefined) return this.intern("nothing");
    const known = this.memo.get(node);
    if (known !== undefined) return known;
    if (depth > MAX_MERGE_DEPTH) throw new TooDeepError();
    const id = this.intern(this.describe(node, depth));
    this.memo.set(node, id);
    return id;
  }

  describe(node, depth) {
    const extra = decoration(node);
    switch (node.kind) {
      case "document":
        return `document${node.directives}(${this.id(node.ast, depth + 1)})`;
      case "stream":
      case "array":
        return this.describeArray(extra, node.items.map((item) => this.id(item, depth + 1)));
      case "object": {
        const entries = node.entries.map((e) => [this.keyId(e, depth + 1), this.id(e.value, depth + 1)]);
        if (new Set(entries.map(([k]) => k)).size < entries.length) this.duplicates.add(node);
        return this.describeObject(extra, entries, this.duplicates.has(node));
      }
      case "string":
        return `s${extra}${sized(node.value)}`;
      case "number":
        return `n${extra}${sized(node.raw)}`;
      case "boolean":
        return `b${extra}${node.value}`;
      case "alias":
        return `*${sized(node.name)}`;
      default:
        return `z${extra}`;
    }
  }

  describeArray(extra, ids) {
    return `[${extra}|${ids.join(",")}]`;
  }

  // Members in any order are the same object — unless a key is there twice:
  // which of the two counts depends on their order.
  describeObject(extra, entries, ordered) {
    const parts = entries.map(([k, v]) => `${k}=${v}`);
    return `{${ordered ? "ordered" : ""}${extra}|${(ordered ? parts : parts.sort()).join(",")}}`;
  }
}

/** A parse result as one tree to merge: the documents of a stream, in order. */
function asStream(result) {
  const documents = result.documents ?? [{ ast: result.ast }];
  return {
    kind: "stream",
    items: documents.map(({ ast, version = null, tags = null }) => ({
      kind: "document",
      ast,
      start: ast?.start,
      directives: `${version ? sized(String(version)) : ""}${
        tags
          ? Object.keys(tags)
              .sort()
              .map((k) => sized(k) + sized(String(tags[k])))
              .join("")
          : ""
      }`,
    })),
  };
}

class Merger {
  constructor(interner) {
    this.interner = interner;
    this.conflicts = [];
  }

  conflict(message, path, node) {
    const line = node?.start?.line;
    const stream = path.stream > 1 ? `document ${path.document + 1}, ` : "";
    this.conflicts.push({ path: `${stream}${formatPath(path.segments)}`, message, ...(line && { lines: [line, line] }) });
    return 0;
  }

  /** The merged value's id; 0, and a conflict noted, if there is none. Absent values are undefined. */
  merge(base, mine, disk, path) {
    const { interner } = this;
    const b = base === undefined ? -1 : interner.id(base);
    const m = mine === undefined ? -1 : interner.id(mine);
    const d = disk === undefined ? -1 : interner.id(disk);
    if (m === d || b === d) return m;
    if (b === m) return d;
    if (base === undefined) return this.conflict("added both here and on disk, differently", path, mine);
    if (mine === undefined) return this.conflict("removed here, changed on disk", path, base);
    if (disk === undefined) return this.conflict("changed here, removed on disk", path, mine);

    const kind = base?.kind;
    const alike = kind !== undefined && mine?.kind === kind && disk?.kind === kind && decoration(mine) === decoration(base) && decoration(disk) === decoration(base);
    if (alike && kind === "document" && mine.directives === base.directives && disk.directives === base.directives) {
      const ast = this.merge(base.ast, mine.ast, disk.ast, path);
      return ast && interner.intern(`document${base.directives}(${ast})`);
    }
    if (alike && kind === "object" && ![base, mine, disk].some((n) => interner.duplicates.has(n))) return this.mergeObjects(base, mine, disk, path);
    if (alike && (kind === "array" || kind === "stream")) return this.mergeArrays(base, mine, disk, path);
    return this.conflict("changed both here and on disk", path, mine);
  }

  mergeObjects(base, mine, disk, path) {
    const { interner } = this;
    const byKey = (node) => new Map(node.entries.map((e) => [interner.keyId(e), e]));
    const b = byKey(base);
    const m = byKey(mine);
    const d = byKey(disk);
    const entries = [];
    let clashed = false;
    for (const key of new Set([...b.keys(), ...m.keys(), ...d.keys()])) {
      const entry = m.get(key) ?? d.get(key) ?? b.get(key);
      const id = this.merge(b.get(key)?.value, m.get(key)?.value, d.get(key)?.value, { ...path, segments: [...path.segments, entry.key] });
      if (id === 0) clashed = true;
      else if (id !== -1) entries.push([key, id]);
    }
    return clashed ? 0 : interner.intern(interner.describeObject(decoration(base), entries, false));
  }

  mergeArrays(base, mine, disk, path) {
    const { interner } = this;
    const ids = (node) => node.items.map((item) => interner.id(item));
    const m = ids(mine);
    const d = ids(disk);
    const chunks = mergeSequences(ids(base), m, d, { adjacent: true });
    if (!chunks) return this.conflict("the two versions are too different to merge", path, mine);
    const stream = base.kind === "stream";
    const out = [];
    let clashed = false;
    for (const chunk of chunks) {
      const [b0, b1] = chunk.base;
      const [m0, m1] = chunk.mine;
      const [d0, d1] = chunk.disk;
      if (chunk.from === "disk") {
        out.push(...d.slice(d0, d1));
      } else if (chunk.from !== "conflict") {
        out.push(...m.slice(m0, m1));
      } else if (b1 > b0 && m1 - m0 === b1 - b0 && d1 - d0 === b1 - b0) {
        for (let k = 0; k < b1 - b0; k++) {
          const at = stream ? { segments: [], stream: mine.items.length, document: m0 + k } : { ...path, segments: [...path.segments, m0 + k] };
          const id = this.merge(base.items[b0 + k], mine.items[m0 + k], disk.items[d0 + k], at);
          if (id === 0) clashed = true;
          else out.push(id);
        }
      } else {
        this.conflict("elements changed both here and on disk", path, mine.items[m0] ?? mine);
        clashed = true;
      }
    }
    return clashed ? 0 : interner.intern(interner.describeArray(decoration(base), out));
  }
}

/** Each anchor's value and the places it is used: Map name → { value, uses, twice }. */
function anchorsOf(stream, interner) {
  const found = new Map();
  const get = (name) => {
    if (!found.has(name)) found.set(name, { values: [], uses: [], twice: false });
    return found.get(name);
  };
  stream.items.forEach((document, index) => {
    const here = new Set();
    const visit = (node, path) => {
      if (!node) return;
      if (node.anchor) {
        const anchor = get(node.anchor);
        if (here.has(node.anchor)) anchor.twice = true;
        here.add(node.anchor);
        anchor.values.push(`${index}:${interner.id(node)}`);
      }
      if (node.kind === "alias") get(node.name).uses.push(`${index}:${path}`);
      else if (node.kind === "array") node.items.forEach((item, i) => visit(item, `${path}/${i}`));
      else if (node.kind === "object") {
        node.entries.forEach((e) => {
          const key = interner.keyId(e);
          visit(e.keyNode, `${path}/?${key}`);
          visit(e.value, `${path}/${key}`);
        });
      }
    };
    visit(document.ast, "");
  });
  return new Map([...found].map(([name, a]) => [name, { value: a.values.join(" "), uses: a.uses.sort().join(" "), twice: a.twice }]));
}

/**
 * Aliases mean what their anchor holds. One side changing what &x holds while
 * the other changes where *x is used would give the new uses a value neither
 * side saw, though no part of the text clashes.
 */
function anchorConflicts(base, mine, disk, interner) {
  const none = { value: "", uses: "", twice: false };
  const all = [base, mine, disk].map((s) => anchorsOf(s, interner));
  const conflicts = [];
  for (const name of new Set(all.flatMap((m) => [...m.keys()]))) {
    const [b, m, d] = all.map((map) => map.get(name) ?? none);
    if (b.twice || m.twice || d.twice) {
      conflicts.push({ message: `the anchor &${name} is defined more than once` });
    } else if ((b.value !== m.value && b.uses !== d.uses) || (b.value !== d.value && b.uses !== m.uses)) {
      conflicts.push({ message: `one side changed the anchor &${name}, the other where *${name} is used` });
    }
  }
  return conflicts;
}

/**
 * Merge three parse results as data.
 *
 * @returns {{ conflicts, matches(result) → boolean }} — where they clash, and
 *   whether a fourth parse result (the line merge's) is exactly the merge.
 */
export function mergeStructures(base, mine, disk) {
  const interner = new Interner();
  try {
    const [b, m, d] = [base, mine, disk].map(asStream);
    const merger = new Merger(interner);
    const id = merger.merge(b, m, d, { segments: [], stream: m.items.length, document: 0 });
    const conflicts = [...merger.conflicts, ...anchorConflicts(b, m, d, interner)];
    return {
      conflicts,
      matches(result) {
        try {
          return conflicts.length === 0 && interner.id(asStream(result)) === id;
        } catch (err) {
          if (err instanceof TooDeepError) return false;
          throw err;
        }
      },
    };
  } catch (err) {
    if (!(err instanceof TooDeepError)) throw err;
    return { conflicts: [{ message: "the document is nested too deeply to merge" }], matches: () => false };
  }
}
