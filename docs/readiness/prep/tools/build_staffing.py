"""Build SUP-10-staffing-calculator.xlsx (support staffing model + Sev-1 rota).

Run:  python docs/readiness/prep/tools/build_staffing.py
      python docs/readiness/prep/tools/build_staffing.py --check   (prints the model's
      default results computed in Python, so a reviewer can compare with Excel)

All numbers in the Inputs sheet are PLACEHOLDERS for the Support lead to replace.
"""
from __future__ import annotations

import math
import sys
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.worksheet.datavalidation import DataValidation

OUT = Path(__file__).resolve().parent.parent / "SUP-10-staffing-calculator.xlsx"

YELLOW = PatternFill("solid", fgColor="FFF2CC")
GREY = PatternFill("solid", fgColor="E7E6E6")
BOLD = Font(bold=True)
TITLE = Font(bold=True, size=14)

# --- Placeholder inputs -------------------------------------------------------
# (label, edition, tier, customers, agents per customer)
SEGMENTS = [
    ("Essentials, Standard support", 6, 10),
    ("Professional, Standard support", 8, 25),
    ("Professional, Premium support", 2, 40),
    ("Enterprise (Premium included)", 2, 120),
]
TICKETS_PER_AGENT_MONTH = 0.15  # tickets raised to Intertec support per customer agent per month
SEVERITIES = [
    # name, share of tickets, share reaching L2, share reaching L3, hours L1, hours L2, hours L3
    ("S1", 0.02, 0.90, 0.60, 2.0, 4.0, 8.0),
    ("S2", 0.13, 0.60, 0.30, 1.5, 3.0, 6.0),
    ("S3", 0.45, 0.30, 0.10, 1.0, 2.0, 4.0),
    ("S4", 0.40, 0.05, 0.00, 0.5, 1.0, 2.0),
]
GENERAL = [
    ("Contract hours per FTE per week", 40, "hours"),
    ("Weeks per month (average)", 4.33, "weeks"),
    ("Shrinkage (leave, training, meetings)", 0.30, "share"),
    ("Utilisation of productive time on tickets", 0.75, "share"),
    ("Staffed L1 hours per week (Sun–Thu 08:00–20:00 extended)", 60, "hours"),
    ("L1 people on shift at all staffed times", 1, "people"),
    ("Minimum L2 FTE", 1, "FTE"),
    ("Minimum L3 FTE (support share of engineering/ops)", 1, "FTE"),
    ("On-call rota lines (primary, secondary, duty manager)", 3, "lines"),
    ("Minimum people per rota line", 4, "people"),
    ("Loaded monthly cost per L1 FTE", 0, "currency"),
    ("Loaded monthly cost per L2 FTE", 0, "currency"),
    ("Loaded monthly cost per L3 FTE", 0, "currency"),
    ("On-call allowance per person per week on call", 0, "currency"),
]


