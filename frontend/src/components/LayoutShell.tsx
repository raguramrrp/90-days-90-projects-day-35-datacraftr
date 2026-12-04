import React, { useEffect, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Bell,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  Download,
  FileText,
  FolderKanban,
  GitBranch,
  Home,
  Image as ImageIcon,
  Layers,
  ListChecks,
  LogOut,
  Menu,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuthStore } from '../store/useAuthStore';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import type { DashboardOverview } from '../types/api';

interface SearchResults {
  projects: Array<{ id: number; name: string; project_type: string }>;
  files: Array<{ id: number; filename: string; project_id: number; modality: string }>;
  tasks: Array<{ id: number; title: string; project_id: number; status: string }>;
}

const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: Home },
  { to: '/projects', label: 'Projects', icon: FolderKanban },
  { to: '/import', label: 'Import Dataset', icon: Upload },
  { to: '/annotate/image', label: 'Image Annotation', icon: ImageIcon },
  { to: '/annotate/text', label: 'Text Annotation', icon: FileText },
  { to: '/ai-suggestions', label: 'AI Suggestions', icon: Cpu },
  { to: '/review-queue', label: 'Review Queue', icon: CheckCircle2, badgeKey: 'review' as const },
  { to: '/quality', label: 'Dataset Quality', icon: ShieldCheck },
  { to: '/analytics', label: 'Analytics', icon: BarChart3 },
  { to: '/tasks', label: 'Team Tasks', icon: Users },
  { to: '/versions', label: 'Dataset Versions', icon: GitBranch },
  { to: '/exports', label: 'Export Centre', icon: Download },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export const LayoutShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, logout } = useAuthStore();
  const { toast, clearToast, setActiveProjectId, setActiveFileId } = useWorkspaceStore();
  const navigate = useNavigate();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResults | null>(null);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [overview, setOverview] = useState<DashboardOverview | null>(null);

  useEffect(() => {
    apiFetch<DashboardOverview>('/dashboard/overview?days=7')
      .then(setOverview)
      .catch(() => {});
  }, []);

  useEffect(() => {
    const trimmed = searchTerm.trim();
    if (!trimmed) {
      setSearchResults(null);
      return;
    }
    const timer = setTimeout(() => {
      apiFetch<SearchResults>(`/search?q=${encodeURIComponent(trimmed)}`)
        .then(setSearchResults)
        .catch(() => setSearchResults(null));
    }, 220);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const pendingReviews = overview?.pending_review_count ?? 0;
  const activities = overview?.recent_activity ?? [];

  const SidebarContent = (
    <div className="flex flex-col h-full justify-between p-4">
      <div>
        {/* Brand mark */}
        <div className="flex items-center gap-3 px-2 py-2.5 mb-4">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#28C7E8] via-[#318BFF] to-[#7955F5] flex items-center justify-center shadow-purple-pill shrink-0">
            <Layers className="w-5 h-5 text-white" />
          </div>
          <div className="min-w-0">
            <div className="text-[15px] font-extrabold tracking-wider text-[#F4F6FF] leading-tight">
              DATACRAFTR
            </div>
            <div className="text-[11px] text-[#A6B0CA] tracking-tight">Annotate • Validate • Train</div>
          </div>
        </div>

        {/* Navigation links */}
        <nav className="space-y-1 overflow-y-auto max-h-[calc(100vh-270px)] pr-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) =>
                  `flex items-center justify-between px-3.5 py-2 rounded-xl text-[13px] font-medium transition-all ${
                    isActive
                      ? 'nav-pill-active text-white'
                      : 'text-[#A6B0CA] hover:text-[#F4F6FF] hover:bg-white/[0.05]'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <span className="flex items-center gap-2.5 truncate">
                      <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-[#A6B0CA]'}`} />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.badgeKey === 'review' && pendingReviews > 0 ? (
                      <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-rose-500 text-white">
                        {pendingReviews}
                      </span>
                    ) : isActive ? (
                      <ChevronRight className="w-3.5 h-3.5 text-white/80 shrink-0" />
                    ) : null}
                  </>
                )}
              </NavLink>
            );
          })}
        </nav>
      </div>

      {/* Bottom Workspace Engine Card matching reference silhouette */}
      <div className="mt-4 p-4 rounded-2xl glass-tile border border-[#7955F5]/30 text-center">
        <div className="w-8 h-8 mx-auto mb-2 rounded-lg bg-[#7955F5]/25 border border-[#7955F5]/40 flex items-center justify-center">
          <Sparkles className="w-4 h-4 text-[#28C7E8]" />
        </div>
        <div className="text-xs font-bold text-[#F4F6FF]">Local AI &amp; Storage</div>
        <div className="text-[11px] text-[#A6B0CA] mt-0.5 mb-3">Inspect model weights &amp; disk usage</div>
        <button
          type="button"
          onClick={() => navigate('/settings')}
          className="w-full py-2 px-3 rounded-xl btn-purple-gradient text-xs font-semibold text-white flex items-center justify-center gap-1.5"
        >
          <span>Engine Status</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen datacraftr-ambient-bg flex p-3 lg:p-5 gap-4 lg:gap-6">
      {/* Desktop Fixed Curved Left Glass Sidebar */}
      <aside className="hidden lg:block w-[245px] shrink-0">
        <div className="sticky top-5 h-[calc(100vh-2.5rem)] glass-panel rounded-[26px]">
          {SidebarContent}
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 h-full glass-panel rounded-r-[26px]">{SidebarContent}</div>
          <div className="flex-1 bg-black/60" onClick={() => setMobileOpen(false)} />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col gap-5">
        {/* Top Header */}
        <header className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 flex-1 max-w-xl relative">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2.5 rounded-xl glass-panel text-[#A6B0CA] hover:text-white"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#A6B0CA] absolute left-4 top-3" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search projects, datasets, files..."
                className="w-full glass-input rounded-2xl pl-11 pr-8 py-2.5 text-sm"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchTerm('');
                    setSearchResults(null);
                  }}
                  className="absolute right-3 top-2.5 text-[#A6B0CA] hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              )}

              {searchResults && (
                <div className="absolute left-0 right-0 top-12 z-40 glass-panel rounded-2xl p-3 space-y-2 shadow-2xl">
                  {searchResults.projects.length === 0 &&
                  searchResults.files.length === 0 &&
                  searchResults.tasks.length === 0 ? (
                    <div className="text-xs text-[#A6B0CA] px-2 py-2">No matching records found.</div>
                  ) : (
                    <>
                      {searchResults.projects.map((p) => (
                        <button
                          key={`p-${p.id}`}
                          type="button"
                          onClick={() => {
                            setActiveProjectId(p.id);
                            setSearchTerm('');
                            setSearchResults(null);
                            navigate('/projects');
                          }}
                          className="w-full text-left px-3 py-2 rounded-xl hover:bg-white/[0.06] flex items-center justify-between text-xs"
                        >
                          <span className="font-semibold text-[#F4F6FF]">{p.name}</span>
                          <span className="text-[#28C7E8]">{p.project_type}</span>
                        </button>
                      ))}
                      {searchResults.files.map((f) => (
                        <button
                          key={`f-${f.id}`}
                          type="button"
                          onClick={() => {
                            setActiveProjectId(f.project_id);
                            setActiveFileId(f.id);
                            setSearchTerm('');
                            setSearchResults(null);
                            navigate(f.modality === 'image' ? '/annotate/image' : '/annotate/text');
                          }}
                          className="w-full text-left px-3 py-2 rounded-xl hover:bg-white/[0.06] flex items-center justify-between text-xs"
                        >
                          <span className="text-[#F4F6FF]">{f.filename}</span>
                          <span className="text-[#A6B0CA] uppercase">{f.modality}</span>
                        </button>
                      ))}
                      {searchResults.tasks.map((t) => (
                        <button
                          key={`t-${t.id}`}
                          type="button"
                          onClick={() => {
                            setActiveProjectId(t.project_id);
                            setSearchTerm('');
                            setSearchResults(null);
                            navigate('/tasks');
                          }}
                          className="w-full text-left px-3 py-2 rounded-xl hover:bg-white/[0.06] flex items-center justify-between text-xs"
                        >
                          <span className="text-[#F4F6FF] flex items-center gap-1.5">
                            <ListChecks className="w-3.5 h-3.5 text-[#7955F5]" /> {t.title}
                          </span>
                          <span className="text-[#A6B0CA]">{t.status}</span>
                        </button>
                      ))}
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Right Header Controls */}
          <div className="flex items-center gap-3 relative">
            <div className="relative">
              <button
                type="button"
                aria-label="Notifications"
                onClick={() => {
                  setNotifOpen((v) => !v);
                  setProfileOpen(false);
                }}
                className="relative p-2.5 rounded-xl glass-panel text-[#A6B0CA] hover:text-white"
              >
                <Bell className="w-4 h-4" />
                {(pendingReviews > 0 || activities.length > 0) && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-rose-500 text-[10px] font-bold text-white flex items-center justify-center">
                    {Math.min(9, pendingReviews || activities.length)}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 top-12 w-80 z-40 glass-panel rounded-2xl p-4 shadow-2xl">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-xs font-bold text-[#F4F6FF]">Recent Workspace Activity</span>
                    <button onClick={() => setNotifOpen(false)} className="text-[#A6B0CA] hover:text-white">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {activities.length === 0 ? (
                    <p className="text-xs text-[#A6B0CA]">No activity recorded yet.</p>
                  ) : (
                    <div className="space-y-2 max-h-64 overflow-y-auto">
                      {activities.slice(0, 6).map((act) => (
                        <div key={act.id} className="p-2.5 rounded-xl glass-tile text-xs">
                          <div className="text-[#F4F6FF] font-medium">{act.summary}</div>
                          <div className="text-[11px] text-[#A6B0CA] mt-0.5">
                            {act.user_name} • {new Date(act.created_at).toLocaleString()}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileOpen((v) => !v);
                  setNotifOpen(false);
                }}
                className="flex items-center gap-2.5 px-3 py-1.5 rounded-2xl glass-panel hover:border-white/30"
              >
                <div className="w-7 h-7 rounded-full bg-gradient-to-br from-[#318BFF] to-[#7955F5] flex items-center justify-center text-xs font-bold text-white">
                  {user?.full_name?.slice(0, 2).toUpperCase() || 'DC'}
                </div>
                <div className="hidden sm:block text-left">
                  <div className="text-xs font-semibold text-[#F4F6FF] leading-tight">
                    {user?.full_name || 'Developer'}
                  </div>
                  <div className="text-[10px] text-[#A6B0CA]">{user?.global_role || 'Member'}</div>
                </div>
                <ChevronDown className="w-3.5 h-3.5 text-[#A6B0CA]" />
              </button>

              {profileOpen && (
                <div className="absolute right-0 top-12 w-52 z-40 glass-panel rounded-2xl p-2 shadow-2xl">
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      navigate('/settings');
                    }}
                    className="w-full text-left px-3 py-2 rounded-xl text-xs text-[#F4F6FF] hover:bg-white/[0.06] flex items-center gap-2"
                  >
                    <Settings className="w-3.5 h-3.5 text-[#28C7E8]" /> Profile &amp; Settings
                  </button>
                  <button
                    type="button"
                    onClick={logout}
                    className="w-full text-left px-3 py-2 rounded-xl text-xs text-rose-300 hover:bg-rose-500/15 flex items-center gap-2"
                  >
                    <LogOut className="w-3.5 h-3.5" /> Sign Out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Global Toast */}
        {toast && (
          <div
            className={`fixed bottom-5 right-5 z-50 px-4 py-3 rounded-2xl glass-panel border text-xs font-medium flex items-center gap-3 shadow-2xl ${
              toast.type === 'error'
                ? 'border-rose-400/50 text-rose-200'
                : toast.type === 'success'
                ? 'border-emerald-400/50 text-emerald-200'
                : 'border-[#28C7E8]/50 text-[#F4F6FF]'
            }`}
          >
            <span>{toast.message}</span>
            <button onClick={clearToast} className="text-white/70 hover:text-white">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Routed Page Content */}
        <main className="flex-1 min-w-0">{children}</main>
      </div>
    </div>
  );
};
