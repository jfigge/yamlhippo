# Yaml Hippo

**A YAML viewer that tells you exactly where it broke.**

A single static web page for viewing, formatting and validating YAML — part of
the [Hippo family](https://hippoherd.com), and Json Hippo's sibling: the same
shape, the same tree, the same hand-written parser that reports the exact
line and column. YAML's structure is its whitespace, so it adds what YAML
needs:

1. **Pinpoint errors, indentation included.** A hand-written scanner walks the
   text character by character with an **indentation stack**, so a line that
   matches no open block is reported for what it is:
   `Line 7, col 1: indented 3 spaces but siblings use 2 (in $.spec.ports)`.
   Click it and the caret lands on the line, even 95,000 lines into a file.
2. **Smart paste.** Tabs in the indentation, siblings at 3 spaces and 2, curly
   quotes from a word processor, no-break spaces from a web page — fixed on
   paste, with an Undo.
3. **A filterable tree** — by text, regex, `$.path`, or **tag** (`!Ref`) —
   with **anchors and aliases** shown as what they are (an alias points at its
   anchor; it is never expanded into a copy), and **multi-document streams**
   (`---`) with a document switcher.
4. **Warnings for values another parser reads differently** — the "Norway
   problem" (`no` → false), base-60 numbers (`1:30` → 90), octal `0755`,
   versions that lose a digit (`3.10` → 3.1) — surfaced rather than silently
   coerced.
5. **Custom tags you can follow.** Every `!Tag` gets its own colour, a chip,
   a tinted subtree and a legend; the **Types** tab unions every use of each
   tag into a reference — which fields always appear, which are optional, and
   where their types disagree.

Plus **Format** (comments kept), **Copy as JSON** that says what did not
survive the trip, a **Schema** tab (JSON Schema inferred from the sample, as
JSON or YAML), and a **Diff** tab that compares two documents with key and
list order ignored. Nothing is uploaded: it is a static page and all the work
happens in the browser.

The user guide, with the reference of every error code, is
[src/docs/index.html](src/docs/index.html), served at
[hippoherd.com/yamlhippo/docs](https://hippoherd.com/yamlhippo/docs/).

## Run it locally

Needs Python 3 (to serve the page) and Node 20.19+ (for the dev tooling).

```sh
make serve          # http://localhost:8080
make debug          # the same, opened in the browser and reloading as you edit
make check          # lint + validate + test — run this before pushing
```

`make check` installs the dev tooling on first use (`npm ci`). There is no
build step: the browser loads `src/` as it is.

## Make targets

| Target | Does |
|---|---|
| `make` / `make help` | Lists the targets |
| `make serve` | Serves `src/` on `http://localhost:8080` with caching off, so a reload always runs the current code (`PORT=…` to change) |
| `make debug` | `serve`, opened in the default browser, reloading the page whenever a file under `src/` changes; the YAML in the editor is kept |
| `make test` | Unit tests: `node --test`, no framework |
| `make lint` | ESLint over `src/js`, `test` and `scripts` |
| `make validate` | html-validate over the app page and the user guide |
| `make check` | `lint` + `validate` + `test`, and the CHANGELOG.md format |
| `make dist` | Copies `src/` to `dist/`, ready to publish (no bundling) |
| `make clean` | Removes `dist/` and `build/` |
| `make fixtures` | Writes the large generated test documents to `test/fixtures/large/` |
| `make suite` | Runs the parser against the official [YAML test suite](https://github.com/yaml/yaml-test-suite) (fetched into `build/` on first use) |
| `make screenshots` | Renders the mark's 512 px PNG, and drives the app in headless Chrome for screenshots in `build/screenshots/` (needs Chrome) |
| `make site` | Publishes: runs `check`, then copies the app into a hippoherd checkout's `website/yamlhippo/` (`HIPPOHERD=…`, default `../hippoherd`) |
| `make release VERSION=x.y.z` | Releases: `check`, then CHANGELOG.md's Unreleased lines become that version's section (`scripts/changelog.sh`), `package.json` takes the version, and the commit and tag `vx.y.z` are pushed. hippoherd.com lists the release under "What's changed" |
| `make preview-site` | Serves a copy of the hippoherd site with this build of the app in it, before publishing |

## CI

[`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs on every push to
`main` and on every pull request:

- `make check`, the same gate `make site` runs first;
- `make suite`, the official YAML test suite;
- `make dist`, kept as a run artifact for a week: the exact build `make site`
  would publish.

It has no release job. Yaml Hippo has no installers of its own; a release is
`make release`, a tagged commit with its CHANGELOG.md section. The site is
deployed by hippoherd's CI when `make site`'s copy is pushed there, and the
desktop app is View Hippo, released from hippoherd (see below).

## Where it runs

At **[hippoherd.com/yamlhippo](https://hippoherd.com/yamlhippo/)**. The
herd's index carries Yaml Hippo's card, which leads to its page,
[hippoherd.com/yamlhippo/about](https://hippoherd.com/yamlhippo/about/), with
a **Launch** button that opens the app.

To publish a new version:

```sh
make site                       # check, then copy dist/ into ../hippoherd/website/yamlhippo/
cd ../hippoherd
git add -A website/yamlhippo && git commit -m "Yaml Hippo: …" && git push
```

hippoherd's CI deploys on every push to `main`. The page at
`/yamlhippo/about/` is hippoherd's, generated from Yaml Hippo's entry in its
`content/hippos.mjs`, so `make site` copies around it and never deletes it.

Yaml Hippo has no desktop build of its own: **View Hippo**, the herd's shared
desktop app in the hippoherd repository, hosts it alongside Json Hippo. It
packages the same `website/yamlhippo/` that `make site` writes (minus
`about/`), so publishing to the site publishes to the app too. View Hippo
drives the page through `window.hippoViewer` (`src/js/viewhippo.js`):
`load`, `getText`, `setTheme`, and `exportAs("yaml" | "json")` — Yaml Hippo is
where the app's JSON ↔ YAML conversion happens, and `exportAs("json")` lists
what did not survive (anchors and aliases, comments, documents after the
first, non-string keys, custom tags). The page needs no network: jQuery falls
back to the bundled copy, and there are no fonts or requests to fetch.

## How it is built

- **No framework, no bundler.** HTML, CSS and class-based ES modules, loaded
  directly by the browser.
- **jQuery 4.0.0** (pinned, with an SRI hash, from cdnjs) for the tree and
  the filter. If the CDN is blocked, `app.js` loads the identical copy in
  `src/vendor/`.
- **No parsing library.** The YAML parser is hand-written, and there is no
  `JSON.parse` / `JSON.stringify` in `src/` either; ESLint enforces both.
  The tests use the [`yaml`](https://eemeli.org/yaml/) package (a dev
  dependency, never shipped) and `JSON.parse` as oracles.
- **The parser, smart paste, Format, Copy as JSON, tree search, linter,
  schema inference, the type catalogue and the diff engine are pure JS** — no
  DOM, no jQuery — so they run under `node --test`. ESLint gives those files
  no browser globals, so a stray `document` or `$` fails the lint.

### Layout

```
src/
  index.html              page shell: header, tabs, panels, status bar
  docs/index.html         the user guide and error reference
  css/app.css             both themes and every component (yellow brand, tag palette)
  css/guide.css           the user guide's layout
  js/
    app.js                wires the widgets together; owns the current parse
    viewhippo.js          window.hippoViewer: the API the View Hippo desktop app uses
    parser/
      scanner.js          character-by-character scanner: the indentation
                          stack, simple keys, every scalar style; positions on every token
      parser.js           libyaml-shaped state machine with explicit stacks;
                          builds one tree per document
      resolve.js          the YAML 1.2 core schema; exact JSON form of numbers
      errors.js           YamlHippoError and how tokens and characters are described
    yaml-tree.js          small helpers over the tree (aliases, children)
    yaml-emitter.js       Format: the tree written back as tidy YAML, comments kept
    json-export.js        Copy as JSON, and what does not survive it (lossiness)
    formatter.js          JSON pretty-print (for Copy as JSON and the schema)
    smart-paste.js        fix tabs, indentation, curly quotes, invisible characters
    json-path.js          write paths; read $.path filter queries
    text-view.js          Text tab: textarea, virtual gutter, error marker
    status-bar.js         the status bar: summary, or the error and its jump links
    tree-view.js          Tree tab: lazy jQuery tree, chips, legend, detail bar
    tree-search.js        the filter's search over the tree: text, regex, path, tag (pure)
    tree-filter.js        the filter bar (jQuery)
    tag-colors.js         one stable colour per custom tag name (pure)
    catalogue/
      infer-types.js      the Types tab's reference, unioned from every use (pure)
    types-view.js         Types tab: the type list and the selected type's reference
    schema-view.js        Schema tab: the inferred schema, read-only, and its options
    lint/                 warnings for valid but suspect YAML (pure)
      linter.js           runs the rules as the parser reads; collects warnings
      rules.js            the checks: 1.1 booleans and numbers, base 60,
                          versions, precision, duplicate keys and anchors, run-on values
    warnings-view.js      the list of warnings above the status bar
    schema/
      infer.js            a JSON Schema from a sample document (pure)
    numbers.js            a number's exact value, from its JSON text (pure)
    diff/                 the Diff tab's logic (pure)
      json-diff.js        semantic diff: entries by key, items by content
      reorder.js          the Reorder switch: one side in the other's order
      align.js            the two documents as side-by-side rows, block YAML included
      pane-model.js       a pane's text with its render-only rows, following edits
      session.js          parse, reorder, diff, align; keeps the last good result
    diff-view.js          Diff tab: Reorder, navigation, debounce, pane actions
    diff-pane.js          one Diff pane: textarea, gutter, row highlights
    settings.js           remembered preferences (localStorage)
    theme.js              applies the saved theme before first paint
    util.js
  vendor/jquery.min.js    local fallback for the CDN copy
  img/                    the Yaml Hippo mark (SVG, and a 512 px PNG)
test/
  *.test.js               scanner, parser, parser errors, emitter, JSON export,
                          smart paste, lint, catalogue, tree search, schema,
                          diff, diff alignment, diff session, the View Hippo API,
                          the YAML test suite
  fixtures/valid/         valid YAML (compared against the yaml package)
  fixtures/json-valid/    valid JSON (compared against JSON.parse: JSON is YAML)
  fixtures/invalid/       samples per error code; positions in invalid-expected.json
  fixtures/generate.js    the large (5 MB) documents, generated from a seed
scripts/
  browser.js              minimal headless-Chrome driver (Node built-ins only)
  screenshots.js          `make screenshots`
  serve.py                `make serve`: http.server with caching turned off;
                          `make debug`: and reloading pages as files change
  reload.js               the script `make debug` adds to the pages it serves
```

### Design notes

- **The indentation stack is the scanner's.** A dedent closes every block
  deeper than it; one that lands between two open blocks matches neither, and
  is reported with both levels and where they start. A line indented deeper
  than its siblings after a line that opens nothing is read by YAML as more of
  the value above — the classic silent mistake — and is reported in the same
  words when its `:` turns up.
- **Nothing recurses through the JS call stack.** The parser is a state
  machine with explicit stacks (as libyaml is), so 10,000 levels of nesting
  parse; Format, the tree search, Copy as JSON and the schema are iterative
  for the same reason.
- **The tree has Json Hippo's shape** (`kind`, `entries` / `items`, `start` /
  `end`), plus YAML's extras (`tag`, `anchor`, `style`, aliases), which is why
  Json Hippo's tree view, search, schema inference and diff engine work on it
  with small changes.
- **An alias is the anchored node itself, not a copy**, so the tree is a
  graph. Readers that need the content (schema, diff, Copy as JSON, the type
  catalogue) follow aliases within a budget, so a "billion laughs" document
  cannot hang the tab.
- **YAML 1.2, strictly typed; 1.1 surfaced.** Plain scalars are typed by the
  1.2 core schema only. The values a 1.1 parser would read differently are
  linter warnings, never silent coercions.
- **Conformance.** The parser passes every valid case of the official YAML
  test suite and rejects almost every invalid one; the few it accepts are
  listed, with reasons, in `test/yaml-suite.test.js`.
- **Tag colours without inline styles.** The page's CSP forbids inline
  styles, so each tag name hashes to one of twelve palette classes, which set
  only a hue; chips, tints and borders derive from it in both themes.
- **Positions are UTF-16 offsets** — the units a `<textarea>` uses — so an
  error's offset goes straight into `setSelectionRange`.

## Licence

GPL-3.0-or-later — see [LICENSE](LICENSE). jQuery is MIT; see [NOTICE](NOTICE).
