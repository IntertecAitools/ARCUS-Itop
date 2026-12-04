"""Builds IMP-05 (Markdown + workbook) from uat_scripts.py.

    python docs/delivery/tools/build_uat.py
"""
from pathlib import Path
import sys

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.worksheet.datavalidation import DataValidation

sys.path.insert(0, str(Path(__file__).parent))
from uat_scripts import PRACTICES, S  # noqa: E402

OUT = Path(__file__).resolve().parent.parent
MD = OUT / "IMP-05-uat-script-library.md"
XLSX = OUT / "IMP-05-uat-scripts.xlsx"

INTRO = """# IMP-05 — UAT script library

**Status:** draft for Delivery review · **Use in:** phase 6 of the implementation method (IMP-01) · **Workbook:** [IMP-05-uat-scripts.xlsx](IMP-05-uat-scripts.xlsx) (the same scripts, with columns for results and a defect log)

These are the standard user acceptance tests for Arcus Service Desk, one set per practice. They were built from the product's real screens and from the internal test-case workbook (`Intertec_Servicedesk_Test_Cases.xlsx`, sheets *UAT Tests* and *Smoke Checklist*); the **Source** column names the workbook test or product area each one comes from. Scripts only cover what the product does today.

## How to use them

1. **Adapt** before UAT: replace sample services, teams and priorities with the customer's (solution design, IMP-01 phase 2). Remove scripts for practices or editions not in scope; Problem, Change, request forms and approvals need Professional or Enterprise (the **Edition** column gives the lowest edition for each script).
2. **Prepare** test accounts, one per role used (Service Desk Agent, Support Agent, Problem Manager, Change Supervisor / Implementor / Approver, Service Manager, Administrator, Portal user, Portal power user) and the data in each *Preconditions* cell.
3. **Run** in the customer's staging tenant, in the order given (some scripts use the ticket made by the one before).
4. **Record** in the workbook: Pass / Fail / Blocked, actual result, tester, date. Every Fail gets a defect (severity 1 blocker – 4 cosmetic).
5. **Sign off** when no severity 1–2 defect is open (IMP-01, phase 6).

Roles are the product's staff profiles. "End user" means someone using the self-service portal.

"""


def md_escape(t: str) -> str:
    return t.replace("|", "\\|")


def build_md():
    lines = [INTRO, "## Summary\n", "| Practice | Scripts | Lowest edition |", "|---|---|---|"]
    for pid, (name, ed) in PRACTICES.items():
        n = sum(1 for s in S if s["practice"] == pid)
        lines.append(f"| [{name}](#{name.lower().replace(' ', '-')}) | {n} | {ed} |")
    lines.append(f"| **Total** | **{len(S)}** | |\n")
    for pid, (name, _) in PRACTICES.items():
        lines.append(f"## {name}\n")
        for s in (x for x in S if x["practice"] == pid):
            lines.append(f"### {s['id']} — {s['scenario']}\n")
            lines.append(f"**Role:** {s['role']} · **Edition:** {s['edition']}+ · **Priority:** {s['priority']} · **Source:** {s['source']}\n")
            lines.append(f"**Preconditions:** {s['pre']}\n")
            lines.append("**Steps**\n")
            for i, st in enumerate(s["steps"], 1):
                lines.append(f"{i}. {st}")
            lines.append(f"\n**Expected:** {s['expected']}\n")
            lines.append("Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______\n")
    MD.write_text("\n".join(lines), encoding="utf-8")


HEAD = ["Test ID", "Practice", "Scenario", "Role", "Edition", "Preconditions", "Steps", "Expected result",
        "Priority", "Source", "Status", "Actual result", "Tested by", "Test date", "Defect ID", "Comments"]
WIDTH = [13, 22, 34, 22, 12, 36, 60, 50, 9, 18, 11, 36, 14, 12, 11, 30]
HFILL = PatternFill("solid", fgColor="1F3A5F")
HFONT = Font(bold=True, color="FFFFFF")
WRAP = Alignment(wrap_text=True, vertical="top")


def header(ws, cols, widths):
    ws.append(cols)
    for i, c in enumerate(ws[1], 0):
        c.fill, c.font, c.alignment = HFILL, HFONT, WRAP
        ws.column_dimensions[c.column_letter].width = widths[i]
    ws.freeze_panes = "A2"


