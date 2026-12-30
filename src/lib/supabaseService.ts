import { getAccessToken, getSupabase, isSupabaseConfigured } from './supabaseClient';
import {
  BookingRecord,
  GuestProfile,
  HostThread,
  ListingReview,
  QaagaListing,
} from '@/data/listings';

/* ========================================================================= */
/* 0. REQUEST DEDUPLICATION & SHORT-TTL RESPONSE CACHE                       */
/* ========================================================================= */
export type FetchStatus = 'ok' | 'empty' | 'error';

export interface ServiceResult<T> {
  data: T;
  status: FetchStatus;
  error?: string;
}

const inFlightRequests = new Map<string, Promise<unknown>>();
const responseCache = new Map<string, { data: unknown; timestamp: number }>();

async function dedupFetch<T>(
  key: string,
  fetcher: () => Promise<T>,
  ttlMs = 15000
): Promise<T> {
  const cached = responseCache.get(key);
  if (cached && Date.now() - cached.timestamp < ttlMs) {
    return cached.data as T;
  }

  const existingPromise = inFlightRequests.get(key);
  if (existingPromise) {
    return existingPromise as Promise<T>;
  }

  const promise = fetcher()
    .then((result) => {
      const isErrorResult =
        result &&
        typeof result === 'object' &&
        'status' in (result as Record<string, unknown>) &&
        (result as Record<string, unknown>).status === 'error';
      if (!isErrorResult) {
        responseCache.set(key, { data: result, timestamp: Date.now() });
      }
      return result;
    })
    .finally(() => {
      inFlightRequests.delete(key);
    });

  inFlightRequests.set(key, promise);
  return promise;
}

export function invalidateServiceCache(prefix?: string): void {
  if (!prefix) {
    responseCache.clear();
    return;
  }
  for (const key of responseCache.keys()) {
    if (key.startsWith(prefix)) {
      responseCache.delete(key);
    }
  }
}

async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const token = await getAccessToken();
  const headers = new Headers(init.headers || {});
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!headers.has('Content-Type') && !(init.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, headers });
}

export async function signOutFromSupabase(): Promise<void> {
  invalidateServiceCache();
  const supabase = getSupabase();
  if (supabase) {
    await supabase.auth.signOut().catch(() => {});
  }
  if (typeof window !== 'undefined') {
    try {
      localStorage.removeItem('qaaga_v3_profile');
    } catch {}
  }
}

function mapDbListingToModel(row: Record<string, unknown>): QaagaListing {
  const image =
    typeof row.image === 'string' && row.image ? row.image : '/assets/kl-ui/kl-1.jpg';
  const gallery = Array.isArray(row.gallery)
    ? row.gallery.filter((x): x is string => typeof x === 'string' && x.length > 0).slice(0, 10)
    : [];
  const galleryBase = gallery.length > 0 ? gallery : [image];
  const galleryDetails = Array.isArray(row.gallery_details)
    ? row.gallery_details
        .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
        .map((item, index) => ({
          url: typeof item.url === 'string' ? item.url : galleryBase[index] || image,
          title: typeof item.title === 'string' && item.title.trim() ? item.title.trim() : `Photo ${index + 1}`,
          type: item.type === 'video' ? 'video' as const : 'image' as const,
          source: item.source === 'youtube' ? 'youtube' as const : item.source === 'upload' ? 'upload' as const : undefined,
        }))
        .filter((item) => Boolean(item.url))
        .slice(0, 13)
    : [];

  return {
    id: String(row.id),
    title: String(row.title || 'Untitled Listing'),
    area: String(row.area || 'Kuala Lumpur'),
    city: String(row.city || 'Kuala Lumpur'),
    subType: String(row.sub_type || row.property_type || 'Apartment'),
    category: (row.category as QaagaListing['category']) || 'stay',
    twoNightPriceUsd:
      Number(row.two_night_price_usd) ||
      (Number(row.price_daily) ? Number(row.price_daily) * 2 : 120),
    oneNightPriceUsd:
      Number(row.price_daily) ||
      Math.max(1, Math.round((Number(row.two_night_price_usd) || 120) / 2)),
    rating: String(row.rating ?? '5.0'),
    reviewsCount: Number(row.reviews_count) || 0,
    guestFavorite: Boolean(row.guest_favorite ?? row.is_featured),
    image,
    gallery: galleryBase,
    galleryDetails: galleryDetails.length > 0
      ? galleryDetails
      : galleryBase.slice(0, 10).map((url, index) => ({ url, title: index === 0 ? 'Cover Photo' : `Photo ${index + 1}` })),
    maxGuests: Number(row.max_guests) || 2,
    bedrooms: String(row.bedrooms || '1 bedroom'),
    hostName: String(row.host_name || 'Host'),
    hostEmail: typeof row.host_email === 'string' ? row.host_email : undefined,
    hostYears: Number(row.host_years) || 1,
    amenities: Array.isArray(row.amenities)
      ? row.amenities.filter((x): x is string => typeof x === 'string')
      : [],
    description: String(row.description || ''),
    status: typeof row.status === 'string' ? row.status : 'active',
    inPopularKL: Boolean(row.in_popular_kl),
  };
}

