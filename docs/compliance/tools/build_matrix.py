"""Builds the compliance matrix workbook and the tables in docs/compliance/*.md.

    python docs/compliance/tools/build_matrix.py          # write both
    python docs/compliance/tools/build_matrix.py --check  # fail if out of date

Data: controls.py (same folder). Needs openpyxl.
"""
from __future__ import annotations

import re
import sys
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import controls as C  # noqa: E402

DOCS = HERE.parent
XLSX = DOCS / "compliance-matrix.xlsx"
CAPS = {c[0]: c for c in C.CAPABILITIES}


def validate() -> list[str]:
    errors = []
    for cap in C.CAPABILITIES:
        if cap[4] not in C.STATUSES:
            errors.append(f"capability {cap[0]}: bad status {cap[4]}")
    for fw in C.FRAMEWORKS:
        for row in fw["rows"]:
            ref, _, _, caps, status, owner, _ = row
            if status not in C.STATUSES:
                errors.append(f"{fw['id']} {ref}: bad status {status}")
            if not owner:
                errors.append(f"{fw['id']} {ref}: no owner")
            for cap in caps:
                if cap not in CAPS:
                    errors.append(f"{fw['id']} {ref}: unknown capability {cap}")
    # Customer-facing rule: the upstream engine is never named.
    blob = repr((C.CAPABILITIES, C.FRAMEWORKS, C.CSP_GAPS, C.EVIDENCE))
    if re.search("i" + "top", blob, re.IGNORECASE):
        errors.append("the upstream engine is named in controls.py: say 'the ITSM engine'")
    return errors


def md_cell(text: str) -> str:
    return str(text).replace("|", "\\|").replace("\n", " ")


def md_table(header: list[str], rows: list[list[str]]) -> str:
    out = ["| " + " | ".join(header) + " |", "|" + "---|" * len(header)]
    out += ["| " + " | ".join(md_cell(c) for c in r) + " |" for r in rows]
    return "\n".join(out)


def framework_rows(fw):
    for ref, title, req, caps, status, owner, action in fw["rows"]:
        arcus = "; ".join(f"{c}: {CAPS[c][1]}" for c in caps) or "-"
        sources = "; ".join(CAPS[c][3] for c in caps if CAPS[c][3] != "-") or "-"
        yield ref, title, req, arcus, sources, status, owner, action


def tables() -> dict[str, str]:
    t: dict[str, str] = {}
    for fw in C.FRAMEWORKS:
        rows = [[f"**{ref}** {title}", req, arcus, f"**{status}**", owner, action]
                for ref, title, req, arcus, _src, status, owner, action in framework_rows(fw)]
        t[fw["id"]] = md_table(["Control", "Topic (our summary)", "What Arcus has (see capabilities)", "Status", "Owner", "Action"], rows)
    t["CAPS"] = md_table(["ID", "Capability", "Today", "Evidence / source", "Status", "Owner"],
                         [[f"`{c[0]}`", c[1], c[2], c[3], f"**{c[4]}**", c[5]] for c in C.CAPABILITIES])
    summary = []
    for fw in C.FRAMEWORKS:
        n = Counter(r[4] for r in fw["rows"])
        summary.append([f"[{fw['id']}]({fw['file']})", fw["title"], *(str(n.get(s, 0)) for s in C.STATUSES)])
    t["SUMMARY"] = md_table(["ID", "Framework", *C.STATUSES], summary)
    t["CSP"] = md_table(["Requirement (as reported)", "Status", "Owner", "Note"], [list(g) for g in C.CSP_GAPS])
    t["EVIDENCE"] = md_table(["File in the pack", "What", "Collected when", "Supports"], [list(e) for e in C.EVIDENCE])
    return t


def update_markdown(check: bool) -> list[str]:
    stale = []
    t = tables()
    for path in sorted(DOCS.glob("*.md")):
        text = path.read_text(encoding="utf-8")
        new = text
        for key, table in t.items():
            pattern = re.compile(rf"(<!-- matrix:{key} start -->\n)(?:.*?\n)?(<!-- matrix:{key} end -->)", re.DOTALL)
            new = pattern.sub(lambda m: m.group(1) + table + "\n" + m.group(2), new)
        if new != text:
            stale.append(path.name)
            if not check:
                path.write_text(new, encoding="utf-8", newline="\n")
    return stale


