import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  Image as ImageIcon,
  Search,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { apiFetch, fileStreamUrl } from '../lib/api';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import type { DatasetFile, Project } from '../types/api';

interface PreviewResult {
  filename: string;
  format: string;
  columns: string[];
  sample_rows: Array<Record<string, unknown>>;
}

interface ImportResult {
  dataset_id: number;
  imported_count: number;
  duplicate_count: number;
  rejected_count: number;
  errors: Array<{ filename: string; reason: string }>;
}

export const ImportDatasetPage: React.FC = () => {
  const navigate = useNavigate();
  const { activeProjectId, setActiveProjectId, setActiveFileId, showToast } = useWorkspaceStore();

  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<number | null>(activeProjectId);
  const [datasetName, setDatasetName] = useState('Dataset Batch 01');
  const [defaultSplit, setDefaultSplit] = useState<'train' | 'val' | 'test'>('train');
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [queuedFiles, setQueuedFiles] = useState<File[]>([]);
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [textCol, setTextCol] = useState('');
  const [labelCol, setLabelCol] = useState('');
  const [splitCol, setSplitCol] = useState('');
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [importResult, setImportResult] = useState<ImportResult | null>(null);

  const [files, setFiles] = useState<DatasetFile[]>([]);
  const [fileSearch, setFileSearch] = useState('');
  const [modalityFilter, setModalityFilter] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    apiFetch<Project[]>('/projects')
      .then((list) => {
        setProjects(list);
        if (!selectedProjectId && list.length > 0) {
          setSelectedProjectId(list[0].id);
          setActiveProjectId(list[0].id);
        }
      })
      .catch(() => {});
  }, []);

  const loadFiles = async (pid: number | null) => {
    if (!pid) {
      setFiles([]);
      return;
    }
    const params = new URLSearchParams();
    if (fileSearch.trim()) params.set('search', fileSearch.trim());
    if (modalityFilter) params.set('modality', modalityFilter);
    try {
      const list = await apiFetch<DatasetFile[]>(`/projects/${pid}/files?${params.toString()}`);
      setFiles(list);
    } catch {
      setFiles([]);
    }
  };

  useEffect(() => {
    loadFiles(selectedProjectId);
  }, [selectedProjectId, fileSearch, modalityFilter]);

  const handleStageFiles = async (fileList: FileList | File[]) => {
    const arr = Array.from(fileList);
    setQueuedFiles((prev) => [...prev, ...arr]);
    setImportResult(null);

    const tabular = arr.find((f) => /\.(csv|json|jsonl)$/i.test(f.name));
    if (tabular) {
      const form = new FormData();
      form.append('file', tabular);
      try {
        const res = await apiFetch<PreviewResult>('/datasets/preview', { method: 'POST', body: form });
        setPreview(res);
        if (res.columns.length > 0) {
          const autoText = res.columns.find((c) => /text|content|sentence|body|review/i.test(c)) || res.columns[0];
          const autoLbl = res.columns.find((c) => /label|class|category|sentiment/i.test(c)) || '';
          const autoSplit = res.columns.find((c) => /split/i.test(c)) || '';
          setTextCol(autoText);
          setLabelCol(autoLbl);
          setSplitCol(autoSplit);
        }
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : 'Preview failed.');
      }
    }
  };

  const handleUpload = async () => {
    if (!selectedProjectId) {
      showToast('error', 'Select or create a project first.');
      return;
    }
    if (queuedFiles.length === 0) {
      showToast('error', 'Choose at least one file to upload.');
      return;
    }
    setUploading(true);
    setImportResult(null);
    try {
      const form = new FormData();
      queuedFiles.forEach((f) => form.append('files', f));
      form.append('dataset_name', datasetName);
      form.append('default_split', defaultSplit);
      form.append('skip_duplicates', String(skipDuplicates));
      form.append(
        'column_mapping_json',
        JSON.stringify({
          text_column: textCol,
          label_column: labelCol,
          split_column: splitCol,
        }),
      );

      const res = await apiFetch<ImportResult>(`/projects/${selectedProjectId}/datasets/import`, {
        method: 'POST',
        body: form,
      });
      setImportResult(res);
      setQueuedFiles([]);
      setPreview(null);
      showToast('success', `Imported ${res.imported_count} sample(s).`);
      loadFiles(selectedProjectId);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteFile = async (fid: number) => {
    try {
      await apiFetch(`/files/${fid}`, { method: 'DELETE' });
      loadFiles(selectedProjectId);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to delete file.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#F4F6FF]">Import Dataset</h1>
          <p className="text-xs text-[#A6B0CA] mt-0.5">
            Upload images (JPG, PNG, WEBP, TIFF), text (TXT, CSV, JSON, JSONL), or ZIP archives with validation and column mapping.
          </p>
        </div>
        <select
          value={selectedProjectId ?? ''}
          onChange={(e) => {
            const val = Number(e.target.value) || null;
            setSelectedProjectId(val);
            setActiveProjectId(val);
          }}
          className="glass-input rounded-xl px-3.5 py-2 text-xs min-w-[220px]"
        >
          <option value="">Select target project...</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} ({p.project_type})
            </option>
          ))}
        </select>
      </div>

      {/* Upload Dropzone & Options */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 glass-panel rounded-2xl p-5 space-y-4">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              if (e.dataTransfer.files.length) handleStageFiles(e.dataTransfer.files);
            }}
            onClick={() => inputRef.current?.click()}
            className={`border-2 border-dashed rounded-2xl p-8 text-center cursor-pointer transition ${
              dragging ? 'border-[#28C7E8] bg-[#28C7E8]/10' : 'border-white/20 hover:border-[#7955F5]/60'
            }`}
          >
            <input
              ref={inputRef}
              type="file"
              multiple
              accept=".jpg,.jpeg,.png,.webp,.tiff,.tif,.txt,.csv,.json,.jsonl,.zip"
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) handleStageFiles(e.target.files);
              }}
            />
            <UploadCloud className="w-10 h-10 text-[#28C7E8] mx-auto mb-3" />
            <p className="text-sm font-semibold text-[#F4F6FF]">Drag &amp; drop dataset files or click to browse</p>
            <p className="text-xs text-[#A6B0CA] mt-1">
              Supports JPG, JPEG, PNG, WEBP, TIFF, TXT, CSV, JSON, JSONL, ZIP
            </p>
          </div>

          {queuedFiles.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-[#A6B0CA]">
                <span>Staged Files ({queuedFiles.length})</span>
                <button type="button" onClick={() => setQueuedFiles([])} className="text-rose-300 hover:underline">
                  Clear all
                </button>
              </div>
              <div className="max-h-36 overflow-y-auto space-y-1.5">
                {queuedFiles.map((f, i) => (
                  <div key={`${f.name}-${i}`} className="flex items-center justify-between px-3 py-1.5 rounded-xl glass-tile text-xs">
                    <span className="truncate">{f.name}</span>
                    <span className="text-[#A6B0CA] shrink-0">{(f.size / 1024).toFixed(1)} KB</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {importResult && (
            <div className="p-4 rounded-xl glass-tile border border-[#28D69A]/35 space-y-2 text-xs">
              <div className="flex items-center gap-2 font-semibold text-[#28D69A]">
                <CheckCircle2 className="w-4 h-4" />
                Imported {importResult.imported_count} sample(s) • Duplicates skipped: {importResult.duplicate_count} • Rejected: {importResult.rejected_count}
              </div>
              {importResult.errors.length > 0 && (
                <div className="space-y-1 text-rose-300 max-h-28 overflow-y-auto">
                  {importResult.errors.map((e, i) => (
                    <div key={i} className="flex items-start gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>
                        <strong>{e.filename}:</strong> {e.reason}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 glass-panel rounded-2xl p-5 space-y-4">
          <h2 className="text-sm font-bold text-[#F4F6FF]">Import Configuration</h2>

          <div>
            <label className="block text-xs text-[#A6B0CA] mb-1">Dataset Batch Name</label>
            <input
              type="text"
              value={datasetName}
              onChange={(e) => setDatasetName(e.target.value)}
              className="w-full glass-input rounded-xl px-3 py-2 text-xs"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[#A6B0CA] mb-1">Default Split</label>
              <select
                value={defaultSplit}
                onChange={(e) => setDefaultSplit(e.target.value as 'train' | 'val' | 'test')}
                className="w-full glass-input rounded-xl px-3 py-2 text-xs"
              >
                <option value="train">train</option>
                <option value="val">val</option>
                <option value="test">test</option>
              </select>
            </div>
            <label className="flex items-center gap-2 text-xs text-[#F4F6FF] pt-5 cursor-pointer">
              <input
                type="checkbox"
                checked={skipDuplicates}
                onChange={(e) => setSkipDuplicates(e.target.checked)}
                className="rounded accent-[#7955F5]"
              />
              Skip SHA-256 duplicates
            </label>
          </div>

          {preview && (
            <div className="p-3 rounded-xl glass-tile space-y-2.5">
              <div className="text-xs font-semibold text-[#28C7E8]">
                Column Mapping ({preview.filename})
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[10px] text-[#A6B0CA] mb-1">Text Column *</label>
                  <select value={textCol} onChange={(e) => setTextCol(e.target.value)} className="w-full glass-input rounded-lg px-2 py-1 text-xs">
                    {preview.columns.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] text-[#A6B0CA] mb-1">Label (opt)</label>
                  <select value={labelCol} onChange={(e) => setLabelCol(e.target.value)} className="w-full glass-input rounded-lg px-2 py-1 text-xs">
                    <option value="">None</option>
                    {preview.columns.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] text-[#A6B0CA] mb-1">Split (opt)</label>
                  <select value={splitCol} onChange={(e) => setSplitCol(e.target.value)} className="w-full glass-input rounded-lg px-2 py-1 text-xs">
                    <option value="">Default</option>
                    {preview.columns.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="text-[11px] text-[#A6B0CA] max-h-24 overflow-y-auto">
                Sample row: {JSON.stringify(preview.sample_rows[0] || {})}
              </div>
            </div>
          )}

          <button
            type="button"
            disabled={uploading || queuedFiles.length === 0 || !selectedProjectId}
            onClick={handleUpload}
            className="w-full py-2.5 rounded-xl btn-primary-gradient text-xs font-semibold text-white disabled:opacity-50"
          >
            {uploading ? 'Validating & Importing...' : `Import ${queuedFiles.length} File(s)`}
          </button>
        </div>
      </div>

      {/* Dataset File Explorer */}
      <section className="glass-panel rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-bold text-[#F4F6FF]">Project Dataset Files ({files.length})</h2>
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#A6B0CA] absolute left-3 top-2.5" />
              <input
                type="text"
                value={fileSearch}
                onChange={(e) => setFileSearch(e.target.value)}
                placeholder="Filter filenames..."
                className="glass-input rounded-xl pl-8 pr-3 py-1.5 text-xs"
              />
            </div>
            <select
              value={modalityFilter}
              onChange={(e) => setModalityFilter(e.target.value)}
              className="glass-input rounded-xl px-3 py-1.5 text-xs"
            >
              <option value="">All Modalities</option>
              <option value="image">Images</option>
              <option value="text">Text</option>
            </select>
          </div>
        </div>

        {files.length === 0 ? (
          <div className="text-center py-8 text-xs text-[#A6B0CA]">
            No files imported into this project yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {files.map((f) => (
              <div key={f.id} className="glass-tile rounded-xl p-3 flex flex-col justify-between gap-2">
                <div
                  onClick={() => {
                    setActiveFileId(f.id);
                    navigate(f.modality === 'image' ? '/annotate/image' : '/annotate/text');
                  }}
                  className="cursor-pointer"
                >
                  {f.modality === 'image' ? (
                    <div className="h-28 rounded-lg overflow-hidden bg-[#080F24] mb-2">
                      <img src={fileStreamUrl(f.id, true)} alt={f.filename} className="w-full h-full object-cover" />
                    </div>
                  ) : (
                    <div className="h-28 rounded-lg bg-[#080F24] p-2.5 text-[11px] text-[#A6B0CA] overflow-hidden mb-2">
                      {f.text_content?.slice(0, 140)}
                    </div>
                  )}
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F4F6FF] truncate">
                    {f.modality === 'image' ? (
                      <ImageIcon className="w-3.5 h-3.5 text-[#28C7E8] shrink-0" />
                    ) : (
                      <FileText className="w-3.5 h-3.5 text-[#7955F5] shrink-0" />
                    )}
                    <span className="truncate">{f.filename}</span>
                  </div>
                </div>

                <div className="flex items-center justify-between text-[11px] text-[#A6B0CA]">
                  <span>
                    {f.split} • {f.annotation_status}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleDeleteFile(f.id)}
                    className="text-rose-300 hover:text-rose-200"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
