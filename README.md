# Plank Compare

Compare an original file against a revised file, in your browser, with nothing uploaded.

![Plank Compare ready for two files, with the local badge and the Export, Reset and theme icons in the header](docs/screenshot.png)

## Privacy

Plank Compare is one HTML page that reads your files inside the browser tab. It has no server and no upload feature. The page's security policy allows one outside connection: the [webR](https://docs.r-wasm.org/webr/latest/) runtime, which is downloaded only when you open an `.rds` file.

The **local** badge (a shield) in the header shows what the page has contacted and stored since it loaded. It can also save the app as one HTML file for offline use, or block every connection until the page reloads. The badge is experimental: it's offered in good faith but may not catch everything, so your browser's developer tools (the Network tab) remain the full record. A standalone copy of the app is also on the [Releases page](https://github.com/jossammil/plank-compare/releases).

**Reset** (the circular arrow) clears the open files, comparison settings, and everything the app stored in your browser (your theme and display choices), then shows a blank page. Files you exported aren't affected.

## Using it

Open [Plank Compare](https://jossammil.github.io/plank-compare/), then choose or drop a file in **File 1** and **File 2**. Each file opens a small preview so you can check the column names and values before choosing keys. **Open in Plank** shows the selected worksheet, complete table, or full text in Plank’s viewer. You can also open the differences (the arrow icon beside the view tabs) or key issues there. The viewer always opens with just the table, in a plain light or dark theme to match the page; its corner button brings back the toolbar and column list. Nothing you change in the viewer is saved in your browser.

For tables, choose a shared key or combination of key columns when row order differs. Use **Compared fields** to select the fields that matter for this comparison. All non-key fields start selected, including fields present in only one file. The schema summary shows column changes independently of that selection.

- **Differences** shows changed values, type-only differences, and rows present in only one file.
- **All rows** includes unchanged rows and key issues.
- **Side by side** opens the complete selected inputs in two independent Plank viewers. Narrow screens show one file at a time.

Below the tabs, a **similarity score** gives the share of compared values that match, counting rows present in only one file as fully different. A bar and legend break the rows down into matching, partly changed, completely different, only in File 1, and only in File 2; click a legend entry to show just those rows, and click it again to clear the filter. Type-only differences and key issues have their own counts. For text, the score is the share of unchanged lines: twice the unchanged lines divided by all lines in both files. The count on the **Differences** tab is one row per changed pair, plus all rows present in only one file. The percent button beside the view tabs hides or shows the score, the bar, and the per-row match counts; the legend stays, because it holds the filters. For tables, two more buttons there show each row's key, status, and position either in a column beside its fields or as a subheader above them. On phones, rows always use subheaders. The app remembers these choices in your browser. A paired row's agreement score divides matching values by selected fields populated on at least one side. The optional Jaro–Winkler hint describes short text differences and leaves the row counts and pairing unchanged. With it on, a second score also gives partial credit to text values that are at least 85% alike, such as typos. [String distance reference](https://journal.r-project.org/articles/RJ-2014-011/)

| Mode | Inputs |
| --- | --- |
| Tables | Excel (.xlsx, .xlsm), CSV, TSV, Parquet, and RDS containing a data frame or tibble. Mixed table formats work. |
| Text | UTF-8 text, Word (.docx), and searchable PDF. Compare side by side or in a unified view. CSV and TSV can also be viewed as text. |

Excel and delimited files use the first row for headers. Delimited fields stay text, so a case ID such as `00123` keeps its zeroes. Values such as text `42` and number `42` agree while their data types are reported separately. Keys match on their text after trimming surrounding spaces.

Word and PDF comparison uses extracted text. PDF reading order can affect the displayed lines. Pages without extractable text are flagged, and an image-only PDF needs a searchable or OCR copy.

Word and PDF text readers are bundled and load only when needed.

**Export** in the header saves a report of the comparison:

- **Print or save as PDF** opens your browser's print dialog with a printable report.
- **Word document (.docx)**, **Markdown (.md)**, and **Plain text (.txt)** contain the files, settings, summary counts, every difference, and key issues. For tables, **List unchanged rows in these reports** adds how many rows match, and which (the first 1,000).
- **Differences as CSV** has one row per changed field or text line.
- **Interactive review (.html)** includes keys, selected fields, counts, and changed values or lines with context.
- **Full comparison with both files (.html)** includes both selected worksheets, tables, or extracted texts so the recipient can inspect the complete inputs and change comparison settings.

A saved HTML file includes the data shown in the review or the full comparison, and opens offline by double-clicking. The moon and sun button switches between Daylight and the amber-on-black Field Terminal theme.

### Try the examples

On the [online demo](https://jossammil.github.io/plank-compare/), **Try two classic horror film catalogs** under the file cards loads the first pair below. [docs/examples](docs/examples) has three pairs of files to try:

- **[classic_horror_catalog_v1.csv](docs/examples/classic_horror_catalog_v1.csv) and [classic_horror_catalog_v2.csv](docs/examples/classic_horror_catalog_v2.csv)**: a film archive's catalog before and after a review. It shows corrected years and credits, a reused ID (completely different), a film withdrawn and two added, and a romanized name (Ishiro, Ishirō) that the Jaro–Winkler option counts as a close match.
- **[plush_inventory_march.csv](docs/examples/plush_inventory_march.csv) and [plush_inventory_april.csv](docs/examples/plush_inventory_april.csv)**: a toy shop's stock list. The app matches rows by `id` and shows partly changed rows, a reused ID (completely different), rows only in one file, and a misspelled name that the Jaro–Winkler option counts as a close match.
- **[closing_checklist_v1.txt](docs/examples/closing_checklist_v1.txt) and [closing_checklist_v2.txt](docs/examples/closing_checklist_v2.txt)**: a short text file with edited, removed, and added lines.

The film archive is fictional: its formats, conditions and copy counts are invented, and runtimes vary between cuts of these films. The other pairs are fan-made, fictional samples. The shop, prices, stock counts, and checklist are invented. Character names from Poppy Playtime and Five Nights at Freddy's belong to their owners, and this project isn't affiliated with either game.

## From R

Install the package from this repository. R 4.2 or newer is required; the built viewer ships with the package.

```r
remotes::install_github("jossammil/plank-compare")
library(plankcompare)

comparison <- plank_compare(
  "original.parquet",
  "routine.rds",
  by = c("case_id", "report_year"),
  fields = c("status", "notes"),
  text_similarity = TRUE,
  file = "review.plank.html",
  open = FALSE
)
summary(comparison)
```

The extension of `file` sets what is saved: `.md` or `.txt` for the same reports as the browser's Export menu (`unchanged = TRUE` adds the rows that match), `.csv` for the differences as a table, and anything else for the interactive HTML file.

`summary()` returns the similarity score (percent) and the row counts. Use `scope = "full"` to include both inputs. The same function accepts data frames directly. A row key is suggested when the inputs have a recognized unique ID. Otherwise specify the shared keys or use `by = character()` to match by position. Optional readers are `readxl` for Excel, `officer` for Word, `pdftools` for PDF, and either `arrow` or `nanoparquet` for Parquet. The R Excel reader compares stored cell values; the browser reader also shows saved formula text. Details such as fonts and cell colors are outside the comparison.

From a shell or another tool that can call R:

```sh
Rscript -e 'plankcompare::plank_compare_cli()' original.csv routine.rds review.html case_id report_year --field=status --field=notes --text-similarity
```

## Build and check

```sh
npm ci
npm test
npm run build
R CMD build .
R CMD check --no-manual plankcompare_*.tar.gz
```

`srcjs/engine.js` is the shared comparison engine. The build writes the Pages site to `dist/` and bundles the HTML viewer and JS engine into `inst/app/`, allowing the R package to install without Node. The app starts blank; the Pages build also offers the horror film demo files, which the package's copy leaves out. The GitHub Actions workflow builds and publishes it from `main`. [CLAUDE.md](CLAUDE.md) has notes on the repo's layout and rules, and how to update the bundled Plank viewer.

The table and text comparison code was adapted from [DENR](https://github.com/jossammil/denr-app). The browser workbook and Parquet paths build on [Plank](https://github.com/jossammil/plank). The full Plank viewer is bundled from the pinned upstream build recorded in `srcjs/vendor/plank/VERSION.json` and starts when you open a preview. Browser document extraction uses [Mammoth](https://github.com/mwilliamson/mammoth.js) and [PDF.js](https://mozilla.github.io/pdf.js/). The package and viewer include the third-party license notices.
