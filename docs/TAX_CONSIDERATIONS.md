# KepThat — Tax Considerations & CPA Review Guide

> **Non-Advice Disclaimer**: KepThat is a bookkeeping, receipt substantiation, and tax-preparation organization tool. Estimates shown in the app (including marginal tax rate savings models) are informational only and do **not** constitute tax, legal, or accounting advice. Final Schedule C elections, depreciation schedules, safe-harbor filings, and 1099-NEC filings should always be confirmed by a qualified CPA.

---

## 1. Status Gating & Export Integrity Rules
1. **Default AI Scan Status (`needs_review`)**: Every receipt parsed by AI OCR starts as `needs_review` ("Needs Review"). Users must verify vendor, date, amount, business purpose, and category before marking it `verified` ("Confirmed Deductible").
2. **Confirmed-Only Export Totals**: Only `verified` (confirmed), non-sample receipts (plus logged Mileage trips) are summed into Schedule C CSV totals, monthly rollups, and confirmed deduction totals in the CPA Package. Unconfirmed receipts remain isolated in the CPA Package under **Open Questions**.
3. **Sample Data Exclusion (`isSample: true`)**: Demo receipts and sample mileage trips are tagged `isSample: true` in Firestore and are excluded from all CSV exports, JSON backups, contractor 1099-NEC rollups, and CPA Review Packages.

---

## 2. Complete Schedule C (Form 1040) Line-by-Line Mapping
KepThat assigns **strictly one Schedule C line per category** across 22 expense categories:

| App Category | Schedule C Line | Default Deductible % | Substantiation & CPA Controls Applied |
| :--- | :--- | :---: | :--- |
| **Marketing & Advertising** | Line 8 | 100% | Requires `businessPurpose`. |
| **Vehicle & Mileage** | Line 9 | 100% × `businessUsePercent` | One-time election prompt (`Standard Mileage Rate` vs. `Actual Expenses`). Mileage log uses **72.5¢/mi** (Jan 1 – Jun 30, 2026) and **76.0¢/mi** (Jul 1 – Dec 31, 2026). Both methods prompt for `businessUsePercent`. |
| **Commissions & Fees** | Line 10 | 100% | Merchant processing, platform, and referral fees; requires `businessPurpose`. |
| **Contract Labor (1099)** | Line 11 | 100% | Captures `contractorName` payee. Automatically aggregates year-to-date payments per payee and flags any contractor paid **$2,000 or more** (2026 Form 1099-NEC reporting threshold). |
| **Equipment & Hardware** | Line 13 | 100% × `businessUsePercent` | Expenses over **$2,500** automatically prompt for CPA treatment: **De Minimis Safe Harbor (§1.263(a)-1(f))** (`de_minimis`) vs. **Capitalize / Depreciate (Sec. 179 or MACRS)** (`depreciate`), plus required `inServiceDate` and `businessUsePercent`. Items missing treatment/date surface in CPA Open Questions. |
| **Business Insurance** | Line 15 | 100% | General liability, E&O, cyber, and commercial policies; requires `businessPurpose`. |
| **Business Interest** | Line 16 | 100% | Business loan / credit line interest (distinguished from principal); requires `businessPurpose`. |
| **Legal & Professional Services** | Line 17 | 100% | CPA, tax prep, legal fees; requires `businessPurpose`. |
| **Office Supplies** | Line 18 | 100% | Stationery, postage, consumables; requires `businessPurpose`. |
| **Rent & Lease** | Line 20 | 100% | Office/studio rent, coworking desks, leased equipment; requires `businessPurpose`. |
| **Repairs & Maintenance** | Line 21 | 100% | Equipment repairs and business facility upkeep; requires `businessPurpose`. |
| **Supplies & Materials** | Line 22 | 100% | Job-specific materials and cost-of-goods consumables; requires `businessPurpose`. |
| **Taxes & Licenses** | Line 23 | 100% | Local business licenses, state entity filings, regulatory permits; requires `businessPurpose`. |
| **Travel & Lodging** | Line 24a | 100% | Out-of-town airfare, rail, and hotel lodging. Includes a **Hotel Bill Splitter** to separate 100% Lodging (`Line 24a`), 50% Hotel Dining (`Line 24b`), and 0% Personal Incidentals/Entertainment (`Entertainment`) from a single hotel folio while preserving the shared receipt photo. |
| **Business Meals** | Line 24b | 50% | Strictly split from Entertainment. **Requires** `businessPurpose`, **requires** `mealAttendees` (names & relationship), and tracks `tipAmount` separately alongside subtotal/tax. |
| **Wages & Payroll** | Line 26 | 100% | W-2 employee wages; requires `businessPurpose`. |
| **Software & Cloud** | Part V / Line 27b | 100% | Moved from deprecated Line 27a to Schedule C **Part V / Line 27b** ("Other expenses"). |
| **Local Rides & Transit** | Part V / Line 27b | 100% | Separated from Travel (`Line 24a`) so local Uber/Lyft/taxi/subway fares are categorized cleanly without distorting overnight travel substantiation. |
| **Education & Training** | Part V / Line 27b | 100% | Skill-maintaining courses, workshops, trade conferences. |
| **Other Business Expense** | Part V / Line 27b | 100% | Moved from Line 27a to **Part V / Line 27b** ("Other expenses") for bank fees and miscellaneous business expenses. |
| **Home Office & Utilities** | Line 30 | `businessUsePercent` | Routed to Schedule C **Line 30** (Expenses for Business Use of Your Home) with editable `businessUsePercent` so only the business-use allocation enters deductible totals. |
| **Entertainment** | Non-Deductible (0%) | **0%** | Client tickets, golf, sporting events, shows, and recreation are locked to **0% deductible** under post-TCJA IRC §274(a) rules while remaining logged for complete cashflow records. |

