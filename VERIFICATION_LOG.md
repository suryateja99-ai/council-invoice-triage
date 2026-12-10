# Verification Log — CivicLedger AP (City Council Invoice Triage)

**Date:** 2026-12-10  
**Environment:** Live built app (`vite preview` at `http://localhost:4173/`)  
**Extraction Engine:** `Gemini Vision (gemini-3.5-flash)`  
**Automated Checks:** `npm test` (`10 passed (10)`), `npm run lint` (`0 warnings, 0 errors`), `npm run build` (`tsc -b && vite build` succeeded)

---

## Summary Table (6 Test Invoices — Clean & Messy)

| # | Test File | Scenario / Messiness | Verdict | Trust Score | AI Confidence | Key Flags / Verification Outcome |
| :-: | :--- | :--- | :--- | :---: | :---: | :--- |
| 1 | `01_clean_parks_invoice.pdf` | Clean standard 2-line PDF (`GS-2026-1190`, `PO-88601`) | **SAFE TO APPROVE** | `100/100` | `96%` | All math, dates, PO, and duplicate checks passed; approved into Ledger |
| 2 | `02_duplicate_parks_resent.pdf` | Resent duplicate under new filename (`TAX INVOICE (COPY)`) | **HOLD — DO NOT PAY** | `65/100` | `96%` | Duplicate Comparison API caught exact `(vendor, GS-2026-1190)` match vs Ledger |
| 3 | `03_messy_math_mismatch.pdf` | `$400.00` subtotal overcharge (`$3,200` lines vs `$3,600` printed) + missing PO | **HOLD — DO NOT PAY** | `37/100` | `93%` | Caught `$400.00` math discrepancy + flagged missing PO pin |
| 4 | `04_messy_tilted_scan.png` | `1.8°` tilted, speckled PNG scan (`CW-B042`), missing PO | **NEEDS HUMAN LOOK** | `72/100` | `93%` | Accurately read tilted scan & `CW-B042`; pinned Missing PO callout |
| 5 | `05_messy_uk_grid_overlimit.pdf` | Multi-line label-above-value grid, `GBP` (`£6,480.00`), Sort Code, over `$5,000` cap | **NEEDS HUMAN LOOK** | `86/100` | `96%` | Extracted `GBP`, UK Sort Code, grid dates; flagged `> 5,000.00` clerk limit |
| 6 | `06_messy_credit_note_dates.pdf` | Credit Note (`-$550.00`) + Due Date (`2026-12-01`) earlier than Invoice Date (`2026-12-09`) | **NEEDS HUMAN LOOK** | `72/100` | `94%` | Detected `Credit Note` type, negative totals, and inverted Due Date |

---

## Detailed Per-Invoice Verification Log

### 1. `01_clean_parks_invoice.pdf` — Clean Routine Invoice
- **Engine:** `Gemini Vision (gemini-3.5-flash)`
- **Verdict:** `SAFE TO APPROVE` — *Safe to approve — all deterministic checks and duplicate comparisons passed*
- **Trust Score:** `100/100`
- **AI Category Confidence:** Overall `96%` (`Vendor & Identity: 96%`, `Invoice & PO Refs: 96%`, `Dates & Terms: 96%`, `Line Items & Totals: 96%`)
- **Extracted Fields:**
  - Vendor: `GreenSpace Parks & Arboriculture Pty Ltd` (ABN `42 819 304 112`, BSB `062-104` / Account `2840 9112`)
  - Invoice #: `GS-2026-1190` | PO #: `PO-88601` | Terms: `Net 30` | Currency: `AUD`
  - Invoice Date: `2026-12-09` | Due Date: `2027-01-08`
  - Line Items (`2`, Sum `$2,400.00`): `Riverfront Reserve turf mowing` (`12 × $125.00 = $1,500.00`), `Storm limb arborist clearance` (`6 × $150.00 = $900.00`)
  - Subtotal: `$2,400.00` | Tax/GST: `$240.00` | Total Payable: `$2,640.00`
