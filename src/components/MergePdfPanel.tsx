import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  FileText, Upload, ArrowUp, ArrowDown, Trash2, Plus, Download,
  CheckCircle2, AlertCircle, Sparkles, IdCard, BookOpen, PenLine,
  FilePlus2, Loader2, Eye, Layers, FileSignature
} from 'lucide-react';
import { CoverPageModal } from './CoverPageModal';
import {
  buildCenterFooterText,
  buildOutputFilename,
  getFilePageCount,
  mergeAndStampPDF,
  type FooterConfig,
  type FooterScope,
  type MergeAttachmentItem,
  type MergeSlotKind,
  type PageNumberFormat,
} from '../lib/pdfMerger';

interface MergePdfPanelProps {
  isDarkMode: boolean;
  currentHandwrittenPageCount: number;
  activeFontFamily: string;
  activeFontLabel: string;
  humanizeFactor: number;
  skewFactor: number;
  getCurrentAnswersPdf: () => Promise<Blob | null>;
  showToast: (message: string, type?: 'info' | 'error' | 'success') => void;
}

const STORAGE_KEY = 'lazyscript_ignou_footer_v1';

const DEFAULT_ITEMS: MergeAttachmentItem[] = [
  {
    id: 'slot-cover',
    kind: 'cover',
    label: '1. Cover Page',
    description: 'IGNOU assignment front cover (PDF or image)',
    enabled: true,
    files: [],
    filePageCounts: [],
  },
  {
    id: 'slot-id',
    kind: 'id_card',
    label: '2. ID Card',
    description: 'Student ID card copy (PDF or image)',
    enabled: true,
    files: [],
    filePageCounts: [],
  },
  {
    id: 'slot-qp',
    kind: 'question_paper',
    label: '3. Question Paper',
    description: 'Assignment question paper PDF or photos',
    enabled: true,
    files: [],
    filePageCounts: [],
  },
  {
    id: 'slot-answers',
    kind: 'answers',
    label: '4. Answers PDF',
    description: 'Use current LazyScript handwritten pages or upload a PDF',
    enabled: true,
    useCurrentAnswers: true,
    files: [],
    filePageCounts: [],
  },
];

const DEFAULT_FOOTER: FooterConfig = {
  enabled: true,
  enrollment: '',
  studentName: '',
  courseCode: '',
  customCenterText: '',
  scope: 'all',
  pageNumberFormat: 'number',
  startPageNumber: 1,
  fontSize: 11,
  bottomMargin: 18,
  colorHex: '#1e293b',
};

function getSlotIcon(kind: MergeSlotKind) {
  switch (kind) {
    case 'cover': return <BookOpen size={18} />;
    case 'id_card': return <IdCard size={18} />;
    case 'question_paper': return <FileText size={18} />;
    case 'answers': return <PenLine size={18} />;
    default: return <FilePlus2 size={18} />;
  }
}

