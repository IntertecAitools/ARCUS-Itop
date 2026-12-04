"""Builds GTM-06, the quick quote tool (docs/delivery/GTM-06-quick-quote.xlsx).

    python docs/delivery/tools/build_quote.py

Editions, limits, pack sizes and add-ons follow the product's edition table
(backend/src/platform/licensing/editions.ts). Every PRICE is a placeholder
marked DRAFT until Finance approves: change them on the "Price list" sheet.
"""
from pathlib import Path

from openpyxl import Workbook
from openpyxl.formatting.rule import FormulaRule
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.worksheet.datavalidation import DataValidation

OUT = Path(__file__).resolve().parent.parent / "GTM-06-quick-quote.xlsx"

NAVY = PatternFill("solid", fgColor="1F3A5F")
INPUT = PatternFill("solid", fgColor="FFF4CC")
DRAFT = PatternFill("solid", fgColor="F8D7DA")
CALC = PatternFill("solid", fgColor="EEF2F7")
WHITE_B = Font(bold=True, color="FFFFFF")
BOLD = Font(bold=True)
RED_B = Font(bold=True, color="9C0006")
THIN = Side(style="thin", color="BFC7D5")
BOX = Border(top=THIN, bottom=THIN, left=THIN, right=THIN)
WRAP = Alignment(wrap_text=True, vertical="top")
MONEY = '#,##0.00'

wb = Workbook()

# ----------------------------------------------------------------- Read me
rd = wb.active
rd.title = "Read me"
rd.column_dimensions["A"].width = 120
for line in [
    "Arcus Service Desk — quick quote tool (GTM-06)",
    "",
    "DRAFT: every price on the 'Price list' sheet is a PLACEHOLDER until Finance approves. Do not send a quote from this file to a customer before then.",
    "",
    "How to use",
    "1. Fill the yellow cells on the 'Quote' sheet: customer, edition, hosting, agents, term, billing, packs, add-ons and services.",
    "2. Read the result: the entitlements the licence will carry, the price per line, discounts and totals.",
    "3. Warnings in red mean the order is not valid as entered (for example AI packs on Essentials).",
    "",
    "Where the rules come from",
    "- Editions, included features, CI / AI / storage limits, pack sizes and add-ons: the product's edition table (backend/src/platform/licensing/editions.ts), confirmed by Product and Sales on 2026-11-17.",
    "- Agents = named staff accounts with an agent profile. Requesters and portal users are free and never counted.",
    "- Storage limits and storage packs apply to SaaS only; a dedicated installation has no storage limit.",
    "- Premium support is included in Enterprise.",
    "",
    "What is not decided yet (Finance / Commercial)",
    "- All prices, the currency, term discounts, volume tiers, minimum agents, payment terms, perpetual licence pricing and annual maintenance %.",
    "- The SKU list (LIC-16). SKU codes on the price list are suggestions.",
    "",
    "Regenerate this file with: python docs/delivery/tools/build_quote.py (edit prices in the file after generating, or in the script).",
]:
    rd.append([line])
    rd.cell(rd.max_row, 1).alignment = WRAP
rd["A1"].font = Font(bold=True, size=14)
rd["A3"].font = RED_B
rd["A3"].fill = DRAFT

# ----------------------------------------------------------------- Price list
pl = wb.create_sheet("Price list")
for col, w in zip("ABCDEF", [34, 22, 16, 16, 16, 50]):
    pl.column_dimensions[col].width = w
pl["A1"] = "PRICE LIST — DRAFT PLACEHOLDERS, NOT APPROVED BY FINANCE"
pl["A1"].font = RED_B
pl["A1"].fill = DRAFT
pl.merge_cells("A1:F1")
pl["A2"] = "Currency"
pl["B2"] = "USD"
pl["B2"].fill = INPUT
pl["C2"] = "(placeholder: confirm with Finance)"

