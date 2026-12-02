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
 * merge-text.js — bring what changed on disk and what changed here together,
 * as YAML: a line merge (merge3.js), which keeps the text as each side wrote
 * it, trusted only when it reads as exactly what merging the data gives
 * (structural-merge.js). Anything else is a conflict, and changes nothing.
 *
 * Pure JS: no DOM. Runs in Node under `node --test`.
 */

import { parse } from "../parser/parser.js";
import { YamlHippoError } from "../parser/errors.js";
import { mergeLines } from "./merge3.js";
import { mergeStructures } from "./structural-merge.js";

function read(text) {
  try {
    return { result: parse(text) };
  } catch (err) {
    if (!(err instanceof YamlHippoError)) throw err;
    return { error: err };
  }
}

/**
 * @returns {{ ok: true, text } | { ok: false, conflicts: [{ message, path?, lines? }] }}
 *   `path` is a key path, `lines` 1-based lines of `mine`.
 */
export function mergeText(base, mine, disk) {
  if (mine === disk || base === disk) return { ok: true, text: mine };
  if (base === mine) return { ok: true, text: disk };
  const refuse = (...conflicts) => ({ ok: false, conflicts });

  const d = read(disk);
  if (d.error) return refuse({ message: `the version on disk is not valid YAML. ${d.error}` });
  const m = read(mine);
  if (m.error) return refuse({ message: `your version is not valid YAML. ${m.error}`, lines: [m.error.line, m.error.line] });
  const b = read(base);
  if (b.error) return refuse({ message: "the version both started from is not valid YAML" });

  const structure = mergeStructures(b.result, m.result, d.result);
  if (structure.conflicts.length > 0) return refuse(...structure.conflicts);

  const merged = mergeLines(base, mine, disk, { adjacent: true });
  if (!merged.ok) return merged;
  const check = read(merged.text);
  if (check.error || !structure.matches(check.result)) {
    return refuse({ message: "both changed the same part of the text, so merging it would not give what either side meant" });
  }
  return merged;
}
