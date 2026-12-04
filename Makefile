# ─────────────────────────────────────────────────────────────────────────────
#  YamlHippo – a YAML viewer that tells you exactly where it broke
#  Static single-page web app (HTML + CSS + vanilla ES modules, no bundler),
#  published at hippoherd.com/yamlhippo/ and hosted by the herd's desktop app
# ─────────────────────────────────────────────────────────────────────────────
#
# Recipes stick to POSIX sh and to what GNU make 3.81 (the one macOS ships)
# understands, so every target runs unchanged on macOS and Linux.
#
# YamlHippo has no desktop build of its own: ViewHippo, the herd's shared
# desktop app in the hippoherd repository, hosts it. See `site` below.

WORKSPACE := $(realpath $(dir $(realpath $(firstword $(MAKEFILE_LIST)))))
SRC_DIR   := $(WORKSPACE)/src
DIST_DIR  := $(WORKSPACE)/dist
BUILD_DIR := $(WORKSPACE)/build

PORT      ?= 8080
SITE_PORT ?= 8791

# A checkout of jfigge/hippoherd. The app is published at
# hippoherd.com/yamlhippo/: `make site` copies dist/ into its website/yamlhippo/.
HIPPOHERD ?= $(WORKSPACE)/../hippoherd

# hippoherd's own page ABOUT YamlHippo lives in the same directory as the
# app, at website/yamlhippo/about/. It is generated there by hippoherd (`page`
# in its content/hippos.mjs), so the copy below must leave it alone: an
# rsync --delete of dist/ would remove it.
HIPPOHERD_PAGE := /about/

# The official YAML test suite, for `make suite` (not needed by `make check`).
SUITE_REPO := https://github.com/yaml/yaml-test-suite
SUITE_REF  := data-2022-01-17
SUITE_DIR  := $(BUILD_DIR)/yaml-test-suite

NODE_BIN  := $(WORKSPACE)/node_modules/.bin
HTML      := src/index.html src/docs/index.html

.DEFAULT_GOAL := help

.PHONY: help install serve debug test lint validate check dist clean fixtures suite screenshots site preview-site release

help:
	@echo ""
	@echo "  YamlHippo — a YAML viewer that tells you exactly where it broke"
	@echo ""
	@echo "  Targets:"
	@echo "    help          List these targets (the default)"
	@echo "    install       Install the dev tooling (npm ci): eslint, html-validate, and"
	@echo "                  the yaml package (the tests' oracle — never shipped)"
	@echo "    serve         Serve src/ at http://localhost:$(PORT)  (PORT=…)"
	@echo "    debug         serve, opened in the browser, reloading as src/ changes  (PORT=…)"
	@echo "    test          Unit tests (node --test, no framework)"
	@echo "    lint          ESLint over src/js, test and scripts"
	@echo "    validate      html-validate over the app page and the user guide"
	@echo "    check         lint + validate + test, and the CHANGELOG.md format"
	@echo "    dist          Copy src/ to dist/, ready to publish (no bundling)"
	@echo "    clean         Remove dist/ and build/"
	@echo ""
	@echo "  Extras:"
	@echo "    fixtures      Write the large generated fixtures to test/fixtures/large/"
	@echo "    suite         Run the parser against the official YAML test suite"
	@echo "                  (fetched into build/ on first use)"
	@echo "    screenshots   Render the mark's PNG, and drive the app in headless Chrome"
	@echo "                  for screenshots in build/screenshots/ (needs Chrome)"
	@echo "    site          Publish: check, then copy the app into a hippoherd"
	@echo "                  checkout's website/yamlhippo/  (HIPPOHERD=…, default ../hippoherd)"
	@echo "    release       VERSION=x.y.z: stamp CHANGELOG.md, bump package.json, commit,"
	@echo "                  tag v<x.y.z> and push  (YES=1 skips the question)"
	@echo "    preview-site  Serve a hippoherd checkout with this app in it, at"
	@echo "                  http://localhost:$(SITE_PORT)/  — before running make site"
	@echo ""

