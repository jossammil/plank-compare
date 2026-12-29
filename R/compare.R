app_asset <- function(name) system.file("app", name, package = "plankcompare", mustWork = TRUE)

as_json <- function(value) {
  as.character(jsonlite::toJSON(value, auto_unbox = TRUE, null = "null", na = "null", digits = NA))
}

require_reader <- function(package, extension) {
  if (!requireNamespace(package, quietly = TRUE)) {
    stop("Install the ", package, " package to read ", extension, " files.", call. = FALSE)
  }
}

plank_workbook <- function(path, sheet) {
  require_reader("readxl", "Excel")
  selected <- sheet %||% readxl::excel_sheets(path)[1L]
  tbl <- readxl::read_excel(path, sheet = selected, col_types = "list",
    trim_ws = FALSE, .name_repair = "minimal")
  frame <- new.env(parent = baseenv())
  sys.source(app_asset("frame.R"), frame)
  entries <- lapply(tbl, function(column) {
    unname(lapply(column, function(cell) {
      type <- frame$plank_type(cell)
      value <- frame$plank_values(cell, type)
      list(type, if (length(value) == 1L) value[[1L]] else NULL)
    }))
  })
  list(columns = unname(as.list(names(tbl))), types = rep(list("Mixed"), length(tbl)),
    data = unname(entries), sheet = selected)
}

`%||%` <- function(x, fallback) if (is.null(x)) fallback else x

clean_document_text <- function(text) {
  text <- gsub("\r\n?", "\n", text)
  trimws(gsub("[ \t]+(?=\n|$)", "", text, perl = TRUE))
}

read_plank_document <- function(path, extension) {
  if (extension == "docx") {
    require_reader("officer", "Word (.docx)")
    contents <- tryCatch({
      rows <- officer::docx_summary(officer::read_docx(path), preserve = TRUE, remove_fields = TRUE)
      clean_document_text(paste(rows$text[!is.na(rows$text)], collapse = "\n\n"))
    }, error = function(error) stop("Could not extract text from this Word document. Try a readable, unlocked copy.", call. = FALSE))
    if (!nzchar(contents)) stop("This Word document has no extractable body text.", call. = FALSE)
    return(list(text = contents, document = list(format = "Word")))
  }

  require_reader("pdftools", "PDF")
  pages <- tryCatch(clean_document_text(pdftools::pdf_text(path, raw = TRUE)),
    error = function(error) {
      if (grepl("password", conditionMessage(error), ignore.case = TRUE)) {
        stop("This PDF is password protected. Open an unlocked copy to compare it.", call. = FALSE)
      }
      stop("Could not extract text from this PDF. Try a readable, unlocked copy.", call. = FALSE)
    })
  readable <- nzchar(pages)
  if (!any(readable)) stop("This PDF has no extractable text. Use a searchable PDF or an OCR copy.", call. = FALSE)
  list(text = paste(pages[readable], collapse = "\n\n"),
    document = list(format = "PDF", pageCount = length(pages), missingPages = as.list(which(!readable))))
}

