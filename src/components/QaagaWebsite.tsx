'use client';

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Globe,
  Home,
  Mail,
  Plus,
  RefreshCw,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  User,
  X,
} from 'lucide-react';
import {
  AppNotification,
  BookingRecord,
  CURRENCY_CONFIG,
  CurrencyCode,
  DATE_OPTIONS,
  DEFAULT_BRANDING,
  GuestProfile,
  HostThread,
  ListingReview,
  QaagaCategory,
  QaagaListing,
  SiteBranding,
  STORAGE_KEYS,
} from '@/data/listings';
import { BrandLogo } from './BrandLogo';
import { HeaderSearch } from './HeaderSearch';
import { ListingCard } from './ListingCard';
import { CarouselSectionSkeleton, SearchGridSkeleton } from './Skeletons';
import {
  loadBestClientBranding,
  persistBrandingEverywhere,
  readSyncLocalBranding,
  reconcileBrandingOnLoad,
} from '@/lib/brandingStorage.client';
import { smoothScrollTo } from './SmoothScrollProvider';
import { getSupabase, isSupabaseConfigured } from '@/lib/supabaseClient';
import {
  cancelBookingInDatabase,
  createPropertyThreadInDatabase,
  deleteListingFromDatabase,
  FetchStatus,
  fetchBookingsWithStatus,
  fetchListingsWithStatus,
  fetchThreadsWithStatus,
  getPropertiesByHost,
  markThreadReadInDatabase,
  getReviewsFromDatabase,
  getUserProfileFromDatabase,
  insertBookingToDatabase,
  insertListingToDatabase,
  insertReviewToDatabase,
  activateHostProfileInDatabase,
  saveUserProfileToDatabase,
  sendMessageToDatabase,
  signOutFromSupabase,
  subscribeToSupabaseTable,
} from '@/lib/supabaseService';
import type { HostListingDraft } from './PlatformModals';

const AdminPanelModal = dynamic(
  () => import('./AdminPanelModal').then((m) => m.AdminPanelModal),
  { ssr: false }
);
const ListingDetailModal = dynamic(
  () => import('./ListingDetailModal').then((m) => m.ListingDetailModal),
  { ssr: false }
);
const CollectionExplorerModal = dynamic(
  () => import('./PlatformModals').then((m) => m.CollectionExplorerModal),
  { ssr: false }
);
const HelpCenterModal = dynamic(
  () => import('./PlatformModals').then((m) => m.HelpCenterModal),
  { ssr: false }
);
const HostStudioModal = dynamic(
  () => import('./PlatformModals').then((m) => m.HostStudioModal),
  { ssr: false }
);
const UniversalRequestModal = dynamic(
  () => import('./UniversalRequestModal').then((m) => m.UniversalRequestModal),
  { ssr: false }
);
const MessagesInboxModal = dynamic(
  () => import('./PlatformModals').then((m) => m.MessagesInboxModal),
  { ssr: false }
);
const TripsModal = dynamic(
  () => import('./PlatformModals').then((m) => m.TripsModal),
  { ssr: false }
);
const AuthModal = dynamic(
  () => import('./AuthModal').then((m) => m.AuthModal),
  { ssr: false }
);
const UserProfileModal = dynamic(
  () => import('./UserProfileModal').then((m) => m.UserProfileModal),
  { ssr: false }
);

type SortOption = 'recommended' | 'price-asc' | 'price-desc' | 'rating';

interface ToastState {
  message: string;
  undoLabel?: string;
  onUndo?: () => void;
}

const STAY_SUBFILTERS = [
  { id: 'all', label: 'All stays' },
  { id: 'apartments', label: 'Apartments' },
  { id: 'rooms', label: 'Private rooms' },
  { id: 'condos', label: 'Sky condos' },
  { id: 'guest-fav', label: 'Guest favorites' },
  { id: 'under-100', label: 'Under $100' },
] as const;

const EXPERIENCE_SUBFILTERS = [
  { id: 'all', label: 'All experiences' },
  { id: 'culinary', label: 'Food & night markets' },
  { id: 'culture', label: 'Skyline & culture' },
  { id: 'nature', label: 'Outdoor & nature' },
  { id: 'guest-fav', label: 'Guest favorites' },
] as const;

const SERVICE_SUBFILTERS = [
  { id: 'all', label: 'All services' },
  { id: 'transport', label: 'Airport & chauffeur' },
  { id: 'dining', label: 'Private chef' },
  { id: 'wellness', label: 'Spa & wellness' },
  { id: 'concierge', label: 'Photography & care' },
] as const;

export interface QaagaWebsiteProps {
  initialBranding?: SiteBranding;
  initialRoute?: string;
  initialListingId?: string;
  initialBookingId?: string;
}