- **Duplicate API:** `Compared uploaded JSON vs 0 stored invoice(s) (past 5 days)` — `0 duplicates`
- **Clerk Action:** Clicked **Approve & Queue for Payment** → Ledger updated to `1` record (`queued_for_payment`).

---

### 2. `02_duplicate_parks_resent.pdf` — Resent Duplicate Under Different Filename
- **Engine:** `Gemini Vision (gemini-3.5-flash)`
- **Verdict:** `HOLD — DO NOT PAY` — *HOLD — Possible duplicate invoice detected by Duplicate Comparison API*
- **Trust Score:** `65/100`
- **AI Category Confidence:** Overall `96%` (`96%` across all 4 categories)
- **Duplicate API Output:** `Compared uploaded JSON vs 1 stored invoice(s) (past 5 days)` → **Match:** `Exact vendor + invoice # match` against `GS-2026-1190` (`GreenSpace Parks & Arboriculture Pty Ltd`, `2026-12-09`, `$2,640.00`, `queued_for_payment`).
- **Alert Displayed:** `Duplicate Payment Prevention Alert (1)` — *"Invoice GS-2026-1190 from GreenSpace Parks & Arboriculture Pty Ltd ($2,640.00) is already queued for payment (dated 2026-12-09)."*

---

### 3. `03_messy_math_mismatch.pdf` — Supplier Subtotal Overcharge ($400.00) + Missing PO
- **Engine:** `Gemini Vision (gemini-3.5-flash)`
- **Verdict:** `HOLD — DO NOT PAY` — *HOLD — Critical verification failure requires investigation*
- **Trust Score:** `37/100`
- **AI Category Confidence:** Overall `93%` (`Vendor & Identity: 96%`, `Invoice & PO Refs: 85%`, `Dates & Terms: 96%`, `Line Items & Totals: 96%`)
- **Extracted Fields:**
  - Vendor: `MetroFleet Workshop & Repairs Pty Ltd` | Invoice #: `MF-4409` | PO #: *(empty)*
  - Invoice Date: `2026-12-08` | Due Date: `2026-12-22`
  - Line Items (`2`, actual sum `$3,200.00`): `Compactor truck hydraulic hose repair` (`4 × $450.00 = $1,800.00`), `Scheduled 20,000km fleet safety check` (`2 × $700.00 = $1,400.00`)
  - Printed Totals Extracted Faithfully: Subtotal `$3,600.00`, Tax/GST `$360.00`, Total Payable `$3,960.00`
- **Flags Caught:**
  - **Arithmetic Reconciliation (FAIL):** *"Line items sum to $3,200.00 but stated subtotal is $3,600.00 (diff $400.00)"*
  - **Missing PO (WARN + Pinned Box):** *"No Purchase Order number detected in invoice header — verify if a PO is printed or non-PO work."*
  - **Duplicate API:** `Compared JSON vs 1 stored invoice(s) (last 5 days) — 0 duplicates`.

---

### 4. `04_messy_tilted_scan.png` — 1.8° Tilted & Speckled PNG Scan (Missing PO)
- **Engine:** `Gemini Vision (gemini-3.5-flash)`
- **Verdict:** `NEEDS HUMAN LOOK` — *Needs human look — confirm highlighted areas or policy warnings before payment*
- **Trust Score:** `72/100`
- **AI Category Confidence:** Overall `93%` (`Vendor & Identity: 96%`, `Invoice & PO Refs: 85%`, `Dates & Terms: 96%`, `Line Items & Totals: 96%`)
- **Extracted Fields:**
  - Vendor: `ClearWater Municipal Plumbing Services` (ABN `18 774 620 889`, BSB `012-401` Account `9033 1284`)
  - Invoice #: `CW-B042` | Invoice Date: `2026-12-08` | Due Date: `2027-01-07`
  - Line Items (`2`, Sum `$1,200.00`): `Stormwater pit jetting - Depot Lane` (`4 × $210.00 = $840.00`), `Backflow valve pressure test` (`1 × $360.00 = $360.00`)
  - Subtotal: `$1,200.00` | Tax/GST: `$120.00` | Total Payable: `$1,320.00`
