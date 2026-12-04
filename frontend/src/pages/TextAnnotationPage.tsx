import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Cpu, FileText, Smile, Tag, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import type { DatasetFile, Label, Project, TextAnnotation } from '../types/api';

export const TextAnnotationPage: React.FC = () => {
  const { activeProjectId, setActiveProjectId, activeFileId, setActiveFileId, showToast } = useWorkspaceStore();

  const [projects, setProjects] = useState<Project[]>([]);
  const [files, setFiles] = useState<DatasetFile[]>([]);
  const [labels, setLabels] = useState<Label[]>([]);
  const [selectedLabelId, setSelectedLabelId] = useState<number | null>(null);
  const [mode, setMode] = useState<'ner' | 'span' | 'classification' | 'sentiment'>('ner');
  const [annotations, setAnnotations] = useState<TextAnnotation[]>([]);
  const [pendingSpan, setPendingSpan] = useState<{ start: number; end: number; text: string } | null>(null);
  const textContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    apiFetch<Project[]>('/projects')
      .then((list) => {
        setProjects(list);
        const nlpTypes = new Set(['Named Entity Recognition', 'Sentiment Analysis', 'Text Classification', 'Natural Language Processing']);
        const currentIsNlp = list.some((p) => p.id === activeProjectId && nlpTypes.has(p.project_type));
        if ((!activeProjectId || !currentIsNlp) && list.length > 0) {
          const preferred = list.find((p) => nlpTypes.has(p.project_type) && p.total_files > 0) || list.find((p) => nlpTypes.has(p.project_type)) || list[0];
          setActiveProjectId(preferred.id);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!activeProjectId) return;
    Promise.all([
      apiFetch<DatasetFile[]>(`/projects/${activeProjectId}/files?modality=text`),
      apiFetch<Label[]>(`/projects/${activeProjectId}/labels`),
    ])
      .then(([flist, llist]) => {
        setFiles(flist);
        setLabels(llist);
        if (llist.length > 0) setSelectedLabelId(llist[0].id);
        if (flist.length > 0 && (!activeFileId || !flist.some((f) => f.id === activeFileId))) {
          setActiveFileId(flist[0].id);
        }
      })
      .catch(() => {});
  }, [activeProjectId]);

  const currentFile = useMemo(() => files.find((f) => f.id === activeFileId) || null, [files, activeFileId]);
  const currentIndex = useMemo(() => files.findIndex((f) => f.id === activeFileId), [files, activeFileId]);

  const loadAnnotations = async (fid: number) => {
    try {
      const list = await apiFetch<TextAnnotation[]>(`/annotations/text/file/${fid}`);
      setAnnotations(list);
    } catch {
      setAnnotations([]);
    }
  };

  useEffect(() => {
    if (currentFile) {
      setPendingSpan(null);
      loadAnnotations(currentFile.id);
    } else {
      setAnnotations([]);
    }
  }, [currentFile?.id]);

  const handleTextSelection = () => {
    if (!currentFile?.text_content || (mode !== 'ner' && mode !== 'span')) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !textContainerRef.current) return;

    const range = sel.getRangeAt(0);
    if (!textContainerRef.current.contains(range.commonAncestorContainer)) return;

    // Calculate offset relative to the plain text container
    const preRange = document.createRange();
    preRange.selectNodeContents(textContainerRef.current);
    preRange.setEnd(range.startContainer, range.startOffset);
    const start = preRange.toString().length;
    const selectedStr = range.toString();
    const end = start + selectedStr.length;

    if (end > start && selectedStr.trim()) {
      setPendingSpan({ start, end, text: currentFile.text_content.slice(start, end) });
    }
  };

  const handleApplySpan = async (lblId?: number) => {
    if (!currentFile || !pendingSpan) return;
    const labelId = lblId ?? selectedLabelId;
    try {
      await apiFetch('/annotations/text', {
        method: 'POST',
        body: JSON.stringify({
          file_id: currentFile.id,
          label_id: labelId,
          annotation_type: mode,
          start_offset: pendingSpan.start,
          end_offset: pendingSpan.end,
          selected_text: pendingSpan.text,
        }),
      });
      setPendingSpan(null);
      window.getSelection()?.removeAllRanges();
      loadAnnotations(currentFile.id);
      showToast('success', 'Span annotation saved.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to save span.');
    }
  };

  const handleApplyDocSentiment = async (sentiment: string) => {
    if (!currentFile) return;
    try {
      await apiFetch('/annotations/text', {
        method: 'POST',
        body: JSON.stringify({
          file_id: currentFile.id,
          annotation_type: 'sentiment',
          sentiment_value: sentiment,
          selected_text: (currentFile.text_content || '').slice(0, 180),
        }),
      });
      loadAnnotations(currentFile.id);
      showToast('success', `Saved sentiment: ${sentiment}`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to save sentiment.');
    }
  };

  const handleApplyDocClass = async (lblId: number) => {
    if (!currentFile) return;
    try {
      await apiFetch('/annotations/text', {
        method: 'POST',
        body: JSON.stringify({
          file_id: currentFile.id,
          label_id: lblId,
          annotation_type: 'classification',
          selected_text: (currentFile.text_content || '').slice(0, 180),
        }),
      });
      loadAnnotations(currentFile.id);
      showToast('success', 'Saved text classification.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to classify document.');
    }
  };

  const handleDelete = async (annId: number) => {
    if (!currentFile) return;
    try {
      await apiFetch(`/annotations/text/${annId}`, { method: 'DELETE' });
      loadAnnotations(currentFile.id);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const handleRunTextAI = async () => {
    if (!activeProjectId || !currentFile) return;
    try {
      const res = await apiFetch<{ status: string; message: string }>(`/projects/${activeProjectId}/ai/suggest`, {
        method: 'POST',
        body: JSON.stringify({
          file_ids: [currentFile.id],
          task_mode: mode === 'sentiment' ? 'sentiment' : mode === 'classification' ? 'classification' : 'ner',
        }),
      });
      showToast(res.status === 'model_unavailable' ? 'info' : 'success', res.message);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'AI inference failed.');
    }
  };

  // Render text with highlighted spans using exact character offsets
  const renderedSegments = useMemo(() => {
    const content = currentFile?.text_content || '';
    if (!content) return [];
    const spans = annotations
      .filter((a) => a.start_offset != null && a.end_offset != null && a.end_offset > a.start_offset)
      .sort((a, b) => (a.start_offset || 0) - (b.start_offset || 0));

    const parts: Array<{ text: string; ann?: TextAnnotation }> = [];
    let cursor = 0;
    for (const sp of spans) {
      const s = Math.max(cursor, sp.start_offset || 0);
      const e = Math.min(content.length, sp.end_offset || 0);
      if (s > cursor) {
        parts.push({ text: content.slice(cursor, s) });
      }
      if (e > s) {
        parts.push({ text: content.slice(s, e), ann: sp });
        cursor = e;
      }
    }
    if (cursor < content.length) {
      parts.push({ text: content.slice(cursor) });
    }
    return parts;
  }, [currentFile?.text_content, annotations]);

  return (
    <div className="space-y-4">
      <div className="glass-panel rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={activeProjectId ?? ''}
            onChange={(e) => setActiveProjectId(Number(e.target.value) || null)}
            className="glass-input rounded-xl px-3 py-1.5 text-xs"
          >
            <option value="">Select Project...</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={currentIndex <= 0}
              onClick={() => currentIndex > 0 && setActiveFileId(files[currentIndex - 1].id)}
              className="p-1.5 rounded-lg glass-tile text-[#A6B0CA] disabled:opacity-40"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="text-xs px-2">
              {currentFile ? `${currentFile.filename} (${currentIndex + 1}/${files.length})` : 'No text documents'}
            </span>
            <button
              type="button"
              disabled={currentIndex < 0 || currentIndex >= files.length - 1}
              onClick={() => currentIndex < files.length - 1 && setActiveFileId(files[currentIndex + 1].id)}
              className="p-1.5 rounded-lg glass-tile text-[#A6B0CA] disabled:opacity-40"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(['ner', 'span', 'classification', 'sentiment'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold uppercase ${
                mode === m ? 'nav-pill-active text-white' : 'glass-tile text-[#A6B0CA]'
              }`}
            >
              {m}
            </button>
          ))}
          <button
            type="button"
            onClick={handleRunTextAI}
            disabled={!currentFile}
            className="px-3 py-1.5 rounded-xl glass-tile text-xs font-semibold text-[#28C7E8] flex items-center gap-1.5 disabled:opacity-40"
          >
            <Cpu className="w-3.5 h-3.5" /> AI Suggest
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Document List */}
        <div className="lg:col-span-3 glass-panel rounded-2xl p-4 space-y-2 max-h-[540px] overflow-y-auto">
          <h3 className="text-xs font-bold text-[#F4F6FF] mb-2">Documents ({files.length})</h3>
          {files.length === 0 ? (
            <p className="text-xs text-[#A6B0CA]">Import TXT, CSV, JSON, or JSONL documents first.</p>
          ) : (
            files.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setActiveFileId(f.id)}
                className={`w-full text-left p-2.5 rounded-xl border text-xs transition ${
                  f.id === currentFile?.id ? 'border-[#28C7E8] bg-[#28C7E8]/10' : 'border-white/10 glass-tile'
                }`}
              >
                <div className="flex items-center gap-1.5 font-semibold text-[#F4F6FF] truncate">
                  <FileText className="w-3.5 h-3.5 text-[#7955F5] shrink-0" />
                  <span className="truncate">{f.filename}</span>
                </div>
                <div className="text-[11px] text-[#A6B0CA] mt-0.5 truncate">{f.text_content?.slice(0, 55)}</div>
              </button>
            ))
          )}
        </div>

        {/* Central Text Canvas */}
        <div className="lg:col-span-6 glass-panel rounded-2xl p-5 space-y-4">
          {!currentFile ? (
            <div className="h-64 flex items-center justify-center text-xs text-[#A6B0CA]">
              Select a text document to annotate.
            </div>
          ) : (
            <>
              <div className="text-xs text-[#A6B0CA]">
                {mode === 'ner' || mode === 'span'
                  ? 'Highlight any text span below with your cursor, then pick a label.'
                  : mode === 'sentiment'
                  ? 'Assign document-level sentiment below.'
                  : 'Assign document-level classification label.'}
              </div>

              {/* Plain text selection area + highlighted preview */}
              <div
                ref={textContainerRef}
                onMouseUp={handleTextSelection}
                className="p-4 rounded-2xl bg-[#070E22] border border-white/15 text-sm leading-7 text-[#F4F6FF] whitespace-pre-wrap select-text max-h-60 overflow-y-auto"
              >
                {currentFile.text_content}
              </div>

              {pendingSpan && (
                <div className="p-3.5 rounded-xl glass-tile border border-[#28C7E8]/50 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs">
                    Selected: <strong className="text-[#28C7E8]">"{pendingSpan.text}"</strong> [{pendingSpan.start}:
                    {pendingSpan.end}]
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {labels.map((lbl) => (
                      <button
                        key={lbl.id}
                        type="button"
                        onClick={() => handleApplySpan(lbl.id)}
                        className="px-2.5 py-1 rounded-full text-xs font-semibold text-white"
                        style={{ backgroundColor: lbl.color }}
                      >
                        {lbl.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Highlighted Annotated Preview */}
              <div>
                <div className="text-xs font-semibold text-[#A6B0CA] mb-2">Highlighted Entities View</div>
                <div className="p-4 rounded-xl bg-[#080F24]/70 border border-white/10 text-sm leading-7 whitespace-pre-wrap max-h-64 overflow-y-auto">
                  {renderedSegments.map((seg, i) =>
                    seg.ann ? (
                      <mark
                        key={i}
                        className="px-1.5 py-0.5 rounded-md text-white font-medium mx-0.5"
                        style={{ backgroundColor: `${seg.ann.label_color || '#7955F5'}55`, border: `1px solid ${seg.ann.label_color || '#7955F5'}` }}
                      >
                        {seg.text}{' '}
                        <span className="text-[10px] uppercase opacity-90 font-bold">
                          [{seg.ann.label_name || seg.ann.annotation_type}]
                        </span>
                      </mark>
                    ) : (
                      <span key={i}>{seg.text}</span>
                    ),
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Right Controls & Saved Annotations */}
        <div className="lg:col-span-3 glass-panel rounded-2xl p-4 space-y-4">
          {mode === 'sentiment' && (
            <div className="space-y-2">
              <h3 className="text-xs font-bold text-[#F4F6FF] flex items-center gap-1.5">
                <Smile className="w-3.5 h-3.5 text-[#28D69A]" /> Sentiment Tag
              </h3>
              <div className="grid grid-cols-3 gap-2">
                {['positive', 'neutral', 'negative'].map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => handleApplyDocSentiment(s)}
                    className="py-2 rounded-xl glass-tile text-xs font-semibold capitalize hover:border-[#28C7E8]/50"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          {mode === 'classification' && (
            <div className="space-y-2">
              <h3 className="text-xs font-bold text-[#F4F6FF] flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5 text-[#28C7E8]" /> Classify Document
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {labels.map((lbl) => (
                  <button
                    key={lbl.id}
                    type="button"
                    onClick={() => handleApplyDocClass(lbl.id)}
                    className="px-3 py-1.5 rounded-full text-xs font-semibold glass-tile hover:border-white/40 flex items-center gap-1.5"
                  >
                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: lbl.color }} />
                    {lbl.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <h3 className="text-xs font-bold text-[#F4F6FF] mb-2">Saved Annotations ({annotations.length})</h3>
            <div className="space-y-2 max-h-80 overflow-y-auto">
              {annotations.length === 0 ? (
                <p className="text-[11px] text-[#A6B0CA]">No annotations on this document yet.</p>
              ) : (
                annotations.map((a) => (
                  <div key={a.id} className="p-2.5 rounded-xl glass-tile text-xs flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-[#F4F6FF] flex items-center gap-1.5">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: a.label_color || '#28C7E8' }}
                        />
                        <span>{a.label_name || a.sentiment_value || a.annotation_type}</span>
                      </div>
                      {a.selected_text && (
                        <div className="text-[11px] text-[#A6B0CA] truncate mt-0.5">"{a.selected_text}"</div>
                      )}
                      {a.start_offset != null && (
                        <div className="text-[10px] text-[#A6B0CA]">
                          offsets {a.start_offset}..{a.end_offset}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDelete(a.id)}
                      className="text-rose-300 hover:text-rose-200 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