read_plank_input <- function(x, context, sheet, mode, side) {
  frame <- new.env(parent = baseenv())
  sys.source(app_asset("frame.R"), frame)
  call_js <- function(function_name, ...) {
    context$eval(paste0("JSON.stringify(PlankCompare.", function_name, "(",
      paste(vapply(list(...), as_json, character(1)), collapse = ","), "))"))
  }
  as_table <- function(value, name, sheet = "Data frame", payload = frame$plank_frame(value)) {
    # Preserve the column dimension even when it has exactly one value.
    array_values <- function(values) {
      if (is.null(values)) return(NULL)
      unname(lapply(as.list(values), function(value) {
        if (is.null(value)) NULL else if (is.list(value) || length(value) != 1L) array_values(value) else value
      }))
    }
    columns <- Map(function(values, type) {
      if (type == "List") return(unname(lapply(values, array_values)))
      unname(as.list(values))
    }, payload$data, payload$types)
    list(name = name, sheet = sheet, mode = "table",
      json = call_js("fromColumns", payload$columns, unname(columns), payload$types))
  }
  if (inherits(x, "data.frame")) {
    if (identical(mode, "text")) stop("Text comparison requires two text files.", call. = FALSE)
    return(as_table(x, paste(side, "data frame")))
  }
  if (!is.character(x) || length(x) != 1L || is.na(x) || !file.exists(x) || dir.exists(x)) {
    stop(side, " input must be a data frame or a readable file path.", call. = FALSE)
  }
  name <- basename(x)
  ext <- tolower(tools::file_ext(x))
  table_extensions <- c("xlsx", "xlsm", "csv", "tsv", "tab", "parquet", "rds")
  if (ext == "doc") stop("Save this Word file as .docx before comparing it.", call. = FALSE)
  if (ext %in% c("xls", "xlsb", "rdata", "rda", "zip")) {
    stop("Choose Excel (.xlsx), CSV, TSV, Parquet, RDS, Word (.docx), PDF, or a UTF-8 text file.", call. = FALSE)
  }
  chosen <- if (mode == "auto") {
    if (ext %in% table_extensions) "table" else "text"
  } else mode
  if (chosen == "text") {
    if (ext %in% c("docx", "pdf")) {
      extracted <- read_plank_document(x, ext)
      return(list(name = name, sheet = "", mode = "text",
        json = as_json(extracted$text), document = extracted$document))
    }
    if (ext %in% c("xlsx", "xlsm", "parquet", "rds")) stop("Choose two text files.", call. = FALSE)
    if (is.na(file.size(x)) || file.size(x) > .Machine$integer.max) stop("The text input is too large.")
    bytes <- readBin(x, "raw", n = file.size(x))
    if (any(bytes == as.raw(0))) stop("Text input contains binary data or uses an unsupported encoding.")
    contents <- rawToChar(bytes)
    Encoding(contents) <- "UTF-8"
    if (!validUTF8(contents)) stop("Text input must use UTF-8.")
    return(list(name = name, sheet = "", mode = "text", json = as_json(sub("^\ufeff", "", contents))))
  }
  if (ext %in% c("xlsx", "xlsm")) {
    book <- plank_workbook(x, sheet)
    return(as_table(NULL, name, book$sheet, book))
  }
  if (ext == "rds") return(as_table(readRDS(x), name, "R data frame"))
  if (ext == "parquet") {
    if (requireNamespace("arrow", quietly = TRUE)) {
      value <- arrow::read_parquet(x)
    } else {
      require_reader("nanoparquet", "Parquet")
      value <- nanoparquet::read_parquet(x)
    }
    return(as_table(value, name, "Parquet table"))
  }
  if (ext %in% c("csv", "tsv", "tab")) {
    size <- file.size(x)
    if (is.na(size) || size > .Machine$integer.max) stop("The delimited input is too large.")
    text <- rawToChar(readBin(x, "raw", n = size))
    Encoding(text) <- "UTF-8"
    if (!validUTF8(text)) stop("Delimited input must use UTF-8.")
    return(list(name = name, sheet = "Delimited table", mode = "table",
      json = call_js("parseDelimited", text, if (ext == "csv") "," else "\t")))
  }
  stop("Table mode requires Excel, CSV, TSV, Parquet, or a tabular RDS file.", call. = FALSE)
}

# The report a path asks for by its extension; NULL for the interactive HTML file.
report_format <- function(file) {
  if (is.null(file)) return(NULL)
  if (!is.character(file) || length(file) != 1L || is.na(file) || !nzchar(file)) {
    stop("Choose an output file path.", call. = FALSE)
  }
  switch(tolower(tools::file_ext(file)), md = , markdown = "md", txt = "txt", csv = "csv", NULL)
}

