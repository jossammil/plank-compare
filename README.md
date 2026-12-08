# Plank Compare

Compare an original file against a revised file. Open [Plank Compare](https://jossammil.github.io/plank-compare/) to try a fictional example, then choose or drop a file in **File 1** and **File 2**. Each file opens a small preview so you can check the column names and values before choosing keys. **Open in Plank** shows the selected worksheet, complete table, or full text in Plank’s viewer. You can also open the differences or key issues there.

For tables, choose a shared key or a combination of key columns when row order differs. The view reports added, removed, changed, and type-only rows. Records with missing or duplicate keys stay visible alongside the diff and are excluded from the matched and unmatched counts. Column names, order, and detected types have their own summary.

| Mode | Inputs |
| --- | --- |
| Tables | Excel (.xlsx, .xlsm), CSV, TSV, Parquet, and RDS containing a data frame or tibble. Mixed table formats work. |
| Text | UTF-8 text, including reports, Markdown, logs, scripts, and configuration files. Switch between side-by-side and unified views. CSV and TSV can also be viewed as text. |

Excel and delimited files use the first row for headers. Delimited fields stay text, so a case ID such as `00123` keeps its zeroes. The comparison preserves reported types while treating values such as text `42` and number `42` as equal. Keys match on their text after trimming surrounding spaces.

The site processes files in your browser. Browser RDS import downloads the pinned webR runtime on first use. All saved reviews open offline.

- **Save review** includes key settings, difference counts, and changed values or lines with context.
- **Save full comparison** includes both selected tables or texts so the recipient can adjust the match.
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
  file = "review.plank.html",
  open = FALSE
)
summary(comparison)
```

Use `scope = "full"` to include both inputs. The same function accepts data frames directly. A row key is suggested when the inputs have a recognized unique ID. Otherwise specify the shared keys or use `by = character()` to match by position. Optional readers are `readxl` for Excel and either `arrow` or `nanoparquet` for Parquet. The R Excel reader compares stored cell values; the browser reader also shows saved formula text. Details such as fonts and cell colors are outside the comparison.

From a shell or another tool that can call R:

```sh
Rscript -e 'plankcompare::plank_compare_cli()' original.csv routine.rds review.html case_id report_year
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

The table and text comparison code was adapted from [DENR](https://github.com/jossammil/denr-app). The browser workbook and Parquet paths build on [Plank](https://github.com/jossammil/plank). The full Plank viewer is bundled from the pinned upstream build recorded in `srcjs/vendor/plank/VERSION.json` and starts when you open a preview. The package and viewer include the third-party license notices.
