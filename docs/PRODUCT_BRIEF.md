# KepThat — Product Brief (Updated)

## 1. Product Overview
**KepThat** is a mobile-first receipt capture, cloud archive, and multi-country tax preparation web application (with offline PWA support) built for freelancers, independent contractors, consultants, and solo business owners. Users select their country of residence, snap or upload receipt photos and PDFs, extract line-level data with AI OCR, review and substantiate deductions in a structured inbox, log business trips, track contractor payments, and export monthly or yearly reports and accountant-ready review packages.

> **Disclaimer**: KepThat estimates potential tax deductions and tax savings for recordkeeping and accountant preparation purposes only. KepThat does not provide tax, legal, or accounting advice; consult a qualified accountant or CPA regarding final return positions.

---

## 2. Core Problem Solved
Solo operators typically lose deductions because shoebox photos stay trapped on one phone, AI scans auto-approve unverified guesses, meals get mixed with non-deductible entertainment, hotel folios lump lodging and dining together, vehicle mileage and gas get double-counted, equipment over local capitalization thresholds gets wrongly expensed, and accountants receive messy spreadsheets without receipt images or monthly breakdowns.

KepThat solves this with:
1. **Phone-First Shell (`Home`, `Check`, `Report`, `More` + Raised `Scan`)**: Shoot or pick multiple receipts into a batch capture tray that saves immediately and runs OCR in the background (with photo-only fallback if monthly scans run out), then review flagged items in `Check` with yellow highlights on unresolved fields before confirming.
2. **Country-of-Residence Tax Engine (`US`, `CA`, `GB`, `AU`, `DE`, `GH`, `NG`, `OTHER`)**: Selecting a country configures local tax forms and line mappings (IRS Schedule C, CRA T2125, HMRC SA103, ATO Schedule, Anlage EÜR, GRA PIT, Nigerian PIT), default currency and tax rate, meal deductibility rules (50% / 70% / 100%), distance units and statutory rates (`mi` vs. `km`), equipment instant write-off thresholds, and contractor reporting thresholds.
3. **Monthly & Yearly Export Controls**: Users choose **Yearly (Full year)** or **Monthly** (any specific month) across CSV ledgers, tax-line summaries, monthly summaries, JSON backups, and the "Send to My Accountant" HTML/JSON package with period-scoped filenames (`KepThat_2026_...` or `KepThat_2026-03_...`).
4. **Firebase Cloud Storage Photo Backup**: Uploaded receipt images and PDFs are persisted in owner-scoped Firebase Cloud Storage (`users/{uid}/receipts/{receiptId}.{ext}`) in addition to local browser IndexedDB caching, surviving device switches and included in exports.
5. **Accountant-Grade Controls & Gating**: Enforces a required business purpose on every receipt, attendees on Business Meals, tip inclusion toggle (`tipIncludedInTotal`), foreign currency FX conversion, duplicate detection, hotel bill splitting, valid equipment elections (instant write-off under local threshold vs. capitalization/depreciation), non-double-counted vehicle rules, distance logs, and contractor threshold tracking.

---

## 3. Target Audience
- Independent contractors & freelancers (`1099-NEC`, `T4A`, `CIS`, `WHT`, etc.)
- Single-member LLCs & sole proprietors in the **US, Canada, UK, Australia, Germany, Ghana, Nigeria**, and international jurisdictions
- Consultants working across multiple currencies, local transit, client meals, and subcontractor vendors

---

