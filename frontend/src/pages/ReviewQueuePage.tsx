import React, { useEffect, useState } from 'react';
import { CheckCircle2, History, MessageSquare, RotateCcw, XCircle } from 'lucide-react';
import { apiFetch, fileStreamUrl } from '../lib/api';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import type { Project } from '../types/api';

interface ReviewItem {
  file_id: number;
  filename: string;
  modality: string;
  project_id: number;
  project_name: string;
  annotation_status: string;
  annotation_count: number;
  annotator_name: string;
  last_comment?: string | null;
  last_decision?: string | null;
  updated_at: string;
}

interface ReviewRecord {
  id: number;
  decision: string;
  previous_status?: string | null;
  comment?: string | null;
  reviewer_name?: string | null;
  created_at: string;
}

export const ReviewQueuePage: React.FC = () => {
  const { showToast } = useWorkspaceStore();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectFilter, setProjectFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [items, setItems] = useState<ReviewItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [comment, setComment] = useState('');
  const [historyFor, setHistoryFor] = useState<{ fileId: number; filename: string; records: ReviewRecord[] } | null>(null);

  const loadQueue = async () => {
    const params = new URLSearchParams();
    if (projectFilter) params.set('project_id', projectFilter);
    if (statusFilter) params.set('status', statusFilter);
    try {
      const [projs, q] = await Promise.all([
        apiFetch<Project[]>('/projects'),
        apiFetch<ReviewItem[]>(`/reviews/queue?${params.toString()}`),
      ]);
      setProjects(projs);
      setItems(q);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to load review queue.');
    }
  };

  useEffect(() => {
    loadQueue();
  }, [projectFilter, statusFilter]);

  const handleDecision = async (fileId: number, decision: 'approved' | 'rejected' | 'needs_correction') => {
    try {
      await apiFetch(`/reviews/files/${fileId}/decide`, {
        method: 'POST',
        body: JSON.stringify({ decision, comment: comment.trim() || null }),
      });
      setComment('');
      showToast('success', `Marked sample as ${decision.replace('_', ' ')}.`);
      loadQueue();
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Review action failed.');
    }
  };

  const handleBulk = async (decision: 'approved' | 'rejected' | 'needs_correction') => {
    if (selectedIds.length === 0) return;
    try {
      await apiFetch('/reviews/bulk', {
        method: 'POST',
        body: JSON.stringify({ file_ids: selectedIds, decision, comment: comment.trim() || null }),
      });
      setSelectedIds([]);
      setComment('');
      showToast('success', `Bulk ${decision} applied to ${selectedIds.length} sample(s).`);
      loadQueue();
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Bulk review failed.');
    }
  };

  const openHistory = async (item: ReviewItem) => {
    try {
      const records = await apiFetch<ReviewRecord[]>(`/reviews/files/${item.file_id}/history`);
      setHistoryFor({ fileId: item.file_id, filename: item.filename, records });
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not fetch history.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#F4F6FF]">Review Queue</h1>
          <p className="text-xs text-[#A6B0CA] mt-0.5">
            Inspect annotated samples, approve or reject labels, request corrections, and track reviewer history.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="glass-input rounded-xl px-3 py-2 text-xs"
          >
            <option value="">All Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="glass-input rounded-xl px-3 py-2 text-xs"
          >
            <option value="">Pending &amp; Reviewed</option>
            <option value="annotated">Pending Review (Annotated)</option>
            <option value="reviewed">Approved</option>
            <option value="rejected">Rejected</option>
          </select>
        </div>
      </div>

      {/* Reviewer comment + bulk bar */}
      <div className="glass-panel rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-1 min-w-[240px]">
          <MessageSquare className="w-4 h-4 text-[#A6B0CA]" />
          <input
            type="text"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Optional reviewer comment or correction note..."
            className="flex-1 glass-input rounded-xl px-3 py-1.5 text-xs"
          />
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-[#A6B0CA]">{selectedIds.length} selected</span>
          <button
            type="button"
            disabled={selectedIds.length === 0}
            onClick={() => handleBulk('approved')}
            className="px-3 py-1.5 rounded-xl bg-[#28D69A]/20 text-[#28D69A] text-xs font-semibold disabled:opacity-40"
          >
            Bulk Approve
          </button>
          <button
            type="button"
            disabled={selectedIds.length === 0}
            onClick={() => handleBulk('rejected')}
            className="px-3 py-1.5 rounded-xl bg-rose-500/20 text-rose-300 text-xs font-semibold disabled:opacity-40"
          >
            Bulk Reject
          </button>
        </div>
      </div>

      {/* Queue List */}
      <div className="glass-panel rounded-2xl p-5">
        {items.length === 0 ? (
          <div className="text-center py-8 text-xs text-[#A6B0CA]">
            No samples currently in the review queue.
          </div>
        ) : (
          <div className="space-y-3">
            {items.map((item) => {
              const checked = selectedIds.includes(item.file_id);
              return (
                <div
                  key={item.file_id}
                  className="glass-tile rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setSelectedIds((prev) =>
                          e.target.checked ? [...prev, item.file_id] : prev.filter((id) => id !== item.file_id),
                        )
                      }
                      className="accent-[#7955F5]"
                    />
                    {item.modality === 'image' && (
                      <img
                        src={fileStreamUrl(item.file_id, true)}
                        alt={item.filename}
                        className="w-14 h-10 rounded-lg object-cover border border-white/10"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs font-bold text-[#F4F6FF]">
                        <span className="truncate">{item.filename}</span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] bg-white/10 text-[#A6B0CA]">
                          {item.annotation_count} annotations
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] ${
                            item.annotation_status === 'reviewed'
                              ? 'bg-[#28D69A]/15 text-[#28D69A]'
                              : item.annotation_status === 'rejected'
                              ? 'bg-rose-500/15 text-rose-300'
                              : 'bg-[#28C7E8]/15 text-[#28C7E8]'
                          }`}
                        >
                          {item.annotation_status}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#A6B0CA]">
                        {item.project_name} • Annotator: {item.annotator_name}
                        {item.last_comment ? ` • Note: "${item.last_comment}"` : ''}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleDecision(item.file_id, 'approved')}
                      className="px-2.5 py-1.5 rounded-lg bg-[#28D69A]/20 text-[#28D69A] text-xs font-semibold flex items-center gap-1"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDecision(item.file_id, 'needs_correction')}
                      className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 text-amber-300 text-xs font-semibold flex items-center gap-1"
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> Correction
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDecision(item.file_id, 'rejected')}
                      className="px-2.5 py-1.5 rounded-lg bg-rose-500/20 text-rose-300 text-xs font-semibold flex items-center gap-1"
                    >
                      <XCircle className="w-3.5 h-3.5" /> Reject
                    </button>
                    <button
                      type="button"
                      onClick={() => openHistory(item)}
                      className="p-1.5 rounded-lg glass-tile text-[#A6B0CA] hover:text-white"
                      title="Review History"
                    >
                      <History className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {historyFor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
          <div className="w-full max-w-md glass-panel rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#F4F6FF]">Review History — {historyFor.filename}</h3>
              <button onClick={() => setHistoryFor(null)} className="text-xs text-[#A6B0CA] hover:text-white">
                Close
              </button>
            </div>
            {historyFor.records.length === 0 ? (
              <p className="text-xs text-[#A6B0CA]">No review events yet.</p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {historyFor.records.map((r) => (
                  <div key={r.id} className="p-2.5 rounded-xl glass-tile text-xs">
                    <div className="font-semibold text-[#F4F6FF] capitalize">
                      {r.decision.replace('_', ' ')} by {r.reviewer_name}
                    </div>
                    {r.comment && <div className="text-[#A6B0CA] mt-0.5">"{r.comment}"</div>}
                    <div className="text-[10px] text-[#A6B0CA] mt-1">{new Date(r.created_at).toLocaleString()}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
