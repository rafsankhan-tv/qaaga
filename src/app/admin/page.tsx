'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { ShieldAlert, ArrowLeft, LogIn } from 'lucide-react';
import {
  DEFAULT_BRANDING,
  SiteBranding,
  GuestProfile,
  QaagaListing,
  BookingRecord,
} from '@/data/listings';
import {
  persistBrandingEverywhere,
  readSyncLocalBranding,
  reconcileBrandingOnLoad,
} from '@/lib/brandingStorage.client';
import { getSupabase, isSupabaseConfigured } from '@/lib/supabaseClient';
import {
  getListingsFromDatabase,
  getBookingsFromDatabase,
  getUserProfileFromDatabase,
} from '@/lib/supabaseService';
import { DashboardSkeleton } from '@/components/Skeletons';

const AdminPanelModal = dynamic(
  () => import('@/components/AdminPanelModal').then((m) => m.AdminPanelModal),
  {
    ssr: false,
    loading: () => (
      <div className="min-h-screen bg-slate-50 py-6">
        <DashboardSkeleton />
      </div>
    ),
  }
);

type AdminAuthState = 'loading' | 'unauthenticated' | 'forbidden' | 'authorized';

export default function AdminPage() {
  const [branding, setBranding] = useState<SiteBranding>(DEFAULT_BRANDING);
  const brandingRef = useRef<SiteBranding>(DEFAULT_BRANDING);
  const [userProfile, setUserProfile] = useState<GuestProfile | null>(null);
  const [authState, setAuthState] = useState<AdminAuthState>('loading');
  const [listings, setListings] = useState<QaagaListing[]>([]);
  const [bookings, setBookings] = useState<BookingRecord[]>([]);

  useEffect(() => {
    brandingRef.current = branding;
  }, [branding]);

  useEffect(() => {
    let active = true;

    const syncLocal = readSyncLocalBranding();
    if (syncLocal) {
      setBranding(syncLocal);
      brandingRef.current = syncLocal;
    }

    const verifyAdminSession = async () => {
      const supabase = getSupabase();
      if (!supabase || !isSupabaseConfigured()) {
        if (active) setAuthState('unauthenticated');
        return;
      }

      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!active) return;
      if (!session?.user?.email) {
        setUserProfile(null);
        setAuthState('unauthenticated');
        return;
      }

      const dbProfile = await getUserProfileFromDatabase(session.user.email);
      if (!active) return;

      setUserProfile(dbProfile);
      if (dbProfile?.role === 'admin') {
        setAuthState('authorized');
        const [dbListings, dbBookings, resolvedBranding] = await Promise.all([
          getListingsFromDatabase(),
          getBookingsFromDatabase(),
          reconcileBrandingOnLoad(),
        ]);
        if (!active) return;
        setListings(dbListings || []);
        setBookings(dbBookings || []);
        setBranding(resolvedBranding);
        brandingRef.current = resolvedBranding;
      } else {
        setAuthState('forbidden');
      }
    };

    verifyAdminSession();

    const supabase = getSupabase();
    const authSub = supabase?.auth.onAuthStateChange(() => {
      verifyAdminSession();
    });

    return () => {
      active = false;
      authSub?.data?.subscription?.unsubscribe();
    };
  }, []);

  const persistBranding = useCallback(async (next: SiteBranding) => {
    setBranding(next);
    brandingRef.current = next;
    const saved = await persistBrandingEverywhere(next);
    setBranding(saved);
    brandingRef.current = saved;
  }, []);

  const handleRemoveLogo = useCallback(async () => {
    const removed: SiteBranding = {
      ...brandingRef.current,
      logoUrl: null,
    };
    await persistBranding(removed);
  }, [persistBranding]);

  const handleRestoreDefaultLogo = useCallback(async () => {
    const restored: SiteBranding = {
      ...brandingRef.current,
      logoUrl: DEFAULT_BRANDING.logoUrl,
    };
    await persistBranding(restored);
  }, [persistBranding]);

  if (authState === 'loading') {
    return (
      <div className="min-h-screen bg-slate-50 py-6">
        <DashboardSkeleton />
      </div>
    );
  }

  if (authState === 'unauthenticated') {
    return (
      <div className="min-h-screen bg-slate-900 text-white flex flex-col items-center justify-center p-6 text-center">
        <div className="w-16 h-16 rounded-2xl bg-[#C72B62]/15 border border-[#C72B62]/30 text-[#ff7aa8] flex items-center justify-center mb-4">
          <LogIn size={30} />
        </div>
        <h1 className="text-2xl font-bold tracking-tight">Admin Sign-In Required</h1>
        <p className="text-sm text-slate-400 max-w-md mt-2">
          {isSupabaseConfigured()
            ? 'Please authenticate with an authorized QAAGA administrator account via Supabase Auth to access this panel.'
            : 'Supabase environment variables are not configured. Configure NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY to authenticate.'}
        </p>

        <div className="flex flex-wrap items-center justify-center gap-3 mt-6">
          <Link
            href="/"
            prefetch={true}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition-colors"
          >
            <ArrowLeft size={14} />
            <span>Return to Home</span>
          </Link>
          <Link
            href="/login"
            prefetch={true}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#C72B62] hover:bg-[#ad2253] text-white text-xs font-semibold transition-colors shadow-sm"
          >
            <LogIn size={14} />
            <span>Sign In</span>
          </Link>
        </div>
      </div>
    );
  }

  if (authState === 'forbidden') {
    return (
      <div className="min-h-screen bg-slate-900 text-white flex flex-col items-center justify-center p-6 text-center">
        <div className="w-16 h-16 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-400 flex items-center justify-center mb-4">
          <ShieldAlert size={32} />
        </div>
        <h1 className="text-2xl font-bold tracking-tight">Admin Access Restricted</h1>
        <p className="text-sm text-slate-400 max-w-md mt-2">
          This area requires database-verified administrative privileges. Signed in as{' '}
          <strong className="text-white">{userProfile?.email || 'non-admin account'}</strong> (role:{' '}
          <strong className="text-white capitalize">{userProfile?.role || 'customer'}</strong>).
        </p>

        <div className="flex items-center gap-3 mt-6">
          <Link
            href="/"
            prefetch={true}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition-colors"
          >
            <ArrowLeft size={14} />
            <span>Return to Home</span>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <AdminPanelModal
      branding={branding}
      onUpdateBranding={persistBranding}
      onRemoveLogo={handleRemoveLogo}
      onRestoreDefaultLogo={handleRestoreDefaultLogo}
      allListings={listings}
      bookings={bookings}
      standalone={true}
    />
  );
}
