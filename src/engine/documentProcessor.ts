import * as pdfjsLib from 'pdfjs-dist';
import Tesseract from 'tesseract.js';
import { GEMINI_API_KEY } from '../data/councilSeed';
import type {
  ExtractedInvoice,
  InvoiceReviewItem,
  LedgerEntry,
  PolicySettings,
} from '../types/invoice';
import { extractWithGemini } from './aiExtractor';
import { attachFieldConfusions, type WordCoordinate } from './confusionDetector';
import { callDuplicateComparisonApi } from './duplicateApi';
import { parseInvoiceTextHeuristically } from './heuristicParser';
import { verifyInvoice } from './verifyInvoice';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url,
).toString();

async function computeSha256(buffer: ArrayBuffer): Promise<string> {
  const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

function getImageDimensions(dataUrl: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth || 900, height: img.naturalHeight || 1100 });
    img.onerror = () => resolve({ width: 900, height: 1100 });
    img.src = dataUrl;
  });
}

async function renderPdfPagesAndText(
  buffer: ArrayBuffer,
  maxPages = 5,
): Promise<{ pageDataUrls: string[]; nativeText: string; words: WordCoordinate[] }> {
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer.slice(0)) });
  const pdf = await loadingTask.promise;
  const pageCount = Math.min(pdf.numPages, maxPages);
  const pageDataUrls: string[] = [];
  const textChunks: string[] = [];
  const words: WordCoordinate[] = [];

  for (let p = 1; p <= pageCount; p++) {
    const page = await pdf.getPage(p);
    const viewport = page.getViewport({ scale: 1.8 });
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (context) {
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      await page.render({ canvasContext: context, viewport, canvas }).promise;
      pageDataUrls.push(canvas.toDataURL('image/png'));
    }

    const textContent = await page.getTextContent();
    const linesByY = new Map<number, Array<{ x: number; w: number; str: string }>>();
    for (const item of textContent.items) {
      if ('str' in item && item.str.trim()) {
        const y = Math.round(item.transform[5] / 4) * 4;
        const x = item.transform[4];
        const bucket = linesByY.get(y) ?? [];
        bucket.push({ x, w: item.width || 0, str: item.str });
        linesByY.set(y, bucket);

        // Capture percentage bounding box on viewport
        const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
        const fontHeight = Math.hypot(tx[2], tx[3]) || 16;
        const pxWidth = (item.width || 40) * 1.8;
        const xPct = Math.max(0, Math.min(98, (tx[4] / viewport.width) * 100));
        const yPct = Math.max(0, Math.min(98, ((tx[5] - fontHeight) / viewport.height) * 100));
        const wPct = Math.max(2, Math.min(90, (pxWidth / viewport.width) * 100));
        const hPct = Math.max(2, Math.min(20, (fontHeight / viewport.height) * 100));

        for (const token of item.str.split(/\s+/).filter(Boolean)) {
          words.push({
            text: token,
            page: p,
            xPct,
            yPct,
            wPct,
            hPct,
            confidence: 95,
          });
        }
      }
    }
    const sortedYs = Array.from(linesByY.keys()).sort((a, b) => b - a);
    const pageLines = sortedYs.map((y) => {
      const items = linesByY.get(y) ?? [];
      items.sort((a, b) => a.x - b.x);
      let line = '';
      for (let i = 0; i < items.length; i++) {
        const curr = items[i];
        if (i === 0) {
          line = curr.str;
        } else {
          const prev = items[i - 1];
          const gap = curr.x - (prev.x + prev.w);
          line += (gap > 18 ? '   ' : ' ') + curr.str;
        }
      }
      return line;
    });
    textChunks.push(pageLines.join('\n'));
  }

  return {
    pageDataUrls,
    nativeText: textChunks.join('\n\n').trim(),
    words,
  };
}

async function runBrowserOcr(
  pageDataUrls: string[],
): Promise<{ text: string; confidence: number; words: WordCoordinate[] }> {
  if (pageDataUrls.length === 0) return { text: '', confidence: 0, words: [] };
  let combinedText = '';
  let totalConf = 0;
  const words: WordCoordinate[] = [];
  const targetPages = pageDataUrls.slice(0, 2);

  const worker = await Tesseract.createWorker('eng');
  try {
    for (let idx = 0; idx < targetPages.length; idx++) {
      const dataUrl = targetPages[idx];
      const dims = await getImageDimensions(dataUrl);
      const result = await worker.recognize(dataUrl, {}, { text: true, blocks: true });
      combinedText += `${result.data.text}\n`;
      totalConf += result.data.confidence;

      for (const block of result.data.blocks ?? []) {
        for (const para of block.paragraphs ?? []) {
          for (const line of para.lines ?? []) {
            for (const w of line.words ?? []) {
              if (!w.text.trim()) continue;
              const xPct = (w.bbox.x0 / dims.width) * 100;
              const yPct = (w.bbox.y0 / dims.height) * 100;
              const wPct = ((w.bbox.x1 - w.bbox.x0) / dims.width) * 100;
              const hPct = ((w.bbox.y1 - w.bbox.y0) / dims.height) * 100;
              words.push({
                text: w.text,
                page: idx + 1,
                xPct,
                yPct,
                wPct,
                hPct,
                confidence: w.confidence,
              });
            }
          }
        }
      }
    }
  } finally {
    await worker.terminate();
  }

  return {
    text: combinedText.trim(),
    confidence: targetPages.length > 0 ? totalConf / targetPages.length : 0,
    words,
  };
}