/* ========================================================================= */
/* 1. LISTINGS DATABASE OPERATIONS (REAL SUPABASE, ZERO FAKE FALLBACKS)      */
/* ========================================================================= */
export async function fetchListingsWithStatus(): Promise<ServiceResult<QaagaListing[]>> {
  return dedupFetch('listings:all', async () => {
    const supabase = getSupabase();
    if (!supabase || !isSupabaseConfigured()) {
      return {
        data: [],
        status: 'error',
        error: 'Supabase is not configured. Please add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.',
      };
    }

    try {
      const { data, error } = await supabase
        .from('public_property_feed')
        .select('*')
        .eq('status', 'active')
        .order('created_at', { ascending: false });

      if (!error && Array.isArray(data)) {
        const items = data.map((row) => mapDbListingToModel(row as Record<string, unknown>));
        return {
          data: items,
          status: items.length > 0 ? 'ok' : 'empty',
        };
      }

      if (typeof window !== 'undefined') {
        const apiRes = await fetch('/api/listings', { cache: 'no-store' });
        const payload = await apiRes.json().catch(() => ({}));
        if (apiRes.ok && Array.isArray(payload.listings)) {
          const items = payload.listings as QaagaListing[];
          return {
            data: items,
            status: items.length > 0 ? 'ok' : 'empty',
          };
        }
        return {
          data: [],
          status: 'error',
          error: payload?.error || error?.message || 'Unable to load properties.',
        };
      }

      return {
        data: [],
        status: 'error',
        error: error?.message || 'Unable to load properties.',
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to reach Supabase listings feed.';
      return { data: [], status: 'error', error: msg };
    }
  });
}

export async function getListingsFromDatabase(): Promise<QaagaListing[]> {
  const res = await fetchListingsWithStatus();
  return res.data;
}

export async function getListingByIdFromDatabase(id: string): Promise<QaagaListing | null> {
  const res = await fetchListingsWithStatus();
  return res.data.find((item) => item.id === id) || null;
}

export async function insertListingToDatabase(
  listing: QaagaListing & {
    hostEmail?: string;
    propertyType?: string;
    roomType?: string;
    priceDaily?: number;
    priceWeekly?: number;
    priceMonthly?: number;
    bathrooms?: number;
    beds?: number;
    facilities?: Record<string, boolean>;
    status?: string;
  },
  isUpdate = false
): Promise<QaagaListing> {
  invalidateServiceCache('listings:');
  invalidateServiceCache('host_props:');
  invalidateServiceCache('admin:stats');

  const res = await authFetch('/api/listings', {
    method: isUpdate ? 'PATCH' : 'POST',
    body: JSON.stringify(listing),
  });
  const payload = await res.json().catch(() => ({}));

  if (!res.ok || !payload?.listing) {
    throw new Error(payload?.error || `Failed to save listing (HTTP ${res.status})`);
  }

  return payload.listing as QaagaListing;
}

export async function getAllPropertiesForAdmin(): Promise<PropertyRecord[]> {
  const res = await authFetch('/api/listings?includeAll=true', {
    method: 'GET',
    cache: 'no-store',
  });
  const payload = await res.json().catch(() => ({}));

  if (!res.ok || !Array.isArray(payload?.listings)) {
    throw new Error(payload?.error || `Unable to load host listings (HTTP ${res.status})`);
  }

  return payload.listings as PropertyRecord[];
}

export interface DeleteListingResult {
  deleted: boolean;
  archived: boolean;
  message?: string;
}

export async function deleteListingFromDatabaseDetailed(id: string): Promise<DeleteListingResult> {
  invalidateServiceCache('listings:');
  invalidateServiceCache('host_props:');
  invalidateServiceCache('admin:stats');

  const res = await authFetch(`/api/listings?id=${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  const payload = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new Error(payload?.error || `Failed to delete listing (HTTP ${res.status})`);
  }

  return {
    deleted: Boolean(payload?.deleted),
    archived: Boolean(payload?.archived),
    message: typeof payload?.message === 'string' ? payload.message : undefined,
  };
}

export async function deleteListingFromDatabase(id: string): Promise<boolean> {
  try {
    await deleteListingFromDatabaseDetailed(id);
    return true;
  } catch {
    return false;
  }
}

/* ========================================================================= */
/* 2. BOOKINGS DATABASE OPERATIONS (REAL SUPABASE)                           */
/* ========================================================================= */
export async function fetchBookingsWithStatus(
  guestEmail?: string
): Promise<ServiceResult<BookingRecord[]>> {
  const cacheKey = `bookings:${guestEmail ? guestEmail.trim().toLowerCase() : 'self'}`;
  return dedupFetch(cacheKey, async () => {
    if (!isSupabaseConfigured()) {
      return { data: [], status: 'error', error: 'Supabase is not configured.' };
    }

    const token = await getAccessToken();
    if (!token) {
      return { data: [], status: 'empty' };
    }

    try {
      const qs = guestEmail ? `?email=${encodeURIComponent(guestEmail.trim().toLowerCase())}` : '';
      const res = await authFetch(`/api/bookings${qs}`);
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { data: [], status: 'error', error: payload?.error || `HTTP ${res.status}` };
      }

      const items = Array.isArray(payload.bookings) ? (payload.bookings as BookingRecord[]) : [];
      return { data: items, status: items.length > 0 ? 'ok' : 'empty' };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to fetch bookings.';
      return { data: [], status: 'error', error: msg };
    }
  });
}

export async function getBookingsFromDatabase(
  guestEmail?: string
): Promise<BookingRecord[]> {
  const res = await fetchBookingsWithStatus(guestEmail);
  return res.data;
}

export async function insertBookingToDatabase(
  booking: BookingRecord & {
    checkIn?: string;
    checkOut?: string;
    hostEmail?: string;
    specialRequests?: string;
  },
  guestEmail: string,
  guestName: string
): Promise<BookingRecord> {
  invalidateServiceCache('bookings:');
  invalidateServiceCache('host_bookings:');
  invalidateServiceCache('admin:stats');

  const res = await authFetch('/api/bookings', {
    method: 'POST',
    body: JSON.stringify({
      ...booking,
      propertyId: booking.listingId,
      guestEmail: guestEmail.trim().toLowerCase(),
      guestName,
    }),
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok || !payload?.booking) {
    throw new Error(payload?.error || `Booking creation failed (HTTP ${res.status})`);
  }

  return payload.booking as BookingRecord;
}

export async function cancelBookingInDatabase(
  id: string,
  reason?: string
): Promise<boolean> {
  invalidateServiceCache('bookings:');
  invalidateServiceCache('host_bookings:');
  invalidateServiceCache('admin:stats');

  const res = await authFetch('/api/bookings', {
    method: 'PATCH',
    body: JSON.stringify({
      id,
      status: 'Cancelled',
      cancellationReason: reason,
    }),
  });
  return res.ok;
}

/* ========================================================================= */
/* 3. REVIEWS DATABASE OPERATIONS                                            */
/* ========================================================================= */
export async function getReviewsFromDatabase(
  listingId: string
): Promise<ListingReview[]> {
  return dedupFetch(`reviews:${listingId}`, async () => {
    if (!isSupabaseConfigured()) return [];

    try {
      const res = await fetch(`/api/reviews?listingId=${encodeURIComponent(listingId)}`);
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload?.error || `Unable to load your properties (HTTP ${res.status}).`);
      return Array.isArray(payload.reviews) ? (payload.reviews as ListingReview[]) : [];
    } catch {
      return [];
    }
  });
}

export async function insertReviewToDatabase(
  listingId: string,
  review: { author: string; rating: number; comment: string }
): Promise<ListingReview> {
  invalidateServiceCache(`reviews:${listingId}`);

  const res = await authFetch('/api/reviews', {
    method: 'POST',
    body: JSON.stringify({
      listingId,
      author: review.author,
      rating: review.rating,
      comment: review.comment,
    }),
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok || !payload?.review) {
    throw new Error(payload?.error || `Failed to submit review (HTTP ${res.status})`);
  }
  return payload.review as ListingReview;
}

/* ========================================================================= */
/* 4. MESSAGES & INBOX OPERATIONS                                            */
/* ========================================================================= */
export async function fetchThreadsWithStatus(): Promise<ServiceResult<HostThread[]>> {
  return dedupFetch('threads:all', async () => {
    if (!isSupabaseConfigured()) {
      return { data: [], status: 'error', error: 'Supabase is not configured.' };
    }

    const token = await getAccessToken();
    if (!token) {
      return { data: [], status: 'empty' };
    }

    try {
      const res = await authFetch('/api/messages');
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { data: [], status: 'error', error: payload?.error || `HTTP ${res.status}` };
      }
      const threads = Array.isArray(payload.threads) ? (payload.threads as HostThread[]) : [];
      return { data: threads, status: threads.length > 0 ? 'ok' : 'empty' };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Threads query error.';
      return { data: [], status: 'error', error: msg };
    }
  });
}

export async function getThreadsFromDatabase(): Promise<HostThread[]> {
  const res = await fetchThreadsWithStatus();
  return res.data;
}

export async function createPropertyThreadInDatabase(propertyId: string): Promise<HostThread> {
  const res = await authFetch('/api/messages', {
    method: 'POST',
    body: JSON.stringify({ action: 'create-thread', propertyId }),
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok || !payload?.thread) {
    throw new Error(payload?.error || `Unable to start conversation (HTTP ${res.status})`);
  }
  invalidateServiceCache('threads:');
  const refreshed = await fetchThreadsWithStatus();
  const savedThread = refreshed.data.find((thread) => thread.id === String(payload.thread.id));
  return savedThread || (payload.thread as HostThread);
}

export async function markThreadReadInDatabase(threadId: string): Promise<boolean> {
  const res = await authFetch('/api/messages', {
    method: 'PATCH',
    body: JSON.stringify({ threadId }),
  });
  if (!res.ok) return false;
  invalidateServiceCache('threads:');
  return true;
}

export async function sendMessageToDatabase(
  threadId: string,
  message: {
    sender: 'host' | 'guest' | 'admin';
    text: string;
    time: string;
    hostName?: string;
    hostEmail?: string;
    listingTitle?: string;
    listingImage?: string;
  }
): Promise<boolean> {
  invalidateServiceCache('threads:');
  const res = await authFetch('/api/messages', {
    method: 'POST',
    body: JSON.stringify({
      threadId,
      ...message,
    }),
  });
  return res.ok;
}

/* ========================================================================= */
/* 5. STORAGE FILE UPLOAD (SUPABASE STORAGE ONLY — NO BASE64 FALLBACK)       */
/* ========================================================================= */
export async function uploadFileToSupabaseStorage(
  file: File,
  bucket: 'qaaga-listings' | 'qaaga-branding' | 'qaaga-avatars' | 'qaaga-verifications' = 'qaaga-listings'
): Promise<{ url: string; error?: string }> {
  const token = await getAccessToken();
  if (!token) {
    return { url: '', error: 'Please sign in before uploading files.' };
  }

  try {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('bucket', bucket);

    const res = await fetch('/api/upload', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
      },
      body: formData,
    });
    const payload = await res.json().catch(() => ({}));

    if (!res.ok || !payload?.url) {
      return {
        url: '',
        error: payload?.error || `Upload failed with status ${res.status}`,
      };
    }

    return { url: String(payload.url) };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'File upload failed';
    return { url: '', error: msg };
  }
}

/* ========================================================================= */
/* 5B. SUPABASE BRANDING UPLOAD & CLOUD PERSISTENCE                          */
/* ========================================================================= */
export async function uploadBrandingAssetToSupabase(
  file: File
): Promise<{ url: string; storageType: 'supabase-storage'; error?: string }> {
  const res = await uploadFileToSupabaseStorage(file, 'qaaga-branding');
  return {
    url: res.url,
    storageType: 'supabase-storage',
    error: res.error,
  };
}

export async function saveBrandingToSupabase(branding: Record<string, unknown>): Promise<boolean> {
  invalidateServiceCache('branding:');
  const res = await authFetch('/api/branding', {
    method: 'PUT',
    body: JSON.stringify(branding),
  });
  return res.ok;
}

export async function getBrandingFromSupabase(): Promise<Record<string, unknown> | null> {
  return dedupFetch('branding:default', async () => {
    if (!isSupabaseConfigured()) return null;
    try {
      const res = await fetch('/api/branding', { cache: 'no-store' });
      if (!res.ok) return null;
      const payload = await res.json().catch(() => ({}));
      return (payload?.branding as Record<string, unknown> | undefined) || null;
    } catch {
      return null;
    }
  });
}

/* ========================================================================= */
/* 6. REALTIME CHANNEL SUBSCRIPTION                                          */
/* ========================================================================= */
export function subscribeToSupabaseTable(
  tableName:
    | 'listings'
    | 'properties'
    | 'public_property_feed'
    | 'bookings'
    | 'reviews'
    | 'threads'
    | 'messages'
    | 'site_branding'
    | 'profiles'
    | 'notifications',
  onPayload: (payload: Record<string, unknown>) => void
): () => void {
  const supabase = getSupabase();
  if (!supabase || !isSupabaseConfigured()) return () => {};

  try {
    const channel = supabase
      .channel(`realtime_${tableName}_${Math.random().toString(36).substring(7)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: tableName },
        (payload) => {
          invalidateServiceCache(`${tableName}:`);
          onPayload(payload as unknown as Record<string, unknown>);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  } catch (err) {
    console.warn(`Supabase Realtime subscribe notice for ${tableName}:`, err);
    return () => {};
  }
}

/* ========================================================================= */
/* 7. USER PROFILES & AUTH DATABASE OPERATIONS                               */
/* ========================================================================= */
export async function getUserProfileFromDatabase(email: string): Promise<GuestProfile | null> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !isSupabaseConfigured()) return null;

  return dedupFetch(`profile:${cleanEmail}`, async () => {
    const token = await getAccessToken();
    if (!token) return null;

    try {
      const res = await authFetch(`/api/auth/profile?email=${encodeURIComponent(cleanEmail)}`);
      if (!res.ok) return null;
      const payload = await res.json().catch(() => ({}));
      return (payload?.profile as GuestProfile | undefined) || null;
    } catch {
      return null;
    }
  });
}

