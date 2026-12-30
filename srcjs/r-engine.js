// What the R package runs through V8: the comparison engine, and the report
// formats that are plain text, so a report from R matches one from the browser.
import { buildReport, toCsv, toMarkdown, toText } from './report.js';

export * from './engine.js';

export function writeReport(format, details) {
  if (format === 'csv') return toCsv(details);
  const report = buildReport(details);
  return format === 'md' ? toMarkdown(report) : toText(report);
}