- **Flags Caught:**
  - `1 pinned` spotlight overlay on document + **AI Needs Confirmation** callout for missing `Purchase Order (PO)`.

---

### 5. `05_messy_uk_grid_overlimit.pdf` — Label-Above-Value Grid + Foreign Currency (GBP) + Over Clerk Limit
- **Engine:** `Gemini Vision (gemini-3.5-flash)`
- **Verdict:** `NEEDS HUMAN LOOK` — *Needs human look — confirm highlighted areas or policy warnings before payment*
- **Trust Score:** `86/100`
- **AI Category Confidence:** Overall `96%` (`96%` across all 4 categories)
- **Extracted Fields:**
  - Vendor: `Oakridge Engineering Services Ltd` | VAT No: `GB 992 1044 21`
  - Bank Details: `Sort Code: 20-44-10 Account No: 88210491`
  - Invoice #: `OAK-2026-771` | PO #: `PO-44109` | Currency: `GBP`
  - Invoice Date: `2026-12-08` (`08 Dec 2026`) | Due Date: `2027-01-07` (`07 Jan 2027`)
  - Line Item (`1`): `Bridge barrier structural load inspection` (`1 × 5400 = 5400`)
  - Subtotal: `5400` | Tax/VAT (20%): `1080` | Total Payable: `GBP 6,480.00`
- **Flags Caught:**
  - **Council Delegation & PO Policy (WARN):** *"Total GBP 6,480.00 exceeds clerk auto-triage limit (GBP 5,000.00) — requires supervisor sign-off"*.

---

### 6. `06_messy_credit_note_dates.pdf` — Credit Note + Inverted Due Date
- **Engine:** `Gemini Vision (gemini-3.5-flash)`
- **Verdict:** `NEEDS HUMAN LOOK` — *Needs human look — confirm highlighted areas or policy warnings before payment*
- **Trust Score:** `72/100`
- **AI Category Confidence:** Overall `94%` (`Vendor & Identity: 88%`, `Invoice & PO Refs: 96%`, `Dates & Terms: 96%`, `Line Items & Totals: 96%`)
- **Extracted Fields:**
  - Doc Type: `Credit Note` (`credit_note`)
  - Vendor: `CivicTech Cloud & Records Solutions` (ABN `55 201 884 319`)
  - Invoice / Credit Note #: `CN-2026-901` | PO #: `PO-88110`
  - Invoice Date: `2026-12-09` | Due Date: `2026-12-01`
  - Line Item (`1`): `Overbilled archival storage tier refund` (`1 × -500 = -500`)
  - Subtotal: `-$500.00` | Tax/GST: `-$50.00` | Total Payable: `-$550.00`
- **Flags Caught:**
  - **Invoice & Due Dates (WARN):** *"Due date (2026-12-01) is earlier than invoice date (2026-12-09)"*
  - **Council Delegation & PO Policy (WARN):** *"Document appears to be a Credit Note / negative adjustment — route for credit allocation rather than standard payment run"*.

---

## Post-Run State & Browser Health
- **Last 5 Invoices — Categorized History:** Displayed `Safe to Approve: 0 · Needs Human Look: 3 · Hold / Duplicate: 2` across the 5 most recent uploads (`CN-2026-901`, `OAK-2026-771`, `CW-B042`, `MF-4409`, `GS-2026-1190`).
- **Session Persistence Check (`persist_test.pdf`):** Uploaded `NCC-2026-8841` (`$2,200.00`, `SAFE TO APPROVE`, AI Confidence `96%`), performed a full page reload, and confirmed `Review Desk 1`, extracted fields, PDF preview image, and `Last 5 Invoices` persisted cleanly via IndexedDB before clearing the queue.
- **Cleanup:** Ledger and queue were cleared back to `0` after the verification runs.
- **Console / Network Errors:** `0` console errors, `0` page errors, `0` failed asset requests.