export async function saveUserProfileToDatabase(profile: GuestProfile): Promise<GuestProfile> {
  const cleanEmail = profile.email.trim().toLowerCase();
  invalidateServiceCache(`profile:${cleanEmail}`);
  invalidateServiceCache('users:all');

  const safeRole =
    profile.role === 'host' || profile.role === 'guest' || profile.role === 'customer'
      ? profile.role
      : 'customer';

  const res = await authFetch('/api/auth/profile', {
    method: 'PUT',
    body: JSON.stringify({
      fullName: profile.fullName,
      email: cleanEmail,
      city: profile.city || 'Kuala Lumpur',
      phone: profile.phone || '',
      bio: profile.bio || '',
      avatarUrl: profile.avatarUrl || '',
      role: safeRole,
    }),
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok || !payload?.profile) {
    throw new Error(payload?.error || `Failed to save profile (HTTP ${res.status})`);
  }

  return payload.profile as GuestProfile;
}

export async function activateHostProfileInDatabase(profile: GuestProfile): Promise<GuestProfile> {
  const supabase = getSupabase();
  if (!supabase || !isSupabaseConfigured()) {
    throw new Error('Supabase is not configured. Please sign in again and retry.');
  }

  const { data, error } = await supabase.rpc('activate_my_host_profile', {
    p_full_name: profile.fullName.trim(),
    p_city: profile.city?.trim() || 'Kuala Lumpur',
    p_phone: profile.phone?.trim() || null,
    p_bio: profile.bio?.trim() || null,
    p_avatar_url: profile.avatarUrl?.trim() || null,
  });

  if (error) {
    throw new Error(error.message || 'QAAGA could not activate the host profile.');
  }
  if (!data || typeof data !== 'object') {
    throw new Error('QAAGA did not return an activated host profile.');
  }

  const row = data as Record<string, unknown>;
  if (row.status !== 'active' || !['host', 'admin'].includes(String(row.role))) {
    throw new Error('The host profile was not activated. Please contact QAAGA support.');
  }

  invalidateServiceCache(`profile:${profile.email.trim().toLowerCase()}`);
  invalidateServiceCache('users:all');

  return {
    ...profile,
    fullName: String(row.full_name || profile.fullName),
    email: String(row.email || profile.email),
    city: String(row.city || profile.city || 'Kuala Lumpur'),
    phone: typeof row.phone === 'string' ? row.phone : undefined,
    bio: typeof row.bio === 'string' ? row.bio : '',
    avatarUrl: typeof row.avatar_url === 'string' ? row.avatar_url : '',
    role: row.role === 'admin' ? 'admin' : 'host',
    status: 'active',
    verified: Boolean(row.verified),
    identity_status: String(row.identity_status || 'unverified') as GuestProfile['identity_status'],
  };
}

export async function fetchUsersWithStatus(): Promise<ServiceResult<GuestProfile[]>> {
  return dedupFetch('users:all', async () => {
    const supabase = getSupabase();
    if (!supabase || !isSupabaseConfigured()) {
      return { data: [], status: 'error', error: 'Supabase is not configured.' };
    }

    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) {
        return { data: [], status: 'error', error: error.message };
      }

      if (!Array.isArray(data) || data.length === 0) {
        return { data: [], status: 'empty' };
      }

      const mapped: GuestProfile[] = data.map((d) => ({
        fullName: d.full_name || 'Member',
        email: d.email,
        city: d.city || 'Kuala Lumpur',
        verified: Boolean(d.verified),
        role: d.role || 'customer',
        identity_status: d.identity_status || (d.verified ? 'verified' : 'unverified'),
        phone: d.phone || undefined,
        avatarUrl: d.avatar_url || '',
        bio: d.bio || '',
        joinedDate: d.created_at
          ? new Date(d.created_at).toLocaleDateString('en-US', {
              month: 'short',
              year: 'numeric',
            })
          : undefined,
        status: d.status || 'active',
      }));
      return { data: mapped, status: 'ok' };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Users query failed.';
      return { data: [], status: 'error', error: msg };
    }
  });
}

