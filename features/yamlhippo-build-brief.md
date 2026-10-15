# YamlHippo — Build Brief

## What this is
YamlHippo is a YAML viewer for the Hippo family, built as the **spitting image of
JsonHippo**. Same shape: a single hosted web page on hippoherd.com, a hand-written
character-walking parser (NOT a library), light makefiles and docs. It ships inside
the shared **ViewHippo** desktop app alongside JsonHippo.

Mirror JsonHippo's structure, conventions, and build setup wherever possible. When in
doubt, do what JsonHippo does.

## Branding
- Yellow theme / yellow-backgrounded hippo (the "Y" → yellow).

## Architecture notes
- JSON and YAML share a **common tree model** so the two viewers can diff and convert
  against the same structure. Parse YAML into that shared tree representation.
- The parser is hand-written, walking the input character by character, so it can
  report the **exact location** of an error. This matters more for YAML than JSON
  because whitespace is significant.

---

## Phase 1 — Core parser + tree view (MVP)
The minimum that makes YamlHippo useful. Most users only need this.

1. **Hand-written YAML parser** into the shared tree model. It must track an
   **indentation stack**, not just brace nesting; a dedent closes blocks.
2. **Exact error reporting** — on an invalid document, report the precise line/column
   and the reason. Indentation mismatches ("indented 3 spaces but siblings use 2")
   are the headline error message.
3. **Filterable tree view** (reuse JsonHippo's, jQuery).
4. **Flow style** (inline JSON-ish `{}`/`[]`) accepted — so valid JSON parses as
   valid YAML.
5. The standard hosted web page, light makefiles/validation, light docs.

## Phase 2 — Full YAML language coverage
6. **Anchors & aliases** — resolve at parse time, but keep anchor identity in the
   tree (show "alias to X", don't silently duplicate).
7. **Multi-document streams** (`---` separator) — a document switcher, each doc its
   own tree.
8. **Block scalars** — literal `|` and folded `>`, with chomping indicators.
9. **Tags** — honour standard `!!`-tags (e.g. `!!str` forces string). Custom
   `!`-tags (e.g. `!Person`, `!Ref`) are parsed and preserved but not acted on.

## Phase 3 — Smart paste + linter
10. **Smart paste** repointed at YAML's problems: tabs-vs-spaces, inconsistent
    indentation, smart quotes pasted from docs.
11. **Linter warnings** behind a toggle checkbox. Catch duplicate keys, plus
    **type-coercion traps** surfaced rather than silently coerced: the "Norway
    problem" (`no` → false), sexagesimal numbers, unquoted versions becoming floats.

## Phase 4 — Custom-tag highlighting
12. Any node carrying a **custom tag** gets a visual treatment: a background tint /
    left border bracketing its subtree, plus a small **badge chip** showing the tag
    name (`!Person`, `!Ref`).
13. **Colour badges consistently per tag name** so the eye can track all `!Ref` nodes
    in a big file. Offer a **legend**, and let the existing filter **filter by tag**
    ("show all `!Ref` nodes").
14. The same highlight also marks nodes that **won't survive JSON conversion** cleanly.

## Phase 5 — Custom-type reference catalogue
15. A **panel/tab** that, for every custom tag found, **unions all its uses** into an
    inferred reference doc for that type: which fields always appear vs are optional,
    and each field's type. Flag inconsistencies (e.g. `age` sometimes a number,
    sometimes a string).
16. Types listed down one side; the selected type's reference beside it. Clicking a
    type **lights up its nodes** in the tree.
17. Explicitly tagged types only for now. (Profiling repeated **untagged** structures
    is a separate, later feature — do not build it here.)

## Phase 6 — Schema + diff
18. **Schema inference** — infer a JSON Schema from the sample (same as JsonHippo).
19. **Diff mode** comparing two YAML blobs on the shared tree, **array order
    irrelevant**.

---

## Explicitly OUT of scope
- **No document-type recognition / plugin system.** Do NOT build tailored views for
  OpenAPI/Swagger, Kubernetes, Ansible, etc. This was considered and **dropped**:
  the work concentrates in a narrow-audience long tail, and those formats already
  have better native tooling. YamlHippo is the best **generalist** viewer, not a
  specialist. (Live API calls, if ever wanted, belong in RestHippo, not here.)
- No shareable-URL feature (doesn't fit the static single-page model).

## ViewHippo viewer API + YAML emitter
Required for YamlHippo to work inside the ViewHippo app. See the ViewHippo brief,
"Artifact & viewer contract".
- Implement `window.hippoViewer` with
  `formats: { reads: ["yaml", "json"], writes: ["yaml", "json"] }`.
- **YAML emitter** (block style) from the shared tree: `exportAs("yaml")`. This is
  also how JSON→YAML happens. The app loads the JSON text into YamlHippo (valid
  JSON is valid YAML), then asks for YAML.
- **YAML→JSON**: `exportAs("json")` returns `{ text, dropped }`. `dropped` lists
  what didn't survive (anchors/aliases expanded, comments, documents after the
  first in a stream, non-string keys stringified, custom tags), with a location
  for each.
- Keep `localStorage` keys prefixed `yamlhippo.`, and keep a local fallback for
  anything fetched from a CDN (the app is offline).

## Deploy
- `make site` must update **both** the hippoherd.com web page **and** push the built
  bundle into the **ViewHippo** app (see the ViewHippo brief). See the separate
  ViewHippo brief for how the app consumes it.