## 4. Key Capabilities (Built & Verified)
| Capability | Implementation Details |
| :--- | :--- |
| **Country-Specific Tax Rules** | Profile selector (`US`, `CA`, `GB`, `AU`, `DE`, `GH`, `NG`, `OTHER`) automatically sets tax form/line mapping, default currency & estimated tax rate, meal deductibility % (`50%`/`70%`/`100%`), equipment capitalization threshold, contractor reporting form & threshold, and distance unit/rates (`mi` vs. `km`). |
| **Monthly & Yearly Exports** | Choose **Yearly** or **Monthly** in Report and Export views; scopes Receipt Ledger CSV, Tax Line Summary CSV, Monthly Summary CSV, JSON Backup, and Accountant Review Package (`.html` + `.json`) to either the full year or selected month. |
| **Batch Phone Capture & OCR** | Shoot or select multiple receipts at once into a non-blocking capture tray; compresses photos client-side and extracts vendor, date, total, tax, tip + `tipIncludedInTotal`, currency, payment method, receipt #, business purpose, attendees, contractor payee, vehicle cost type, and category via `/api/scan-receipt`. |
| **Cloud Storage Image Backup** | Photos/PDFs upload to `users/{uid}/receipts/{receiptId}.{ext}` under strict Firebase Storage owner-only security rules (`<= 10 MB`). Unsynced legacy local photos support one-click cloud backup. |
| **Needs Review & Field Checks** | Every AI scan defaults to `needs_review` with yellow check highlights (`reviewChecks.ts`) for missing purpose, meal attendees, equipment treatment/in-service date, high-confidence issues, or duplicates. Unconfirmed receipts are excluded from CSV, JSON, and confirmed totals. |
| **Sample Data Isolation** | Sample demo entries and sample distance logs are tagged `isSample: true`, never exported in CSV/JSON/accountant bundles, and can be cleared with one click. |
| **Complete Line Mapping** | 22 categories mapped 1:1 to country-appropriate tax lines (for US: Schedule C Lines `8–30` + `Part V / Line 27b`, plus `Entertainment` at `0%`), with instant-expensed equipment routed accurately and mutual exclusion on vehicle deductions. |
| **Carbon-Copy Mobile Design** | Clean phone-first UI (`Archivo` typography, `#f4f5f9` paper surface, carbon blue, highlighter yellow), 44px+ touch targets, 16px zoom-safe inputs, safe-area padding, and reduced-motion support. |
| **Foreign Currency & Duplicate Checks** | Fetches live ECB historical/spot FX rates via `/api/fx-rate` (`convertedAmount` in home currency) and alerts on matching receipt numbers or matching vendor/date/amount pairs. |
| **Distance Log & Vehicle Rules** | Prompts once for `Standard Distance Rate` vs. `Actual Expenses`, enforces mutual exclusion in vehicle totals (dropping fuel/repairs under distance rate while retaining parking/tolls; dropping mileage dollars under actual expenses), and applies country-specific rates (e.g., 2026 IRS **72.5¢/mi** Jan–Jun / **76.0¢/mi** Jul–Dec, CRA **CA$0.72/km**, HMRC **45p/mi**, ATO **A$0.88/km**, DE **€0.30/km**, GH **GH₵1.50/km**, NG **₦150/km**). |
| **Contractor Payee Tracker** | Rolls up `Contract Labor` payments by payee name and flags contractors meeting the selected country's reporting threshold (e.g., **$2,000** IRS Form 1099-NEC, **CA$500** CRA T4A, **GH₵2,000** GRA WHT). |
| **Server-Authoritative Billing & Quotas** | Plan tiers and entitlements are resolved authoritatively from Stripe on the server; Firestore rules block browser writes to plan/Stripe fields and enforce forward-only monthly `ocrScansThisMonth` counters. |

---

## 5. Plans & Competitor Benchmarks *(Prices checked on December 16, 2026)*

### KepThat Plans (Single-User Accounts)
- **Starter ($0/mo)**: 12 AI OCR scans/month, unlimited manual entries, Firebase Cloud Storage photo backup, Quick Capture, Review Inbox, CSV exports, and 2026 mileage log.
- **Solo Pro ($7.99/mo or $6.49/mo billed annually at $77.88/yr)**: 250 AI OCR scans/month, tip & FX extraction, equipment/hotel/1099 CPA controls, and the "Send to My CPA" HTML + JSON package with embedded receipt images.
- **Business & CPA ($19.99/mo or $15.99/mo billed annually at $191.88/yr)**: 1,000 AI OCR scans/month with full archive exports and CPA package workflows. *(All plans are single-user; unbuilt multi-seat, multi-entity, batch verification, and priority queue claims have been removed.)*

### Published Competitor Reference *(Prices checked on December 16, 2026)*
- **Shoeboxed**: Paid tiers include **3, 5, or 10 seats** depending on plan tier (not unlimited seats).
- **Expensify**: **Collect** starts at **$5/member** (Control at $9/member).
- **QuickBooks Online**: Current plans include **QuickBooks Solopreneur ($20/mo)** and **QuickBooks Online Simple Start ($38/mo)** for Schedule C tracking and accountant access.
- **Keeper Tax**: **Standard plan ($199/yr / ~$16.58/mo)** includes annual tax filing in addition to deduction tracking.
- **Dext**: Business Base includes **5 seats** starting at published SMB rates.
