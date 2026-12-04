import React, { useEffect, useState } from 'react';
import { Check, Cpu, Play, RefreshCw, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import type { AISuggestion, Project } from '../types/api';

interface AIStatusResponse {
  device: string;
  allow_model_download: boolean;
  confidence_threshold: number;
  models: Record<string, { name: string; weights_cached: boolean; ready: boolean; error?: string | null; note?: string }>;
}

export const AISuggestionsPage: React.FC = () => {
  const { activeProjectId, setActiveProjectId, showToast } = useWorkspaceStore();
  const [projects, setProjects] = useState<Project[]>([]);
  const [statusInfo, setStatusInfo] = useState<AIStatusResponse | null>(null);
  const [suggestions, setSuggestions] = useState<AISuggestion[]>([]);
  const [taskMode, setTaskMode] = useState<'auto' | 'object_detection' | 'ner' | 'sentiment' | 'classification'>('auto');
  const [running, setRunning] = useState(false);
  const [runNote, setRunNote] = useState<string | null>(null);

  const loadAll = async (pid: number | null) => {
    try {
      const [projs, st] = await Promise.all([
        apiFetch<Project[]>('/projects'),
        apiFetch<AIStatusResponse>('/ai/status'),
      ]);
      setProjects(projs);
      setStatusInfo(st);
      const targetPid = pid ?? projs[0]?.id ?? null;
      if (targetPid && targetPid !== pid) setActiveProjectId(targetPid);
      if (targetPid) {
        const list = await apiFetch<AISuggestion[]>(`/projects/${targetPid}/ai/suggestions`);
        setSuggestions(list);
      } else {
        setSuggestions([]);
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to load AI suggestions.');
    }
  };

  useEffect(() => {
    loadAll(activeProjectId);
  }, [activeProjectId]);

  const handleRunAI = async () => {
    if (!activeProjectId) return;
    setRunning(true);
    setRunNote(null);
    try {
      const res = await apiFetch<{ status: string; message: string; suggestions_created: number }>(
        `/projects/${activeProjectId}/ai/suggest`,
        {
          method: 'POST',
          body: JSON.stringify({ file_ids: [], task_mode: taskMode }),
        },
      );
      setRunNote(res.message);
      showToast(res.status === 'model_unavailable' ? 'info' : 'success', res.message);
      loadAll(activeProjectId);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'AI inference failed.');
    } finally {
      setRunning(false);
    }
  };

  const handleDecision = async (id: number, action: 'accept' | 'reject') => {
    try {
      await apiFetch(`/ai/suggestions/${id}/${action}`, { method: 'POST' });
      showToast('success', action === 'accept' ? 'Accepted into pending human review.' : 'Suggestion rejected.');
      loadAll(activeProjectId);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Action failed.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#F4F6FF]">AI Suggestions</h1>
          <p className="text-xs text-[#A6B0CA] mt-0.5">
            Run local PyTorch, Hugging Face, or TF-IDF models to propose annotations. Accepted items always enter human review.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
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

          <select
            value={taskMode}
            onChange={(e) => setTaskMode(e.target.value as any)}
            className="glass-input rounded-xl px-3 py-2 text-xs"
          >
            <option value="auto">Auto-detect Mode</option>
            <option value="object_detection">Image Object Detection</option>
            <option value="classification">Local TF-IDF Text Classifier</option>
            <option value="ner">Text NER</option>
            <option value="sentiment">Text Sentiment</option>
          </select>

          <button
            type="button"
            disabled={running || !activeProjectId}
            onClick={handleRunAI}
            className="btn-primary-gradient px-4 py-2 rounded-xl text-xs font-semibold text-white flex items-center gap-1.5 disabled:opacity-50"
          >
            {running ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
            Run AI Pre-Annotation
          </button>
        </div>
      </div>

      {/* Model Readiness Cards */}
      {statusInfo && (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          {Object.entries(statusInfo.models).map(([key, m]) => (
            <div key={key} className="glass-panel rounded-2xl p-3.5 text-xs">
              <div className="flex items-center justify-between mb-1">
                <span className="font-bold text-[#F4F6FF] flex items-center gap-1.5">
                  <Cpu className="w-3.5 h-3.5 text-[#28C7E8]" />
                  {key.replace(/_/g, ' ')}
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                    m.weights_cached ? 'bg-[#28D69A]/15 text-[#28D69A]' : 'bg-amber-500/15 text-amber-300'
                  }`}
                >
                  {m.weights_cached ? 'Cached' : statusInfo.allow_model_download ? 'On-Demand' : 'Offline'}
                </span>
              </div>
              <div className="text-[11px] text-[#A6B0CA] truncate">{m.name}</div>
              {m.note && <div className="text-[10px] text-[#28C7E8] mt-1">{m.note}</div>}
            </div>
          ))}
        </div>
      )}

      {runNote && (
        <div className="glass-panel rounded-2xl p-4 text-xs text-[#F4F6FF] border-[#28C7E8]/35">{runNote}</div>
      )}

      {/* Suggestions Table */}
      <div className="glass-panel rounded-2xl p-5">
        <h2 className="text-sm font-bold text-[#F4F6FF] mb-3">Suggestions Queue ({suggestions.length})</h2>
        {suggestions.length === 0 ? (
          <div className="text-center py-8 text-xs text-[#A6B0CA]">
            No AI suggestions generated for this project yet.
          </div>
        ) : (
          <div className="space-y-2.5">
            {suggestions.map((s) => (
              <div key={s.id} className="glass-tile rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-bold text-[#F4F6FF]">{s.suggested_label_name}</span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] bg-[#7955F5]/20 text-[#C4B5FD]">
                      {s.tool_or_type}
                    </span>
                    {s.confidence != null && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] bg-[#28C7E8]/20 text-[#28C7E8]">
                        Confidence: {(s.confidence * 100).toFixed(1)}%
                      </span>
                    )}
                    <span className="text-[#A6B0CA] text-[11px]">{s.filename || `File #${s.file_id}`}</span>
                  </div>
                  <div className="text-[11px] text-[#A6B0CA] truncate">
                    Model: {s.model_name} • Payload: {JSON.stringify(s.payload_json)}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {s.status === 'pending' ? (
                    <>
                      <button
                        type="button"
                        onClick={() => handleDecision(s.id, 'accept')}
                        className="px-3 py-1.5 rounded-xl bg-[#28D69A]/20 text-[#28D69A] border border-[#28D69A]/40 text-xs font-semibold flex items-center gap-1 hover:bg-[#28D69A]/30"
                      >
                        <Check className="w-3.5 h-3.5" /> Accept
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDecision(s.id, 'reject')}
                        className="px-3 py-1.5 rounded-xl bg-rose-500/15 text-rose-300 border border-rose-400/35 text-xs font-semibold flex items-center gap-1 hover:bg-rose-500/25"
                      >
                        <X className="w-3.5 h-3.5" /> Reject
                      </button>
                    </>
                  ) : (
                    <span
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold capitalize ${
                        s.status === 'accepted'
                          ? 'bg-[#28D69A]/15 text-[#28D69A]'
                          : 'bg-rose-500/15 text-rose-300'
                      }`}
                    >
                      {s.status}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
