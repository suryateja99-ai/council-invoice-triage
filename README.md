# The Invoice That Almost Got Paid: Suryateja Chennuri

## Demo: 3–5 minute video
[Watch the demo video](https://drive.google.com/file/d/1AlurTba9cUlTrEp9Ij1nurxGemK4Am1Z/view?usp=sharing)

## The problem, in my words
Every week, a city council’s accounts team is buried under hundreds of supplier invoices arriving as PDFs and scanned images. Right now, staff have to read every single one and type the details into the payment system by hand. When you are dealing with that much repetitive data entry, human mistakes are bound to happen—and last month, one invoice was accidentally paid twice. To fix this, the team needs a straightforward tool that reads each invoice, pulls out the right information, spots errors or duplicates, and clearly flags what is ready to pay versus what needs a person to double-check.

## Questions I asked (and the answers), and questions I'd still ask
Since this is a take-home challenge without a live client, I wrote down the key questions I would ask the city council's accounts team before going into production:

1. **Invoice Layouts:** Do all supplier invoices follow the same pattern and design for listing prices, or do the layouts change depending on the supplier?
2. **Duplicate Check Window:** How far back in time should the system look when checking for duplicate invoices?
3. **System Reliability & Ownership:** What happens if the primary AI provider goes down or changes, and who on the council team is responsible for maintaining the Vendor Master list and spending policy thresholds?
4. **Approval Workflow:** Should the final payment approval or hold action happen directly inside this app, or is that handled separately in the council's main payment system?

## Assumptions I made
To keep moving forward without blocking development, I made the following assumptions for this build:

* **Flexible Layout Parsing:** I assumed invoice designs will vary across suppliers, so the AI extraction is designed to adapt to different patterns, styles, and field placements rather than relying on fixed templates.
* **Rolling Duplicate Window:** To keep comparisons fast and avoid cluttering results with old data, I assumed the duplicate check should compare a newly uploaded invoice against invoices from the **past 5 days** (though this window can be adjusted later).
* **Fallback AI & Local OCR Engine:** I assumed that if the primary AI parsing API goes down or hits rate limits, the system should immediately switch through a model failover chain and local OCR + deterministic rules so clerks are not blocked from processing invoices.
* **Built-In Clerk Triage & Audit Trail:** I assumed clerks need a built-in workflow to approve, escalate, or reject flagged invoices with mandatory audit notes, while the final bank payout happens externally via the exported Audit JSON.

## What I built and how to run it
I built **CivicLedger AP**, an automated invoice intake, verification, and triage tool with the following core features:

1. **Dual-Engine AI Extraction (Gemini Vision + Local Fallback):** Uses **Google Gemini Vision (`gemini-3.5-flash`)** as the primary parser for layout-agnostic extraction across PDFs and scanned images, automatically failing over to secondary Gemini models and **Tesseract OCR + Regex rules** if the API is unavailable.
2. **JSON Duplicate Comparison API:** Every time an invoice is uploaded, the extracted JSON is compared against stored records in the Council Payment Ledger from the **past 5 days** (catching exact matches, renamed copy files, and OCR homoglyph collisions like `O` vs `0`).
3. **Visual Confusion Highlighting ("Point on Doc"):** After extraction, the app pins exact bounding-box callouts on the document where it needs human confirmation (such as missing POs or ambiguous characters like `"B"` vs `"8"`).
4. **AI Category Confidence & Deterministic Trust Score:** Displays confidence scores across 4 extraction categories alongside deterministic verification checks for line-item arithmetic, inverted dates, credit notes, vendor bank details, and supervisor spending thresholds (`>$5,000`).
5. **Clerk Triage, History & Audit Export:** Includes a categorized **Last 5 Invoices** history view, **IndexedDB** session persistence, an Approved Vendor Master check, and a **Clerk Decision & Payment Export** panel with mandatory override notes, a timestamped Audit Trail, and Audit JSON download.

### How to run it
```bash
# 1. Clone the repository
git clone https://github.com/suryateja99-ai/council-invoice-triage.git
cd council-invoice-triage

# 2. Install dependencies
npm install

# 3. Configure your Gemini API key
# Add VITE_GEMINI_API_KEY=your_key_here to a .env file (or enter it in the app UI)

# 4. Run in development mode or build for production
npm run dev
# Or build & preview production bundle:
npm run build && npm run preview
```

## How I checked it works

### 1. Test Invoices Run (6 Clean & Messy Scenarios + Reload Check)
* **Test 1 — `01_clean_parks_invoice.pdf` (Clean Baseline PDF):** Standard 2-line tax invoice (`GS-2026-1190`, `PO-88601`, `$2,640.00 AUD`). Extracted all fields accurately -> **SAFE TO APPROVE** (`Trust Score: 100/100`, `AI Confidence: 96%`). Approved into the Council Payment Ledger.
* **Test 2 — `02_duplicate_parks_resent.pdf` (Messy: Resent Duplicate with Different Filename):** Same invoice `GS-2026-1190` resent with a `"TAX INVOICE (COPY)"` header and renamed file. Duplicate Comparison API matched it within the 5-day window -> **HOLD — DO NOT PAY** (`Trust Score: 65/100`).
* **Test 3 — `03_messy_math_mismatch.pdf` (Messy: $400 Subtotal Overcharge + Missing PO):** Line items summed to `$3,200.00`, but the supplier printed a `$3,600.00` subtotal (`$3,960.00` total) with no PO. Extracted printed figures faithfully without guessing, flagged the `$400.00` math discrepancy, and pinned the missing PO -> **HOLD — DO NOT PAY** (`Trust Score: 37/100`).
* **Test 4 — `04_messy_tilted_scan.png` (Messy: 1.8° Tilted, Speckled PNG Scan + Missing PO):** Rotated scan with 500 noise speckles (`CW-B042`, `$1,320.00`). Gemini read fields accurately despite tilt/noise and pinned the missing PO (**NEEDS HUMAN LOOK**, `Trust Score: 72/100`). In local Tesseract OCR mode, also triggered the character-confirmation callout asking if `"B"` in `CW-B042` is `"B"` or `"8"`.
* **Test 5 — `05_messy_uk_grid_overlimit.pdf` (Messy: Label-Above-Value Grid + GBP + >$5,000):** Stacked label-above-value layout with UK Sort Code (`20-44-10`) and `GBP 6,480.00` total. Normalized dates, detected `GBP`, and flagged the supervisor threshold (`>5,000`) -> **NEEDS HUMAN LOOK** (`Trust Score: 86/100`).
* **Test 6 — `06_messy_credit_note_dates.pdf` (Messy: Credit Note + Inverted Due Date):** Negative totals (`-$550.00`) and Due Date (`2026-12-01`) earlier than Invoice Date (`2026-12-09`). Classified as `credit_note` and flagged both the credit note routing warning and inverted date -> **NEEDS HUMAN LOOK** (`Trust Score: 72/100`).
* **Test 7 — `persist_test.pdf` (Session & Reload Persistence Check):** Uploaded invoice and triggered a full browser reload; queue badge, PDF preview, extracted fields, verdict, and Last 5 History persisted cleanly via **IndexedDB** with 0 errors.

### 2. What the Tool Got Wrong & How I Solved It
1. **Retired Gemini Model Silently Triggered Fallback:** Initially, `gemini-2.5-flash` returned HTTP 404, causing uploads to silently fall back to local regex parsing. Updated the primary engine to `gemini-3.5-flash` with an explicit failover chain before local OCR fallback.
2. **Lighter Fallback Model Smoothed Over Math Errors:** When testing `03_messy_math_mismatch.pdf` during a failover to `gemini-3.5-flash-lite`, the lighter model reconciled the conflicting totals instead of preserving the `$400` discrepancy. Kept strict deterministic arithmetic checks on top of AI extraction and flagged lower-tier fallback runs for human review.
3. **Over-Expecting Strict "PO" Labels:** Initially, the parser only looked for exact `"PO"` labels and missed varied order reference formats. Generalized the AI extraction schema to recognize diverse purchase order codes and labels across suppliers.
4. **Local Regex/OCR Edge Cases:** Fixed cross-line label bleed (`"TAX INVOICE\nInvoice Number"`), tax rate false positives (`"GST (10%)"` extracting `10` as tax), uncomma'd currency (`$2400.00`), UK Sort Codes (`20-44-10`), and label-above-value grid alignments.
5. **Override Validation Message Placement:** Moving the missing-notes validation error from the top upload banner directly inline beneath the **Clerk Notes** input improved usability during `HOLD` overrides.

### 3. Verification Methods Used
* **Automated Unit Tests (`Vitest` — 10/10 passing):** Tested duplicate detection (exact match, `O0` homoglyph match, 5-day window), math mismatch holds, missing PO / `>$5,000` rules, `B` vs `8` bounding-box confusion pins, and multi-currency heuristic parsing.
* **Build & Static Analysis:** Verified clean TypeScript compilation (`tsc -b`), `oxlint` (0 warnings, 0 errors), and production Vite bundle (`npm run build`).
* **Side-by-Side E2E & JSON Inspection:** Verified every extracted field against the rendered PDF/PNG preview and inspected the live **Duplicate Comparison API** JSON snapshots.

## How I used AI tools
* Integrated **Google Gemini Vision (`gemini-3.5-flash`)** as the core document-understanding engine inside the application.
* Used AI assistants to brainstorm accounts payable edge cases, generate synthetic messy test invoices, and structure documentation, manually reviewing and verifying all code and test outputs.

## What I'd do next with more time
* **Configurable Duplicate Window & Policy Rules:** Allow finance admins to adjust the duplicate check window (e.g., 5 days, 30 days, or all-time) and approval thresholds (`$5,000`) from a settings panel.
* **Backend Database & ERP Sync:** Replace browser IndexedDB storage with a multi-user backend database (PostgreSQL) and direct webhook/API export into the council's ERP payment system.