def build() -> None:
    wb = Workbook()

    # ---------------------------------------------------------------- Inputs
    ws = wb.active
    ws.title = "Inputs"
    ws["A1"] = "SUP-10 Support staffing calculator — INPUTS (all values are placeholders)"
    ws["A1"].font = TITLE
    ws["A2"] = "Yellow cells are inputs. Replace with the sales forecast and real ticket data. DRAFT."
    ws.append([])
    ws.append(["Customer segments", "Customers", "Avg agents per customer", "Agents (calc)"])
    for c in ws[4]:
        c.font = BOLD
    seg_first = 5
    for i, (label, n, agents) in enumerate(SEGMENTS):
        r = seg_first + i
        ws.cell(r, 1, label)
        ws.cell(r, 2, n).fill = YELLOW
        ws.cell(r, 3, agents).fill = YELLOW
        ws.cell(r, 4, f"=B{r}*C{r}").fill = GREY
    seg_last = seg_first + len(SEGMENTS) - 1
    tot = seg_last + 1
    ws.cell(tot, 1, "Total").font = BOLD
    ws.cell(tot, 2, f"=SUM(B{seg_first}:B{seg_last})").fill = GREY
    ws.cell(tot, 4, f"=SUM(D{seg_first}:D{seg_last})").fill = GREY
    prem = tot + 1
    ws.cell(prem, 1, "Customers with 24×7 Severity 1 (Premium or Enterprise)")
    ws.cell(prem, 2, f"=B{seg_first + 2}+B{seg_first + 3}").fill = GREY

    tpa = prem + 2
    ws.cell(tpa, 1, "Tickets to Intertec support per customer agent per month").font = BOLD
    ws.cell(tpa, 2, TICKETS_PER_AGENT_MONTH).fill = YELLOW

    sev_head = tpa + 2
    ws.append([])
    heads = ["Severity", "Share of tickets", "Share reaching L2", "Share reaching L3",
             "Hours per ticket L1", "Hours per ticket L2", "Hours per ticket L3"]
    for j, h in enumerate(heads, start=1):
        ws.cell(sev_head, j, h).font = BOLD
    sev_first = sev_head + 1
    for i, row in enumerate(SEVERITIES):
        r = sev_first + i
        ws.cell(r, 1, row[0])
        for j, v in enumerate(row[1:], start=2):
            ws.cell(r, j, v).fill = YELLOW
    sev_last = sev_first + len(SEVERITIES) - 1
    ws.cell(sev_last + 1, 1, "Check: shares add up to 1")
    ws.cell(sev_last + 1, 2, f'=IF(ABS(SUM(B{sev_first}:B{sev_last})-1)<0.0001,"OK","FIX: shares must total 100%")')

    gen_head = sev_last + 3
    ws.cell(gen_head, 1, "General").font = BOLD
    gen = {}
    for i, (label, v, unit) in enumerate(GENERAL):
        r = gen_head + 1 + i
        ws.cell(r, 1, label)
        ws.cell(r, 2, v).fill = YELLOW
        ws.cell(r, 3, unit)
        gen[label] = f"Inputs!$B${r}"
    ws.column_dimensions["A"].width = 58
    for col in "BCDEFG":
        ws.column_dimensions[col].width = 18

    # ---------------------------------------------------------------- Model
    m = wb.create_sheet("Model")
    m["A1"] = "Model (calculated — do not edit)"
    m["A1"].font = TITLE
    tickets = f"Inputs!$D${tot}*Inputs!$B${tpa}"
    rows = [
        ("Tickets per month", f"={tickets}"),
    ]

    def level_hours(col_share: str | None, col_hours: str) -> str:
        parts = []
        for r in range(sev_first, sev_last + 1):
            share = f"Inputs!$B${r}"
            reach = f"*Inputs!${col_share}${r}" if col_share else ""
            parts.append(f"{share}{reach}*Inputs!${col_hours}${r}")
        return f"=({tickets})*(" + "+".join(parts) + ")"

    rows += [
        ("L1 hours per month", level_hours(None, "E")),
        ("L2 hours per month", level_hours("C", "F")),
        ("L3 hours per month", level_hours("D", "G")),
    ]
    prod = (f"({gen['Contract hours per FTE per week']}*{gen['Weeks per month (average)']}"
            f"*(1-{gen['Shrinkage (leave, training, meetings)']})"
            f"*{gen['Utilisation of productive time on tickets']})")
    rows += [
        ("Productive ticket hours per FTE per month", f"={prod}"),
    ]
    for j, (label, f) in enumerate(rows, start=3):
        m.cell(j, 1, label)
        m.cell(j, 2, f).number_format = "0.0"
    R = {label: f"$B${j}" for j, (label, _) in enumerate(rows, start=3)}
    r0 = 3 + len(rows) + 1
    m.cell(r0, 1, "FTE").font = BOLD
    m.cell(r0, 2, "By workload").font = BOLD
    m.cell(r0, 3, "By coverage / minimum").font = BOLD
    m.cell(r0, 4, "Needed").font = BOLD
    m.cell(r0, 5, "Monthly cost").font = BOLD
    cov = (f"{gen['Staffed L1 hours per week (Sun–Thu 08:00–20:00 extended)']}"
           f"*{gen['L1 people on shift at all staffed times']}"
           f"/({gen['Contract hours per FTE per week']}*(1-{gen['Shrinkage (leave, training, meetings)']}))")
    lv = [
        ("L1", R["L1 hours per month"], cov, gen["Loaded monthly cost per L1 FTE"]),
        ("L2", R["L2 hours per month"], gen["Minimum L2 FTE"], gen["Loaded monthly cost per L2 FTE"]),
        ("L3", R["L3 hours per month"], gen["Minimum L3 FTE (support share of engineering/ops)"],
         gen["Loaded monthly cost per L3 FTE"]),
    ]
    for i, (name, hrs, minimum, cost) in enumerate(lv, start=1):
        r = r0 + i
        m.cell(r, 1, name)
        m.cell(r, 2, f"={hrs}/{R['Productive ticket hours per FTE per month']}").number_format = "0.00"
        m.cell(r, 3, f"={minimum}").number_format = "0.00"
        m.cell(r, 4, f"=ROUNDUP(MAX(B{r},C{r}),0)")
        m.cell(r, 5, f"=D{r}*{cost}").number_format = "#,##0"
    tr = r0 + len(lv) + 1
    m.cell(tr, 1, "Total support FTE").font = BOLD
    m.cell(tr, 4, f"=SUM(D{r0 + 1}:D{tr - 1})").font = BOLD
    oc = tr + 2
    m.cell(oc, 1, "24×7 Severity 1 on-call").font = BOLD
    m.cell(oc + 1, 1, "Needed? (any Premium/Enterprise customer)")
    m.cell(oc + 1, 2, f'=IF(Inputs!$B${prem}>0,"Yes","No")')
    m.cell(oc + 2, 1, "People needed on the rota (lines × minimum per line)")
    m.cell(oc + 2, 2, f"=IF(B{oc + 1}=\"Yes\",{gen['On-call rota lines (primary, secondary, duty manager)']}"
                      f"*{gen['Minimum people per rota line']},0)")
    m.cell(oc + 3, 1, "Support + L3 staff available for the rota")
    m.cell(oc + 3, 2, f"=D{tr}")
    m.cell(oc + 4, 1, "Enough people for a sustainable rota?")
    m.cell(oc + 4, 2, f'=IF(B{oc + 1}="No","n/a",IF(B{oc + 3}>=B{oc + 2},"Yes",'
                      f'"NO: add "&(B{oc + 2}-B{oc + 3})&" people to the rota (managers can cover the duty-manager line)"))')
    m.cell(oc + 5, 1, "On-call allowance per month (3 people on call each week)")
    m.cell(oc + 5, 2, f"=IF(B{oc + 1}=\"Yes\",{gen['On-call rota lines (primary, secondary, duty manager)']}"
                      f"*{gen['On-call allowance per person per week on call']}*{gen['Weeks per month (average)']},0)")
    m.cell(oc + 6, 1, "Total monthly support cost (salaries + on-call)").font = BOLD
    m.cell(oc + 6, 2, f"=SUM(E{r0 + 1}:E{tr - 1})+B{oc + 5}").number_format = "#,##0"
    m.cell(oc + 7, 1, "Cost per customer agent per month")
    m.cell(oc + 7, 2, f"=IF(Inputs!$D${tot}>0,B{oc + 6}/Inputs!$D${tot},0)").number_format = "#,##0.00"
    m.column_dimensions["A"].width = 60
    for col in "BCDE":
        m.column_dimensions[col].width = 20

    # ---------------------------------------------------------------- Scenarios
    s = wb.create_sheet("Scenarios")
    s["A1"] = "Scenarios: the same model with customer numbers scaled"
    s["A1"].font = TITLE
    s.append([])
    s.append(["Multiplier", "Agents", "Tickets / month", "L1 FTE", "L2 FTE", "L3 FTE", "Total FTE"])
    for c in s[3]:
        c.font = BOLD
    for i, mult in enumerate([1, 2, 4, 8]):
        r = 4 + i
        s.cell(r, 1, mult).fill = YELLOW
        s.cell(r, 2, f"=Inputs!$D${tot}*A{r}")
        s.cell(r, 3, f"=B{r}*Inputs!$B${tpa}").number_format = "0"
        for k, (name, _, minimum, _) in enumerate(lv):
            hrs_row = rows[1 + k][1].lstrip("=").replace(f"({tickets})", f"(C{r})")
            s.cell(r, 4 + k,
                   f"=ROUNDUP(MAX(({hrs_row})/Model!{R['Productive ticket hours per FTE per month']},{minimum}),0)")
        s.cell(r, 7, f"=SUM(D{r}:F{r})")
    for col in "ABCDEFG":
        s.column_dimensions[col].width = 16

    # ---------------------------------------------------------------- Sev1 rota
    o = wb.create_sheet("Sev1 rota")
    o["A1"] = "SUP-05 Severity 1 on-call rota — 13 weeks"
    o["A1"].font = TITLE
    o["A2"] = "Type names in the yellow lists (up to 8 each). Handover Sunday 09:00 GST. Log swaps in the last column."
    o["A4"] = "Primary (support)"
    o["B4"] = "Secondary (platform / L3)"
    o["C4"] = "Duty manager"
    for c in o[4]:
        c.font = BOLD
    defaults = (["Support engineer 1", "Support engineer 2", "Support engineer 3", "Support engineer 4"],
                ["Cloud Ops 1", "Cloud Ops 2", "Developer 1", "Developer 2"],
                ["Support lead", "Cloud Ops lead", "Engineering lead", "Head of operations"])
    for col, names in enumerate(defaults, start=1):
        for i in range(8):
            cell = o.cell(5 + i, col, names[i] if i < len(names) else None)
            cell.fill = YELLOW
    o["E4"] = "First week starts (Sunday)"
    o["E4"].font = BOLD
    o["F4"] = "=DATE(2027,1,3)"
    o["F4"].fill = YELLOW
    o["F4"].number_format = "dd mmm yyyy"
    hr = 15
    for j, h in enumerate(["Week", "From (Sun 09:00)", "To (Sun 09:00)", "Primary", "Secondary",
                           "Duty manager", "Swaps / notes"], start=1):
        o.cell(hr, j, h).font = BOLD
    for w in range(13):
        r = hr + 1 + w
        o.cell(r, 1, w + 1)
        o.cell(r, 2, f"=$F$4+7*(A{r}-1)").number_format = "ddd dd mmm yyyy"
        o.cell(r, 3, f"=B{r}+7").number_format = "ddd dd mmm yyyy"
        for k, col in enumerate("ABC"):
            rng = f"${col}$5:${col}$12"
            o.cell(r, 4 + k, f'=IF(COUNTA({rng})=0,"",INDEX({rng},MOD(A{r}-1,COUNTA({rng}))+1))')
        o.cell(r, 7).fill = YELLOW
    o.cell(hr + 15, 1, "Check: nobody is primary and secondary in the same week")
    o.cell(hr + 15, 4, f'=IF(SUMPRODUCT(--(D{hr + 1}:D{hr + 13}=E{hr + 1}:E{hr + 13}))=0,"OK","CONFLICT")')
    for col, wdt in zip("ABCDEFG", [22, 22, 22, 22, 22, 22, 30]):
        o.column_dimensions[col].width = wdt
    for row in o.iter_rows(min_row=hr, max_row=hr + 13):
        for c in row:
            c.alignment = Alignment(vertical="top")

    # Positive-number validation on numeric inputs
    dv = DataValidation(type="decimal", operator="greaterThanOrEqual", formula1="0", allow_blank=True)
    ws.add_data_validation(dv)
    dv.add(f"B{seg_first}:C{seg_last}")
    dv.add(f"B{sev_first}:G{sev_last}")

    wb.save(OUT)
    print(f"wrote {OUT}")


