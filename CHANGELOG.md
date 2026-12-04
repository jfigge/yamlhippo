# Changelog

One line per change, newest first: add it under Unreleased in the
commit that makes the change. `make release VERSION=x.y.z` turns Unreleased
into that version's section, and hippoherd.com shows every version from 1.0.0.

## Unreleased

- `make release` moves the Unreleased lines into the version's own section
- `make debug`: the app in the browser, reloading as `src/` changes
- Find, Find Next, Find Previous and Replace, in ViewHippo's Edit menu and on the web: match case, regular expressions
- In ViewHippo, a file changed on disk is noticed: Reload, Merge or Compare, with Undo and Sync
- Save from Diff saves what it shows

## 1.0.0 — 2026-11-30

- Version 1.0.0, and this changelog
- c0ca0c6 Open on the tab last used
- 5b06e50 Test theme.js: the saved theme and ViewHippo's host chrome
- 132646d ViewHippo host chrome, About and change notices
- 32214d3 Added CI
- 5b8e823 Added the features dir
- 81007d8 Implementation of YamlHippo, a complementary app to JsonHippo
- ed0c776 YamlHippo: a YAML viewer that tells you exactly where it broke
