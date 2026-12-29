library(plankcompare)

folder <- tempfile("plank-check-")
dir.create(folder)
old <- data.frame(case_id = c("001", "002", "003"), year = c(2026L, 2026L, 2025L),
  text = c("pending", "reviewed", "unchanged"), n = c(42L, 17L, 9L))
new <- old[c(2, 1, 3), ]
new$text[2] <- "</script> new"
new$n <- as.double(new$n)
rds <- file.path(folder, "output.rds")
saveRDS(new, rds)
file <- file.path(folder, "review.html")
result <- plank_compare(old, rds, by = c("case_id", "year"), file = file, open = FALSE)
stopifnot(identical(summary(result)[["changed"]], 1L), identical(summary(result)[["type"]], 2L))
html <- paste(readLines(file, warn = FALSE), collapse = "\n")
stopifnot(grepl(r"(\u003c/script>)", html, fixed = TRUE))
stopifnot(grepl('"scope":"review"', html, fixed = TRUE))
stopifnot(!grepl('"data":[{"columns"', html, fixed = TRUE))

csv <- file.path(folder, "older.csv")
write.csv(old, csv, row.names = FALSE)
mixed <- plank_compare(csv, rds, by = "case_id", open = FALSE)
stopifnot(summary(mixed)[["changed"]] == 1L, summary(mixed)[["type"]] == 2L)
if (requireNamespace("arrow", quietly = TRUE)) {
  parquet <- file.path(folder, "older.parquet")
  arrow::write_parquet(old, parquet)
  mixed <- plank_compare(parquet, rds, by = "case_id", open = FALSE)
  stopifnot(summary(mixed)[["changed"]] == 1L)
}

one <- file.path(folder, "old.md")
two <- file.path(folder, "new.log")
writeLines(c("header", "Before"), one)
writeLines(c("header", "After"), two)
text <- plank_compare(one, two, open = FALSE)
stopifnot(identical(unname(summary(text)), c(50L, 1L, 1L)))

single <- data.frame(id = "001", value = 1L)
revised <- data.frame(id = "001", value = 1)
one_row <- plank_compare(single, revised, by = "id", open = FALSE)
stopifnot(summary(one_row)[["type"]] == 1L, summary(one_row)[["key_issues"]] == 0L)
stopifnot(identical(unlist(one_row$result$rowCounts), c(1L, 1L)))
empty <- plank_compare(single[FALSE, ], revised[FALSE, ], by = "id", open = FALSE)
stopifnot(identical(unlist(empty$result$rowCounts), c(0L, 0L)))

scoped <- plank_compare(
  data.frame(id = "01", name = "Martha", status = "Open", ignored = "before"),
  data.frame(id = "01", name = "Marhta", status = "Open", ignored = "after"),
  by = "id", fields = c("name", "status"), text_similarity = TRUE, open = FALSE
)
stopifnot(summary(scoped)[["partial"]] == 1L, summary(scoped)[["different"]] == 1L)
stopifnot(summary(scoped)[["similarity"]] == 50L, scoped$result$similarity$near == 98L)
stopifnot(scoped$result$entries[[1L]]$fields[[1L]][[5L]] == 96L)
stopifnot(identical(unlist(scoped$result$fields), c("name", "status")))
headers_only <- plank_compare(single, revised, by = "id", fields = character(), open = FALSE)
stopifnot(summary(headers_only)[["unscored"]] == 1L, summary(headers_only)[["different"]] == 0L)
stopifnot(is.na(summary(headers_only)[["similarity"]]))

if (requireNamespace("officer", quietly = TRUE)) {
  word <- file.path(folder, "report.docx")
  doc <- officer::body_add_par(officer::read_docx(), "Report")
  doc <- officer::body_add_par(doc, "Status changed")
  print(doc, target = word)
  text_file <- file.path(folder, "report.txt")
  writeLines(c("Report", "", "Status pending"), text_file)
  compared <- plank_compare(text_file, word, open = FALSE)
  stopifnot(identical(unname(summary(compared)[c("added", "removed")]), c(1L, 1L)))
}
if (requireNamespace("pdftools", quietly = TRUE)) {
  pdf <- file.path(folder, "report.pdf")
  grDevices::pdf(pdf, width = 6, height = 5)
  graphics::plot.new()
  graphics::text(.5, .6, "Status changed")
  graphics::plot.new()
  grDevices::dev.off()
  text_file <- file.path(folder, "report.txt")
  writeLines("Status pending", text_file)
  review <- file.path(folder, "pdf-review.html")
  compared <- plank_compare(text_file, pdf, file = review, open = FALSE)
  stopifnot(identical(unname(summary(compared)[c("added", "removed")]), c(1L, 1L)))
  stopifnot(any(grepl('"missingPages":[2]', readLines(review), fixed = TRUE)))
}

# Reports by file extension
reported <- function(extension, ..., original = old, revised = new) {
  path <- file.path(folder, paste0("report-", length(list.files(folder)), ".", extension))
  made <- plank_compare(original, revised, ..., file = path, open = FALSE)
  stopifnot(identical(made$file, normalizePath(path, winslash = "/")))
  readLines(path, warn = FALSE, encoding = "UTF-8")
}
refused <- function(...) inherits(try(plank_compare(old, new, by = "case_id", open = FALSE, ...), silent = TRUE), "try-error")
markdown <- reported("md", by = "case_id")
stopifnot(markdown[1L] == "# Plank Compare report", any(grepl("with the plankcompare R package.", markdown, fixed = TRUE)))
stopifnot(any(grepl("| text | pending (Text) |", markdown, fixed = TRUE)), !any(grepl("Unchanged rows", markdown)))
same <- old
same$text[1L] <- "changed"
plain <- reported("txt", by = "case_id", unchanged = TRUE, revised = same)
at <- which(plain == "Unchanged rows")
stopifnot(length(at) == 1L, grepl("^2 of 3 paired rows", plain[at + 2L]), plain[at + 3L] == "002, 003")
differences <- utils::read.csv(text = sub("^\ufeff", "", reported("csv", by = "case_id")), check.names = FALSE)
stopifnot(identical(names(differences)[1:3], c("Status", "Key", "Field")), nrow(differences) == 4L)
lines_report <- reported("md", original = one, revised = two)
stopifnot("```diff" %in% lines_report, "+ After" %in% lines_report)
stopifnot(refused(file = file.path(folder, "full.md"), scope = "full"), refused(unchanged = TRUE),
  refused(file = file.path(folder, "x.csv"), unchanged = TRUE), refused(file = file.path(folder, "x.html"), unchanged = TRUE))
