import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { deflateRawSync } from "node:zlib";
import * as XLSX from "xlsx";
import NUMBERS_TEMPLATE from "xlsx/dist/xlsx.zahl.mjs";

import { AppError } from "../src/core/errors.js";
import { excelDate } from "../src/platform/transfer/table/excel-date.js";
import { MAX_UPLOAD_BYTES, readTable } from "../src/platform/transfer/table/index.js";
import { parseTable } from "../src/platform/transfer/table/parse.js";
import { pagesGrid, type Piece } from "../src/platform/transfer/table/pdf.js";
import { decodeText, guessSeparator } from "../src/platform/transfer/table/text.js";

/**
 * Every kind of file the import screens take, read to the same rows
 * (platform/transfer/table). Workbooks are written by SheetJS in the real
 * formats; the rest are written here.
 */
const PEOPLE = [
  ["Name", "First name", "Email", "Started"],
  ["Müller", "José", "jose@x.test", "2026-12-25"],
  ["Khan", "عائشة", "aisha@x.test", "2025-01-02"],
];
const HEADINGS = PEOPLE[0]!;
const ROWS = PEOPLE.slice(1);
/** The part of the rows a Western code page can write. */
const WESTERN = [HEADINGS, PEOPLE[1]!];

const text = (rows: string[][], separator: string) => rows.map((r) => r.join(separator)).join("\r\n") + "\r\n";
const latin1 = (s: string) => Buffer.from(s, "latin1");

/** A zip as Office writes one: deflated entries. */
function zip(entries: Record<string, string>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(entries)) {
    const raw = Buffer.from(content, "utf8");
    const data = deflateRawSync(raw);
    const nameBytes = Buffer.from(name, "utf8");
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, data);
    centrals.push(central, nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const dir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(entries).length, 8);
  end.writeUInt16LE(Object.keys(entries).length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

type SheetRows = (string | number | boolean | Date)[][];

function workbook(bookType: XLSX.BookType, sheets: Record<string, SheetRows>): Buffer {
  const book = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), name);
  return Buffer.from(XLSX.write(book, { type: "buffer", bookType }) as Uint8Array);
}

