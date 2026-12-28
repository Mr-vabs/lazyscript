import React, { useState, useEffect, useRef, useCallback } from 'react';
import { FONT_OPTIONS } from './config/fonts';
import { AI_SYSTEM_PROMPT } from './config/aiPrompt';
import type { PaperType, AlignType, CellStyle, TableRow, TextSegment, PageData, Stroke, DrawingData, ProjectFile, ToastType } from './types/document';
import jsPDF from 'jspdf';
import DOMPurify from 'dompurify';
import {
  Download, Bold, Underline, ScanLine, FileUp, Save, Image as ImageIcon,
  Table as TableIcon, Grid3X3, AlignJustify, Moon, Sun, Type, Plus, Trash2,
  Columns, Rows, ArrowRightFromLine, ArrowDownFromLine, Delete,
  AlignLeft, AlignCenter, AlignRight, Type as FontIcon, ChevronDown,
  ArrowUpNarrowWide, CaseUpper, CaseLower, CaseSensitive, Bot, FilePlus, X,
  PenTool, Undo2, RefreshCw, ZoomIn, ZoomOut, Layers, SlidersHorizontal,
  PenLine, Eye, Maximize2
} from 'lucide-react';
import { MergePdfPanel } from './components/MergePdfPanel';

// ============================================================================
// CONFIGURATION
// ============================================================================
const SCALE = 2;
const A4_WIDTH = 595;
const A4_HEIGHT = 842;
const CANVAS_WIDTH = A4_WIDTH * SCALE;
const CANVAS_HEIGHT = A4_HEIGHT * SCALE;
const MARGIN_X = 35 * SCALE;
const MARGIN_Y = 50 * SCALE;
const BOTTOM_MARGIN = 34 * SCALE;
const AUTOSAVE_KEY = 'lazyscript_autosave_html_v1';

// ============================================================================
// CONTENT TEMPLATES
// ============================================================================
const DEFAULT_CONTENT = `
<h3>Welcome to LazyScript!</h3>
<p>This tool converts typed text into realistic handwriting.<br/>
<strong>How to use:</strong></p>
<ul>
<li>Type directly here or paste text.</li>
<li>Use the toolbar for <b>Bold</b>, <u>Underline</u>, or Text Color.</li>
<li>Click the <b>Robot Icon</b> to copy a prompt for AI.</li>
</ul>
<p><strong>Code Example:</strong></p>
<pre style="white-space: pre-wrap; border-left: 3px solid #000; padding-left: 10px; color: #000f55;">
#include &lt;stdio.h&gt;
int main() {
printf("Hello World");
return 0;
}
</pre>
<p><br></p>
`;

// ============================================================================
// IMAGE ASPECT RATIOS
// ============================================================================
const ASPECT_RATIOS = [
  { label: '1:1 (Square)', ratio: 1, w: 200, h: 200 },
  { label: '4:3 (Photo)', ratio: 1.33, w: 240, h: 180 },
  { label: '3:4 (Portrait)', ratio: 0.75, w: 180, h: 240 },
  { label: '16:9 (Wide)', ratio: 1.78, w: 280, h: 158 },
  { label: '9:16 (Tall)', ratio: 0.56, w: 158, h: 280 },
];