def python_check() -> None:
    """The default answer, computed without Excel, for comparison."""
    agents = sum(n * a for _, n, a in SEGMENTS)
    tickets = agents * TICKETS_PER_AGENT_MONTH
    g = {k: v for k, v, _ in GENERAL}
    l1 = tickets * sum(s[1] * s[4] for s in SEVERITIES)
    l2 = tickets * sum(s[1] * s[2] * s[5] for s in SEVERITIES)
    l3 = tickets * sum(s[1] * s[3] * s[6] for s in SEVERITIES)
    prod = (g["Contract hours per FTE per week"] * g["Weeks per month (average)"]
            * (1 - g["Shrinkage (leave, training, meetings)"])
            * g["Utilisation of productive time on tickets"])
    cov = (g["Staffed L1 hours per week (Sun–Thu 08:00–20:00 extended)"]
           * g["L1 people on shift at all staffed times"]
           / (g["Contract hours per FTE per week"] * (1 - g["Shrinkage (leave, training, meetings)"])))
    f1 = math.ceil(max(l1 / prod, cov))
    f2 = math.ceil(max(l2 / prod, g["Minimum L2 FTE"]))
    f3 = math.ceil(max(l3 / prod, g["Minimum L3 FTE (support share of engineering/ops)"]))
    print(f"agents={agents} tickets/month={tickets:.1f} hours L1={l1:.1f} L2={l2:.1f} L3={l3:.1f}")
    print(f"productive h/FTE/month={prod:.1f} L1 coverage FTE={cov:.2f}")
    print(f"FTE needed: L1={f1} L2={f2} L3={f3} total={f1 + f2 + f3}")


if __name__ == "__main__":
    if "--check" in sys.argv:
        python_check()
    else:
        build()
        python_check()