export async function getAllUsersFromDatabase(): Promise<GuestProfile[]> {
  const res = await fetchUsersWithStatus();
  return res.data;
}

export async function updateUserRoleInDatabase(
  email: string,
  role: 'customer' | 'guest' | 'host' | 'admin',
  status: 'active' | 'suspended' = 'active'
): Promise<boolean> {
  const cleanEmail = email.trim().toLowerCase();
  invalidateServiceCache(`profile:${cleanEmail}`);
  invalidateServiceCache('users:all');
  invalidateServiceCache('admin:stats');
  const supabase = getSupabase();
  if (!supabase || !isSupabaseConfigured()) return false;

  try {
    const { error } = await supabase
      .from('profiles')
      .update({ role, status, updated_at: new Date().toISOString() })
      .eq('email', cleanEmail);
    return !error;
  } catch {
    return false;
  }
}

/* ========================================================================= */
/* 8. PROPERTY ADVANCED OPERATIONS & AVAILABILITY                            */
/* ========================================================================= */
export interface PropertyRecord extends QaagaListing {
  hostEmail?: string;
  propertyType?: string;
  roomType?: string;
  priceDaily?: number;
  priceWeekly?: number;
  priceMonthly?: number;
  bathrooms?: number;
  beds?: number;
  status?: 'active' | 'inactive' | 'pending_approval' | 'rejected';
  isFeatured?: boolean;
  facilities?: Record<string, boolean>;
  createdAt?: string;
}

