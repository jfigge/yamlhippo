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
 * search.js — finding and replacing in a text: what Find's options mean.
 *
 * A query is literal text, or with `regex` a JavaScript regular expression in
 * which ^ and $ match at each line. Without `caseSensitive`, case is ignored.
 * Matches are [start, end) offsets, in order, and may be empty (^, say).
 *
 * The same file in JsonHippo, YamlHippo and MarkHippo (but for the licence
 * note).
 *
 * Pure JS: no DOM. Runs in Node under `node --test`.
 */

/** Find lists this many matches, and says there are more. Replace All does all of them. */
export const MAX_MATCHES = 20000;

export function escapeRegex(text) {
  return text.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");
}

/**
 * A query as a regular expression: { re }, or { error } saying why it is not
 * one (an unfinished one, usually), or null for an empty query.
 */
export function compileQuery(query, { caseSensitive = false, regex = false } = {}) {
  if (query === "") return null;
  const flags = caseSensitive ? "gm" : "gim";
  if (!regex) return { re: new RegExp(escapeRegex(query), `${flags}u`) };
  try {
    // Whole characters, so . is one emoji and not half of it …
    return { re: new RegExp(query, `${flags}u`) };
  } catch (strict) {
    try {
      // … but without that, \" and \- are allowed, which people write.
      return { re: new RegExp(query, flags) };
    } catch {
      return { error: String(strict.message).replace(/^Invalid regular expression: (?:\/.*\/[a-z]*: )?/s, "") };
    }
  }
}

// Each match in turn. A match of nothing moves on by a character.
function* matchesOf(text, re) {
  re.lastIndex = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    yield m;
    if (m[0] === "") re.lastIndex = m.index + (text.codePointAt(m.index) > 0xffff ? 2 : 1);
  }
}

/** { matches: [[start, end], …], more } — `more` when there are over `limit`. */
export function findMatches(text, re, limit = MAX_MATCHES) {
  const matches = [];
  for (const m of matchesOf(text, re)) {
    if (matches.length === limit) return { matches, more: true };
    matches.push([m.index, m.index + m[0].length]);
  }
  return { matches, more: false };
}

/**
 * The text a match becomes. With `regex` the template may say $1 … $99, $<name>,
 * $& (the match), $$ (a dollar), and \n, \t and \\ ; otherwise it is as written.
 */
export function expandReplacement(template, match, { regex = false } = {}) {
  if (!regex) return template;
  return template.replace(/\\([nrt\\])|\$(?:(\$)|(&)|<([^>]*)>|(\d{1,2}))/g, (whole, escaped, dollar, all, name, digits) => {
    if (escaped) return { n: "\n", r: "\r", t: "\t", "\\": "\\" }[escaped];
    if (dollar) return "$";
    if (all) return match[0];
    if (name !== undefined) return match.groups ? (match.groups[name] ?? "") : whole;
    // $12 is group 12 if there is one, else group 1 and a 2.
    const groups = match.length - 1;
    for (const n of [digits, digits[0]]) {
      if (Number(n) >= 1 && Number(n) <= groups) return (match[Number(n)] ?? "") + digits.slice(n.length);
    }
    return whole;
  });
}

/** What the match at [start, end) becomes, or null if it is not one any more. */
export function replacementAt(text, re, [start, end], template, options) {
  re.lastIndex = start;
  const m = re.exec(text);
  if (!m || m.index !== start || start + m[0].length !== end) return null;
  return expandReplacement(template, m, options);
}

/**
 * Every match replaced: { count, from, to, insert, text } — putting `insert` in
 * place of [from, to) is the whole change.
 */
export function replaceEvery(text, re, template, options) {
  let count = 0;
  let from = 0;
  let at = 0;
  const parts = [];
  for (const m of matchesOf(text, re)) {
    if (count === 0) from = m.index;
    else parts.push(text.slice(at, m.index));
    parts.push(expandReplacement(template, m, options));
    at = m.index + m[0].length;
    count++;
  }
  const insert = parts.join("");
  return { count, from, to: at, insert, text: count === 0 ? text : text.slice(0, from) + insert + text.slice(at) };
}

/** The first match starting at or after `offset`, or -1. */
export function firstFrom(matches, offset) {
  let lo = 0;
  let hi = matches.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (matches[mid][0] < offset) lo = mid + 1;
    else hi = mid;
  }
  return lo < matches.length ? lo : -1;
}

/** The match that is exactly the selection, or -1. */
export function matchAt(matches, [start, end]) {
  const i = firstFrom(matches, start);
  return i >= 0 && matches[i][0] === start && matches[i][1] === end ? i : -1;
}

/** The match to go to from a selection, forwards (1) or back (-1), round the ends; -1 when there are none. */
export function step(matches, selection, by) {
  const n = matches.length;
  if (n === 0) return -1;
  const here = matchAt(matches, selection);
  if (here >= 0) return (here + by + n) % n;
  const next = firstFrom(matches, selection[0]);
  if (by > 0) return next < 0 ? 0 : next;
  return ((next < 0 ? n : next) - 1 + n) % n;
}