# ── Releasing ────────────────────────────────────────────────────────────────
# `make release VERSION=x.y.z`: CHANGELOG.md's Unreleased section becomes the
# version's (scripts/changelog.sh, the herd's stamper — the same file as in
# jfigge/hippoherd), package.json takes the version, and the two are committed
# as "Release vx.y.z", tagged and pushed. Yaml Hippo has no installers of its own
# — on the desktop it ships inside View Hippo, released from hippoherd — so the
# release is the tag and the changelog: hippoherd.com reads CHANGELOG.md for
# Yaml Hippo's "What's changed" on its next deploy. Publish the app itself with
# `make site` as before. YES=1 skips the question.
MAIN_BRANCH ?= main

release:
	@set -e; \
	NEW="$(VERSION)"; \
	if ! printf '%s' "$$NEW" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+$$'; then \
		echo "Usage: make release VERSION=x.y.z   (got '$$NEW')"; exit 1; \
	fi; \
	CURRENT=$$(node -p "require('./package.json').version"); \
	if ! node -e 'const [a, b] = process.argv.slice(1).map((v) => v.split(".").map(Number)); \
		for (let i = 0; i < 3; i++) if (a[i] !== b[i]) process.exit(b[i] > a[i] ? 0 : 1); \
		process.exit(1);' "$$CURRENT" "$$NEW"; then \
		echo "$$NEW is not above the current version, $$CURRENT."; exit 1; \
	fi; \
	BRANCH=$$(git rev-parse --abbrev-ref HEAD); \
	if [ "$$BRANCH" != "$(MAIN_BRANCH)" ]; then \
		echo "Releases are cut from $(MAIN_BRANCH); this is $$BRANCH."; exit 1; \
	fi; \
	if [ -n "$$(git status --porcelain --untracked-files=no)" ]; then \
		echo "Uncommitted changes: commit or stash them first."; git status --short --untracked-files=no; exit 1; \
	fi; \
	sh scripts/changelog.sh pending; \
	echo "Fetching origin…"; \
	git fetch --quiet --tags origin; \
	if git rev-parse -q --verify "refs/tags/v$$NEW" >/dev/null; then \
		echo "Tag v$$NEW already exists."; exit 1; \
	fi; \
	if ! git merge-base --is-ancestor "origin/$(MAIN_BRANCH)" HEAD; then \
		echo "$(MAIN_BRANCH) is behind origin (or has diverged): pull first."; exit 1; \
	fi; \
	echo ""; \
	echo "  Yaml Hippo $$CURRENT → $$NEW"; \
	echo "  Check, stamp CHANGELOG.md, commit \"Release v$$NEW\", tag v$$NEW, push $(MAIN_BRANCH) and the tag."; \
	echo ""; \
	if [ "$(YES)" != "1" ]; then \
		printf "Release v$$NEW? [y/N] "; read ans; \
		case "$$ans" in y|Y|yes|YES) ;; *) echo "Not released."; exit 1 ;; esac; \
	fi; \
	$(MAKE) -s check || { echo "Checks failed: nothing was changed."; exit 1; }; \
	sh scripts/changelog.sh release "$$NEW"; \
	npm version "$$NEW" --no-git-tag-version --allow-same-version >/dev/null; \
	git add CHANGELOG.md package.json package-lock.json; \
	git commit -q -m "Release v$$NEW"; \
	git tag -a "v$$NEW" -m "Yaml Hippo $$NEW"; \
	echo "Pushing $(MAIN_BRANCH) and v$${NEW}…"; \
	if ! git push -q --atomic origin "$(MAIN_BRANCH)" "v$$NEW"; then \
		echo ""; \
		echo "The push failed, so nothing was released. The commit and tag are local:"; \
		echo "  retry:  git push --atomic origin $(MAIN_BRANCH) v$$NEW"; \
		echo "  undo:   git tag -d v$$NEW && git reset --hard HEAD~1"; \
		exit 1; \
	fi; \
	echo "  → v$$NEW: tagged and pushed; hippoherd.com lists it on its next deploy"

# npm ci only re-runs when the lockfile changes; the touch stops make from
# re-running it because node_modules/ is older than package-lock.json.
node_modules: package.json package-lock.json
	npm ci
	@touch node_modules

