import React, { useEffect, useState } from 'react';
import { GitBranch, GitCompare, Plus, RotateCcw } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import type { DatasetVersion, Project } from '../types/api';

interface VersionDiff {
  base_version: string;
  target_version: string;
  files_added: string[];
  files_removed: string[];
  labels_added: string[];
  labels_removed: string[];
  image_annotations_delta: number;
  text_annotations_delta: number;
}

export const VersionsPage: React.FC = () => {
  const { activeProjectId, setActiveProjectId, showToast } = useWorkspaceStore();
  const [projects, setProjects] = useState<Project[]>([]);
  const [versions, setVersions] = useState<DatasetVersion[]>([]);
  const [verNumber, setVerNumber] = useState('');
  const [summary, setSummary] = useState('');
  const [baseId, setBaseId] = useState('');
  const [targetId, setTargetId] = useState('');
  const [diff, setDiff] = useState<VersionDiff | null>(null);

  const loadVersions = async (pid: number | null) => {
    try {
      const projs = await apiFetch<Project[]>('/projects');
      setProjects(projs);
      const target = pid ?? projs[0]?.id ?? null;
      if (target && target !== pid) setActiveProjectId(target);
      if (target) {
        const list = await apiFetch<DatasetVersion[]>(`/projects/${target}/versions`);
        setVersions(list);
      } else {
        setVersions([]);
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to load versions.');
    }
  };

  useEffect(() => {
    loadVersions(activeProjectId);
  }, [activeProjectId]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId || !summary.trim()) return;
    try {
      await apiFetch(`/projects/${activeProjectId}/versions`, {
        method: 'POST',
        body: JSON.stringify({
          version_number: verNumber.trim() || null,
          change_summary: summary.trim(),
        }),
      });
      setVerNumber('');
      setSummary('');
      showToast('success', 'Dataset version snapshot created.');
      loadVersions(activeProjectId);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not create version.');
    }
  };

  const handleCompare = async () => {
    if (!activeProjectId || !baseId || !targetId) return;
    try {
      const res = await apiFetch<VersionDiff>(
        `/projects/${activeProjectId}/versions/compare?base_id=${baseId}&target_id=${targetId}`,
      );
      setDiff(res);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Comparison failed.');
    }
  };

  const handleRestore = async (v: DatasetVersion) => {
    try {
      await apiFetch(`/versions/${v.id}/restore`, { method: 'POST' });
      showToast('success', `Restored annotations from ${v.version_number}.`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Restore failed.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#F4F6FF]">Dataset Versions</h1>
          <p className="text-xs text-[#A6B0CA] mt-0.5">
            Create immutable dataset snapshots, compare version diffs, and safely restore prior annotation states.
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
        <div className="lg:col-span-5 space-y-5">
          <form onSubmit={handleCreate} className="glass-panel rounded-2xl p-5 space-y-3">
            <h2 className="text-sm font-bold text-[#F4F6FF] flex items-center gap-2">
              <Plus className="w-4 h-4 text-[#28C7E8]" /> Snapshot New Version
            </h2>
            <input
              type="text"
              value={verNumber}
              onChange={(e) => setVerNumber(e.target.value)}
              placeholder="Version tag (optional, e.g., v1.2)"
              className="w-full glass-input rounded-xl px-3 py-2 text-xs"
            />
            <textarea
              required
              rows={2}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="Change summary..."
              className="w-full glass-input rounded-xl px-3 py-2 text-xs"
            />
            <button
              type="submit"
              disabled={!activeProjectId}
              className="w-full py-2.5 rounded-xl btn-primary-gradient text-xs font-semibold text-white"
            >
              Create Immutable Snapshot
            </button>
          </form>

          {versions.length >= 2 && (
            <div className="glass-panel rounded-2xl p-5 space-y-3">
              <h2 className="text-sm font-bold text-[#F4F6FF] flex items-center gap-2">
                <GitCompare className="w-4 h-4 text-[#7955F5]" /> Compare Versions
              </h2>
              <div className="grid grid-cols-2 gap-2">
                <select value={baseId} onChange={(e) => setBaseId(e.target.value)} className="glass-input rounded-xl px-2.5 py-2 text-xs">
                  <option value="">Base version...</option>
                  {versions.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.version_number}
                    </option>
                  ))}
                </select>
                <select value={targetId} onChange={(e) => setTargetId(e.target.value)} className="glass-input rounded-xl px-2.5 py-2 text-xs">
                  <option value="">Target version...</option>
                  {versions.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.version_number}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                onClick={handleCompare}
                className="w-full py-2 rounded-xl glass-tile text-xs font-semibold text-[#F4F6FF]"
              >
                Compare Diff
              </button>
              {diff && (
                <div className="p-3 rounded-xl glass-tile text-xs space-y-1">
                  <div className="font-bold text-[#28C7E8]">
                    {diff.base_version} → {diff.target_version}
                  </div>
                  <div>Files added: {diff.files_added.length} • Removed: {diff.files_removed.length}</div>
                  <div>Image annotation delta: {diff.image_annotations_delta >= 0 ? `+${diff.image_annotations_delta}` : diff.image_annotations_delta}</div>
                  <div>Text annotation delta: {diff.text_annotations_delta >= 0 ? `+${diff.text_annotations_delta}` : diff.text_annotations_delta}</div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="lg:col-span-7 glass-panel rounded-2xl p-5">
          <h2 className="text-sm font-bold text-[#F4F6FF] mb-3 flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-[#20D6B0]" /> Version History ({versions.length})
          </h2>
          {versions.length === 0 ? (
            <div className="text-center py-8 text-xs text-[#A6B0CA]">No snapshots captured yet.</div>
          ) : (
            <div className="space-y-3">
              {versions.map((v) => (
                <div key={v.id} className="glass-tile rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="px-2.5 py-0.5 rounded-full bg-[#7955F5]/25 text-[#C4B5FD] font-bold">
                        {v.version_number}
                      </span>
                      <span className="font-semibold text-[#F4F6FF]">{v.change_summary}</span>
                    </div>
                    <div className="text-[11px] text-[#A6B0CA] mt-1">
                      {v.stats_json.files_count ?? 0} files • {v.stats_json.image_annotations_count ?? 0} image boxes •{' '}
                      {v.stats_json.text_annotations_count ?? 0} text spans • By {v.created_by_name}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRestore(v)}
                    className="px-3 py-1.5 rounded-lg glass-tile text-xs font-semibold text-[#28C7E8] hover:border-[#28C7E8]/50 flex items-center gap-1"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Restore
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
