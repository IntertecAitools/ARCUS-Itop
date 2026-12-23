/** What an uploaded file was, so the screen can say how far to trust the reading. */
export type TableFileKind = "spreadsheet" | "text" | "web" | "json" | "xml" | "word" | "pdf";

/** A file read into rows of text: the headings, then one row per record. */
export interface UploadedTable {
  fileName: string;
  kind: TableFileKind;
  /** The sheet (or Word table, or JSON list) read, when the file names one. */
  sheet?: string;
  /** Every sheet with something in it, when there are several to choose from. */
  sheets?: string[];
  /** The line the headings are on; above 1, the lines before it were skipped. */
  headingLine: number;
  headings: string[];
  rows: string[][];
}

/** One sheet of a file, before its headings are found. */
export interface Sheet {
  name?: string;
  grid: string[][];
}

/** Most bytes one uploaded file may have. */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