export const QaagaWebsite: React.FC<QaagaWebsiteProps> = ({
  initialBranding = DEFAULT_BRANDING,
  initialRoute,
  initialListingId,
  initialBookingId,
}) => {
  /* ======================================================================= */
  /* URL ROUTING HELPERS & STATE                                             */
  /* ======================================================================= */
  const navigateTo = useCallback((path: string, state: Record<string, any> = {}) => {
    if (typeof window !== 'undefined' && window.location.pathname !== path) {
      window.history.pushState(state, '', path);
    }
  }, []);

  /* ======================================================================= */
  /* NAVIGATION & SEARCH STATE                                               */
  /* ======================================================================= */
  const [activeCategory, setActiveCategory] = useState<QaagaCategory>(() => {
    if (initialRoute === '/rooms' || initialRoute === '/stay') return 'stay';
    if (initialRoute === '/experiences') return 'experiences';
    if (initialRoute === '/services') return 'services';
    return 'all';
  });
  const [subFilter, setSubFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<SortOption>('recommended');

  const [whereQuery, setWhereQuery] = useState<string>('');
  const [selectedDates, setSelectedDates] = useState<(typeof DATE_OPTIONS)[number]>(
    DATE_OPTIONS[0]
  );
  const [calendarMonth, setCalendarMonth] = useState<'Nov' | 'Dec'>('Nov');
  const [customCheckInDay, setCustomCheckInDay] = useState<number | null>(null);
  const [customCheckOutDay, setCustomCheckOutDay] = useState<number | null>(null);
  const [checkInIso, setCheckInIso] = useState<string | null>(null);
  const [checkOutIso, setCheckOutIso] = useState<string | null>(null);

  const [adults, setAdults] = useState<number>(1);
  const [childrenCount, setChildrenCount] = useState<number>(0);
  const [infants, setInfants] = useState<number>(0);
  const [pets, setPets] = useState<number>(0);

  const [activePopover, setActivePopover] = useState<'where' | 'when' | 'who' | null>(
    null
  );
  const [searchSubmitted, setSearchSubmitted] = useState<boolean>(false);

  /* ======================================================================= */
  /* PERSISTENT MARKETPLACE DATA STATE (REAL SUPABASE, ZERO MOCKS)           */
  /* ======================================================================= */
  const [dbListings, setDbListings] = useState<QaagaListing[]>([]);
  const [hostListings, setHostListings] = useState<QaagaListing[]>([]);
  const [isLoadingListings, setIsLoadingListings] = useState<boolean>(true);
  const [listingsStatus, setListingsStatus] = useState<FetchStatus>('ok');
  const [listingsError, setListingsError] = useState<string | null>(null);
  const [wishlistIds, setWishlistIds] = useState<string[]>([]);
  const [recentlyViewedIds, setRecentlyViewedIds] = useState<string[]>([]);
  const [userToggledHearts, setUserToggledHearts] = useState<Record<string, boolean>>({});

  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [threads, setThreads] = useState<HostThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string>('');
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [currency, setCurrency] = useState<CurrencyCode>('USD');
  const [profile, setProfile] = useState<GuestProfile>({
    fullName: 'Guest User',
    email: '',
    city: 'Kuala Lumpur',
    verified: false,
    role: 'guest',
  });
  const [reviewsByListing, setReviewsByListing] = useState<
    Record<string, ListingReview[]>
  >({});

  /* ======================================================================= */
  /* MENUS, MODALS & TOAST STATE                                             */
  /* ======================================================================= */
  const [isNotifOpen, setIsNotifOpen] = useState<boolean>(false);
  const [isAccountOpen, setIsAccountOpen] = useState<boolean>(false);

  const [selectedListing, setSelectedListing] = useState<QaagaListing | null>(null);
  const [bookingSuccessCode, setBookingSuccessCode] = useState<string | null>(null);

  const [branding, setBranding] = useState<SiteBranding>(initialBranding);
  const brandingRef = useRef<SiteBranding>(initialBranding);

  useEffect(() => {
    brandingRef.current = branding;
  }, [branding]);

  const [isHostModalOpen, setIsHostModalOpen] = useState<boolean>(initialRoute === '/host');
  const [isRequestModalOpen, setIsRequestModalOpen] = useState<boolean>(initialRoute === '/requests');
  const [isMessagesOpen, setIsMessagesOpen] = useState<boolean>(initialRoute === '/messages');
  const [isTripsOpen, setIsTripsOpen] = useState<boolean>(
    initialRoute === '/my-bookings' || Boolean(initialBookingId)
  );
  const [isProfileOpen, setIsProfileOpen] = useState<boolean>(initialRoute === '/profile');
  const [isHelpOpen, setIsHelpOpen] = useState<boolean>(initialRoute === '/contact');
  const [isAdminOpen, setIsAdminOpen] = useState<boolean>(initialRoute === '/admin');
  const [isAuthModalOpen, setIsAuthModalOpen] = useState<boolean>(
    initialRoute === '/login' || initialRoute === '/register'
  );

  const [explorerCollection, setExplorerCollection] = useState<{
    mode: 'popular-kl' | 'wishlist' | 'experiences-services';
    title: string;
  } | null>(() => (initialRoute === '/wishlist' ? { mode: 'wishlist', title: 'Wishlist' } : null));
  const [explorerOnlyFavorites, setExplorerOnlyFavorites] = useState<boolean>(false);
  const [explorerSort, setExplorerSort] = useState<SortOption>('recommended');

  const openAdminPanel = useCallback(() => {
    setIsAuthModalOpen(false);
    setIsProfileOpen(false);
    setIsHostModalOpen(false);
    setIsTripsOpen(false);
    setIsMessagesOpen(false);
    setIsHelpOpen(false);
    setSelectedListing(null);
    setExplorerCollection(null);
    setIsNotifOpen(false);
    setIsAccountOpen(false);
    setActivePopover(null);
    setIsAdminOpen(true);
    navigateTo('/admin');
  }, [navigateTo]);

  const hasBlockingModal = Boolean(selectedListing || isHostModalOpen || isRequestModalOpen || isMessagesOpen || isTripsOpen || isProfileOpen || isHelpOpen || isAdminOpen || isAuthModalOpen || explorerCollection);
  useEffect(() => {
    if (!hasBlockingModal || typeof document === 'undefined') return;
    const previousBodyOverflow = document.body.style.overflow;
    const previousDocumentOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    const lenis = (window as any).__lenis;
    lenis?.stop?.();
    return () => {
      document.body.style.overflow = previousBodyOverflow;
      document.documentElement.style.overflow = previousDocumentOverflow;
      lenis?.start?.();
    };
  }, [hasBlockingModal]);

  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const recentCarouselRef = useRef<HTMLDivElement | null>(null);
  const wishlistCarouselRef = useRef<HTMLDivElement | null>(null);
  const popularCarouselRef = useRef<HTMLDivElement | null>(null);
  const curatedCarouselRef = useRef<HTMLDivElement | null>(null);

  const showToast = useCallback((next: ToastState) => {
    setToast(next);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 4200);
  }, []);

  /* ======================================================================= */
  /* LOCAL STORAGE HYDRATION & SYNC                                          */
  /* ======================================================================= */
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const savedWish = localStorage.getItem(STORAGE_KEYS.wishlist);
      if (savedWish) {
        const parsed = JSON.parse(savedWish);
        if (Array.isArray(parsed)) setWishlistIds(parsed);
      }
      const savedCurrency = localStorage.getItem(STORAGE_KEYS.currency) as CurrencyCode | null;
      if (savedCurrency && CURRENCY_CONFIG[savedCurrency]) {
        setCurrency(savedCurrency);
      }
      const syncLocal = readSyncLocalBranding();
      if (syncLocal && syncLocal.revision >= (initialBranding?.revision || 0)) {
        setBranding(syncLocal);
        brandingRef.current = syncLocal;
      }
    } catch {
      // Ignore storage parse issues in restricted frames
    } finally {
      setHydrated(true);
    }

    let cancelled = false;
    let idleId: number | undefined;
    let timerId: ReturnType<typeof setTimeout> | undefined;
    const syncBranding = () => {
      reconcileBrandingOnLoad(initialBranding).then((resolved) => {
        if (!cancelled) {
          setBranding(resolved);
          brandingRef.current = resolved;
        }
      });
    };
    const win = typeof window !== 'undefined' ? (window as any) : null;
    if (win && typeof win.requestIdleCallback === 'function') {
      idleId = win.requestIdleCallback(syncBranding, { timeout: 1500 });
    } else if (typeof globalThis !== 'undefined') {
      timerId = globalThis.setTimeout(syncBranding, 200);
    }

    const syncBrandingFromEvent = (evt: Event) => {
      const custom = evt as CustomEvent<SiteBranding | undefined>;
      if (custom?.detail) {
        setBranding(custom.detail);
        brandingRef.current = custom.detail;
        return;
      }
      loadBestClientBranding().then((best) => {
        if (best && !cancelled) {
          setBranding(best);
          brandingRef.current = best;
        }
      });
    };

    window.addEventListener('qaaga-branding-updated', syncBrandingFromEvent);
    window.addEventListener('storage', syncBrandingFromEvent);
    return () => {
      cancelled = true;
      if (idleId !== undefined && typeof window !== 'undefined' && 'cancelIdleCallback' in window) {
        (window as any).cancelIdleCallback(idleId);
      }
      if (timerId !== undefined && typeof window !== 'undefined') {
        window.clearTimeout(timerId);
      }
      window.removeEventListener('qaaga-branding-updated', syncBrandingFromEvent);
      window.removeEventListener('storage', syncBrandingFromEvent);
    };
  }, [initialBranding]);

  // Sync live Supabase Auth session and hydrate verified profile
  useEffect(() => {
    let active = true;
    let notificationChannel: any = null;
    const supabase = getSupabase();
    if (!supabase || !isSupabaseConfigured()) return;

    const syncSessionProfile = async (): Promise<GuestProfile | null> => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!active) return null;

      if (!session?.user?.email) {
        setProfile({
          fullName: 'Guest User',
          email: '',
          city: 'Kuala Lumpur',
          verified: false,
          role: 'guest',
        });
        setBookings([]);
        setThreads([]);
        setNotifications([]);
        return null;
      }

      const email = session.user.email.trim().toLowerCase();
      const { data: notificationRows } = await supabase
        .from('notifications')
        .select('*')
        .eq('recipient_email', email)
        .order('created_at', { ascending: false })
        .limit(30);
      if (active && notificationRows) {
        const mapNotification = (row: any): AppNotification => ({
          id: String(row.id),
          title: String(row.title || 'QAAGA Notification'),
          body: String(row.message || ''),
          time: row.created_at ? new Date(row.created_at).toLocaleString() : 'Just now',
          unread: !row.read,
          actionType: row.type === 'request' ? 'requests' : row.link?.includes('booking') ? 'trips' : 'messages',
        });
        setNotifications(notificationRows.map(mapNotification));
        if (notificationChannel) void supabase.removeChannel(notificationChannel);
        notificationChannel = supabase
          .channel(`qaaga-notifications-${email}`)
          .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `recipient_email=eq.${email}` }, (payload) => {
            setNotifications((prev) => [mapNotification(payload.new), ...prev].slice(0, 30));
          })
          .subscribe();
      }
      const dbProfile = await getUserProfileFromDatabase(email);
      if (!active) return null;
      if (dbProfile) {
        setProfile(dbProfile);
        return dbProfile;
      }

      const fallbackProfile: GuestProfile = {
        fullName:
          (session.user.user_metadata?.full_name as string) ||
          email.split('@')[0],
        email,
        city: 'Kuala Lumpur',
        verified: Boolean(session.user.email_confirmed_at),
        role: 'customer',
      };
      setProfile(fallbackProfile);
      return fallbackProfile;
    };

    // Existing Admin sessions are routed to the Admin panel on direct visits to
    // the home, login, register or profile routes. This also covers OAuth return.
    void syncSessionProfile().then((loadedProfile) => {
      if (
        loadedProfile?.role === 'admin' &&
        ['/','/login','/register','/profile'].includes(window.location.pathname)
      ) {
        openAdminPanel();
      }
    });

    const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
      if (!session?.user) {
        setProfile({
          fullName: 'Guest User',
          email: '',
          city: 'Kuala Lumpur',
          verified: false,
          role: 'guest',
        });
        setBookings([]);
        setThreads([]);
        setNotifications([]);
        return;
      }

      // Defer Supabase reads until after the auth callback has released its lock.
      window.setTimeout(() => {
        void syncSessionProfile().then((loadedProfile) => {
          if (
            loadedProfile?.role === 'admin' &&
            (event === 'SIGNED_IN' || event === 'INITIAL_SESSION')
          ) {
            openAdminPanel();
          }
        });
      }, 0);
    });

    return () => {
      active = false;
      authListener?.subscription?.unsubscribe();
      if (notificationChannel && supabase) void supabase.removeChannel(notificationChannel);
    };
  }, [openAdminPanel]);

  const loadListingsFromSupabase = useCallback(async () => {
    setIsLoadingListings(true);
    setListingsError(null);
    const res = await fetchListingsWithStatus();
    setListingsStatus(res.status);
    if (res.status === 'error') {
      setListingsError(res.error || 'Unable to load properties from Supabase.');
    } else {
      setDbListings(res.data);
    }
    setIsLoadingListings(false);
  }, []);

  // Supabase Database Hydration & Realtime Subscriptions
  useEffect(() => {
    let active = true;

    // 1. Fetch remote listings from Supabase
    setIsLoadingListings(true);
    fetchListingsWithStatus().then((res) => {
      if (!active) return;
      setListingsStatus(res.status);
      if (res.status === 'error') {
        setListingsError(res.error || 'Unable to load properties from Supabase.');
      } else {
        setDbListings(res.data);
      }
      setIsLoadingListings(false);
    });

    // 2. Fetch authenticated user's bookings & inbox threads when signed in
    if (profile.email) {
      fetchBookingsWithStatus(profile.email).then((res) => {
        if (!active) return;
        if (res.status === 'ok' || res.status === 'empty') {
          setBookings(res.data);
        }
      });

      fetchThreadsWithStatus().then((res) => {
        if (!active) return;
        if (res.status === 'ok' && res.data.length > 0) {
          setThreads(res.data);
          setActiveThreadId((prev) => prev || res.data[0].id);
        }
      });

      if (profile.role === 'host' || profile.role === 'admin') {
        getPropertiesByHost(profile.email).then((items) => {
          if (!active) return;
          setHostListings(items || []);
        });
      } else {
        setHostListings([]);
      }
    } else {
      setHostListings([]);
    }

    // 3. Supabase Realtime Channels (subscribed to public_property_feed and bookings)
    const unsubProperties = subscribeToSupabaseTable('public_property_feed', (payload) => {
      if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
        const item = payload.new as Record<string, any> | undefined;
        if (item) {
          if (item.status && item.status !== 'active') {
            setDbListings((prev) => prev.filter((i) => i.id !== String(item.id)));
            return;
          }
          const mapped: QaagaListing = {
            id: String(item.id),
            title: String(item.title || 'Untitled Listing'),
            area: String(item.area || 'Kuala Lumpur'),
            city: String(item.city || 'Kuala Lumpur'),
            subType: String(item.sub_type || item.property_type || 'Apartment'),
            category: (item.category as QaagaListing['category']) || 'stay',
            twoNightPriceUsd:
              Number(item.two_night_price_usd) ||
              (Number(item.price_daily) ? Number(item.price_daily) * 2 : 120),
            oneNightPriceUsd:
              Number(item.price_daily) ||
              Math.max(1, Math.round((Number(item.two_night_price_usd) || 120) / 2)),
            rating: String(item.rating || '5.0'),
            reviewsCount: Number(item.reviews_count) || 0,
            guestFavorite: Boolean(item.guest_favorite ?? item.is_featured),
            image: String(item.image || '/assets/kl-ui/kl-1.jpg'),
            gallery: Array.isArray(item.gallery)
              ? item.gallery.slice(0, 10)
              : [String(item.image || '/assets/kl-ui/kl-1.jpg')],
            galleryDetails: Array.isArray(item.gallery_details) ? item.gallery_details : [],
            maxGuests: Number(item.max_guests) || 2,
            bedrooms: String(item.bedrooms || '1 bedroom'),
            hostName: String(item.host_name || 'Host'),
            hostEmail: typeof item.host_email === 'string' ? item.host_email : undefined,
            hostYears: Number(item.host_years) || 1,
            amenities: Array.isArray(item.amenities) ? item.amenities : [],
            description: String(item.description || ''),
            status: String(item.status || 'active'),
            inPopularKL: Boolean(item.in_popular_kl),
          };
          setDbListings((prev) => [mapped, ...prev.filter((i) => i.id !== mapped.id)]);
          setListingsStatus('ok');
        }
      } else if (payload.eventType === 'DELETE') {
        const oldRow = payload.old as Record<string, any> | undefined;
        const delId = oldRow?.id ? String(oldRow.id) : '';
        if (delId) {
          setDbListings((prev) => prev.filter((i) => i.id !== delId));
        }
      }
    });

    const currentEmail = profile.email.trim().toLowerCase();
    const unsubThreads = subscribeToSupabaseTable('threads', (payload) => {
      const row = payload.new as Record<string, unknown> | undefined;
      if (!row || !currentEmail) return;
      const hostEmail = String(row.host_email || '').toLowerCase();
      const guestEmail = String(row.guest_email || '').toLowerCase();
      if (hostEmail !== currentEmail && guestEmail !== currentEmail) return;

      const incoming: HostThread = {
        id: String(row.id),
        propertyId: String(row.property_id || ''),
        hostEmail: hostEmail || undefined,
        guestEmail: guestEmail || undefined,
        hostName: String(row.host_name || 'Host'),
        listingTitle: String(row.listing_title || 'Listing'),
        listingImage: String(row.listing_image || '/assets/kl-ui/kl-1.jpg'),
        unread: hostEmail === currentEmail ? Boolean(row.host_unread ?? row.unread) : Boolean(row.guest_unread),
        lastMessage: String(row.last_message || ''),
        updatedAt: typeof row.updated_at === 'string' ? row.updated_at : undefined,
        messages: [],
      };
      setThreads((prev) => {
        const existing = prev.find((thread) => thread.id === incoming.id);
        if (!existing) return [incoming, ...prev];
        return prev.map((thread) =>
          thread.id === incoming.id ? { ...thread, ...incoming, messages: thread.messages } : thread
        );
      });
    });

    const unsubMessages = subscribeToSupabaseTable('messages', (payload) => {
      if (payload.eventType !== 'INSERT') return;
      const row = payload.new as Record<string, unknown> | undefined;
      if (!row || String(row.sender_email || '').toLowerCase() === currentEmail) return;

      const threadId = String(row.thread_id || '');
      if (!threadId) return;
      const isCurrentlyOpen = isMessagesOpen && activeThreadId === threadId;
      setThreads((prev) =>
        prev.map((thread) =>
          thread.id === threadId
            ? {
                ...thread,
                unread: !isCurrentlyOpen,
                messages: thread.messages.some((message) => message.id === String(row.id))
                  ? thread.messages
                  : [
                      ...thread.messages,
                      {
                        id: String(row.id),
                        sender: row.sender === 'host' || row.sender === 'admin' ? row.sender : 'guest',
                        senderEmail: String(row.sender_email || ''),
                        text: String(row.text || ''),
                        time: typeof row.created_at === 'string' ? row.created_at : String(row.time || ''),
                        createdAt: typeof row.created_at === 'string' ? row.created_at : undefined,
                      },
                    ],
              }
            : thread
        )
      );
      if (isCurrentlyOpen) void markThreadReadInDatabase(threadId);
    });

    const unsubBookings = subscribeToSupabaseTable('bookings', (payload) => {
      if (payload.eventType === 'INSERT') {
        const b = payload.new as Record<string, any> | undefined;
        if (b) {
          const mappedBooking: BookingRecord = {
            id: String(b.id),
            confirmationCode: String(b.confirmation_code || ''),
            listingId: String(b.listing_id || b.property_id || ''),
            title: String(b.title || ''),
            area: String(b.area || ''),
            image: String(b.image || '/assets/kl-ui/kl-1.jpg'),
            checkInLabel: String(b.check_in_label || ''),
            nights: Number(b.nights) || 2,
            guests: Number(b.guests) || 1,
            totalUsd: Number(b.total_usd) || 0,
            hostName: String(b.host_name || 'Host'),
            status: (b.status as BookingRecord['status']) || 'Pending',
          };
          setBookings((prev) => [
            mappedBooking,
            ...prev.filter((item) => item.id !== mappedBooking.id),
          ]);
        }
      } else if (payload.eventType === 'UPDATE') {
        const b = payload.new as Record<string, any> | undefined;
        if (b) {
          setBookings((prev) =>
            prev.map((item) =>
              item.id === b.id
                ? { ...item, status: (b.status as BookingRecord['status']) || item.status }
                : item
            )
          );
        }
      }
    });

    return () => {
      active = false;
      unsubProperties();
      unsubBookings();
      unsubThreads();
      unsubMessages();
    };
  }, [profile.email, profile.role, activeThreadId, isMessagesOpen]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEYS.wishlist, JSON.stringify(wishlistIds));
    } catch {}
  }, [wishlistIds, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEYS.currency, currency);
    } catch {}
  }, [currency, hydrated]);

  // Dismiss only the topmost open layer so nested dialogs do not all disappear together.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (isAuthModalOpen) setIsAuthModalOpen(false);
      else if (isAdminOpen) setIsAdminOpen(false);
      else if (isHelpOpen) setIsHelpOpen(false);
      else if (isProfileOpen) setIsProfileOpen(false);
      else if (isMessagesOpen) setIsMessagesOpen(false);
      else if (isTripsOpen) setIsTripsOpen(false);
      else if (isHostModalOpen) setIsHostModalOpen(false);
      else if (selectedListing) setSelectedListing(null);
      else if (explorerCollection) setExplorerCollection(null);
      else if (isNotifOpen) setIsNotifOpen(false);
      else if (isAccountOpen) setIsAccountOpen(false);
      else if (activePopover) setActivePopover(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activePopover, explorerCollection, isAccountOpen, isAdminOpen, isAuthModalOpen, isHelpOpen, isHostModalOpen, isMessagesOpen, isNotifOpen, isProfileOpen, isTripsOpen, selectedListing]);

  const handleUpdateBranding = useCallback(
    async (next: SiteBranding, toastMsg?: string) => {
      setBranding(next);
      brandingRef.current = next;
      const saved = await persistBrandingEverywhere(next);
      setBranding(saved);
      brandingRef.current = saved;
      if (toastMsg) {
        showToast({ message: toastMsg });
      }
    },
    [showToast]
  );

  const handleRemoveLogo = useCallback(async () => {
    const removed: SiteBranding = {
      ...brandingRef.current,
      logoUrl: null,
    };
    setBranding(removed);
    brandingRef.current = removed;
    const savedRemoved = await persistBrandingEverywhere(removed);
    setBranding(savedRemoved);
    brandingRef.current = savedRemoved;

    showToast({
      message: 'Logo removed permanently',
      undoLabel: 'Restore',
      onUndo: () => {
        const restored: SiteBranding = {
          ...brandingRef.current,
          logoUrl: DEFAULT_BRANDING.logoUrl,
        };
        setBranding(restored);
        brandingRef.current = restored;
        persistBrandingEverywhere(restored).then((saved) => {
          setBranding(saved);
          brandingRef.current = saved;
        });
        setToast(null);
      },
    });
  }, [showToast]);

  const handleRestoreDefaultLogo = useCallback(async () => {
    const restored: SiteBranding = {
      ...brandingRef.current,
      logoUrl: DEFAULT_BRANDING.logoUrl,
    };
    setBranding(restored);
    brandingRef.current = restored;
    const saved = await persistBrandingEverywhere(restored);
    setBranding(saved);
    brandingRef.current = saved;
    showToast({ message: 'Restored official qaaga.com logo' });
  }, [showToast]);

  /* ======================================================================= */
  /* COMPUTED DATA & PRICE FORMATTER                                         */
  /* ======================================================================= */
  const allListings = useMemo(() => dbListings, [dbListings]);
  const customListings = useMemo(() => {
    const currentEmail = profile.email.trim().toLowerCase();
    if (!currentEmail) return [];

    const byId = new Map<string, QaagaListing>();
    [...hostListings, ...dbListings].forEach((item) => {
      const ownerEmail = (item.hostEmail || '').trim().toLowerCase();
      if (ownerEmail === currentEmail && !byId.has(item.id)) {
        byId.set(item.id, item);
      }
    });
    return Array.from(byId.values());
  }, [dbListings, hostListings, profile.email]);

  // Handle Browser Back & Forward Buttons (popstate)
  useEffect(() => {
    const handlePopState = () => {
      const path = window.location.pathname;
      if (path === '/' || path === '') {
        setSelectedListing(null);
        setIsTripsOpen(false);
        setIsProfileOpen(false);
        setIsAuthModalOpen(false);
        setIsHelpOpen(false);
        setIsHostModalOpen(false);
        setIsAdminOpen(false);
        setIsMessagesOpen(false);
        setExplorerCollection(null);
        setActiveCategory('all');
      } else if (path.startsWith('/rooms/')) {
        const id = path.replace('/rooms/', '');
        const match = allListings.find((i) => i.id === id);
        if (match) setSelectedListing(match);
      } else if (path === '/rooms' || path === '/stay') {
        setActiveCategory('stay');
        setSelectedListing(null);
        setExplorerCollection(null);
      } else if (path === '/experiences') {
        setActiveCategory('experiences');
        setSelectedListing(null);
        setExplorerCollection(null);
      } else if (path === '/services') {
        setActiveCategory('services');
        setSelectedListing(null);
        setExplorerCollection(null);
      } else if (path === '/wishlist') {
        setExplorerCollection({ mode: 'wishlist', title: 'Wishlist' });
        setSelectedListing(null);
      } else if (path === '/my-bookings') {
        setIsTripsOpen(true);
      } else if (path === '/login' || path === '/register') {
        setIsAuthModalOpen(true);
      } else if (path === '/profile') {
        setIsProfileOpen(true);
      } else if (path === '/contact') {
        setIsHelpOpen(true);
      } else if (path === '/admin') {
        setIsAdminOpen(true);
      } else if (path === '/messages') {
        setIsMessagesOpen(true);
      } else if (path === '/host') {
        setIsHostModalOpen(true);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [allListings]);

  // Synchronize initialListingId with allListings
  useEffect(() => {
    if (initialListingId && !selectedListing) {
      const match = allListings.find((i) => i.id === initialListingId);
      if (match) setSelectedListing(match);
    }
  }, [initialListingId, allListings, selectedListing]);

  const totalGuests = adults + childrenCount;
  const hasCustomGuests =
    adults > 1 || childrenCount > 0 || infants > 0 || pets > 0;

  const guestSummaryText = useMemo(() => {
    if (!hasCustomGuests) return '';
    const parts: string[] = [];
    if (totalGuests > 0) {
      parts.push(`${totalGuests} guest${totalGuests > 1 ? 's' : ''}`);
    }
    if (infants > 0) {
      parts.push(`${infants} infant${infants > 1 ? 's' : ''}`);
    }
    if (pets > 0) {
      parts.push(`${pets} pet${pets > 1 ? 's' : ''}`);
    }
    return parts.join(', ');
  }, [hasCustomGuests, totalGuests, infants, pets]);

  const activeNights = selectedDates.nights || 2;

  const formatPrice = useCallback(
    (twoNightUsd: number, nightsOverride?: number) => {
      const cfg = CURRENCY_CONFIG[currency];
      const nights = nightsOverride ?? activeNights;
      const scaledUsd = (twoNightUsd / 2) * nights;
      const converted = scaledUsd * cfg.rate;
      const maximumFractionDigits = currency === 'BDT' ? 0 : 2;
      return `${cfg.symbol}${converted.toLocaleString('en-US', { maximumFractionDigits })}`;
    },
    [currency, activeNights]
  );

  const hasActiveSearchCriteria =
    whereQuery.trim().length > 0 ||
    Boolean(selectedDates.display) ||
    hasCustomGuests;

  const filteredSearchListings = useMemo(() => {
    const q = whereQuery.trim().toLowerCase();
    return allListings.filter((item) => {
      if (activeCategory !== 'all' && item.category !== activeCategory) {
        return false;
      }
      if (q) {
        const hay =
          `${item.title} ${item.area} ${item.city} ${item.subType} ${item.description}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (totalGuests > 0 && item.maxGuests < totalGuests) {
        return false;
      }
      return true;
    });
  }, [allListings, activeCategory, whereQuery, totalGuests]);

  const sortListings = useCallback(
    (items: QaagaListing[], mode: SortOption) => {
      const copy = [...items];
      const nightlyRate = (item: QaagaListing) =>
        item.oneNightPriceUsd ?? item.twoNightPriceUsd / 2;
      if (mode === 'price-asc') {
        copy.sort((a, b) => nightlyRate(a) - nightlyRate(b));
      } else if (mode === 'price-desc') {
        copy.sort((a, b) => nightlyRate(b) - nightlyRate(a));
      } else if (mode === 'rating') {
        copy.sort((a, b) => parseFloat(b.rating) - parseFloat(a.rating));
      }
      return copy;
    },
    []
  );

  // Category-specific filtered grid
  const categoryListings = useMemo(() => {
    if (activeCategory === 'all') return [];
    const base = filteredSearchListings.filter((i) => i.category === activeCategory);
    const bySub = base.filter((item) => {
      if (subFilter === 'all') return true;
      if (subFilter === 'guest-fav') return item.guestFavorite;
      if (subFilter === 'under-100') return (item.oneNightPriceUsd ?? item.twoNightPriceUsd / 2) < 100;
      return item.subType === subFilter;
    });
    return sortListings(bySub, sortBy);
  }, [activeCategory, filteredSearchListings, subFilter, sortBy, sortListings]);

  // Rows for "All" home canvas matching Screenshot_2026-11-04_at_2.23.12_AM_ec851fb8.png
  const recentlyViewedListings = useMemo(() => {
    const byId = new Map(allListings.map((item) => [item.id, item]));
    const ordered = recentlyViewedIds
      .map((id) => byId.get(id))
      .filter((x): x is QaagaListing => Boolean(x));
    const extraStays = allListings.filter(
      (item) => item.category === 'stay' && !recentlyViewedIds.includes(item.id)
    );
    return [...ordered, ...extraStays].slice(0, 16);
  }, [allListings, recentlyViewedIds]);

  const wishlistListings = useMemo(() => {
    const byId = new Map(allListings.map((item) => [item.id, item]));
    return wishlistIds
      .map((id) => byId.get(id))
      .filter((x): x is QaagaListing => Boolean(x));
  }, [allListings, wishlistIds]);

  const popularKLListings = useMemo(
    () =>
      allListings.filter(
        (item) => item.category === 'stay' && (item.inPopularKL || item.id.startsWith('host-'))
      ),
    [allListings]
  );

  const curatedExperiencesAndServices = useMemo(
    () => allListings.filter((item) => item.category !== 'stay'),
    [allListings]
  );

  const explorerItems = useMemo(() => {
    if (!explorerCollection) return [];
    let base: QaagaListing[] = [];
    if (explorerCollection.mode === 'popular-kl') {
      base = popularKLListings;
    } else if (explorerCollection.mode === 'wishlist') {
      base = wishlistListings;
    } else {
      base = curatedExperiencesAndServices;
    }
    if (explorerOnlyFavorites) {
      base = base.filter((i) => i.guestFavorite);
    }
    return sortListings(base, explorerSort);
  }, [
    explorerCollection,
    popularKLListings,
    wishlistListings,
    curatedExperiencesAndServices,
    explorerOnlyFavorites,
    explorerSort,
    sortListings,
  ]);

  const unreadThreadsCount = useMemo(
    () => threads.filter((t) => t.unread).length,
    [threads]
  );

  /* ======================================================================= */
  /* INTERACTION HANDLERS                                                    */
  /* ======================================================================= */
  const scrollCarousel = (
    ref: React.RefObject<HTMLDivElement | null>,
    dir: 'left' | 'right'
  ) => {
    if (!ref.current) return;
    const distance = Math.max(300, Math.round(ref.current.clientWidth * 0.82));
    ref.current.scrollBy({
      left: dir === 'right' ? distance : -distance,
      behavior: 'smooth',
    });
  };

  const handleCloseMenus = useCallback(() => {
    setIsNotifOpen(false);
    setIsAccountOpen(false);
  }, []);

  const handleResetHome = useCallback(() => {
    setActiveCategory('all');
    setSubFilter('all');
    setSortBy('recommended');
    setWhereQuery('');
    setSelectedDates(DATE_OPTIONS[0]);
    setCustomCheckInDay(null);
    setCustomCheckOutDay(null);
    setCheckInIso(null);
    setCheckOutIso(null);
    setAdults(1);
    setChildrenCount(0);
    setInfants(0);
    setPets(0);
    setSearchSubmitted(false);
    setActivePopover(null);
    setSelectedListing(null);
    setIsTripsOpen(false);
    setIsProfileOpen(false);
    setIsAuthModalOpen(false);
    setIsHelpOpen(false);
    setIsHostModalOpen(false);
    setIsAdminOpen(false);
    setIsMessagesOpen(false);
    setExplorerCollection(null);
    smoothScrollTo(0, { duration: 1.0 });
    navigateTo('/');
  }, [navigateTo]);

  const handleSelectCategory = (cat: QaagaCategory) => {
    setActiveCategory(cat);
    setSubFilter('all');
    setActivePopover(null);
    if (typeof window !== 'undefined' && window.scrollY > 80) {
      smoothScrollTo(0, { duration: 1.0 });
    }
    if (cat === 'stay') {
      navigateTo('/rooms');
    } else if (cat === 'all') {
      navigateTo('/');
    } else {
      navigateTo(`/${cat}`);
    }
  };

  const handleSelectDateRange = (
    start: string | null,
    end: string | null,
    display: string,
    nights: number
  ) => {
    setCheckInIso(start);
    setCheckOutIso(end);
    setSelectedDates({
      id: `range-${start}-${end}`,
      label: display,
      display: display,
      nights: nights,
      tag: `${display} · ${nights} night${nights > 1 ? 's' : ''}`,
    });
  };

  const handleClearDates = () => {
    setCheckInIso(null);
    setCheckOutIso(null);
    setCustomCheckInDay(null);
    setCustomCheckOutDay(null);
    setSelectedDates(DATE_OPTIONS[0]);
  };

  const handleSelectCalendarDay = (day: number) => {
    if (customCheckInDay === null || (customCheckInDay !== null && customCheckOutDay !== null)) {
      setCustomCheckInDay(day);
      setCustomCheckOutDay(null);
      const nextDisplay = `${calendarMonth} ${day} – ${calendarMonth} ${Math.min(
        calendarMonth === 'Nov' ? 30 : 31,
        day + 2
      )}`;
      setSelectedDates({
        id: `custom-${calendarMonth}-${day}`,
        label: nextDisplay,
        display: nextDisplay,
        nights: 2,
        tag: `${nextDisplay} · 2 nights`,
      });
    } else if (day > customCheckInDay) {
      setCustomCheckOutDay(day);
      const nights = Math.max(1, day - customCheckInDay);
      const nextDisplay = `${calendarMonth} ${customCheckInDay} – ${calendarMonth} ${day}`;
      setSelectedDates({
        id: `custom-${calendarMonth}-${customCheckInDay}-${day}`,
        label: nextDisplay,
        display: nextDisplay,
        nights,
        tag: `${nextDisplay} · ${nights} night${nights > 1 ? 's' : ''}`,
      });
    } else {
      setCustomCheckInDay(day);
      setCustomCheckOutDay(null);
    }
  };

  const handleChangeGuestCount = (
    type: 'adults' | 'children' | 'infants' | 'pets',
    val: number
  ) => {
    if (type === 'adults') setAdults(Math.max(1, val));
    if (type === 'children') setChildrenCount(Math.max(0, val));
    if (type === 'infants') setInfants(Math.max(0, val));
    if (type === 'pets') setPets(Math.max(0, val));
  };

  const handleClearGuests = () => {
    setAdults(1);
    setChildrenCount(0);
    setInfants(0);
    setPets(0);
  };

  const handleExecuteSearch = () => {
    if (!hasActiveSearchCriteria) {
      setActivePopover('where');
      return;
    }
    setActivePopover(null);
    setSearchSubmitted(true);
    smoothScrollTo('#qaaga-listings-canvas', { offset: -90, duration: 1.1 });
  };

  const handleToggleWishlist = useCallback(
    (e: React.MouseEvent, item: QaagaListing) => {
      e.stopPropagation();
      const currentlySaved = wishlistIds.includes(item.id);
      setUserToggledHearts((prev) => ({ ...prev, [item.id]: true }));

      if (currentlySaved) {
        setWishlistIds((prev) => prev.filter((id) => id !== item.id));
        showToast({
          message: `Removed "${item.title}" from Wishlist`,
          undoLabel: 'Undo',
          onUndo: () => {
            setWishlistIds((prev) =>
              prev.includes(item.id) ? prev : [item.id, ...prev]
            );
            setToast(null);
          },
        });
      } else {
        setWishlistIds((prev) => [item.id, ...prev.filter((id) => id !== item.id)]);
        setNotifications((prev) => [
          {
            id: `notif-${Date.now()}`,
            title: `Added to Wishlist · ${item.title}`,
            body: `Saved ${item.subType} in ${item.area} to your favorites wishlist.`,
            time: new Date().toISOString(),
            unread: true,
            actionType: 'wishlist',
          },
          ...prev,
        ]);
        showToast({
          message: `Saved "${item.title}" to Wishlist`,
          undoLabel: 'Undo',
          onUndo: () => {
            setWishlistIds((prev) => prev.filter((id) => id !== item.id));
            setToast(null);
          },
        });
      }
    },
    [wishlistIds, showToast]
  );

  const handleOpenListing = useCallback(
    (item: QaagaListing) => {
      setBookingSuccessCode(null);
      setSelectedListing(item);
      setRecentlyViewedIds((prev) => [
        item.id,
        ...prev.filter((existing) => existing !== item.id),
      ]);
      getReviewsFromDatabase(item.id).then((revs) => {
        setReviewsByListing((prev) => ({ ...prev, [item.id]: revs }));
      });
      navigateTo(`/rooms/${item.id}`, { listingId: item.id });
    },
    [navigateTo]
  );

  const handleConfirmBooking = async (
    nights: number,
    guestsCount: number,
    details?: {
      checkIn: string;
      checkOut: string;
      checkInLabel: string;
      specialRequests?: string;
    }
  ) => {
    if (!selectedListing) return;
    if (!profile.email) {
      showToast({ message: 'Please sign in before confirming a reservation.' });
      setIsAuthModalOpen(true);
      navigateTo('/login');
      return;
    }

    const code = `QG-KL${Math.floor(1000 + Math.random() * 9000)}`;
    const totalUsd = Math.round((selectedListing.twoNightPriceUsd / 2) * nights);
    const startDate = checkInIso
      ? new Date(checkInIso)
      : new Date(Date.now() + 86400000);
    const endDate = checkOutIso
      ? new Date(checkOutIso)
      : new Date(startDate.getTime() + Math.max(1, nights) * 86400000);
    const startIso = details?.checkIn || startDate.toISOString().split('T')[0];
    const endIso = details?.checkOut || endDate.toISOString().split('T')[0];
    const dateRange =
      details?.checkInLabel || selectedDates.display || `${startIso} – ${endIso}`;

    const newBooking: BookingRecord & {
      checkIn: string;
      checkOut: string;
      hostEmail?: string;
      specialRequests?: string;
    } = {
      id: `bk-${Date.now()}`,
      confirmationCode: code,
      listingId: selectedListing.id,
      title: selectedListing.title,
      area: `${selectedListing.area}, ${selectedListing.city}`,
      image: selectedListing.image,
      checkInLabel: dateRange,
      checkIn: startIso,
      checkOut: endIso,
      nights,
      guests: guestsCount,
      totalUsd,
      hostName: selectedListing.hostName,
      hostEmail: selectedListing.hostEmail,
      specialRequests: details?.specialRequests,
      status: 'Pending',
    };

    try {
      const savedBooking = await insertBookingToDatabase(
        newBooking,
        profile.email,
        profile.fullName
      );
      setBookings((prev) => [savedBooking, ...prev]);
      setNotifications((prev) => [
        {
          id: `notif-${Date.now()}`,
          title: `Reservation requested · ${savedBooking.confirmationCode}`,
          body: `${selectedListing.title} (${dateRange} · ${nights} night${
            nights > 1 ? 's' : ''
          }) submitted.`,
          time: 'Just now',
          unread: true,
          actionType: 'trips',
        },
        ...prev,
      ]);
      setBookingSuccessCode(savedBooking.confirmationCode);
      showToast({
        message: `Reservation submitted! Code: ${savedBooking.confirmationCode}`,
      });
    } catch (err) {
      showToast({
        message:
          err instanceof Error
            ? err.message
            : 'Unable to save reservation in Supabase.',
      });
      throw err;
    }
  };

  const handleMessageHostFromListing = async (item: QaagaListing) => {
    if (!profile.email) {
      showToast({ message: 'Please sign in to message the host.' });
      setIsAuthModalOpen(true);
      navigateTo('/login');
      return;
    }

    try {
      // Resolve/create the conversation on the server using the listing ID.
      // The database RPC supplies the real host email; the public listing feed
      // intentionally does not expose private host contact details.
      const existing = threads.find((thread) => thread.propertyId === item.id);
      const conversation = existing || await createPropertyThreadInDatabase(item.id);
      setThreads((prev) => [
        conversation,
        ...prev.filter((thread) => thread.id !== conversation.id),
      ]);
      setActiveThreadId(conversation.id);
      setSelectedListing(null);
      setIsMessagesOpen(true);
      navigateTo('/messages');
    } catch (err) {
      showToast({
        message: err instanceof Error ? err.message : 'Unable to start a conversation with this host.',
      });
    }
  };

  const handleSendMessage = async (text: string): Promise<boolean> => {
    if (!profile.email) {
      showToast({ message: 'Please sign in to send messages.' });
      setIsAuthModalOpen(true);
      navigateTo('/login');
      return false;
    }

    const targetId = activeThreadId || threads[0]?.id;
    if (!targetId) {
      showToast({ message: 'Open a host conversation before sending a message.' });
      return false;
    }
    const activeThread = threads.find((thread) => thread.id === targetId);
    if (!activeThread) {
      showToast({ message: 'Conversation not found. Open the listing and try again.' });
      return false;
    }

    const sender = activeThread.hostEmail?.toLowerCase() === profile.email.toLowerCase()
      ? 'host'
      : 'guest';
    const ok = await sendMessageToDatabase(targetId, {
      sender,
      text,
      time: new Date().toISOString(),
      hostName: activeThread.hostName,
      hostEmail: activeThread.hostEmail,
      listingTitle: activeThread.listingTitle,
      listingImage: activeThread.listingImage,
    });

    if (!ok) {
      showToast({ message: 'Message could not be sent. Please check your connection and try again.' });
      return false;
    }

    setThreads((prev) =>
      prev.map((thread) =>
        thread.id === targetId
          ? {
              ...thread,
              unread: false,
              lastMessage: text,
              updatedAt: new Date().toISOString(),
              messages: [
                ...thread.messages,
                {
                  id: `msg-${Date.now()}`,
                  sender,
                  senderEmail: profile.email.toLowerCase(),
                  text,
                  time: new Date().toISOString(),
                  createdAt: new Date().toISOString(),
                },
              ],
            }
          : thread
      )
    );
    return true;
  };

  const handleCreateHostProfileFromModal = async (
    hostData: Partial<GuestProfile>
  ): Promise<GuestProfile> => {
    const saved = await activateHostProfileInDatabase({
      ...profile,
      ...hostData,
      email: profile.email,
      fullName: hostData.fullName || profile.fullName,
      city: hostData.city || profile.city || 'Kuala Lumpur',
      role: profile.role === 'admin' ? 'admin' : 'host',
    });
    setProfile(saved);
    showToast({ message: 'Host profile created! You can now publish listings.' });
    return saved;
  };

  const handlePublishHostListing = async (data: HostListingDraft) => {
    if (!profile.email) {
      showToast({ message: 'Please sign in as a host to publish a listing.' });
      setIsHostModalOpen(false);
      setIsAuthModalOpen(true);
      navigateTo('/login');
      return;
    }

    const dailyRate = Math.max(1, Math.round((data.twoNightUsd / 2) * 100) / 100);
    const resolvedCity = data.city.trim() || profile.city || 'Kuala Lumpur';
    const newItem: QaagaListing & {
      propertyType?: string;
      roomType?: string;
      priceDaily?: number;
    } = {
      id: `host-${Date.now()}`,
      title: data.title,
      area: data.area,
      city: resolvedCity,
      subType: data.propertyType || 'Apartment',
      propertyType: data.propertyType || 'Apartment',
      roomType: data.roomType || 'Entire place',
      twoNightPriceUsd: data.twoNightUsd,
      priceDaily: dailyRate,
      rating: '5.0',
      reviewsCount: 0,
      guestFavorite: data.guestFav,
      image: data.photo,
      gallery: (data.gallery?.length ? data.gallery : [data.photo]).slice(0, 10),
      galleryDetails: (data.galleryDetails?.length ? data.galleryDetails : [{ url: data.photo, title: 'Cover Photo' }]).slice(0, 10),
      category: data.category,
      maxGuests: Math.max(1, data.maxGuests || 2),
      bedrooms:
        data.bedrooms ||
        (data.category === 'stay'
          ? '1 bedroom'
          : 'Hosted session · Up to 4 guests'),
      hostName: profile.fullName,
      hostEmail: profile.email,
      hostYears: 1,
      amenities: [
        'Verified qaaga.com Host',
        'Instant Confirmation',
        'High-Speed Wi-Fi',
        'QaagaCover Included',
      ],
      description:
        data.description ||
        `Hosted by ${profile.fullName} in ${data.area}, ${resolvedCity}. Thoughtfully prepared space with seamless check-in.`,
      status: 'active',
      inInitialRecent: true,
      inPopularKL: true,
    };

    try {
      const saved = await insertListingToDatabase(newItem);
      setHostListings((prev) => [saved, ...prev.filter((i) => i.id !== saved.id)]);
      if (saved.status === 'active') {
        setDbListings((prev) => [saved, ...prev.filter((i) => i.id !== saved.id)]);
        setRecentlyViewedIds((prev) => [saved.id, ...prev.filter((id) => id !== saved.id)]);
      }
      setIsHostModalOpen(false);
      if (data.category !== 'stay' && activeCategory !== 'all') {
        setActiveCategory(data.category);
      }
      showToast({
        message:
          saved.status === 'pending_approval'
            ? `Submitted "${saved.title}" for approval`
            : `Published "${saved.title}" live on qaaga.com`,
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to publish listing to Supabase.';
      showToast({ message: msg });
      throw err;
    }
  };

  const handleDeleteCustomListing = async (id: string) => {
    const ownerEmail = profile.email.trim().toLowerCase();
    const ownedListing = hostListings.find((item) => item.id === id && (item.hostEmail || '').trim().toLowerCase() === ownerEmail);
    if (!ownerEmail || !ownedListing) {
      showToast({ message: 'You can only remove listings owned by this account.' });
      return;
    }
    const ok = await deleteListingFromDatabase(id);
    if (!ok) {
      showToast({ message: 'Failed to delete listing from Supabase.' });
      return;
    }
    setHostListings((prev) => prev.filter((item) => item.id !== id));
    setDbListings((prev) => prev.filter((item) => item.id !== id));
    setWishlistIds((prev) => prev.filter((wId) => wId !== id));
    setRecentlyViewedIds((prev) => prev.filter((rId) => rId !== id));
    showToast({ message: 'Removed host listing' });
  };

  const handleAddReview = async (rating: number, comment: string) => {
    if (!selectedListing) return;
    if (!profile.email) {
      showToast({ message: 'Please sign in to submit a review.' });
      setIsAuthModalOpen(true);
      navigateTo('/login');
      return;
    }

    try {
      const savedRev = await insertReviewToDatabase(selectedListing.id, {
        author: profile.fullName || 'Verified Guest',
        rating,
        comment,
      });
      setReviewsByListing((prev) => ({
        ...prev,
        [selectedListing.id]: [savedRev, ...(prev[selectedListing.id] || [])],
      }));
      showToast({ message: 'Your guest review has been posted' });
    } catch (err) {
      showToast({
        message:
          err instanceof Error
            ? err.message
            : 'Unable to submit review to Supabase.',
      });
    }
  };

  const handleClickNotification = (notif: AppNotification) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === notif.id ? { ...n, unread: false } : n))
    );
    const notificationClient = getSupabase();
    if (notificationClient) void notificationClient.from('notifications').update({ read: true }).eq('id', notif.id);
    setIsNotifOpen(false);
    if (notif.actionType === 'trips') {
      setIsTripsOpen(true);
      navigateTo('/my-bookings');
    } else if (notif.actionType === 'messages') {
      setIsMessagesOpen(true);
      navigateTo('/messages');
    } else if (notif.actionType === 'requests') {
      setIsRequestModalOpen(true);
      navigateTo('/requests');
    } else {
      setExplorerCollection({ mode: 'wishlist', title: 'Wishlist' });
      navigateTo('/wishlist');
    }
  };

  const showFilteredSearchCanvas =
    activeCategory === 'all' && (searchSubmitted || hasActiveSearchCriteria);

  return (
    <div className="min-h-screen bg-white text-slate-900 flex flex-col pb-20 md:pb-0 overflow-x-clip">
      {/* =================================================================== */}
      {/* TOP HEADER + CENTERED CATEGORY TABS + 3-SEGMENT SEARCH PILL + '+'   */}
      {/* =================================================================== */}
      <HeaderSearch
        branding={branding}
        activeCategory={activeCategory}
        onSelectCategory={handleSelectCategory}
        onResetHome={handleResetHome}
        whereQuery={whereQuery}
        onWhereChange={(val) => {
          setWhereQuery(val);
          if (!val) setSearchSubmitted(false);
        }}
        selectedDates={selectedDates}
        onSelectDates={setSelectedDates}
        calendarMonth={calendarMonth}
        onToggleCalendarMonth={() =>
          setCalendarMonth((prev) => (prev === 'Nov' ? 'Dec' : 'Nov'))
        }
        customCheckInDay={customCheckInDay}
        customCheckOutDay={customCheckOutDay}
        onSelectCalendarDay={handleSelectCalendarDay}
        checkInIso={checkInIso}
        checkOutIso={checkOutIso}
        onSelectDateRange={handleSelectDateRange}
        onClearDates={handleClearDates}
        adults={adults}
        childrenCount={childrenCount}
        infants={infants}
        pets={pets}
        onChangeGuestCount={handleChangeGuestCount}
        onClearGuests={handleClearGuests}
        guestSummaryText={guestSummaryText}
        activePopover={activePopover}
        onSetActivePopover={setActivePopover}
        onExecuteSearch={handleExecuteSearch}
        matchingCount={filteredSearchListings.length}
        notifications={notifications}
        isNotifOpen={isNotifOpen}
        onToggleNotif={() => {
          setActivePopover(null);
          setIsAccountOpen(false);
          setIsNotifOpen((prev) => !prev);
        }}
        onMarkAllNotifsRead={() => {
          setNotifications((prev) => prev.map((n) => ({ ...n, unread: false })));
          const notificationClient = getSupabase();
          if (notificationClient && profile.email) {
            void notificationClient.from('notifications').update({ read: true }).eq('recipient_email', profile.email);
          }
        }}
        onClickNotification={handleClickNotification}
        isAccountOpen={isAccountOpen}
        onToggleAccount={() => {
          setActivePopover(null);
          setIsNotifOpen(false);
          setIsAccountOpen((prev) => !prev);
        }}
        onCloseMenus={handleCloseMenus}
        profile={profile}
        bookingsCount={bookings.length}
        threadsCount={threads.length}
        unreadThreadsCount={unreadThreadsCount}
        wishlistCount={wishlistIds.length}
        currency={currency}
        onChangeCurrency={(c) => {
          setCurrency(c);
          showToast({ message: `Switched currency to ${CURRENCY_CONFIG[c].label}` });
        }}
        onOpenHostModal={() => {
          setIsHostModalOpen(true);
          navigateTo('/host');
        }}
        onOpenRequestModal={() => {
          if (!profile.email) {
            setIsAuthModalOpen(true);
            navigateTo('/login');
            return;
          }
          setIsRequestModalOpen(true);
          navigateTo('/requests');
        }}
        onOpenTrips={() => {
          setIsTripsOpen(true);
          navigateTo('/my-bookings');
        }}
        onOpenMessages={() => {
          setIsMessagesOpen(true);
          navigateTo('/messages');
        }}
        onOpenWishlist={() => {
          setExplorerCollection({ mode: 'wishlist', title: 'Wishlist' });
          navigateTo('/wishlist');
        }}
        onOpenProfileModal={() => {
          setIsProfileOpen(true);
          navigateTo('/profile');
        }}
        onOpenHelpModal={() => {
          setIsHelpOpen(true);
          navigateTo('/contact');
        }}
        onOpenAdminModal={() => {
          setIsAdminOpen(true);
          navigateTo('/admin');
        }}
        onOpenAuthModal={() => {
          setIsAuthModalOpen(true);
          navigateTo('/login');
        }}
        onLogout={async () => {
          try {
            await signOutFromSupabase();
            const guest: GuestProfile = {
              fullName: 'Guest User',
              email: '',
              city: 'Kuala Lumpur',
              verified: false,
              role: 'guest',
            };
            setProfile(guest);
            setBookings([]);
            setThreads([]);
            setNotifications([]);
            setIsProfileOpen(false);
            setIsAuthModalOpen(false);
            showToast({ message: 'Signed out successfully' });
            navigateTo('/');
          } catch (err) {
            showToast({
              message: err instanceof Error ? err.message : 'Unable to sign out. Please try again.',
            });
          }
        }}
      />

      {/* =================================================================== */}
      {/* MAIN MARKETPLACE CANVAS                                             */}
      {/* =================================================================== */}
      <main id="qaaga-listings-canvas" className="relative z-0 flex-1 w-full max-w-[1440px] mx-auto min-h-[calc(100vh-100px)] px-4 sm:px-6 lg:px-10 xl:px-14 pt-3.5 sm:pt-6 pb-10 sm:pb-14 space-y-6 sm:space-y-8">
        {/* ----------------------------------------------------------------- */}
        {/* CASE A: ACTIVE SEARCH RESULTS ON "ALL"                            */}
        {/* ----------------------------------------------------------------- */}
        {showFilteredSearchCanvas && (
          <section aria-label="Search results" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-[20px] sm:text-[22px] font-bold text-slate-950 tracking-[-0.02em]">
                  Search results ({filteredSearchListings.length})
                </h2>
                <p className="text-[13px] text-slate-500 mt-0.5">
                  {[
                    whereQuery ? `Destination: ${whereQuery}` : 'All Kuala Lumpur',
                    selectedDates.display || '2 nights',
                    guestSummaryText || 'Any group size',
                  ].join(' · ')}
                </p>
              </div>
              <button
                type="button"
                onClick={handleResetHome}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-slate-300 hover:border-[#C72B62] text-xs font-semibold text-slate-800 hover:text-[#C72B62] cursor-pointer transition-colors"
              >
                <X size={14} />
                <span>Clear search</span>
              </button>
            </div>

            {isLoadingListings ? (
              <SearchGridSkeleton count={12} />
            ) : filteredSearchListings.length === 0 ? (
              <div className="py-14 px-6 rounded-3xl border border-slate-200 text-center space-y-3">
                <p className="text-base font-bold text-slate-900">
                  No exact matches found for those filters
                </p>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Try searching Bukit Bintang, Kampung Bahru, KLCC, Mont Kiara, or reset
                  guest counts to explore all available stays and experiences.
                </p>
                <button
                  type="button"
                  onClick={handleResetHome}
                  className="px-5 py-2.5 rounded-full bg-[#C72B62] hover:bg-[#ad2253] text-white text-xs font-semibold cursor-pointer"
                >
                  Show all listings
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 2xl:grid-cols-7 min-[1920px]:grid-cols-8 min-[2560px]:grid-cols-10 gap-x-5 gap-y-7">
                {filteredSearchListings.map((item, idx) => (
                  <ListingCard
                    key={`search-${item.id}`}
                    item={item}
                    priority={idx < 6}
                    isSaved={wishlistIds.includes(item.id)}
                    isUserToggled={Boolean(userToggledHearts[item.id])}
                    formattedPrice={formatPrice(item.category === 'stay' ? (item.oneNightPriceUsd ?? item.twoNightPriceUsd / 2) * 2 : item.twoNightPriceUsd, item.category === 'stay' ? 1 : 2)}
                    activeNights={item.category === 'stay' ? 1 : activeNights}
                    onOpen={handleOpenListing}
                    onToggleWishlist={handleToggleWishlist}
                  />
                ))}
              </div>
            )}
          </section>
        )}

        {/* ----------------------------------------------------------------- */}
        {/* CASE B: DEFAULT "ALL" HOME CANVAS                                 */}
        {/* ----------------------------------------------------------------- */}
        {activeCategory === 'all' && !showFilteredSearchCanvas && (
          <>
            {isLoadingListings ? (
              <div className="space-y-6 sm:space-y-11">
                <CarouselSectionSkeleton titleWidth="w-36 sm:w-44" count={8} variant="recent" />
                <CarouselSectionSkeleton titleWidth="w-28 sm:w-36" count={6} variant="wishlist" />
                <CarouselSectionSkeleton titleWidth="w-28 sm:w-64" count={6} variant="wishlist" />
                <CarouselSectionSkeleton titleWidth="w-24 sm:w-60" count={6} variant="wishlist" />
                <div aria-hidden="true" className="md:hidden h-12 w-full rounded-full qaaga-skeleton" />
              </div>
            ) : allListings.length === 0 ? (
              <section className="py-16 px-6 rounded-3xl border border-slate-200 bg-slate-50/60 text-center space-y-3">
                <p className="text-lg font-bold text-slate-900">
                  {listingsStatus === 'error'
                    ? 'Unable to connect to live Supabase inventory'
                    : 'No published listings in Supabase yet'}
                </p>
                <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto">
                  {listingsError ||
                    'Listings published by hosts or synced to Supabase will appear here automatically in real time.'}
                </p>
                <div className="flex items-center justify-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={loadListingsFromSupabase}
                    className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
                  >
                    <RefreshCw size={13} />
                    <span>Retry Sync</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsHostModalOpen(true);
                      navigateTo('/host');
                    }}
                    className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-[#C72B62] hover:bg-[#ad2253] text-white text-xs font-semibold cursor-pointer"
                  >
                    <Plus size={14} />
                    <span>Publish First Listing</span>
                  </button>
                </div>
              </section>
            ) : (
              <>
                {/* ROW 1: Recently viewed */}
                {recentlyViewedListings.length > 0 && (
                  <section
                    aria-labelledby="heading-recently-viewed"
                    className="group/recent space-y-2.5 sm:space-y-3.5"
                  >
                    <div className="flex items-center justify-between gap-4">
                      <h2
                        id="heading-recently-viewed"
                        className="text-[15px] sm:text-[20px] font-bold text-slate-900 sm:text-slate-950 tracking-[-0.02em]"
                      >
                        Recently viewed
                      </h2>

                      <div className="hidden sm:flex items-center gap-2 opacity-0 group-hover/recent:opacity-100 focus-within:opacity-100 transition-opacity">
                        <button
                          type="button"
                          aria-label="Scroll recently viewed left"
                          onClick={() => scrollCarousel(recentCarouselRef, 'left')}
                          className="w-8 h-8 rounded-full border border-slate-200 bg-white hover:border-slate-400 text-slate-700 flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <ChevronLeft size={16} />
                        </button>
                        <button
                          type="button"
                          aria-label="Scroll recently viewed right"
                          onClick={() => scrollCarousel(recentCarouselRef, 'right')}
                          className="w-8 h-8 rounded-full border border-slate-200 bg-white hover:border-slate-400 text-slate-700 flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <ChevronRight size={16} />
                        </button>
                      </div>
                    </div>

                    <div
                      ref={recentCarouselRef}
                      className="carousel-scroll flex gap-2.5 sm:gap-4 overflow-x-auto scrollbar-none snap-x snap-mandatory scroll-smooth pb-1"
                    >
                      {recentlyViewedListings.map((item, idx) => (
                        <ListingCard
                          key={`recent-${item.id}`}
                          item={item}
                          priority={idx < 5}
                          isSaved={wishlistIds.includes(item.id)}
                          isUserToggled={Boolean(userToggledHearts[item.id])}
                          formattedPrice={formatPrice(item.category === 'stay' ? (item.oneNightPriceUsd ?? item.twoNightPriceUsd / 2) * 2 : item.twoNightPriceUsd, item.category === 'stay' ? 1 : 2)}
                          activeNights={item.category === 'stay' ? 1 : activeNights}
                          carouselItem={true}
                          variant="recent"
                          onOpen={handleOpenListing}
                          onToggleWishlist={handleToggleWishlist}
                        />
                      ))}
                    </div>
                  </section>
                )}

                {/* ROW 2: Wishlist */}
                <section aria-labelledby="heading-wishlist" className="space-y-2.5 sm:space-y-3.5">
                  <div className="flex items-center justify-between gap-4">
                    <h2
                      id="heading-wishlist"
                      className="text-[15px] sm:text-[20px] font-bold text-slate-900 sm:text-slate-950 tracking-[-0.02em]"
                    >
                      Wishlist
                    </h2>

                    <button
                      type="button"
                      aria-label="Explore wishlist"
                      onClick={() => {
                        setExplorerOnlyFavorites(false);
                        setExplorerSort('recommended');
                        setExplorerCollection({ mode: 'wishlist', title: 'Wishlist' });
                      }}
                      className="sm:hidden w-7 h-7 rounded-full bg-slate-300/85 hover:bg-[#FF2E5B] text-white flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                    >
                      <ArrowRight size={14} strokeWidth={2.5} />
                    </button>

                    {wishlistListings.length > 6 && (
                      <div className="hidden sm:flex items-center gap-2">
                        <button
                          type="button"
                          aria-label="Scroll wishlist left"
                          onClick={() => scrollCarousel(wishlistCarouselRef, 'left')}
                          className="w-8 h-8 rounded-full border border-slate-200 bg-white hover:border-slate-400 text-slate-700 flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <ChevronLeft size={16} />
                        </button>
                        <button
                          type="button"
                          aria-label="Scroll wishlist right"
                          onClick={() => scrollCarousel(wishlistCarouselRef, 'right')}
                          className="w-8 h-8 rounded-full border border-slate-200 bg-white hover:border-slate-400 text-slate-700 flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <ChevronRight size={16} />
                        </button>
                      </div>
                    )}
                  </div>

                  {wishlistListings.length === 0 ? (
                    <div className="py-5 sm:py-8 px-4 sm:px-6 rounded-2xl sm:rounded-3xl border border-slate-200/80 bg-slate-50/60 sm:bg-white flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                      <div>
                        <p className="text-xs sm:text-sm font-bold text-slate-900">
                          Your Wishlist is currently empty
                        </p>
                        <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5">
                          Tap the heart icon on any home to save it to your wishlist.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div
                      ref={wishlistCarouselRef}
                      className="carousel-scroll flex gap-3 sm:gap-4 overflow-x-auto scrollbar-none snap-x snap-mandatory scroll-smooth pb-1"
                    >
                      {wishlistListings.map((item) => (
                        <ListingCard
                          key={`wish-${item.id}`}
                          item={item}
                          isSaved={true}
                          isUserToggled={Boolean(userToggledHearts[item.id])}
                          formattedPrice={formatPrice(item.category === 'stay' ? (item.oneNightPriceUsd ?? item.twoNightPriceUsd / 2) * 2 : item.twoNightPriceUsd, item.category === 'stay' ? 1 : 2)}
                          activeNights={item.category === 'stay' ? 1 : activeNights}
                          carouselItem={true}
                          variant="wishlist"
                          onOpen={handleOpenListing}
                          onToggleWishlist={handleToggleWishlist}
                        />
                      ))}
                    </div>
                  )}
                </section>

                {/* ROW 3: Popular */}
                {popularKLListings.length > 0 && (
                  <section aria-labelledby="heading-popular-kl" className="space-y-2.5 sm:space-y-3.5">
                    <div className="flex items-center sm:items-start justify-between gap-4">
                      <div>
                        <button
                          type="button"
                          onClick={() => {
                            setExplorerOnlyFavorites(false);
                            setExplorerSort('recommended');
                            setExplorerCollection({
                              mode: 'popular-kl',
                              title: 'Popular homes in Kuala Lumpur',
                            });
                          }}
                          className="group inline-flex items-center gap-2 text-left cursor-pointer"
                        >
                          <h2
                            id="heading-popular-kl"
                            className="text-[15px] sm:text-[20px] font-bold text-slate-900 sm:text-slate-950 tracking-[-0.02em] group-hover:text-[#C72B62] transition-colors"
                          >
                            <span className="sm:hidden">Popular</span>
                            <span className="hidden sm:inline">Popular homes in Kuala Lumpur</span>
                          </h2>
                          <span className="hidden sm:flex w-7 h-7 rounded-full bg-slate-100 group-hover:bg-[#C72B62] group-hover:text-white text-slate-800 items-center justify-center transition-colors shrink-0">
                            <ArrowRight size={15} strokeWidth={2.3} />
                          </span>
                        </button>
                        <p className="hidden sm:block text-[13.5px] text-slate-500 mt-0.5">
                          Malaysian capital with skyline views
                        </p>
                      </div>

                      <button
                        type="button"
                        aria-label="Explore popular homes"
                        onClick={() => {
                          setExplorerOnlyFavorites(false);
                          setExplorerSort('recommended');
                          setExplorerCollection({
                            mode: 'popular-kl',
                            title: 'Popular homes in Kuala Lumpur',
                          });
                        }}
                        className="sm:hidden w-7 h-7 rounded-full bg-slate-300/85 hover:bg-[#FF2E5B] text-white flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                      >
                        <ArrowRight size={14} strokeWidth={2.5} />
                      </button>

                      <div className="hidden sm:flex items-center gap-2 shrink-0 pt-0.5">
                        <button
                          type="button"
                          aria-label="Previous popular homes"
                          onClick={() => scrollCarousel(popularCarouselRef, 'left')}
                          className="w-8 h-8 rounded-full border border-slate-200 bg-slate-50/80 hover:bg-white hover:border-slate-400 text-slate-600 flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <ChevronLeft size={16} />
                        </button>
                        <button
                          type="button"
                          aria-label="Next popular homes"
                          onClick={() => scrollCarousel(popularCarouselRef, 'right')}
                          className="w-8 h-8 rounded-full border border-slate-200 bg-white hover:border-slate-400 text-slate-800 flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <ChevronRight size={16} />
                        </button>
                      </div>
                    </div>

                    <div
                      ref={popularCarouselRef}
                      className="carousel-scroll flex gap-3 sm:gap-4 overflow-x-auto scrollbar-none snap-x snap-mandatory scroll-smooth pb-1"
                    >
                      {popularKLListings.map((item) => (
                        <ListingCard
                          key={`popular-${item.id}`}
                          item={item}
                          isSaved={wishlistIds.includes(item.id)}
                          isUserToggled={Boolean(userToggledHearts[item.id])}
                          formattedPrice={formatPrice(item.category === 'stay' ? (item.oneNightPriceUsd ?? item.twoNightPriceUsd / 2) * 2 : item.twoNightPriceUsd, item.category === 'stay' ? 1 : 2)}
                          activeNights={item.category === 'stay' ? 1 : activeNights}
                          carouselItem={true}
                          variant="wishlist"
                          onOpen={handleOpenListing}
                          onToggleWishlist={handleToggleWishlist}
                        />
                      ))}
                    </div>
                  </section>
                )}

                {/* ROW 4: Offer / Experiences & Hospitality Services in KL */}
                {curatedExperiencesAndServices.length > 0 && (
                  <section
                    aria-labelledby="heading-experiences-services"
                    className="pt-0 sm:pt-2 space-y-2.5 sm:space-y-3.5"
                  >
                    <div className="flex items-center sm:items-start justify-between gap-4">
                      <div>
                        <button
                          type="button"
                          onClick={() => {
                            setExplorerOnlyFavorites(false);
                            setExplorerSort('recommended');
                            setExplorerCollection({
                              mode: 'experiences-services',
                              title: 'Experiences & services in Kuala Lumpur',
                            });
                          }}
                          className="group inline-flex items-center gap-2 text-left cursor-pointer"
                        >
                          <h2
                            id="heading-experiences-services"
                            className="text-[15px] sm:text-[20px] font-bold text-slate-900 sm:text-slate-950 tracking-[-0.02em] group-hover:text-[#C72B62] transition-colors"
                          >
                            <span className="sm:hidden">Offer</span>
                            <span className="hidden sm:inline">Experiences & services in Kuala Lumpur</span>
                          </h2>
                          <span className="hidden sm:flex w-7 h-7 rounded-full bg-slate-100 group-hover:bg-[#C72B62] group-hover:text-white text-slate-800 items-center justify-center transition-colors shrink-0">
                            <ArrowRight size={15} strokeWidth={2.3} />
                          </span>
                        </button>
                        <p className="hidden sm:block text-[13.5px] text-slate-500 mt-0.5">
                          Local night-market tours, private chefs, airport chauffeurs & spa care
                        </p>
                      </div>

                      <button
                        type="button"
                        aria-label="Explore offers and experiences"
                        onClick={() => {
                          setExplorerOnlyFavorites(false);
                          setExplorerSort('recommended');
                          setExplorerCollection({
                            mode: 'experiences-services',
                            title: 'Experiences & services in Kuala Lumpur',
                          });
                        }}
                        className="sm:hidden w-7 h-7 rounded-full bg-slate-300/85 hover:bg-[#FF2E5B] text-white flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                      >
                        <ArrowRight size={14} strokeWidth={2.5} />
                      </button>

                      <div className="hidden sm:flex items-center gap-2 shrink-0 pt-0.5">
                        <button
                          type="button"
                          aria-label="Previous experiences and services"
                          onClick={() => scrollCarousel(curatedCarouselRef, 'left')}
                          className="w-8 h-8 rounded-full border border-slate-200 bg-slate-50/80 hover:bg-white hover:border-slate-400 text-slate-600 flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <ChevronLeft size={16} />
                        </button>
                        <button
                          type="button"
                          aria-label="Next experiences and services"
                          onClick={() => scrollCarousel(curatedCarouselRef, 'right')}
                          className="w-8 h-8 rounded-full border border-slate-200 bg-white hover:border-slate-400 text-slate-800 flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <ChevronRight size={16} />
                        </button>
                      </div>
                    </div>

                    <div
                      ref={curatedCarouselRef}
                      className="carousel-scroll flex gap-3 sm:gap-4 overflow-x-auto scrollbar-none snap-x snap-mandatory scroll-smooth pb-1"
                    >
                      {curatedExperiencesAndServices.map((item) => (
                        <ListingCard
                          key={`curated-${item.id}`}
                          item={item}
                          isSaved={wishlistIds.includes(item.id)}
                          isUserToggled={Boolean(userToggledHearts[item.id])}
                          formattedPrice={formatPrice(item.category === 'stay' ? (item.oneNightPriceUsd ?? item.twoNightPriceUsd / 2) * 2 : item.twoNightPriceUsd, item.category === 'stay' ? 1 : 2)}
                          activeNights={item.category === 'stay' ? 1 : activeNights}
                          carouselItem={true}
                          variant="wishlist"
                          onOpen={handleOpenListing}
                          onToggleWishlist={handleToggleWishlist}
                        />
                      ))}
                    </div>
                  </section>
                )}

                {/* MOBILE FULL-WIDTH CORAL-PINK CTA BUTTON */}
                <div className="md:hidden pt-1">
                  <Link
                    href="/properties"
                    prefetch={true}
                    className="w-full h-12 rounded-full bg-[#FF2E5B] hover:bg-[#E61E4D] active:scale-[0.99] text-white text-[15px] font-bold flex items-center justify-center shadow-[0_6px_18px_rgba(255,46,91,0.28)] transition-all"
                  >
                    see more
                  </Link>
                </div>
              </>
            )}
          </>
        )}

        {/* ----------------------------------------------------------------- */}
        {/* CASE C: DEDICATED STAY / EXPERIENCES / SERVICES CATEGORY VIEWS    */}
        {/* ----------------------------------------------------------------- */}
        {activeCategory !== 'all' && (
          <section aria-label={`${activeCategory} category`} className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-slate-100">
              <div>
                <h1 className="text-2xl sm:text-[26px] font-bold text-slate-950 tracking-[-0.02em]">
                  {activeCategory === 'stay'
                    ? 'Stays in Kuala Lumpur'
                    : activeCategory === 'experiences'
                    ? 'Experiences in Kuala Lumpur'
                    : 'Hospitality Services in Kuala Lumpur'}
                </h1>
                <p className="text-xs sm:text-sm text-slate-500 mt-1">
                  {activeCategory === 'stay'
                    ? 'Skyline apartments, private rooms & infinity-pool condos verified by qaaga.com'
                    : activeCategory === 'experiences'
                    ? 'Hosted culinary walks, rooftop photography & cultural sessions led by locals'
                    : 'On-demand airport transfers, private in-residence chefs & wellness specialists'}
                </p>
              </div>

              <div className="flex items-center gap-2.5 self-start sm:self-auto">
                <SlidersHorizontal size={15} className="text-slate-500 shrink-0" />
                <select
                  aria-label="Sort category listings"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortOption)}
                  className="h-9 px-3.5 rounded-full border border-slate-300 bg-white text-xs font-semibold text-slate-800 focus:outline-none focus:border-[#C72B62] cursor-pointer"
                >
                  <option value="recommended">Sort: Recommended</option>
                  <option value="price-asc">Price: Low to High</option>
                  <option value="price-desc">Price: High to Low</option>
                  <option value="rating">Highest Rated</option>
                </select>
              </div>
            </div>

            {/* Clean Interactive Filter Controls */}
            <div className="qaaga-horizontal-rail flex items-center gap-2 overflow-x-auto scrollbar-none scroll-smooth pb-1">
              {(activeCategory === 'stay'
                ? STAY_SUBFILTERS
                : activeCategory === 'experiences'
                ? EXPERIENCE_SUBFILTERS
                : SERVICE_SUBFILTERS
              ).map((chip) => {
                const isSelected = subFilter === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setSubFilter(chip.id)}
                    className={`px-4 py-2 rounded-full text-xs font-semibold whitespace-nowrap border transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#C72B62] text-white border-[#C72B62]'
                        : 'bg-white text-slate-700 border-slate-300 hover:border-slate-900'
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>

            {isLoadingListings ? (
              <SearchGridSkeleton count={12} />
            ) : categoryListings.length === 0 ? (
              <div className="py-12 px-6 rounded-3xl border border-slate-200 text-center space-y-3">
                <p className="text-sm font-bold text-slate-900">
                  No listings match this filter combination
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSubFilter('all');
                    setWhereQuery('');
                  }}
                  className="px-4 py-2 rounded-full bg-[#C72B62] text-white text-xs font-semibold cursor-pointer"
                >
                  Reset filters
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 2xl:grid-cols-7 min-[1920px]:grid-cols-8 min-[2560px]:grid-cols-10 gap-x-5 gap-y-7">
                {categoryListings.map((item, idx) => (
                  <ListingCard
                    key={`cat-${item.id}`}
                    item={item}
                    priority={idx < 6}
                    isSaved={wishlistIds.includes(item.id)}
                    isUserToggled={Boolean(userToggledHearts[item.id])}
                    formattedPrice={formatPrice(item.category === 'stay' ? (item.oneNightPriceUsd ?? item.twoNightPriceUsd / 2) * 2 : item.twoNightPriceUsd, item.category === 'stay' ? 1 : 2)}
                    activeNights={item.category === 'stay' ? 1 : activeNights}
                    vividSavedState={true}
                    onOpen={handleOpenListing}
                    onToggleWishlist={handleToggleWishlist}
                  />
                ))}
              </div>
            )}
          </section>
        )}
      </main>

      {/* =================================================================== */}
      {/* HOSPITALITY FOOTER                                                  */}
      {/* =================================================================== */}
      <footer className="border-t border-slate-200 bg-slate-50/70">
        <div className="w-full px-4 sm:px-6 lg:px-10 xl:px-12 2xl:px-16 3xl:px-20 py-10 space-y-8">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-5 gap-8 text-xs text-slate-600">
            <div className="space-y-2.5">
              <button
                type="button"
                aria-label="qaaga.com footer home"
                onClick={handleResetHome}
                className="inline-flex items-center leading-none cursor-pointer"
              >
                <BrandLogo branding={branding} variant="footer" />
              </button>
              <p className="leading-relaxed text-slate-500">
                Stays, local experiences, and hospitality services across Kuala Lumpur —
                from Bukit Bintang penthouses to Kampung Bahru skyline condos.
              </p>
            </div>

            <div className="space-y-2">
              <p className="font-bold text-slate-900">Explore Kuala Lumpur</p>
              <ul className="space-y-1.5">
                {['Bukit Bintang', 'Kampung Bahru', 'KLCC', 'Mont Kiara'].map((hood) => (
                  <li key={hood}>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveCategory('all');
                        setWhereQuery(hood);
                        setSearchSubmitted(true);
                        smoothScrollTo(0, { duration: 1.0 });
                      }}
                      className="hover:text-[#C72B62] hover:underline cursor-pointer"
                    >
                      Homes in {hood}
                    </button>
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-2">
              <p className="font-bold text-slate-900">Your Account</p>
              <ul className="space-y-1.5">
                <li>
                  <Link
                    href="/user/dashboard"
                    prefetch={true}
                    className="hover:text-[#C72B62] hover:underline"
                  >
                    Customer Dashboard
                  </Link>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => setIsTripsOpen(true)}
                    className="hover:text-[#C72B62] hover:underline cursor-pointer"
                  >
                    Trips & Reservations ({bookings.length})
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => setIsMessagesOpen(true)}
                    className="hover:text-[#C72B62] hover:underline cursor-pointer"
                  >
                    Host Messages ({threads.length})
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() =>
                      setExplorerCollection({ mode: 'wishlist', title: 'Wishlist' })
                    }
                    className="hover:text-[#C72B62] hover:underline cursor-pointer"
                  >
                    Saved Wishlist ({wishlistIds.length})
                  </button>
                </li>
              </ul>
            </div>

            <div className="space-y-2">
              <p className="font-bold text-slate-900">Hosting & Support</p>
              <ul className="space-y-1.5">
                <li>
                  <Link
                    href="/host/dashboard"
                    prefetch={true}
                    className="hover:text-[#C72B62] hover:underline"
                  >
                    Host Dashboard & Studio
                  </Link>
                </li>
                <li>
                  <Link
                    href="/properties"
                    prefetch={true}
                    className="hover:text-[#C72B62] hover:underline"
                  >
                    Browse All Properties
                  </Link>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => setIsHelpOpen(true)}
                    className="inline-flex items-center gap-1 hover:text-[#C72B62] hover:underline cursor-pointer"
                  >
                    <ShieldCheck size={13} className="text-[#C72B62]" />
                    <span>QaagaCover Protection</span>
                  </button>
                </li>
                <li>
                  <Link
                    href="/admin/dashboard"
                    prefetch={true}
                    className="inline-flex items-center gap-1 font-semibold text-slate-800 hover:text-[#C72B62] hover:underline"
                  >
                    <Shield size={13} className="text-[#C72B62]" />
                    <span>Admin Panel (Logo & Site)</span>
                  </Link>
                </li>
              </ul>
            </div>
          </div>

          <div className="pt-6 border-t border-slate-200/80 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
            <p>© 2026 qaaga.com · Stays, Experiences & Hospitality Services</p>

            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1 text-slate-700 font-semibold">
                <Globe size={14} className="text-[#C72B62]" />
                <span>English (US)</span>
              </span>
              <span aria-hidden="true">·</span>
              <div className="flex items-center gap-1">
                {(['USD', 'MYR', 'EUR', 'BDT'] as CurrencyCode[]).map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setCurrency(code)}
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                      currency === code
                        ? 'bg-[#C72B62] text-white'
                        : 'text-slate-600 hover:bg-slate-200/70'
                    }`}
                  >
                    {CURRENCY_CONFIG[code].label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </footer>

      {/* =================================================================== */}
      {/* MOBILE BOTTOM NAVIGATION BAR (Exact 5-icon photo layout)            */}
      {/* =================================================================== */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-[60] bg-white/95 backdrop-blur-md border-t border-slate-100 h-16 px-3 grid grid-cols-5 items-center"
      >
        {/* 1. Home */}
        <button
          type="button"
          aria-label="Home"
          onClick={handleResetHome}
          className="flex items-center justify-center min-w-[44px] min-h-[44px] cursor-pointer active:scale-95 transition-transform"
        >
          <span
            className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${
              activeCategory === 'all' && !isTripsOpen && !isMessagesOpen && !isProfileOpen && !isAuthModalOpen
                ? 'bg-[#FF2E5B] text-white shadow-[0_4px_12px_rgba(255,46,91,0.28)]'
                : 'bg-slate-200/80 text-slate-500'
            }`}
          >
            <Home size={20} strokeWidth={2.2} />
          </span>
        </button>

        {/* 2. Messages / Inbox */}
        <button
          type="button"
          aria-label="Messages"
          onClick={() => {
            setIsMessagesOpen(true);
            navigateTo('/messages');
          }}
          className="flex items-center justify-center min-w-[44px] min-h-[44px] cursor-pointer relative active:scale-95 transition-transform"
        >
          <div className="relative">
            <Mail
              size={25}
              strokeWidth={1.9}
              className={
                isMessagesOpen
                  ? 'text-[#FF2E5B]'
                  : 'text-[#C9CBD0] hover:text-slate-400 transition-colors'
              }
            />
            {threads.some((t) => t.unread) && (
              <span className="absolute -top-0.5 -right-1 bg-[#FF2E5B] w-2.5 h-2.5 rounded-full ring-2 ring-white" />
            )}
          </div>
        </button>

        {/* 3. Center '+' Create a customer request */}
        <button
          type="button"
          aria-label="Create a customer request"
          onClick={() => {
            if (!profile.email) {
              setIsAuthModalOpen(true);
              navigateTo('/login');
              return;
            }
            setIsRequestModalOpen(true);
            navigateTo('/requests');
          }}
          className="flex items-center justify-center min-w-[44px] min-h-[44px] cursor-pointer active:scale-95 transition-transform"
        >
          <span className="w-11 h-11 rounded-full bg-white border border-slate-300 ring-2 ring-slate-200/80 shadow-[0_2px_10px_rgba(15,23,42,0.08)] flex items-center justify-center">
            <Plus size={22} strokeWidth={2.5} className="text-[#FF2E5B]" />
          </span>
        </button>

        {/* 4. Bookings */}
        <button
          type="button"
          aria-label="Bookings"
          onClick={() => {
            setIsTripsOpen(true);
            navigateTo('/my-bookings');
          }}
          className="flex items-center justify-center min-w-[44px] min-h-[44px] cursor-pointer relative active:scale-95 transition-transform"
        >
          <div className="relative">
            <ClipboardList
              size={25}
              strokeWidth={1.9}
              className={
                isTripsOpen
                  ? 'text-[#FF2E5B]'
                  : 'text-[#C9CBD0] hover:text-slate-400 transition-colors'
              }
            />
            {bookings.length > 0 && (
              <span className="absolute -top-1 -right-2 bg-[#FF2E5B] text-white text-[9px] font-bold rounded-full w-4 h-4 flex items-center justify-center ring-2 ring-white">
                {bookings.length}
              </span>
            )}
          </div>
        </button>

        {/* 5. Profile */}
        <button
          type="button"
          aria-label="Profile"
          onClick={() => {
            if (profile.verified) {
              setIsProfileOpen(true);
              navigateTo('/profile');
            } else {
              setIsAuthModalOpen(true);
              navigateTo('/login');
            }
          }}
          className="flex items-center justify-center min-w-[44px] min-h-[44px] cursor-pointer active:scale-95 transition-transform"
        >
          <span
            className={`w-10 h-10 rounded-full flex items-center justify-center overflow-hidden transition-colors ${
              isAuthModalOpen || isProfileOpen
                ? 'bg-[#FF2E5B] text-white shadow-[0_4px_12px_rgba(255,46,91,0.28)]'
                : 'bg-[#C9CBD0] text-white'
            }`}
          >
            {profile.avatarUrl ? (
              <img
                src={profile.avatarUrl}
                alt={profile.fullName}
                className="w-full h-full object-cover"
              />
            ) : (
              <User size={21} className="fill-white text-white" />
            )}
          </span>
        </button>
      </nav>

      {/* =================================================================== */}
      {/* INTERACTIVE TOAST WITH UNDO                                         */}
      {/* =================================================================== */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-[260] bg-slate-950 text-white px-4 py-3 rounded-2xl shadow-xl flex items-center gap-3 text-xs sm:text-sm max-w-[92vw]"
        >
          <span className="truncate">{toast.message}</span>
          {toast.onUndo && (
            <button
              type="button"
              onClick={toast.onUndo}
              className="font-bold text-[#ff7aa8] hover:underline shrink-0 cursor-pointer"
            >
              {toast.undoLabel || 'Undo'}
            </button>
          )}
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => setToast(null)}
            className="text-slate-400 hover:text-white shrink-0 cursor-pointer"
          >
            <X size={15} />
          </button>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODALS                                                              */}
      {/* =================================================================== */}
      {selectedListing && (
        <ListingDetailModal
          listing={selectedListing}
          isSaved={wishlistIds.includes(selectedListing.id)}
          reviews={reviewsByListing[selectedListing.id] || []}
          initialNights={activeNights}
          initialGuests={Math.max(1, totalGuests || 2)}
          initialCheckIn={checkInIso}
          initialCheckOut={checkOutIso}
          dateRangeLabel={selectedDates.display || 'Nov 14 – Nov 16'}
          formatPrice={formatPrice}
          bookingSuccessCode={bookingSuccessCode}
          onClose={() => {
            setSelectedListing(null);
            navigateTo('/');
          }}
          onToggleWishlist={handleToggleWishlist}
          onShare={() => {
            if (typeof navigator !== 'undefined' && navigator.clipboard) {
              navigator.clipboard.writeText(window.location.href).catch(() => {});
            }
            showToast({ message: `Copied link to "${selectedListing.title}"` });
          }}
          onMessageHost={handleMessageHostFromListing}
          onConfirmBooking={handleConfirmBooking}
          onOpenTrips={() => {
            setSelectedListing(null);
            setIsTripsOpen(true);
            navigateTo('/my-bookings');
          }}
          onAddReview={handleAddReview}
        />
      )}

      {isRequestModalOpen && (
        <UniversalRequestModal
          profile={profile}
          onClose={() => {
            setIsRequestModalOpen(false);
            navigateTo('/');
          }}
        />
      )}

      {isHostModalOpen && (
        <HostStudioModal
          profile={profile}
          customListings={customListings}
          onClose={() => {
            setIsHostModalOpen(false);
            navigateTo('/');
          }}
          onOpenAuth={() => {
            setIsAuthModalOpen(true);
            navigateTo('/login');
          }}
          onCreateHostProfile={handleCreateHostProfileFromModal}
          onPublish={handlePublishHostListing}
          onDeleteCustomListing={handleDeleteCustomListing}
        />
      )}

      {isMessagesOpen && (
        <MessagesInboxModal
          threads={threads}
          activeThreadId={activeThreadId}
          currentUserEmail={profile.email}
          onSelectThread={async (id) => {
            setActiveThreadId(id);
            setThreads((prev) =>
              prev.map((t) => (t.id === id ? { ...t, unread: false } : t))
            );
            const ok = await markThreadReadInDatabase(id);
            if (!ok) showToast({ message: 'Unable to update message read status. Please retry.' });
          }}
          onSendMessage={handleSendMessage}
          onClose={() => {
            setIsMessagesOpen(false);
            navigateTo('/');
          }}
        />
      )}

      {isTripsOpen && (
        <TripsModal
          bookings={bookings}
          formatPrice={formatPrice}
          onCancelBooking={async (id) => {
            const ok = await cancelBookingInDatabase(id);
            if (!ok) {
              showToast({ message: 'Unable to cancel reservation in Supabase.' });
              return;
            }
            setBookings((prev) => prev.filter((b) => b.id !== id));
            showToast({ message: 'Reservation cancelled' });
          }}
          onOpenListingById={(listingId) => {
            const match = allListings.find((item) => item.id === listingId);
            setIsTripsOpen(false);
            if (match) handleOpenListing(match);
          }}
          onClose={() => {
            setIsTripsOpen(false);
            navigateTo('/');
          }}
        />
      )}

      {explorerCollection && (
        <CollectionExplorerModal
          title={explorerCollection.title}
          items={explorerItems}
          wishlistIds={wishlistIds}
          userToggledHearts={userToggledHearts}
          activeNights={activeNights}
          onlyGuestFavorites={explorerOnlyFavorites}
          sortBy={explorerSort}
          onToggleGuestFavorites={() => setExplorerOnlyFavorites((p) => !p)}
          onChangeSort={setExplorerSort}
          formatPrice={(usd, nightsOverride) => formatPrice(usd, nightsOverride)}
          onOpenListing={handleOpenListing}
          onToggleWishlist={handleToggleWishlist}
          onClose={() => {
            setExplorerCollection(null);
            navigateTo('/');
          }}
        />
      )}

      {isProfileOpen && (
        <UserProfileModal
          branding={branding}
          profile={profile}
          customListings={customListings}
          currency={currency}
          onChangeCurrency={(c) => {
            setCurrency(c);
            showToast({ message: `Switched currency to ${CURRENCY_CONFIG[c].label}` });
          }}
          onOpenHostModal={() => {
            setIsProfileOpen(false);
            setIsHostModalOpen(true);
            navigateTo('/host');
          }}
          onSave={async (updated) => {
            try {
              const saved = await saveUserProfileToDatabase(updated);
              setProfile(saved);
              showToast({ message: 'Account profile updated successfully' });
            } catch (err) {
              showToast({
                message:
                  err instanceof Error
                    ? err.message
                    : 'Unable to update profile in Supabase.',
              });
            }
          }}
          onLogout={async () => {
            await signOutFromSupabase();
            const guest: GuestProfile = {
              fullName: 'Guest User',
              email: '',
              city: 'Kuala Lumpur',
              verified: false,
              role: 'guest',
            };
            setProfile(guest);
            setBookings([]);
            setThreads([]);
            setNotifications([]);
            showToast({ message: 'Signed out successfully' });
            setIsProfileOpen(false);
            navigateTo('/');
          }}
          onClose={() => {
            setIsProfileOpen(false);
            navigateTo('/');
          }}
        />
      )}

      {isHelpOpen && (
        <HelpCenterModal
          onClose={() => {
            setIsHelpOpen(false);
            navigateTo('/');
          }}
        />
      )}

      {isAdminOpen && (
        <AdminPanelModal
          branding={branding}
          onUpdateBranding={handleUpdateBranding}
          onRemoveLogo={handleRemoveLogo}
          onRestoreDefaultLogo={handleRestoreDefaultLogo}
          allListings={allListings}
          customListings={customListings}
          onDeleteCustomListing={handleDeleteCustomListing}
          onOpenHostModal={() => {
            setIsHostModalOpen(true);
            navigateTo('/host');
          }}
          bookings={bookings}
          onCancelBooking={async (id) => {
            const ok = await cancelBookingInDatabase(id);
            if (!ok) {
              showToast({ message: 'Unable to cancel reservation in Supabase.' });
              return;
            }
            setBookings((prev) => prev.filter((b) => b.id !== id));
            showToast({ message: 'Reservation cancelled' });
          }}
          onClose={() => {
            setIsAdminOpen(false);
            navigateTo('/');
          }}
        />
      )}

      {/* Supabase Email OTP / Social Login Modal */}
      {isAuthModalOpen && (
        <AuthModal
          isOpen={isAuthModalOpen}
          onClose={() => {
            setIsAuthModalOpen(false);
            navigateTo('/');
          }}
          branding={branding}
          profile={profile}
          onUpdateProfile={(updated) => {
            setProfile(updated);
          }}
          onOpenAdminModal={openAdminPanel}
          onShowToast={showToast}
        />
      )}
    </div>
  );
};
