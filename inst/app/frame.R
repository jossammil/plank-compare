# Used by the R package and by the optional browser R loader.
plank_type <- function(x) {
  if (inherits(x, "integer64")) return("Integer64")
  if (inherits(x, "Date")) return("Date")
  if (inherits(x, "POSIXt")) return("Date and time")
  if (inherits(x, "difftime")) return("Duration")
  if (is.factor(x)) return("Factor")
  switch(typeof(x), character = "Text", integer = "Integer",
    double = "Number", logical = "Boolean", list = "List",
    complex = "Complex", raw = "Binary", stop("An unsupported column type was found."))
}

plank_values <- function(x, kind = plank_type(x)) {
  switch(kind,
    "Integer64" = {
      if (!requireNamespace("bit64", quietly = TRUE)) stop("The bit64 package is required for integer64 data.")
      as.character(x)
    },
    "Date" = format(x, "%Y-%m-%d"),
    "Date and time" = sub("\\.000$", "", format(x, "%Y-%m-%d %H:%M:%OS3", tz = "UTC")),
    "Duration" = as.character(as.numeric(x, units = "secs")),
    "Factor" = as.character(x),
    "Complex" = as.character(x),
    "Binary" = format(x),
    "List" = lapply(x, function(value) if (is.null(value)) NULL else plank_values(value)),
    unclass(x)
  )
}

plank_frame <- function(x) {
  if (!inherits(x, "data.frame")) stop("Choose an RDS containing a single data frame or tibble.")
  if (length(x) == 0L) stop("The table has no columns.")
  columns <- unname(as.list(names(x)))
  types <- unname(lapply(x, plank_type))
  if (any(vapply(x, function(col) length(dim(col)) > 0L, logical(1)))) {
    stop("Convert matrix-valued columns to separate columns before comparison.")
  }
  list(columns = columns, types = types, data = unname(Map(plank_values, x, types)))
}