def build_xlsx():
    wb = Workbook()
    rd = wb.active
    rd.title = "Read me"
    rd.column_dimensions["A"].width = 110
    for line in INTRO.replace("**", "").replace("#", "").splitlines():
        rd.append([line])
        rd.cell(rd.max_row, 1).alignment = WRAP
    rd["A1"].font = Font(bold=True, size=14)

    ws = wb.create_sheet("UAT scripts")
    header(ws, HEAD, WIDTH)
    for s in S:
        ws.append([s["id"], PRACTICES[s["practice"]][0], s["scenario"], s["role"], s["edition"], s["pre"],
                   "\n".join(f"{i}. {t}" for i, t in enumerate(s["steps"], 1)), s["expected"],
                   s["priority"], s["source"], "Not run", "", "", "", "", ""])
        for c in ws[ws.max_row]:
            c.alignment = WRAP
    last = ws.max_row
    dv = DataValidation(type="list", formula1='"Not run,Pass,Fail,Blocked,N/A"', allow_blank=True)
    ws.add_data_validation(dv)
    dv.add(f"K2:K{last}")
    ws.auto_filter.ref = f"A1:P{last}"

    sm = wb.create_sheet("Summary", 1)
    header(sm, ["Practice", "Scripts", "Pass", "Fail", "Blocked", "Not run", "N/A", "% passed (of run)"],
           [30, 10, 10, 10, 10, 10, 10, 18])
    rng = f"'UAT scripts'!$B$2:$B${last}"
    st = f"'UAT scripts'!$K$2:$K${last}"
    for r, (pid, (name, _)) in enumerate(PRACTICES.items(), 2):
        sm.append([name, f"=COUNTIF({rng},A{r})"] +
                  [f'=COUNTIFS({rng},$A{r},{st},"{k}")' for k in ("Pass", "Fail", "Blocked", "Not run", "N/A")] +
                  [f'=IFERROR(C{r}/(C{r}+D{r}+E{r}),"-")'])
    t = sm.max_row + 1
    sm.append(["Total"] + [f"=SUM({c}2:{c}{t - 1})" for c in "BCDEFG"] + [f'=IFERROR(C{t}/(C{t}+D{t}+E{t}),"-")'])
    for c in sm[t]:
        c.font = Font(bold=True)
    for r in range(2, t + 1):
        sm[f"H{r}"].number_format = "0%"

    dl = wb.create_sheet("Defect log")
    header(dl, ["Defect ID", "Test ID", "Severity (1-4)", "Summary", "Steps to reproduce", "Raised by", "Raised on",
                "Owner", "Status", "Fixed in", "Retest result", "Retest date"],
           [11, 13, 13, 40, 50, 14, 12, 14, 12, 14, 14, 12])
    sev = DataValidation(type="list", formula1='"1 Blocker,2 Major,3 Minor,4 Cosmetic"', allow_blank=True)
    sts = DataValidation(type="list", formula1='"Open,In progress,Fixed,Retest passed,Closed,Rejected"', allow_blank=True)
    dl.add_data_validation(sev)
    dl.add_data_validation(sts)
    sev.add("C2:C500")
    sts.add("I2:I500")

    so = wb.create_sheet("Sign-off")
    so.column_dimensions["A"].width = 34
    so.column_dimensions["B"].width = 60
    for row in [["UAT sign-off"], [], ["Customer"], ["Environment / tenant"], ["UAT period"],
                ["Scripts run / passed", "='Summary'!B" + str(t) + " & \" / \" & 'Summary'!C" + str(t)],
                ["Open severity 1-2 defects", '=COUNTIFS(\'Defect log\'!C:C,"1*",\'Defect log\'!I:I,"<>Closed")+COUNTIFS(\'Defect log\'!C:C,"2*",\'Defect log\'!I:I,"<>Closed")'],
                ["Accepted with workarounds (defect IDs)"], [],
                ["Customer project lead (name, date)"], ["Signature"], [],
                ["Arcus delivery lead (name, date)"], ["Signature"]]:
        so.append(row)
    so["A1"].font = Font(bold=True, size=14)
    wb.save(XLSX)


if __name__ == "__main__":
    build_md()
    build_xlsx()
    print(f"{len(S)} scripts -> {MD.name}, {XLSX.name}")