export async function getPropertiesByHost(hostEmail: string): Promise<PropertyRecord[]> {
  const cleanEmail = hostEmail.trim().toLowerCase();
  if (!cleanEmail || !isSupabaseConfigured()) return [];

  return dedupFetch(`host_props:${cleanEmail}`, async () => {
    const token = await getAccessToken();
    if (!token) return [];

    try {
      const res = await authFetch(
        `/api/listings?hostEmail=${encodeURIComponent(cleanEmail)}`
      );
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload?.error || `Unable to load your properties (HTTP ${res.status}).`);
      const items = Array.isArray(payload.listings) ? (payload.listings as PropertyRecord[]) : [];
      return items.map((item) => ({
        ...item,
        hostEmail: item.hostEmail || cleanEmail,
        priceDaily:
          item.priceDaily || Math.max(1, Math.round((Number(item.twoNightPriceUsd) || 120) / 2)),
        status: item.status || 'active',
      }));
    } catch (err) {
      console.error('Host properties query failed:', err);
      throw err instanceof Error ? err : new Error('Unable to load your properties.');
    }
  });
}

export async function updatePropertyStatus(
  id: string,
  status: 'active' | 'inactive' | 'pending_approval' | 'rejected'
): Promise<boolean> {
  invalidateServiceCache('listings:');
  invalidateServiceCache('host_props:');
  invalidateServiceCache('admin:stats');

  const res = await authFetch('/api/listings', {
    method: 'PATCH',
    body: JSON.stringify({ id, status }),
  });
  return res.ok;
}