export interface ProcessFileOptions {
  file: File;
  ledger: LedgerEntry[];
  policy: PolicySettings;
  onProgress?: (stage: string) => void;
}

export async function processInvoiceFile(opts: ProcessFileOptions): Promise<InvoiceReviewItem> {
  const { file, ledger, policy, onProgress } = opts;
  onProgress?.('Fingerprinting & rendering document...');

  const buffer = await file.arrayBuffer();
  const fileSha256 = await computeSha256(buffer);
  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');

  let pageDataUrls: string[] = [];
  let rawTextPreview = '';
  let wordCoords: WordCoordinate[] = [];

  if (isPdf) {
    const rendered = await renderPdfPagesAndText(buffer);
    pageDataUrls = rendered.pageDataUrls;
    rawTextPreview = rendered.nativeText;
    wordCoords = rendered.words;
  } else {
    const dataUrl = await readFileAsDataUrl(file);
    pageDataUrls = [dataUrl];
  }

  let extracted: ExtractedInvoice | null = null;
  let engineLabel = 'Local PDF/OCR + Deterministic Rules';
  let usedOcr = false;
  const fallbackErrors: string[] = [];

  // Build ordered Primary -> Fallback provider chain (eliminates single-provider outage risk)
  const chain: Array<'gemini' | 'local_ocr'> = [];
  const pushProvider = (p: 'gemini' | 'local_ocr') => {
    if (!chain.includes(p)) chain.push(p);
  };
  pushProvider(policy.aiProvider);
  pushProvider(policy.fallbackAiProvider);
  pushProvider('local_ocr');

  for (let i = 0; i < chain.length; i++) {
    const provider = chain[i];
    const isFallbackAttempt = i > 0;

    if (provider === 'gemini') {
      if (!GEMINI_API_KEY.trim()) {
        if (i === 0) fallbackErrors.push('Gemini key missing in configuration');
        continue;
      }
      onProgress?.(
        isFallbackAttempt
          ? `Fallback AI: extracting via ${policy.geminiModel}...`
          : `Extracting structured fields via ${policy.geminiModel}...`,
      );
      try {
        const res = await extractWithGemini(
          buffer,
          isPdf ? 'application/pdf' : file.type || 'image/png',
          pageDataUrls,
          policy,
        );
        extracted = res.invoice;
        engineLabel = isFallbackAttempt
          ? `Fallback Gemini (${res.usedModel})`
          : `Gemini Vision (${res.usedModel})`;
        break;
      } catch (err) {
        fallbackErrors.push(err instanceof Error ? err.message : 'Gemini call failed');
      }
    } else {
      // Local PDF text or Tesseract OCR
      if (rawTextPreview.length >= 50) {
        onProgress?.('Parsing native PDF text layer...');
        extracted = parseInvoiceTextHeuristically(rawTextPreview, { isOcr: false });
        engineLabel = isFallbackAttempt
          ? 'Fallback Local PDF Text + Rules'
          : 'Local PDF Text + Rules (Zero-Key Mode)';
      } else {
        onProgress?.('Running local Tesseract OCR on scan...');
        const ocr = await runBrowserOcr(pageDataUrls);
        rawTextPreview = ocr.text;
        wordCoords = ocr.words;
        usedOcr = true;
        extracted = parseInvoiceTextHeuristically(ocr.text, {
          isOcr: true,
          ocrConfidence: ocr.confidence,
        });
        engineLabel = isFallbackAttempt
          ? 'Fallback Local Tesseract OCR'
          : 'Local Tesseract OCR + Rules (Zero-Key Mode)';
      }
      break;
    }
  }

  if (!extracted) {
    extracted = parseInvoiceTextHeuristically(rawTextPreview, { isOcr: usedOcr });
  }
  if (fallbackErrors.length > 0) {
    extracted.extractionNotes.unshift(
      `Primary AI fallback triggered (${fallbackErrors.join('; ')}) → handled by ${engineLabel}.`,
    );
  }

  // Enrich with character/region confusion pins (e.g. "B" vs "8") pointing to document bbox
  extracted = attachFieldConfusions(extracted, wordCoords, usedOcr);

  // Call Duplicate Comparison API per upload comparing extracted JSON vs stored invoices
  onProgress?.('Calling Duplicate Comparison API (JSON vs stored invoices)...');
  const duplicateReport = await callDuplicateComparisonApi({
    invoice: extracted,
    fileSha256,
    ledger,
    policy,
  });

  onProgress?.('Scoring AI category confidence & verifying rules...');
  const triage = verifyInvoice({
    invoice: extracted,
    fileSha256,
    ledger,
    policy,
    precomputedDuplicateReport: duplicateReport,
  });

  const nowIso = new Date().toISOString();
  return {
    id: `inv-${crypto.randomUUID().slice(0, 8)}`,
    fileName: file.name,
    fileSize: file.size,
    mimeType: file.type || (isPdf ? 'application/pdf' : 'image/png'),
    fileSha256,
    uploadedAt: nowIso,
    pageDataUrls,
    rawTextPreview,
    engineLabel,
    extracted,
    triage,
    reviewStatus: 'pending_review',
    clerkNotes: '',
    auditTrail: [
      {
        timestamp: nowIso,
        actor: engineLabel,
        action: 'EXTRACTED_AND_TRIAGED',
        detail: `AI Confidence ${triage.categoryScores.overallAiConfidence}% • Duplicate API scanned ${duplicateReport.invoicesScannedCount} invoice(s) • Verdict: ${triage.verdict}`,
      },
    ],
  };
}
