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
stopifnot(identical(unname(summary(text)), c(1L, 1L)))

single <- data.frame(id = "001", value = 1L)
revised <- data.frame(id = "001", value = 1)
one_row <- plank_compare(single, revised, by = "id", open = FALSE)
stopifnot(summary(one_row)[["type"]] == 1L, summary(one_row)[["key_issues"]] == 0L)
stopifnot(identical(unlist(one_row$result$rowCounts), c(1L, 1L)))
empty <- plank_compare(single[FALSE, ], revised[FALSE, ], by = "id", open = FALSE)
stopifnot(identical(unlist(empty$result$rowCounts), c(0L, 0L)))