export async function checkPropertyAvailability(
  propertyId: string,
  checkInDate: string,
  checkOutDate: string
): Promise<{ isAvailable: boolean; conflictReason?: string }> {
  if (!isSupabaseConfigured()) {
    return {
      isAvailable: false,
      conflictReason: 'Live Supabase database is not configured to verify dates.',
    };
  }

  try {
    const qs = new URLSearchParams({
      propertyId,
      checkIn: checkInDate,
      checkOut: checkOutDate,
    });
    const res = await fetch(`/api/bookings/availability?${qs.toString()}`, {
      cache: 'no-store',
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        isAvailable: false,
        conflictReason: payload?.error || 'Unable to verify property availability.',
      };
    }
    return {
      isAvailable: Boolean(payload.available),
      conflictReason: payload.reason ? String(payload.reason) : undefined,
    };
  } catch (err: unknown) {
    return {
      isAvailable: false,
      conflictReason: err instanceof Error ? err.message : 'Unable to check property availability.',
    };
  }
}

/* ========================================================================= */
/* 9. HOST INCOMING BOOKINGS & STATUS MANAGEMENT                            */
/* ========================================================================= */
export async function getBookingsForHost(hostEmail: string): Promise<Record<string, unknown>[]> {
  const cleanEmail = hostEmail.trim().toLowerCase();
  if (!cleanEmail || !isSupabaseConfigured()) return [];

  return dedupFetch(`host_bookings:${cleanEmail}`, async () => {
    const token = await getAccessToken();
    if (!token) return [];

    try {
      const res = await authFetch(`/api/bookings?hostEmail=${encodeURIComponent(cleanEmail)}`);
      if (!res.ok) return [];
      const payload = await res.json().catch(() => ({}));
      return Array.isArray(payload.bookings) ? payload.bookings : [];
    } catch {
      return [];
    }
  });
}

export async function updateBookingStatus(
  bookingId: string,
  status: 'Pending' | 'Confirmed' | 'Accepted' | 'Rejected' | 'Cancelled' | 'Completed',
  reason?: string
): Promise<boolean> {
  invalidateServiceCache('bookings:');
  invalidateServiceCache('host_bookings:');
  invalidateServiceCache('admin:stats');

  const res = await authFetch('/api/bookings', {
    method: 'PATCH',
    body: JSON.stringify({
      id: bookingId,
      status,
      cancellationReason: reason,
    }),
  });
  return res.ok;
}

/* ========================================================================= */
/* 10. PAYMENT RECORDS & PROOF UPLOADS                                       */
/* ========================================================================= */
export interface PaymentProofRecord {
  id: string;
  bookingId: string;
  amount: number;
  currency: string;
  paymentMethod: string;
  transactionReference: string;
  proofImageUrl: string;
  payerName: string;
  payerEmail: string;
  status: 'pending_review' | 'verified' | 'rejected';
  hostNotes?: string;
  adminNotes?: string;
  createdAt: string;
}

export async function submitPaymentProof(data: {
  bookingId: string;
  amount: number;
  currency?: string;
  paymentMethod: string;
  transactionReference: string;
  proofImageUrl: string;
  payerName: string;
  payerEmail: string;
}): Promise<PaymentProofRecord | null> {
  invalidateServiceCache('payments:');
  invalidateServiceCache('admin:stats');
  const supabase = getSupabase();
  if (!supabase || !isSupabaseConfigured()) return null;

  try {
    const { data: inserted, error } = await supabase
      .from('payment_records')
      .insert({
        booking_id: data.bookingId,
        amount: data.amount,
        currency: data.currency || 'USD',
        payment_method: data.paymentMethod,
        transaction_reference: data.transactionReference,
        proof_image_url: data.proofImageUrl,
        payer_name: data.payerName,
        payer_email: data.payerEmail.trim().toLowerCase(),
        status: 'pending_review',
      })
      .select()
      .single();

    if (!error && inserted) {
      return {
        id: inserted.id,
        bookingId: inserted.booking_id,
        amount: Number(inserted.amount),
        currency: inserted.currency,
        paymentMethod: inserted.payment_method,
        transactionReference: inserted.transaction_reference,
        proofImageUrl: inserted.proof_image_url,
        payerName: inserted.payer_name,
        payerEmail: inserted.payer_email,
        status: inserted.status,
        createdAt: inserted.created_at,
      };
    }
  } catch (err) {
    console.warn('Notice: Supabase payment record insert error:', err);
  }

  return null;
}