---

## 3. Additional CPA Substantiation Controls
- **Mandatory Business Purpose & Tip Field**: Every receipt requires a non-empty `businessPurpose` before saving or confirming. Tips (`tipAmount`) are extracted by OCR and editable independently for meals, hotel dining, and rideshare receipts.
- **Equipment > $2,500 Rule (Reg. §1.263(a)-1(f))**: Invoices exceeding $2,500 cannot be confirmed without selecting `$2,500 De Minimis Safe Harbor` (requires annual safe harbor election statement attached by CPA on the return) or `Depreciate (Sec. 179 / MACRS)` plus an explicit `inServiceDate`.
- **Vehicle Method Consistency**: Once a user chooses `Standard Mileage Rate` or `Actual Expenses`, KepThat reminds the user/CPA of their active election. Fuel/repair receipts under `Standard Mileage` are flagged so the CPA avoids double-dipping both standard mileage and actual fuel costs on Line 9.
- **Foreign Currency Conversion**: Non-home-currency receipts automatically fetch the ECB exchange rate for the receipt date (`/api/fx-rate`), calculate `convertedAmount` in the profile's home currency (`USD` default), and list foreign transactions in the CPA Open Questions section so credit card FX spread adjustments can be verified if material.
- **Duplicate Detection**: Flags entries sharing an identical receipt/invoice number, matching vendor + amount (±$0.05) within ±1 day, or exact same date + exact amount, surfacing alerts both at capture time and in CPA Open Questions.

---

## 4. "Send to My CPA" Review Package Contents
Exported from **Tax & CPA Summary** or **Export & CPA Pack**, the generated `KepThat_{Year}_CPA_Package.html` (and paired `.json`) provides:
1. **Schedule C Line Totals (Confirmed Only)**: Aggregated strictly one line per category, combining verified receipts and non-sample 2026 mileage logs.
2. **Open Questions List**: Every item requiring CPA judgment:
   - Unconfirmed `needs_review` receipts (excluded from line totals)
   - Equipment > $2,500 missing treatment or in-service date
   - Contractors >= $2,000 for Form 1099-NEC & W-9 check
   - Foreign currency converted transactions
   - Potential duplicate receipts
   - Missing `vehicleDeductionMethod` election
3. **1099-NEC Contractor Table**: Vendor totals with `$2,000+` flags.
4. **2026 IRS Mileage Log**: Date-by-date trip schedule showing exact 72.5¢ vs. 76.0¢ rates and `businessUsePercent`.
5. **Complete Receipt Ledger & Embedded Images**: Every receipt entry alongside its full uploaded image resolved from local storage or Firebase Cloud Storage.