/** A PDF with text at places on its pages, in Helvetica. */
function pdf(pages: { x: number; y: number; text: string }[][]): Buffer {
  const objects = [
    "<</Type/Catalog/Pages 2 0 R>>",
    `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => `${4 + i * 2} 0 R`).join(" ")}]>>`,
    "<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>",
    ...pages.flatMap((items, i) => {
      const stream = items.map((t) => `BT /F1 10 Tf ${t.x} ${t.y} Td (${t.text}) Tj ET`).join("\n");
      return [
        `<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 3 0 R>>>>/Contents ${5 + i * 2} 0 R>>`,
        `<</Length ${stream.length}>>stream\n${stream}\nendstream`,
      ];
    }),
  ];
  let out = "%PDF-1.4\n";
  const at = objects.map((o, i) => {
    const start = out.length;
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return start;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}`;
  return latin1(`${out}trailer<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`);
}

const wordTable = (rows: string[][]) =>
  `<w:tbl>${rows.map((r) => `<w:tr>${r.map((c) => `<w:tc><w:p><w:r><w:t>${c}</w:t></w:r></w:p></w:tc>`).join("")}</w:tr>`).join("")}</w:tbl>`;
const word = (body: string) => zip({ "word/document.xml": `<?xml version="1.0"?><w:document><w:body>${body}</w:body></w:document>` });

const refusal = (pattern: RegExp) => (error: unknown) => error instanceof AppError && error.code === "bad_request" && pattern.test(error.message);

describe("text files", () => {
  it("reads any separator", async () => {
    for (const separator of [",", ";", "\t", "|"]) {
      const table = await parseTable("people.csv", Buffer.from(text(PEOPLE, separator)));
      assert.deepEqual([table.kind, table.headings, table.rows], ["text", HEADINGS, ROWS], JSON.stringify(separator));
    }
    assert.equal(guessSeparator("a\tb\tc"), "\t");
    assert.equal(guessSeparator("single"), ",");
    assert.equal(guessSeparator('"a;b",c'), ",");
    // Decimal commas in a semicolon file.
    assert.equal(guessSeparator("name;price;weight\nx;1,5;2,5\ny;3,5;4,5"), ";");
  });

  it("reads every encoding Excel saves, Arabic too", async () => {
    const csv = text(PEOPLE, ",");
    const swapped = Buffer.from("\ufeff" + csv, "utf16le").swap16();
    for (const file of [Buffer.from("\ufeff" + csv), Buffer.from("\ufeff" + csv, "utf16le"), swapped, Buffer.from(csv, "utf16le").subarray(0)]) {
      assert.deepEqual((await parseTable("x.txt", file)).rows, ROWS);
    }
    assert.deepEqual((await parseTable("x.csv", latin1(text(WESTERN, ",")))).rows, [PEOPLE[1]]);
    // "محمد,علي" in Windows Arabic.
    assert.equal(decodeText(Buffer.from([0xe3, 0xcd, 0xe3, 0xcf, 0x2c, 0xda, 0xe1, 0xed])), "محمد,علي");
  });

  it("obeys sep=, skips a title and keeps the file's line numbers", async () => {
    const told = await parseTable("x.csv", Buffer.from("sep=;\r\nname;note\r\na;1,2,3\r\n"));
    assert.deepEqual([told.headingLine, told.headings, told.rows], [2, ["name", "note"], [["a", "1,2,3"]]]);
    const titled = await parseTable("x.csv", Buffer.from("Staff list, December\n\n" + text(PEOPLE, ",")));
    assert.deepEqual([titled.headingLine, titled.headings, titled.rows], [3, HEADINGS, ROWS]);
  });

  it("keeps quoted cells, drops blank lines and empty columns, and shows cells with no heading", async () => {
    const table = await parseTable("x.csv", Buffer.from('name;;email\n\n"Doe; Ann";;ann@x.test\nBob;;bob@x.test;extra\n'));
    assert.deepEqual(table.headings, ["name", "email", ""]);
    assert.deepEqual(table.rows, [
      ["Doe; Ann", "ann@x.test", ""],
      ["Bob", "bob@x.test", "extra"],
    ]);
    assert.deepEqual((await parseTable("x.csv", Buffer.from("name\nweb-01\nweb-02\n"))).rows, [["web-01"], ["web-02"]]);
  });
});

describe("workbooks", () => {
  it("reads Excel of any age, LibreOffice, and other spreadsheets", async () => {
    for (const type of ["xlsx", "xlsm", "xlsb", "biff8", "xlml", "ods", "fods"] as XLSX.BookType[]) {
      const table = await parseTable("anything.bin", workbook(type, { People: PEOPLE }));
      assert.deepEqual([table.kind, table.sheet, table.headings, table.rows], ["spreadsheet", "People", HEADINGS, ROWS], type);
    }
  });

  it("reads Apple Numbers, dBase and SYLK files", async () => {
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(PEOPLE), "People");
    const numbers = Buffer.from(XLSX.write(book, { type: "buffer", bookType: "numbers", numbers: NUMBERS_TEMPLATE as unknown as string }) as Uint8Array);
    const read = await parseTable("people.numbers", numbers);
    assert.deepEqual([read.kind, read.headings, read.rows], ["spreadsheet", HEADINGS, ROWS]);

    // dBase keeps short column names and plain letters.
    const plain = [["NAME", "CODE"], ["Acme", "AC"], ["Globex", "GX"]];
    for (const type of ["dbf", "sylk"] as XLSX.BookType[]) {
      const table = await parseTable("list", workbook(type, { S: plain }));
      assert.deepEqual([table.headings, table.rows], [plain[0], plain.slice(1)], type);
    }
  });

  it("reads Excel 95's accents, kept in a Windows code page", async () => {
    // SheetJS writes no accents in this format: "~" stands for the byte.
    const file = workbook("biff5", { People: [["Name", "City"], ["M~ller", "Z~rich"]] });
    for (let i = 0; i < file.length; i += 1) if (file[i] === 0x7e) file[i] = 0xfc;
    assert.deepEqual((await parseTable("old.xls", file)).rows, [["Müller", "Zürich"]]);
  });

  it("writes dates, numbers and codes as iTop takes them", async () => {
    for (const type of ["xlsx", "biff8", "xlsb"] as XLSX.BookType[]) {
      const sheet = XLSX.utils.aoa_to_sheet([["day", "at", "sum", "code", "active", "hour"], [45658, 45658.5, 0.1 + 0.2, 42, true, 0.25]]);
      sheet["A2"].z = "dd/mm/yyyy";
      sheet["B2"].z = "dd/mm/yyyy hh:mm";
      sheet["D2"].z = "00000";
      sheet["F2"].z = "hh:mm";
      const book = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(book, sheet, "S");
      const table = await parseTable("x", Buffer.from(XLSX.write(book, { type: "buffer", bookType: type }) as Uint8Array));
      assert.deepEqual(table.rows, [["2025-01-01", "2025-01-01 12:00:00", "0.3", "00042", "1", "06:00:00"]], type);
    }
    assert.equal(excelDate(45658.25), "2025-01-01 06:00:00");
  });

  it("picks the sheet with the list, offers the others, and reads the one asked for", async () => {
    const file = workbook("xlsx", { "Read me": [["How to fill this in"], ["Ask IT"]], Empty: [[]], People: [["Staff list"], [], ...PEOPLE], Teams: [["Team", "Lead"], ["Network", "Ann"]] });
    const table = await parseTable("x.xlsx", file);
    assert.deepEqual([table.sheet, table.headingLine, table.headings, table.sheets], ["People", 3, HEADINGS, ["Read me", "People", "Teams"]]);
    assert.deepEqual((await parseTable("x.xlsx", file, "Teams")).rows, [["Network", "Ann"]]);
    await assert.rejects(parseTable("x.xlsx", file, "Nope"), refusal(/no sheet "Nope"/));
  });

  it("gives a value merged over several rows to each of them", async () => {
    const sheet = XLSX.utils.aoa_to_sheet([["team", "name"], ["Network", "Ann"], ["", "Bob"]]);
    sheet["!merges"] = [{ s: { r: 1, c: 0 }, e: { r: 2, c: 0 } }];
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, "S");
    const table = await parseTable("x", Buffer.from(XLSX.write(book, { type: "buffer", bookType: "xlsx" }) as Uint8Array));
    assert.deepEqual(table.rows, [["Network", "Ann"], ["Network", "Bob"]]);
  });

  it("reads a web page a system saved as .xls, keeping leading zeros", async () => {
    const html = `<html><table>${[["Name", "Code"], ["Ann &amp; Co", "00042"]].map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</table></html>`;
    const table = await parseTable("export.xls", Buffer.from(html));
    assert.deepEqual([table.kind, table.headings, table.rows], ["web", ["Name", "Code"], [["Ann & Co", "00042"]]]);
  });
});

describe("JSON and XML", () => {
  it("reads lists of records, wherever they are, and one record per line", async () => {
    const records = [{ name: "Ann", id: 1.1, address: { city: "Dubai" }, tags: ["a", "b"] }, { name: "Bob", phone: null }];
    for (const json of [JSON.stringify(records), JSON.stringify({ meta: { total: 2 }, result: records }), records.map((r) => JSON.stringify(r)).join("\n")]) {
      const table = await parseTable("x.json", Buffer.from(json));
      assert.equal(table.kind, "json");
      assert.deepEqual(table.headings, ["name", "id", "address.city", "tags", "phone"]);
      assert.deepEqual(table.rows, [["Ann", "1.1", "Dubai", "a, b", ""], ["Bob", "", "", "", ""]]);
    }
    assert.deepEqual((await parseTable("x.json", Buffer.from('{"P1":{"name":"Ann"},"P2":{"name":"Bob"}}'))).rows, [["Ann"], ["Bob"]]);
    assert.deepEqual((await parseTable("x.json", Buffer.from('[["name","n"],["Ann",12345678901234567890]]'))).rows, [["Ann", "12345678901234567890"]]);
  });

  it("reads the repeated element of an XML file, with attributes and nested fields", async () => {
    const xml =
      '<?xml version="1.0"?><!-- export --><unload date="today"><user id="1"><name>Ann &amp; Co</name><address><city>Dubai</city></address><tel>1</tel><tel>2</tel></user>' +
      '<user id="2"><name><![CDATA[Bob <b>]]></name></user></unload>';
    const table = await parseTable("x.xml", Buffer.from(xml));
    assert.deepEqual([table.kind, table.sheet, table.headings], ["xml", "user", ["id", "name", "address.city", "tel"]]);
    assert.deepEqual(table.rows, [["1", "Ann & Co", "Dubai", "1, 2"], ["2", "Bob <b>", "", ""]]);
  });

  it("never opens what an XML file points at", async () => {
    const xml = '<!DOCTYPE a [<!ENTITY x SYSTEM "file:///etc/passwd">]><a><b><n>&x;</n></b><b><n>2</n></b></a>';
    assert.deepEqual((await parseTable("x.xml", Buffer.from(xml))).rows, [["&x;"], ["2"]]);
  });
});

describe("Word and PDF", () => {
  it("reads the tables of a Word document", async () => {
    const table = await parseTable("x.docx", word(`<w:p><w:r><w:t>Staff</w:t></w:r></w:p>${wordTable(PEOPLE)}${wordTable([["Team", "Lead"], ["Network", "Ann"]])}`));
    assert.deepEqual([table.kind, table.sheet, table.sheets, table.headings, table.rows], ["word", "Table 1", ["Table 1", "Table 2"], HEADINGS, ROWS]);
    await assert.rejects(parseTable("x.docx", word("<w:p/>")), refusal(/no table/));
  });

  it("reads a PDF's table over its pages, without titles, page numbers or repeated headings", async () => {
    const line = (y: number, cells: string[]) => cells.map((t, i) => ({ x: [50, 150, 260][i]!, y, text: t }));
    const heads = ["Name", "First name", "Email"];
    const file = pdf([
      [{ x: 200, y: 800, text: "Staff list" }, ...line(760, heads), ...line(740, ["Khan", "Aisha", "aisha@x.test"]), ...line(720, ["Doe", "Ann Mary", "ann@x.test"]), { x: 290, y: 30, text: "1" }],
      [...line(760, heads), ...line(740, ["Lee", "Bo", "bo@x.test"]), ...line(720, ["Kim", "", "kim@x.test"].map((t) => t || " "))],
    ]);
    const table = await parseTable("x.pdf", file);
    assert.equal(table.kind, "pdf");
    assert.deepEqual(table.headings, heads);
    assert.deepEqual(table.rows, [["Khan", "Aisha", "aisha@x.test"], ["Doe", "Ann Mary", "ann@x.test"], ["Lee", "Bo", "bo@x.test"], ["Kim", "", "kim@x.test"]]);
  });

  it("joins a cell wrapped onto a second line", () => {
    const at = (left: number, y: number, value: string): Piece => ({ text: value, left, right: left + value.length * 5, y, height: 10 });
    const grid = pagesGrid([[at(50, 700, "Name"), at(150, 700, "Address"), at(50, 680, "Ann"), at(150, 680, "1 Long"), at(150, 668, "Street"), at(50, 648, "Bob"), at(150, 648, "Here")]]);
    assert.deepEqual(grid, [["Name", "Address"], ["Ann", "1 Long Street"], ["Bob", "Here"]]);
  });
});

describe("what can't be read", () => {
  it("says what to do instead", async () => {
    const cases: [Buffer, RegExp][] = [
      [Buffer.alloc(0), /empty/],
      [Buffer.from("\n\n"), /no rows/],
      [Buffer.alloc(MAX_UPLOAD_BYTES + 1, "a"), /larger than 10 MB/],
      [Buffer.from("89504e470d0a1a0a0000", "hex"), /picture/],
      [Buffer.from("ffd8ffe000104a464946", "hex"), /picture/],
      [Buffer.from("{\\rtf1 hello}"), /\.docx/],
      [zip({ "ppt/presentation.xml": "<p/>" }), /Presentations/],
      [zip({ "photo.jpg": "x" }), /Unpack it/],
      [Buffer.from("PK\x03\x04 cut short"), /damaged/],
      [Buffer.from("<html><body>Please sign in</body></html>"), /no table/],
      [pdf([[]]), /only pictures/],
      [Buffer.from("%PDF-1.4\nnothing"), /PDF could not be read/],
      [Buffer.concat([Buffer.from("MZ"), Buffer.alloc(200, 1)]), /could not be read/],
    ];
    for (const [file, message] of cases) await assert.rejects(parseTable("x", file), refusal(message), String(message));
    const locked = XLSX.CFB.utils.cfb_new();
    XLSX.CFB.utils.cfb_add(locked, "/EncryptedPackage", Buffer.from("x"));
    await assert.rejects(parseTable("x.xlsx", Buffer.from(XLSX.CFB.write(locked, { type: "buffer" }) as Uint8Array)), refusal(/password/));
  });

  it("refuses a file that unpacks to far more than it is", async () => {
    const bomb = zip({ "xl/workbook.xml": " ".repeat(70 * 1024 * 1024) });
    assert.ok(bomb.length < 200_000);
    await assert.rejects(parseTable("x.xlsx", bomb), refusal(/too much data/));
  });
});

describe("the reader's own thread", () => {
  it("answers with the table or the refusal, files sent together too", async () => {
    const good = Buffer.from(text(PEOPLE, ";"));
    const [first, second, third] = await Promise.allSettled([readTable("a.csv", good), readTable("b.csv", Buffer.alloc(0)), readTable("c.xls", workbook("biff8", { P: PEOPLE }), "P")]);
    assert.deepEqual(first.status === "fulfilled" && first.value.rows, ROWS);
    assert.ok(second.status === "rejected" && refusal(/empty/)(second.reason));
    assert.deepEqual(third.status === "fulfilled" && third.value.rows, ROWS);
  });
});
