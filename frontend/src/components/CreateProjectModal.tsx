import React, { useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import type { Project } from '../types/api';

const PROJECT_TYPES = [
  'Object Detection',
  'Computer Vision',
  'Image Classification',
  'Semantic Segmentation',
  'Named Entity Recognition',
  'Sentiment Analysis',
  'Text Classification',
  'Natural Language Processing',
] as const;

const PALETTE = ['#28C7E8', '#7955F5', '#20D6B0', '#F59E0B', '#318BFF', '#28D69A', '#EC4899'];

interface CreateProjectModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (project: Project) => void;
}

export const CreateProjectModal: React.FC<CreateProjectModalProps> = ({ open, onClose, onCreated }) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [projectType, setProjectType] = useState<string>('Object Detection');
  const [labels, setLabels] = useState<Array<{ name: string; color: string }>>([
    { name: 'Car', color: '#28C7E8' },
    { name: 'Person', color: '#F59E0B' },
  ]);
  const [newLabel, setNewLabel] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const showToast = useWorkspaceStore((s) => s.showToast);

  if (!open) return null;

  const addLabel = () => {
    const clean = newLabel.trim();
    if (!clean) return;
    if (labels.some((l) => l.name.toLowerCase() === clean.toLowerCase())) return;
    setLabels([...labels, { name: clean, color: PALETTE[labels.length % PALETTE.length] }]);
    setNewLabel('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const created = await apiFetch<Project>('/projects', {
        method: 'POST',
        body: JSON.stringify({
          name,
          description: description || null,
          project_type: projectType,
          initial_labels: labels.map((l, idx) => ({
            name: l.name,
            color: l.color,
            shortcut_key: String((idx + 1) % 10),
          })),
        }),
      });
      showToast('success', `Project "${created.name}" created.`);
      setName('');
      setDescription('');
      onCreated(created);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create project.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg glass-panel rounded-2xl p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-bold text-[#F4F6FF]">Create New Project</h2>
          <button onClick={onClose} className="text-[#A6B0CA] hover:text-white p-1 rounded-lg">
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="mb-4 px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-400/35 text-rose-200 text-xs">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#A6B0CA] mb-1">Project Name</label>
            <input
              type="text"
              required
              minLength={2}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Autonomous Street Perception"
              className="w-full glass-input rounded-xl px-3.5 py-2.5 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#A6B0CA] mb-1">Project Type</label>
            <select
              value={projectType}
              onChange={(e) => setProjectType(e.target.value)}
              className="w-full glass-input rounded-xl px-3.5 py-2.5 text-sm"
            >
              {PROJECT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#A6B0CA] mb-1">Description</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Annotation scope, guidelines, and target model..."
              className="w-full glass-input rounded-xl px-3.5 py-2 text-sm resize-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#A6B0CA] mb-1.5">Annotation Classes / Labels</label>
            <div className="flex gap-2 mb-2">
              <input
                type="text"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addLabel();
                  }
                }}
                placeholder="Add label class..."
                className="flex-1 glass-input rounded-xl px-3 py-2 text-xs"
              />
              <button
                type="button"
                onClick={addLabel}
                className="px-3 py-2 rounded-xl glass-tile text-xs font-semibold text-[#F4F6FF] hover:border-[#28C7E8]/50 flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {labels.map((lbl, idx) => (
                <span
                  key={lbl.name}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs glass-tile"
                >
                  <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: lbl.color }} />
                  <span>{lbl.name}</span>
                  <button
                    type="button"
                    onClick={() => setLabels(labels.filter((_, i) => i !== idx))}
                    className="text-[#A6B0CA] hover:text-rose-300"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl glass-tile text-xs font-semibold text-[#A6B0CA] hover:text-white"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 rounded-xl btn-primary-gradient text-xs font-semibold text-white disabled:opacity-60"
            >
              {submitting ? 'Creating...' : 'Create Project'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