pl.append([])
pl.append(["Subscription, per agent per month", "SKU (suggested)", "Essentials", "Professional", "Enterprise", "Notes"])
for c in pl[4]:
    c.fill, c.font = NAVY, WHITE_B
pl.append(["Named agent — SaaS", "ARC-{ED}-SAAS-AG", 25, 49, 79, "DRAFT"])           # row 5
pl.append(["Named agent — dedicated installation", "ARC-{ED}-DEP-AG", 30, 55, 89, "DRAFT"])  # row 6
pl.append(["Concurrent agent seat (shared)", "ARC-{ED}-CONC", 60, 110, 175, "DRAFT; optional, for shift teams"])  # row 7
for r in (5, 6, 7):
    for c in "CDE":
        pl[f"{c}{r}"].fill = DRAFT
        pl[f"{c}{r}"].number_format = MONEY

pl.append([])
pl.append(["Packs and add-ons, per month", "SKU (suggested)", "Price", "Unit", "", "Notes"])  # row 9
for c in pl[9]:
    c.fill, c.font = NAVY, WHITE_B
rows = [
    ("CI pack (+1,000 configuration items)", "ARC-PACK-CI", 50, "per pack", "DRAFT"),               # 10
    ("AI pack (+5,000 AI actions a month)", "ARC-PACK-AI", 75, "per pack", "DRAFT; Professional and Enterprise only"),  # 11
    ("Storage pack (+100 GB, SaaS)", "ARC-PACK-STO", 40, "per pack", "DRAFT; SaaS only"),          # 12
    ("Bring your own key (BYOK)", "ARC-ADD-BYOK", 500, "flat", "DRAFT"),                           # 13
    ("Dedicated instance (single-customer SaaS)", "ARC-ADD-DEDI", 1500, "flat", "DRAFT"),          # 14
    ("Premium support", "ARC-ADD-PSUP", 20, "% of subscription", "DRAFT; included in Enterprise"), # 15
]
for row in rows:
    pl.append(list(row[:4]) + ["", row[4]])
for r in range(10, 16):
    pl[f"C{r}"].fill = DRAFT
    pl[f"C{r}"].number_format = MONEY if r != 15 else "0"

pl.append([])
pl.append(["Services, one-off", "SKU (suggested)", "Price", "Unit", "", "Notes"])  # row 17
for c in pl[17]:
    c.fill, c.font = NAVY, WHITE_B
for row in [
    ("Implementation / consulting day", "ARC-SVC-DAY", 900, "per day", "DRAFT"),                  # 18
    ("Administrator course (2 days, up to 8)", "ARC-TRN-ADM", 3000, "per course", "DRAFT"),        # 19
    ("Agent course (1 day, up to 12)", "ARC-TRN-AGT", 1500, "per course", "DRAFT"),                # 20
    ("Train-the-trainer (1 day + co-delivery)", "ARC-TRN-TTT", 2500, "per course", "DRAFT"),       # 21
]:
    pl.append(list(row[:4]) + ["", row[4]])
for r in range(18, 22):
    pl[f"C{r}"].fill = DRAFT
    pl[f"C{r}"].number_format = MONEY

pl.append([])
pl.append(["Term and volume", "", "Value", "", "", "Notes"])  # row 23
for c in pl[23]:
    c.fill, c.font = NAVY, WHITE_B
for row in [
    ("Discount — 1-year term", "", 0, "", "", "DRAFT"),                  # 24
    ("Discount — 2-year term", "", 0.05, "", "", "DRAFT"),               # 25
    ("Discount — 3-year term", "", 0.10, "", "", "DRAFT"),               # 26
    ("Uplift — monthly billing (vs annual)", "", 0.10, "", "", "DRAFT"), # 27
    ("Volume discount from 100 agents", "", 0.05, "", "", "DRAFT"),      # 28
    ("Volume discount from 250 agents", "", 0.10, "", "", "DRAFT"),      # 29
    ("Minimum agents", "", 5, "", "", "DRAFT"),                          # 30
]:
    pl.append(list(row))