#' Compare two files or data frames
#' @export
plank_compare <- function(original, revised, by = NULL, file = NULL,
  scope = c("review", "full"), mode = c("auto", "table", "text"),
  original_sheet = NULL, revised_sheet = NULL, open = interactive(),
  fields = NULL, text_similarity = FALSE, unchanged = FALSE) {
  scope <- match.arg(scope)
  mode <- match.arg(mode)
  if (!is.null(by) && (!is.character(by) || anyNA(by) || any(!nzchar(by)) || anyDuplicated(by))) {
    stop("Supply distinct column names in by, or character() for row position.", call. = FALSE)
  }
  if (!is.null(fields) && (!is.character(fields) || anyNA(fields) || any(!nzchar(fields)) || anyDuplicated(fields))) {
    stop("Supply distinct field names in fields, or character() to compare keys only.", call. = FALSE)
  }
  if (!is.logical(text_similarity) || length(text_similarity) != 1L || is.na(text_similarity)) {
    stop("Set text_similarity to TRUE or FALSE.", call. = FALSE)
  }
  if (!is.logical(unchanged) || length(unchanged) != 1L || is.na(unchanged)) {
    stop("Set unchanged to TRUE or FALSE.", call. = FALSE)
  }
  report <- report_format(file)
  if (scope == "full" && !is.null(report)) {
    stop("Only an HTML file can include both inputs. Use an .html path, or leave out scope.", call. = FALSE)
  }
  if (unchanged && !isTRUE(report %in% c("md", "txt"))) {
    stop("unchanged = TRUE adds to a Markdown (.md) or text (.txt) report. Give file one of those extensions.", call. = FALSE)
  }
  context <- V8::v8()
  context$source(app_asset("engine.js"))
  left <- read_plank_input(original, context, original_sheet, mode, "File 1")
  right <- read_plank_input(revised, context, revised_sheet, mode, "File 2")
  if (left$mode != right$mode) stop("Choose two tables or two text files.", call. = FALSE)
  mode <- left$mode
  keys <- if (mode == "text") character() else by
  raw_inputs <- paste0("[", left$json, ",", right$json, "]")
  context$eval(paste0("var input = ", raw_inputs, ";"))
  if (is.null(keys)) {
    suggestion <- context$eval("PlankCompare.suggestKey(input, input[0].columns.filter(name => input[1].columns.includes(name))) || ''")
    if (!nzchar(suggestion)) {
      stop("Supply shared key columns in by, or use by = character() to match by row position.", call. = FALSE)
    }
    keys <- suggestion
  }
  settings <- list(fields = if (is.null(fields)) NULL else as.list(fields), textSimilarity = text_similarity)
  result_json <- context$eval(if (mode == "table") {
    paste0("JSON.stringify(PlankCompare.compare(input,", as_json(as.list(keys)), ",", as_json(settings), "))")
  } else {
    paste0("JSON.stringify(PlankCompare.compareText(...input,{documents:",
      as_json(!is.null(left$document) || !is.null(right$document)), "}))")
  })
  result <- jsonlite::fromJSON(result_json, simplifyVector = FALSE)
  labels <- lapply(list(left, right), function(side) {
    side[intersect(c("name", "sheet", "document"), names(side))]
  })
  if (is.null(file) && isTRUE(open)) file <- tempfile("plank-compare-", fileext = ".html")
  if (!is.null(file)) {
    if (file.exists(file)) stop("The output file already exists. Choose a different path.", call. = FALSE)
  }
  if (!is.null(report)) {
    # The result is worked out again here, with the unchanged rows when they are wanted.
    details <- list(kind = mode, labels = labels, keys = as.list(keys),
      created = format(Sys.time(), "%Y-%m-%d %H:%M"), source = "with the plankcompare R package", unchanged = unchanged)
    context$assign("details", V8::JS(as_json(details)))
    if (mode == "table") {
      settings$includeRows <- unchanged
      context$eval(paste0("details.result = PlankCompare.compare(input,", as_json(as.list(keys)), ",", as_json(settings), ");"))
    } else {
      context$eval(paste0("details.result = ", result_json, ";"))
    }
    contents <- context$eval(paste0("PlankCompare.writeReport(", as_json(report), ", details)"))
    writeLines(enc2utf8(contents), file, sep = "", useBytes = TRUE)
  } else if (!is.null(file)) {
    payload <- paste0('{"version":1,"mode":', as_json(mode), ',"scope":', as_json(scope),
      ',"labels":', as_json(labels), ',"keys":', as_json(as.list(keys)),
      if (mode == "table") paste0(',"fields":', as_json(result$fields), ',"textSimilarity":', as_json(text_similarity)),
      if (scope == "full") paste0(',"data":', raw_inputs) else paste0(',"result":', result_json), "}")
    payload <- gsub("<", r"(\u003c)", payload, fixed = TRUE)
    template <- paste(readLines(app_asset("index.html"), warn = FALSE, encoding = "UTF-8"), collapse = "\n")
    marker <- '<script type="application/json" id="embedded">null</script>'
    pieces <- strsplit(template, marker, fixed = TRUE)[[1L]]
    if (length(pieces) != 2L) stop("Could not locate the HTML report template.")
    writeLines(enc2utf8(paste0(pieces[1L], '<script type="application/json" id="embedded">',
      payload, '</script>', pieces[2L])), file, useBytes = TRUE)
  }
  if (!is.null(file)) {
    file <- normalizePath(file, winslash = "/", mustWork = TRUE)
    if (isTRUE(open)) utils::browseURL(file)
  }
  structure(list(mode = mode, keys = keys, result = result, file = file), class = "plank_comparison")
}

summary.plank_comparison <- function(object, ...) {
  observations <- object$result
  if (object$mode == "text") {
    return(c(similarity = observations$similarity, added = observations$added, removed = observations$removed))
  }
  score <- observations$similarity$score
  c(similarity = if (is.null(score)) NA_integer_ else score, unlist(observations$counts), key_issues = length(observations$issues),
    column_types = length(observations$columns$types), paired = observations$paired,
    different = observations$different, unlist(observations$agreements))
}

print.plank_comparison <- function(x, ...) {
  cat("Plank Compare", if (length(x$keys)) paste("\u00b7 matched by", paste(x$keys, collapse = " + ")), "\n")
  print(summary(x))
  if (!is.null(x$file)) cat(x$file, "\n")
  invisible(x)
}

#' Run Plank Compare from Rscript
#' @export
plank_compare_cli <- function(args = commandArgs(trailingOnly = TRUE)) {
  if (length(args) < 3L) {
    stop("Provide original, revised, and output paths, followed by optional key columns.", call. = FALSE)
  }
  options <- args[-seq_len(3L)]
  field_options <- startsWith(options, "--field=")
  similarity <- options == "--text-similarity"
  unchanged <- options == "--unchanged"
  keys <- options[!field_options & !similarity & !unchanged]
  if (!length(keys)) keys <- NULL
  fields <- if (any(field_options)) sub("^--field=", "", options[field_options]) else NULL
  print(plank_compare(args[[1L]], args[[2L]], by = keys, fields = fields,
    text_similarity = any(similarity), unchanged = any(unchanged), file = args[[3L]], open = FALSE))
  invisible(NULL)
}