install: node_modules

# scripts/serve.py is `python3 -m http.server` plus Cache-Control: no-store,
# so a plain reload always runs the modules on disk, never a cached copy.
serve:
	python3 scripts/serve.py $(PORT) "$(SRC_DIR)"

# `serve`, opened in the browser, and reloading the page whenever a file under
# src/ changes. The reload script is added as pages are served: src/ has none.
debug:
	python3 scripts/serve.py --reload --open $(PORT) "$(SRC_DIR)"

test: node_modules
	node --test test/*.test.js

lint: node_modules
	"$(NODE_BIN)/eslint" src/js test scripts

validate: node_modules
	"$(NODE_BIN)/html-validate" $(HTML)

check: lint validate test
	sh scripts/changelog.sh check

dist: clean
	mkdir -p "$(DIST_DIR)"
	cp -R "$(SRC_DIR)/." "$(DIST_DIR)/"
	@echo "dist/ is ready to publish."

clean:
	rm -rf "$(DIST_DIR)" "$(BUILD_DIR)"

fixtures: node_modules
	node test/fixtures/generate.js test/fixtures/large

# Fetched once into build/ (git-ignored); test/yaml-suite.test.js skips
# itself unless YAML_TEST_SUITE points at a checkout.
suite: node_modules
	@test -d "$(SUITE_DIR)" || git clone --quiet --depth 1 --branch "$(SUITE_REF)" "$(SUITE_REPO)" "$(SUITE_DIR)"
	YAML_TEST_SUITE="$(SUITE_DIR)" node --test test/yaml-suite.test.js

screenshots: node_modules
	node scripts/screenshots.js

# Publish the app to hippoherd.com/yamlhippo/. hippoherd's generator never
# writes website/yamlhippo/index.html — YamlHippo's entry in its
# content/hippos.mjs puts the page about it at /yamlhippo/about/ and names
# /yamlhippo/ as the app — so the copy made here is the only source of the
# app: --delete keeps it an exact mirror of dist/, except for that page
# (HIPPOHERD_PAGE, above), and `check` runs first so a red build never reaches
# the site. Commit and push in hippoherd afterwards; its CI deploys on push.
#
# The same copy is what ViewHippo, the herd's desktop app (built in
# hippoherd), ships: it packages website/yamlhippo/ minus about/, and drives
# the page through window.hippoViewer (src/js/viewhippo.js). So this one step
# publishes to the site and to the app; there is no second copy to make.
site: check dist
	@test -d "$(HIPPOHERD)/website" || { echo "No hippoherd checkout at $(HIPPOHERD) — set HIPPOHERD=…"; exit 1; }
	mkdir -p "$(HIPPOHERD)/website/yamlhippo"
	rsync -a --delete --exclude .DS_Store --exclude "$(HIPPOHERD_PAGE)" "$(DIST_DIR)/" "$(HIPPOHERD)/website/yamlhippo/"
	@echo "Published to $(HIPPOHERD)/website/yamlhippo/ — review, commit and push it in hippoherd."

# The whole hippoherd site with this build of the app in it — the index card,
# the page about the app, and the app — without touching the hippoherd checkout.
preview-site: dist
	@test -d "$(HIPPOHERD)/website" || { echo "No hippoherd checkout at $(HIPPOHERD) — set HIPPOHERD=…"; exit 1; }
	rm -rf "$(BUILD_DIR)/site"
	mkdir -p "$(BUILD_DIR)/site"
	cp -R "$(HIPPOHERD)/website/." "$(BUILD_DIR)/site/"
	rsync -a --delete --exclude .DS_Store --exclude "$(HIPPOHERD_PAGE)" "$(DIST_DIR)/" "$(BUILD_DIR)/site/yamlhippo/"
	@echo "hippoherd with this YamlHippo at http://localhost:$(SITE_PORT)/  (app at /yamlhippo/, its page at /yamlhippo$(HIPPOHERD_PAGE))"
	python3 scripts/serve.py $(SITE_PORT) "$(BUILD_DIR)/site"