export async function getPaymentProofs(bookingId?: string): Promise<PaymentProofRecord[]> {
  if (!isSupabaseConfigured()) return [];

  return dedupFetch(`payments:${bookingId || 'all'}`, async () => {
    const supabase = getSupabase();
    if (!supabase) return [];

    try {
      let query = supabase
        .from('payment_records')
        .select('*')
        .order('created_at', { ascending: false });
      if (bookingId) query = query.eq('booking_id', bookingId);
      const { data, error } = await query;
      if (!error && Array.isArray(data)) {
        return data.map((p) => ({
          id: p.id,
          bookingId: p.booking_id,
          amount: Number(p.amount),
          currency: p.currency || 'USD',
          paymentMethod: p.payment_method,
          transactionReference: p.transaction_reference,
          proofImageUrl: p.proof_image_url,
          payerName: p.payer_name,
          payerEmail: p.payer_email,
          status: p.status,
          hostNotes: p.host_notes,
          adminNotes: p.admin_notes,
          createdAt: p.created_at,
        }));
      }
    } catch (err) {
      console.warn('Notice: Payment records query error:', err);
    }

    return [];
  });
}

export async function updatePaymentProofStatus(
  id: string,
  status: 'pending_review' | 'verified' | 'rejected',
  notes?: string
): Promise<boolean> {
  invalidateServiceCache('payments:');
  invalidateServiceCache('admin:stats');
  const supabase = getSupabase();
  if (!supabase || !isSupabaseConfigured()) return false;

  try {
    const { error } = await supabase
      .from('payment_records')
      .update({
        status,
        admin_notes: notes,
        verified_at: status === 'verified' ? new Date().toISOString() : null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id);
    return !error;
  } catch {
    return false;
  }
}

/* ========================================================================= */
/* 11. IDENTITY VERIFICATION SYSTEM                                          */
/* ========================================================================= */
export interface IdentityVerificationRecord {
  id: string;
  userEmail: string;
  userName: string;
  documentType: 'passport' | 'national_id' | 'driving_license';
  documentFrontUrl: string;
  documentBackUrl?: string;
  selfieUrl?: string;
  status: 'pending' | 'approved' | 'rejected';
  rejectionReason?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  createdAt: string;
}

export async function submitIdentityVerification(data: {
  userEmail: string;
  userName: string;
  documentType: 'passport' | 'national_id' | 'driving_license';
  documentFrontUrl: string;
  documentBackUrl?: string;
  selfieUrl?: string;
}): Promise<IdentityVerificationRecord | null> {
  const cleanEmail = data.userEmail.trim().toLowerCase();
  invalidateServiceCache(`idv:${cleanEmail}`);
  invalidateServiceCache('idv:all');
  invalidateServiceCache('admin:stats');
  const supabase = getSupabase();
  if (!supabase || !isSupabaseConfigured()) return null;

  const now = new Date().toISOString();

  try {
    const { data: inserted, error } = await supabase
      .from('identity_verifications')
      .insert({
        user_email: cleanEmail,
        user_name: data.userName,
        document_type: data.documentType,
        document_front_url: data.documentFrontUrl,
        document_back_url: data.documentBackUrl || null,
        selfie_url: data.selfieUrl || null,
        status: 'pending',
      })
      .select()
      .single();

    if (!error && inserted) {
      await supabase
        .from('profiles')
        .update({ identity_status: 'pending', updated_at: now })
        .eq('email', cleanEmail);

      return {
        id: inserted.id,
        userEmail: inserted.user_email,
        userName: inserted.user_name,
        documentType: inserted.document_type,
        documentFrontUrl: inserted.document_front_url,
        documentBackUrl: inserted.document_back_url,
        selfieUrl: inserted.selfie_url,
        status: inserted.status,
        createdAt: inserted.created_at,
      };
    }
  } catch (err) {
    console.warn('Notice: Supabase identity verification submit error:', err);
  }

  return null;
}

export async function getIdentityVerifications(
  userEmail?: string
): Promise<IdentityVerificationRecord[]> {
  if (!isSupabaseConfigured()) return [];
  const cleanEmail = userEmail ? userEmail.trim().toLowerCase() : 'all';

  return dedupFetch(`idv:${cleanEmail}`, async () => {
    const supabase = getSupabase();
    if (!supabase) return [];

    try {
      let query = supabase
        .from('identity_verifications')
        .select('*')
        .order('created_at', { ascending: false });
      if (userEmail) query = query.eq('user_email', cleanEmail);
      const { data, error } = await query;
      if (!error && Array.isArray(data)) {
        return data.map((v) => ({
          id: v.id,
          userEmail: v.user_email,
          userName: v.user_name,
          documentType: v.document_type,
          documentFrontUrl: v.document_front_url,
          documentBackUrl: v.document_back_url,
          selfieUrl: v.selfie_url,
          status: v.status,
          rejectionReason: v.rejection_reason,
          reviewedBy: v.reviewed_by,
          reviewedAt: v.reviewed_at,
          createdAt: v.created_at,
        }));
      }
    } catch (err) {
      console.warn('Notice: Identity verifications query error:', err);
    }

    return [];
  });
}

export async function updateIdentityVerificationStatus(
  id: string,
  userEmail: string,
  status: 'approved' | 'rejected',
  rejectionReason?: string,
  reviewedBy: string = 'Super Admin'
): Promise<boolean> {
  const cleanEmail = userEmail.trim().toLowerCase();
  invalidateServiceCache(`idv:${cleanEmail}`);
  invalidateServiceCache('idv:all');
  invalidateServiceCache(`profile:${cleanEmail}`);
  invalidateServiceCache('admin:stats');
  const supabase = getSupabase();
  if (!supabase || !isSupabaseConfigured()) return false;

  const now = new Date().toISOString();

  try {
    const { error: idErr } = await supabase
      .from('identity_verifications')
      .update({
        status,
        rejection_reason: rejectionReason || null,
        reviewed_by: reviewedBy,
        reviewed_at: now,
        updated_at: now,
      })
      .eq('id', id);

    if (idErr) return false;

    const { error: profErr } = await supabase
      .from('profiles')
      .update({
        identity_status: status === 'approved' ? 'verified' : 'rejected',
        verified: status === 'approved',
        updated_at: now,
      })
      .eq('email', cleanEmail);

    return !profErr;
  } catch {
    return false;
  }
}

/* ========================================================================= */
/* 12. REALTIME ADMIN PLATFORM STATISTICS                                    */
/* ========================================================================= */
export interface AdminPlatformStats {
  totalUsers: number;
  totalHosts: number;
  totalProperties: number;
  activeProperties: number;
  totalBookings: number;
  confirmedBookings: number;
  pendingBookings: number;
  totalGrossRevenueUsd: number;
  pendingVerifications: number;
  pendingPayments: number;
}

export async function getAdminPlatformStats(): Promise<AdminPlatformStats> {
  const emptyStats: AdminPlatformStats = {
    totalUsers: 0,
    totalHosts: 0,
    totalProperties: 0,
    activeProperties: 0,
    totalBookings: 0,
    confirmedBookings: 0,
    pendingBookings: 0,
    totalGrossRevenueUsd: 0,
    pendingVerifications: 0,
    pendingPayments: 0,
  };

  if (!isSupabaseConfigured()) return emptyStats;

  return dedupFetch('admin:stats', async () => {
    const supabase = getSupabase();
    if (!supabase) return emptyStats;

    try {
      const [
        { count: userCount },
        { count: hostCount },
        { data: props },
        { data: allBookings },
        { count: pendingIdCount },
        { count: pendingPayCount },
      ] = await Promise.all([
        supabase.from('profiles').select('*', { count: 'exact', head: true }),
        supabase.from('profiles').select('*', { count: 'exact', head: true }).eq('role', 'host'),
        supabase.from('properties').select('id, status'),
        supabase.from('bookings').select('id, total_usd, status'),
        supabase
          .from('identity_verifications')
          .select('*', { count: 'exact', head: true })
          .eq('status', 'pending'),
        supabase
          .from('payment_records')
          .select('*', { count: 'exact', head: true })
          .eq('status', 'pending_review'),
      ]);

      const properties = Array.isArray(props) ? props : [];
      const bookingsList = Array.isArray(allBookings) ? allBookings : [];

      const activeProps = properties.filter((p) => p.status === 'active').length;
      const confirmed = bookingsList.filter(
        (b) => b.status === 'Confirmed' || b.status === 'Accepted'
      ).length;
      const pending = bookingsList.filter((b) => b.status === 'Pending').length;
      const totalRevenue = bookingsList
        .filter((b) => b.status !== 'Cancelled' && b.status !== 'Rejected')
        .reduce((sum, b) => sum + (Number(b.total_usd) || 0), 0);

      return {
        totalUsers: userCount || 0,
        totalHosts: hostCount || 0,
        totalProperties: properties.length,
        activeProperties: activeProps,
        totalBookings: bookingsList.length,
        confirmedBookings: confirmed,
        pendingBookings: pending,
        totalGrossRevenueUsd: totalRevenue,
        pendingVerifications: pendingIdCount || 0,
        pendingPayments: pendingPayCount || 0,
      };
    } catch {
      return emptyStats;
    }
  });
}

/* ========================================================================= */
/* 13. NOTIFICATIONS MANAGEMENT                                              */
/* ========================================================================= */
export async function getNotificationsFromDatabase(
  recipientEmail: string
): Promise<Record<string, unknown>[]> {
  const cleanEmail = recipientEmail.trim().toLowerCase();
  if (!cleanEmail || !isSupabaseConfigured()) return [];

  return dedupFetch(`notifications:${cleanEmail}`, async () => {
    const supabase = getSupabase();
    if (!supabase) return [];

    try {
      const { data, error } = await supabase
        .from('notifications')
        .select('*')
        .eq('recipient_email', cleanEmail)
        .order('created_at', { ascending: false });

      if (!error && Array.isArray(data)) {
        return data.map((n) => ({
          id: n.id,
          title: n.title,
          desc: n.message,
          time: new Date(n.created_at).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          }),
          read: Boolean(n.read),
          link: n.link,
          type: n.type,
        }));
      }
    } catch (err) {
      console.warn('Notice: Notifications query error:', err);
    }
    return [];
  });
}

export async function createNotificationInDatabase(
  recipientEmail: string,
  title: string,
  message: string,
  type: string = 'system',
  link?: string
): Promise<boolean> {
  const cleanEmail = recipientEmail.trim().toLowerCase();
  invalidateServiceCache(`notifications:${cleanEmail}`);
  const supabase = getSupabase();
  if (!supabase || !isSupabaseConfigured()) return false;

  try {
    const { error } = await supabase.from('notifications').insert({
      recipient_email: cleanEmail,
      title,
      message,
      type,
      link,
    });
    return !error;
  } catch {
    return false;
  }
}
