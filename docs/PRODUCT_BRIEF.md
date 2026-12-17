# KepThat — Product Brief (Updated)

## 1. Product Overview
**KepThat** is a mobile-first receipt capture, cloud archive, and Schedule C tax preparation web application (with offline PWA support) built for freelancers, 1099 independent contractors, consultants, and solo business owners. Users snap or upload receipt photos and PDFs, extract line-level data with AI OCR, review and substantiate deductions in a structured inbox, log business mileage, track contractor payments, and deliver a complete, CPA-ready review package at tax time.

> **Disclaimer**: KepThat estimates potential tax deductions and tax savings for recordkeeping and CPA preparation purposes only. KepThat does not provide tax, legal, or accounting advice; consult a licensed CPA regarding final return positions.

---

## 2. Core Problem Solved
Solo operators typically lose deductions because shoebox photos stay trapped on one phone, AI scans auto-approve unverified guesses, meals get mixed with non-deductible entertainment, hotel folios lump lodging and dining together, equipment over $2,500 lacks asset treatment notes, and CPAs receive messy spreadsheets without receipt images or open questions.

KepThat solves this with:
1. **Phone-First Capture & Review Inbox**: A fast mobile **Quick Capture** flow for snapping receipts on the go, paired with a dedicated **Review Inbox** where every AI scan defaults to `Needs Review` until confirmed.
2. **Firebase Cloud Storage Photo Backup**: Uploaded receipt images and PDFs are persisted in owner-scoped Firebase Cloud Storage (`users/{uid}/receipts/{receiptId}.{ext}`) in addition to local browser IndexedDB caching, surviving device switches and included in exports.
3. **CPA-Grade Controls & Gating**: Enforces a required business purpose on every receipt, attendees on Business Meals, tip extraction, foreign currency FX conversion, duplicate detection, hotel bill splitting, equipment >$2,500 election prompts, 2026 split-rate mileage logs, and $2,000+ 1099-NEC contractor tracking.
4. **"Send to My CPA" Review Package**: Generates a single self-contained HTML bundle (plus JSON backup) with confirmed Schedule C totals by line, open CPA questions, 1099-NEC contractor summary, 2026 mileage log, and embedded receipt images.

---

## 3. Target Audience
- Independent 1099 contractors & freelancers
- Single-member LLCs & sole proprietors filing IRS **Schedule C (Form 1040)**
- Consultants working across multiple currencies, local transit, client meals, and subcontractor vendors

---

## 4. Key Capabilities (Built & Verified)
| Capability | Implementation Details |
| :--- | :--- |
| **Quick Capture & OCR Extraction** | Camera/file capture compresses images client-side and calls Gemini Vision (`/api/scan-receipt`) to extract vendor, date, total, sales tax, tip, currency, payment method, receipt #, business purpose, attendees, contractor payee, and Schedule C category. |
| **Cloud Storage Image Backup** | Photos/PDFs upload to `users/{uid}/receipts/{receiptId}.{ext}` under strict Firebase Storage owner-only security rules (`<= 10 MB`). Unsynced legacy local photos show a one-click **Back up to Cloud** action. |
| **Needs Review Export Gating** | Every AI scan defaults to `needs_review`. Unconfirmed receipts stay in the Review Inbox and are strictly excluded from CSV, JSON, and Schedule C deduction totals (listed separately in the CPA package's Open Questions). |
| **Sample Data Isolation** | Sample demo entries and sample mileage logs are tagged `isSample: true`, never exported in CSV/JSON/CPA bundles, and can be cleared with one click. |
| **Complete Schedule C Line Mapping** | 22 categories mapped 1:1 to exact Schedule C lines (`8, 9, 10, 11, 13, 15, 16, 17, 18, 20, 21, 22, 23, 24a, 24b, 26, 30`, `Part V / Line 27b`, plus `Entertainment` at `0%`). |
| **Mobile-First Responsive UI** | Dedicated bottom navigation bar (`Capture`, `Inbox`, `Overview`, `Ledger`, `CPA Pack`), 44px+ touch targets, and stacked cards replacing wide tables on viewports `< 768px`. |
| **Foreign Currency & Duplicate Checks** | Fetches live ECB historical/spot FX rates via `/api/fx-rate` (`convertedAmount` in home currency) and alerts in real time on matching receipt numbers or matching vendor/date/amount pairs. |
| **2026 Vehicle Mileage Log** | Prompts once for `Standard Mileage Rate` vs. `Actual Expenses`, tracks `businessUsePercent`, and auto-calculates 2026 IRS rates (**72.5¢/mi** Jan–Jun 2026, **76.0¢/mi** Jul–Dec 2026). |
| **1099-NEC Contractor Tracker** | Rolls up `Contract Labor (Line 11)` payments by payee name and flags any contractor paid **$2,000 or more** for W-9 and Form 1099-NEC review. |
| **Billing & Plan Entitlements** | Subscription tier and monthly OCR scan quota are persisted in Firestore and updated via Stripe Checkout + HMAC-verified Stripe webhooks (`/api/billing/webhook`). |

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