for r in range(24, 31):
    pl[f"C{r}"].fill = DRAFT
    pl[f"C{r}"].number_format = "0%" if r < 30 else "0"

pl.append([])
pl.append(["Edition limits (from the product — not prices)", "", "Essentials", "Professional", "Enterprise", "Source: editions.ts"])  # row 32
for c in pl[32]:
    c.fill, c.font = NAVY, WHITE_B
pl.append(["CIs included", "", 2500, 10000, 50000, ""])                  # 33
pl.append(["AI actions a month per agent", "", 0, 300, 500, ""])         # 34
pl.append(["Storage included, GB (SaaS)", "", 100, 250, 500, ""])        # 35
pl.append(["CIs per CI pack", "", 1000, "", "", ""])                     # 36
pl.append(["AI actions per AI pack", "", 5000, "", "", ""])              # 37
pl.append(["GB per storage pack", "", 100, "", "", ""])                  # 38

# ----------------------------------------------------------------- Edition matrix
em = wb.create_sheet("Editions")
em.column_dimensions["A"].width = 44
for c in "BCD":
    em.column_dimensions[c].width = 15
em.append(["Feature (product licence feature)", "Essentials", "Professional", "Enterprise"])
for c in em[1]:
    c.fill, c.font = NAVY, WHITE_B
FEATURES = [
    ("Service desk: incidents, requests, portal, email to ticket", 1, 1, 1),
    ("Service levels: SLAs, business hours, SLA dashboard", 1, 1, 1),
    ("Knowledge base with review workflow", 1, 1, 1),
    ("Configuration items (CMDB) and impact view", 1, 1, 1),
    ("Import, sync sources and export", 1, 1, 1),
    ("Problem management and root-cause help", 0, 1, 1),
    ("Change management, CAB, calendar, risk", 0, 1, 1),
    ("Approvals and request forms", 0, 1, 1),
    ("Analytics", 0, 1, 1),
    ("AI assistance", 0, 1, 1),
    ("Single sign-on", 0, 1, 1),
    ("Multiple organisations", 0, 0, 1),
    ("Audit and sync", 0, 0, 1),
    ("Premium support included", 0, 0, 1),
]
for name, *v in FEATURES:
    em.append([name] + ["✓" if x else "—" for x in v])

# ----------------------------------------------------------------- Quote
q = wb.create_sheet("Quote", 1)
for col, w in zip("ABCDEF", [40, 18, 14, 16, 18, 44]):
    q.column_dimensions[col].width = w
q["A1"] = "Arcus Service Desk — quick quote"
q["A1"].font = Font(bold=True, size=14)
q["A2"] = "DRAFT — placeholder prices, not approved by Finance. Not for customers."
q["A2"].font = RED_B
q["A2"].fill = DRAFT
q.merge_cells("A2:F2")

inputs = [
    ("Customer", "Example Customer LLC"),              # 4
    ("Quote date", "=TODAY()"),                        # 5
    ("Edition", "Professional"),                       # 6
    ("Hosting", "SaaS"),                               # 7
    ("Named agents", 50),                              # 8
    ("Concurrent agent seats", 0),                     # 9
    ("Term (years)", 3),                               # 10
    ("Billing", "Annual"),                             # 11
    ("CI packs", 0),                                   # 12
    ("AI packs", 0),                                   # 13
    ("Storage packs (SaaS)", 0),                       # 14
    ("Bring your own key (BYOK)", "No"),               # 15
    ("Dedicated instance", "No"),                      # 16
    ("Premium support", "No"),                         # 17
    ("Implementation days", 15),                       # 18
    ("Administrator courses", 1),                      # 19
    ("Agent courses", 2),                              # 20
    ("Train-the-trainer courses", 0),                  # 21
]
q["A3"] = "Inputs"
q["A3"].font = BOLD
for i, (label, val) in enumerate(inputs, start=4):
    q[f"A{i}"] = label
    q[f"B{i}"] = val
    q[f"B{i}"].fill = INPUT
    q[f"B{i}"].border = BOX
