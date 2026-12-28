import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  X, Eraser, Check, PenTool, Upload, Plus, Trash2, Move, Sparkles, Type
} from 'lucide-react';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorker from 'pdfjs-dist/build/pdf.worker.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker;

export interface OverlayField {
  id: string;
  label: string;
  value: string;
  /** Position in % relative to page width/height (left/top anchor) */
  xPct: number;
  yPct: number;
  fontSizePt: number;
}

interface CoverPageModalProps {
  isOpen: boolean;
  onClose: () => void;
  isDarkMode: boolean;
  initialEnrollment: string;
  initialStudentName: string;
  initialCourseCode: string;
  activeFontFamily: string;
  activeFontLabel: string;
  humanizeFactor: number;
  skewFactor: number;
  existingCoverFile: File | null;
  onSaveCoverPdf: (file: File, updatedMeta: { enrollment: string; studentName: string; courseCode: string }) => void;
  showToast: (message: string, type?: 'info' | 'error' | 'success') => void;
}

const FIELDS_STORAGE_KEY = 'lazyscript_cover_overlays_v2';
const A4_W = 595.28;
const A4_H = 841.89;

function getTodayFormatted(): string {
  const now = new Date();
  return `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
}

function buildDefaultFields(name: string, enrollment: string, course: string): OverlayField[] {
  return [
    { id: 'session', label: 'Exam Session', value: 'December', xPct: 50, yPct: 10.2, fontSizePt: 11 },
    { id: 'year', label: 'Exam Year', value: String(new Date().getFullYear()), xPct: 71, yPct: 10.2, fontSizePt: 11 },
    { id: 'name', label: 'Name', value: name, xPct: 45, yPct: 16.0, fontSizePt: 11.5 },
    { id: 'enrollment', label: 'Enrollment No.', value: enrollment, xPct: 45, yPct: 19.1, fontSizePt: 11.5 },
    { id: 'programme', label: 'Programme', value: 'BCA_NEW', xPct: 45, yPct: 22.8, fontSizePt: 11.5 },
    { id: 'course', label: 'Course Code', value: course, xPct: 45, yPct: 26.2, fontSizePt: 11.5 },
    { id: 'sc_code', label: 'Study Centre Code', value: '', xPct: 45, yPct: 29.4, fontSizePt: 11.5 },
    { id: 'sc_name', label: 'Study Centre Name', value: '', xPct: 45, yPct: 33.1, fontSizePt: 10.5 },
    { id: 'mobile', label: 'Mobile', value: '', xPct: 45, yPct: 37.2, fontSizePt: 11.5 },
    { id: 'email', label: 'E-mail ID', value: '', xPct: 45, yPct: 40.9, fontSizePt: 11 },
    { id: 'other', label: 'Submitted Elsewhere', value: 'No', xPct: 45, yPct: 44.3, fontSizePt: 11 },
    { id: 'verified', label: 'Cross-checked (Yes/No)', value: 'Yes', xPct: 60.5, yPct: 48.7, fontSizePt: 11 },
    { id: 'date', label: 'Date', value: getTodayFormatted(), xPct: 23.5, yPct: 53.9, fontSizePt: 11 },
  ];
}

function hexToRgb(hex: string) {
  const cleaned = hex.replace('#', '');
  const num = parseInt(cleaned || '000f55', 16);
  return rgb(((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255);
}

/** Deterministic PRNG so humanization stays consistent between preview and export */
function mulberry32(seed: number) {
  return () => {
    let t = (seed += 0x6D2B79F5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Render a field value onto a crisp 3x transparent PNG with the editor font + humanization */
async function renderHumanizedTextPng(
  text: string,
  fontFamily: string,
  fontSizePt: number,
  colorHex: string,
  humanize: number,
  skew: number,
  seed: number
): Promise<{ bytes: Uint8Array; widthPt: number; heightPt: number } | null> {
  if (!text.trim()) return null;
  try {
    if (document.fonts?.ready) await document.fonts.ready;
  } catch {
    // ignore
  }

  const dpr = 3;
  const padX = 6;
  const padY = 5;
  const pxSize = fontSizePt * dpr * 1.15;
  const rng = mulberry32(seed);

  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d');
  if (!mCtx) return null;
  mCtx.font = `${pxSize}px ${fontFamily}`;

  const chars = Array.from(text);
  const widths = chars.map(ch => mCtx.measureText(ch).width);
  const totalW = widths.reduce((a, b) => a + b, 0);

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(4, Math.ceil(totalW + padX * 2 * dpr + 8));
  canvas.height = Math.max(4, Math.ceil(pxSize * 1.55 + padY * 2 * dpr));

  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.font = `${pxSize}px ${fontFamily}`;
  ctx.fillStyle = colorHex;
  ctx.textBaseline = 'alphabetic';

  let cursorX = padX * dpr;
  const baseY = padY * dpr + pxSize * 0.98;

  chars.forEach((ch, idx) => {
    const w = widths[idx];
    const sizeVar = 1 + (rng() - 0.5) * (humanize * 0.055);
    const rY = (rng() - 0.5) * (skew * dpr * 1.1);
    const rRot = (rng() - 0.5) * (skew * 0.35 * (Math.PI / 180));
    const xVar = (rng() - 0.5) * (humanize * 0.65);

    ctx.save();
    ctx.translate(cursorX + w / 2 + xVar, baseY + rY);
    ctx.scale(sizeVar, sizeVar);
    ctx.rotate(rRot);
    ctx.fillText(ch, -w / 2, 0);
    ctx.restore();

    cursorX += w;
  });

  const blob = await new Promise<Blob | null>(res => canvas.toBlob(res, 'image/png'));
  if (!blob) return null;
  return {
    bytes: new Uint8Array(await blob.arrayBuffer()),
    widthPt: canvas.width / dpr,
    heightPt: canvas.height / dpr,
  };
}

export const CoverPageModal: React.FC<CoverPageModalProps> = ({
  isOpen,
  onClose,
  isDarkMode,
  initialEnrollment,
  initialStudentName,
  initialCourseCode,
  activeFontFamily,
  activeFontLabel,
  humanizeFactor,
  skewFactor,
  existingCoverFile,
  onSaveCoverPdf,
  showToast,
}) => {
  const [sourceFile, setSourceFile] = useState<File | null>(existingCoverFile);
  const [bgDataUrl, setBgDataUrl] = useState<string | null>(null);
  const [bgAspect, setBgAspect] = useState<number>(A4_W / A4_H);
  const [loadingBg, setLoadingBg] = useState(false);

  const [useHandwriting, setUseHandwriting] = useState(true);
  const [inkColor, setInkColor] = useState<'#000f55' | '#000000'>('#000f55');

  const [fields, setFields] = useState<OverlayField[]>(() => {
    try {
      const saved = localStorage.getItem(FIELDS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as OverlayField[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map(f => {
            if (f.id === 'name' && initialStudentName) return { ...f, value: initialStudentName };
            if (f.id === 'enrollment' && initialEnrollment) return { ...f, value: initialEnrollment };
            if (f.id === 'course' && initialCourseCode) return { ...f, value: initialCourseCode };
            return f;
          });
        }
      }
    } catch {
      // ignore
    }
    return buildDefaultFields(initialStudentName, initialEnrollment, initialCourseCode);
  });

  // Signature state
  const sigCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingSigRef = useRef(false);
  const [sigDataUrl, setSigDataUrl] = useState<string | null>(null);
  const [sigPos, setSigPos] = useState({ xPct: 71, yPct: 50.5, widthPct: 22 });

  // Dragging state on preview stage
  const stageRef = useRef<HTMLDivElement | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState<{ type: 'field' | 'sig'; id?: string; dx: number; dy: number } | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [mobileTab, setMobileTab] = useState<'fields' | 'preview'>('preview');

  useEffect(() => {
    if (isOpen && existingCoverFile && !sourceFile) {
      setSourceFile(existingCoverFile);
    }
  }, [isOpen, existingCoverFile, sourceFile]);

  useEffect(() => {
    try {
      localStorage.setItem(FIELDS_STORAGE_KEY, JSON.stringify(fields));
    } catch {
      // ignore
    }
  }, [fields]);

  // Render uploaded cover PDF page 1 or image into background preview URL
  useEffect(() => {
    if (!isOpen || !sourceFile) return;
    let cancelled = false;
    setLoadingBg(true);

    const loadPreview = async () => {
      try {
        const lowerName = sourceFile.name.toLowerCase();
        if (lowerName.endsWith('.pdf') || sourceFile.type === 'application/pdf') {
          const data = new Uint8Array(await sourceFile.arrayBuffer());
          const pdf = await pdfjsLib.getDocument({ data }).promise;
          const page = await pdf.getPage(1);
          const vp = page.getViewport({ scale: 1.6 });
          const cv = document.createElement('canvas');
          cv.width = vp.width;
          cv.height = vp.height;
          const ctx = cv.getContext('2d')!;
          await page.render({ canvasContext: ctx, viewport: vp }).promise;
          if (!cancelled) {
            setBgAspect(vp.width / vp.height);
            setBgDataUrl(cv.toDataURL('image/png'));
          }
        } else {
          const url = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(new Error('Could not read image'));
            reader.readAsDataURL(sourceFile);
          });
          const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const i = new Image();
            i.onload = () => resolve(i);
            i.onerror = () => reject(new Error('Could not decode image'));
            i.src = url;
          });
          if (!cancelled) {
            setBgAspect(img.naturalWidth / img.naturalHeight);
            setBgDataUrl(url);
          }
        }
      } catch (err) {
        if (!cancelled) {
          showToast(err instanceof Error ? err.message : 'Failed to preview cover file.', 'error');
        }
      } finally {
        if (!cancelled) setLoadingBg(false);
      }
    };

    void loadPreview();
    return () => { cancelled = true; };
  }, [isOpen, sourceFile, showToast]);

  // Signature pad drawing
  const getSigPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const cv = sigCanvasRef.current!;
    const rect = cv.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) * (cv.width / rect.width),
      y: (e.clientY - rect.top) * (cv.height / rect.height),
    };
  };

  const onSigDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const cv = sigCanvasRef.current;
    const ctx = cv?.getContext('2d');
    if (!cv || !ctx) return;
    cv.setPointerCapture(e.pointerId);
    const pt = getSigPoint(e);
    ctx.beginPath();
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.moveTo(pt.x, pt.y);
    isDrawingSigRef.current = true;
  };

  const onSigMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingSigRef.current) return;
    const cv = sigCanvasRef.current;
    const ctx = cv?.getContext('2d');
    if (!cv || !ctx) return;
    const pt = getSigPoint(e);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
  };

  const onSigUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingSigRef.current) return;
    const cv = sigCanvasRef.current;
    if (cv) {
      if (cv.hasPointerCapture(e.pointerId)) cv.releasePointerCapture(e.pointerId);
      setSigDataUrl(cv.toDataURL('image/png'));
    }
    isDrawingSigRef.current = false;
  };

  const clearSig = useCallback(() => {
    const cv = sigCanvasRef.current;
    const ctx = cv?.getContext('2d');
    if (cv && ctx) ctx.clearRect(0, 0, cv.width, cv.height);
    setSigDataUrl(null);
  }, []);

  // Drag overlay items on the live PDF preview stage
  const startDragField = (id: string, e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const item = fields.find(f => f.id === id);
    if (!item) return;
    const px = ((e.clientX - rect.left) / rect.width) * 100;
    const py = ((e.clientY - rect.top) / rect.height) * 100;
    setSelectedId(id);
    setDragging({ type: 'field', id, dx: px - item.xPct, dy: py - item.yPct });
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const startDragSig = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * 100;
    const py = ((e.clientY - rect.top) / rect.height) * 100;
    setSelectedId('__sig__');
    setDragging({ type: 'sig', dx: px - sigPos.xPct, dy: py - sigPos.yPct });
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * 100;
    const py = ((e.clientY - rect.top) / rect.height) * 100;
    const nextX = Math.max(0, Math.min(95, px - dragging.dx));
    const nextY = Math.max(0, Math.min(96, py - dragging.dy));

    if (dragging.type === 'field' && dragging.id) {
      setFields(prev => prev.map(f => f.id === dragging.id ? { ...f, xPct: nextX, yPct: nextY } : f));
    } else if (dragging.type === 'sig') {
      setSigPos(prev => ({ ...prev, xPct: nextX, yPct: nextY }));
    }
  };

  const onStagePointerUp = () => setDragging(null);

  const addCustomField = () => {
    const newId = `custom_${Date.now()}`;
    setFields(prev => [
      ...prev,
      { id: newId, label: 'Extra Text', value: 'New Text', xPct: 40, yPct: 58, fontSizePt: 11 },
    ]);
    setSelectedId(newId);
  };

  const removeField = (id: string) => {
    setFields(prev => prev.filter(f => f.id !== id));
    if (selectedId === id) setSelectedId(null);
  };

  const handleSave = async () => {
    if (!sourceFile) {
      showToast('Upload your cover page PDF or image first.', 'error');
      return;
    }

    setIsSaving(true);
    try {
      const lowerName = sourceFile.name.toLowerCase();
      const doc = lowerName.endsWith('.pdf') || sourceFile.type === 'application/pdf'
        ? await PDFDocument.load(await sourceFile.arrayBuffer(), { ignoreEncryption: false })
        : await PDFDocument.create();

      if (doc.getPageCount() === 0) {
        const page = doc.addPage([A4_W, A4_H]);
        const imgBytes = new Uint8Array(await sourceFile.arrayBuffer());
        const img = lowerName.endsWith('.png') || sourceFile.type === 'image/png'
          ? await doc.embedPng(imgBytes)
          : await doc.embedJpg(imgBytes);
        const dims = img.scale(1);
        const scale = Math.min((A4_W - 12) / dims.width, (A4_H - 12) / dims.height);
        const dw = dims.width * scale;
        const dh = dims.height * scale;
        page.drawImage(img, { x: (A4_W - dw) / 2, y: (A4_H - dh) / 2, width: dw, height: dh });
      }

      const page = doc.getPage(0);
      const { width, height } = page.getSize();
      const fallbackFont = !useHandwriting ? await doc.embedFont(StandardFonts.Helvetica) : null;
      const pdfColor = hexToRgb(inkColor);

      // Stamp every non-empty field onto page 1
      for (let i = 0; i < fields.length; i++) {
        const f = fields[i];
        if (!f.value.trim()) continue;
        const x = (f.xPct / 100) * width;
        const topY = (f.yPct / 100) * height;

        if (useHandwriting) {
          const png = await renderHumanizedTextPng(
            f.value,
            activeFontFamily,
            f.fontSizePt,
            inkColor,
            humanizeFactor,
            skewFactor,
            i * 97 + 13
          );
          if (png) {
            const emb = await doc.embedPng(png.bytes);
            page.drawImage(emb, {
              x,
              y: height - topY - png.heightPt + 3,
              width: png.widthPt,
              height: png.heightPt,
            });
          }
        } else if (fallbackFont) {
          page.drawText(f.value, {
            x,
            y: height - topY - f.fontSizePt,
            size: f.fontSizePt,
            font: fallbackFont,
            color: pdfColor,
          });
        }
      }

      // Stamp drawn signature
      if (sigDataUrl) {
        const res = await fetch(sigDataUrl);
        const sigBytes = new Uint8Array(await res.arrayBuffer());
        const embSig = await doc.embedPng(sigBytes);
        const dims = embSig.scale(1);
        const targetW = (sigPos.widthPct / 100) * width;
        const targetH = (dims.height / dims.width) * targetW;
        const sx = (sigPos.xPct / 100) * width;
        const sy = height - (sigPos.yPct / 100) * height - targetH;
        page.drawImage(embSig, { x: sx, y: sy, width: targetW, height: targetH });
      }

      const bytes = await doc.save();
      const baseName = sourceFile.name.replace(/\.[^.]+$/, '');
      const outFile = new File([bytes as unknown as BlobPart], `Filled_${baseName}.pdf`, {
        type: 'application/pdf',
      });

      onSaveCoverPdf(outFile, {
        enrollment: fields.find(f => f.id === 'enrollment')?.value || initialEnrollment,
        studentName: fields.find(f => f.id === 'name')?.value || initialStudentName,
        courseCode: fields.find(f => f.id === 'course')?.value || initialCourseCode,
      });

      showToast('Filled & signed cover page saved to Slot 1!', 'success');
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save cover page.', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen) return null;

  const surface = isDarkMode ? 'bg-slate-900 border-slate-700 text-slate-100' : 'bg-white border-slate-200 text-slate-800';
  const inputCls = isDarkMode
    ? 'bg-slate-800 border-slate-600 text-slate-100 placeholder-slate-500 focus:border-blue-500'
    : 'bg-slate-50 border-slate-300 text-slate-900 placeholder-slate-400 focus:border-blue-500';
  const muted = isDarkMode ? 'text-slate-400' : 'text-slate-500';

  return (
    <div className="fixed inset-0 bg-black/65 backdrop-blur-sm z-[260] flex items-center justify-center p-2 sm:p-4" onClick={onClose}>
      <div
        className={`w-full max-w-6xl h-[94dvh] rounded-2xl border shadow-2xl flex flex-col overflow-hidden ${surface}`}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className={`px-4 py-2.5 border-b flex items-center justify-between gap-2 shrink-0 ${isDarkMode ? 'border-slate-700' : 'border-slate-200'}`}>
          <div className="min-w-0">
            <h3 className="font-bold text-sm sm:text-base flex items-center gap-2 truncate">
              <PenTool size={17} className="text-blue-500 shrink-0" />
              <span>Upload, Fill &amp; Sign Cover Page</span>
            </h3>
            <p className={`text-[11px] truncate ${muted}`}>
              Drag text fields &amp; signature directly onto your uploaded cover PDF lines
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <input
              ref={uploadInputRef}
              type="file"
              accept=".pdf,image/*"
              className="hidden"
              onChange={e => {
                const f = e.target.files?.[0];
                if (f) setSourceFile(f);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => uploadInputRef.current?.click()}
              className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 ${isDarkMode ? 'border-slate-600 bg-slate-800 hover:bg-slate-700' : 'border-slate-300 bg-slate-50 hover:bg-slate-100'}`}
            >
              <Upload size={13} /> <span className="hidden sm:inline">{sourceFile ? 'Change Cover' : 'Upload Cover'}</span>
            </button>
            <button type="button" onClick={onClose} className={`p-1.5 rounded-lg ${isDarkMode ? 'hover:bg-slate-800' : 'hover:bg-slate-100'}`}>
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Mobile Tab Switch */}
        <div className={`flex lg:hidden px-3 py-2 border-b shrink-0 ${isDarkMode ? 'border-slate-800 bg-slate-900' : 'border-slate-200 bg-slate-50'}`}>
          <div className={`grid grid-cols-2 gap-1 w-full p-1 rounded-xl ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200/70'}`}>
            <button type="button" onClick={() => setMobileTab('preview')} className={`py-1.5 rounded-lg text-xs font-semibold ${mobileTab === 'preview' ? 'bg-blue-600 text-white' : muted}`}>
              Preview &amp; Drag
            </button>
            <button type="button" onClick={() => setMobileTab('fields')} className={`py-1.5 rounded-lg text-xs font-semibold ${mobileTab === 'fields' ? 'bg-blue-600 text-white' : muted}`}>
              Fields &amp; Sign
            </button>
          </div>
        </div>

        {/* Workspace */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
          {/* LEFT: Fields + Style + Signature Pad */}
          <div className={`w-full flex-1 min-h-0 lg:flex-none lg:w-[360px] xl:w-[400px] lg:h-full overflow-y-auto overscroll-contain border-r p-3.5 pb-12 space-y-4 ${mobileTab === 'fields' ? 'block' : 'hidden lg:block'} ${isDarkMode ? 'border-slate-800' : 'border-slate-200'}`}>
            {/* Style Controls */}
            <div className={`p-3 rounded-xl border space-y-2.5 ${isDarkMode ? 'bg-slate-800/50 border-slate-700' : 'bg-slate-50 border-slate-200'}`}>
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setUseHandwriting(true)}
                  className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 border ${useHandwriting ? 'bg-blue-600 text-white border-blue-600' : (isDarkMode ? 'border-slate-600 text-slate-300' : 'border-slate-300 text-slate-600')}`}
                >
                  <Sparkles size={13} /> Handwritten
                </button>
                <button
                  type="button"
                  onClick={() => setUseHandwriting(false)}
                  className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 border ${!useHandwriting ? 'bg-blue-600 text-white border-blue-600' : (isDarkMode ? 'border-slate-600 text-slate-300' : 'border-slate-300 text-slate-600')}`}
                >
                  <Type size={13} /> Typed
                </button>
              </div>
              <div className="flex items-center justify-between text-[11px]">
                <span className={muted}>
                  {useHandwriting ? `Font: ${activeFontLabel} (humanize ${humanizeFactor})` : 'Font: Helvetica (clean)'}
                </span>
                <div className="flex items-center gap-1.5">
                  {(['#000f55', '#000000'] as const).map(c => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setInkColor(c)}
                      className={`w-5 h-5 rounded-full border-2 ${inkColor === c ? 'ring-2 ring-blue-500 border-white' : 'border-slate-300'}`}
                      style={{ backgroundColor: c }}
                      title={c === '#000f55' ? 'Blue Ink' : 'Black Ink'}
                    />
                  ))}
                </div>
              </div>
            </div>

            {/* Signature Pad */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-bold flex items-center gap-1.5">
                  <PenTool size={13} className="text-blue-500" />
                  <span>Draw Signature</span>
                </label>
                <button
                  type="button"
                  onClick={clearSig}
                  className={`px-2 py-0.5 rounded-md text-[11px] font-medium border flex items-center gap-1 ${isDarkMode ? 'border-slate-600 hover:bg-slate-800' : 'border-slate-300 hover:bg-slate-100'}`}
                >
                  <Eraser size={11} /> Clear
                </button>
              </div>
              <div className="relative rounded-xl border-2 border-dashed border-slate-300 bg-white overflow-hidden">
                {!sigDataUrl && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-[11px] text-slate-400">
                    Sign here with mouse, finger, or stylus
                  </div>
                )}
                <canvas
                  ref={sigCanvasRef}
                  width={560}
                  height={160}
                  className="w-full h-24 touch-none cursor-crosshair block"
                  onPointerDown={onSigDown}
                  onPointerMove={onSigMove}
                  onPointerUp={onSigUp}
                  onPointerLeave={onSigUp}
                />
              </div>
              {sigDataUrl && (
                <div className="mt-2">
                  <div className={`flex justify-between text-[10px] font-semibold uppercase mb-0.5 ${muted}`}>
                    <span>Signature Size</span>
                    <span>{sigPos.widthPct}% width</span>
                  </div>
                  <input type="range" min={10} max={42} value={sigPos.widthPct} onChange={e => setSigPos(p => ({ ...p, widthPct: Number(e.target.value) }))} />
                </div>
              )}
            </div>

            {/* Editable Overlay Fields */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold">Cover Page Fields</span>
                <button type="button" onClick={addCustomField} className="text-xs font-semibold text-blue-500 hover:text-blue-600 flex items-center gap-1">
                  <Plus size={13} /> Add Field
                </button>
              </div>
              {fields.map(f => (
                <div
                  key={f.id}
                  onClick={() => setSelectedId(f.id)}
                  className={`p-2 rounded-lg border transition-colors ${selectedId === f.id ? 'border-blue-500 ring-1 ring-blue-500/40' : (isDarkMode ? 'border-slate-700' : 'border-slate-200')}`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className={`text-[10px] font-semibold uppercase tracking-wide ${muted}`}>{f.label}</span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={7}
                        max={22}
                        step={0.5}
                        value={f.fontSizePt}
                        onChange={e => setFields(prev => prev.map(it => it.id === f.id ? { ...it, fontSizePt: Number(e.target.value) || 11 } : it))}
                        className={`w-12 px-1 py-0.5 rounded border text-[10px] text-center ${inputCls}`}
                        title="Font size (pt)"
                      />
                      <button type="button" onClick={() => removeField(f.id)} className="text-red-500 hover:text-red-600 p-0.5" title="Remove field">
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={f.value}
                    onChange={e => setFields(prev => prev.map(it => it.id === f.id ? { ...it, value: e.target.value } : it))}
                    placeholder={`Enter ${f.label}`}
                    className={`w-full px-2.5 py-1.5 rounded-md border text-xs outline-none ${inputCls}`}
                  />
                </div>
              ))}
            </div>
          </div>

          {/* RIGHT: Interactive PDF Preview Canvas with Draggable Overlays */}
          <div className={`flex-1 min-h-0 h-full overflow-auto overscroll-contain p-3 sm:p-5 pb-12 flex items-start justify-center ${mobileTab === 'preview' ? 'flex' : 'hidden lg:flex'} ${isDarkMode ? 'bg-slate-950/70' : 'bg-slate-200/80'}`}>
            {!sourceFile ? (
              <div className="my-auto text-center max-w-sm p-6 rounded-2xl border border-dashed border-slate-400/60">
                <Upload size={36} className="mx-auto mb-3 text-blue-500 opacity-80" />
                <h4 className="font-bold text-sm mb-1">Upload Your IGNOU Cover Page</h4>
                <p className={`text-xs mb-4 ${muted}`}>Upload your regional centre&apos;s blank cover page PDF or photo, then drag your filled details and signature right onto the lines.</p>
                <button
                  type="button"
                  onClick={() => uploadInputRef.current?.click()}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                >
                  Choose Cover PDF / Image
                </button>
              </div>
            ) : loadingBg ? (
              <div className={`my-auto text-sm font-medium ${muted}`}>Rendering cover page preview...</div>
            ) : (
              <div
                ref={stageRef}
                onPointerMove={onStagePointerMove}
                onPointerUp={onStagePointerUp}
                onPointerCancel={onStagePointerUp}
                onClick={() => setSelectedId(null)}
                className="relative bg-white shadow-2xl select-none touch-none w-full max-w-[620px] shrink-0 overflow-hidden rounded-sm"
                style={{ aspectRatio: String(bgAspect) }}
              >
                {bgDataUrl && (
                  <img src={bgDataUrl} alt="Uploaded cover page" draggable={false} className="w-full h-full object-contain pointer-events-none block" />
                )}

                {/* Draggable Text Overlays */}
                {fields.map(f => f.value.trim() && (
                  <div
                    key={f.id}
                    onPointerDown={e => startDragField(f.id, e)}
                    className={`absolute cursor-move px-1 rounded leading-tight whitespace-nowrap flex items-center gap-0.5 transition-shadow ${
                      selectedId === f.id ? 'ring-1 ring-blue-500 bg-blue-50/40' : 'hover:ring-1 hover:ring-blue-400/70'
                    }`}
                    style={{
                      left: `${f.xPct}%`,
                      top: `${f.yPct}%`,
                      color: inkColor,
                      fontFamily: useHandwriting ? activeFontFamily : 'Helvetica, Arial, sans-serif',
                      fontSize: `clamp(9px, ${(f.fontSizePt / 595) * 100}cqi, 18px)`,
                    }}
                    title="Drag to position"
                  >
                    {selectedId === f.id && <Move size={9} className="text-blue-500 shrink-0" />}
                    <span>{f.value}</span>
                  </div>
                ))}

                {/* Draggable Signature Overlay */}
                {sigDataUrl && (
                  <div
                    onPointerDown={startDragSig}
                    className={`absolute cursor-move rounded transition-shadow ${
                      selectedId === '__sig__' ? 'ring-2 ring-blue-500 bg-blue-50/20' : 'hover:ring-1 hover:ring-blue-400'
                    }`}
                    style={{
                      left: `${sigPos.xPct}%`,
                      top: `${sigPos.yPct}%`,
                      width: `${sigPos.widthPct}%`,
                    }}
                    title="Drag signature into place"
                  >
                    <img src={sigDataUrl} alt="Signature" draggable={false} className="w-full h-auto pointer-events-none block" />
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className={`px-4 py-2.5 border-t flex items-center justify-between gap-2 shrink-0 ${isDarkMode ? 'border-slate-700 bg-slate-900' : 'border-slate-200 bg-slate-50'}`}>
          <span className={`text-[11px] hidden sm:inline ${muted}`}>
            Tip: Click any text on the cover page and drag it to line up with your form.
          </span>
          <div className="flex items-center gap-2 ml-auto">
            <button type="button" onClick={onClose} className={`px-3.5 py-2 rounded-xl border text-xs font-medium ${isDarkMode ? 'border-slate-600 hover:bg-slate-800' : 'border-slate-300 hover:bg-white'}`}>
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={isSaving || !sourceFile}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white text-xs font-semibold flex items-center gap-1.5"
            >
              <Check size={15} />
              <span>{isSaving ? 'Applying...' : 'Save Filled Cover to Slot 1'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