export const MergePdfPanel: React.FC<MergePdfPanelProps> = ({
  isDarkMode,
  currentHandwrittenPageCount,
  activeFontFamily,
  activeFontLabel,
  humanizeFactor,
  skewFactor,
  getCurrentAnswersPdf,
  showToast,
}) => {
  const [items, setItems] = useState<MergeAttachmentItem[]>(DEFAULT_ITEMS);
  const [footer, setFooter] = useState<FooterConfig>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        return { ...DEFAULT_FOOTER, ...JSON.parse(saved) };
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_FOOTER;
  });
  const [isMerging, setIsMerging] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [isCoverModalOpen, setIsCoverModalOpen] = useState(false);
  const fileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        enrollment: footer.enrollment,
        studentName: footer.studentName,
        courseCode: footer.courseCode,
        scope: footer.scope,
        pageNumberFormat: footer.pageNumberFormat,
        fontSize: footer.fontSize,
        bottomMargin: footer.bottomMargin,
        colorHex: footer.colorHex,
      }));
    } catch {
      // ignore storage errors
    }
  }, [footer]);

  const outputFilename = useMemo(
    () => buildOutputFilename(footer.enrollment, footer.courseCode),
    [footer.enrollment, footer.courseCode]
  );

  const previewCenterText = useMemo(
    () => buildCenterFooterText(footer.enrollment, footer.studentName, footer.customCenterText) || '2300123456 - Your Name',
    [footer.enrollment, footer.studentName, footer.customCenterText]
  );

  const totalPagesEstimate = useMemo(() => {
    return items.reduce((sum, item) => {
      if (!item.enabled) return sum;
      if (item.kind === 'answers' && item.useCurrentAnswers) {
        return sum + currentHandwrittenPageCount;
      }
      return sum + item.filePageCounts.reduce((a, b) => a + b, 0);
    }, 0);
  }, [items, currentHandwrittenPageCount]);

  const enabledReadyCount = useMemo(() => {
    return items.filter(item => {
      if (!item.enabled) return false;
      if (item.kind === 'answers' && item.useCurrentAnswers) return currentHandwrittenPageCount > 0;
      return item.files.length > 0;
    }).length;
  }, [items, currentHandwrittenPageCount]);

  const previewRightText = useMemo(() => {
    const start = footer.startPageNumber || 1;
    const total = Math.max(start, start + Math.max(1, totalPagesEstimate) - 1);
    if (footer.pageNumberFormat === 'page_n') return `Page ${start}`;
    if (footer.pageNumberFormat === 'n_of_total') return `${start} / ${total}`;
    return `${start}`;
  }, [footer.pageNumberFormat, footer.startPageNumber, totalPagesEstimate]);

  const handleFilesSelected = async (itemId: string, fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;
    setErrorMsg(null);

    const validFiles: File[] = [];
    const counts: number[] = [];

    for (const file of incoming) {
      try {
        const count = await getFilePageCount(file);
        validFiles.push(file);
        counts.push(count);
      } catch (err) {
        const msg = err instanceof Error ? err.message : `Could not read ${file.name}`;
        showToast(msg, 'error');
        setErrorMsg(msg);
      }
    }

    if (validFiles.length === 0) return;

    setItems(prev => prev.map(item => {
      if (item.id !== itemId) return item;
      const shouldAppend = item.kind === 'question_paper' || item.kind === 'extra' || item.kind === 'answers';
      return {
        ...item,
        enabled: true,
        useCurrentAnswers: item.kind === 'answers' ? false : item.useCurrentAnswers,
        files: shouldAppend ? [...item.files, ...validFiles] : validFiles,
        filePageCounts: shouldAppend ? [...item.filePageCounts, ...counts] : counts,
      };
    }));
    showToast(`Attached ${validFiles.length} file${validFiles.length > 1 ? 's' : ''}`, 'success');
  };

  const removeSingleFile = (itemId: string, fileIdx: number) => {
    setItems(prev => prev.map(item => {
      if (item.id !== itemId) return item;
      return {
        ...item,
        files: item.files.filter((_, i) => i !== fileIdx),
        filePageCounts: item.filePageCounts.filter((_, i) => i !== fileIdx),
      };
    }));
  };

  const moveItem = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= items.length) return;
    setItems(prev => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const toggleItemEnabled = (itemId: string) => {
    setItems(prev => prev.map(item => item.id === itemId ? { ...item, enabled: !item.enabled } : item));
  };

  const addExtraSlot = () => {
    const extraCount = items.filter(i => i.kind === 'extra').length + 1;
    setItems(prev => [
      ...prev,
      {
        id: `slot-extra-${Date.now()}`,
        kind: 'extra',
        label: `Extra Section ${extraCount}`,
        description: 'Additional PDF or image pages (e.g., annexure)',
        enabled: true,
        files: [],
        filePageCounts: [],
      },
    ]);
  };

  const removeExtraSlot = (itemId: string) => {
    setItems(prev => prev.filter(item => item.id !== itemId));
  };

  const handleMergeAndDownload = async () => {
    setErrorMsg(null);
    if (totalPagesEstimate === 0) {
      const msg = 'Add at least one PDF/image or enable your handwritten Answers pages first.';
      setErrorMsg(msg);
      showToast(msg, 'error');
      return;
    }

    setIsMerging(true);
    try {
      const mergedBytes = await mergeAndStampPDF({
        items,
        footer: { ...footer, fontFamily: activeFontFamily },
        getCurrentAnswersPdf,
      });

      const blob = new Blob([mergedBytes as unknown as BlobPart], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = outputFilename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);

      showToast(`Downloaded ${outputFilename}`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to merge PDFs. Please check your files.';
      setErrorMsg(msg);
      showToast(msg, 'error');
    } finally {
      setIsMerging(false);
    }
  };

  const cardSurface = isDarkMode
    ? 'bg-slate-800 border-slate-700 text-slate-100'
    : 'bg-white border-slate-200 text-slate-800';
  const mutedText = isDarkMode ? 'text-slate-400' : 'text-slate-500';
  const inputClass = isDarkMode
    ? 'bg-slate-900 border-slate-600 text-slate-100 placeholder-slate-500 focus:border-blue-500'
    : 'bg-slate-50 border-slate-300 text-slate-900 placeholder-slate-400 focus:border-blue-500';

  return (
    <div className="w-full h-full overflow-y-auto px-3 sm:px-5 lg:px-6 py-4 sm:py-6">
      <div className="max-w-7xl mx-auto">
        {/* Section Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
          <div>
            <h2 className="text-lg sm:text-xl font-bold flex items-center gap-2">
              <Layers className="text-blue-600" size={22} />
              <span>IGNOU Assignment PDF Merger</span>
            </h2>
            <p className={`text-xs sm:text-sm mt-0.5 ${mutedText}`}>
              Combine Cover Page, ID Card, Question Paper &amp; Answers PDF with enrollment footers and auto-named export.
            </p>
          </div>
          <div className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium border self-start sm:self-auto ${isDarkMode ? 'bg-slate-800 border-slate-700 text-slate-200' : 'bg-blue-50 border-blue-200 text-blue-800'}`}>
            <CheckCircle2 size={14} className="text-blue-500" />
            <span>{enabledReadyCount} ready &middot; {totalPagesEstimate} page{totalPagesEstimate !== 1 ? 's' : ''}</span>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* LEFT: Ordered Merge Slots */}
          <div className="lg:col-span-7 flex flex-col gap-3">
            {items.map((item, idx) => {
              const slotPageCount =
                item.kind === 'answers' && item.useCurrentAnswers
                  ? currentHandwrittenPageCount
                  : item.filePageCounts.reduce((a, b) => a + b, 0);
              const isDragActive = dragOverId === item.id;

              return (
                <div
                  key={item.id}
                  onDragOver={e => { e.preventDefault(); setDragOverId(item.id); }}
                  onDragLeave={() => setDragOverId(null)}
                  onDrop={e => {
                    e.preventDefault();
                    setDragOverId(null);
                    if (e.dataTransfer.files?.length) {
                      void handleFilesSelected(item.id, e.dataTransfer.files);
                    }
                  }}
                  className={`rounded-xl border p-3.5 sm:p-4 transition-all shadow-sm ${cardSurface} ${
                    !item.enabled ? 'opacity-60' : ''
                  } ${isDragActive ? 'ring-2 ring-blue-500 border-blue-500' : ''}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        checked={item.enabled}
                        onChange={() => toggleItemEnabled(item.id)}
                        className="mt-1 h-4 w-4 accent-blue-600 rounded shrink-0 cursor-pointer"
                        aria-label={`Include ${item.label}`}
                      />
                      <div className={`p-2 rounded-lg shrink-0 ${isDarkMode ? 'bg-slate-700 text-blue-400' : 'bg-blue-50 text-blue-600'}`}>
                        {getSlotIcon(item.kind)}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="font-semibold text-sm sm:text-base truncate">{item.label}</h3>
                          {slotPageCount > 0 && item.enabled && (
                            <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${isDarkMode ? 'bg-emerald-900/60 text-emerald-300' : 'bg-emerald-50 text-emerald-700 border border-emerald-200'}`}>
                              {slotPageCount} pg{slotPageCount !== 1 ? 's' : ''}
                            </span>
                          )}
                        </div>
                        <p className={`text-xs ${mutedText}`}>{item.description}</p>
                      </div>
                    </div>

                    {/* Reorder & Remove Controls */}
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => moveItem(idx, -1)}
                        disabled={idx === 0}
                        className={`p-1.5 rounded-md border transition-colors disabled:opacity-30 ${isDarkMode ? 'border-slate-600 hover:bg-slate-700' : 'border-slate-200 hover:bg-slate-100'}`}
                        title="Move up"
                      >
                        <ArrowUp size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveItem(idx, 1)}
                        disabled={idx === items.length - 1}
                        className={`p-1.5 rounded-md border transition-colors disabled:opacity-30 ${isDarkMode ? 'border-slate-600 hover:bg-slate-700' : 'border-slate-200 hover:bg-slate-100'}`}
                        title="Move down"
                      >
                        <ArrowDown size={14} />
                      </button>
                      {item.kind === 'extra' && (
                        <button
                          type="button"
                          onClick={() => removeExtraSlot(item.id)}
                          className={`p-1.5 rounded-md border transition-colors text-red-500 ${isDarkMode ? 'border-slate-600 hover:bg-red-950/60' : 'border-slate-200 hover:bg-red-50'}`}
                          title="Remove section"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Answers Source Toggle */}
                  {item.kind === 'answers' && (
                    <div className={`mt-3 grid grid-cols-2 gap-1.5 p-1 rounded-lg ${isDarkMode ? 'bg-slate-900' : 'bg-slate-100'}`}>
                      <button
                        type="button"
                        onClick={() => setItems(prev => prev.map(it => it.id === item.id ? { ...it, useCurrentAnswers: true } : it))}
                        className={`py-1.5 px-2 rounded-md text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
                          item.useCurrentAnswers
                            ? 'bg-blue-600 text-white shadow-sm'
                            : (isDarkMode ? 'text-slate-300 hover:text-white' : 'text-slate-600 hover:text-slate-900')
                        }`}
                      >
                        <Sparkles size={13} />
                        <span>Live Editor ({currentHandwrittenPageCount} pg{currentHandwrittenPageCount !== 1 ? 's' : ''})</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setItems(prev => prev.map(it => it.id === item.id ? { ...it, useCurrentAnswers: false } : it))}
                        className={`py-1.5 px-2 rounded-md text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
                          !item.useCurrentAnswers
                            ? 'bg-blue-600 text-white shadow-sm'
                            : (isDarkMode ? 'text-slate-300 hover:text-white' : 'text-slate-600 hover:text-slate-900')
                        }`}
                      >
                        <Upload size={13} />
                        <span>Upload PDF / Images</span>
                      </button>
                    </div>
                  )}

                  {/* File Upload Area */}
                  {!(item.kind === 'answers' && item.useCurrentAnswers) && (
                    <div className="mt-3">
                      <input
                        ref={el => { fileInputRefs.current[item.id] = el; }}
                        type="file"
                        accept=".pdf,image/*"
                        multiple={item.kind === 'question_paper' || item.kind === 'extra' || item.kind === 'answers'}
                        className="hidden"
                        onChange={e => {
                          if (e.target.files?.length) {
                            void handleFilesSelected(item.id, e.target.files);
                          }
                          e.target.value = '';
                        }}
                      />

                      {item.files.length > 0 && (
                        <div className="flex flex-col gap-1.5 mb-2.5">
                          {item.files.map((file, fileIdx) => (
                            <div
                              key={`${file.name}-${fileIdx}`}
                              className={`flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg text-xs border ${isDarkMode ? 'bg-slate-900/70 border-slate-700' : 'bg-slate-50 border-slate-200'}`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <FileText size={13} className="text-blue-500 shrink-0" />
                                <span className="truncate font-medium">{file.name}</span>
                                <span className={`shrink-0 ${mutedText}`}>
                                  ({item.filePageCounts[fileIdx] || 1} pg{(item.filePageCounts[fileIdx] || 1) !== 1 ? 's' : ''})
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => removeSingleFile(item.id, fileIdx)}
                                className="text-red-500 hover:text-red-600 p-0.5 shrink-0"
                                title="Remove file"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="flex gap-2">
                        {item.kind === 'cover' && (
                          <button
                            type="button"
                            onClick={() => setIsCoverModalOpen(true)}
                            className="flex-1 py-2.5 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors shadow-sm"
                          >
                            <FileSignature size={14} />
                            <span>{item.files.length > 0 ? 'Fill / Sign Cover' : 'Fill & Sign Cover'}</span>
                          </button>
                        )}
                      <button
                        type="button"
                        onClick={() => fileInputRefs.current[item.id]?.click()}
                        className={`${item.kind === 'cover' ? 'flex-1' : 'w-full'} py-2.5 px-3 rounded-lg border border-dashed text-xs font-medium flex items-center justify-center gap-2 transition-colors ${
                          isDarkMode
                            ? 'border-slate-600 hover:border-blue-500 hover:bg-slate-700/40 text-slate-300'
                            : 'border-slate-300 hover:border-blue-500 hover:bg-blue-50/50 text-slate-600'
                        }`}
                      >
                        <Upload size={14} />
                        <span>
                          {item.files.length > 0
                            ? (item.kind === 'question_paper' || item.kind === 'extra' || item.kind === 'answers' ? 'Add more PDF / images' : 'Replace file')
                            : (item.kind === 'cover' ? 'Upload PDF / Image' : 'Drop PDF/Image here or click to browse')}
                        </span>
                      </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            <button
              type="button"
              onClick={addExtraSlot}
              className={`w-full py-2.5 rounded-xl border border-dashed text-xs sm:text-sm font-medium flex items-center justify-center gap-2 transition-colors ${
                isDarkMode
                  ? 'border-slate-700 hover:border-blue-500 text-slate-300 hover:bg-slate-800/60'
                  : 'border-slate-300 hover:border-blue-500 text-slate-600 hover:bg-white'
              }`}
            >
              <Plus size={16} />
              <span>Add Extra Section (PDF / Image)</span>
            </button>
          </div>

          {/* RIGHT: IGNOU Details, Footer Stamping & Export */}
          <div className="lg:col-span-5 flex flex-col gap-4 lg:sticky lg:top-4">
            {/* Student & File Naming Card */}
            <div className={`rounded-xl border p-4 shadow-sm ${cardSurface}`}>
              <h3 className="font-semibold text-sm sm:text-base mb-3">Student &amp; File Naming</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={`block text-[11px] font-semibold uppercase tracking-wide mb-1 ${mutedText}`}>
                    Enrollment Number
                  </label>
                  <input
                    type="text"
                    value={footer.enrollment}
                    onChange={e => setFooter(prev => ({ ...prev, enrollment: e.target.value }))}
                    placeholder="e.g. 2300123456"
                    className={`w-full px-3 py-2 rounded-lg border text-sm outline-none transition-colors ${inputClass}`}
                  />
                </div>
                <div>
                  <label className={`block text-[11px] font-semibold uppercase tracking-wide mb-1 ${mutedText}`}>
                    Course Code
                  </label>
                  <input
                    type="text"
                    value={footer.courseCode}
                    onChange={e => setFooter(prev => ({ ...prev, courseCode: e.target.value }))}
                    placeholder="e.g. BCS011"
                    className={`w-full px-3 py-2 rounded-lg border text-sm outline-none transition-colors ${inputClass}`}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className={`block text-[11px] font-semibold uppercase tracking-wide mb-1 ${mutedText}`}>
                    Student Name
                  </label>
                  <input
                    type="text"
                    value={footer.studentName}
                    onChange={e => setFooter(prev => ({ ...prev, studentName: e.target.value }))}
                    placeholder="e.g. Vaibhav Kasaudhan"
                    className={`w-full px-3 py-2 rounded-lg border text-sm outline-none transition-colors ${inputClass}`}
                  />
                </div>
              </div>

              <div className={`mt-3 px-3 py-2 rounded-lg border text-xs flex items-center justify-between gap-2 ${isDarkMode ? 'bg-slate-900 border-slate-700' : 'bg-slate-50 border-slate-200'}`}>
                <span className={mutedText}>Output filename</span>
                <code className="font-mono font-semibold text-blue-500 truncate">{outputFilename}</code>
              </div>
            </div>

            {/* Footer Stamping Card */}
            <div className={`rounded-xl border p-4 shadow-sm ${cardSurface}`}>
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-semibold text-sm sm:text-base">Page Footer Stamping</h3>
                <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-medium">
                  <input
                    type="checkbox"
                    checked={footer.enabled}
                    onChange={e => setFooter(prev => ({ ...prev, enabled: e.target.checked }))}
                    className="h-4 w-4 accent-blue-600 rounded"
                  />
                  <span>{footer.enabled ? 'Enabled' : 'Off'}</span>
                </label>
              </div>

              {footer.enabled && (
                <div className="space-y-3">
                  <div>
                    <label className={`block text-[11px] font-semibold uppercase tracking-wide mb-1 ${mutedText}`}>
                      Center Footer Override (optional)
                    </label>
                    <input
                      type="text"
                      value={footer.customCenterText || ''}
                      onChange={e => setFooter(prev => ({ ...prev, customCenterText: e.target.value }))}
                      placeholder={footer.enrollment || footer.studentName ? previewCenterText : 'Leave empty to use Enrollment - Name'}
                      className={`w-full px-3 py-2 rounded-lg border text-sm outline-none transition-colors ${inputClass}`}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className={`block text-[11px] font-semibold uppercase tracking-wide mb-1 ${mutedText}`}>
                        Apply Footers To
                      </label>
                      <select
                        value={footer.scope}
                        onChange={e => setFooter(prev => ({ ...prev, scope: e.target.value as FooterScope }))}
                        className={`w-full px-2.5 py-2 rounded-lg border text-xs sm:text-sm outline-none ${inputClass}`}
                      >
                        <option value="all">All Pages</option>
                        <option value="skip_front">Skip Cover &amp; ID</option>
                        <option value="answers_only">Answers PDF Only</option>
                      </select>
                    </div>
                    <div>
                      <label className={`block text-[11px] font-semibold uppercase tracking-wide mb-1 ${mutedText}`}>
                        Page Number Style
                      </label>
                      <select
                        value={footer.pageNumberFormat}
                        onChange={e => setFooter(prev => ({ ...prev, pageNumberFormat: e.target.value as PageNumberFormat }))}
                        className={`w-full px-2.5 py-2 rounded-lg border text-xs sm:text-sm outline-none ${inputClass}`}
                      >
                        <option value="number">1, 2, 3</option>
                        <option value="page_n">Page 1, Page 2</option>
                        <option value="n_of_total">1 / N</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 items-end">
                    <div>
                      <label className={`block text-[11px] font-semibold uppercase tracking-wide mb-1 ${mutedText}`}>
                        Start Page #
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={footer.startPageNumber}
                        onChange={e => setFooter(prev => ({ ...prev, startPageNumber: Math.max(1, parseInt(e.target.value || '1', 10)) }))}
                        className={`w-full px-3 py-1.5 rounded-lg border text-sm outline-none ${inputClass}`}
                      />
                    </div>
                    <div>
                      <label className={`block text-[11px] font-semibold uppercase tracking-wide mb-1 ${mutedText}`}>
                        Footer Color
                      </label>
                      <div className="flex gap-2">
                        {[
                          { hex: '#1e293b', label: 'Slate' },
                          { hex: '#000000', label: 'Black' },
                          { hex: '#000f55', label: 'Blue' },
                        ].map(c => (
                          <button
                            key={c.hex}
                            type="button"
                            onClick={() => setFooter(prev => ({ ...prev, colorHex: c.hex }))}
                            className={`h-8 flex-1 rounded-md border text-[11px] font-medium transition-all ${
                              footer.colorHex === c.hex ? 'ring-2 ring-blue-500 border-blue-500' : 'border-slate-300 dark:border-slate-600'
                            }`}
                            style={{ backgroundColor: c.hex, color: '#fff' }}
                            title={c.label}
                          >
                            {c.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 pt-1">
                    <div>
                      <div className={`flex justify-between text-[11px] font-semibold uppercase tracking-wide mb-1 ${mutedText}`}>
                        <span>Font Size</span>
                        <span>{footer.fontSize}pt</span>
                      </div>
                      <input
                        type="range"
                        min={7}
                        max={13}
                        step={0.5}
                        value={footer.fontSize}
                        onChange={e => setFooter(prev => ({ ...prev, fontSize: parseFloat(e.target.value) }))}
                      />
                    </div>
                    <div>
                      <div className={`flex justify-between text-[11px] font-semibold uppercase tracking-wide mb-1 ${mutedText}`}>
                        <span>Bottom Offset</span>
                        <span>{footer.bottomMargin}pt</span>
                      </div>
                      <input
                        type="range"
                        min={10}
                        max={36}
                        step={1}
                        value={footer.bottomMargin}
                        onChange={e => setFooter(prev => ({ ...prev, bottomMargin: parseInt(e.target.value, 10) }))}
                      />
                    </div>
                  </div>

                  {/* Live A4 Bottom Footer Preview */}
                  <div className="pt-2">
                    <div className={`flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-wide mb-1.5 ${mutedText}`}>
                      <span className="flex items-center gap-1.5"><Eye size={12} /> Footer Preview</span>
                      <span className="normal-case font-medium truncate max-w-[170px] text-blue-500" style={{ fontFamily: activeFontFamily }}>
                        Font: {activeFontLabel}
                      </span>
                    </div>
                    <div className="bg-[#fffdf0] border border-slate-300 rounded-md h-16 px-4 pb-2 flex flex-col justify-end relative overflow-hidden shadow-inner">
                      <div className="absolute inset-x-0 top-2.5 border-t border-blue-200/70" />
                      <div className="absolute inset-x-0 top-6 border-t border-blue-200/70" />
                      <div className="relative flex items-center justify-between w-full leading-none">
                        <span className="w-10" />
                        <span
                          className="text-center truncate px-1"
                          style={{
                            color: footer.colorHex,
                            fontSize: `${Math.max(11, footer.fontSize * 1.15)}px`,
                            fontFamily: activeFontFamily,
                          }}
                        >
                          {previewCenterText}
                        </span>
                        <span
                          className="w-14 text-right shrink-0"
                          style={{
                            color: footer.colorHex,
                            fontSize: `${Math.max(11, footer.fontSize * 1.15)}px`,
                            fontFamily: activeFontFamily,
                          }}
                        >
                          {previewRightText}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Error Banner */}
            {errorMsg && (
              <div className="rounded-lg border border-red-300 bg-red-50 text-red-700 px-3 py-2 text-xs flex items-start gap-2">
                <AlertCircle size={15} className="shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Primary Merge & Download Button */}
            <button
              type="button"
              onClick={() => void handleMergeAndDownload()}
              disabled={isMerging}
              className="w-full py-3 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white font-semibold text-sm shadow-md flex items-center justify-center gap-2 transition-all active:scale-[0.99]"
            >
              {isMerging ? (
                <>
                  <Loader2 size={18} className="animate-spin" />
                  <span>Merging &amp; Stamping PDF...</span>
                </>
              ) : (
                <>
                  <Download size={18} />
                  <span>Merge &amp; Download {outputFilename}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
      <CoverPageModal
        isOpen={isCoverModalOpen}
        onClose={() => setIsCoverModalOpen(false)}
        isDarkMode={isDarkMode}
        initialEnrollment={footer.enrollment}
        initialStudentName={footer.studentName}
        initialCourseCode={footer.courseCode}
        activeFontFamily={activeFontFamily}
        activeFontLabel={activeFontLabel}
        humanizeFactor={humanizeFactor}
        skewFactor={skewFactor}
        existingCoverFile={items.find(i => i.kind === 'cover')?.files[0] || null}
        onSaveCoverPdf={(file, meta) => {
          setItems(prev => prev.map(it => it.kind === 'cover' ? { ...it, enabled: true, files: [file], filePageCounts: [1] } : it));
          setFooter(prev => ({
            ...prev,
            enrollment: meta.enrollment || prev.enrollment,
            studentName: meta.studentName || prev.studentName,
            courseCode: meta.courseCode || prev.courseCode,
          }));
        }}
        showToast={showToast}
      />
    </div>
  );
};
