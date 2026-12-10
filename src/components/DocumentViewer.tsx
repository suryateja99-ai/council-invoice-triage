import { useState } from 'react';
import { ChevronLeft, ChevronRight, FileText, MapPin, RotateCw, ZoomIn, ZoomOut } from 'lucide-react';
import type { FieldConfusion } from '../types/invoice';

interface DocumentViewerProps {
  fileName: string;
  fileSha256: string;
  pageDataUrls: string[];
  rawTextPreview: string;
  confusions?: FieldConfusion[];
  activeConfusionKey?: string | null;
  onSelectConfusion?: (fieldKey: string) => void;
}

export function DocumentViewer({
  fileName,
  fileSha256,
  pageDataUrls,
  rawTextPreview,
  confusions = [],
  activeConfusionKey = null,
  onSelectConfusion,
}: DocumentViewerProps) {
  const [pageIdx, setPageIdx] = useState(0);
  const [zoom, setZoom] = useState(100);
  const [rotation, setRotation] = useState(0);
  const [showRawText, setShowRawText] = useState(false);

  const focusedConfusion = confusions.find((c) => c.fieldKey === activeConfusionKey);
  const preferredPageIdx =
    focusedConfusion?.bbox?.page && focusedConfusion.bbox.page >= 1
      ? focusedConfusion.bbox.page - 1
      : pageIdx;
  const safeIdx = Math.min(preferredPageIdx, Math.max(0, pageDataUrls.length - 1));
  const currentImg = pageDataUrls[safeIdx];
  const currentPageNumber = safeIdx + 1;

  const pageConfusions = confusions.filter(
    (c) => !c.resolved && c.bbox && c.bbox.page === currentPageNumber,
  );

  return (
    <div className="flex flex-col h-full bg-slate-900 rounded-xl overflow-hidden border border-slate-800 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-slate-800/90 border-b border-slate-700 text-slate-200 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          <FileText className="w-4 h-4 text-sky-400 shrink-0" />
          <span className="font-medium truncate max-w-[180px]" title={fileName}>
            {fileName}
          </span>
          <span
            className="hidden sm:inline-block font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-700 text-slate-300"
            title={`SHA-256: ${fileSha256}`}
          >
            sha256:{fileSha256.slice(0, 8)}
          </span>
          {pageConfusions.length > 0 && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-400/40 text-[10px] font-semibold">
              <MapPin className="w-3 h-3" /> {pageConfusions.length} pinned
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {pageDataUrls.length > 1 && (
            <div className="flex items-center gap-1 mr-1 bg-slate-700/70 rounded px-1.5 py-0.5">
              <button
                type="button"
                onClick={() => setPageIdx((p) => Math.max(0, p - 1))}
                disabled={safeIdx === 0}
                className="p-0.5 hover:text-white disabled:opacity-40"
                title="Previous page"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="tabular-nums px-1">
                {safeIdx + 1}/{pageDataUrls.length}
              </span>
              <button
                type="button"
                onClick={() => setPageIdx((p) => Math.min(pageDataUrls.length - 1, p + 1))}
                disabled={safeIdx >= pageDataUrls.length - 1}
                className="p-0.5 hover:text-white disabled:opacity-40"
                title="Next page"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(50, z - 15))}
            className="p-1.5 rounded hover:bg-slate-700 text-slate-300 hover:text-white"
            title="Zoom out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="tabular-nums w-10 text-center">{zoom}%</span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(200, z + 15))}
            className="p-1.5 rounded hover:bg-slate-700 text-slate-300 hover:text-white"
            title="Zoom in"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setRotation((r) => (r + 90) % 360)}
            className="p-1.5 rounded hover:bg-slate-700 text-slate-300 hover:text-white"
            title="Rotate 90°"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setShowRawText((v) => !v)}
            className={`ml-1 px-2 py-1 rounded text-[11px] font-medium transition-colors ${
              showRawText
                ? 'bg-sky-600 text-white'
                : 'bg-slate-700 text-slate-200 hover:bg-slate-600'
            }`}
          >
            {showRawText ? 'Show Document' : 'Raw Text'}
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-auto p-4 flex items-start justify-center min-h-[460px] max-h-[760px]">
        {showRawText ? (
          <pre className="w-full text-xs font-mono text-slate-200 bg-slate-950 p-4 rounded-lg border border-slate-800 whitespace-pre-wrap leading-relaxed">
            {rawTextPreview || 'No raw text layer captured (image was sent directly to Vision AI).'}
          </pre>
        ) : currentImg ? (
          <div
            className="relative mx-auto transition-transform duration-150 origin-top"
            style={{
              width: `${zoom}%`,
              transform: `rotate(${rotation}deg)`,
            }}
          >
            <img
              src={currentImg}
              alt={`${fileName} page ${safeIdx + 1}`}
              className="w-full h-auto block rounded shadow-xl bg-white"
            />

            {/* Visual Spotlight Overlays pointing at AI-confused areas */}
            {pageConfusions.map((conf) => {
              if (!conf.bbox) return null;
              const isFocused = activeConfusionKey === conf.fieldKey;
              return (
                <button
                  key={conf.fieldKey}
                  type="button"
                  onClick={() => onSelectConfusion?.(conf.fieldKey)}
                  title={conf.question}
                  style={{
                    left: `${conf.bbox.xPct}%`,
                    top: `${conf.bbox.yPct}%`,
                    width: `${conf.bbox.wPct}%`,
                    height: `${conf.bbox.hPct}%`,
                  }}
                  className={`absolute rounded border-2 transition-all text-left group ${
                    isFocused
                      ? 'border-rose-500 bg-amber-300/35 ring-4 ring-amber-400/50 z-20'
                      : 'border-amber-500 bg-amber-300/20 hover:bg-amber-300/35 z-10'
                  }`}
                >
                  <span
                    className={`absolute -top-6 left-0 whitespace-nowrap px-2 py-0.5 rounded text-[10px] font-bold shadow-md flex items-center gap-1 ${
                      isFocused
                        ? 'bg-rose-600 text-white'
                        : 'bg-amber-500 text-slate-950'
                    }`}
                  >
                    <MapPin className="w-3 h-3" />
                    {conf.fieldLabel}: {conf.snippet || 'Confirm'}
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="text-slate-400 text-sm py-20">Document preview unavailable.</div>
        )}
      </div>
    </div>
  );
}