q["B5"].number_format = "yyyy-mm-dd"

def dv(formula, cells):
    d = DataValidation(type="list", formula1=formula, allow_blank=False)
    q.add_data_validation(d)
    d.add(cells)

dv('"Essentials,Professional,Enterprise"', "B6")
dv('"SaaS,Dedicated installation"', "B7")
dv('"1,2,3"', "B10")
dv('"Annual,Monthly"', "B11")
dv('"Yes,No"', "B15:B17")
whole = DataValidation(type="whole", operator="between", formula1="0", formula2="100000")
q.add_data_validation(whole)
whole.add("B8:B9")
whole.add("B12:B14")
whole.add("B18:B21")

# helper: edition column on the price list (C/D/E)
ED = 'MATCH($B$6,{"Essentials","Professional","Enterprise"},0)'
q["D4"] = "Edition index"
q["E4"] = f"={ED}"
q["D5"] = "SaaS?"
q["E5"] = '=$B$7="SaaS"'
for c in ("D4", "D5", "E4", "E5"):
    q[c].font = Font(color="808080", italic=True)

# Entitlements
q["A23"] = "What the licence will carry"
q["A23"].font = BOLD
ent = [
    ("Named agents", "=B8"),                                                                              # 24
    ("Concurrent seats", "=B9"),                                                                          # 25
    ("CI limit", "=INDEX('Price list'!C33:E33,E4)+B12*'Price list'!C36"),                                 # 26
    ("AI actions a month", "=B8*INDEX('Price list'!C34:E34,E4)+B13*'Price list'!C37"),                    # 27
    ("Storage, GB", "=IF(E5,INDEX('Price list'!C35:E35,E4)+B14*'Price list'!C38,\"Not limited (dedicated)\")"),  # 28
    ("Premium support", "=IF(OR(B6=\"Enterprise\",B17=\"Yes\"),\"Yes\" & IF(B6=\"Enterprise\",\" (included)\",\"\"),\"No\")"),  # 29
]
for i, (label, f) in enumerate(ent, start=24):
    q[f"A{i}"] = label
    q[f"B{i}"] = f
    q[f"B{i}"].fill = CALC
    q[f"B{i}"].number_format = "#,##0"

# Warnings
q["D23"] = "Checks"
q["D23"].font = BOLD
warn = [
    '=IF(AND(B13>0,B6="Essentials"),"AI packs need Professional or Enterprise","")',
    '=IF(AND(B14>0,NOT(E5)),"Storage packs are SaaS only","")',
    "=IF(B8<'Price list'!C30,\"Below the minimum of \"&'Price list'!C30&\" agents\",\"\")",
    '=IF(AND(B16="Yes",NOT(E5)),"A dedicated installation is already single-customer: no Dedicated instance add-on","")',
    '=IF(AND(B17="Yes",B6="Enterprise"),"Premium support is already included in Enterprise","")',
]
for i, f in enumerate(warn, start=24):
    q[f"D{i}"] = f
    q[f"D{i}"].font = RED_B
    q.merge_cells(f"D{i}:F{i}")

# Price lines (monthly), row 32 on
q["A31"] = "Price per month (list)"
q["A31"].font = BOLD
q.append([])
hdr = 32
for col, t in zip("ABCDE", ["Line", "Quantity", "Unit price", "Per month", "Note"]):
    q[f"{col}{hdr}"] = t
    q[f"{col}{hdr}"].fill, q[f"{col}{hdr}"].font = NAVY, WHITE_B
