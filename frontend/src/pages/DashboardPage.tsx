import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Database,
  FileText,
  Image as ImageIcon,
  MoreVertical,
  Pencil,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CreateProjectModal } from '../components/CreateProjectModal';
import { HeroVisual } from '../components/HeroVisual';
import { apiFetch, fileStreamUrl } from '../lib/api';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import type { DashboardOverview } from '../types/api';

function MiniSparkline({ color, points }: { color: string; points: number[] }) {
  const max = Math.max(...points, 1);
  const w = 96;
  const h = 34;
  const d = points
    .map((v, i) => {
      const x = (i / Math.max(points.length - 1, 1)) * w;
      const y = h - (v / max) * (h - 6) - 3;
      return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');
  const areaD = `${d} L ${w} ${h} L 0 ${h} Z`;
  const gradId = `spark-${color.replace('#', '')}`;

  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="overflow-visible shrink-0">
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.35" />
          <stop offset="100%" stopColor={color} stopOpacity="0.0" />
        </linearGradient>
      </defs>
      <path d={areaD} fill={`url(#${gradId})`} />
      <path d={d} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export const DashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const { setActiveProjectId, setActiveFileId, showToast } = useWorkspaceStore();
  const [days, setDays] = useState<number>(7);
  const [overview, setOverview] = useState<DashboardOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [menuOpenId, setMenuOpenId] = useState<number | null>(null);

  const loadDashboard = async (rangeDays = days) => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<DashboardOverview>(`/dashboard/overview?days=${rangeDays}`);
      setOverview(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard metrics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard(days);
  }, [days]);

  const handleRunQuickQuality = async () => {
    const firstProj = overview?.recent_projects[0];
    if (!firstProj) {
      showToast('info', 'Create a project and import a dataset first.');
      navigate('/projects');
      return;
    }
    try {
      await apiFetch(`/projects/${firstProj.id}/quality/check`, { method: 'POST' });
      showToast('success', `Quality check completed for "${firstProj.name}".`);
      setActiveProjectId(firstProj.id);
      navigate('/quality');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Quality check failed.');
    }
  };

  const seriesValues = overview?.progress_series.map((p) => p.annotated) ?? [];
  const sparkData = seriesValues.length >= 2 ? seriesValues : [0, 0, 0, 0, 0];
  const revSpark =
    (overview?.progress_series.map((p) => p.reviewed) ?? []).length >= 2
      ? overview!.progress_series.map((p) => p.reviewed)
      : [0, 0, 0, 0, 0];

  const qualityPct = overview?.quality_score;
  const ringRadius = 46;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset =
    qualityPct != null ? ringCircumference * (1 - Math.max(0, Math.min(100, qualityPct)) / 100) : ringCircumference;

  return (
    <div className="space-y-5">
      {error && (
        <div className="glass-panel rounded-2xl p-4 border-rose-400/40 text-rose-200 text-xs flex items-center justify-between">
          <span>{error}</span>
          <button onClick={() => loadDashboard(days)} className="underline font-semibold">
            Retry
          </button>
        </div>
      )}

      {/* Row 1: Hero Banner + Quick Actions */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <section className="xl:col-span-8 glass-panel rounded-[22px] p-6 sm:p-7 relative overflow-hidden flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="absolute -left-16 -top-16 w-64 h-64 rounded-full bg-[#7955F5]/20 blur-3xl pointer-events-none" />
          <div className="relative z-10 max-w-md">
            <h1 className="text-2xl sm:text-[28px] font-extrabold text-[#F4F6FF] leading-tight">
              Build Better Datasets.
              <br />
              Power Smarter AI.
            </h1>
            <p className="text-xs sm:text-sm text-[#A6B0CA] mt-2.5 leading-relaxed">
              Annotate, validate and manage your datasets with AI assistance.
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="btn-primary-gradient px-5 py-2.5 rounded-full text-xs sm:text-sm font-semibold text-white flex items-center gap-2 transition"
              >
                <span>Create New Project</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              {overview && overview.total_samples === 0 && (
                <button
                  type="button"
                  onClick={() => navigate('/import')}
                  className="px-4 py-2.5 rounded-full glass-tile text-xs font-semibold text-[#28C7E8] hover:border-[#28C7E8]/50"
                >
                  Import First Dataset
                </button>
              )}
            </div>
          </div>

          <div className="relative z-10 self-center md:self-auto">
            <HeroVisual
              topClasses={overview?.class_distribution.map((c) => ({ name: c.name, color: c.color }))}
            />
          </div>
        </section>

        <section className="xl:col-span-4 glass-panel rounded-[22px] p-5 flex flex-col justify-between">
          <h2 className="text-sm font-bold text-[#F4F6FF] mb-3.5">Quick Actions</h2>
          <div className="grid grid-cols-3 gap-3 flex-1">
            <button
              type="button"
              onClick={() => navigate('/import')}
              className="glass-tile glass-panel-hover rounded-2xl p-3 flex flex-col items-center justify-center text-center gap-2.5"
            >
              <div className="w-10 h-10 rounded-full bg-[#318BFF]/20 border border-[#318BFF]/40 flex items-center justify-center text-[#318BFF]">
                <Upload className="w-4 h-4" />
              </div>
              <span className="text-[11px] font-medium text-[#F4F6FF] leading-tight">Upload Dataset</span>
            </button>

            <button
              type="button"
              onClick={() => navigate('/annotate/image')}
              className="glass-tile glass-panel-hover rounded-2xl p-3 flex flex-col items-center justify-center text-center gap-2.5"
            >
              <div className="w-10 h-10 rounded-full bg-[#7955F5]/20 border border-[#7955F5]/40 flex items-center justify-center text-[#9E7BFF]">
                <Pencil className="w-4 h-4" />
              </div>
              <span className="text-[11px] font-medium text-[#F4F6FF] leading-tight">Start Annotation</span>
            </button>

            <button
              type="button"
              onClick={handleRunQuickQuality}
              className="glass-tile glass-panel-hover rounded-2xl p-3 flex flex-col items-center justify-center text-center gap-2.5"
            >
              <div className="w-10 h-10 rounded-full bg-[#20D6B0]/20 border border-[#20D6B0]/40 flex items-center justify-center text-[#20D6B0]">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <span className="text-[11px] font-medium text-[#F4F6FF] leading-tight">Run Quality Check</span>
            </button>
          </div>
        </section>
      </div>

      {/* Row 2: Four Metric Panels */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="glass-panel glass-panel-hover rounded-2xl p-4 flex items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2.5 mb-2">
              <div className="w-9 h-9 rounded-xl bg-[#318BFF]/20 border border-[#318BFF]/35 flex items-center justify-center text-[#318BFF]">
                <Database className="w-4 h-4" />
              </div>
              <div>
                <div className="text-2xl font-extrabold text-[#F4F6FF] leading-none">
                  {loading ? '—' : overview?.total_projects ?? 0}
                </div>
                <div className="text-[11px] text-[#A6B0CA] mt-1">Total Projects</div>
              </div>
            </div>
            <div className="text-[11px] text-[#28C7E8] font-medium">
              {overview?.total_samples ?? 0} imported samples
            </div>
          </div>
          <MiniSparkline color="#318BFF" points={sparkData} />
        </div>

        <div className="glass-panel glass-panel-hover rounded-2xl p-4 flex items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2.5 mb-2">
              <div className="w-9 h-9 rounded-xl bg-[#7955F5]/20 border border-[#7955F5]/35 flex items-center justify-center text-[#9E7BFF]">
                <ImageIcon className="w-4 h-4" />
              </div>
              <div>
                <div className="text-2xl font-extrabold text-[#F4F6FF] leading-none">
                  {loading ? '—' : overview?.annotated_samples ?? 0}
                </div>
                <div className="text-[11px] text-[#A6B0CA] mt-1">Annotated Samples</div>
              </div>
            </div>
            <div className="text-[11px] text-[#A6B0CA]">
              {overview && overview.total_samples > 0
                ? `${Math.round((overview.annotated_samples / overview.total_samples) * 100)}% of total`
                : 'No samples yet'}
            </div>
          </div>
          <MiniSparkline color="#7955F5" points={sparkData} />
        </div>

        <div className="glass-panel glass-panel-hover rounded-2xl p-4 flex items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2.5 mb-2">
              <div className="w-9 h-9 rounded-xl bg-[#28D69A]/20 border border-[#28D69A]/35 flex items-center justify-center text-[#28D69A]">
                <CheckCircle2 className="w-4 h-4" />
              </div>
              <div>
                <div className="text-2xl font-extrabold text-[#F4F6FF] leading-none">
                  {loading ? '—' : qualityPct != null ? `${qualityPct}%` : '—'}
                </div>
                <div className="text-[11px] text-[#A6B0CA] mt-1">Quality Score</div>
              </div>
            </div>
            <div className="text-[11px] text-[#28D69A]">
              {qualityPct != null ? 'Formula-verified' : 'Import dataset to score'}
            </div>
          </div>
          <MiniSparkline color="#28D69A" points={revSpark} />
        </div>

        <div className="glass-panel glass-panel-hover rounded-2xl p-4 flex items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2.5 mb-2">
              <div className="w-9 h-9 rounded-xl bg-[#28C7E8]/20 border border-[#28C7E8]/35 flex items-center justify-center text-[#28C7E8]">
                <Clock className="w-4 h-4" />
              </div>
              <div>
                <div className="text-2xl font-extrabold text-[#F4F6FF] leading-none">
                  {loading ? '—' : overview?.reviewed_samples ?? 0}
                </div>
                <div className="text-[11px] text-[#A6B0CA] mt-1">Reviewed Samples</div>
              </div>
            </div>
            <div className="text-[11px] text-[#A6B0CA]">
              {overview?.pending_review_count ?? 0} pending review
            </div>
          </div>
          <MiniSparkline color="#28C7E8" points={revSpark} />
        </div>
      </div>

      {/* Row 3: Project Overview + Class Distribution + Dataset Quality */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Project Overview Chart */}
        <section className="lg:col-span-5 glass-panel rounded-[22px] p-5 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-bold text-[#F4F6FF]">Project Overview</h2>
            <select
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
              className="glass-input rounded-lg px-2.5 py-1 text-[11px] text-[#A6B0CA]"
            >
              <option value={7}>Last 7 Days</option>
              <option value={30}>Last 30 Days</option>
            </select>
          </div>

          <div className="flex items-center gap-4 text-[11px] text-[#A6B0CA] mb-2">
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#28C7E8]" /> Annotated
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#7955F5]" /> Reviewed
            </span>
          </div>

          <div className="h-48 w-full">
            {!overview || overview.progress_series.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center text-xs text-[#A6B0CA] border border-dashed border-white/10 rounded-xl p-4">
                <p>No annotation activity yet.</p>
                <p className="text-[11px] mt-1">Import a dataset and create annotations to track progress.</p>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={overview.progress_series} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
                  <defs>
                    <linearGradient id="gradAnn" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#28C7E8" stopOpacity={0.35} />
                      <stop offset="100%" stopColor="#28C7E8" stopOpacity={0.0} />
                    </linearGradient>
                    <linearGradient id="gradRev" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#7955F5" stopOpacity={0.35} />
                      <stop offset="100%" stopColor="#7955F5" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="rgba(150,170,255,0.1)" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="label" tick={{ fill: '#A6B0CA', fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fill: '#A6B0CA', fontSize: 11 }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0B1225',
                      borderColor: 'rgba(150,170,255,0.25)',
                      borderRadius: '12px',
                      fontSize: '12px',
                    }}
                  />
                  <Area type="monotone" dataKey="annotated" stroke="#28C7E8" strokeWidth={2.5} fill="url(#gradAnn)" />
                  <Area type="monotone" dataKey="reviewed" stroke="#7955F5" strokeWidth={2.5} fill="url(#gradRev)" />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>

        {/* Class Distribution Donut */}
        <section className="lg:col-span-3 glass-panel rounded-[22px] p-5 flex flex-col">
          <h2 className="text-sm font-bold text-[#F4F6FF] mb-3">Class Distribution</h2>
          {!overview || overview.class_distribution.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center text-xs text-[#A6B0CA] border border-dashed border-white/10 rounded-xl p-4">
              <p>No annotated classes yet.</p>
              <p className="text-[11px] mt-1">Class distribution calculates automatically from annotations.</p>
            </div>
          ) : (
            <div className="flex items-center gap-2.5 flex-1">
              <div className="relative w-28 h-28 shrink-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={overview.class_distribution}
                      dataKey="count"
                      nameKey="name"
                      innerRadius={32}
                      outerRadius={50}
                      paddingAngle={3}
                    >
                      {overview.class_distribution.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} stroke="none" />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0B1225',
                        borderColor: 'rgba(150,170,255,0.25)',
                        borderRadius: '12px',
                        fontSize: '11px',
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                  <span className="text-base font-extrabold text-[#F4F6FF]">{overview.class_distribution.length}</span>
                  <span className="text-[10px] text-[#A6B0CA]">Classes</span>
                </div>
              </div>

              <div className="flex-1 space-y-1.5 min-w-0">
                {overview.class_distribution.map((c) => (
                  <div key={c.name} className="flex items-center justify-between text-[11px] gap-1.5">
                    <span className="flex items-center gap-1.5 truncate text-[#F4F6FF]">
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: c.color }} />
                      <span className="truncate">{c.name}</span>
                    </span>
                    <span className="font-semibold text-[#A6B0CA] shrink-0">{c.percentage}%</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Dataset Quality Gauge */}
        <section className="lg:col-span-4 glass-panel rounded-[22px] p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-bold text-[#F4F6FF]">Dataset Quality</h2>
            <button onClick={() => navigate('/quality')} className="text-[11px] text-[#28C7E8] hover:underline">
              Details
            </button>
          </div>
          <div className="flex items-center gap-4">
            <div className="relative w-24 h-24 shrink-0 flex items-center justify-center">
              <svg className="w-28 h-28 -rotate-90" viewBox="0 0 110 110">
                <defs>
                  <linearGradient id="qualityRingGrad" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#28C7E8" />
                    <stop offset="100%" stopColor="#28D69A" />
                  </linearGradient>
                </defs>
                <circle cx="55" cy="55" r={ringRadius} fill="none" stroke="rgba(150,170,255,0.14)" strokeWidth="10" />
                <circle
                  cx="55"
                  cy="55"
                  r={ringRadius}
                  fill="none"
                  stroke="url(#qualityRingGrad)"
                  strokeWidth="10"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset}
                />
              </svg>
              <div className="absolute text-center">
                <div className="text-lg font-extrabold text-[#F4F6FF]">
                  {qualityPct != null ? `${qualityPct}%` : 'N/A'}
                </div>
              </div>
            </div>

            <div className="space-y-2 text-xs flex-1 min-w-0">
              {[
                { key: 'valid_annotations', label: 'Valid Annotations' },
                { key: 'no_duplicates', label: 'No Duplicates' },
                { key: 'balanced_classes', label: 'Balanced Classes' },
                { key: 'no_missing_labels', label: 'No Missing Labels' },
              ].map((chk) => {
                const ok = overview?.quality_checks?.[chk.key as keyof typeof overview.quality_checks] ?? true;
                return (
                  <div key={chk.key} className="flex items-center gap-2 truncate">
                    {ok ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#28D69A] shrink-0" />
                    ) : (
                      <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    )}
                    <span className="truncate text-[#F4F6FF]">{chk.label}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </div>

      {/* Row 4: Recent Projects & Annotation Tasks */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Recent Projects */}
        <section className="lg:col-span-7 glass-panel rounded-[22px] p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-bold text-[#F4F6FF]">Recent Projects</h2>
            <button
              type="button"
              onClick={() => navigate('/projects')}
              className="text-xs font-medium text-[#28C7E8] hover:underline flex items-center gap-1"
            >
              View All <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {!overview || overview.recent_projects.length === 0 ? (
            <div className="border border-dashed border-white/15 rounded-2xl p-6 text-center">
              <p className="text-sm font-semibold text-[#F4F6FF]">No projects created yet</p>
              <p className="text-xs text-[#A6B0CA] mt-1 mb-4">
                Create your first Computer Vision or NLP project and import dataset files to begin.
              </p>
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="btn-primary-gradient px-4 py-2 rounded-xl text-xs font-semibold text-white"
              >
                Create Project
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              {overview.recent_projects.map((p) => (
                <div
                  key={p.id}
                  className="glass-tile glass-panel-hover rounded-2xl overflow-hidden flex flex-col relative"
                >
                  <div
                    onClick={() => {
                      setActiveProjectId(p.id);
                      navigate('/projects');
                    }}
                    className="h-24 bg-[#091128] relative cursor-pointer overflow-hidden"
                  >
                    {p.preview_file_id ? (
                      <img
                        src={fileStreamUrl(p.preview_file_id, true)}
                        alt={p.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#13224A] to-[#0B1225]">
                        <FileText className="w-7 h-7 text-[#28C7E8]/60" />
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setMenuOpenId(menuOpenId === p.id ? null : p.id);
                      }}
                      className="absolute top-2 right-2 p-1 rounded-lg bg-black/55 text-white/85 hover:text-white"
                    >
                      <MoreVertical className="w-3.5 h-3.5" />
                    </button>
                    {menuOpenId === p.id && (
                      <div className="absolute right-2 top-9 z-20 w-36 glass-panel rounded-xl p-1.5 shadow-xl text-xs">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveProjectId(p.id);
                            navigate('/annotate/image');
                          }}
                          className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-white/10"
                        >
                          Open Annotator
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveProjectId(p.id);
                            navigate('/import');
                          }}
                          className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-white/10"
                        >
                          Import Files
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="p-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#F4F6FF] truncate">{p.name}</div>
                      <div className="text-[11px] text-[#A6B0CA]">{p.item_count} items</div>
                    </div>
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[#28D69A]/15 text-[#28D69A] border border-[#28D69A]/30 shrink-0">
                      {p.status === 'active' ? 'Active' : 'Archived'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Annotation Tasks */}
        <section className="lg:col-span-5 glass-panel rounded-[22px] p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-bold text-[#F4F6FF]">Annotation Tasks</h2>
              <button
                type="button"
                onClick={() => navigate('/tasks')}
                className="text-xs font-medium text-[#28C7E8] hover:underline flex items-center gap-1"
              >
                View All <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {!overview || overview.pending_tasks.length === 0 ? (
              <div className="border border-dashed border-white/15 rounded-2xl p-6 text-center">
                <p className="text-xs text-[#A6B0CA]">No pending annotation tasks.</p>
                <button
                  type="button"
                  onClick={() => navigate('/tasks')}
                  className="mt-3 px-3.5 py-1.5 rounded-xl glass-tile text-xs font-semibold text-[#F4F6FF]"
                >
                  Create Task
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {overview.pending_tasks.slice(0, 2).map((t) => (
                  <div
                    key={t.id}
                    className="glass-tile rounded-2xl p-3 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-16 h-12 rounded-xl bg-[#091128] overflow-hidden shrink-0 border border-white/10">
                        {t.preview_file_id ? (
                          <img
                            src={fileStreamUrl(t.preview_file_id, true)}
                            alt={t.title}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-[#7955F5]">
                            <CheckCircle2 className="w-5 h-5" />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[#F4F6FF] truncate">{t.title}</div>
                        <div className="text-[11px] text-[#A6B0CA] truncate">Project: {t.project_name}</div>
                        <div className="text-[10px] text-[#A6B0CA] mt-0.5 flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {t.due_date ? `Due ${new Date(t.due_date).toLocaleDateString()}` : `Priority: ${t.priority}`}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setActiveProjectId(t.project_id);
                        if (t.preview_file_id) setActiveFileId(t.preview_file_id);
                        navigate(t.status === 'in_review' ? '/review-queue' : '/annotate/image');
                      }}
                      className="btn-purple-gradient px-3.5 py-2 rounded-full text-xs font-semibold text-white shrink-0 flex items-center gap-1"
                    >
                      <span>{t.status === 'in_review' ? 'Review' : 'Open'}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      <CreateProjectModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(p) => {
          setActiveProjectId(p.id);
          loadDashboard(days);
        }}
      />
    </div>
  );
};
