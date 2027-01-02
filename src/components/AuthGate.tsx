import React, { useEffect, useState } from 'react';
import {
  Lock,
  ShieldCheck,
  ArrowRight,
  Mail,
  Eye,
  EyeOff,
  UserPlus,
} from 'lucide-react';
import { setLocalSession, signInWithGoogle, type LocalSessionUser } from '../lib/firebase.ts';
import { ForgotPasswordPage } from './PasswordPages.tsx';
import { LegalLinks } from './LegalLinks.tsx';
import { MultiverseLogo } from './MultiverseBranding.tsx';
import { AgencyMark, useHostBrand } from './customer/AgencyMark.tsx';
import { LanguagePicker } from '../i18n/LanguagePicker.tsx';

export function AuthGate({ errorMessage }: { errorMessage?: string | null }) {
  // On the address of an agency people sign in to work with that agency. They see its name, not ours.
  const host = useHostBrand();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Owner setup is only offered at /?setup=owner, and only until an owner exists.
  const [setupRequired, setSetupRequired] = useState(false);
  const [setupTokenRequired, setSetupTokenRequired] = useState(false);
  const [setupToken, setSetupToken] = useState('');
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [setupDisplayName, setSetupDisplayName] = useState('');
  const [setupUsername, setSetupUsername] = useState('');
  const [setupBusinessName, setSetupBusinessName] = useState('');
  const [setupConfirmPassword, setSetupConfirmPassword] = useState('');

  const [forgot, setForgot] = useState(false);
  const [resetAvailable, setResetAvailable] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [googleSigningIn, setGoogleSigningIn] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/config')
      .then((res) => (res.ok ? res.json() : null))
      .then((cfg) => {
        if (active && cfg) setResetAvailable(cfg.passwordResetAvailable !== false);
        if (active && cfg && new URLSearchParams(window.location.search).get('setup') === 'owner') {
          setSetupRequired(Boolean(cfg.ownerSetupAvailable));
          setSetupTokenRequired(Boolean(cfg.ownerSetupTokenRequired));
        }
      })
      .catch(() => {
        // Keep standard login form visible if config probe fails
      });
    return () => {
      active = false;
    };
  }, []);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    if (!identifier.trim() || !password) {
      setLocalError('Please enter your email or username and password.');
      return;
    }

    const isCreatingAccount = setupRequired || authMode === 'signup';
    if (isCreatingAccount) {
      if (password.length < 8) {
        setLocalError('Password must be at least 8 characters.');
        return;
      }
      if (password !== setupConfirmPassword) {
        setLocalError('Passwords do not match.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const endpoint = setupRequired
        ? '/api/auth/setup'
        : authMode === 'signup'
          ? '/api/auth/register'
          : '/api/auth/login';
      const payload = setupRequired
        ? {
            email: identifier.trim(),
            username: setupUsername.trim() || identifier.trim().split('@')[0],
            displayName: setupDisplayName.trim() || 'Platform Owner',
            password,
            setupToken: setupToken.trim() || undefined,
          }
        : authMode === 'signup'
          ? {
              email: identifier.trim(),
              username: setupUsername.trim() || identifier.trim().split('@')[0],
              displayName: setupDisplayName.trim() || 'Customer',
              businessName: setupBusinessName.trim() || `${setupDisplayName.trim() || 'My'} Brand`,
              password,
            }
          : {
              identifier: identifier.trim(),
              password,
            };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body?.error || 'Unable to sign in. Please check your credentials.');
      }

      if (!body?.token || !body?.user) {
        throw new Error('Authentication server returned an invalid session response.');
      }

      setLocalSession(body.token as string, body.user as LocalSessionUser);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Sign-in failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setGoogleSigningIn(true);
    setLocalError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Sign-In was cancelled or failed.';
      setLocalError(msg);
    } finally {
      setGoogleSigningIn(false);
    }
  };

  if (forgot) return <ForgotPasswordPage available={resetAvailable} identifier={identifier} onBack={() => setForgot(false)} />;

  return (
    <div className="dark portal min-h-screen flex items-center justify-center p-6 relative overflow-hidden">
      <LanguagePicker className="absolute top-3 end-4 z-10 text-slate-200" />
      <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 panel !rounded-[28px] !p-0 overflow-hidden">
        {/* Left Brand Panel */}
        <div className="order-2 lg:order-1 lg:col-span-7 p-8 sm:p-10 flex flex-col justify-between relative auth-scene lg:min-h-[36rem]">
          <div>
            <div className="flex items-center gap-3">
              {host ? <><AgencyMark brand={host} className="h-10 w-10" /><h1 className="font-display text-xl font-bold tracking-tight text-white">{host.name}</h1></> : host === null && <><MultiverseLogo className="h-10 w-10 rounded-xl bg-[#0c1330]" />
              <div>
                <h1 className="font-display text-xl font-bold tracking-tight text-white">
                  MULTIVERSE <span className="text-[#ffd9b0]">ADVANCE</span>
                </h1>
                <p className="text-xs text-white">Growth Studio</p>
              </div></>}
            </div>

            <h2 className="mt-8 font-display text-3xl sm:text-4xl font-bold leading-tight text-white">
              From idea to <span className="text-[#ffd9b0]">approved post</span>, in one place.
            </h2>
            <p className="mt-4 text-sm text-white leading-relaxed max-w-lg">
              Plan your content, get it signed off by you or your client, publish to LinkedIn, and keep your leads and results in the same place.
            </p>

          </div>
        </div>

        {/* Right Sign-In Panel */}
        <div className="order-1 lg:order-2 lg:col-span-5 p-8 sm:p-10 flex flex-col justify-center">
          <div className="inline-flex items-center gap-2 text-xs font-medium text-emerald-400 mb-3">
            <ShieldCheck className="h-4 w-4" />
            {setupRequired ? 'First-Run Owner Setup' : 'Private workspace'}
          </div>
          <h3 className="font-display text-2xl font-bold text-white">
            {setupRequired
              ? 'Create Owner Account'
              : authMode === 'signup'
                ? 'Start Your Growth Studio'
                : host ? `Sign in to ${host.name}` : 'Sign in to Growth Studio'}
          </h3>
          <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">
            {setupRequired
              ? 'This account manages the platform and its customers.'
              : authMode === 'signup'
                ? 'Try the Starter plan free for 14 days. No card needed.'
                : 'Welcome back.'}
          </p>

          {!setupRequired && host === null && (
            <div className="mt-4 grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-900/90 border border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setAuthMode('signin');
                  setLocalError(null);
                }}
                className={`py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  authMode === 'signin'
                    ? 'seg-on'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMode('signup');
                  setLocalError(null);
                }}
                className={`py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  authMode === 'signup'
                    ? 'seg-on'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Create Account
              </button>
            </div>
          )}

          {new URLSearchParams(window.location.search).get('account') === 'deleted' && (
            <p role="status" className="mt-4 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-200">Your account and its data are deleted.</p>
          )}

          {(localError || errorMessage) && (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300"
            >
              {localError || errorMessage}
            </div>
          )}

          <form onSubmit={handlePasswordSubmit} className="mt-5 space-y-3.5" noValidate>
            {(setupRequired || authMode === 'signup') && (
              <div className="space-y-2.5">
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor="setup-name" className="block text-xs font-medium text-slate-300 mb-1">
                      Full Name
                    </label>
                    <input
                      id="setup-name"
                      type="text"
                      value={setupDisplayName}
                      onChange={(e) => setSetupDisplayName(e.target.value)}
                      placeholder="Your Name"
                      className="w-full field px-3 py-2.5 text-xs text-white placeholder-slate-500 "
                    />
                  </div>
                  <div>
                    <label htmlFor="setup-username" className="block text-xs font-medium text-slate-300 mb-1">
                      Username
                    </label>
                    <input
                      id="setup-username"
                      type="text"
                      value={setupUsername}
                      onChange={(e) => setSetupUsername(e.target.value)}
                      placeholder="yourhandle"
                      className="w-full field px-3 py-2.5 text-xs text-white placeholder-slate-500 "
                    />
                  </div>
                </div>
                {authMode === 'signup' && !setupRequired && (
                  <div>
                    <label htmlFor="signup-business" className="block text-xs font-medium text-slate-300 mb-1">
                      Business / Brand Name
                    </label>
                    <input
                      id="signup-business"
                      type="text"
                      value={setupBusinessName}
                      onChange={(e) => setSetupBusinessName(e.target.value)}
                      placeholder="e.g. Atlas Coffee Roasters"
                      className="w-full field px-3 py-2.5 text-xs text-white placeholder-slate-500 "
                    />
                  </div>
                )}
              </div>
            )}

            <div>
              <label htmlFor="login-identifier" className="block text-xs font-medium text-slate-300 mb-1">
                {setupRequired ? 'Owner Email' : authMode === 'signup' ? 'Work Email' : 'Email or Username'}
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
                <input
                  id="login-identifier"
                  name="identifier"
                  type="text"
                  autoComplete={setupRequired ? 'email' : 'username'}
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder={setupRequired ? 'you@company.com' : 'Email or username'}
                  required
                  className="w-full field ps-9 pe-3 py-2.5 text-sm text-white placeholder-slate-500 "
                />
              </div>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between gap-3">
                <label htmlFor="login-password" className="text-xs font-medium text-slate-300">
                  Password
                </label>
                {!setupRequired && authMode === 'signin' && (
                  <button type="button" onClick={() => setForgot(true)} className="-my-2 min-h-9 cursor-pointer text-xs font-semibold text-white underline underline-offset-2">Forgot password?</button>
                )}
              </div>
              <div className="relative">
                <Lock className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
                <input
                  id="login-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={setupRequired ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  required
                  className="w-full field ps-9 pe-10 py-2.5 text-sm text-white placeholder-slate-500 "
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute end-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-300 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {setupRequired && setupTokenRequired && (
              <div>
                <label htmlFor="setup-token" className="block text-xs font-medium text-slate-300 mb-1">
                  Owner Setup Token
                </label>
                <input
                  id="setup-token"
                  type="password"
                  autoComplete="off"
                  value={setupToken}
                  onChange={(e) => setSetupToken(e.target.value)}
                  placeholder="OWNER_SETUP_TOKEN from the server settings"
                  required
                  className="w-full field px-3 py-2.5 text-sm text-white placeholder-slate-500 "
                />
              </div>
            )}

            {(setupRequired || authMode === 'signup') && (
              <div>
                <label htmlFor="setup-confirm" className="block text-xs font-medium text-slate-300 mb-1">
                  Confirm Password
                </label>
                <input
                  id="setup-confirm"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={setupConfirmPassword}
                  onChange={(e) => setSetupConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  required
                  className="w-full field px-3 py-2.5 text-sm text-white placeholder-slate-500 "
                />
              </div>
            )}

            {!setupRequired && authMode === 'signup' && <LegalLinks agree className="text-xs leading-relaxed text-slate-300" />}

            <button
              type="submit"
              disabled={submitting || googleSigningIn}
              className="w-full flex items-center justify-center gap-2 btn-main disabled:opacity-60 font-semibold text-sm py-2.5 px-4 cursor-pointer"
            >
              {setupRequired || authMode === 'signup' ? <UserPlus className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
              {submitting
                ? setupRequired
                  ? 'Creating Owner Account…'
                  : authMode === 'signup'
                    ? 'Creating Workspace…'
                    : 'Signing In…'
                : setupRequired
                  ? 'Create Owner Account'
                  : authMode === 'signup'
                    ? 'Create Free Trial Account'
                    : 'Sign In'}
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          {/* Google sign-in works only on the address of the platform. */}
          {host === null && <><div className="my-4 flex items-center gap-3">
            <div className="h-px flex-1 bg-slate-800" />
            <span className="text-xs text-slate-500">or</span>
            <div className="h-px flex-1 bg-slate-800" />
          </div>

          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={googleSigningIn || submitting}
            className="w-full flex items-center justify-center gap-2.5 btn-quiet disabled:opacity-60 font-medium text-xs py-2.5 px-4 transition-colors cursor-pointer"
          >
            <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#EA4335"
                d="M12 10.2v3.9h5.5c-.2 1.2-1.4 3.6-5.5 3.6-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.9 1.5l2.6-2.5C16.8 3.1 14.6 2 12 2 6.5 2 2 6.5 2 12s4.5 10 10 10c5.8 0 9.6-4.1 9.6-9.8 0-.7-.1-1.3-.2-2H12z"
              />
            </svg>
            {googleSigningIn ? 'Opening Google Sign-In…' : 'Continue with Google'}
          </button></>}

          {!setupRequired && authMode === 'signin' && <LegalLinks agree className="mt-4 text-xs leading-relaxed text-slate-300" />}

          <p className="mt-4 text-xs text-slate-500 leading-relaxed">
            Your password is stored as a one-way hash, never as text.
          </p>
        </div>
      </div>
    </div>
  );
}
