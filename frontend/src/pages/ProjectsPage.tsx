import React, { useEffect, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  Edit3,
  FolderPlus,
  Plus,
  Search,
  Tag,
  Trash2,
  Upload,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { CreateProjectModal } from '../components/CreateProjectModal';
import { apiFetch } from '../lib/api';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import type { Project } from '../types/api';

const PALETTE = ['#28C7E8', '#7955F5', '#20D6B0', '#F59E0B', '#318BFF', '#28D69A', '#EC4899'];

export const ProjectsPage: React.FC = () => {
  const navigate = useNavigate();
  const { activeProjectId, setActiveProjectId, showToast } = useWorkspaceStore();
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<Project | null>(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [newLabelName, setNewLabelName] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<Project | null>(null);

  const fetchProjects = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (typeFilter) params.set('project_type', typeFilter);
      if (statusFilter) params.set('status', statusFilter);
      const list = await apiFetch<Project[]>(`/projects?${params.toString()}`);
      setProjects(list);
      if (!activeProjectId && list.length > 0) {
        setActiveProjectId(list[0].id);
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to load projects.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchProjects();
  }, [search, typeFilter, statusFilter]);

  const selected = projects.find((p) => p.id === activeProjectId) || projects[0] || null;

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    try {
      await apiFetch(`/projects/${editing.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: editName, description: editDesc }),
      });
      showToast('success', 'Project details updated.');
      setEditing(null);
      fetchProjects();
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Update failed.');
    }
  };

  const handleToggleArchive = async (p: Project) => {
    const nextStatus = p.status === 'active' ? 'archived' : 'active';
    try {
      await apiFetch(`/projects/${p.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      showToast('success', `Project ${nextStatus}.`);
      fetchProjects();
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to update status.');
    }
  };

  const handleDelete = async (p: Project) => {
    try {
      await apiFetch(`/projects/${p.id}`, { method: 'DELETE' });
      showToast('success', `Deleted project "${p.name}".`);
      setConfirmDelete(null);
      if (activeProjectId === p.id) setActiveProjectId(null);
      fetchProjects();
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to delete project.');
    }
  };

  const handleAddLabel = async (projectId: number) => {
    const name = newLabelName.trim();
    if (!name) return;
    try {
      const color = PALETTE[(selected?.labels.length || 0) % PALETTE.length];
      await apiFetch(`/projects/${projectId}/labels`, {
        method: 'POST',
        body: JSON.stringify({ name, color }),
      });
      setNewLabelName('');
      showToast('success', `Added label "${name}".`);
      fetchProjects();
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not add label.');
    }
  };

  const handleDeleteLabel = async (projectId: number, labelId: number) => {
    try {
      await apiFetch(`/projects/${projectId}/labels/${labelId}`, { method: 'DELETE' });
      fetchProjects();
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not delete label.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#F4F6FF]">Projects</h1>
          <p className="text-xs text-[#A6B0CA] mt-0.5">
            Manage annotation projects, taxonomy classes, progress, and settings.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="btn-primary-gradient px-4 py-2.5 rounded-xl text-xs font-semibold text-white flex items-center gap-2"
        >
          <FolderPlus className="w-4 h-4" /> New Project
        </button>
      </div>

      {/* Filters */}
      <div className="glass-panel rounded-2xl p-4 flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-[#A6B0CA] absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search projects..."
            className="w-full glass-input rounded-xl pl-9 pr-3 py-2 text-xs"
          />
        </div>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="glass-input rounded-xl px-3 py-2 text-xs"
        >
          <option value="">All Project Types</option>
          <option value="Object Detection">Object Detection</option>
          <option value="Computer Vision">Computer Vision</option>
          <option value="Image Classification">Image Classification</option>
          <option value="Semantic Segmentation">Semantic Segmentation</option>
          <option value="Named Entity Recognition">Named Entity Recognition</option>
          <option value="Sentiment Analysis">Sentiment Analysis</option>
          <option value="Text Classification">Text Classification</option>
          <option value="Natural Language Processing">Natural Language Processing</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="glass-input rounded-xl px-3 py-2 text-xs"
        >
          <option value="">All Statuses</option>
          <option value="active">Active</option>
          <option value="archived">Archived</option>
        </select>
      </div>

      {loading ? (
        <div className="glass-panel rounded-2xl p-8 text-center text-xs text-[#A6B0CA]">Loading projects...</div>
      ) : projects.length === 0 ? (
        <div className="glass-panel rounded-2xl p-10 text-center">
          <p className="text-sm font-semibold text-[#F4F6FF]">No matching projects found</p>
          <p className="text-xs text-[#A6B0CA] mt-1 mb-4">Create a new dataset project to get started.</p>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="btn-primary-gradient px-4 py-2 rounded-xl text-xs font-semibold text-white"
          >
            Create Project
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Project cards */}
          <div className="lg:col-span-7 space-y-3">
            {projects.map((p) => {
              const pct = p.total_files > 0 ? Math.round((p.annotated_files / p.total_files) * 100) : 0;
              const isSelected = selected?.id === p.id;
              return (
                <div
                  key={p.id}
                  onClick={() => setActiveProjectId(p.id)}
                  className={`glass-panel rounded-2xl p-4 cursor-pointer transition border ${
                    isSelected ? 'border-[#28C7E8]/60' : 'border-white/15 hover:border-white/30'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-bold text-[#F4F6FF]">{p.name}</h3>
                        <span className="px-2 py-0.5 rounded-full text-[10px] bg-[#7955F5]/20 text-[#C4B5FD] border border-[#7955F5]/30">
                          {p.project_type}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            p.status === 'active'
                              ? 'bg-[#28D69A]/15 text-[#28D69A]'
                              : 'bg-slate-500/20 text-slate-300'
                          }`}
                        >
                          {p.status}
                        </span>
                      </div>
                      <p className="text-xs text-[#A6B0CA] mt-1">{p.description || 'No description provided.'}</p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        title="Edit Project"
                        onClick={() => {
                          setEditing(p);
                          setEditName(p.name);
                          setEditDesc(p.description || '');
                        }}
                        className="p-1.5 rounded-lg glass-tile text-[#A6B0CA] hover:text-white"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        title={p.status === 'active' ? 'Archive Project' : 'Restore Project'}
                        onClick={() => handleToggleArchive(p)}
                        className="p-1.5 rounded-lg glass-tile text-[#A6B0CA] hover:text-white"
                      >
                        {p.status === 'active' ? (
                          <Archive className="w-3.5 h-3.5" />
                        ) : (
                          <ArchiveRestore className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        title="Delete Project"
                        onClick={() => setConfirmDelete(p)}
                        className="p-1.5 rounded-lg glass-tile text-rose-300 hover:bg-rose-500/20"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-3">
                    <div className="flex justify-between text-[11px] text-[#A6B0CA] mb-1">
                      <span>
                        {p.annotated_files} / {p.total_files} samples annotated ({p.reviewed_files} reviewed)
                      </span>
                      <span>{pct}%</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-[#28C7E8] to-[#7955F5]"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Selected project label & quick actions */}
          {selected && (
            <div className="lg:col-span-5 glass-panel rounded-2xl p-5 space-y-4 h-fit">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-bold text-[#F4F6FF]">{selected.name} — Labels &amp; Actions</h2>
                  <p className="text-[11px] text-[#A6B0CA]">
                    Quality Score: {selected.quality_score != null ? `${selected.quality_score}%` : 'N/A'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setActiveProjectId(selected.id);
                    navigate('/import');
                  }}
                  className="px-3 py-1.5 rounded-xl btn-primary-gradient text-xs font-semibold text-white flex items-center gap-1.5"
                >
                  <Upload className="w-3.5 h-3.5" /> Add Files
                </button>
              </div>

              <div>
                <div className="flex items-center gap-2 mb-2">
                  <Tag className="w-3.5 h-3.5 text-[#28C7E8]" />
                  <span className="text-xs font-semibold text-[#F4F6FF]">Defined Classes ({selected.labels.length})</span>
                </div>
                <div className="flex gap-2 mb-3">
                  <input
                    type="text"
                    value={newLabelName}
                    onChange={(e) => setNewLabelName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddLabel(selected.id);
                      }
                    }}
                    placeholder="New class name..."
                    className="flex-1 glass-input rounded-xl px-3 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => handleAddLabel(selected.id)}
                    className="px-3 py-1.5 rounded-xl glass-tile text-xs font-semibold text-white flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add
                  </button>
                </div>

                <div className="flex flex-wrap gap-2">
                  {selected.labels.length === 0 ? (
                    <span className="text-xs text-[#A6B0CA]">No classes defined yet.</span>
                  ) : (
                    selected.labels.map((lbl) => (
                      <span
                        key={lbl.id}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full glass-tile text-xs"
                      >
                        <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: lbl.color }} />
                        <span>{lbl.name}</span>
                        <button
                          type="button"
                          onClick={() => handleDeleteLabel(selected.id, lbl.id)}
                          className="text-[#A6B0CA] hover:text-rose-300"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </span>
                    ))
                  )}
                </div>
              </div>

              <div className="pt-2 border-t border-white/10 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setActiveProjectId(selected.id);
                    navigate('/annotate/image');
                  }}
                  className="py-2 rounded-xl glass-tile text-xs font-semibold text-[#F4F6FF] hover:border-[#28C7E8]/40"
                >
                  Image Workspace
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveProjectId(selected.id);
                    navigate('/annotate/text');
                  }}
                  className="py-2 rounded-xl glass-tile text-xs font-semibold text-[#F4F6FF] hover:border-[#7955F5]/40"
                >
                  Text Workspace
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <CreateProjectModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(p) => {
          setActiveProjectId(p.id);
          fetchProjects();
        }}
      />

      {/* Edit Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
          <form onSubmit={handleSaveEdit} className="w-full max-w-md glass-panel rounded-2xl p-6 space-y-4">
            <h3 className="text-base font-bold text-[#F4F6FF]">Edit Project</h3>
            <input
              type="text"
              required
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="w-full glass-input rounded-xl px-3.5 py-2 text-sm"
            />
            <textarea
              rows={3}
              value={editDesc}
              onChange={(e) => setEditDesc(e.target.value)}
              className="w-full glass-input rounded-xl px-3.5 py-2 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-4 py-2 rounded-xl glass-tile text-xs text-[#A6B0CA]"
              >
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-xl btn-primary-gradient text-xs font-semibold text-white">
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Confirm Delete Modal */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm glass-panel rounded-2xl p-6 space-y-4">
            <h3 className="text-base font-bold text-rose-200">Delete Project?</h3>
            <p className="text-xs text-[#A6B0CA]">
              This will permanently delete <strong>{confirmDelete.name}</strong> and all its files, annotations, versions, and tasks.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="px-4 py-2 rounded-xl glass-tile text-xs text-[#A6B0CA]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleDelete(confirmDelete)}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
