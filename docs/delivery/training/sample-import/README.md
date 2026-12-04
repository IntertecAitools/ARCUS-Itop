# Sample import files (SUP-11, exercise A13)

For the administrator course, on the training tenant (client organisation *Gulf Logistics* from the demo data; create it first if your tenant lacks it). Load `locations.csv` (Location), then `people-20.csv` (Person, key email), then `cis.csv` (Server).

`people-20.csv` has **two deliberate errors** for trainees to find. The unknown organisation shows in the preview; the bad email may only be refused when the row is written, so check the run report too:

| Line | Error | Fix |
|---|---|---|
| 8 (Yousef Al Mazrouei) | email has no `@` | `yousef.almazrouei@gulflogistics.test` |
| 15 (Latifa Al Kaabi) | organisation `Gulf Logistic` does not exist | `Gulf Logistics` |

Ahmed Al Mansoori (line 2) is everyone's manager: on a fresh tenant the other rows' manager lookup fails until Ahmed exists, so the first run creates Ahmed and a second run fills the managers (the import plans a whole file before writing it). Trainer: point this out; it is the same in real migrations (IMP-04).
