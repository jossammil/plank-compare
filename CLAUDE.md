# Plank Compare: notes for working on this repo

The README covers what the app does and how to use it. This file covers how the
repo is put together and the rules to keep when changing it.

## Layout

- `srcjs/` is the browser app: `index.html` (markup and all CSS), `app.js` (UI),
  `engine.js` (the comparison engine, shared with R), plus readers, exports and
  tests (`*.test.mjs`).
- `srcjs/build.mjs` bundles everything into one HTML file:
  - `dist/index.html` and `dist/plank-compare.plank.html`: the GitHub Pages
    build. These carry the demo files from `docs/examples/`
    (`classic_horror_catalog_v1.csv`, `v2.csv`) behind the
    "Try two classic horror film catalogs" link on the empty page.
  - `inst/app/index.html`, `inst/app/engine.js`, `inst/app/THIRD-PARTY.txt`:
    the R package's copy, without the demo files.
- `R/`, `tests/`, `man/`, `DESCRIPTION`: the `plankcompare` R package. It runs
  the same `engine.js` through V8, so new engine result fields reach R as-is.
- `srcjs/vendor/plank/`: the bundled Plank viewer (see below).
- `docs/examples/`: sample file pairs; `docs/screenshot.png`: the README image.

## Build and check

```sh
npm ci
npm test            # node --test srcjs/*.test.mjs
npm run build       # writes dist/ and inst/app/
```

- `dist/` is git-ignored. `inst/app/` is committed, and CI fails if it doesn't
  match a fresh build, so run `npm run build` and commit `inst/app/` with any
  `srcjs/` change.
- `tests/compare.R` needs the package installed; run it through
  `R CMD check`. To check only tracked files, copy them to a scratch folder
  first: `git ls-files -z | xargs -0 -I{} rsync -R {} <scratch>/src/`, then
  `R CMD build --no-build-vignettes src` and `R CMD check --no-manual plankcompare_*.tar.gz`.
- The README screenshot is the empty page at 1100×280, 1x scale:
  `"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --disable-gpu --hide-scrollbars --window-size=1100,280 --screenshot=docs/screenshot.png "file://$PWD/dist/index.html"`.
- `.claude/launch.json` serves `dist/` on port 8765 for a browser preview.
- GitHub Actions (`.github/workflows/pages.yml`) tests, builds, runs
  `R CMD check`, and publishes `dist/` to GitHub Pages from `main`.

## Rules

- **Privacy:** the page is local-only. The Content Security Policy allows one
  connection (`https://webr.r-wasm.org`, for `.rds` files). Keep icons as inline
  SVG, set dynamic styles through `element.style`, and add no network calls.
- **Browser storage:** every key the app writes starts with `plank-compare-`
  (`srcjs/local-data.js`). Give a new key a label in `labels` there, so the
  Local panel lists it and Reset clears it.
- **Sizes:** header and toolbar buttons are 28px, or 32px on touch screens
  (`@media (pointer: coarse)`), above the WCAG 2.2 minimum of 24px.
- The app opens blank; only the Pages build offers the demo link.
- Keep the repo free of private or confidential information. Sample data is
  fictional and says so in the README.
- `.claude/` and `archive/` are local only; don't commit them.
- Work on a branch and open a pull request; the owner merges. Ask before
  pushing to `main`, changing GitHub topics, or creating or editing releases.

## The bundled Plank viewer

`srcjs/vendor/plank/` holds a copy of [Plank](https://github.com/jossammil/plank)'s
built files. `VERSION.json` records the version and commit. To update it from a
Plank checkout:

1. Copy `inst/htmlwidgets/lib/plank/plank-core.js` and `plank.css`,
   `inst/COPYRIGHTS` (as `COPYRIGHTS`) and `LICENSE` into `srcjs/vendor/plank/`.
2. Update `version`, `commit`, `dirty` and `syncedAt` in `VERSION.json`.
3. Read Plank's `NEWS.md`, rebuild, test, and check the viewer in the browser.

`srcjs/plank-preview.js` uses Plank's embedding API (apiVersion 1, Plank 0.15+):
`Plank.mount(el, { title, theme, minimal: true }, { storagePrefix, remember: false, allowOpen: false })`,
then `openTable()` and `setTheme()` on the returned handle. With
`remember: false` Plank saves nothing in the browser, so the viewer always opens
with just the table in its plain `classic` or `dark` theme. Don't use
`el.pqshell` or `el.plank`; they are Plank internals.

## Open items

- Publish the v0.3.0 release, drafted on GitHub, once this version is on
  `main`. For later releases, bump `DESCRIPTION` and `package.json`, attach
  `dist/plank-compare.plank.html` and the `R CMD build` tarball.
- "Block network" support in Firefox and Safari.
- Check the `.docx` export in Microsoft Word.
- An "include unchanged-row summary" export option.
- Markdown, text and CSV export from R.
- A shared "local kit" (badge and Reset) for Plank, denr and other local-first
  apps; Plank 0.15 now offers `Plank.ui` with the same icons.
