# Problem Statement, Doubts & Stated Assumptions

## The Problem (In Our Words)

Every week, a city council’s accounts team is buried under hundreds of supplier invoices arriving as PDFs and scanned images. Right now, staff have to read every single one and type the details into the payment system by hand. When you are dealing with that much repetitive data entry, human mistakes are bound to happen—and last month, one invoice was accidentally paid twice. To fix this, the team needs a straightforward tool that reads each invoice, pulls out the right information, spots errors or duplicates, and clearly flags what is ready to pay versus what needs a person to double-check.

---

## Core Features Implemented

1. **Duplicate Comparison API Per Upload:** Every invoice upload invokes the Duplicate Comparison API ([duplicateApi.ts](src/engine/duplicateApi.ts)) comparing the uploaded invoice's extracted JSON against stored invoices (within the configured lookback window) and displaying a full JSON comparison report.
2. **AI Confusion Spotlights (`"B"` vs `"8"`):** After extraction, ambiguous characters or low-clarity regions (e.g., `"B"` vs `"8"` or `"O"` vs `"0"`) pop up as confirmation callouts pointing directly at the exact bounding box on the invoice document ([confusionDetector.ts](src/engine/confusionDetector.ts), [DocumentViewer.tsx](src/components/DocumentViewer.tsx)).
3. **AI Category Confidence Scores:** Each invoice receives category-level confidence scores (`Vendor & Identity`, `Invoice & PO Refs`, `Dates & Terms`, `Line Items & Totals`) plus an overall AI confidence score.
4. **Categorized Last 5 Invoices History:** Displays the last 5 processed invoices grouped by triage category (`Safe to Approve`, `Needs Human Look`, `Hold / Duplicate`).

---

## Doubts & Stated Assumptions

1. **Do the invoices have the same pattern/design of listing prices or will they change occasionally?**
   - **Assumption:** The AI extraction pipeline adapts across varying vendor invoice layouts, table designs, and field placements (both via multimodal Vision AI prompts and flexible heuristic/OCR parsing).
2. **In terms of duplication check, how far back in the past should comparisons run?**
   - **Assumption:** Invoices from the **past 5 days** are compared by default (`duplicateLookbackDays: 5`) to keep comparisons focused and reduce redundant noise, while remaining configurable in Settings (`0` = compare all history).
3. **What happens if an AI provider changes or goes down, and who maintains the Vendor Master and policy thresholds?**
   - **Assumption:** An **immediate fallback AI provider** (`fallbackAiProvider` chain: Primary AI → Secondary AI → Local PDF/Tesseract OCR) automatically takes over parsing so operations never stall, while AP leads adjust policy thresholds in Settings.
4. **Can final payment approval/hold be executed inside this app or is it handled in the council's payment system?**
   - **Assumption:** This tool acts as the trusted triage layer—clearly displaying **Safe to Approve**, **Needs Human Look**, or **Hold** (and exporting clean CSV/JSON), while final payment execution remains in the council's payment system.
