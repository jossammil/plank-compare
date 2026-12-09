# Plank Compare

Compare an original file against a revised file. Open [Plank Compare](https://jossammil.github.io/plank-compare/) to try a fictional example, then choose or drop a file in **File 1** and **File 2**. Each file opens a small preview so you can check the column names and values before choosing keys. **Open in Plank** shows the selected worksheet, complete table, or full text in Plank’s viewer. You can also open the differences or key issues there.

For tables, choose a shared key or combination of key columns when row order differs. Use **Compared fields** to select the fields that matter for this comparison. All non-key fields start selected, including fields present in only one file. The schema summary shows column changes independently of that selection.

- **Differences** shows changed values, type-only differences, and rows present in only one file.
- **All rows** includes unchanged rows and key issues. Use the agreement counts to jump to the paired rows in each category.
- **Files side by side** opens the complete selected inputs in two independent Plank viewers. Narrow screens show one file at a time.

**Total rows different** counts one row per changed pair, plus all rows present in only one file. Type-only differences and key issues have their own counts. A paired row's agreement score divides matching values by selected fields populated on at least one side. The optional Jaro–Winkler hint describes short text differences and leaves the row counts and pairing unchanged. [String distance reference](https://journal.r-project.org/articles/RJ-2014-011/)

| Mode | Inputs |
| --- | --- |
| Tables | Excel (.xlsx, .xlsm), CSV, TSV, Parquet, and RDS containing a data frame or tibble. Mixed table formats work. |
| Text | UTF-8 text, Word (.docx), and searchable PDF. Compare side by side or in a unified view. CSV and TSV can also be viewed as text. |

Excel and delimited files use the first row for headers. Delimited fields stay text, so a case ID such as `00123` keeps its zeroes. Values such as text `42` and number `42` agree while their data types are reported separately. Keys match on their text after trimming surrounding spaces.

Word and PDF comparison uses extracted text. PDF reading order can affect the displayed lines. Pages without extractable text are flagged, and an image-only PDF needs a searchable or OCR copy.

The site processes files in your browser. Browser RDS import downloads the pinned webR runtime on first use. All saved reviews open offline. Word and PDF text readers are bundled and load only when needed.

- **Save review** includes keys, selected fields, counts, and changed values or lines with context.
- **Save full comparison** includes both selected worksheets, tables, or extracted texts so the recipient can inspect the complete inputs and change comparison settings.
- The sun and moon button switches between Daylight and the amber-on-black Field Terminal theme.

A saved HTML file includes the data shown in the review or the full comparison. Open it by double-clicking the file. A standalone copy of the app is available on the [Releases page](https://github.com/jossammil/plank-compare/releases).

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

Use `scope = "full"` to include both inputs. The same function accepts data frames directly. A row key is suggested when the inputs have a recognized unique ID. Otherwise specify the shared keys or use `by = character()` to match by position. Optional readers are `readxl` for Excel, `officer` for Word, `pdftools` for PDF, and either `arrow` or `nanoparquet` for Parquet. The R Excel reader compares stored cell values; the browser reader also shows saved formula text. Details such as fonts and cell colors are outside the comparison.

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

`srcjs/engine.js` is the shared comparison engine. The build writes the Pages site to `dist/` and bundles the HTML viewer and JS engine into `inst/app/`, allowing the R package to install without Node. The app starts with a fictional example. The GitHub Actions workflow builds and publishes it from `main`.

The table and text comparison code was adapted from [DENR](https://github.com/jossammil/denr-app). The browser workbook and Parquet paths build on [Plank](https://github.com/jossammil/plank). The full Plank viewer is bundled from the pinned upstream build recorded in `srcjs/vendor/plank/VERSION.json` and starts when you open a preview. Browser document extraction uses [Mammoth](https://github.com/mwilliamson/mammoth.js) and [PDF.js](https://mozilla.github.io/pdf.js/). The package and viewer include the third-party license notices.
