import type { Sheet } from "./types.js";
import { parseXml, type XmlNode } from "./xml.js";

/** The tables of a Word document (word/document.xml), each as a sheet. */
export function wordSheets(documentXml: string): Sheet[] {
  const tables = within(parseXml(documentXml), "w:tbl");
  return tables.map((table, i) => ({ name: `Table ${i + 1}`, grid: tableGrid(table) }));
}

/** The nearest descendants called `name`: tables inside a table's cells are left to it. */
function within(node: XmlNode, name: string): XmlNode[] {
  return node.children.flatMap((c) => (c.name === name ? [c] : within(c, name)));
}

function tableGrid(table: XmlNode): string[][] {
  const grid: string[][] = [];
  for (const tr of within(table, "w:tr")) {
    const row: string[] = [];
    for (const tc of within(tr, "w:tc")) {
      const properties = tc.children.find((c) => c.name === "w:tcPr");
      const span = Number(properties?.children.find((c) => c.name === "w:gridSpan")?.attributes["w:val"] ?? 1);
      const merge = properties?.children.find((c) => c.name === "w:vMerge");
      // A cell merged with the one above holds its value.
      row.push(merge && merge.attributes["w:val"] !== "restart" ? (grid.at(-1)?.[row.length] ?? "") : cellText(tc));
      for (let i = 1; i < Math.min(span, 100); i += 1) row.push("");
    }
    grid.push(row);
  }
  return grid;
}

function cellText(cell: XmlNode): string {
  return within(cell, "w:p")
    .map((p) => {
      let text = "";
      const walk = (n: XmlNode) => {
        for (const c of n.children) {
          if (c.name === "w:t") text += c.text;
          else if (c.name === "w:tab") text += " ";
          else if (c.name === "w:br") text += "\n";
          else walk(c);
        }
      };
      walk(p);
      return text.trim();
    })
    .filter(Boolean)
    .join("\n");
}
