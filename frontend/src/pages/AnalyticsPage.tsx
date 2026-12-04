import React, { useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiFetch } from '../lib/api';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import type { Project } from '../types/api';

interface AnalyticsPayload {
  completion: { total: number; annotated: number; reviewed: number; rejected: number; rate: number };
  activity_over_time: Array<{ date: string; annotations: number }>;
  class_distribution: Array<{ name: string; samples: number; color: string }>;
  annotator_performance: Array<{
    user_id: number;
    name: string;
    annotations: number;
    approved: number;
    rejected: number;
    acceptance_rate?: number | null;
  }>;
  quality_trends: Array<{ category: string; count: number }>;
  project_comparison: Array<{
    project_id: number;
    name: string;
    total_files: number;
    annotated_files: number;
    reviewed_files: number;
    quality_score: number;
  }>;
  dataset_growth: Array<{ date: string; added: number; cumulative: number }>;
}

export const AnalyticsPage: React.FC = () => {
  const { showToast } = useWorkspaceStore();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectFilter, setProjectFilter] = useState('');
  const [days, setDays] = useState(30);
  const [statusFilter, setStatusFilter] = useState('');
  const [data, setData] = useState<AnalyticsPayload | null>(null);

  useEffect(() => {
    apiFetch<Project[]>('/projects').then(setProjects).catch(() => {});
  }, []);

  useEffect(() => {
    const params = new URLSearchParams({ days: String(days) });
    if (projectFilter) params.set('project_id', projectFilter);
    if (statusFilter) params.set('status', statusFilter);
    apiFetch<AnalyticsPayload>(`/analytics/summary?${params.toString()}`)
      .then(setData)
      .catch((err) => showToast('error', err instanceof Error ? err.message : 'Analytics load failed.'));
  }, [projectFilter, days, statusFilter]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#F4F6FF]">Analytics</h1>
          <p className="text-xs text-[#A6B0CA] mt-0.5">
            Real-time annotation throughput, class balance, annotator acceptance rates, and dataset growth.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <select value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)} className="glass-input rounded-xl px-3 py-2 text-xs">
            <option value="">All Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select value={days} onChange={(e) => setDays(Number(e.target.value))} className="glass-input rounded-xl px-3 py-2 text-xs">
            <option value={7}>Last 7 Days</option>
            <option value={30}>Last 30 Days</option>
            <option value={90}>Last 90 Days</option>
          </select>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="glass-input rounded-xl px-3 py-2 text-xs">
            <option value="">All Statuses</option>
            <option value="unannotated">Unannotated</option>
            <option value="annotated">Annotated</option>
            <option value="reviewed">Reviewed</option>
            <option value="rejected">Rejected</option>
          </select>
        </div>
      </div>

      {/* Completion Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        {[
          ['Total Samples', data?.completion.total ?? 0, '#318BFF'],
          ['Annotated', data?.completion.annotated ?? 0, '#7955F5'],
          ['Reviewed', data?.completion.reviewed ?? 0, '#28D69A'],
          ['Rejected', data?.completion.rejected ?? 0, '#F43F5E'],
          ['Completion Rate', `${data?.completion.rate ?? 0}%`, '#28C7E8'],
        ].map(([label, val, color]) => (
          <div key={String(label)} className="glass-panel rounded-2xl p-4">
            <div className="text-xs text-[#A6B0CA]">{label}</div>
            <div className="text-2xl font-extrabold mt-1" style={{ color: String(color) }}>
              {val}
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Annotation Activity Over Time */}
        <section className="glass-panel rounded-2xl p-5">
          <h2 className="text-sm font-bold text-[#F4F6FF] mb-3">Annotation Activity Over Time</h2>
          <div className="h-56">
            {!data || data.activity_over_time.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-[#A6B0CA]">No activity data in range.</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.activity_over_time}>
                  <CartesianGrid stroke="rgba(150,170,255,0.1)" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="date" tick={{ fill: '#A6B0CA', fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fill: '#A6B0CA', fontSize: 11 }} />
                  <Tooltip contentStyle={{ backgroundColor: '#0B1225', borderColor: 'rgba(150,170,255,0.25)', borderRadius: '12px' }} />
                  <Area type="monotone" dataKey="annotations" stroke="#28C7E8" fill="#28C7E8" fillOpacity={0.22} />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>

        {/* Samples Per Class */}
        <section className="glass-panel rounded-2xl p-5">
          <h2 className="text-sm font-bold text-[#F4F6FF] mb-3">Samples Per Class</h2>
          <div className="h-56">
            {!data || data.class_distribution.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-[#A6B0CA]">No class counts recorded yet.</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.class_distribution}>
                  <CartesianGrid stroke="rgba(150,170,255,0.1)" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="name" tick={{ fill: '#A6B0CA', fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fill: '#A6B0CA', fontSize: 11 }} />
                  <Tooltip contentStyle={{ backgroundColor: '#0B1225', borderColor: 'rgba(150,170,255,0.25)', borderRadius: '12px' }} />
                  <Bar dataKey="samples" radius={[6, 6, 0, 0]}>
                    {data.class_distribution.map((c) => (
                      <Cell key={c.name} fill={c.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>

        {/* Dataset Growth */}
        <section className="glass-panel rounded-2xl p-5">
          <h2 className="text-sm font-bold text-[#F4F6FF] mb-3">Dataset Growth (Cumulative Samples)</h2>
          <div className="h-56">
            {!data || data.dataset_growth.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-[#A6B0CA]">No dataset growth records yet.</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.dataset_growth}>
                  <CartesianGrid stroke="rgba(150,170,255,0.1)" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="date" tick={{ fill: '#A6B0CA', fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fill: '#A6B0CA', fontSize: 11 }} />
                  <Tooltip contentStyle={{ backgroundColor: '#0B1225', borderColor: 'rgba(150,170,255,0.25)', borderRadius: '12px' }} />
                  <Area type="monotone" dataKey="cumulative" stroke="#20D6B0" fill="#20D6B0" fillOpacity={0.22} />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>

        {/* Annotator Performance & Project Comparison */}
        <section className="glass-panel rounded-2xl p-5 space-y-4">
          <h2 className="text-sm font-bold text-[#F4F6FF]">Annotator Performance &amp; Acceptance</h2>
          {!data || data.annotator_performance.length === 0 ? (
            <div className="text-xs text-[#A6B0CA] py-8 text-center">No annotator metrics recorded yet.</div>
          ) : (
            <div className="space-y-2">
              {data.annotator_performance.map((a) => (
                <div key={a.user_id} className="glass-tile rounded-xl p-3 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-bold text-[#F4F6FF]">{a.name}</div>
                    <div className="text-[11px] text-[#A6B0CA]">
                      {a.annotations} annotations • {a.approved} approved • {a.rejected} rejected
                    </div>
                  </div>
                  <span className="px-2.5 py-1 rounded-full bg-[#28D69A]/15 text-[#28D69A] font-semibold">
                    {a.acceptance_rate != null ? `${a.acceptance_rate}%` : 'Pending'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
