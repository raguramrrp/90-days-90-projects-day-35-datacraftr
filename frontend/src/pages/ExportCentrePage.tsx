import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, FileArchive } from 'lucide-react';
import { apiFetch, exportDownloadUrl } from '../lib/api';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import type { DatasetVersion, ExportJob, Project } from '../types/api';

export const ExportCentrePage: React.FC = () => {
  const { activeProjectId, setActiveProjectId, showToast } = useWorkspaceStore();
  const [projects, setProjects] = useState<Project[]>([]);
  const [versions, setVersions] = useState<DatasetVersion[]>([]);
  const [jobs, setJobs] = useState<ExportJob[]>([]);

  const [format, setFormat] = useState<'coco_json' | 'yolo' | 'pascal_voc' | 'json' | 'jsonl' | 'csv'>('coco_json');
  const [selectedSplits, setSelectedSplits] = useState<string[]>(['train', 'val', 'test']);
  const [selectedClasses, setSelectedClasses] = useState<string[]>([]);
  const [reviewedOnly, setReviewedOnly] = useState(false);
  const [includeFiles, setIncludeFiles] = useState(true);
  const [versionId, setVersionId] = useState('');
  const [exporting, setExporting] = useState(false);

  const loadData = async (pid: number | null) => {
    try {
      const projs = await apiFetch<Project[]>('/projects');
      setProjects(projs);
      const target = pid ?? projs[0]?.id ?? null;
      if (target && target !== pid) setActiveProjectId(target);
      if (target) {
        const [vers, exp] = await Promise.all([
          apiFetch<DatasetVersion[]>(`/projects/${target}/versions`),
          apiFetch<ExportJob[]>(`/projects/${target}/exports`),
        ]);
        setVersions(vers);
        setJobs(exp);
      } else {
        setVersions([]);
        setJobs([]);
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to load exports.');
    }
  };

  useEffect(() => {
    loadData(activeProjectId);
  }, [activeProjectId]);

  const activeProject = projects.find((p) => p.id === activeProjectId) || null;

  const handleExport = async () => {
    if (!activeProjectId) return;
    setExporting(true);
    try {
      await apiFetch<ExportJob>(`/projects/${activeProjectId}/exports`, {
        method: 'POST',
        body: JSON.stringify({
          format,
          selected_classes: selectedClasses,
          selected_splits: selectedSplits,
          reviewed_only: reviewedOnly,
          include_files: includeFiles,
          version_id: versionId ? Number(versionId) : null,
        }),
      });
      showToast('success', 'Export package built and validated.');
      loadData(activeProjectId);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#F4F6FF]">Export Centre</h1>
          <p className="text-xs text-[#A6B0CA] mt-0.5">
            Generate validated COCO JSON, YOLO, Pascal VOC, JSON, JSONL, and CSV exports filtered by class, split, or version.
          </p>
        </div>

        <select
          value={activeProjectId ?? ''}
          onChange={(e) => setActiveProjectId(Number(e.target.value) || null)}
          className="glass-input rounded-xl px-3 py-2 text-xs"
        >
          <option value="">Select Project...</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-5 glass-panel rounded-2xl p-5 space-y-4">
          <h2 className="text-sm font-bold text-[#F4F6FF]">Export Configuration</h2>

          <div>
            <label className="block text-xs text-[#A6B0CA] mb-1.5">Target Format</label>
            <select
              value={format}
              onChange={(e) => setFormat(e.target.value as any)}
              className="w-full glass-input rounded-xl px-3 py-2 text-xs"
            >
              <option value="coco_json">COCO JSON (Object Detection / Segmentation)</option>
              <option value="yolo">YOLO TXT + classes.txt</option>
              <option value="pascal_voc">Pascal VOC XML</option>
              <option value="json">Structured JSON (NLP / Text)</option>
              <option value="jsonl">JSONL (LLM / Fine-tuning)</option>
              <option value="csv">CSV Tabular Annotations</option>
            </select>
          </div>

          <div>
            <label className="block text-xs text-[#A6B0CA] mb-1.5">Splits</label>
            <div className="flex gap-2">
              {['train', 'val', 'test'].map((sp) => (
                <button
                  key={sp}
                  type="button"
                  onClick={() =>
                    setSelectedSplits((prev) => (prev.includes(sp) ? prev.filter((x) => x !== sp) : [...prev, sp]))
                  }
                  className={`px-3 py-1 rounded-full text-xs font-semibold ${
                    selectedSplits.includes(sp) ? 'nav-pill-active text-white' : 'glass-tile text-[#A6B0CA]'
                  }`}
                >
                  {sp}
                </button>
              ))}
            </div>
          </div>

          {activeProject && activeProject.labels.length > 0 && (
            <div>
              <label className="block text-xs text-[#A6B0CA] mb-1.5">
                Filter Classes ({selectedClasses.length === 0 ? 'All' : selectedClasses.length})
              </label>
              <div className="flex flex-wrap gap-1.5">
                {activeProject.labels.map((lbl) => (
                  <button
                    key={lbl.id}
                    type="button"
                    onClick={() =>
                      setSelectedClasses((prev) =>
                        prev.includes(lbl.name) ? prev.filter((x) => x !== lbl.name) : [...prev, lbl.name],
                      )
                    }
                    className={`px-2.5 py-1 rounded-full text-xs border ${
                      selectedClasses.includes(lbl.name)
                        ? 'border-[#28C7E8] bg-[#28C7E8]/15 text-white'
                        : 'border-white/15 text-[#A6B0CA]'
                    }`}
                  >
                    {lbl.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs text-[#A6B0CA] mb-1">Dataset Version (Optional)</label>
            <select value={versionId} onChange={(e) => setVersionId(e.target.value)} className="w-full glass-input rounded-xl px-3 py-2 text-xs">
              <option value="">Current Live Workspace</option>
              {versions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.version_number} — {v.change_summary}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2 text-xs">
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={reviewedOnly} onChange={(e) => setReviewedOnly(e.target.checked)} className="accent-[#7955F5]" />
              Export approved / reviewed annotations only
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={includeFiles} onChange={(e) => setIncludeFiles(e.target.checked)} className="accent-[#7955F5]" />
              Include original dataset files inside ZIP bundle
            </label>
          </div>

          <button
            type="button"
            disabled={exporting || !activeProjectId}
            onClick={handleExport}
            className="w-full py-2.5 rounded-xl btn-primary-gradient text-xs font-semibold text-white disabled:opacity-50"
          >
            {exporting ? 'Building & Validating Export...' : 'Generate Export Package'}
          </button>
        </section>

        <section className="lg:col-span-7 glass-panel rounded-2xl p-5">
          <h2 className="text-sm font-bold text-[#F4F6FF] mb-3 flex items-center gap-2">
            <FileArchive className="w-4 h-4 text-[#28C7E8]" /> Export History ({jobs.length})
          </h2>
          {jobs.length === 0 ? (
            <div className="text-center py-8 text-xs text-[#A6B0CA]">No exports generated for this project yet.</div>
          ) : (
            <div className="space-y-3">
              {jobs.map((j) => (
                <div key={j.id} className="glass-tile rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-bold text-[#F4F6FF] uppercase">{j.format.replace('_', ' ')}</span>
                      {j.validation_passed && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] bg-[#28D69A]/15 text-[#28D69A] flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" /> Validated
                        </span>
                      )}
                      <span className="text-[#A6B0CA]">{(j.file_size_bytes / 1024).toFixed(1)} KB</span>
                    </div>
                    <div className="text-[11px] text-[#A6B0CA] mt-1">{j.validation_notes}</div>
                  </div>
                  <a
                    href={exportDownloadUrl(j.id)}
                    className="px-3.5 py-2 rounded-xl btn-purple-gradient text-xs font-semibold text-white flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" /> Download
                  </a>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
