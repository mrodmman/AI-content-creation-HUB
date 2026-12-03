import React, { useState } from 'react';
import { Eye, EyeOff, Lock, Sparkles } from 'lucide-react';
import type { AuthStatus } from '../../shared/types';
import { api } from '../lib/api';
import { Button, Input } from './ui/primitives';

interface LoginScreenProps {
  authStatus: AuthStatus | null;
  onAuthenticated: () => Promise<void>;
}

export function LoginScreen({ authStatus, onAuthenticated }: LoginScreenProps) {
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim()) {
      setError('Enter your Studio password to continue.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await api.login(password);
      setPassword('');
      await onAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-12 text-slate-100">
      <div className="studio-panel w-full max-w-md rounded-2xl border border-slate-700/70 p-7">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600 to-blue-500 text-white shadow-lg shadow-violet-900/40">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-display text-lg font-bold tracking-tight text-white">
              Kraken Creator Studio
            </h1>
            <p className="text-xs text-slate-400">Private AI Media Hub</p>
          </div>
        </div>

        {authStatus && !authStatus.passwordConfigured ? (
          <div className="mt-6 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-100">
            <p className="font-semibold text-amber-200">Studio password not set yet</p>
            <p className="mt-1.5 leading-relaxed text-amber-100/90">
              Set the <code className="rounded bg-black/40 px-1.5 py-0.5 font-mono">STUDIO_PASSWORD</code>{' '}
              secret on your Cloudflare Worker using PowerShell:
            </p>
            <pre className="mt-2.5 overflow-x-auto rounded-lg border border-amber-500/20 bg-black/45 p-2.5 font-mono text-[11px] text-slate-100">
              npx wrangler secret put STUDIO_PASSWORD --name ai-content-creation-hub
            </pre>
            <p className="mt-2 text-amber-200/80">Then refresh this page to sign in.</p>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="studio-password"
                className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-slate-300"
              >
                <Lock className="h-3.5 w-3.5 text-violet-400" />
                Studio Password
              </label>
              <div className="relative">
                <Input
                  id="studio-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  autoFocus
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your studio password"
                  className="bg-[#0c0f17] pr-10 text-white caret-violet-400 placeholder:text-slate-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-white cursor-pointer"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {error && (
              <div className="rounded-lg border border-rose-500/35 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
                {error}
              </div>
            )}

            <Button type="submit" variant="primary" size="lg" loading={submitting} className="w-full">
              Unlock Studio
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}