def build_xlsx(path: Path) -> None:
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.worksheet.datavalidation import DataValidation

    fills = {"Met": "C6EFCE", "Partly": "FFEB9C", "Gap": "FFC7CE", "N/A": "E7E6E6"}
    head_font = Font(bold=True, color="FFFFFF")
    head_fill = PatternFill("solid", fgColor="1F3864")
    wrap = Alignment(wrap_text=True, vertical="top")

    def sheet(wb, title, header, rows, widths, status_col=None):
        ws = wb.create_sheet(title)
        ws.append(header)
        for cell in ws[1]:
            cell.font, cell.fill, cell.alignment = head_font, head_fill, wrap
        for r in rows:
            ws.append(list(r))
        for i, w in enumerate(widths, start=1):
            ws.column_dimensions[ws.cell(1, i).column_letter].width = w
        for row in ws.iter_rows(min_row=2):
            for cell in row:
                cell.alignment = wrap
        if status_col:
            dv = DataValidation(type="list", formula1='"' + ",".join(C.STATUSES) + '"', allow_blank=False)
            ws.add_data_validation(dv)
            for row in ws.iter_rows(min_row=2, min_col=status_col, max_col=status_col):
                for cell in row:
                    dv.add(cell)
                    cell.fill = PatternFill("solid", fgColor=fills.get(cell.value, "FFFFFF"))
                    cell.font = Font(bold=True)
        ws.freeze_panes = "B2"
        ws.auto_filter.ref = ws.dimensions
        return ws

    wb = Workbook()
    ws = wb.active
    ws.title = "Read me"
    lines = [
        ["Arcus Service Desk: compliance control matrix"],
        ["Status: DRAFT for review by the Compliance lead, Security lead, DPO and Legal. Not legal advice."],
        ["Generated from docs/compliance/tools/controls.py by build_matrix.py; edit the data there, not this workbook."],
        ["Status meanings: Met = in place and evidenced today; Partly = built but not switched on, draft not approved, or partial; "
         "Gap = nothing in place; N/A = obligation of the customer or not yet assessable."],
        ["Control texts are NOT reproduced. 'Topic' is our own summary. Every row must be checked against the official text "
         "(see the 'Text check' column on each sheet)."],
        ["Owners are roles; names to be assigned by management."],
    ]
    for l in lines:
        ws.append(l)
    ws.column_dimensions["A"].width = 140
    ws["A1"].font = Font(bold=True, size=14)
    for row in ws.iter_rows(min_row=2):
        row[0].alignment = wrap

    summary = []
    for fw in C.FRAMEWORKS:
        n = Counter(r[4] for r in fw["rows"])
        summary.append([fw["id"], fw["title"], *(n.get(s, 0) for s in C.STATUSES), len(fw["rows"])])
    sheet(wb, "Summary", ["ID", "Framework", *C.STATUSES, "Rows"], summary, [10, 60, 8, 8, 8, 8, 8])

    gaps = []
    for fw in C.FRAMEWORKS:
        for ref, title, _req, _arcus, _src, status, owner, action in framework_rows(fw):
            if status in ("Gap", "Partly"):
                gaps.append([fw["id"], f"{ref} {title}", status, owner, action, "", "Open"])
    gaps.sort(key=lambda g: (0 if g[2] == "Gap" else 1, g[3], g[0]))
    sheet(wb, "Gap register", ["Framework", "Control", "Status", "Owner", "Action", "Target date", "Progress"],
          gaps, [10, 45, 9, 22, 80, 12, 12], status_col=3)

    for fw in C.FRAMEWORKS:
        rows = [[ref, title, req, arcus, src, status, owner, action, fw["verified"]]
                for ref, title, req, arcus, src, status, owner, action in framework_rows(fw)]
        ws = sheet(wb, fw["id"], ["Control ref", "Title", "Topic (our summary)", "What Arcus has", "Evidence / source",
                                   "Status", "Owner", "Action", "Text check"],
                   rows, [16, 30, 40, 45, 45, 9, 20, 60, 40], status_col=6)
        ws.insert_rows(1)
        ws["A1"] = f"{fw['title']}. Source: {fw['source']}"
        ws["A1"].font = Font(bold=True)
        ws.freeze_panes = "B3"
        ws.auto_filter.ref = f"A2:{ws.cell(2, ws.max_column).column_letter}{ws.max_row}"

    sheet(wb, "DESC CSP gaps", ["Requirement (as reported)", "Status", "Owner", "Note"], C.CSP_GAPS, [55, 9, 24, 80], status_col=2)
    sheet(wb, "Capabilities", ["ID", "Capability", "Today", "Evidence / source", "Status", "Owner"],
          C.CAPABILITIES, [14, 32, 80, 50, 9, 22], status_col=5)
    sheet(wb, "Evidence pack (CMP-10)", ["File", "What", "Collected when", "Supports"], C.EVIDENCE, [32, 70, 30, 30])

    # Fixed document properties so a rebuild without data changes is byte-stable in content.
    wb.properties.creator = "build_matrix.py"
    wb.save(path)


def main() -> int:
    check = "--check" in sys.argv
    errors = validate()
    if errors:
        print("\n".join(errors))
        return 1
    stale = update_markdown(check)
    if check:
        if stale:
            print("out of date: " + ", ".join(stale) + " (run build_matrix.py)")
            return 1
        print("markdown tables up to date")
        return 0
    build_xlsx(XLSX)
    print(f"wrote {XLSX.relative_to(DOCS.parent.parent)}; tables updated in: {', '.join(stale) or 'none'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
