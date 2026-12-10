# The Invoice That Almost Got Paid: Suryateja Chennuri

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
* **Fallback AI Provider:** I assumed that if the primary AI parsing API goes down, the system should immediately switch to an alternative fallback local parser so clerks are not blocked from processing invoices.
* **Built-In Clerk Triage & Audit Trail:** I assumed clerks need a built-in workflow to approve, escalate, or reject flagged invoices with mandatory audit notes, while the final bank payout happens externally via the exported Audit JSON.

## What I built and how to run it
I built an automated invoice intake and verification tool with the following core features:

1. **Dual-Engine AI Extraction (Gemini + Local Fallback):** Uses the Gemini API free tier as the primary parser for accurate layout-independent extraction, automatically falling back to Local OCR + Regex rules if the API fails.
2. **Duplicate Comparison Check:** Every time an invoice is uploaded, the system extracts the text into JSON and calls a duplicate comparison check against existing records from the past 5 days to catch repeat bills before payment.
3. **Visual Confusion Highlighting:** After extraction, the AI highlights exact areas on the document where it is uncertain (for example, pointing directly to a blurry character to ask if it is a `"B"` or an `"8"`).
4. **AI Confidence & Trust Scoring:** Each processed invoice receives category-level and overall confidence scores alongside deterministic math and policy verification checks.
5. **Clerk Triage, History & Audit Export:** Includes a categorized view of recent invoices, an Approved Vendor Master check, and a Clerk Decision panel (Approve, Escalate, or Reject) with a timestamped Audit Trail and JSON export.

### How to run it
```bash
git clone https://github.com/suryateja99-ai/council-invoice-triage.git
cd council-invoice-triage
npm install
# Add your Gemini API key in .env as VITE_GEMINI_API_KEY=... (see .env.example)
npm run dev
```

## How I checked it works (Verification Log & Fixes)
I tested the tool across clean PDFs, varied layouts, and messy/broken invoices. Below are the key issues the tool initially got wrong during testing and how I fixed them:

1. **Inaccurate Local OCR Parsing**
   * **What the tool got wrong:** Initially, the app relied solely on Local OCR extraction, which struggled with varied invoice templates and filled fields inaccurately.
   * **How I solved it:** Switched to the **Gemini API (free tier)** as the primary invoice parser for reliable, layout-agnostic extraction, while keeping Local OCR + Rules as an automatic fallback system if the API fails or hits rate limits.

2. **Over-Expecting Strict "PO" Labels**
   * **What the tool got wrong:** The system was too strict when looking for an exact `"PO"` label, flagging valid invoices as missing a Purchase Order even when order references were written differently across suppliers.
   * **How I solved it:** Generalized the AI extraction prompt so it adapts to various order number formats, reference codes, and labels across different invoice styles and maps them properly as Purchase Orders.

3. **Guessing Values Instead of Flagging Math Errors**
   * **What the tool got wrong:** When an invoice had a math mismatch—such as `$200` on row 1, `$0.00` on row 2, and a `$400` total—the AI initially tried to "guess" and autofill `$200` into the second row in the confirmation popup instead of treating the math as broken.
   * **How I solved it:** Updated the verification logic so the tool never guesses or autofills missing row values. Instead, it strictly flags the math mismatch and points out the calculation error for a human clerk to review.

4. **Duplicate & Confused Character Checks**
   * **How I checked it:** Uploaded identical invoices to verify the JSON duplicate comparison catches repeat bills, and tested low-clarity scans to confirm the `"Point on Doc"` highlighter flags ambiguous text (like `B` vs `8`) and drops the Trust Score accordingly.

## How I used AI tools
* Integrated the **Gemini API** as the core document-understanding engine inside the application.
* Used AI assistants to brainstorm accounts payable edge cases, refine problem framing, and structure project documentation, manually reviewing and testing every code change.

## What I'd do next with more time
* **Configurable Duplicate Window:** Allow admins to change the duplicate check window (e.g., 5 days, 30 days, or all-time) from a settings panel.
* **Persistent Database & ERP Integration:** Connect the Council Payment Ledger and Vendor Master to a persistent backend database with one-click export into the city council's main accounting software.
* **Batch PDF Splitting:** Support uploading a single multi-page PDF containing several different supplier invoices and splitting them automatically.