// ============================================================================
// MAIN APP COMPONENT
// ============================================================================
const App: React.FC = () => {
  // ==========================================================================
  // STATE
  // ==========================================================================
  const [pages, setPages] = useState<PageData[]>([]);
  const [skewFactor, setSkewFactor] = useState(1.5);
  const [spacingFactor, setSpacingFactor] = useState(0);
  const [scanEffect, setScanEffect] = useState(false);
  const [lineOpacity, setLineOpacity] = useState(0.4);
  const [baseFontSize, setBaseFontSize] = useState(18);
  const [paperType, setPaperType] = useState<PaperType>('lined');
  const [activeFontIndex, setActiveFontIndex] = useState(0);
  const [isDarkMode, setIsDarkMode] = useState(false);
  const [mobilePanel, setMobilePanel] = useState<'write' | 'preview' | 'merge'>('write');
  const [appView, setAppView] = useState<'studio' | 'merge'>('studio');
  const [toolbarTray, setToolbarTray] = useState<'none' | 'style' | 'table'>('style');
  const [imageFloat, setImageFloat] = useState<'none' | 'left' | 'right'>('none');
  const [isProcessing, setIsProcessing] = useState(false);
  const [selectedImage, setSelectedImage] = useState<HTMLImageElement | null>(null);
  const [isFontMenuOpen, setIsFontMenuOpen] = useState(false);
  const [isCaseMenuOpen, setIsCaseMenuOpen] = useState(false);
  const [clearConfirmStage, setClearConfirmStage] = useState(0);
  const [toasts, setToasts] = useState<ToastType[]>([]);
  const [isDrawingMode, setIsDrawingMode] = useState(false);
  const [drawings, setDrawings] = useState<DrawingData>({});
  const [currentStroke, setCurrentStroke] = useState<Stroke | null>(null);
  const [inkColor, setInkColor] = useState('#000000');
  const [humanizeFactor, setHumanizeFactor] = useState(3);
  const [zoom, setZoom] = useState(0.4);
  const [isImageModalOpen, setIsImageModalOpen] = useState(false);
  const [pendingImageFile, setPendingImageFile] = useState<File | null>(null);
  const [selectedAspectRatio, setSelectedAspectRatio] = useState(ASPECT_RATIOS[1]);

  // Refs
  const editorRef = useRef<HTMLDivElement>(null);
  const canvasRefs = useRef<(HTMLCanvasElement | null)[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const parseTimeoutRef = useRef<number | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const isInitializedRef = useRef(false);
  const lastContentRef = useRef<string>('');
  const lastSettingsRef = useRef({ fontSize: 18, spacing: 0, fontIndex: 0 });
  const pagesLengthRef = useRef(0);

  // Keep ref synced
  useEffect(() => {
    pagesLengthRef.current = pages.length;
  }, [pages]);

  // Computed
  const CURRENT_FONT_SIZE = baseFontSize * SCALE;
  const CURRENT_LINE_HEIGHT = CURRENT_FONT_SIZE * 1.5;
  const CURRENT_FONT = FONT_OPTIONS[activeFontIndex];
  const AVAILABLE_WIDTH = CANVAS_WIDTH - (MARGIN_X * 2);

  // ==========================================================================
  // TOAST SYSTEM
  // ==========================================================================
  const showToast = useCallback((message: string, type: 'info' | 'error' | 'success' = 'info') => {
    const id = Date.now();
    setToasts(prev => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, 3000);
  }, []);

  const removeToast = useCallback((id: number) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  // ==========================================================================
  // EDITOR ACTIONS
  // ==========================================================================
  const copyAIPrompt = useCallback(() => {
    navigator.clipboard.writeText(AI_SYSTEM_PROMPT);
    showToast("AI Prompt copied!", "success");
  }, [showToast]);

  const pasteAIHtml = useCallback(async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text.includes('<') && text.includes('>')) {
        if (editorRef.current) {
          // Ensure literal <header.h> inside <pre> tags stay escaped before sanitizing
          const safePre = text.replace(/(<pre[^>]*>)([\s\S]*?)(<\/pre>)/gi, (_m, open, body, close) => {
            const escaped = body.replace(/&(?!amp;|lt;|gt;|quot;|#\d+;)/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
            return `${open}${escaped}${close}`;
          });
          editorRef.current.focus();
          document.execCommand('insertHTML', false, DOMPurify.sanitize(safePre));
          triggerParse(true);
          showToast("AI Code pasted!", "success");
        }
      } else {
        showToast("Clipboard doesn't look like HTML code.", "error");
      }
    } catch {
      showToast("Failed to read clipboard.", "error");
    }
  }, [showToast]);

  const clearEditor = useCallback(() => {
    if (clearConfirmStage === 0) {
      setClearConfirmStage(1);
      setTimeout(() => setClearConfirmStage(0), 4000);
      return;
    }
    if (clearConfirmStage === 1) {
      setClearConfirmStage(2);
      setTimeout(() => setClearConfirmStage(0), 4000);
      return;
    }
    if (clearConfirmStage === 2) {
      if (editorRef.current) {
        editorRef.current.innerHTML = "<p><br></p>";
        triggerParse(true);
      }
      setDrawings({});
      setClearConfirmStage(0);
      showToast("New Page Created!", "info");
    }
  }, [clearConfirmStage]);

  const applyFormat = useCallback((command: string, value?: string) => {
    if (command === 'foreColor' && value) setInkColor(value);
    document.execCommand(command, false, value);
    editorRef.current?.focus();
    triggerParse();
  }, []);

  const applyAlignment = useCallback((align: 'left' | 'center' | 'right') => {
    const cell = getSelectedCell();
    if (cell) {
      cell.style.textAlign = align;
    } else {
      document.execCommand(align === 'left' ? 'justifyLeft' : align === 'center' ? 'justifyCenter' : 'justifyRight');
    }
    triggerParse();
  }, []);

  const changeCase = useCallback((type: 'upper' | 'lower' | 'title') => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    const content = range.toString();
    let newText = content;
    if (type === 'upper') newText = content.toUpperCase();
    if (type === 'lower') newText = content.toLowerCase();
    if (type === 'title') {
      newText = content.toLowerCase().split(' ').map(word =>
        word.charAt(0).toUpperCase() + word.slice(1)
      ).join(' ');
    }
    document.execCommand('insertText', false, newText);
    setIsCaseMenuOpen(false);
    triggerParse();
  }, []);

  const preventFocusLoss = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
  }, []);

  // ==========================================================================
  // DRAWING LOGIC
  // ==========================================================================
  const getCanvasCoordinates = useCallback((e: React.PointerEvent<HTMLCanvasElement>, canvas: HTMLCanvasElement) => {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY
    };
  }, []);

  const renderSmoothStroke = useCallback((ctx: CanvasRenderingContext2D, stroke: Stroke) => {
    if (stroke.points.length < 2) return;
    ctx.beginPath();
    ctx.strokeStyle = stroke.color;
    ctx.lineWidth = stroke.width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
    for (let i = 1; i < stroke.points.length - 1; i++) {
      const p1 = stroke.points[i];
      const p2 = stroke.points[i + 1];
      const midPoint = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
      ctx.quadraticCurveTo(p1.x, p1.y, midPoint.x, midPoint.y);
    }
    const last = stroke.points[stroke.points.length - 1];
    ctx.lineTo(last.x, last.y);
    ctx.stroke();
  }, []);

  const startDrawing = useCallback((pageIndex: number, e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingMode) return;
    const canvas = canvasRefs.current[pageIndex];
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    const point = getCanvasCoordinates(e, canvas);
    setCurrentStroke({ points: [point], color: inkColor, width: 2 * SCALE });
  }, [isDrawingMode, inkColor, getCanvasCoordinates]);

  const drawMove = useCallback((pageIndex: number, e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingMode || !currentStroke) return;
    const canvas = canvasRefs.current[pageIndex];
    if (!canvas) return;
    const point = getCanvasCoordinates(e, canvas);
    const newPoints = [...currentStroke.points, point];
    const updatedStroke = { ...currentStroke, points: newPoints };
    setCurrentStroke(updatedStroke);
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.beginPath();
      ctx.strokeStyle = updatedStroke.color;
      ctx.lineWidth = updatedStroke.width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (newPoints.length > 2) {
        const last = newPoints[newPoints.length - 2];
        const secondLast = newPoints[newPoints.length - 3];
        const mid1 = { x: (secondLast.x + last.x) / 2, y: (secondLast.y + last.y) / 2 };
        const mid2 = { x: (last.x + point.x) / 2, y: (last.y + point.y) / 2 };
        ctx.moveTo(mid1.x, mid1.y);
        ctx.quadraticCurveTo(last.x, last.y, mid2.x, mid2.y);
        ctx.stroke();
      } else if (newPoints.length === 2) {
        ctx.moveTo(newPoints[0].x, newPoints[0].y);
        ctx.lineTo(newPoints[1].x, newPoints[1].y);
        ctx.stroke();
      }
    }
  }, [isDrawingMode, currentStroke, getCanvasCoordinates]);

  const stopDrawing = useCallback((pageIndex: number, e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingMode || !currentStroke) return;
    const canvas = canvasRefs.current[pageIndex];
    if (canvas) canvas.releasePointerCapture(e.pointerId);
    setDrawings(prev => {
      const pageDrawings = prev[pageIndex] || [];
      return { ...prev, [pageIndex]: [...pageDrawings, currentStroke] };
    });
    setCurrentStroke(null);
  }, [isDrawingMode, currentStroke]);

  const undoDrawing = useCallback(() => {
    const pageIndices = Object.keys(drawings).map(Number).sort((a, b) => b - a);
    if (pageIndices.length === 0) return;
    const lastPage = pageIndices[0];
    const pageDrawings = drawings[lastPage];
    if (pageDrawings && pageDrawings.length > 0) {
      const newDrawings = pageDrawings.slice(0, -1);
      setDrawings({ ...drawings, [lastPage]: newDrawings });
    }
  }, [drawings]);

  // ==========================================================================
  // IMAGE MANAGEMENT
  // ==========================================================================
  const handleEditorClick = useCallback((e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    if (target.tagName === 'IMG') {
      if (selectedImage) selectedImage.style.outline = 'none';
      const img = target as HTMLImageElement;
      img.style.outline = '3px solid #3b82f6';
      setSelectedImage(img);
    } else {
      if (selectedImage) {
        selectedImage.style.outline = 'none';
        setSelectedImage(null);
      }
    }
    if (!target.closest('.font-selector')) setIsFontMenuOpen(false);
    if (!target.closest('.case-selector')) setIsCaseMenuOpen(false);
  }, [selectedImage]);

  const deleteSelectedImage = useCallback(() => {
    if (selectedImage) {
      selectedImage.remove();
      setSelectedImage(null);
      triggerParse();
    } else {
      document.execCommand('delete');
    }
  }, [selectedImage]);

  const openImageModal = useCallback(() => {
    imageInputRef.current?.click();
  }, []);

  const handleImageFileSelect = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPendingImageFile(file);
    setIsImageModalOpen(true);
    e.target.value = '';
  }, []);

  const insertImageWithRatio = useCallback(() => {
    if (!pendingImageFile) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const result = event.target?.result as string;
      const img = document.createElement('img');
      img.src = result;
      img.setAttribute('data-ratio', String(selectedAspectRatio.ratio));
      img.setAttribute('data-width', String(selectedAspectRatio.w));
      img.setAttribute('data-height', String(selectedAspectRatio.h));
      img.setAttribute('data-float', imageFloat);
      img.setAttribute('data-wrap', imageFloat === 'none' ? 'false' : 'true');
      img.style.maxWidth = `${selectedAspectRatio.w}px`;
      img.style.display = imageFloat === 'none' ? 'block' : 'inline-block';
      img.style.float = imageFloat === 'none' ? 'none' : imageFloat;
      img.style.margin = imageFloat === 'none' ? '10px auto' : '6px 14px 8px 0';
      if (editorRef.current) {
        editorRef.current.focus();
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0 && editorRef.current.contains(sel.anchorNode)) {
          const range = sel.getRangeAt(0);
          range.deleteContents();
          range.insertNode(img);
          range.collapse(false);
        } else {
          editorRef.current.appendChild(img);
        }
        editorRef.current.appendChild(document.createElement('br'));
        triggerParse();
      }
      setIsImageModalOpen(false);
      setPendingImageFile(null);
      showToast("Image inserted!", "success");
    };
    reader.readAsDataURL(pendingImageFile);
  }, [pendingImageFile, selectedAspectRatio, imageFloat, showToast]);

  // ==========================================================================
  // TABLE LOGIC
  // ==========================================================================
  const getSelectedCell = useCallback((): HTMLTableCellElement | null => {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return null;
    let node = sel.anchorNode;
    while (node && node !== editorRef.current) {
      if (node.nodeName === 'TD' || node.nodeName === 'TH') {
        return node as HTMLTableCellElement;
      }
      node = node.parentNode;
    }
    return null;
  }, []);

  const modifyTable = useCallback((action: string) => {
    const cell = getSelectedCell();
    if (!cell) {
      showToast("Click inside a table cell first!", "error");
      return;
    }
    const row = cell.parentElement as HTMLTableRowElement;
    const table = row.parentElement?.parentElement as HTMLTableElement;
    if (!table) return;

    if (action === 'addRow') {
      const newRow = table.insertRow(row.rowIndex + 1);
      for (let i = 0; i < row.cells.length; i++) {
        const newCell = newRow.insertCell();
        newCell.style.border = "1px solid #000";
        newCell.style.padding = "5px";
        newCell.innerHTML = "New";
      }
    } else if (action === 'delRow') {
      table.deleteRow(row.rowIndex);
      if (table.rows.length === 0) table.remove();
    } else if (action === 'addCol') {
      for (let r = 0; r < table.rows.length; r++) {
        const tr = table.rows[r];
        const newCell = tr.insertCell();
        newCell.style.border = "1px solid #000";
        newCell.style.padding = "5px";
        newCell.innerHTML = "New";
      }
    } else if (action === 'delCol') {
      const cellIndex = cell.cellIndex;
      for (let r = 0; r < table.rows.length; r++) {
        const tr = table.rows[r];
        if (tr.cells.length > cellIndex) tr.deleteCell(cellIndex);
      }
      if (table.rows.length > 0 && table.rows[0].cells.length === 0) table.remove();
    } else if (action === 'mergeRight') {
      const nextCell = cell.nextElementSibling as HTMLTableCellElement;
      if (nextCell) {
        cell.colSpan = (cell.colSpan || 1) + (nextCell.colSpan || 1);
        cell.innerHTML += " " + nextCell.innerHTML;
        nextCell.remove();
      }
    } else if (action === 'mergeDown') {
      const nextRow = row.nextElementSibling as HTMLTableRowElement;
      if (nextRow) {
        const cellBelow = nextRow.cells[cell.cellIndex];
        if (cellBelow) {
          cell.rowSpan = (cell.rowSpan || 1) + (cellBelow.rowSpan || 1);
          cell.innerHTML += "<br/>" + cellBelow.innerHTML;
          cellBelow.remove();
        }
      }
    }
    triggerParse();
  }, [showToast]);

  const setTableFloat = useCallback((side: 'none' | 'left' | 'right') => {
    const cell = getSelectedCell();
    const table = cell?.closest('table') as HTMLTableElement | null;
    if (!table) { showToast('Select a table cell first.', 'error'); return; }
    table.style.float = side === 'none' ? 'none' : side;
    table.style.margin = side === 'none' ? '10px 0' : '6px 14px 8px 0';
    triggerParseRef.current(true);
  }, [getSelectedCell, showToast]);

  const insertTable = useCallback(() => {
    const tableHTML = `
<table style="border-collapse: collapse; width: 100%; margin: 10px 0; border: 1px solid #000;">
<tbody>
<tr><td style="border: 1px solid #000; padding: 5px;">Head 1</td><td style="border: 1px solid #000; padding: 5px;">Head 2</td></tr>
<tr><td style="border: 1px solid #000; padding: 5px;">Cell 1</td><td style="border: 1px solid #000; padding: 5px;">Cell 2</td></tr>
</tbody>
</table><p><br></p>`;
    document.execCommand('insertHTML', false, tableHTML);
    triggerParse();
  }, []);

  // ==========================================================================
  // PARSER
  // ==========================================================================
  const parseContentToPages = useCallback((root: HTMLElement) => {
    const ctx = document.createElement('canvas').getContext('2d')!;
    const segments: TextSegment[] = [];

    const measureTextWithSpacing = (text: string, font: string, spacing: number) => {
      ctx.font = font;
      let width = 0;
      for (const char of text) {
        width += ctx.measureText(char).width + (spacing * SCALE);
      }
      return width;
    };

    const processTable = (tableEl: HTMLElement): TextSegment | null => {
      const rows = Array.from(tableEl.querySelectorAll('tr'));
      if (rows.length === 0) return null;

      let maxCols = 0;
      rows.forEach(tr => {
        const cells = Array.from(tr.querySelectorAll('td, th'));
        let colsInRow = 0;
        cells.forEach(c => colsInRow += (c as HTMLTableCellElement).colSpan || 1);
        if (colsInRow > maxCols) maxCols = colsInRow;
      });

      const grid: (HTMLTableCellElement | null)[][] = Array(rows.length).fill(null).map(() => Array(maxCols).fill(null));
      const cellOrigins = new Map<HTMLTableCellElement, { r: number; c: number }>();

      rows.forEach((tr, r) => {
        const cells = Array.from(tr.querySelectorAll('td, th'));
        let c = 0;
        cells.forEach((cell) => {
          const el = cell as HTMLTableCellElement;
          while (c < maxCols && grid[r][c] !== null) c++;
          if (c >= maxCols) return;
          const rs = el.rowSpan || 1;
          const cs = el.colSpan || 1;
          for (let i = 0; i < rs; i++) {
            for (let j = 0; j < cs; j++) {
              if (r + i < rows.length && c + j < maxCols) {
                grid[r + i][c + j] = el;
              }
            }
          }
          cellOrigins.set(el, { r, c });
          c += cs;
        });
      });

      const colWidthsRaw = new Array(maxCols).fill(0);
      const colMinWidths = new Array(maxCols).fill(36 * SCALE);
      cellOrigins.forEach((pos, el) => {
        const text = el.innerText.trim();
        const font = `normal ${CURRENT_FONT_SIZE}px ${CURRENT_FONT.family}`;
        const preferred = measureTextWithSpacing(text, font, spacingFactor) + (20 * SCALE);
        const longestWord = Math.max(0, ...text.split(/\s+/).map(word => measureTextWithSpacing(word, font, spacingFactor))) + (20 * SCALE);
        const span = el.colSpan || 1;
        const preferredPerCol = preferred / span;
        const minPerCol = longestWord / span;
        for (let k = 0; k < span; k++) {
          colWidthsRaw[pos.c + k] = Math.max(colWidthsRaw[pos.c + k], preferredPerCol);
          colMinWidths[pos.c + k] = Math.max(colMinWidths[pos.c + k], minPerCol);
        }
      });

      const MAX_TABLE_WIDTH = CANVAS_WIDTH - (MARGIN_X * 2);
      const totalPreferred = colWidthsRaw.reduce((a, b) => a + b, 0);
      const totalMinimum = colMinWidths.reduce((a, b) => a + b, 0);
      const finalColWidths = [...colWidthsRaw];
      if (totalPreferred > MAX_TABLE_WIDTH) {
        const targetMin = Math.min(totalMinimum, MAX_TABLE_WIDTH);
        const remaining = Math.max(0, MAX_TABLE_WIDTH - targetMin);
        const preferredExtra = colWidthsRaw.reduce((sum, w, i) => sum + Math.max(0, w - colMinWidths[i]), 0) || 1;
        for (let i = 0; i < finalColWidths.length; i++) {
          const minShare = totalMinimum > MAX_TABLE_WIDTH ? MAX_TABLE_WIDTH / maxCols : colMinWidths[i];
          const extraShare = Math.max(0, colWidthsRaw[i] - colMinWidths[i]) / preferredExtra;
          finalColWidths[i] = minShare + remaining * extraShare;
        }
      }

      const tableRows: TableRow[] = [];
      for (let r = 0; r < rows.length; r++) {
        const rowData: (CellStyle | null)[] = [];
        let maxRowHeight = CURRENT_LINE_HEIGHT * 1.2;

        for (let c = 0; c < maxCols; c++) {
          const el = grid[r][c];
          const origin = el ? cellOrigins.get(el) : null;

          if (el && origin && origin.r === r && origin.c === c) {
            const text = el.innerText.trim();
            let cellWidth = finalColWidths[c];
            for (let k = 1; k < (el.colSpan || 1); k++) {
              cellWidth += finalColWidths[c + k] || 0;
            }

            ctx.font = `normal ${CURRENT_FONT_SIZE}px ${CURRENT_FONT.family}`;
            const words = text.split(' ');
            let lineWidth = 0;
            let linesNeeded = 1;

            for (const word of words) {
              const wordWidth = measureTextWithSpacing(word + ' ', ctx.font, spacingFactor);
              if (lineWidth + wordWidth > cellWidth - (20 * SCALE) && lineWidth > 0) {
                linesNeeded++;
                lineWidth = wordWidth;
              } else {
                lineWidth += wordWidth;
              }
            }

            const cellHeight = Math.max(CURRENT_LINE_HEIGHT * 1.2, linesNeeded * CURRENT_LINE_HEIGHT);
            if (cellHeight > maxRowHeight) {
              maxRowHeight = cellHeight;
            }

            const cellColor = el.style.color || el.getAttribute('color') || (el.closest('tr')?.style.color) || '#000000';
            const fw = el.style.fontWeight;
            const cellBold = el.tagName === 'TH' || fw === 'bold' || fw === '700' || fw === '800' || parseInt(fw) > 600;
            const rawCellAlign = (el.style.textAlign || el.getAttribute('align') || '').toLowerCase();
            const cellAlign: AlignType = rawCellAlign === 'center' ? 'center' : rawCellAlign === 'right' ? 'right' : 'left';
            rowData.push({
              text: text,
              color: cellColor,
              isBold: cellBold,
              isUnderline: el.style.textDecoration === 'underline',
              align: cellAlign,
              rowSpan: el.rowSpan || 1,
              colSpan: el.colSpan || 1
            });
          } else {
            rowData.push(null);
          }
        }

        if (r > 0) {
          for (let prevR = 0; prevR < r; prevR++) {
            for (let c = 0; c < maxCols; c++) {
              const prevCell = tableRows[prevR].cells[c];
              if (prevCell && prevCell.rowSpan > 1 && prevR + prevCell.rowSpan > r) {
                maxRowHeight = Math.max(maxRowHeight, CURRENT_LINE_HEIGHT * 1.2 * prevCell.rowSpan);
              }
            }
          }
        }

        tableRows.push({ cells: rowData, maxHeight: maxRowHeight });
      }

      return {
        type: 'table',
        tableFloat: ((tableEl.style.float as 'left' | 'right') || 'none'),
        tableData: {
          rows: tableRows,
          colWidths: finalColWidths,
          totalWidth: finalColWidths.reduce((a, b) => a + b, 0)
        }
      };
    };

    // Modified traverse signature to pass the dynamic border color context down the tree
    const traverse = (node: Node, style: { color: string; isBold: boolean; isUnderline: boolean }, listContext: { type: string; index: number; isCodeBlock?: boolean; borderColor?: string } | null) => {
      if (node.nodeType === Node.ELEMENT_NODE) {
        const el = node as HTMLElement;
        const tagName = el.tagName;

        if (tagName === 'TABLE') {
          const tableSeg = processTable(el);
          if (tableSeg) segments.push(tableSeg);
          return;
        }
        if (tagName === 'IMG') {
          const imgEl = el as HTMLImageElement;
          const width = parseInt(imgEl.getAttribute('data-width') || '200');
          const height = parseInt(imgEl.getAttribute('data-height') || '150');
          const ratio = parseFloat(imgEl.getAttribute('data-ratio') || '1.33');
          segments.push({
            type: 'image',
            src: imgEl.src,
            width: width * SCALE,
            height: height * SCALE,
            imageRatio: ratio,
            imageFloat: (imgEl.getAttribute('data-float') as 'left' | 'right' | 'none') || 'none',
            imgElement: imgEl
          });
          return;
        }
        // Keep <br> inside empty <p><br></p> or <div><br></div> so intentional blank lines appear in preview

        const isBlock = ['DIV', 'P', 'BR', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'TR', 'PRE'].includes(tagName);
        let newListContext = listContext;
        if (tagName === 'UL') newListContext = { type: 'ul', index: 0 };
        if (tagName === 'OL') newListContext = { type: 'ol', index: 1 };
        
        // Dynamically capture the border color from the <pre> inline styles
        if (tagName === 'PRE') {
          const borderColor = el.style.borderLeftColor || el.style.borderColor || '#000';
          newListContext = { type: 'pre', index: 0, isCodeBlock: true, borderColor };
        }

        const newColor = el.style.color || el.getAttribute('color') || style.color;
        
        const fontWeight = el.style.fontWeight;
        const isStyleBold = fontWeight === 'bold' || fontWeight === '700' || fontWeight === '800' || parseInt(fontWeight) > 600;
        const newBold = (tagName === 'B' || tagName === 'STRONG' || tagName === 'TH' || isStyleBold) || style.isBold;
        
        const newUnderline = (tagName === 'U' || el.style.textDecoration === 'underline') || style.isUnderline;

        if (tagName === 'LI' && listContext) {
          const bullet = listContext.type === 'ul' ? "• " : `${listContext.index}. `;
          segments.push({ type: 'text', text: bullet, color: newColor, isBold: true });
          if (listContext.type === 'ol') listContext.index++;
        }

        const rawAlign = (el.style.textAlign || el.getAttribute('align') || '').toLowerCase();
        let align: AlignType = 'left';
        if (rawAlign === 'center') align = 'center';
        if (rawAlign === 'right') align = 'right';

        node.childNodes.forEach(child => {
          if (child.nodeType === Node.TEXT_NODE) {
            const text = child.textContent || "";
            if (text) {
              if (newListContext?.isCodeBlock) {
                const lines = text.split('\n');
                lines.forEach((line, i) => {
                  if (line !== '') {
                    // Pass the captured codeBorderColor to each segment
                    segments.push({ type: 'text', text: line, color: newColor, isBold: newBold, isUnderline: newUnderline, isCodeLine: true, codeBorderColor: newListContext?.borderColor });
                  } else if (line === '' && lines.length > 1 && i !== 0) { 
                    segments.push({ type: 'text', text: ' ', color: newColor, isCodeLine: true, codeBorderColor: newListContext?.borderColor });
                  }
                  
                  if (i < lines.length - 1 && !(i === 0 && line === '')) {
                    segments.push({ type: 'text', text: '\n', isCodeLine: true, codeBorderColor: newListContext?.borderColor });
                  }
                });
              } else {
                // Collapse HTML source newlines/tabs outside <pre> so they don't create phantom blank lines
                const normalized = text.replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ');
                const isWhitespaceOnly = normalized.trim().length === 0;
                const prevSeg = segments[segments.length - 1];
                const afterBreakOrStart = !prevSeg || prevSeg.text === '\n' || prevSeg.type === 'table' || prevSeg.type === 'image';
                if (!isWhitespaceOnly || !afterBreakOrStart) {
                  segments.push({ type: 'text', text: isWhitespaceOnly ? ' ' : normalized.replace(/^ /, afterBreakOrStart ? '' : ' '), color: newColor, isBold: newBold, isUnderline: newUnderline, align });
                }
              }
            }
          } else {
            traverse(child, { color: newColor, isBold: newBold, isUnderline: newUnderline }, newListContext);
          }
        });

        if (isBlock && tagName !== 'BR') {
          while (segments.length > 0 && segments[segments.length - 1].type === 'text' && segments[segments.length - 1].text === ' ') {
            segments.pop();
          }
          const lastSeg = segments[segments.length - 1];
          if (lastSeg && lastSeg.text !== '\n') segments.push({ type: 'text', text: '\n' });
        }
        if (tagName === 'BR') {
          segments.push({ type: 'text', text: '\n', isCodeLine: listContext?.isCodeBlock, codeBorderColor: listContext?.borderColor, isExplicitBreak: true });
        }
      } else if (node.nodeType === Node.TEXT_NODE) {
        const text = (node.textContent || "").replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ');
        if (text.trim().length > 0) {
          segments.push({ type: 'text', text, color: style.color, isBold: style.isBold, isUnderline: style.isUnderline });
        }
      }
    };

    traverse(root, { color: '#000000', isBold: false, isUnderline: false }, null);

    const finalPages: PageData[] = [];
    let currentLines: TextSegment[][] = [];
    let currentLine: TextSegment[] = [];
    let currentY = MARGIN_Y;
    let currentX = MARGIN_X;
    let floatingImage: { side: 'left' | 'right'; width: number; bottom: number } | null = null;

    const checkPageBreak = (neededHeight: number) => {
      if (currentY + neededHeight > CANVAS_HEIGHT - BOTTOM_MARGIN) {
        finalPages.push({ lines: currentLines });
        currentLines = [];
        currentY = MARGIN_Y;
        return true;
      }
      return false;
    };

    const flushLine = (isEmptyLine = false) => {
      if (currentLine.length === 0 && !isEmptyLine) return;
      let maxH = CURRENT_LINE_HEIGHT;
      currentLine.forEach(s => {
        if (s.type === 'image' && s.height) maxH = Math.max(maxH, s.height + 20);
        if (s.type === 'table' && s.tableData) maxH = Math.max(maxH, s.tableData.rows.length * CURRENT_LINE_HEIGHT * 1.5);
      });
      checkPageBreak(maxH);
      if (currentLine.length > 0 || isEmptyLine) {
        currentLines.push(currentLine);
      }
      currentLine = [];
      currentY += maxH;
      if (floatingImage && currentY >= floatingImage.bottom) floatingImage = null;
      currentX = floatingImage?.side === 'left' ? MARGIN_X + floatingImage.width + 14 * SCALE : MARGIN_X;
    };

    segments.forEach(seg => {
      if (seg.text === '\n') {
        if (currentLine.length > 0) {
          flushLine(false);
        } else if (seg.isExplicitBreak || seg.isCodeLine) {
          flushLine(true);
        }
        return;
      }
      if (seg.type === 'table' || seg.type === 'image') {
        if (currentLine.length > 0) flushLine();
        let height = 0;
        if (seg.type === 'table') height = (seg.tableData!.rows.length * (CURRENT_LINE_HEIGHT * 1.2)) + 20;
        else if (seg.type === 'image') height = seg.height! + 20;
        checkPageBreak(height);
        currentLines.push([seg]);
        const floatSide = seg.type === 'image' ? seg.imageFloat : seg.tableFloat;
        const floatWidth = seg.type === 'image' ? (seg.width || 200 * SCALE) : (seg.tableData?.totalWidth || 240 * SCALE);
        if (floatSide && floatSide !== 'none') {
          floatingImage = { side: floatSide, width: floatWidth, bottom: currentY + height };
          currentY += CURRENT_LINE_HEIGHT;
          currentX = floatSide === 'left' ? MARGIN_X + floatingImage.width + 14 * SCALE : MARGIN_X;
          return;
        }
        currentY += height;
        currentX = MARGIN_X;
        return;
      }
      if (seg.type === 'text') {
        const words = seg.text!.split(/(\s+)/);
        words.forEach(word => {
          if (word === "") return;
          const effectiveFont = seg.isCodeLine
            ? `normal ${CURRENT_FONT_SIZE}px monospace`
            : `${seg.isBold ? 'bold' : 'normal'} ${CURRENT_FONT_SIZE}px ${CURRENT_FONT.family}`;
          ctx.font = effectiveFont;
          const wordWidth = measureTextWithSpacing(word, ctx.font, spacingFactor);
          const lineRight = floatingImage && currentY < floatingImage.bottom && floatingImage.side === 'right' ? CANVAS_WIDTH - MARGIN_X - floatingImage.width - 14 * SCALE : CANVAS_WIDTH - MARGIN_X;
          if (word.trim() === '' && currentLine.length === 0) return;
          if (currentX + wordWidth > lineRight && word.trim() !== '') {
            flushLine();
          }
          if (word.trim() === '' && currentLine.length === 0) return;
          currentLine.push({ ...seg, text: word, width: wordWidth, offsetX: floatingImage && currentY < floatingImage.bottom && floatingImage.side === 'left' ? floatingImage.width + 14 * SCALE : 0 });
          currentX += wordWidth;
        });
      }
    });

    if (currentLine.length > 0) flushLine();
    if (currentLines.length > 0) finalPages.push({ lines: currentLines });
    setPages(finalPages);
  }, [CURRENT_FONT_SIZE, CURRENT_FONT, CURRENT_LINE_HEIGHT, AVAILABLE_WIDTH, spacingFactor]);

  const triggerParse = useCallback((force = false) => {
    if (!editorRef.current) return;

    const currentContent = editorRef.current.innerHTML;
    if (!force && currentContent === lastContentRef.current && pagesLengthRef.current > 0) {
      return;
    }
    lastContentRef.current = currentContent;
    try {
      if (currentContent.trim().length > 0) {
        localStorage.setItem(AUTOSAVE_KEY, currentContent);
      }
    } catch {
      // ignore storage quota errors
    }

    setIsProcessing(true);
    if (parseTimeoutRef.current) window.clearTimeout(parseTimeoutRef.current);
    parseTimeoutRef.current = window.setTimeout(() => {
      parseContentToPages(editorRef.current!);
      setIsProcessing(false);
      parseTimeoutRef.current = null;
    }, 150);
  }, [parseContentToPages]);

  // Observer reference to prevent loop disconnects
  const triggerParseRef = useRef(triggerParse);
  useEffect(() => {
    triggerParseRef.current = triggerParse;
  }, [triggerParse]);

  // ==========================================================================
  // TRIGGER REPARSE ON FONT/SPACING CHANGES
  // ==========================================================================
  useEffect(() => {
    const settingsChanged = (
      lastSettingsRef.current.fontSize !== baseFontSize ||
      lastSettingsRef.current.spacing !== spacingFactor ||
      lastSettingsRef.current.fontIndex !== activeFontIndex
    );

    if (settingsChanged && pagesLengthRef.current > 0) {
      lastSettingsRef.current = { fontSize: baseFontSize, spacing: spacingFactor, fontIndex: activeFontIndex };
      triggerParse(true);
    }
  }, [baseFontSize, spacingFactor, activeFontIndex, triggerParse]);

  // ==========================================================================
  // RENDERER
  // ==========================================================================
  useEffect(() => {
    pages.forEach((pageData, index) => {
      const canvas = canvasRefs.current[index];
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const mulberry32 = (seed: number) => {
        return () => {
          let t = (seed += 0x6D2B79F5);
          t = Math.imul(t ^ (t >>> 15), t | 1);
          t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
          return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
      };

      const rng = mulberry32(index + baseFontSize + Math.floor(skewFactor * 100) + humanizeFactor * 1000);

      ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      ctx.fillStyle = scanEffect ? "#f4f4f4" : "#fffdf0";
      ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

      if (lineOpacity > 0) {
        ctx.strokeStyle = `rgba(100, 149, 237, ${lineOpacity})`;
        ctx.lineWidth = 1 * SCALE;
        if (paperType === 'grid') {
          ctx.lineWidth = 0.5 * SCALE;
          const gridSize = 25 * SCALE;
          for (let x = MARGIN_X; x < CANVAS_WIDTH; x += gridSize) {
            ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, CANVAS_HEIGHT); ctx.stroke();
          }
          for (let y = 0; y < CANVAS_HEIGHT; y += gridSize) {
            ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(CANVAS_WIDTH, y); ctx.stroke();
          }
        } else if (paperType === 'lined') {
          for (let y = MARGIN_Y; y < CANVAS_HEIGHT; y += CURRENT_LINE_HEIGHT) {
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.bezierCurveTo(CANVAS_WIDTH / 2, y + (scanEffect ? 2 : 0), CANVAS_WIDTH, y, CANVAS_WIDTH, y);
            ctx.stroke();
          }
          ctx.strokeStyle = `rgba(255, 100, 100, ${lineOpacity})`;
          ctx.beginPath();
          ctx.moveTo(MARGIN_X - (15 * SCALE), 0);
          ctx.lineTo(MARGIN_X - (15 * SCALE), CANVAS_HEIGHT);
          ctx.stroke();
        }
      }

      let cursorY = MARGIN_Y;

      pageData.lines.forEach(line => {
        const lineDrift = humanizeFactor > 0 ? (rng() - 0.5) * (humanizeFactor * 2.2 * SCALE) : 0;
        const driftClamped = Math.max(-10 * SCALE, Math.min(12 * SCALE, lineDrift));
        let cursorX = MARGIN_X + driftClamped + (line.find(seg => seg.type === 'text')?.offsetX || 0);
        let maxLineHeight = CURRENT_LINE_HEIGHT;
        let isCodeBlockLine = false;
        let dominantAlign: AlignType = 'left';
        let lineTextWidth = 0;

        line.forEach(seg => {
          if (seg.isCodeLine) {
            isCodeBlockLine = true;
          }
          if (seg.type === 'text' && seg.width) {
            lineTextWidth += seg.width;
            if (seg.align) dominantAlign = seg.align as AlignType;
          }
        });

        if (isCodeBlockLine) {
          // Subtle indent for code blocks without a stiff vertical left border line
          cursorX += 15 * SCALE;
        }

        const availableWidth = CANVAS_WIDTH - (MARGIN_X * 2);
        const finalAlign = dominantAlign as AlignType;
        
        if (finalAlign === 'center') cursorX = MARGIN_X + (availableWidth - lineTextWidth) / 2;
        else if (finalAlign === 'right') cursorX = MARGIN_X + (availableWidth - lineTextWidth);

        line.forEach(seg => {
          if (seg.type === 'image' && seg.imgElement) {
            const drawW = seg.width || (200 * SCALE);
            const drawH = seg.height || (150 * SCALE);
            
            if (seg.imgElement.complete && seg.imgElement.naturalWidth > 0) {
              const imageX = seg.imageFloat === 'right' ? CANVAS_WIDTH - MARGIN_X - drawW : seg.imageFloat === 'left' ? MARGIN_X : cursorX;
              ctx.drawImage(seg.imgElement, imageX, cursorY, drawW, drawH);
              if (!seg.imageFloat || seg.imageFloat === 'none') maxLineHeight = drawH + 20;
            } else {
              seg.imgElement.decode().then(() => triggerParseRef.current(true)).catch(() => {});
            }
          } else if (seg.type === 'table' && seg.tableData) {
            const { rows, colWidths } = seg.tableData;
            let tableY = cursorY;
            const tableFloat = seg.tableFloat || 'none';
            rows.forEach((row, rIdx) => {
              let tableX = tableFloat === 'right' ? CANVAS_WIDTH - MARGIN_X - seg.tableData!.totalWidth : MARGIN_X;
              const rowHeight = row.maxHeight || CURRENT_LINE_HEIGHT * 1.2;
              row.cells.forEach((cell, cIdx) => {
                const cellWidth = colWidths[cIdx];
                if (cell) {
                  let fullWidth = cellWidth;
                  if (cell.colSpan > 1) {
                    for (let k = 1; k < cell.colSpan; k++) {
                      fullWidth += colWidths[cIdx + k] || 0;
                    }
                  }
                  let fullHeight = rowHeight;
                  if (cell.rowSpan > 1) {
                    fullHeight = 0;
                    for (let rs = 0; rs < cell.rowSpan; rs++) {
                      if (rows[rIdx + rs]) {
                        fullHeight += rows[rIdx + rs].maxHeight || CURRENT_LINE_HEIGHT * 1.2;
                      }
                    }
                  }

                  ctx.beginPath();
                  ctx.strokeStyle = "#444";
                  ctx.lineWidth = 1.5;
                  ctx.rect(tableX, tableY, fullWidth, fullHeight);
                  ctx.stroke();

                  ctx.font = `${cell.isBold ? 'bold' : 'normal'} ${CURRENT_FONT_SIZE}px ${CURRENT_FONT.family}`;
                  ctx.fillStyle = cell.color;

                  const words = cell.text.split(' ');
                  let textX = tableX + (10 * SCALE);
                  let textY = tableY + (CURRENT_LINE_HEIGHT * 0.78);

                  let totalTextWidth = 0;
                  for (const word of words) {
                    totalTextWidth += ctx.measureText(word).width + (spacingFactor * SCALE) + ctx.measureText(' ').width;
                  }
                  if (cell.align === 'center') textX = tableX + (fullWidth / 2) - (totalTextWidth / 2);
                  if (cell.align === 'right') textX = tableX + fullWidth - totalTextWidth - (10 * SCALE);

                  let currentX = textX;
                  for (const word of words) {
                    const wordWidth = ctx.measureText(word).width + (spacingFactor * SCALE);
                    if (currentX + wordWidth > tableX + fullWidth - (10 * SCALE) && words.indexOf(word) > 0) {
                      currentX = textX;
                      textY += CURRENT_LINE_HEIGHT;
                    }

                    for (const char of word) {
                      const charWidth = ctx.measureText(char).width;
                      const isGreekGlyph = /[\u0370-\u03FF\u1F00-\u1FFF\u2070-\u209F\u2190-\u22FF]/u.test(char);
                      const glyphHumanize = humanizeFactor * (isGreekGlyph ? 1.35 : 1);
                      const sizeVar = 1 + (rng() - 0.5) * (glyphHumanize * 0.08);
                      const rY = (rng() - 0.5) * (skewFactor * SCALE * (isGreekGlyph ? 1.9 : 1.5));
                      const rRot = (rng() - 0.5) * (skewFactor * (isGreekGlyph ? 0.4 : 0.15) * (Math.PI / 180));
                      const xVar = (rng() - 0.5) * (glyphHumanize * (isGreekGlyph ? 0.9 : 0.5));

                      ctx.save();
                      ctx.translate(currentX + xVar, textY + rY);
                      ctx.scale(sizeVar, sizeVar);
                      ctx.rotate(rRot);
                      ctx.fillText(char, 0, 0);
                      ctx.restore();

                      currentX += charWidth + (spacingFactor * SCALE);
                    }
                    currentX += ctx.measureText(' ').width;
                  }
                }
                tableX += cellWidth;
              });
              tableY += rowHeight;
            });
            if (tableFloat === 'none') maxLineHeight = (tableY - cursorY) + (18 * SCALE);
          } else if (seg.type === 'text' && seg.text) {
            ctx.font = `${seg.isBold ? 'bold' : 'normal'} ${CURRENT_FONT_SIZE}px ${CURRENT_FONT.family}`;
            ctx.fillStyle = seg.color || '#000';

            for (let i = 0; i < seg.text.length; i++) {
              const char = seg.text[i];
              const charWidth = ctx.measureText(char).width;

              const isGreekGlyph = /[\u0370-\u03FF\u1F00-\u1FFF\u2070-\u209F\u2190-\u22FF]/u.test(char);
              const glyphHumanize = humanizeFactor * (isGreekGlyph ? 1.35 : 1);
              const sizeVar = 1 + (rng() - 0.5) * (glyphHumanize * 0.1);
              const rY = (rng() - 0.5) * (skewFactor * SCALE * (isGreekGlyph ? 1.9 : 1.5));
              const rRot = (rng() - 0.5) * (skewFactor * (isGreekGlyph ? 0.4 : 0.25) * (Math.PI / 180));
              const xVar = (rng() - 0.5) * (glyphHumanize * (isGreekGlyph ? 1.1 : 0.8));
              const yVar = (rng() - 0.5) * (glyphHumanize * (isGreekGlyph ? 0.8 : 0.5));

              ctx.save();
              if (isGreekGlyph) {
                ctx.font = `${seg.isBold ? 'bold' : 'normal'} ${CURRENT_FONT_SIZE * 1.02}px 'Kalam', 'Patrick Hand', 'Architects Daughter', ${CURRENT_FONT.family}`;
              }
              ctx.translate(cursorX + charWidth / 2 + xVar, cursorY + rY + yVar);
              ctx.scale(sizeVar, sizeVar);
              ctx.rotate(rRot);
              ctx.fillText(char, -charWidth / 2, 0);
              ctx.restore();

              if (seg.isUnderline) {
                ctx.beginPath();
                ctx.strokeStyle = seg.color || '#000';
                ctx.lineWidth = 1.5;
                const underlineY = cursorY + 5 + (rng() * 2);
                ctx.moveTo(cursorX, underlineY);
                ctx.lineTo(cursorX + charWidth, underlineY);
                ctx.stroke();
              }

              cursorX += charWidth + (spacingFactor * SCALE);
            }
          }
        });

        cursorY += maxLineHeight;
      });

      const pageDrawings = drawings[index] || [];
      if (pageDrawings.length > 0) {
        pageDrawings.forEach(stroke => renderSmoothStroke(ctx, stroke));
      }

      if (scanEffect) {
        const grad = ctx.createLinearGradient(0, 0, 100 * SCALE, 0);
        grad.addColorStop(0, "rgba(0,0,0,0.1)");
        grad.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 100 * SCALE, CANVAS_HEIGHT);
      }
    });
  }, [pages, skewFactor, lineOpacity, scanEffect, baseFontSize, paperType, activeFontIndex, spacingFactor, drawings, humanizeFactor, CURRENT_FONT_SIZE, CURRENT_FONT, CURRENT_LINE_HEIGHT, AVAILABLE_WIDTH, renderSmoothStroke]);

  // ==========================================================================
  // SAVE/LOAD PROJECT
  // ==========================================================================
  const saveProject = useCallback(() => {
    const project: ProjectFile = {
      version: '19.0',
      htmlContent: editorRef.current?.innerHTML || '',
      drawings: drawings,
      settings: {
        skew: skewFactor,
        lineOpacity,
        scanEffect,
        fontSize: baseFontSize,
        paperType,
        activeFontIndex,
        spacing: spacingFactor,
        humanize: humanizeFactor
      }
    };
    const blob = new Blob([JSON.stringify(project)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'assignment.lazy';
    a.click();
    showToast("Project saved!", "success");
  }, [skewFactor, lineOpacity, scanEffect, baseFontSize, paperType, activeFontIndex, spacingFactor, drawings, humanizeFactor, showToast]);

  const loadProject = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const project = JSON.parse(event.target?.result as string) as ProjectFile;
        if (editorRef.current) {
          editorRef.current.innerHTML = DOMPurify.sanitize(project.htmlContent);
        }
        setSkewFactor(project.settings.skew);
        setLineOpacity(project.settings.lineOpacity);
        setScanEffect(project.settings.scanEffect);
        setBaseFontSize(project.settings.fontSize || 18);
        setPaperType(project.settings.paperType || 'lined');
        setActiveFontIndex(project.settings.activeFontIndex || 0);
        setSpacingFactor(project.settings.spacing || 0);
        setHumanizeFactor(project.settings.humanize ?? project.settings.pressure ?? 3);
        
        if (project.drawings) setDrawings(project.drawings);
        triggerParse(true);
        showToast("Loaded successfully!", "success");
      } catch {
        showToast("Invalid project file.", "error");
      }
    };
    reader.readAsText(file);
  }, [triggerParse, showToast]);

  // ==========================================================================
  // PDF EXPORT
  // ==========================================================================
  const processScanEffect = (originalCanvas: HTMLCanvasElement): string => {
    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = originalCanvas.width;
    tempCanvas.height = originalCanvas.height;
    const tCtx = tempCanvas.getContext('2d')!;
    tCtx.drawImage(originalCanvas, 0, 0);
    const imgData = tCtx.getImageData(0, 0, tempCanvas.width, tempCanvas.height);
    const data = imgData.data;

    for (let i = 0; i < data.length; i += 4) {
      const r = data[i], g = data[i + 1], b = data[i + 2];
      let gray = 0.299 * r + 0.587 * g + 0.114 * b;
      if (gray > 180) gray = 255;
      else gray = gray * 0.8;
      const noise = (Math.random() - 0.5) * 40;
      gray += noise;
      data[i] = data[i + 1] = data[i + 2] = gray;
    }
    tCtx.putImageData(imgData, 0, 0);
    return tempCanvas.toDataURL('image/jpeg', 0.6);
  };

  const downloadPDF = useCallback(() => {
    const doc = new jsPDF('p', 'pt', [A4_WIDTH, A4_HEIGHT]);
    showToast("Generating PDF...", "info");
    setTimeout(() => {
      pages.forEach((_, i) => {
        const canvas = canvasRefs.current[i];
        if (canvas) {
          if (i > 0) doc.addPage();
          let imgData;
          if (scanEffect) {
            imgData = processScanEffect(canvas);
            doc.addImage(imgData, 'JPEG', -5, 0, A4_WIDTH + 10, A4_HEIGHT, undefined, 'FAST', 0.5);
          } else {
            imgData = canvas.toDataURL('image/jpeg', 0.8);
            doc.addImage(imgData, 'JPEG', 0, 0, A4_WIDTH, A4_HEIGHT);
          }
        }
      });
      doc.save('assignment.pdf');
      showToast("PDF Downloaded!", "success");
    }, 100);
  }, [pages, scanEffect, showToast]);

  const getCurrentAnswersPdfBlob = useCallback(async (): Promise<Blob | null> => {
    if (pages.length === 0) return null;
    const doc = new jsPDF('p', 'pt', [A4_WIDTH, A4_HEIGHT]);
    let added = 0;
    pages.forEach((_, i) => {
      const canvas = canvasRefs.current[i];
      if (!canvas) return;
      if (added > 0) doc.addPage();
      if (scanEffect) {
        const imgData = processScanEffect(canvas);
        doc.addImage(imgData, 'JPEG', -5, 0, A4_WIDTH + 10, A4_HEIGHT, undefined, 'FAST', 0.5);
      } else {
        const imgData = canvas.toDataURL('image/jpeg', 0.8);
        doc.addImage(imgData, 'JPEG', 0, 0, A4_WIDTH, A4_HEIGHT);
      }
      added++;
    });
    if (added === 0) return null;
    return doc.output('blob');
  }, [pages, scanEffect]);

  const fitPreviewZoom = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const availableW = Math.max(220, el.clientWidth - 48);
    const ideal = Math.min(0.85, Math.max(0.24, availableW / CANVAS_WIDTH));
    setZoom(Math.round(ideal * 100) / 100);
  }, []);

  // ==========================================================================
  // INITIALIZATION
  // ==========================================================================
  useEffect(() => {
    if (isInitializedRef.current) return;
    isInitializedRef.current = true;

    // Keep local favicon from index.html

    setTimeout(() => {
      if (editorRef.current && editorRef.current.innerHTML.trim() === '') {
        try {
          const autosaved = localStorage.getItem(AUTOSAVE_KEY);
          editorRef.current.innerHTML = autosaved && autosaved.trim() ? DOMPurify.sanitize(autosaved) : DEFAULT_CONTENT;
        } catch {
          editorRef.current.innerHTML = DEFAULT_CONTENT;
        }
        triggerParse(true);
      }
    }, 100);
  }, [triggerParse]);

  // Mutation observer for editor changes
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;

    let debounceTimer: number;
    const observer = new MutationObserver(() => {
      clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(() => {
        if (triggerParseRef.current) triggerParseRef.current();
      }, 150);
    });

    observer.observe(editor, { childList: true, subtree: true, characterData: true });

    return () => {
      observer.disconnect();
      clearTimeout(debounceTimer);
    };
  }, []); 

  // Warn before accidental browser reload / close so work is never lost unexpectedly
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      const hasContent = (editorRef.current?.innerText || '').trim().length > 0;
      const hasDrawings = Object.values(drawings).some(arr => arr.length > 0);
      if (hasContent || hasDrawings) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [drawings]);

  // Auto-fit preview zoom when viewport changes
  useEffect(() => {
    const timer = window.setTimeout(() => fitPreviewZoom(), 120);
    const onResize = () => fitPreviewZoom();
    window.addEventListener('resize', onResize);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', onResize);
    };
  }, [fitPreviewZoom, appView, mobilePanel]);

  // ==========================================================================
  // STYLES
  // ==========================================================================
  const sliderStyle = `
    input[type=range] {
      -webkit-appearance: none;
      width: 100%;
      background: transparent;
    }
    input[type=range]::-webkit-slider-thumb {
      -webkit-appearance: none;
      height: 16px;
      width: 16px;
      border-radius: 50%;
      background: #3b82f6;
      border: 2px solid white;
      cursor: pointer;
      margin-top: -6px;
      box-shadow: 0 1px 3px rgba(0,0,0,0.3);
    }
    input[type=range]::-webkit-slider-runnable-track {
      width: 100%;
      height: 4px;
      cursor: pointer;
      background: #cbd5e1;
      border-radius: 2px;
    }
  `;

  // ==========================================================================
  // RENDER
  // ==========================================================================
  const isMergeVisible = appView === 'merge' || mobilePanel === 'merge';
  const showEditorPane = !isMergeVisible && (mobilePanel === 'write');
  const showPreviewPane = !isMergeVisible && (mobilePanel === 'preview');

  return (
    <div className={`h-[100dvh] w-full flex flex-col overflow-hidden font-sans transition-colors duration-200 ${isDarkMode ? 'bg-slate-950 text-slate-100' : 'bg-slate-100 text-slate-800'}`}>
      <style>{sliderStyle}</style>
      <style>
        {`@import url('https://fonts.googleapis.com/css2?family=Allura&family=Caveat:wght@400;700&family=Cedarville+Cursive&family=Dancing+Script:wght@400;700&family=Homemade+Apple&family=Indie+Flower&family=Just+Another+Hand&family=Shadows+Into+Light&display=swap');`}
      </style>

      {/* TOAST NOTIFICATIONS */}
      <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[300] flex flex-col gap-2 pointer-events-none px-4 w-full max-w-sm items-center">
        {toasts.map(toast => (
          <div key={toast.id} className={`pointer-events-auto px-4 py-2.5 rounded-xl shadow-xl text-white text-xs sm:text-sm font-medium flex items-center gap-2 ${toast.type === 'error' ? 'bg-red-600' : toast.type === 'success' ? 'bg-emerald-600' : 'bg-slate-800 border border-slate-700'}`}>
            {toast.type === 'success' && <span>✓</span>}
            {toast.type === 'error' && <span>✕</span>}
            <span>{toast.message}</span>
            <button onClick={() => removeToast(toast.id)} className="ml-1 opacity-60 hover:opacity-100"><X size={14} /></button>
          </div>
        ))}
      </div>

      {/* IMAGE MODAL */}
      {isImageModalOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[250] flex items-center justify-center p-4" onClick={() => setIsImageModalOpen(false)}>
          <div className={`rounded-2xl p-5 sm:p-6 max-w-md w-full shadow-2xl border ${isDarkMode ? 'bg-slate-800 border-slate-700 text-slate-100' : 'bg-white border-slate-200 text-slate-800'}`} onClick={e => e.stopPropagation()}>
            <h3 className="text-lg font-bold mb-1 flex items-center gap-2"><ImageIcon size={20} className="text-blue-500" /> Insert Image</h3>
            <p className={`text-xs sm:text-sm mb-4 ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>Select aspect ratio and text wrapping:</p>
            <div className="grid grid-cols-2 gap-2 mb-5">
              {ASPECT_RATIOS.map((ratio, idx) => (
                <button
                  key={idx}
                  onClick={() => setSelectedAspectRatio(ratio)}
                  className={`p-3 rounded-xl border text-left text-sm transition-all ${selectedAspectRatio.label === ratio.label
                    ? (isDarkMode ? 'border-blue-500 bg-blue-500/20 text-blue-300' : 'border-blue-500 bg-blue-50 text-blue-700')
                    : (isDarkMode ? 'border-slate-600 hover:bg-slate-700' : 'border-slate-200 hover:bg-slate-50')
                    }`}
                >
                  <div className="font-medium text-xs sm:text-sm">{ratio.label}</div>
                  <div className="text-[11px] opacity-60">{ratio.w}×{ratio.h}px</div>
                </button>
              ))}
            </div>
            <div className="mb-5">
              <label className={`block text-[11px] font-semibold uppercase tracking-wide mb-2 ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>Text wrapping</label>
              <div className="grid grid-cols-3 gap-2">
                {([['none', 'Above / below'], ['left', 'Wrap right'], ['right', 'Wrap left']] as const).map(([value, label]) => (
                  <button
                    key={value}
                    onClick={() => setImageFloat(value)}
                    className={`rounded-lg border px-2 py-2 text-xs font-medium transition-colors ${imageFloat === value
                      ? (isDarkMode ? 'border-blue-500 bg-blue-500/20 text-blue-300' : 'border-blue-500 bg-blue-50 text-blue-700')
                      : (isDarkMode ? 'border-slate-600 hover:bg-slate-700' : 'border-slate-200 hover:bg-slate-50')
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex gap-2">
              <button onClick={() => setIsImageModalOpen(false)} className={`flex-1 py-2.5 rounded-xl border text-sm font-medium ${isDarkMode ? 'border-slate-600 hover:bg-slate-700' : 'border-slate-200 hover:bg-slate-50'}`}>Cancel</button>
              <button onClick={insertImageWithRatio} className="flex-1 py-2.5 rounded-xl bg-blue-600 text-white hover:bg-blue-700 text-sm font-semibold">Insert</button>
            </div>
          </div>
        </div>
      )}

      {/* STICKY HEADER */}
      <header className={`shrink-0 z-50 px-3 sm:px-5 py-2.5 border-b backdrop-blur-md transition-colors ${isDarkMode ? 'bg-slate-900/95 border-slate-800' : 'bg-white/95 border-slate-200'} shadow-sm`}>
        <div className="max-w-[1440px] w-full mx-auto flex items-center justify-between gap-2">
          {/* Brand */}
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-blue-600 text-xl sm:text-2xl leading-none">✍</span>
            <h1 className="text-base sm:text-xl font-bold tracking-tight truncate">LazyScript</h1>
            <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full hidden sm:inline ${isDarkMode ? 'bg-indigo-500/20 text-indigo-300' : 'bg-indigo-50 text-indigo-700'}`}>IGNOU Edition</span>
            {isProcessing && <span className="text-xs text-blue-500 animate-pulse hidden md:inline">Updating...</span>}
          </div>

          {/* Desktop Mode Switcher */}
          <div className={`hidden lg:flex items-center p-1 rounded-xl border ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-slate-100 border-slate-200'}`}>
            <button
              type="button"
              onClick={() => { setAppView('studio'); setMobilePanel('write'); }}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${appView === 'studio' ? 'bg-blue-600 text-white shadow-sm' : (isDarkMode ? 'text-slate-300 hover:text-white' : 'text-slate-600 hover:text-slate-900')}`}
            >
              <PenLine size={14} /> Write &amp; Preview
            </button>
            <button
              type="button"
              onClick={() => { setAppView('merge'); setMobilePanel('merge'); }}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${appView === 'merge' ? 'bg-blue-600 text-white shadow-sm' : (isDarkMode ? 'text-slate-300 hover:text-white' : 'text-slate-600 hover:text-slate-900')}`}
            >
              <Layers size={14} /> Merge PDF (IGNOU)
            </button>
          </div>

          {/* Actions */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              onClick={() => setIsDarkMode(!isDarkMode)}
              className={`p-2 rounded-lg border transition-colors ${isDarkMode ? 'bg-slate-800 border-slate-700 text-amber-400 hover:bg-slate-700' : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'}`}
              title={isDarkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-label="Toggle dark mode"
            >
              {isDarkMode ? <Sun size={16} /> : <Moon size={16} />}
            </button>
            <button onClick={() => fileInputRef.current?.click()} className={`px-2.5 py-2 rounded-lg text-xs sm:text-sm font-medium flex items-center gap-1.5 border transition-colors ${isDarkMode ? 'bg-slate-800 hover:bg-slate-700 border-slate-700' : 'bg-white hover:bg-slate-50 border-slate-200'}`} title="Import .lazy project">
              <FileUp size={15} /> <span className="hidden sm:inline">Import</span>
            </button>
            <input type="file" ref={fileInputRef} onChange={loadProject} accept=".lazy,.json,.azm" className="hidden" />
            <input type="file" ref={imageInputRef} onChange={handleImageFileSelect} accept="image/*" className="hidden" />
            <button onClick={saveProject} className={`px-2.5 py-2 rounded-lg text-xs sm:text-sm font-medium flex items-center gap-1.5 border transition-colors ${isDarkMode ? 'bg-slate-800 hover:bg-slate-700 border-slate-700' : 'bg-white hover:bg-slate-50 border-slate-200'}`} title="Save .lazy project">
              <Save size={15} /> <span className="hidden sm:inline">Save</span>
            </button>
            <button onClick={downloadPDF} className="bg-blue-600 hover:bg-blue-700 text-white px-3 sm:px-4 py-2 rounded-lg shadow-sm text-xs sm:text-sm font-semibold flex gap-1.5 items-center transition-colors" title="Download Handwritten PDF">
              <Download size={15} /> <span className="hidden sm:inline">PDF</span>
            </button>
          </div>
        </div>
      </header>

      {/* MOBILE / TABLET MODE TABS */}
      <div className={`flex lg:hidden shrink-0 px-3 py-2 border-b ${isDarkMode ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
        <div className={`grid grid-cols-3 gap-1 w-full p-1 rounded-xl ${isDarkMode ? 'bg-slate-800' : 'bg-slate-100'}`}>
          <button
            type="button"
            onClick={() => { setAppView('studio'); setMobilePanel('write'); }}
            className={`py-1.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${!isMergeVisible && mobilePanel === 'write' ? 'bg-blue-600 text-white shadow-sm' : (isDarkMode ? 'text-slate-300' : 'text-slate-600')}`}
          >
            <PenLine size={13} /> Write
          </button>
          <button
            type="button"
            onClick={() => { setAppView('studio'); setMobilePanel('preview'); }}
            className={`py-1.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${!isMergeVisible && mobilePanel === 'preview' ? 'bg-blue-600 text-white shadow-sm' : (isDarkMode ? 'text-slate-300' : 'text-slate-600')}`}
          >
            <Eye size={13} /> Preview {pages.length > 0 ? `(${pages.length})` : ''}
          </button>
          <button
            type="button"
            onClick={() => { setAppView('merge'); setMobilePanel('merge'); }}
            className={`py-1.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${isMergeVisible ? 'bg-blue-600 text-white shadow-sm' : (isDarkMode ? 'text-slate-300' : 'text-slate-600')}`}
          >
            <Layers size={13} /> Merge PDF
          </button>
        </div>
      </div>

      {/* MAIN WORKSPACE */}
      <main className="flex-1 min-h-0 w-full relative overflow-hidden">
        {/* STUDIO VIEW (Keep mounted even when on Merge tab so canvas refs stay live!) */}
        <div className={`max-w-[1440px] w-full h-full mx-auto flex flex-col lg:flex-row gap-3 sm:gap-4 p-2.5 sm:p-4 ${isMergeVisible ? 'hidden' : 'flex'}`}>
          {/* EDITOR PANEL */}
          <div className={`w-full lg:w-1/2 h-full min-h-0 flex-col rounded-2xl shadow-sm border overflow-hidden transition-colors ${showEditorPane ? 'flex' : 'hidden lg:flex'} ${isDarkMode ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
            {/* Compact Toolbar */}
            <div className={`px-3 py-2.5 border-b shrink-0 flex flex-col gap-2 ${isDarkMode ? 'bg-slate-900 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
              {/* Row 1: Core Formatting */}
              <div className="flex flex-wrap gap-1.5 items-center justify-between">
                <div className="flex flex-wrap gap-1.5 items-center">
                  <div className={`flex rounded-lg overflow-hidden border ${isDarkMode ? 'border-slate-700' : 'border-slate-300'}`}>
                    {['#000000', '#000f55', '#cc0000', '#1a5c20'].map(c => (
                      <button key={c} onMouseDown={preventFocusLoss} onClick={() => applyFormat('foreColor', c)} className={`w-6 h-6 sm:w-7 sm:h-7 hover:opacity-80 transition-opacity ${inkColor === c ? 'ring-2 ring-inset ring-white/80' : ''}`} style={{ backgroundColor: c }} title="Ink Color" />
                    ))}
                  </div>
                  <button onMouseDown={preventFocusLoss} onClick={() => applyFormat('bold')} className={`p-1.5 rounded-lg border border-transparent hover:border-slate-400/30 ${isDarkMode ? 'text-slate-200 hover:bg-slate-800' : 'text-slate-700 hover:bg-slate-200/70'}`} title="Bold"><Bold size={16} /></button>
                  <button onMouseDown={preventFocusLoss} onClick={() => applyFormat('underline')} className={`p-1.5 rounded-lg border border-transparent hover:border-slate-400/30 ${isDarkMode ? 'text-slate-200 hover:bg-slate-800' : 'text-slate-700 hover:bg-slate-200/70'}`} title="Underline"><Underline size={16} /></button>
                  <button onMouseDown={preventFocusLoss} onClick={() => setIsDrawingMode(!isDrawingMode)} className={`p-1.5 rounded-lg transition-colors ${isDrawingMode ? 'bg-blue-600 text-white shadow-sm' : (isDarkMode ? 'bg-slate-800 text-blue-400 hover:bg-slate-700' : 'bg-blue-50 text-blue-600 hover:bg-blue-100')}`} title="Toggle Pen Mode"><PenTool size={15} /></button>
                  <button onMouseDown={preventFocusLoss} onClick={undoDrawing} className={`p-1.5 rounded-lg ${isDarkMode ? 'text-slate-300 hover:bg-slate-800' : 'text-slate-600 hover:bg-slate-200/70'}`} title="Undo Last Stroke"><Undo2 size={15} /></button>
                  <button onMouseDown={preventFocusLoss} onClick={copyAIPrompt} className={`px-2 py-1.5 rounded-lg flex gap-1 items-center font-semibold text-xs transition-colors ${isDarkMode ? 'bg-purple-950/70 text-purple-300 hover:bg-purple-900/70' : 'bg-purple-100 text-purple-700 hover:bg-purple-200'}`} title="Copy AI Prompt"><Bot size={14} /><span className="hidden sm:inline">Prompt</span></button>
                  <button onMouseDown={preventFocusLoss} onClick={pasteAIHtml} className={`px-2 py-1.5 rounded-lg flex gap-1 items-center font-semibold text-xs transition-colors ${isDarkMode ? 'bg-emerald-950/70 text-emerald-300 hover:bg-emerald-900/70' : 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200'}`} title="Paste AI HTML Code"><FilePlus size={14} /><span className="hidden sm:inline">Paste AI</span></button>
                </div>

                <div className="flex items-center gap-1.5">
                  {/* Case Menu */}
                  <div className="relative case-selector">
                    <button onMouseDown={preventFocusLoss} onClick={() => setIsCaseMenuOpen(!isCaseMenuOpen)} className={`flex items-center gap-1 px-2 py-1.5 rounded-lg border text-xs font-medium ${isDarkMode ? 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}>
                      <ArrowUpNarrowWide size={13} />
                      <ChevronDown size={11} className="opacity-60" />
                    </button>
                    {isCaseMenuOpen && (
                      <>
                        <div className="fixed inset-0 bg-black/40 z-[210] sm:hidden" onClick={() => setIsCaseMenuOpen(false)} />
                        <div className={`fixed left-4 right-4 bottom-6 sm:bottom-auto sm:left-auto sm:right-0 sm:absolute sm:top-full sm:mt-1.5 sm:w-36 border rounded-2xl sm:rounded-xl shadow-2xl z-[220] overflow-hidden py-1.5 sm:py-1 ${isDarkMode ? 'bg-slate-800 border-slate-700 text-slate-100' : 'bg-white border-slate-200 text-slate-800'}`}>
                          <div className={`sm:hidden px-4 py-2 text-xs font-semibold border-b flex items-center justify-between ${isDarkMode ? 'border-slate-700 text-slate-300' : 'border-slate-100 text-slate-600'}`}>
                            <span>Change Text Case</span>
                            <button type="button" onClick={() => setIsCaseMenuOpen(false)}><X size={14} /></button>
                          </div>
                          <button onMouseDown={preventFocusLoss} onClick={() => changeCase('upper')} className={`w-full text-left px-4 sm:px-3 py-2.5 sm:py-2 text-sm sm:text-xs flex items-center gap-2 ${isDarkMode ? 'hover:bg-slate-700' : 'hover:bg-blue-50'}`}><CaseUpper size={14} /> UPPER</button>
                          <button onMouseDown={preventFocusLoss} onClick={() => changeCase('lower')} className={`w-full text-left px-4 sm:px-3 py-2.5 sm:py-2 text-sm sm:text-xs flex items-center gap-2 ${isDarkMode ? 'hover:bg-slate-700' : 'hover:bg-blue-50'}`}><CaseLower size={14} /> lower</button>
                          <button onMouseDown={preventFocusLoss} onClick={() => changeCase('title')} className={`w-full text-left px-4 sm:px-3 py-2.5 sm:py-2 text-sm sm:text-xs flex items-center gap-2 ${isDarkMode ? 'hover:bg-slate-700' : 'hover:bg-blue-50'}`}><CaseSensitive size={14} /> Title</button>
                        </div>
                      </>
                    )}
                  </div>

                  {/* Font Menu */}
                  <div className="relative font-selector">
                    <button onMouseDown={preventFocusLoss} onClick={() => setIsFontMenuOpen(!isFontMenuOpen)} className={`flex items-center gap-1 px-2 py-1.5 rounded-lg border text-xs font-medium ${isDarkMode ? 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}>
                      <FontIcon size={13} />
                      <span className="max-w-[74px] truncate">{CURRENT_FONT.label}</span>
                      <ChevronDown size={11} className="opacity-60" />
                    </button>
                    {isFontMenuOpen && (
                      <>
                        <div className="fixed inset-0 bg-black/45 backdrop-blur-[1px] z-[210] sm:hidden" onClick={() => setIsFontMenuOpen(false)} />
                        <div className={`fixed left-3 right-3 bottom-4 max-h-[68vh] sm:bottom-auto sm:left-auto sm:right-0 sm:absolute sm:top-full sm:mt-1.5 sm:w-64 sm:max-h-80 overflow-y-auto border rounded-2xl sm:rounded-xl shadow-2xl z-[220] py-1.5 sm:py-1 ${isDarkMode ? 'bg-slate-800 border-slate-700 text-slate-100' : 'bg-white border-slate-200 text-slate-800'}`}>
                          <div className={`sm:hidden sticky top-0 z-10 px-4 py-2.5 text-xs font-bold uppercase tracking-wide border-b flex items-center justify-between ${isDarkMode ? 'bg-slate-800 border-slate-700 text-slate-300' : 'bg-white border-slate-100 text-slate-600'}`}>
                            <span>Handwriting Font</span>
                            <button type="button" onClick={() => setIsFontMenuOpen(false)} className="p-1 -mr-1 rounded-md"><X size={16} /></button>
                          </div>
                          {FONT_OPTIONS.map((f, idx) => (
                            <button
                              key={f.id}
                              onMouseDown={preventFocusLoss}
                              onClick={() => { setActiveFontIndex(idx); setIsFontMenuOpen(false); }}
                              className={`w-full text-left px-4 sm:px-3.5 py-2.5 sm:py-2 text-base sm:text-sm flex items-center justify-between gap-2 ${activeFontIndex === idx
                                ? (isDarkMode ? 'bg-blue-500/20 text-blue-300' : 'bg-blue-50 text-blue-600')
                                : (isDarkMode ? 'hover:bg-slate-700 text-slate-200' : 'hover:bg-slate-50 text-slate-700')
                              }`}
                            >
                              <span style={{ fontFamily: f.family }} className="truncate">{f.label}</span>
                              {activeFontIndex === idx && <div className="w-2 h-2 sm:w-1.5 sm:h-1.5 rounded-full bg-blue-500 shrink-0" />}
                            </button>
                          ))}
                        </div>
                      </>
                    )}
                  </div>

                  <button onMouseDown={preventFocusLoss} onClick={openImageModal} className={`p-1.5 rounded-lg border transition-colors ${isDarkMode ? 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`} title="Insert Image"><ImageIcon size={15} /></button>
                  <button onMouseDown={preventFocusLoss} onClick={deleteSelectedImage} className={`p-1.5 rounded-lg border text-red-500 transition-colors ${isDarkMode ? 'border-slate-700 bg-slate-800 hover:bg-red-950/60' : 'border-slate-200 bg-white hover:bg-red-50'} ${selectedImage ? 'ring-2 ring-red-400' : ''}`} title="Delete Selected Item"><Delete size={15} /></button>
                  <button onMouseDown={preventFocusLoss} onClick={clearEditor} className={`px-2 py-1.5 rounded-lg transition-all flex gap-1 items-center font-bold text-xs ${clearConfirmStage === 0 ? (isDarkMode ? 'bg-slate-800 text-slate-300 hover:bg-slate-700' : 'bg-slate-200/70 text-slate-600 hover:bg-slate-200') : clearConfirmStage === 1 ? 'bg-orange-100 text-orange-700' : 'bg-red-600 text-white'}`} title="Reset/New Page">
                    {clearConfirmStage === 0 ? <RefreshCw size={14} /> : clearConfirmStage === 1 ? 'New?' : 'Sure?'}
                  </button>
                </div>
              </div>

              {/* Row 2: Collapsible Tray Switcher */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onMouseDown={preventFocusLoss}
                    onClick={() => setToolbarTray(prev => prev === 'style' ? 'none' : 'style')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 border transition-colors ${toolbarTray === 'style'
                      ? (isDarkMode ? 'bg-blue-500/20 border-blue-500/60 text-blue-300' : 'bg-blue-50 border-blue-200 text-blue-700')
                      : (isDarkMode ? 'bg-slate-800 border-slate-700 text-slate-400 hover:text-slate-200' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50')
                    }`}
                  >
                    <SlidersHorizontal size={12} /> Paper &amp; Style
                  </button>
                  <button
                    type="button"
                    onMouseDown={preventFocusLoss}
                    onClick={() => setToolbarTray(prev => prev === 'table' ? 'none' : 'table')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 border transition-colors ${toolbarTray === 'table'
                      ? (isDarkMode ? 'bg-blue-500/20 border-blue-500/60 text-blue-300' : 'bg-blue-50 border-blue-200 text-blue-700')
                      : (isDarkMode ? 'bg-slate-800 border-slate-700 text-slate-400 hover:text-slate-200' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50')
                    }`}
                  >
                    <TableIcon size={12} /> Table Tools
                  </button>
                </div>
                <span className={`text-[11px] font-medium ${isDarkMode ? 'text-slate-500' : 'text-slate-400'}`}>
                  {pages.length} page{pages.length !== 1 ? 's' : ''}
                </span>
              </div>

              {/* Expandable Tray: Paper & Handwriting Settings */}
              {toolbarTray === 'style' && (
                <div className={`grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2.5 p-2.5 rounded-xl border ${isDarkMode ? 'bg-slate-800/60 border-slate-700' : 'bg-white border-slate-200'}`}>
                  <div>
                    <div className="flex justify-between text-[10px] font-semibold uppercase tracking-wide opacity-70 mb-1"><span>Messiness</span><span>{skewFactor}</span></div>
                    <input type="range" min="0" max="3" step="0.5" value={skewFactor} onChange={(e) => setSkewFactor(parseFloat(e.target.value))} />
                  </div>
                  <div>
                    <div className="flex justify-between text-[10px] font-semibold uppercase tracking-wide opacity-70 mb-1"><span>Font Size</span><span>{baseFontSize}px</span></div>
                    <input type="range" min="14" max="32" step="1" value={baseFontSize} onChange={(e) => setBaseFontSize(parseInt(e.target.value))} />
                  </div>
                  <div>
                    <div className="flex justify-between text-[10px] font-semibold uppercase tracking-wide opacity-70 mb-1"><span>Humanize</span><span>{humanizeFactor}</span></div>
                    <input type="range" min="0" max="5" step="0.5" value={humanizeFactor} onChange={(e) => setHumanizeFactor(parseFloat(e.target.value))} />
                  </div>
                  <div>
                    <div className="flex justify-between text-[10px] font-semibold uppercase tracking-wide opacity-70 mb-1"><span>Spacing</span><span>{spacingFactor}px</span></div>
                    <input type="range" min="-2" max="10" step="0.5" value={spacingFactor} onChange={(e) => setSpacingFactor(parseFloat(e.target.value))} />
                  </div>
                  <div>
                    <div className="flex justify-between text-[10px] font-semibold uppercase tracking-wide opacity-70 mb-1"><span>Lines</span><span>{Math.round(lineOpacity * 100)}%</span></div>
                    <input type="range" min="0" max="1" step="0.1" value={lineOpacity} onChange={(e) => setLineOpacity(parseFloat(e.target.value))} />
                  </div>
                  <div className="flex gap-1.5 items-end">
                    <button onMouseDown={preventFocusLoss} onClick={() => setPaperType(prev => prev === 'lined' ? 'grid' : prev === 'grid' ? 'blank' : 'lined')} className={`flex-1 py-1.5 px-2 rounded-lg text-[11px] font-medium border flex items-center justify-center gap-1 transition-colors ${isDarkMode ? 'border-slate-600 bg-slate-800 hover:bg-slate-700' : 'border-slate-300 bg-slate-50 hover:bg-slate-100'}`}>
                      {paperType === 'lined' ? <><AlignJustify size={12} /> Lined</> : paperType === 'grid' ? <><Grid3X3 size={12} /> Grid</> : <><Type size={12} /> Blank</>}
                    </button>
                    <button onMouseDown={preventFocusLoss} onClick={() => setScanEffect(!scanEffect)} className={`flex-1 py-1.5 px-2 rounded-lg text-[11px] font-medium border flex items-center justify-center gap-1 transition-colors ${scanEffect ? 'bg-blue-600 text-white border-blue-600' : (isDarkMode ? 'border-slate-600 bg-slate-800 hover:bg-slate-700' : 'border-slate-300 bg-slate-50 hover:bg-slate-100')}`}>
                      <ScanLine size={12} /> {scanEffect ? 'Scan' : 'Scan'}
                    </button>
                  </div>
                </div>
              )}

              {/* Expandable Tray: Table Tools */}
              {toolbarTray === 'table' && (
                <div className={`flex items-center gap-1.5 p-2 rounded-xl border flex-wrap ${isDarkMode ? 'bg-slate-800/60 border-slate-700' : 'bg-blue-50/60 border-blue-100'}`}>
                  <button onMouseDown={preventFocusLoss} onClick={insertTable} className={`p-1.5 rounded-lg text-xs font-medium flex items-center gap-1 ${isDarkMode ? 'hover:bg-slate-700 text-blue-300' : 'hover:bg-blue-100 text-blue-800'}`} title="New Table"><TableIcon size={14} /> New</button>
                  <div className={`w-px h-4 ${isDarkMode ? 'bg-slate-700' : 'bg-blue-200'}`} />
                  <button onMouseDown={preventFocusLoss} onClick={() => modifyTable('addRow')} className={`p-1.5 rounded-lg flex gap-0.5 text-xs items-center ${isDarkMode ? 'hover:bg-slate-700 text-blue-300' : 'hover:bg-blue-100 text-blue-800'}`} title="Add Row"><Rows size={14} /><Plus size={10} /></button>
                  <button onMouseDown={preventFocusLoss} onClick={() => modifyTable('delRow')} className={`p-1.5 rounded-lg flex gap-0.5 text-xs items-center text-red-500 ${isDarkMode ? 'hover:bg-red-950/60' : 'hover:bg-red-100'}`} title="Delete Row"><Rows size={14} /><Trash2 size={10} /></button>
                  <div className={`w-px h-4 ${isDarkMode ? 'bg-slate-700' : 'bg-blue-200'}`} />
                  <button onMouseDown={preventFocusLoss} onClick={() => modifyTable('addCol')} className={`p-1.5 rounded-lg flex gap-0.5 text-xs items-center ${isDarkMode ? 'hover:bg-slate-700 text-blue-300' : 'hover:bg-blue-100 text-blue-800'}`} title="Add Col"><Columns size={14} /><Plus size={10} /></button>
                  <button onMouseDown={preventFocusLoss} onClick={() => modifyTable('delCol')} className={`p-1.5 rounded-lg flex gap-0.5 text-xs items-center text-red-500 ${isDarkMode ? 'hover:bg-red-950/60' : 'hover:bg-red-100'}`} title="Delete Col"><Columns size={14} /><Trash2 size={10} /></button>
                  <div className={`w-px h-4 ${isDarkMode ? 'bg-slate-700' : 'bg-blue-200'}`} />
                  <button onMouseDown={preventFocusLoss} onClick={() => modifyTable('mergeRight')} className={`p-1.5 rounded-lg ${isDarkMode ? 'hover:bg-slate-700 text-purple-300' : 'hover:bg-purple-100 text-purple-800'}`} title="Merge Right"><ArrowRightFromLine size={14} /></button>
                  <button onMouseDown={preventFocusLoss} onClick={() => modifyTable('mergeDown')} className={`p-1.5 rounded-lg ${isDarkMode ? 'hover:bg-slate-700 text-purple-300' : 'hover:bg-purple-100 text-purple-800'}`} title="Merge Down"><ArrowDownFromLine size={14} /></button>
                  <div className={`w-px h-4 ${isDarkMode ? 'bg-slate-700' : 'bg-blue-200'}`} />
                  <button onMouseDown={preventFocusLoss} onClick={() => applyAlignment('left')} className={`p-1.5 rounded-lg ${isDarkMode ? 'hover:bg-slate-700 text-blue-300' : 'hover:bg-blue-100 text-blue-800'}`} title="Align Left"><AlignLeft size={14} /></button>
                  <button onMouseDown={preventFocusLoss} onClick={() => applyAlignment('center')} className={`p-1.5 rounded-lg ${isDarkMode ? 'hover:bg-slate-700 text-blue-300' : 'hover:bg-blue-100 text-blue-800'}`} title="Align Center"><AlignCenter size={14} /></button>
                  <button onMouseDown={preventFocusLoss} onClick={() => applyAlignment('right')} className={`p-1.5 rounded-lg ${isDarkMode ? 'hover:bg-slate-700 text-blue-300' : 'hover:bg-blue-100 text-blue-800'}`} title="Align Right"><AlignRight size={14} /></button>
                  <div className={`w-px h-4 ${isDarkMode ? 'bg-slate-700' : 'bg-blue-200'}`} />
                  <button onMouseDown={preventFocusLoss} onClick={() => setTableFloat('left')} className={`px-2 py-1 rounded-lg text-[11px] font-medium ${isDarkMode ? 'hover:bg-slate-700 text-blue-300' : 'hover:bg-blue-100 text-blue-800'}`} title="Float Left">Float L</button>
                  <button onMouseDown={preventFocusLoss} onClick={() => setTableFloat('right')} className={`px-2 py-1 rounded-lg text-[11px] font-medium ${isDarkMode ? 'hover:bg-slate-700 text-blue-300' : 'hover:bg-blue-100 text-blue-800'}`} title="Float Right">Float R</button>
                  <button onMouseDown={preventFocusLoss} onClick={() => setTableFloat('none')} className={`px-2 py-1 rounded-lg text-[11px] font-medium ${isDarkMode ? 'hover:bg-slate-700 text-blue-300' : 'hover:bg-blue-100 text-blue-800'}`} title="Inline">Inline</button>
                </div>
              )}
            </div>

            {/* EDITOR CANVAS */}
            <div className={`flex-1 min-h-0 overflow-y-auto relative ${isDarkMode ? 'bg-slate-950/60 text-slate-100' : 'bg-white text-slate-900'}`} onClick={handleEditorClick}>
              <div ref={editorRef} contentEditable className="min-h-full p-4 sm:p-6 outline-none font-sans text-base sm:text-lg leading-relaxed" />
            </div>
          </div>

          {/* PREVIEW PANEL */}
          <div ref={containerRef} className={`w-full lg:w-1/2 h-full min-h-0 overflow-y-auto overflow-x-auto rounded-2xl shadow-inner border flex-col items-center gap-4 p-3 sm:p-5 ${showPreviewPane ? 'flex' : 'hidden lg:flex'} ${isDarkMode ? 'bg-slate-900/60 border-slate-800' : 'bg-slate-200/80 border-slate-300'}`}>
            {/* Sticky Zoom Controls */}
            <div className={`flex items-center gap-2 shrink-0 sticky top-0 z-10 px-3 py-1.5 rounded-full border shadow-sm backdrop-blur-md ${isDarkMode ? 'bg-slate-900/90 border-slate-700 text-slate-200' : 'bg-white/90 border-slate-300 text-slate-700'}`}>
              <button onClick={() => setZoom(z => Math.max(0.2, Math.round((z - 0.08) * 100) / 100))} className={`p-1.5 rounded-full ${isDarkMode ? 'hover:bg-slate-800' : 'hover:bg-slate-100'}`} title="Zoom out"><ZoomOut size={16} /></button>
              <span className="text-xs font-semibold tabular-nums w-11 text-center">{Math.round(zoom * 100)}%</span>
              <button onClick={() => setZoom(z => Math.min(1.2, Math.round((z + 0.08) * 100) / 100))} className={`p-1.5 rounded-full ${isDarkMode ? 'hover:bg-slate-800' : 'hover:bg-slate-100'}`} title="Zoom in"><ZoomIn size={16} /></button>
              <div className={`w-px h-4 ${isDarkMode ? 'bg-slate-700' : 'bg-slate-300'}`} />
              <button onClick={fitPreviewZoom} className={`px-2 py-1 rounded-full text-[11px] font-semibold flex items-center gap-1 ${isDarkMode ? 'hover:bg-slate-800' : 'hover:bg-slate-100'}`} title="Fit to panel"><Maximize2 size={12} /> Fit</button>
            </div>

            {/* Canvas Pages */}
            <div className="flex flex-col items-center w-full pb-6">
              {pages.map((_, i) => (
                <div key={i} className="flex flex-col items-start mb-6 shrink-0">
                  <span className={`text-[11px] font-semibold mb-1 px-1 ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>Page {i + 1}</span>
                  <div
                    className="relative overflow-hidden rounded-sm shadow-xl"
                    style={{
                      width: CANVAS_WIDTH * zoom,
                      height: CANVAS_HEIGHT * zoom,
                    }}
                  >
                    <canvas
                      ref={el => { canvasRefs.current[i] = el; }}
                      width={CANVAS_WIDTH}
                      height={CANVAS_HEIGHT}
                      className={`bg-white origin-top-left ${isDrawingMode ? 'cursor-crosshair touch-none' : ''}`}
                      style={{ transform: `scale(${zoom})` }}
                      onPointerDown={(e) => startDrawing(i, e)}
                      onPointerMove={(e) => drawMove(i, e)}
                      onPointerUp={(e) => stopDrawing(i, e)}
                      onPointerLeave={(e) => stopDrawing(i, e)}
                    />
                  </div>
                </div>
              ))}
            </div>

            {pages.length === 0 && (
              <div className="text-center py-12 opacity-50">
                <Type size={44} className="mx-auto mb-3" />
                <p className="text-sm">Start typing in the editor to see your handwritten preview</p>
              </div>
            )}
          </div>
        </div>

        {/* MERGE PDF (IGNOU) VIEW */}
        {isMergeVisible && (
          <MergePdfPanel
            isDarkMode={isDarkMode}
            currentHandwrittenPageCount={pages.length}
            activeFontFamily={CURRENT_FONT.family}
            activeFontLabel={CURRENT_FONT.label}
            humanizeFactor={humanizeFactor}
            skewFactor={skewFactor}
            getCurrentAnswersPdf={getCurrentAnswersPdfBlob}
            showToast={showToast}
          />
        )}
      </main>
    </div>
  );
};

export default App;
