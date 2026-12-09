'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Check,
  Loader2,
  ArrowLeft,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import { SiteBranding, GuestProfile, SUPER_ADMIN_EMAIL } from '@/data/listings';
import { BrandLogo } from './BrandLogo';
import {
  getSiteUrl,
  getSupabase,
  isSupabaseConfigured,
  testSupabaseConnection,
  SupabaseTestResult,
} from '@/lib/supabaseClient';
import { saveUserProfileToDatabase } from '@/lib/supabaseService';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  branding: SiteBranding;
  profile: GuestProfile;
  onUpdateProfile: (updated: GuestProfile) => void;
  onShowToast: (toast: { message: string }) => void;
  onOpenAdminModal?: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  branding,
  onUpdateProfile,
  onShowToast,
  onOpenAdminModal,
}) => {
  const [emailInput, setEmailInput] = useState('');
  const [step, setStep] = useState<'input' | 'otp' | 'complete_profile' | 'success'>('input');
  const [otpDigits, setOtpDigits] = useState(['', '', '', '', '', '']);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);

  // Profile completion fields (admin role is never selectable by users)
  const [fullNameInput, setFullNameInput] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [cityInput, setCityInput] = useState('Kuala Lumpur');
  const [roleInput, setRoleInput] = useState<'customer' | 'host'>('customer');
  const [bioInput, setBioInput] = useState('');
  const [avatarIndex, setAvatarIndex] = useState(0);

  // Live Supabase Connection status
  const [showConfig, setShowConfig] = useState(false);
  const [testResult, setTestResult] = useState<SupabaseTestResult | null>(null);
  const [testingConnection, setTestingConnection] = useState(false);

  const digitRefs = useRef<(HTMLInputElement | null)[]>([]);

  const AVATAR_OPTIONS = [
    'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=160&q=80',
    'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=160&q=80',
    'https://images.unsplash.com/photo-1517841905240-472988babdf9?auto=format&fit=crop&w=160&q=80',
    'https://images.unsplash.com/photo-1539571696357-5a69c17a67c6?auto=format&fit=crop&w=160&q=80',
    'https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&w=160&q=80',
  ];

  useEffect(() => {
    if (isOpen) {
      setStep('input');
      setOtpDigits(['', '', '', '', '', '']);
      setErrorMessage('');
      testSupabaseConnection().then(setTestResult).catch(() => {});
    }
  }, [isOpen]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setTimeout(() => setResendCooldown((prev) => prev - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendCooldown]);

  if (!isOpen) return null;

  const validateEmail = (val: string) => {
    const trimmed = val.trim();
    if (!trimmed) return 'Please enter your email address';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      return 'Please enter a valid email address';
    }
    return '';
  };

  const handleSendOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setErrorMessage('');
    const err = validateEmail(emailInput);
    if (err) {
      setErrorMessage(err);
      return;
    }

    setLoading(true);
    const cleanEmail = emailInput.trim().toLowerCase();

    try {
      const res = await fetch('/api/auth/otp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setLoading(false);
        setErrorMessage(
          data?.error || 'Unable to send verification code. Ensure Supabase Auth is configured.'
        );
        return;
      }

      setLoading(false);
      setStep('otp');
      setResendCooldown(30);

      const prefix = cleanEmail.split('@')[0].replace(/[._-]/g, ' ');
      const cap = prefix
        .split(' ')
        .filter(Boolean)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');
      setFullNameInput(cap || 'Member');

      onShowToast({
        message: data?.message || `Verification code sent to ${cleanEmail}`,
      });

      setTimeout(() => digitRefs.current[0]?.focus(), 120);
    } catch (netErr: unknown) {
      setLoading(false);
      setErrorMessage(
        netErr instanceof Error ? netErr.message : 'Network error sending OTP.'
      );
    }
  };

  const handleOtpChange = (index: number, val: string) => {
    const cleaned = val.replace(/\D/g, '');
    const newDigits = [...otpDigits];

    if (cleaned.length > 1) {
      const pasted = cleaned.slice(0, 6).split('');
      pasted.forEach((char, idx) => {
        newDigits[idx] = char;
      });
      setOtpDigits(newDigits);
      if (pasted.length === 6) {
        handleVerifyOtp(newDigits.join(''));
      }
      return;
    }

    newDigits[index] = cleaned;
    setOtpDigits(newDigits);

    if (cleaned && index < 5) {
      digitRefs.current[index + 1]?.focus();
    }

    if (newDigits.every((d) => d.length === 1)) {
      handleVerifyOtp(newDigits.join(''));
    }
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !otpDigits[index] && index > 0) {
      digitRefs.current[index - 1]?.focus();
    }
  };

  const handleVerifyOtp = async (codeToVerify?: string) => {
    const code = codeToVerify || otpDigits.join('');
    if (code.length < 6) {
      setErrorMessage('Please enter the full 6-digit verification code');
      return;
    }

    setLoading(true);
    setErrorMessage('');
    const cleanEmail = emailInput.trim().toLowerCase();

    try {
      const res = await fetch('/api/auth/otp/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, code }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok || !data?.session?.access_token) {
        setLoading(false);
        setErrorMessage(data?.error || 'Invalid or expired verification code.');
        return;
      }

      const supabase = getSupabase();
      if (supabase && data.session?.access_token && data.session?.refresh_token) {
        await supabase.auth.setSession({
          access_token: data.session.access_token,
          refresh_token: data.session.refresh_token,
        });
      }

      const verifiedProfile: GuestProfile = data.profile || {
        fullName: fullNameInput || cleanEmail.split('@')[0],
        email: cleanEmail,
        city: 'Kuala Lumpur',
        role: cleanEmail === SUPER_ADMIN_EMAIL.toLowerCase() ? 'admin' : 'customer',
        verified: Boolean(data.verified),
        status: 'active',
      };

      setLoading(false);

      if (verifiedProfile.role === 'admin') {
        onUpdateProfile(verifiedProfile);
        setStep('success');
        onShowToast({ message: 'Admin session verified via Supabase Auth.' });
        setTimeout(() => {
          onClose();
          onOpenAdminModal?.();
        }, 900);
        return;
      }

      if (verifiedProfile.fullName && verifiedProfile.fullName !== cleanEmail.split('@')[0]) {
        onUpdateProfile(verifiedProfile);
        setStep('success');
        onShowToast({ message: `Signed in as ${verifiedProfile.fullName}` });
        setTimeout(() => onClose(), 1000);
        return;
      }

      setFullNameInput(verifiedProfile.fullName || cleanEmail.split('@')[0]);
      setStep('complete_profile');
      onShowToast({ message: 'Email verified! Complete your profile details.' });
    } catch (err: unknown) {
      setLoading(false);
      setErrorMessage(
        err instanceof Error ? err.message : 'Verification request failed.'
      );
    }
  };

  const handleSaveCompletedProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullNameInput.trim()) {
      setErrorMessage('Full name is required to complete your profile.');
      return;
    }

    setLoading(true);
    setErrorMessage('');
    const cleanEmail = emailInput.trim().toLowerCase();

    try {
      const savedProfile = await saveUserProfileToDatabase({
        fullName: fullNameInput.trim(),
        email: cleanEmail,
        city: cityInput.trim() || 'Kuala Lumpur',
        phone: phoneInput.trim() || undefined,
        role: roleInput,
        bio: bioInput.trim() || undefined,
        avatarUrl: AVATAR_OPTIONS[avatarIndex],
        verified: false,
        status: 'active',
      });

      onUpdateProfile(savedProfile);
      setLoading(false);
      setStep('success');
      onShowToast({ message: `Welcome to qaaga.com, ${savedProfile.fullName}.` });
      setTimeout(() => onClose(), 1200);
    } catch (err: unknown) {
      setLoading(false);
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to save profile to Supabase.'
      );
    }
  };

  const handleSocialLogin = async (provider: 'google' | 'apple') => {
    setErrorMessage('');
    const supabase = getSupabase();
    if (!supabase || !isSupabaseConfigured()) {
      setErrorMessage(
        'OAuth login requires Supabase environment variables (NEXT_PUBLIC_SUPABASE_URL & NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY).'
      );
      return;
    }

    setLoading(true);
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: getSiteUrl() || undefined,
      },
    });
    if (error) {
      setLoading(false);
      setErrorMessage(error.message);
    }
  };

  const handleTestConnection = async () => {
    setTestingConnection(true);
    const result = await testSupabaseConnection();
    setTestResult(result);
    setTestingConnection(false);
    onShowToast({ message: result.message });
  };

  const isConnected = Boolean(testResult?.connected);

  return (
    <div
      className="fixed inset-0 z-[220] flex items-center justify-center p-2 sm:p-4 bg-slate-950/65 backdrop-blur-sm animate-in fade-in duration-200"
      data-lenis-prevent
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-[500px] bg-white rounded-3xl shadow-[0_25px_70px_rgba(0,0,0,0.28)] border border-slate-100 overflow-hidden text-slate-900 transition-all p-5 sm:p-8 max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain"
        role="dialog"
        aria-modal="true"
        aria-label="Log in or sign up"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          aria-label="Close"
          onClick={onClose}
          className="absolute top-5 right-5 w-8 h-8 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-500 hover:text-slate-900 transition-colors cursor-pointer"
        >
          <X size={19} />
        </button>

        <div className="flex flex-col items-center justify-center pt-1 pb-3 text-center">
          <div className="flex items-center justify-center">
            <BrandLogo branding={branding} variant="header" />
          </div>

          <h2 className="text-[22px] sm:text-[24px] font-bold text-slate-950 mt-3.5 tracking-tight">
            {step === 'input' && 'Log in or sign up'}
            {step === 'otp' && 'Enter verification code'}
            {step === 'complete_profile' && 'Complete your profile'}
            {step === 'success' && 'Account verified!'}
          </h2>

          {step === 'input' && (
            <p className="text-xs sm:text-sm text-slate-500 mt-1 max-w-sm">
              Enter your email to receive a one-time Supabase verification code.
            </p>
          )}

          {step === 'otp' && (
            <p className="text-xs sm:text-sm text-slate-500 mt-1">
              Enter the 6-digit code emailed to{' '}
              <span className="font-semibold text-slate-900">{emailInput}</span>
            </p>
          )}

          {step === 'complete_profile' && (
            <p className="text-xs sm:text-sm text-slate-500 mt-1">
              Add your name and details to finalize your qaaga.com profile.
            </p>
          )}
        </div>

        {step === 'input' && (
          <form onSubmit={handleSendOtp} className="space-y-4 pt-1">
            <div className="space-y-1.5 text-left">
              <label htmlFor="qaaga-auth-input" className="block text-xs font-semibold text-slate-700">
                Email address
              </label>
              <div className="relative">
                <input
                  id="qaaga-auth-input"
                  type="email"
                  value={emailInput}
                  onChange={(e) => {
                    setEmailInput(e.target.value);
                    if (errorMessage) setErrorMessage('');
                  }}
                  placeholder="name@example.com"
                  autoFocus
                  className={`w-full px-4 py-3.5 sm:py-4 rounded-xl border text-sm sm:text-base text-slate-900 placeholder:text-slate-400 focus:outline-none transition-all ${
                    errorMessage
                      ? 'border-red-500 ring-2 ring-red-100'
                      : 'border-slate-300 focus:border-[#C72B62] focus:ring-3 focus:ring-[#C72B62]/15'
                  }`}
                />
              </div>
              {errorMessage && (
                <p className="text-xs text-red-600 font-medium px-1 flex items-center gap-1">
                  <AlertTriangle size={13} className="shrink-0" />
                  <span>{errorMessage}</span>
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3.5 sm:py-4 rounded-xl bg-[#C72B62] hover:bg-[#ad2253] active:scale-[0.99] text-white font-semibold text-base transition-all shadow-[0_4px_16px_rgba(199,43,98,0.25)] flex items-center justify-center cursor-pointer disabled:opacity-60"
            >
              {loading ? <Loader2 size={20} className="animate-spin" /> : 'Continue'}
            </button>

            <div className="relative flex items-center justify-center my-5">
              <div className="w-full border-t border-slate-200" />
              <span className="absolute bg-white px-3 text-xs text-slate-500 font-medium lowercase">
                or
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3.5">
              <button
                type="button"
                onClick={() => handleSocialLogin('google')}
                className="w-full h-12 rounded-2xl border border-slate-300 hover:border-slate-400 bg-white hover:bg-slate-50 flex items-center justify-center transition-all cursor-pointer shadow-2xs hover:shadow-xs active:scale-[0.98]"
                aria-label="Continue with Google"
              >
                <svg className="w-5 h-5" viewBox="0 0 24 24">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                  />
                </svg>
              </button>

              <button
                type="button"
                onClick={() => handleSocialLogin('apple')}
                className="w-full h-12 rounded-2xl border border-slate-300 hover:border-slate-400 bg-white hover:bg-slate-50 flex items-center justify-center transition-all cursor-pointer shadow-2xs hover:shadow-xs active:scale-[0.98]"
                aria-label="Continue with Apple"
              >
                <svg className="w-5 h-5 fill-slate-950" viewBox="0 0 24 24">
                  <path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M15.97 6.37c.62-.75 1.04-1.8 0.93-2.85-.9.04-1.98.6-2.63 1.36-.56.65-.99 1.72-.88 2.76 1.01.08 2.02-.52 2.58-1.27z" />
                </svg>
              </button>
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
              {isConnected ? (
                <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  Supabase Auth Ready
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 font-medium text-amber-800 bg-amber-50 px-2 py-0.5 rounded-md">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                  {testResult?.configured ? 'Supabase Unreachable' : 'Supabase Not Configured'}
                </span>
              )}
              <button
                type="button"
                onClick={() => setShowConfig(!showConfig)}
                className="text-[#C72B62] hover:underline cursor-pointer font-medium"
              >
                {showConfig ? 'Hide status' : 'Connection status'}
              </button>
            </div>

            {showConfig && (
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-left space-y-2 text-xs">
                <p className="font-semibold text-slate-800">Environment-Controlled Supabase Auth</p>
                <p className="text-[11px] text-slate-600">
                  Credentials are loaded strictly from server environment variables (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`).
                </p>
                <button
                  type="button"
                  onClick={handleTestConnection}
                  disabled={testingConnection}
                  className="px-3 py-1 bg-white border border-slate-300 hover:border-slate-400 text-slate-700 font-semibold rounded-lg text-xs cursor-pointer"
                >
                  {testingConnection ? 'Testing...' : 'Test Live Connection'}
                </button>
                {testResult && (
                  <p className={`text-[11px] font-medium ${testResult.connected ? 'text-emerald-600' : 'text-amber-700'}`}>
                    {testResult.message}
                  </p>
                )}
              </div>
            )}
          </form>
        )}

        {step === 'otp' && (
          <div className="space-y-4 pt-2 text-center">
            <div className="flex items-center justify-center gap-2 sm:gap-2.5">
              {otpDigits.map((digit, idx) => (
                <input
                  key={idx}
                  ref={(el) => {
                    digitRefs.current[idx] = el;
                  }}
                  type="text"
                  inputMode="numeric"
                  maxLength={1}
                  value={digit}
                  onChange={(e) => handleOtpChange(idx, e.target.value)}
                  onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                  className="w-11 h-13 sm:w-12 sm:h-14 text-center text-xl font-bold rounded-xl border border-slate-300 focus:border-[#C72B62] focus:ring-3 focus:ring-[#C72B62]/15 focus:outline-none transition-all tabular-nums text-slate-900 bg-white"
                />
              ))}
            </div>

            {errorMessage && (
              <p className="text-xs text-red-600 font-medium">{errorMessage}</p>
            )}

            <button
              type="button"
              onClick={() => handleVerifyOtp()}
              disabled={loading || otpDigits.some((d) => !d)}
              className="w-full py-3.5 sm:py-4 rounded-xl bg-[#C72B62] hover:bg-[#ad2253] active:scale-[0.99] text-white font-semibold text-base transition-all shadow-[0_4px_16px_rgba(199,43,98,0.25)] flex items-center justify-center cursor-pointer disabled:opacity-50"
            >
              {loading ? <Loader2 size={20} className="animate-spin" /> : 'Verify Code & Continue'}
            </button>

            <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
              <button
                type="button"
                onClick={() => setStep('input')}
                className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900 cursor-pointer font-medium"
              >
                <ArrowLeft size={13} />
                <span>Change email</span>
              </button>

              <button
                type="button"
                disabled={resendCooldown > 0}
                onClick={() => handleSendOtp()}
                className={`font-semibold cursor-pointer ${
                  resendCooldown > 0
                    ? 'text-slate-400 cursor-not-allowed'
                    : 'text-[#C72B62] hover:underline'
                }`}
              >
                {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend code'}
              </button>
            </div>
          </div>
        )}

        {step === 'complete_profile' && (
          <form onSubmit={handleSaveCompletedProfile} className="space-y-4 pt-1 text-left">
            <div className="flex flex-col items-center justify-center pb-2">
              <div className="relative">
                <img
                  src={AVATAR_OPTIONS[avatarIndex]}
                  alt="Avatar preview"
                  className="w-20 h-20 rounded-full object-cover border-3 border-[#C72B62] shadow-sm"
                />
                <span className="absolute bottom-0 right-0 bg-[#C72B62] text-white p-1 rounded-full shadow">
                  <Check size={12} strokeWidth={3} />
                </span>
              </div>
              <p className="text-[11px] font-semibold text-slate-500 mt-2">Choose your avatar:</p>
              <div className="flex items-center gap-2 mt-1.5">
                {AVATAR_OPTIONS.map((url, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setAvatarIndex(idx)}
                    className={`w-8 h-8 rounded-full overflow-hidden border-2 transition-all cursor-pointer ${
                      avatarIndex === idx ? 'border-[#C72B62] scale-110 shadow-xs' : 'border-slate-200 opacity-70 hover:opacity-100'
                    }`}
                  >
                    <img src={url} alt={`Option ${idx + 1}`} className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-slate-700">Verified Email</label>
              <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-medium text-slate-700">
                <span>{emailInput}</span>
                <span className="inline-flex items-center gap-1 text-emerald-700 font-bold bg-emerald-100/70 px-2 py-0.5 rounded-md text-[10px]">
                  <CheckCircle2 size={11} /> Verified
                </span>
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="qaaga-full-name" className="block text-xs font-semibold text-slate-700">
                Full Name <span className="text-red-500">*</span>
              </label>
              <input
                id="qaaga-full-name"
                type="text"
                value={fullNameInput}
                onChange={(e) => setFullNameInput(e.target.value)}
                placeholder="Your full name"
                required
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:border-[#C72B62] focus:ring-2 focus:ring-[#C72B62]/15 text-sm focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="qaaga-phone" className="block text-xs font-semibold text-slate-700">
                  Phone Number
                </label>
                <input
                  id="qaaga-phone"
                  type="tel"
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="+60 12..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:border-[#C72B62] focus:ring-2 focus:ring-[#C72B62]/15 text-sm focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="qaaga-city" className="block text-xs font-semibold text-slate-700">
                  City / Location
                </label>
                <input
                  id="qaaga-city"
                  type="text"
                  value={cityInput}
                  onChange={(e) => setCityInput(e.target.value)}
                  placeholder="Kuala Lumpur"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:border-[#C72B62] focus:ring-2 focus:ring-[#C72B62]/15 text-sm focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-slate-700">Primary Role</label>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { id: 'customer' as const, label: 'Customer / Guest', desc: 'Book stays' },
                  { id: 'host' as const, label: 'Property Host', desc: 'List apartments' },
                ].map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setRoleInput(r.id)}
                    className={`p-2 rounded-xl border text-center transition-all cursor-pointer ${
                      roleInput === r.id
                        ? 'border-[#C72B62] bg-[#C72B62]/[0.08] text-[#C72B62] font-bold'
                        : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <p className="text-xs">{r.label}</p>
                    <p className="text-[10px] text-slate-400 font-normal">{r.desc}</p>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="qaaga-bio" className="block text-xs font-semibold text-slate-700">
                About / Bio
              </label>
              <textarea
                id="qaaga-bio"
                rows={2}
                value={bioInput}
                onChange={(e) => setBioInput(e.target.value)}
                placeholder="Tell hosts and guests a little about yourself..."
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 focus:border-[#C72B62] focus:ring-2 focus:ring-[#C72B62]/15 text-xs focus:outline-none resize-none"
              />
            </div>

            {errorMessage && (
              <p className="text-xs text-red-600 font-medium">{errorMessage}</p>
            )}

            <button
              type="submit"
              disabled={loading || !fullNameInput.trim()}
              className="w-full py-3.5 rounded-xl bg-[#C72B62] hover:bg-[#ad2253] active:scale-[0.99] text-white font-semibold text-sm transition-all shadow-[0_4px_16px_rgba(199,43,98,0.25)] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {loading ? (
                <Loader2 size={18} className="animate-spin" />
              ) : (
                <>
                  <Sparkles size={16} />
                  <span>Complete Profile & Enter QAAGA</span>
                </>
              )}
            </button>
          </form>
        )}

        {step === 'success' && (
          <div className="py-6 flex flex-col items-center justify-center text-center space-y-3">
            <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center shadow-inner">
              <Check size={32} strokeWidth={3} />
            </div>
            <h3 className="text-xl font-bold text-slate-900">Welcome to qaaga.com!</h3>
            <p className="text-sm text-slate-600 max-w-xs">
              Your account is authenticated via Supabase. You are signed in as{' '}
              <span className="font-semibold text-slate-900">{fullNameInput || emailInput}</span>.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
