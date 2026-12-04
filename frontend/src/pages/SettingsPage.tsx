import React, { useEffect, useState } from 'react';
import { Cpu, Download, HardDrive, Keyboard, Save, Trash2, User as UserIcon } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuthStore } from '../store/useAuthStore';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import type { User } from '../types/api';

interface SystemInfo {
  storage: { backend: string; local_root: string; usage_bytes: number; usage_mb: number; max_upload_mb: number };
  database: { dialect: string; projects: number; files: number; annotations: number };
  ai: {
    device: string;
    allow_model_download: boolean;
    confidence_threshold: number;
    models: Record<string, { name: string; weights_cached: boolean; ready: boolean }>;
  };
  shortcuts: Array<{ key: string; action: string }>;
}

export const SettingsPage: React.FC = () => {
  const { user, token, setUser, logout } = useAuthStore();
  const { showToast } = useWorkspaceStore();

  const [fullName, setFullName] = useState(user?.full_name || '');
  const [defaultTool, setDefaultTool] = useState<string>(String(user?.preferences_json?.default_tool || 'bbox'));
  const [autoAdvance, setAutoAdvance] = useState<boolean>(Boolean(user?.preferences_json?.auto_advance ?? true));
  const [sysInfo, setSysInfo] = useState<SystemInfo | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    apiFetch<SystemInfo>('/settings/system').then(setSysInfo).catch(() => {});
  }, []);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const updated = await apiFetch<User>('/auth/me', {
        method: 'PATCH',
        body: JSON.stringify({
          full_name: fullName,
          preferences_json: { default_tool: defaultTool, auto_advance: autoAdvance },
        }),
      });
      setUser(updated);
      showToast('success', 'Profile & annotation preferences saved.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Save failed.');
    }
  };

  const handleExportUserData = async () => {
    try {
      const base = import.meta.env.VITE_API_BASE_URL || '/api/v1';
      const res = await fetch(`${base}/auth/me/export`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `datacraftr_user_${user?.id}_data.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('success', 'Downloaded your personal workspace data JSON.');
    } catch {
      showToast('error', 'Failed to export user data.');
    }
  };

  const handleDeleteAccount = async () => {
    try {
      await apiFetch('/auth/me', { method: 'DELETE' });
      logout();
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Account deletion failed.');
      setConfirmDelete(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-[#F4F6FF]">Settings &amp; Privacy</h1>
        <p className="text-xs text-[#A6B0CA] mt-0.5">
          Manage profile, annotation defaults, keyboard shortcuts, storage metrics, AI configuration, and privacy controls.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Profile & Preferences */}
        <form onSubmit={handleSaveProfile} className="lg:col-span-6 glass-panel rounded-2xl p-5 space-y-4">
          <h2 className="text-sm font-bold text-[#F4F6FF] flex items-center gap-2">
            <UserIcon className="w-4 h-4 text-[#28C7E8]" /> Profile &amp; Annotation Preferences
          </h2>

          <div>
            <label className="block text-xs text-[#A6B0CA] mb-1">Full Name</label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full glass-input rounded-xl px-3.5 py-2 text-xs"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[#A6B0CA] mb-1">Email</label>
              <input type="text" disabled value={user?.email || ''} className="w-full glass-input rounded-xl px-3 py-2 text-xs opacity-65" />
            </div>
            <div>
              <label className="block text-xs text-[#A6B0CA] mb-1">Role</label>
              <input type="text" disabled value={user?.global_role || ''} className="w-full glass-input rounded-xl px-3 py-2 text-xs opacity-65" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[#A6B0CA] mb-1">Default Image Tool</label>
              <select value={defaultTool} onChange={(e) => setDefaultTool(e.target.value)} className="w-full glass-input rounded-xl px-3 py-2 text-xs">
                <option value="bbox">Bounding Box</option>
                <option value="polygon">Polygon</option>
                <option value="point">Point</option>
                <option value="mask">Segmentation Mask</option>
              </select>
            </div>
            <label className="flex items-center gap-2 text-xs pt-5 cursor-pointer">
              <input type="checkbox" checked={autoAdvance} onChange={(e) => setAutoAdvance(e.target.checked)} className="accent-[#7955F5]" />
              Auto-advance after review
            </label>
          </div>

          <button type="submit" className="btn-primary-gradient px-4 py-2 rounded-xl text-xs font-semibold text-white flex items-center gap-1.5">
            <Save className="w-3.5 h-3.5" /> Save Preferences
          </button>
        </form>

        {/* Storage & AI Engine */}
        <div className="lg:col-span-6 space-y-5">
          <section className="glass-panel rounded-2xl p-5 space-y-3 text-xs">
            <h2 className="text-sm font-bold text-[#F4F6FF] flex items-center gap-2">
              <HardDrive className="w-4 h-4 text-[#20D6B0]" /> Storage &amp; Database Information
            </h2>
            {sysInfo ? (
              <div className="grid grid-cols-2 gap-3">
                <div className="glass-tile rounded-xl p-3">
                  <div className="text-[#A6B0CA]">Storage Backend</div>
                  <div className="font-bold text-[#F4F6FF] mt-0.5 uppercase">{sysInfo.storage.backend}</div>
                  <div className="text-[11px] text-[#A6B0CA] mt-1">{sysInfo.storage.usage_mb} MB used</div>
                </div>
                <div className="glass-tile rounded-xl p-3">
                  <div className="text-[#A6B0CA]">Database Dialect</div>
                  <div className="font-bold text-[#F4F6FF] mt-0.5 uppercase">{sysInfo.database.dialect}</div>
                  <div className="text-[11px] text-[#A6B0CA] mt-1">
                    {sysInfo.database.projects} projects • {sysInfo.database.files} files • {sysInfo.database.annotations} annotations
                  </div>
                </div>
              </div>
            ) : (
              <div className="text-[#A6B0CA]">Loading system metrics...</div>
            )}
          </section>

          <section className="glass-panel rounded-2xl p-5 space-y-3 text-xs">
            <h2 className="text-sm font-bold text-[#F4F6FF] flex items-center gap-2">
              <Cpu className="w-4 h-4 text-[#7955F5]" /> Local AI Model Configuration
            </h2>
            {sysInfo && (
              <div className="space-y-2">
                <div className="text-[#A6B0CA]">
                  Device: <strong className="text-[#F4F6FF] uppercase">{sysInfo.ai.device}</strong> • Auto-Download:{' '}
                  <strong className="text-[#F4F6FF]">{sysInfo.ai.allow_model_download ? 'Enabled' : 'Disabled (Offline Safe)'}</strong>
                </div>
                {Object.entries(sysInfo.ai.models).map(([k, m]) => (
                  <div key={k} className="glass-tile rounded-xl p-2.5 flex items-center justify-between">
                    <span className="truncate">{m.name}</span>
                    <span className={m.weights_cached ? 'text-[#28D69A]' : 'text-amber-300'}>
                      {m.weights_cached ? 'Cached' : 'Not Cached'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Keyboard Shortcuts */}
        <section className="lg:col-span-6 glass-panel rounded-2xl p-5">
          <h2 className="text-sm font-bold text-[#F4F6FF] mb-3 flex items-center gap-2">
            <Keyboard className="w-4 h-4 text-[#28C7E8]" /> Keyboard Shortcut Reference
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
            {(sysInfo?.shortcuts || []).map((s) => (
              <div key={s.key} className="glass-tile rounded-xl px-3 py-2 flex items-center justify-between">
                <span className="text-[#A6B0CA]">{s.action}</span>
                <kbd className="px-2 py-0.5 rounded bg-[#070B18] border border-white/20 text-[11px] font-mono text-[#28C7E8]">
                  {s.key}
                </kbd>
              </div>
            ))}
          </div>
        </section>

        {/* Privacy & Data Governance */}
        <section className="lg:col-span-6 glass-panel rounded-2xl p-5 space-y-4">
          <h2 className="text-sm font-bold text-[#F4F6FF]">Privacy &amp; Data Management</h2>
          <p className="text-xs text-[#A6B0CA]">
            DATACRAFTR stores dataset contents locally and does not send uploaded documents or images to third-party APIs.
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={handleExportUserData}
              className="px-4 py-2 rounded-xl glass-tile text-xs font-semibold text-[#28C7E8] flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" /> Export My User Data (JSON)
            </button>
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="px-4 py-2 rounded-xl bg-rose-500/15 border border-rose-400/35 text-xs font-semibold text-rose-300 flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" /> Delete My Account
            </button>
          </div>
        </section>
      </div>

      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm glass-panel rounded-2xl p-6 space-y-4">
            <h3 className="text-base font-bold text-rose-200">Delete Your Account?</h3>
            <p className="text-xs text-[#A6B0CA]">This permanently removes your user account and profile preferences.</p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setConfirmDelete(false)} className="px-4 py-2 rounded-xl glass-tile text-xs">
                Cancel
              </button>
              <button onClick={handleDeleteAccount} className="px-4 py-2 rounded-xl bg-rose-600 text-xs font-semibold text-white">
                Delete Account
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
