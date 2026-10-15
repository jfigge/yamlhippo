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
 * screenshots.js — `make screenshots`: render the mark's PNG, and drive the
 * real app in headless Chrome through its main views, so what it looks like
 * can be checked without clicking through it by hand.
 *
 *   src/img/yamlhippo-512.png                 the mark as a PNG, transparent corners
 *   build/screenshots/error-indentation.png   one over-indented line, 95,000 lines into 3.6 MB
 *   build/screenshots/smart-paste.png         tabs and curly quotes, pasted and fixed
 *   build/screenshots/tree-tags.png           custom tags, colours and the legend
 *   build/screenshots/types.png               the Types tab: a reference for !Person
 *   build/screenshots/diff.png                two documents, order aside
 *
 * The mark's corners are checked after capture: a rounded-square icon on a
 * white square is the classic way this goes wrong, and the script fails
 * rather than writing one. So does a console error anywhere along the way.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";
import { launch, serve } from "./browser.js";
import { makeBadIndent } from "../test/fixtures/generate.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "build/screenshots");
const WIDTH = 1180;
const HEIGHT = 660;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Put text in an editor the way a paste does (smart paste included). */
function pasteJs(text, selector = "#yh-input") {
  return `(() => {
    const ta = document.querySelector(${JSON.stringify(selector)});
    ta.focus(); ta.select();
    const dt = new DataTransfer();
    dt.setData("text/plain", ${JSON.stringify(text)});
    const handled = !ta.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    if (!handled) {
      ta.value = ${JSON.stringify(text)};
      ta.dispatchEvent(new InputEvent("input", { inputType: "insertFromPaste", bubbles: true }));
    }
  })()`;
}

const PEOPLE = `# Staff directory
people:
  - !Person
    name: Ada Lovelace
    age: 36
    email: ada@example.com
    address: !Address {city: London, country: UK}
  - !Person
    name: Grace Hopper
    age: forty-five
    team: !Ref compilers
  - !Person
    name: Alan Turing
    age: 41
    address: !Address {city: Wilmslow, country: UK}
teams:
  compilers: !Team {lead: !Ref grace, size: 4}
`;

/** RGBA of pixel (x, y) in a PNG written by Chrome (8-bit RGBA, non-interlaced). */
function pixel(png, x, y) {
  const width = png.readUInt32BE(16);
  if (png[24] !== 8 || png[25] !== 6) throw new Error("expected an 8-bit RGBA PNG");
  const chunks = [];
  for (let i = 8; i < png.length; ) {
    const len = png.readUInt32BE(i);
    if (png.toString("ascii", i + 4, i + 8) === "IDAT") chunks.push(png.subarray(i + 8, i + 8 + len));
    i += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(chunks));
  const stride = width * 4;
  let prev = Buffer.alloc(stride);
  let row;
  for (let r = 0; r <= y; r++) {
    const filter = raw[r * (stride + 1)];
    row = Buffer.from(raw.subarray(r * (stride + 1) + 1, (r + 1) * (stride + 1)));
    for (let i = 0; i < stride; i++) {
      const a = i >= 4 ? row[i - 4] : 0;
      const b = prev[i];
      const c = i >= 4 ? prev[i - 4] : 0;
      let add = 0;
      if (filter === 1) add = a;
      else if (filter === 2) add = b;
      else if (filter === 3) add = (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
        add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      row[i] = (row[i] + add) & 0xff;
    }
    prev = row;
  }
  return [...row.subarray(x * 4, x * 4 + 4)];
}

async function captureMark(server) {
  const b = await launch({ width: 512, height: 512 });
  try {
    await b.goto(`${server.url}img/yamlhippo.svg`);
    const png = await b.screenshot({ transparent: true });
    for (const [x, y] of [[0, 0], [511, 0], [0, 511], [511, 511], [12, 12]]) {
      const alpha = pixel(png, x, y)[3];
      if (alpha !== 0) throw new Error(`mark corner (${x}, ${y}) has alpha ${alpha}; corners must be transparent`);
    }
    if (pixel(png, 256, 20)[3] !== 255) throw new Error("mark body is not opaque");
    writeFileSync(join(ROOT, "src/img/yamlhippo-512.png"), png);
    console.log("  src/img/yamlhippo-512.png  (corners transparent: checked)");
  } finally {
    await b.close();
  }
}

async function captureApp(server) {
  mkdirSync(OUT, { recursive: true });
  const b = await launch({ width: WIDTH, height: HEIGHT, scale: 2 });
  const shot = async (name) => {
    await sleep(200);
    writeFileSync(join(OUT, name), await b.screenshot());
    console.log(`  build/screenshots/${name}`);
  };
  const click = (selector) => b.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  try {
    await b.setTheme(true);
    await b.goto(server.url);
    await b.until("window.jQuery && document.querySelector('.yh-status-main')");

    // 1. Pinpoint errors: one over-indented line, deep inside a big file.
    const broken = makeBadIndent(5 * 1024 * 1024, 42, 4321);
    await b.send("Runtime.evaluate", { expression: `window.__text = ${JSON.stringify(broken.text)}; 0` });
    await b.evaluate(`(() => { const ta = document.getElementById("yh-input"); ta.value = window.__text; ta.dispatchEvent(new InputEvent("input", { inputType: "insertFromPaste" })); })()`);
    await b.until("document.getElementById('yh-status').classList.contains('yh-status--error')", 15000);
    await click(".yh-status-error");
    await shot("error-indentation.png");

    // 2. Smart paste: a block from a chat window, tabs and curly quotes and all.
    await click("[data-action=clear]");
    await b.evaluate(pasteJs("server:\n\thost: \u201capi.example.com\u201d\n\tport: 8443\n\ttls:\n\t\tenabled: yes\n\t\tversion: 1.20\n"));
    await b.until("document.getElementById('yh-status').classList.contains('yh-status--valid')");
    await b.evaluate("document.getElementById('yh-input').blur()");
    await shot("smart-paste.png");

    // 3. Custom tags in the tree: colours, legend, the JSON marks.
    await click("[data-action=clear]");
    await b.evaluate(pasteJs(PEOPLE));
    await b.until("document.getElementById('yh-status').classList.contains('yh-status--valid')");
    await click("#yh-tab-tree");
    await click("[data-tree=expand-all]");
    await b.evaluate("document.querySelectorAll('.yh-tree .yh-row')[4].click()");
    await shot("tree-tags.png");

    // 4. The Types tab.
    await click("#yh-tab-types");
    await shot("types.png");

    // 5. Diff, order aside.
    await click("#yh-tab-diff");
    await b.evaluate(pasteJs(PEOPLE.replace("age: 36", "age: 37").replace("Alan Turing", "Alan M. Turing"), ".yh-diff-pane[data-side=right] textarea"));
    await sleep(1800);
    await shot("diff.png");

    const errors = b.console.filter((m) => /^(error|exception)/.test(m));
    if (errors.length) throw new Error(`console errors while capturing:\n${errors.join("\n")}`);
  } finally {
    await b.close();
  }
}

const server = await serve(join(ROOT, "src"));
try {
  await captureMark(server);
  await captureApp(server);
} finally {
  server.close();
}
