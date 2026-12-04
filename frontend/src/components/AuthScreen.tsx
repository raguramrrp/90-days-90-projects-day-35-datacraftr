import React, { useState } from 'react';
import { Eye, EyeOff, Lock, Mail, Sparkles, User as UserIcon } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuthStore } from '../store/useAuthStore';
import type { RoleType, User } from '../types/api';

interface AuthResponse {
  access_token: string;
  user: User;
}

export const AuthScreen: React.FC = () => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<RoleType>('Project Manager');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const setAuth = useAuthStore((s) => s.setAuth);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (mode === 'login') {
        const res = await apiFetch<AuthResponse>('/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        setAuth(res.access_token, res.user);
      } else {
        const res = await apiFetch<AuthResponse>('/auth/register', {
          method: 'POST',
          body: JSON.stringify({ email, full_name: fullName, password, global_role: role }),
        });
        setAuth(res.access_token, res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen datacraftr-ambient-bg flex items-center justify-center p-6">
      <div className="w-full max-w-md glass-panel rounded-3xl p-8">
        <div className="flex flex-col items-center text-center mb-7">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#28C7E8] via-[#318BFF] to-[#7955F5] flex items-center justify-center shadow-purple-pill mb-3">
            <Sparkles className="w-6 h-6 text-white" />
          </div>
          <h1 className="text-2xl font-bold tracking-wider text-[#F4F6FF]">DATACRAFTR</h1>
          <p className="text-xs text-[#A6B0CA] tracking-wide mt-1">Annotate • Validate • Train</p>
        </div>

        <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#0B1225]/80 border border-white/10 mb-6">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`py-2 text-sm font-semibold rounded-lg transition ${
              mode === 'login' ? 'nav-pill-active text-white' : 'text-[#A6B0CA] hover:text-white'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError(null);
            }}
            className={`py-2 text-sm font-semibold rounded-lg transition ${
              mode === 'register' ? 'nav-pill-active text-white' : 'text-[#A6B0CA] hover:text-white'
            }`}
          >
            Create Account
          </button>
        </div>

        {error && (
          <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-rose-500/15 border border-rose-400/35 text-rose-200 text-xs">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'register' && (
            <div>
              <label className="block text-xs font-medium text-[#A6B0CA] mb-1.5">Full Name</label>
              <div className="relative">
                <UserIcon className="w-4 h-4 text-[#A6B0CA] absolute left-3.5 top-3" />
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Enter your name"
                  className="w-full glass-input rounded-xl pl-10 pr-3.5 py-2.5 text-sm"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-[#A6B0CA] mb-1.5">Email Address</label>
            <div className="relative">
              <Mail className="w-4 h-4 text-[#A6B0CA] absolute left-3.5 top-3" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@team.org"
                className="w-full glass-input rounded-xl pl-10 pr-3.5 py-2.5 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#A6B0CA] mb-1.5">Password</label>
            <div className="relative">
              <Lock className="w-4 h-4 text-[#A6B0CA] absolute left-3.5 top-3" />
              <input
                type={showPass ? 'text' : 'password'}
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 8 characters"
                className="w-full glass-input rounded-xl pl-10 pr-10 py-2.5 text-sm"
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                className="absolute right-3 top-2.5 text-[#A6B0CA] hover:text-white"
              >
                {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {mode === 'register' && (
            <div>
              <label className="block text-xs font-medium text-[#A6B0CA] mb-1.5">Workspace Role</label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as RoleType)}
                className="w-full glass-input rounded-xl px-3.5 py-2.5 text-sm"
              >
                <option value="Project Manager">Project Manager</option>
                <option value="Annotator">Annotator</option>
                <option value="Reviewer">Reviewer</option>
              </select>
              <p className="text-[11px] text-[#A6B0CA] mt-1">
                First user registered on a fresh installation is granted Administrator access.
              </p>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full btn-primary-gradient text-white font-semibold py-2.5 rounded-xl text-sm transition disabled:opacity-60"
          >
            {loading ? 'Please wait...' : mode === 'login' ? 'Sign In to Workspace' : 'Create Workspace Account'}
          </button>
        </form>
      </div>
    </div>
  );
};