lines = [
    ("Named agents", "=B8", "=IF(E5,INDEX('Price list'!C5:E5,E4),INDEX('Price list'!C6:E6,E4))", ""),          # 33
    ("Concurrent agent seats", "=B9", "=INDEX('Price list'!C7:E7,E4)", ""),                                     # 34
    ("CI packs", "=B12", "='Price list'!C10", ""),                                                              # 35
    ("AI packs", "=IF(B6=\"Essentials\",0,B13)", "='Price list'!C11", "Not on Essentials"),                     # 36
    ("Storage packs", "=IF(E5,B14,0)", "='Price list'!C12", "SaaS only"),                                       # 37
    ("BYOK", "=IF(B15=\"Yes\",1,0)", "='Price list'!C13", ""),                                                  # 38
    ("Dedicated instance", "=IF(AND(B16=\"Yes\",E5),1,0)", "='Price list'!C14", "SaaS only"),                   # 39
]
for i, (name, qty, unit, note) in enumerate(lines, start=33):
    q[f"A{i}"], q[f"B{i}"], q[f"C{i}"], q[f"E{i}"] = name, qty, unit, note
    q[f"D{i}"] = f"=B{i}*C{i}"
q["A40"] = "Premium support"
q["B40"] = '=IF(AND(B17="Yes",B6<>"Enterprise"),1,0)'
q["C40"] = "='Price list'!C15/100*SUM(D33:D34)"
q["D40"] = "=B40*C40"
q["E40"] = "% of agent subscription"
q["A41"] = "Subtotal per month (list)"
q["D41"] = "=SUM(D33:D40)"
q["A41"].font = q["D41"].font = BOLD
for r in range(33, 42):
    for c in "CD":
        q[f"{c}{r}"].number_format = MONEY

# Discounts and totals
q["A43"] = "Term discount"
q["B43"] = "=INDEX('Price list'!C24:C26,B10)"
q["A44"] = "Volume discount"
q["B44"] = "=IF(B8>=250,'Price list'!C29,IF(B8>=100,'Price list'!C28,0))"
q["A45"] = "Monthly billing uplift"
q["B45"] = "=IF(B11=\"Monthly\",'Price list'!C27,0)"
for r in (43, 44, 45):
    q[f"B{r}"].number_format = "0%"
q["A46"] = "Net per month"
q["D46"] = "=D41*(1-B43)*(1-B44)*(1+B45)"
q["A47"] = "Net per year (subscription)"
q["D47"] = "=D46*12"
q["A48"] = "Subscription over the term"
q["D48"] = "=D47*B10"

q["A50"] = "One-off services"
q["A50"].font = BOLD
svc = [
    ("Implementation days", "=B18", "='Price list'!C18"),       # 51
    ("Administrator courses", "=B19", "='Price list'!C19"),     # 52
    ("Agent courses", "=B20", "='Price list'!C20"),             # 53
    ("Train-the-trainer courses", "=B21", "='Price list'!C21"), # 54
]
for i, (name, qty, unit) in enumerate(svc, start=51):
    q[f"A{i}"], q[f"B{i}"], q[f"C{i}"] = name, qty, unit
    q[f"D{i}"] = f"=B{i}*C{i}"
q["A55"] = "Services total"
q["D55"] = "=SUM(D51:D54)"

q["A57"] = "TOTAL CONTRACT VALUE (DRAFT)"
q["D57"] = "=D48+D55"
q["A58"] = "First-year invoice (subscription year 1 + services)"
q["D58"] = "=D47+D55"
q["E57"] = "='Price list'!B2"
for r in list(range(46, 49)) + list(range(51, 56)) + [57, 58]:
    for c in "CD":
        q[f"{c}{r}"].number_format = MONEY
for c in ("A46", "D46", "A48", "D48", "A55", "D55", "A57", "D57", "A58", "D58"):
    q[c].font = BOLD
q["A57"].fill = q["D57"].fill = DRAFT
q.freeze_panes = "A4"

# Grey the AI pack input on Essentials
q.conditional_formatting.add("B13", FormulaRule(formula=['$B$6="Essentials"'], fill=PatternFill("solid", fgColor="D9D9D9")))

wb.save(OUT)
print(f"wrote {OUT.name}")
