\name{plank_compare}
\alias{plank_compare}
\alias{plank_compare_cli}
\title{Compare two files or data frames}
\usage{
plank_compare(original, revised, by = NULL, file = NULL,
  scope = c("review", "full"), mode = c("auto", "table", "text"),
  original_sheet = NULL, revised_sheet = NULL, open = interactive(),
  fields = NULL, text_similarity = FALSE, unchanged = FALSE)

plank_compare_cli(args = commandArgs(trailingOnly = TRUE))
}
\arguments{
  \item{original, revised}{Two local file paths or data frames.}
  \item{by}{Character vector of shared key columns. \code{NULL} suggests a recognized unique ID when available. Use \code{character()} to explicitly match by row position.}
  \item{file}{Optional output path. The extension sets the kind: \code{.md} for a Markdown report, \code{.txt} for a plain text report, \code{.csv} for the differences as a table, and anything else for a self-contained interactive HTML file.}
  \item{scope}{For an HTML file: save differences and context with \code{"review"}, or include both selected inputs with \code{"full"}.}
  \item{mode}{Compare tables or UTF-8 text. Auto mode uses the input formats.}
  \item{original_sheet, revised_sheet}{Optional Excel worksheet name. The default is the first worksheet.}
  \item{open}{Open the generated file.}
  \item{fields}{Optional character vector of fields to compare. The default compares all non-key fields. Use \code{character()} for key coverage only.}
  \item{text_similarity}{Show Jaro--Winkler similarity for changed short text values.}
  \item{unchanged}{For a table comparison saved as \code{.md} or \code{.txt}: also report how many paired rows match, and which (the first 1,000).}
  \item{args}{Two input paths, an output path, optional key columns, and optional \code{--field=NAME}, \code{--text-similarity} and \code{--unchanged} flags.}
}
\value{
\code{plank_compare()} returns a comparison object. \code{summary()} gives the difference counts. The command-line function prints the result and returns invisibly.
}
\description{
Compare two datasets using shared keys or row position, or compare extracted Word and PDF text or plain text by line. Key issues, cell values, column structure, and data types are reported separately.
}
\examples{
before <- data.frame(id = c("001", "002"), status = c("Pending", "Reviewed"))
after <- data.frame(id = c("002", "001"), status = c("Reviewed", "Reviewed"))
comparison <- plank_compare(before, after, by = "id", open = FALSE)
summary(comparison)
}
