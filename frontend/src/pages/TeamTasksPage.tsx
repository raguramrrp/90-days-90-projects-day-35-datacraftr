import React, { useEffect, useState } from 'react';
import { MessageSquare, Plus, Send, Trash2, UserPlus, Users } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import type { AnnotationTask, Project, ProjectMember, RoleType, User } from '../types/api';

export const TeamTasksPage: React.FC = () => {
  const { activeProjectId, setActiveProjectId, showToast } = useWorkspaceStore();
  const [projects, setProjects] = useState<Project[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [tasks, setTasks] = useState<AnnotationTask[]>([]);

  // Member add form
  const [memberEmail, setMemberEmail] = useState('');
  const [memberRole, setMemberRole] = useState<RoleType>('Annotator');

  // Task create form
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDesc, setTaskDesc] = useState('');
  const [taskPriority, setTaskPriority] = useState<'low' | 'medium' | 'high' | 'urgent'>('medium');
  const [taskAssigneeId, setTaskAssigneeId] = useState('');
  const [taskDue, setTaskDue] = useState('');
  const [commentInputs, setCommentInputs] = useState<Record<number, string>>({});

  const loadData = async (pid: number | null) => {
    try {
      const [projs, ulist] = await Promise.all([apiFetch<Project[]>('/projects'), apiFetch<User[]>('/auth/users')]);
      setProjects(projs);
      setUsers(ulist);
      const target = pid ?? projs[0]?.id ?? null;
      if (target && target !== pid) setActiveProjectId(target);
      if (target) {
        const [mems, tlist] = await Promise.all([
          apiFetch<ProjectMember[]>(`/projects/${target}/members`),
          apiFetch<AnnotationTask[]>(`/tasks?project_id=${target}`),
        ]);
        setMembers(mems);
        setTasks(tlist);
      } else {
        setMembers([]);
        setTasks([]);
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to load team tasks.');
    }
  };

  useEffect(() => {
    loadData(activeProjectId);
  }, [activeProjectId]);

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId || !memberEmail.trim()) return;
    try {
      await apiFetch(`/projects/${activeProjectId}/members`, {
        method: 'POST',
        body: JSON.stringify({ user_email: memberEmail.trim(), role: memberRole }),
      });
      setMemberEmail('');
      showToast('success', 'Project member updated.');
      loadData(activeProjectId);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not add member.');
    }
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId || !taskTitle.trim()) return;
    try {
      await apiFetch('/tasks', {
        method: 'POST',
        body: JSON.stringify({
          project_id: activeProjectId,
          title: taskTitle.trim(),
          description: taskDesc.trim() || null,
          priority: taskPriority,
          assignee_id: taskAssigneeId ? Number(taskAssigneeId) : null,
          due_date: taskDue ? new Date(taskDue).toISOString() : null,
        }),
      });
      setTaskTitle('');
      setTaskDesc('');
      showToast('success', 'Annotation task created.');
      loadData(activeProjectId);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to create task.');
    }
  };

  const handleStatusChange = async (taskId: number, status: string) => {
    try {
      await apiFetch(`/tasks/${taskId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      loadData(activeProjectId);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to update status.');
    }
  };

  const handleAddComment = async (taskId: number) => {
    const body = (commentInputs[taskId] || '').trim();
    if (!body) return;
    try {
      await apiFetch(`/tasks/${taskId}/comments`, {
        method: 'POST',
        body: JSON.stringify({ body }),
      });
      setCommentInputs((prev) => ({ ...prev, [taskId]: '' }));
      loadData(activeProjectId);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to add comment.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#F4F6FF]">Team &amp; Annotation Tasks</h1>
          <p className="text-xs text-[#A6B0CA] mt-0.5">
            Assign project roles (Administrator, Project Manager, Annotator, Reviewer) and manage collaborative annotation tasks.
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
        {/* Team Membership & Create Task */}
        <div className="lg:col-span-5 space-y-5">
          <section className="glass-panel rounded-2xl p-5 space-y-4">
            <h2 className="text-sm font-bold text-[#F4F6FF] flex items-center gap-2">
              <Users className="w-4 h-4 text-[#28C7E8]" /> Project Members ({members.length})
            </h2>

            <form onSubmit={handleAddMember} className="flex gap-2">
              <input
                type="email"
                required
                value={memberEmail}
                onChange={(e) => setMemberEmail(e.target.value)}
                placeholder="Member email..."
                list="registered-users"
                className="flex-1 glass-input rounded-xl px-3 py-2 text-xs"
              />
              <datalist id="registered-users">
                {users.map((u) => (
                  <option key={u.id} value={u.email}>
                    {u.full_name}
                  </option>
                ))}
              </datalist>
              <select
                value={memberRole}
                onChange={(e) => setMemberRole(e.target.value as RoleType)}
                className="glass-input rounded-xl px-2.5 py-2 text-xs"
              >
                <option value="Annotator">Annotator</option>
                <option value="Reviewer">Reviewer</option>
                <option value="Project Manager">Project Manager</option>
                <option value="Administrator">Administrator</option>
              </select>
              <button
                type="submit"
                disabled={!activeProjectId}
                className="px-3 py-2 rounded-xl btn-primary-gradient text-xs font-semibold text-white"
              >
                <UserPlus className="w-3.5 h-3.5" />
              </button>
            </form>

            <div className="space-y-2 max-h-48 overflow-y-auto">
              {members.map((m) => (
                <div key={m.id} className="glass-tile rounded-xl p-2.5 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-semibold text-[#F4F6FF]">{m.user_name}</div>
                    <div className="text-[11px] text-[#A6B0CA]">{m.user_email}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-full bg-[#7955F5]/20 text-[#C4B5FD] text-[10px] font-semibold">
                      {m.role}
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!activeProjectId) return;
                        await apiFetch(`/projects/${activeProjectId}/members/${m.id}`, { method: 'DELETE' });
                        loadData(activeProjectId);
                      }}
                      className="text-rose-300"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="glass-panel rounded-2xl p-5 space-y-3">
            <h2 className="text-sm font-bold text-[#F4F6FF] flex items-center gap-2">
              <Plus className="w-4 h-4 text-[#28D69A]" /> Create Annotation Task
            </h2>
            <form onSubmit={handleCreateTask} className="space-y-3">
              <input
                type="text"
                required
                value={taskTitle}
                onChange={(e) => setTaskTitle(e.target.value)}
                placeholder="Task title (e.g., Label batch 02 street scenes)"
                className="w-full glass-input rounded-xl px-3 py-2 text-xs"
              />
              <textarea
                rows={2}
                value={taskDesc}
                onChange={(e) => setTaskDesc(e.target.value)}
                placeholder="Instructions..."
                className="w-full glass-input rounded-xl px-3 py-2 text-xs"
              />
              <div className="grid grid-cols-3 gap-2">
                <select
                  value={taskPriority}
                  onChange={(e) => setTaskPriority(e.target.value as any)}
                  className="glass-input rounded-xl px-2 py-2 text-xs"
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
                <select
                  value={taskAssigneeId}
                  onChange={(e) => setTaskAssigneeId(e.target.value)}
                  className="glass-input rounded-xl px-2 py-2 text-xs"
                >
                  <option value="">Unassigned</option>
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.full_name}
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  value={taskDue}
                  onChange={(e) => setTaskDue(e.target.value)}
                  className="glass-input rounded-xl px-2 py-2 text-xs"
                />
              </div>
              <button
                type="submit"
                disabled={!activeProjectId}
                className="w-full py-2 rounded-xl btn-primary-gradient text-xs font-semibold text-white"
              >
                Assign Task
              </button>
            </form>
          </section>
        </div>

        {/* Task Board */}
        <div className="lg:col-span-7 glass-panel rounded-2xl p-5 space-y-4">
          <h2 className="text-sm font-bold text-[#F4F6FF]">Tasks ({tasks.length})</h2>
          {tasks.length === 0 ? (
            <div className="text-center py-10 text-xs text-[#A6B0CA]">No tasks created for this project yet.</div>
          ) : (
            <div className="space-y-3">
              {tasks.map((t) => (
                <div key={t.id} className="glass-tile rounded-xl p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-bold text-[#F4F6FF]">{t.title}</span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] bg-[#7955F5]/20 text-[#C4B5FD] uppercase">
                          {t.priority}
                        </span>
                      </div>
                      {t.description && <p className="text-xs text-[#A6B0CA] mt-1">{t.description}</p>}
                      <div className="text-[11px] text-[#A6B0CA] mt-1">
                        Assignee: {t.assignee_name || 'Unassigned'}
                        {t.due_date ? ` • Due ${new Date(t.due_date).toLocaleDateString()}` : ''}
                      </div>
                    </div>

                    <select
                      value={t.status}
                      onChange={(e) => handleStatusChange(t.id, e.target.value)}
                      className="glass-input rounded-lg px-2.5 py-1 text-xs"
                    >
                      <option value="todo">To Do</option>
                      <option value="in_progress">In Progress</option>
                      <option value="in_review">In Review</option>
                      <option value="completed">Completed</option>
                    </select>
                  </div>

                  {/* Comments */}
                  <div className="border-t border-white/10 pt-2.5 space-y-2">
                    {t.comments_json.map((c) => (
                      <div key={c.id} className="text-[11px] text-[#A6B0CA] flex items-center gap-1.5">
                        <MessageSquare className="w-3 h-3 text-[#28C7E8] shrink-0" />
                        <strong className="text-[#F4F6FF]">{c.author_name}:</strong> {c.body}
                      </div>
                    ))}
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={commentInputs[t.id] || ''}
                        onChange={(e) => setCommentInputs((prev) => ({ ...prev, [t.id]: e.target.value }))}
                        placeholder="Add task comment..."
                        className="flex-1 glass-input rounded-lg px-2.5 py-1 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => handleAddComment(t.id)}
                        className="px-2.5 py-1 rounded-lg glass-tile text-xs text-[#28C7E8]"
                      >
                        <Send className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
