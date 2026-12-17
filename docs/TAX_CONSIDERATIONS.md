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
| **Vehicle & Mileage** | Line 9 | 100% × `businessUsePercent` (or IRS rate) | Enforces mutual exclusion via `taxRules.ts`: under **Standard Mileage** (**72.5¢/mi** Jan–Jun 2026; **76.0¢/mi** Jul–Dec 2026), operating receipts (fuel/repairs/insurance) drop to `$0` while `parking_tolls` remain deductible; under **Actual Expenses**, mileage-log dollars drop to `$0` (log retained for business-use % substantiation). New receipts default to the saved `vehicleBusinessUsePercent`. |
| **Commissions & Fees** | Line 10 | 100% | Merchant processing, platform, and referral fees; requires `businessPurpose`. |
| **Contract Labor (1099)** | Line 11 | 100% | Captures `contractorName` payee. Automatically aggregates year-to-date payments per payee and flags any contractor paid **$2,000 or more** (2026 Form 1099-NEC reporting threshold). |
| **Equipment & Hardware** | Line 13 (or Line 22 if De Minimis) | Treatment × `businessUsePercent` | Items **$2,500 or less** default to **De Minimis Safe Harbor (§1.263(a)-1(f))** and route to **Line 22 (`Supplies & Materials`)** at 100% × `businessUsePercent` (or allow Section 179 / 5-yr MACRS). Items **over $2,500** block De Minimis and prompt for **Section 179** (100% first year), **Bonus Depreciation** (100% first year), or **5-year MACRS** (20% first-year half-year convention), plus required `inServiceDate`. |
| **Business Insurance** | Line 15 | 100% | General liability, E&O, cyber, and commercial policies; requires `businessPurpose`. |
| **Business Interest** | Line 16 | 100% | Business loan / credit line interest (distinguished from principal); requires `businessPurpose`. |
| **Legal & Professional Services** | Line 17 | 100% | CPA, tax prep, legal fees; requires `businessPurpose`. |
| **Office Supplies** | Line 18 | 100% | Stationery, postage, consumables; requires `businessPurpose`. |
| **Rent & Lease** | Line 20 | 100% | Office/studio rent, coworking desks, leased equipment; requires `businessPurpose`. |
| **Repairs & Maintenance** | Line 21 | 100% | Equipment repairs and business facility upkeep; requires `businessPurpose`. |
| **Supplies & Materials** | Line 22 | 100% | Job-specific materials, cost-of-goods consumables, and **De Minimis (`<= $2,500`) equipment**; requires `businessPurpose`. |
| **Taxes & Licenses** | Line 23 | 100% | Local business licenses, state entity filings, regulatory permits; requires `businessPurpose`. |
| **Travel & Lodging** | Line 24a | 100% | Out-of-town airfare, rail, and hotel lodging. Includes a **Hotel Bill Splitter** to separate 100% Lodging (`Line 24a`), 50% Hotel Dining (`Line 24b`), and 0% Personal Incidentals/Entertainment (`Entertainment`) from a single hotel folio while preserving the shared receipt photo. |
| **Business Meals** | Line 24b | 50% | Strictly split from Entertainment. **Requires** `businessPurpose`, **requires** `mealAttendees` (names & relationship), and tracks `tipAmount` plus `tipIncludedInTotal` (tips written on after the subtotal are added to the total before calculating the 50% deduction). |
| **Wages & Payroll** | Line 26 | 100% | W-2 employee wages; requires `businessPurpose`. |
| **Software & Cloud** | Part V / Line 27b | 100% | Moved from deprecated Line 27a to Schedule C **Part V / Line 27b** ("Other expenses"). |
| **Local Rides & Transit** | Part V / Line 27b | 100% | Separated from Travel (`Line 24a`) so local Uber/Lyft/taxi/subway fares are categorized cleanly without distorting overnight travel substantiation. |
| **Education & Training** | Part V / Line 27b | 100% | Skill-maintaining courses, workshops, trade conferences. |
| **Other Business Expense** | Part V / Line 27b | 100% | Moved from Line 27a to **Part V / Line 27b** ("Other expenses") for bank fees and miscellaneous business expenses. |
| **Home Office & Utilities** | Line 30 | `businessUsePercent` | Routed to Schedule C **Line 30** (Expenses for Business Use of Your Home) and pre-populated with the user's saved `homeOfficeBusinessUsePercent` (25% default) so only the business-use allocation enters deductible totals. |
| **Entertainment** | Non-Deductible (0%) | **0%** | Client tickets, golf, sporting events, shows, and recreation are locked to **0% deductible** under post-TCJA IRC §274(a) rules while remaining logged for complete cashflow records. |

---

