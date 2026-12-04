import React, { useEffect, useState } from 'react';
import { AlertCircle, Check, CheckCircle2, Play, ShieldCheck, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import type { Project, QualitySummary } from '../types/api';

export const QualityPage: React.FC = () => {
  const { activeProjectId, setActiveProjectId, showToast } = useWorkspaceStore();
  const [projects, setProjects] = useState<Project[]>([]);
  const [summary, setSummary] = useState<QualitySummary | null>(null);
  const [running, setRunning] = useState(false);

  const loadQuality = async (pid: number | null) => {
    try {
      const projs = await apiFetch<Project[]>('/projects');
      setProjects(projs);
      const target = pid ?? projs[0]?.id ?? null;
      if (target && target !== pid) setActiveProjectId(target);
      if (target) {
        const s = await apiFetch<QualitySummary>(`/projects/${target}/quality`);
        setSummary(s);
      } else {
        setSummary(null);
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to load quality data.');
    }
  };

  useEffect(() => {
    loadQuality(activeProjectId);
  }, [activeProjectId]);

  const handleRunCheck = async () => {
    if (!activeProjectId) return;
    setRunning(true);
    try {
      const s = await apiFetch<QualitySummary>(`/projects/${activeProjectId}/quality/check`, { method: 'POST' });
      setSummary(s);
      showToast('success', `Inspection complete: ${s.total_open} open issue(s).`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Quality check failed.');
    } finally {
      setRunning(false);
    }
  };

  const handleIssueAction = async (id: number, action: 'resolve' | 'dismiss') => {
    try {
      await apiFetch(`/quality/issues/${id}/${action}`, { method: 'POST' });
      loadQuality(activeProjectId);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Action failed.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#F4F6FF]">Dataset Quality</h1>
          <p className="text-xs text-[#A6B0CA] mt-0.5">
            Automated checks for duplicates, near-duplicates, invalid boxes/spans, missing labels, and class imbalance.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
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
          <button
            type="button"
            disabled={running || !activeProjectId}
            onClick={handleRunCheck}
            className="btn-primary-gradient px-4 py-2 rounded-xl text-xs font-semibold text-white flex items-center gap-1.5 disabled:opacity-50"
          >
            <Play className="w-3.5 h-3.5" /> {running ? 'Scanning...' : 'Run Quality Check'}
          </button>
        </div>
      </div>

      {summary && (
        <>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="glass-panel rounded-2xl p-4">
              <div className="text-xs text-[#A6B0CA]">Quality Score</div>
              <div className="text-3xl font-extrabold text-[#28D69A] mt-1">
                {summary.quality_score != null ? `${summary.quality_score}%` : 'N/A'}
              </div>
            </div>
            <div className="glass-panel rounded-2xl p-4">
              <div className="text-xs text-[#A6B0CA]">High Severity Open</div>
              <div className="text-3xl font-extrabold text-rose-400 mt-1">{summary.open_high}</div>
            </div>
            <div className="glass-panel rounded-2xl p-4">
              <div className="text-xs text-[#A6B0CA]">Medium Severity Open</div>
              <div className="text-3xl font-extrabold text-amber-300 mt-1">{summary.open_medium}</div>
            </div>
            <div className="glass-panel rounded-2xl p-4">
              <div className="text-xs text-[#A6B0CA]">Low Severity Open</div>
              <div className="text-3xl font-extrabold text-[#28C7E8] mt-1">{summary.open_low}</div>
            </div>
          </div>

          <div className="glass-panel rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap gap-4">
              {[
                ['valid_annotations', 'Valid Annotations'],
                ['no_duplicates', 'No Duplicates'],
                ['balanced_classes', 'Balanced Classes'],
                ['no_missing_labels', 'No Missing Labels'],
              ].map(([k, lbl]) => {
                const ok = summary.checks[k as keyof typeof summary.checks];
                return (
                  <span key={k} className="flex items-center gap-1.5 font-medium">
                    {ok ? (
                      <CheckCircle2 className="w-4 h-4 text-[#28D69A]" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-amber-400" />
                    )}
                    {lbl}
                  </span>
                );
              })}
            </div>
            <span className="text-[11px] text-[#A6B0CA]">{summary.formula_explanation}</span>
          </div>

          <div className="glass-panel rounded-2xl p-5">
            <h2 className="text-sm font-bold text-[#F4F6FF] mb-3 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#20D6B0]" /> Quality Issues ({summary.issues.length})
            </h2>
            {summary.issues.length === 0 ? (
              <div className="text-center py-8 text-xs text-[#A6B0CA]">
                No quality issues detected for this project.
              </div>
            ) : (
              <div className="space-y-3">
                {summary.issues.map((issue) => (
                  <div
                    key={issue.id}
                    className="glass-tile rounded-xl p-4 flex flex-wrap items-start justify-between gap-4"
                  >
                    <div className="space-y-1 max-w-2xl">
                      <div className="flex items-center gap-2 text-xs">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                            issue.severity === 'high'
                              ? 'bg-rose-500/20 text-rose-300'
                              : issue.severity === 'medium'
                              ? 'bg-amber-500/20 text-amber-300'
                              : 'bg-[#28C7E8]/20 text-[#28C7E8]'
                          }`}
                        >
                          {issue.severity}
                        </span>
                        <span className="font-bold text-[#F4F6FF]">{issue.title}</span>
                        {issue.filename && <span className="text-[#A6B0CA]">({issue.filename})</span>}
                        <span className="px-2 py-0.5 rounded-full text-[10px] bg-white/10 text-[#A6B0CA]">
                          {issue.status}
                        </span>
                      </div>
                      <p className="text-xs text-[#A6B0CA]">{issue.explanation}</p>
                      <p className="text-xs text-[#28D69A]">Suggested fix: {issue.suggested_correction}</p>
                    </div>

                    {issue.status === 'open' && (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleIssueAction(issue.id, 'resolve')}
                          className="px-3 py-1.5 rounded-lg bg-[#28D69A]/20 text-[#28D69A] text-xs font-semibold flex items-center gap-1"
                        >
                          <Check className="w-3.5 h-3.5" /> Resolve
                        </button>
                        <button
                          type="button"
                          onClick={() => handleIssueAction(issue.id, 'dismiss')}
                          className="px-3 py-1.5 rounded-lg bg-white/10 text-[#A6B0CA] text-xs font-semibold flex items-center gap-1"
                        >
                          <X className="w-3.5 h-3.5" /> Dismiss
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