## 3. Additional CPA Substantiation Controls
- **Mandatory Business Purpose & Tip Inclusion Toggle**: Every receipt requires a non-empty `businessPurpose` before confirmation. Tips (`tipAmount`) are extracted alongside `tipIncludedInTotal`: when a tip was written onto a printed receipt without updating the printed total (`tipIncludedInTotal: false`), KepThat adds the tip to the effective paid amount and deductible base.
- **Equipment `$2,500` Threshold & Depreciation (Reg. §1.263(a)-1(f))**: De Minimis Safe Harbor is strictly restricted to items `<= $2,500` and routes to Schedule C **Line 22** (requires CPA annual safe-harbor election statement). Equipment **over $2,500** prevents `de_minimis` selection and requires choosing **Section 179**, **Bonus Depreciation**, or **5-year MACRS (20% Year 1)** plus an `inServiceDate`.
- **Vehicle Double-Count Prevention**: `taxRules.ts` enforces one authoritative Line 9 method across all totals, CSVs, and CPA packages (`effectiveVehicleMethod` uses the user's chosen method or infers Standard Mileage whenever non-sample mileage logs exist). Under Standard Mileage, only `parking_tolls` receipts stay in Line 9 (`operating` gas/repairs drop to `$0`). Under Actual Expenses, mileage-log dollar totals drop to `$0`.
- **Foreign Currency Conversion**: Non-home-currency receipts automatically fetch the ECB exchange rate for the receipt date (`/api/fx-rate`), calculate `convertedAmount` in the profile's home currency (`USD` default), and list foreign transactions in the CPA Open Questions section so credit card FX spread adjustments can be verified if material.
- **Duplicate Detection**: Flags entries sharing an identical receipt/invoice number, matching vendor + amount (±$0.05) within ±1 day, or exact same date + exact amount, surfacing alerts both at capture time and in CPA Open Questions.

---

## 4. Country-of-Residence Tax Configurations (`countryTaxRules.ts`)
Users select their country of residence in **Tax Settings** (stored on `UserProfile.country`). KepThat applies the matching jurisdiction profile to tax line labels, meal deductibility, equipment thresholds, distance units/rates, contractor thresholds, and default currency/rate:

| Country | Tax Form / Schedule | Distance Unit & Reference Rate | Meals % | Equipment Instant Threshold | Contractor Form & Threshold |
| :--- | :--- | :--- | :---: | :--- | :--- |
| **United States (`US`)** | IRS Schedule C (Form 1040) | `mi` · 72.5¢ (Jan–Jun 2026) / 76.0¢ (Jul–Dec 2026) | 50% | **$2,500** (`Reg. §1.263(a)-1(f)` -> Line 22) | Form 1099-NEC · **$2,000** |
| **Canada (`CA`)** | CRA Form T2125 | `km` · CA$0.72/km | 50% | **CA$500** (Class 12 small tools) | CRA T4A · **CA$500** |
| **United Kingdom (`GB`)** | HMRC Self Assessment (SA103) | `mi` · 45p/mile | 100% (travel subsistence) | **£1,000,000** (Cash basis / AIA) | HMRC CIS / Subcontractor |
| **Australia (`AU`)** | ATO Business & Professional Items | `km` · A$0.88/km | 100% (overnight travel) | **A$20,000** (Instant asset write-off) | ATO TPAR |
| **Germany (`DE`)** | Anlage EÜR | `km` · €0.30/km | 70% (`Bewirtungskosten`) | **€800** (`GWG Sofortabschreibung`) | USt / Fremdleistungen |
| **Ghana (`GH`)** | GRA Personal Income Tax Schedule | `km` · GH₵1.50/km | 100% (travel subsistence) | **GH₵2,000** (Consumables vs. Capital Allowance) | GRA Withholding Tax (7.5%) · **GH₵2,000** |
| **Nigeria (`NG`)** | Self-Assessment PIT Schedule | `km` · ₦150/km | 100% (business travel) | **₦250,000** (Minor supplies vs. Capital Allowance) | WHT Schedule |
| **Other (`OTHER`)** | Generic Business Expense Schedule | `km` · 0.45/km | 50% | **1,000** | Subcontractor Schedule |

*Note: Client entertainment remains **0% deductible** across supported profiles unless overridden manually during review. Always confirm local statutory rates and threshold updates for each filing year with a qualified local accountant.*

---

## 5. Monthly vs. Yearly Export Scoping & Accountant Package Contents
In **Report** (and **Export & CPA Pack**), users choose between:
- **Yearly (`{Year}`)**: Includes all confirmed, non-sample receipts and distance logs for the selected tax year (`KepThat_{Year}_...`).
- **Monthly (`{YYYY-MM}`)**: Filters receipts, distance logs, contractor trackers, open questions, CSV ledgers, JSON backups, and the Accountant Review Package strictly to the chosen calendar month (`KepThat_{YYYY-MM}_...`).

The generated `KepThat_{Period}_CPA_Package.html` (and paired `.json`) provides:
1. **Tax Line Totals (Confirmed Only)**: Aggregated strictly one line per category under the active country's tax form, combining verified receipts and non-sample distance logs for the selected month or year.
2. **Open Questions List**: Every item requiring accountant judgment:
   - Unconfirmed `needs_review` receipts (excluded from line totals)
   - Equipment exceeding the local threshold missing treatment or in-service date
   - Contractors meeting the country's reporting threshold (e.g. `$2,000+` 1099-NEC, `CA$500+` T4A, `GH₵2,000+` GRA WHT)
   - Foreign currency converted transactions
   - Potential duplicate receipts
   - Missing `vehicleDeductionMethod` election
3. **Contractor Payee Table**: Vendor totals with country-specific threshold flags.
4. **Business Distance Log**: Date-by-date trip schedule showing `mi` or `km`, country rate, and `businessUsePercent`.
5. **Complete Receipt Ledger & Embedded Images**: Every receipt entry for the period alongside its full uploaded image resolved from local storage or Firebase Cloud Storage.
