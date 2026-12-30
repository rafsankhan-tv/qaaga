'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  DollarSign,
  Edit,
  Home,
  ImagePlus,
  Layers,
  LogIn,
  LogOut,
  Plus,
  Power,
  ShieldCheck,
  Trash2,
  User,
  Video,
  Youtube,
  X,
} from 'lucide-react';
import { BrandLogo } from '@/components/BrandLogo';
import { ListingImage } from '@/components/ListingCard';
import { DashboardSkeleton } from '@/components/Skeletons';
import {
  DEFAULT_BRANDING,
  GuestProfile,
  ListingGalleryPhoto,
  QaagaListing,
  SiteBranding,
} from '@/data/listings';
import { getSupabase, isSupabaseConfigured } from '@/lib/supabaseClient';
import {
  getPropertiesByHost,
  insertListingToDatabase,
  deleteListingFromDatabase,
  updatePropertyStatus,
  getBookingsForHost,
  updateBookingStatus,
  getPaymentProofs,
  updatePaymentProofStatus,
  uploadFileToSupabaseStorage,
  getUserProfileFromDatabase,
  saveUserProfileToDatabase,
  signOutFromSupabase,
  PaymentProofRecord,
  PropertyRecord,
} from '@/lib/supabaseService';

interface HostDashboardProps {
  branding?: SiteBranding;
}

const DEFAULT_LISTING_PHOTO = '/assets/kl-ui/kl-1.jpg';

function suggestedPhotoTitle(fileName: string, index: number): string {
  const base = fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
  if (!base || /^image\s*\d*$/i.test(base)) return `Photo ${index}`;
  return base.replace(/\b\w/g, (char) => char.toUpperCase()).slice(0, 60);
}

function getYouTubeVideoId(value: string): string | null {
  try {
    const parsed = new URL(value.trim());
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (host === 'youtu.be') return parsed.pathname.split('/').filter(Boolean)[0]?.match(/^[\w-]{11}$/)?.[0] || null;
    if (!['youtube.com', 'm.youtube.com', 'youtube-nocookie.com'].includes(host)) return null;
    const candidate = parsed.searchParams.get('v') || parsed.pathname.match(/\/(?:embed|shorts|live)\/([\w-]{11})/)?.[1];
    return candidate && /^[\w-]{11}$/.test(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

const COMMON_FACILITIES = [
  { id: 'wifi', label: 'High-speed WiFi' },
  { id: 'ac', label: 'Air Conditioning' },
  { id: 'kitchen', label: 'Fully Equipped Kitchen' },
  { id: 'washer', label: 'Washing Machine' },
  { id: 'pool', label: 'Infinity Swimming Pool' },
  { id: 'gym', label: 'Sky Fitness Center' },
  { id: 'parking', label: 'Reserved Covered Parking' },
  { id: 'security', label: '24/7 Guard & Access Card' },
  { id: 'tv', label: 'Smart TV & Netflix' },
  { id: 'balcony', label: 'Skyline Balcony' },
];

export default function HostDashboard({
  branding = DEFAULT_BRANDING,
}: HostDashboardProps) {
  const [authState, setAuthState] = useState<'loading' | 'unauthenticated' | 'upgrade_required' | 'authenticated'>('loading');
  const [actionError, setActionError] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [isUpgradingRole, setIsUpgradingRole] = useState(false);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<string | null>(null);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);

  const [activeTab, setActiveTab] = useState<'listings' | 'requests' | 'payments' | 'calendar' | 'profile'>('listings');
  const [hostProfile, setHostProfile] = useState<GuestProfile>({
    fullName: 'Guest User',
    email: '',
    city: 'Kuala Lumpur',
    phone: '',
    bio: '',
    avatarUrl: '',
    role: 'customer',
    verified: false,
  });

  // Host Profile Form State
  const [profileNameInput, setProfileNameInput] = useState('');
  const [profileCityInput, setProfileCityInput] = useState('Kuala Lumpur');
  const [profilePhoneInput, setProfilePhoneInput] = useState('');
  const [profileBioInput, setProfileBioInput] = useState('');
  const [profileAvatarInput, setProfileAvatarInput] = useState('');

  const [properties, setProperties] = useState<PropertyRecord[]>([]);
  const [loadingProps, setLoadingProps] = useState(true);
  const [bookings, setBookings] = useState<any[]>([]);
  const [loadingBookings, setLoadingBookings] = useState(true);
  const [payments, setPayments] = useState<PaymentProofRecord[]>([]);
  const [loadingPayments, setLoadingPayments] = useState(true);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  // Add / Edit Property Modal State
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingPropertyId, setEditingPropertyId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [city, setCity] = useState('Kuala Lumpur');
  const [area, setArea] = useState('Bukit Bintang');
  const [category, setCategory] = useState<'stay' | 'experiences' | 'services'>('stay');
  const [propertyType, setPropertyType] = useState('Apartment');
  const [roomType, setRoomType] = useState('Entire place');
  const [priceDaily, setPriceDaily] = useState('65');
  const [priceWeekly, setPriceWeekly] = useState('400');
  const [priceMonthly, setPriceMonthly] = useState('1450');
  const [maxGuests, setMaxGuests] = useState(2);
  const [bedrooms, setBedrooms] = useState('1 bedroom');
  const [bathrooms, setBathrooms] = useState(1);
  const [mainPhoto, setMainPhoto] = useState(DEFAULT_LISTING_PHOTO);
  const [gallery, setGallery] = useState<string[]>([DEFAULT_LISTING_PHOTO]);
  const [galleryDetails, setGalleryDetails] = useState<ListingGalleryPhoto[]>([
    { url: DEFAULT_LISTING_PHOTO, title: 'Cover Photo' },
  ]);
  const [facilities, setFacilities] = useState<Record<string, boolean>>({
    wifi: true,
    ac: true,
    kitchen: true,
    pool: true,
  });
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [isUploadingVideo, setIsUploadingVideo] = useState(false);
  const [youtubeVideoUrl, setYoutubeVideoUrl] = useState('');
  const [isSavingProperty, setIsSavingProperty] = useState(false);

  // View Customer Payment Proof Modal
  const [viewPaymentProof, setViewPaymentProof] = useState<PaymentProofRecord | null>(null);

  // Reject Request Modal State
  const [rejectBookingId, setRejectBookingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState<string>('');

  const hasBlockingModal = Boolean(isAddModalOpen || viewPaymentProof || rejectBookingId || deleteConfirmId);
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
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (viewPaymentProof) setViewPaymentProof(null);
      else if (rejectBookingId) setRejectBookingId(null);
      else if (deleteConfirmId) setDeleteConfirmId(null);
      else if (isAddModalOpen) setIsAddModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [deleteConfirmId, isAddModalOpen, rejectBookingId, viewPaymentProof]);

  // Hydrate strictly from live Supabase Auth Session
  useEffect(() => {
    let active = true;

    const loadHostSession = async () => {
      const supabase = getSupabase();
      if (!supabase || !isSupabaseConfigured()) {
        if (active) {
          setAuthState('unauthenticated');
          setLoadingProps(false);
          setLoadingBookings(false);
          setLoadingPayments(false);
        }
        return;
      }

      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!active) return;

      if (!session?.user?.email) {
        setAuthState('unauthenticated');
        setLoadingProps(false);
        setLoadingBookings(false);
        setLoadingPayments(false);
        return;
      }

      const currentEmail = session.user.email.trim().toLowerCase();
      setLoadingProps(true);
      setLoadingBookings(true);
      setLoadingPayments(true);

      try {
        const dbProf = await getUserProfileFromDatabase(currentEmail);
        if (!active) return;

        const resolved: GuestProfile = dbProf || {
          fullName:
            (session.user.user_metadata?.full_name as string) ||
            currentEmail.split('@')[0],
          email: currentEmail,
          city: 'Kuala Lumpur',
          role: 'customer',
          verified: Boolean(session.user.email_confirmed_at),
        };
        setHostProfile(resolved);
        setProfileNameInput(resolved.fullName || '');
        setProfileCityInput(resolved.city || 'Kuala Lumpur');
        setProfilePhoneInput(resolved.phone || '');
        setProfileBioInput(resolved.bio || '');
        setProfileAvatarInput(resolved.avatarUrl || '');
        setCity(resolved.city || 'Kuala Lumpur');

        if (resolved.role !== 'host' && resolved.role !== 'admin') {
          setAuthState('upgrade_required');
          setLoadingProps(false);
          setLoadingBookings(false);
          setLoadingPayments(false);
          return;
        }

        setAuthState('authenticated');

        const [res, bks, allPays] = await Promise.all([
          getPropertiesByHost(currentEmail),
          getBookingsForHost(currentEmail),
          getPaymentProofs(),
        ]);
        if (!active) return;
        setProperties(res || []);
        setBookings(bks || []);
        setPayments(allPays || []);
      } catch (err) {
        if (active) {
          setActionError(
            err instanceof Error ? err.message : 'Unable to load Host Studio data.'
          );
        }
      } finally {
        if (active) {
          setLoadingProps(false);
          setLoadingBookings(false);
          setLoadingPayments(false);
        }
      }
    };

    loadHostSession();

    const supabase = getSupabase();
    const authSub = supabase?.auth.onAuthStateChange((_event, session) => {
      if (!session?.user) {
        setAuthState('unauthenticated');
        setProperties([]);
        setBookings([]);
        setPayments([]);
      } else {
        loadHostSession();
      }
    });

    return () => {
      active = false;
      authSub?.data?.subscription?.unsubscribe();
    };
  }, []);

  // Keep the host's own property list synchronized when an admin approves or edits a listing.
  useEffect(() => {
    const email = hostProfile.email.trim().toLowerCase();
    const supabase = getSupabase();
    if (authState !== 'authenticated' || !email || !supabase) return;

    let active = true;
    const refreshProperties = async () => {
      try {
        const latest = await getPropertiesByHost(email);
        if (active) setProperties(latest);
      } catch (error) {
        if (active) {
          setActionError(error instanceof Error ? error.message : 'Unable to refresh your properties.');
        }
      }
    };

    const channel = supabase
      .channel(`host-properties-${email}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'properties', filter: `host_email=eq.${email}` },
        () => { void refreshProperties(); }
      )
      .subscribe();

    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') void refreshProperties();
    };
    window.addEventListener('focus', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);

    return () => {
      active = false;
      window.removeEventListener('focus', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
      void supabase.removeChannel(channel);
    };
  }, [authState, hostProfile.email]);

  const handleActivateHostRole = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!hostProfile.email) return;
    if (!profileNameInput.trim() || profileNameInput.trim().length < 2) {
      setActionError('Please enter your Host display name (at least 2 characters).');
      return;
    }
    setActionError(null);
    setIsUpgradingRole(true);
    try {
      const updated = await saveUserProfileToDatabase({
        ...hostProfile,
        fullName: profileNameInput.trim(),
        city: profileCityInput.trim() || 'Kuala Lumpur',
        phone: profilePhoneInput.trim() || undefined,
        bio: profileBioInput.trim() || undefined,
        avatarUrl: profileAvatarInput.trim() || hostProfile.avatarUrl,
        role: 'host',
      });
      setHostProfile(updated);
      setProfileNameInput(updated.fullName);
      setProfileCityInput(updated.city);
      setProfilePhoneInput(updated.phone || '');
      setProfileBioInput(updated.bio || '');
      setProfileAvatarInput(updated.avatarUrl || '');
      setCity(updated.city || 'Kuala Lumpur');
      setAuthState('authenticated');
      const [res, bks, allPays] = await Promise.all([
        getPropertiesByHost(updated.email),
        getBookingsForHost(updated.email),
        getPaymentProofs(),
      ]);
      setProperties(res || []);
      setBookings(bks || []);
      setPayments(allPays || []);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to activate Host account in Supabase.'
      );
    } finally {
      setIsUpgradingRole(false);
    }
  };

  const handleSaveHostProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hostProfile.email) return;
    if (!profileNameInput.trim() || profileNameInput.trim().length < 2) {
      setActionError('Host display name must be at least 2 characters.');
      return;
    }
    setActionError(null);
    setProfileFeedback(null);
    setIsSavingProfile(true);
    try {
      const updated = await saveUserProfileToDatabase({
        ...hostProfile,
        fullName: profileNameInput.trim(),
        city: profileCityInput.trim() || 'Kuala Lumpur',
        phone: profilePhoneInput.trim() || undefined,
        bio: profileBioInput.trim() || undefined,
        avatarUrl: profileAvatarInput.trim() || undefined,
        role: hostProfile.role === 'admin' ? 'admin' : 'host',
      });
      setHostProfile(updated);
      setProfileFeedback('Host profile saved to Supabase.');
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to save host profile in Supabase.'
      );
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setActionError(null);
    setIsUploadingAvatar(true);
    try {
      const res = await uploadFileToSupabaseStorage(file, 'qaaga-avatars');
      if (res.error || !res.url) {
        setActionError(res.error || 'Avatar upload to Supabase Storage failed.');
        return;
      }
      setProfileAvatarInput(res.url);
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  const handleSignOut = async () => {
    await signOutFromSupabase();
    setAuthState('unauthenticated');
    setProperties([]);
    setBookings([]);
    setPayments([]);
  };

  // Toggle Property Availability (Active / Inactive)
  const handleToggleStatus = async (prop: PropertyRecord) => {
    setActionError(null);
    const nextStatus = prop.status === 'active' ? 'inactive' : 'active';
    const ok = await updatePropertyStatus(prop.id, nextStatus);
    if (!ok) {
      setActionError('Unable to update property status in Supabase.');
      return;
    }
    setProperties((prev) =>
      prev.map((p) => (p.id === prop.id ? { ...p, status: nextStatus } : p))
    );
  };

  // Delete Property
  const handleConfirmDeleteProperty = async () => {
    if (!deleteConfirmId) return;
    setActionError(null);
    const ok = await deleteListingFromDatabase(deleteConfirmId);
    if (!ok) {
      setActionError('Unable to delete property from Supabase.');
      return;
    }
    setProperties((prev) => prev.filter((p) => p.id !== deleteConfirmId));
    setDeleteConfirmId(null);
  };

  // Upload up to ten listing photos in one selection.
  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    const replacingDefault = gallery.length === 1 && gallery[0] === DEFAULT_LISTING_PHOTO;
    const available = replacingDefault ? 10 : Math.max(0, 10 - gallery.length);
    if (available <= 0) {
      setModalError('A listing can contain up to 10 photos. Remove a photo before adding more.');
      return;
    }
    const selectedFiles = files.slice(0, available);
    setModalError(files.length > available ? 'Only the first available photos were selected; the maximum is 10.' : null);
    setIsUploadingPhoto(true);

    try {
      const results = await Promise.allSettled(selectedFiles.map(async (file, index) => {
        const res = await uploadFileToSupabaseStorage(file, 'qaaga-listings');
        if (res.error || !res.url) throw new Error(`${file.name}: ${res.error || 'Upload failed'}`);
        return { url: res.url, title: suggestedPhotoTitle(file.name, (replacingDefault ? 0 : gallery.length) + index + 1), type: 'image' as const };
      }));
      const uploaded = results.flatMap((result) => result.status === 'fulfilled' ? [result.value] : []);
      const failed = results.filter((result) => result.status === 'rejected');

      if (uploaded.length > 0) {
        setGalleryDetails((prev) => {
          const retained = replacingDefault ? prev.filter((item) => item.type === 'video') : prev;
          return [...retained, ...uploaded.filter((item) => !retained.some((photo) => photo.url === item.url))].slice(0, 13);
        });
        setGallery((prev) => (replacingDefault
          ? uploaded.map((item) => item.url)
          : [...prev, ...uploaded.map((item) => item.url).filter((url) => !prev.includes(url))]
        ).slice(0, 10));
        if (replacingDefault || gallery.length === 0 || !mainPhoto) setMainPhoto(uploaded[0].url);
      }
      if (failed.length > 0) setModalError(`${uploaded.length} photo(s) uploaded; ${failed.length} failed. Please retry the failed photos.`);
    } finally {
      setIsUploadingPhoto(false);
    }
  };

  // Upload videos directly from the browser to Supabase Storage (avoids Vercel request-size limits).
  const handleVideoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const allowedTypes = ['video/mp4', 'video/webm', 'video/quicktime'];
    if (!allowedTypes.includes(file.type)) {
      setModalError('Please choose an MP4, WebM, or MOV video.');
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      setModalError('Video size must be 50 MB or less.');
      return;
    }
    const videoCount = galleryDetails.filter((item) => item.type === 'video').length;
    if (videoCount >= 3) {
      setModalError('A listing can contain up to 3 videos. Remove a video before adding another.');
      return;
    }
    const supabase = getSupabase();
    if (!supabase) {
      setModalError('Supabase is not configured. Please sign in again.');
      return;
    }

    setModalError(null);
    setIsUploadingVideo(true);
    try {
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError || !user) throw new Error('Please sign in again before uploading a video.');
      const extension = file.type === 'video/quicktime' ? 'mov' : file.type === 'video/webm' ? 'webm' : 'mp4';
      const filePath = `${user.id}/videos/${Date.now()}-${Math.random().toString(36).slice(2, 9)}.${extension}`;
      const { data, error } = await supabase.storage.from('qaaga-listings').upload(filePath, file, {
        cacheControl: '3600',
        contentType: file.type,
        upsert: false,
      });
      if (error || !data) throw new Error(error?.message || 'Video upload failed.');
      const { data: { publicUrl } } = supabase.storage.from('qaaga-listings').getPublicUrl(data.path);
      setGalleryDetails((prev) => [...prev, {
        url: publicUrl,
        title: suggestedPhotoTitle(file.name, prev.filter((item) => item.type === 'video').length + 1),
        type: 'video' as const,
        source: 'upload' as const,
      }].slice(0, 13));
    } catch (error) {
      setModalError(error instanceof Error ? error.message : 'Video upload failed. Please try again.');
    } finally {
      setIsUploadingVideo(false);
    }
  };

  const handleAddYoutubeVideo = () => {
    const videoId = getYouTubeVideoId(youtubeVideoUrl);
    if (!videoId) {
      setModalError('Please paste a valid YouTube video link.');
      return;
    }
    const existingVideos = galleryDetails.filter((item) => item.type === 'video');
    if (existingVideos.length >= 3) {
      setModalError('A listing can contain up to 3 videos. Remove a video before adding another.');
      return;
    }
    const embedUrl = `https://www.youtube.com/embed/${videoId}`;
    if (existingVideos.some((item) => item.url === embedUrl)) {
      setModalError('This YouTube video has already been added.');
      return;
    }
    setGalleryDetails((prev) => [...prev, {
      url: embedUrl,
      title: `YouTube Video ${prev.filter((item) => item.type === 'video').length + 1}`,
      type: 'video' as const,
      source: 'youtube' as const,
    }].slice(0, 13));
    setYoutubeVideoUrl('');
    setModalError(null);
  };

  // Save / Publish Property
  const handleSaveProperty = async (e: React.FormEvent) => {
    e.preventDefault();
    // Read photo titles directly from the form at submit time. The fields stay
    // uncontrolled while typing so every keystroke does not rerender the full modal.
    const form = e.currentTarget as HTMLFormElement;
    const photoTitleInputs = Array.from(
      form.querySelectorAll<HTMLInputElement>('[data-photo-title]')
    );
    const submittedGalleryDetails = galleryDetails.map((photo, index) => ({
      ...photo,
      title: photoTitleInputs[index]?.value ?? photo.title,
    }));
    if (!title.trim() || !hostProfile.email) return;
    setModalError(null);
    setActionError(null);
    setIsSavingProperty(true);

    const propId = editingPropertyId || `host-prop-${Date.now()}`;
    const pDaily = parseInt(priceDaily, 10) || 65;
    const pWeekly = parseInt(priceWeekly, 10) || pDaily * 6;
    const pMonthly = parseInt(priceMonthly, 10) || pDaily * 24;
    const resolvedCity = city.trim() || hostProfile.city || 'Kuala Lumpur';
    const resolvedArea = area.trim() || 'City Center';

    const payload: QaagaListing & {
      hostEmail: string;
      propertyType: string;
      roomType: string;
      priceDaily: number;
      priceWeekly: number;
      priceMonthly: number;
      bathrooms: number;
      facilities: Record<string, boolean>;
      status: string;
    } = {
      id: propId,
      title: title.trim(),
      description:
        description.trim() ||
        `Hosted by ${hostProfile.fullName} in ${resolvedArea}, ${resolvedCity}.`,
      area: resolvedArea,
      city: resolvedCity,
      subType: propertyType,
      propertyType,
      roomType,
      category,
      twoNightPriceUsd: pDaily * 2,
      priceDaily: pDaily,
      priceWeekly: pWeekly,
      priceMonthly: pMonthly,
      bathrooms,
      facilities,
      status: editingPropertyId ? undefined : 'active',
      rating: '5.0',
      reviewsCount: 0,
      guestFavorite: true,
      image: mainPhoto,
      gallery: gallery.slice(0, 10),
      galleryDetails: submittedGalleryDetails.slice(0, 13),
      maxGuests,
      bedrooms,
      hostName: hostProfile.fullName,
      hostEmail: hostProfile.email,
      hostYears: 1,
      amenities: Object.keys(facilities).filter((k) => facilities[k]),
      inPopularKL: true,
    };

    try {
      const saved = await insertListingToDatabase(payload, Boolean(editingPropertyId));
      const fullSaved: PropertyRecord = {
        ...saved,
        hostEmail: hostProfile.email,
        propertyType: saved.subType || propertyType,
        roomType,
        priceDaily: pDaily,
        priceWeekly: pWeekly,
        priceMonthly: pMonthly,
        status: (saved.status as PropertyRecord['status']) || 'active',
        facilities,
      };

      setProperties((prev) => [fullSaved, ...prev.filter((p) => p.id !== propId)]);
      setIsAddModalOpen(false);
      setEditingPropertyId(null);
      setTitle('');
      setDescription('');
      setMainPhoto(DEFAULT_LISTING_PHOTO);
      setGallery([DEFAULT_LISTING_PHOTO]);
      setGalleryDetails([{ url: DEFAULT_LISTING_PHOTO, title: 'Cover Photo', type: 'image' }]);
      setYoutubeVideoUrl('');
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : 'Failed to save property in Supabase.'
      );
    } finally {
      setIsSavingProperty(false);
    }
  };

  // Open Edit Modal
  const handleOpenEdit = (prop: PropertyRecord) => {
    setModalError(null);
    setEditingPropertyId(prop.id);
    setTitle(prop.title);
    setDescription(prop.description || '');
    setCity(prop.city || hostProfile.city || 'Kuala Lumpur');
    setArea(prop.area);
    setCategory(prop.category || 'stay');
    setPropertyType(prop.propertyType || prop.subType || 'Apartment');
    setRoomType(prop.roomType || 'Entire place');
    setPriceDaily(String(prop.priceDaily || Math.round(prop.twoNightPriceUsd / 2)));
    setPriceWeekly(String(prop.priceWeekly || (prop.priceDaily || 65) * 6));
    setPriceMonthly(String(prop.priceMonthly || (prop.priceDaily || 65) * 24));
    setMaxGuests(prop.maxGuests || 2);
    setBedrooms(prop.bedrooms || '1 bedroom');
    setBathrooms((prop as unknown as { bathrooms?: number }).bathrooms || 1);
    setMainPhoto(prop.image);
    const savedGallery = (prop.gallery || [prop.image]).slice(0, 10);
    setGallery(savedGallery);
    setGalleryDetails(prop.galleryDetails?.length
      ? prop.galleryDetails.slice(0, 13)
      : savedGallery.map((url, index) => ({ url, title: index === 0 ? 'Cover Photo' : `Photo ${index + 1}`, type: 'image' as const })));
    setYoutubeVideoUrl('');
    if (prop.facilities && typeof prop.facilities === 'object') {
      setFacilities(prop.facilities);
    }
    setIsAddModalOpen(true);
  };

  // Accept Booking Request
  const handleAcceptBooking = async (bId: string) => {
    setActionError(null);
    const ok = await updateBookingStatus(bId, 'Accepted');
    if (!ok) {
      setActionError('Unable to accept booking in Supabase.');
      return;
    }
    setBookings((prev) =>
      prev.map((b) => (b.id === bId ? { ...b, status: 'Accepted' } : b))
    );
  };

  // Reject Booking Request
  const handleConfirmReject = async () => {
    if (!rejectBookingId) return;
    setActionError(null);
    const ok = await updateBookingStatus(
      rejectBookingId,
      'Rejected',
      rejectReason || 'Unavailable for requested dates'
    );
    if (!ok) {
      setActionError('Unable to decline booking in Supabase.');
      return;
    }
    setBookings((prev) =>
      prev.map((b) =>
        b.id === rejectBookingId
          ? { ...b, status: 'Rejected', cancellationReason: rejectReason }
          : b
      )
    );
    setRejectBookingId(null);
    setRejectReason('');
  };

  // Verify Payment
  const handleVerifyPayment = async (pId: string) => {
    setActionError(null);
    const ok = await updatePaymentProofStatus(pId, 'verified', 'Verified by Apartment Host');
    if (!ok) {
      setActionError('Unable to verify payment proof in Supabase.');
      return;
    }
    setPayments((prev) =>
      prev.map((p) => (p.id === pId ? { ...p, status: 'verified' } : p))
    );
    setViewPaymentProof(null);
  };

  if (authState === 'loading') {
    return <DashboardSkeleton />;
  }

  if (authState === 'unauthenticated') {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col items-center justify-center p-6 text-center">
        <div className="w-16 h-16 rounded-2xl bg-[#C72B62]/10 text-[#C72B62] flex items-center justify-center mb-4">
          <LogIn size={28} />
        </div>
        <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
          Sign In to Access Host Studio
        </h1>
        <p className="text-xs sm:text-sm text-slate-500 max-w-md mt-2">
          {isSupabaseConfigured()
            ? 'Sign in with your QAAGA Host or Admin account to publish furnished apartments and manage incoming bookings.'
            : 'Supabase environment credentials are not configured yet. Sign-in requires NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.'}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 mt-6">
          <Link
            href="/"
            prefetch={true}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-bold transition-colors"
          >
            <ArrowLeft size={14} />
            <span>Back to Marketplace</span>
          </Link>
          <Link
            href="/login"
            prefetch={true}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#C72B62] hover:bg-[#ad2253] text-white text-xs font-bold transition-colors shadow-sm"
          >
            <LogIn size={14} />
            <span>Sign In</span>
          </Link>
        </div>
      </div>
    );
  }

  if (authState === 'upgrade_required') {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col items-center justify-center p-4 sm:p-6">
        <div className="bg-white rounded-3xl border border-slate-200 shadow-lg w-full max-w-lg p-6 sm:p-8 space-y-5">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-[#C72B62]/10 text-[#C72B62] flex items-center justify-center shrink-0">
              <Home size={24} />
            </div>
            <div>
              <h1 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight">
                Create Your Host Profile
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                Signed in as <strong>{hostProfile.email}</strong>. Complete your host profile to publish listings and accept reservations.
              </p>
            </div>
          </div>

          <form onSubmit={handleActivateHostRole} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Host Display Name <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                minLength={2}
                value={profileNameInput}
                onChange={(e) => setProfileNameInput(e.target.value)}
                placeholder="e.g., Rafsan Khan Hosting"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#C72B62]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Primary City
                </label>
                <input
                  type="text"
                  required
                  value={profileCityInput}
                  onChange={(e) => setProfileCityInput(e.target.value)}
                  placeholder="Kuala Lumpur / Dhaka"
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#C72B62]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Host Contact Phone
                </label>
                <input
                  type="text"
                  value={profilePhoneInput}
                  onChange={(e) => setProfilePhoneInput(e.target.value)}
                  placeholder="+60 12-345 6789"
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#C72B62]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                About Host &amp; Hospitality Style
              </label>
              <textarea
                rows={3}
                value={profileBioInput}
                onChange={(e) => setProfileBioInput(e.target.value)}
                placeholder="Introduce yourself and your properties or experiences to guests..."
                className="w-full p-3 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-[#C72B62]"
              />
            </div>

            {actionError && (
              <p className="text-xs text-rose-600 font-semibold">{actionError}</p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <Link
                href="/user/dashboard"
                prefetch={true}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition-colors"
              >
                <ArrowLeft size={14} />
                <span>Customer Dashboard</span>
              </Link>
              <button
                type="submit"
                disabled={isUpgradingRole}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#C72B62] hover:bg-[#ad2253] text-white text-xs font-bold transition-colors shadow-sm cursor-pointer disabled:opacity-50"
              >
                <Home size={14} />
                <span>{isUpgradingRole ? 'Creating Host Profile...' : 'Create Host Profile & Open Studio'}</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col overflow-x-hidden">
      {/* Top Bar Header */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 sm:gap-4 min-w-0">
            <Link
              href="/"
              prefetch={true}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-slate-900 transition-colors shrink-0"
            >
              <ArrowLeft size={16} />
              <span className="hidden sm:inline">Back to Marketplace</span>
            </Link>
            <div className="h-5 w-px bg-slate-200 shrink-0" />
            <BrandLogo branding={branding} variant="header" />
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => {
                setModalError(null);
                setEditingPropertyId(null);
                setTitle('');
                setDescription('');
                setIsAddModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 rounded-xl bg-[#C72B62] hover:bg-[#ad2253] text-white text-xs font-bold transition-colors shadow-sm cursor-pointer"
            >
              <Plus size={15} />
              <span className="sm:hidden">Add Stay</span>
              <span className="hidden sm:inline">Add Apartment / Room</span>
            </button>

            <Link
              href="/properties"
              prefetch={true}
              className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 transition-colors"
            >
              <Home size={14} />
              <span>All Properties</span>
            </Link>

            <Link
              href="/user/dashboard"
              prefetch={true}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 transition-colors"
            >
              <User size={14} />
              <span>Customer View</span>
            </Link>

            <button
              type="button"
              onClick={handleSignOut}
              title="Sign Out"
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
            >
              <LogOut size={14} />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-5 sm:py-8">
        {actionError && (
          <div
            role="alert"
            className="mb-5 p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center justify-between gap-3"
          >
            <span className="inline-flex items-center gap-2">
              <AlertCircle size={16} className="shrink-0" />
              <span>{actionError}</span>
            </span>
            <button
              type="button"
              onClick={() => setActionError(null)}
              className="text-rose-600 hover:text-rose-900 cursor-pointer shrink-0"
            >
              <X size={15} />
            </button>
          </div>
        )}
        {/* Host Banner */}
        <div className="bg-white rounded-3xl p-6 sm:p-8 border border-slate-200/80 shadow-xs mb-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="flex items-center gap-4 sm:gap-6">
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-gradient-to-br from-slate-900 to-slate-800 text-white flex items-center justify-center text-2xl font-black uppercase shadow-md">
              <Home size={32} className="text-[#C72B62]" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
                  Host Studio — {hostProfile.fullName}
                </h1>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold">
                  <ShieldCheck size={13} />
                  <span>Verified Host</span>
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Kuala Lumpur Furnished Apartment & Room Management Hub
              </p>
            </div>
          </div>

          <div className="flex items-center gap-4 bg-slate-50 p-4 rounded-2xl border border-slate-200">
            <div className="text-center px-3 border-r border-slate-200">
              <p className="text-xs text-slate-400 font-medium">Properties</p>
              <p className="text-lg font-black text-slate-900">{properties.length}</p>
            </div>
            <div className="text-center px-3 border-r border-slate-200">
              <p className="text-xs text-slate-400 font-medium">Requests</p>
              <p className="text-lg font-black text-[#C72B62]">
                {bookings.filter((b) => b.status === 'Pending').length}
              </p>
            </div>
            <div className="text-center px-3">
              <p className="text-xs text-slate-400 font-medium">Active Stays</p>
              <p className="text-lg font-black text-emerald-600">
                {bookings.filter((b) => b.status === 'Accepted' || b.status === 'Confirmed').length}
              </p>
            </div>
          </div>
        </div>

        {/* Tab Navigation */}
        <div className="flex items-center gap-2 border-b border-slate-200 overflow-x-auto pb-px mb-6 scrollbar-none">
          <button
            type="button"
            onClick={() => setActiveTab('listings')}
            className={`flex items-center gap-2 px-4 py-3 text-xs font-bold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'listings'
                ? 'border-[#C72B62] text-[#C72B62]'
                : 'border-transparent text-slate-500 hover:text-slate-900'
            }`}
          >
            <Layers size={15} />
            <span>My Properties ({properties.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('requests')}
            className={`flex items-center gap-2 px-4 py-3 text-xs font-bold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'requests'
                ? 'border-[#C72B62] text-[#C72B62]'
                : 'border-transparent text-slate-500 hover:text-slate-900'
            }`}
          >
            <Clock size={15} />
            <span>Incoming Booking Requests ({bookings.length})</span>
            {bookings.some((b) => b.status === 'Pending') && (
              <span className="w-2 h-2 rounded-full bg-[#C72B62]" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('payments')}
            className={`flex items-center gap-2 px-4 py-3 text-xs font-bold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'payments'
                ? 'border-[#C72B62] text-[#C72B62]'
                : 'border-transparent text-slate-500 hover:text-slate-900'
            }`}
          >
            <DollarSign size={15} />
            <span>Customer Payment Slips ({payments.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('calendar')}
            className={`flex items-center gap-2 px-4 py-3 text-xs font-bold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'calendar'
                ? 'border-[#C72B62] text-[#C72B62]'
                : 'border-transparent text-slate-500 hover:text-slate-900'
            }`}
          >
            <Calendar size={15} />
            <span>Availability & Pricing</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('profile')}
            className={`flex items-center gap-2 px-4 py-3 text-xs font-bold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'profile'
                ? 'border-[#C72B62] text-[#C72B62]'
                : 'border-transparent text-slate-500 hover:text-slate-900'
            }`}
          >
            <User size={15} />
            <span>Host Profile</span>
          </button>
        </div>

        {/* TAB 1: MY PROPERTIES */}
        {activeTab === 'listings' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900">Hosted Properties</h2>
                <p className="text-xs text-slate-500">
                  Manage active listings, toggle availability, edit pricing and details
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  setEditingPropertyId(null);
                  setTitle('');
                  setDescription('');
                  setIsAddModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-bold hover:bg-slate-800"
              >
                <Plus size={14} />
                <span>Add Property</span>
              </button>
            </div>

            {loadingProps ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {Array.from({ length: 3 }).map((_, idx) => (
                  <div key={idx} className="bg-white rounded-3xl border border-slate-200 overflow-hidden p-4 space-y-3">
                    <div className="w-full aspect-video rounded-2xl qaaga-skeleton" />
                    <div className="h-4 w-2/3 rounded-md qaaga-skeleton" />
                    <div className="h-3.5 w-1/2 rounded-md qaaga-skeleton" />
                    <div className="h-8 w-full rounded-xl qaaga-skeleton" />
                  </div>
                ))}
              </div>
            ) : properties.length === 0 ? (
              <div className="bg-white rounded-2xl p-10 text-center border border-slate-200">
                <Home size={28} className="text-slate-400 mx-auto mb-2" />
                <h3 className="text-sm font-bold text-slate-800">No properties listed yet</h3>
                <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1 mb-4">
                  Start hosting on QAAGA.com by listing your furnished apartment, condo, or private room.
                </p>
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(true)}
                  className="px-4 py-2 rounded-xl bg-[#C72B62] hover:bg-[#ad2253] text-white text-xs font-bold cursor-pointer transition-colors"
                >
                  Publish First Apartment
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {properties.map((prop) => {
                  const isActive = prop.status === 'active';
                  const isPending = prop.status === 'pending_approval';
                  return (
                    <div
                      key={prop.id}
                      className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-xs flex flex-col justify-between"
                    >
                      <div>
                        <div className="relative aspect-video">
                          <ListingImage
                            src={prop.image}
                            alt={prop.title}
                            sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw"
                            className="w-full h-full object-cover"
                          />
                          <div className="absolute top-3 right-3 flex items-center gap-1.5">
                            <span
                              className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider backdrop-blur-md shadow-xs ${
                                isActive
                                  ? 'bg-emerald-600/90 text-white'
                                  : isPending
                                  ? 'bg-amber-500/95 text-white'
                                  : 'bg-slate-800/90 text-slate-200'
                              }`}
                            >
                              {isActive ? 'Active' : isPending ? 'Pending Approval' : 'Inactive'}
                            </span>
                          </div>
                          <div className="absolute bottom-3 left-3 px-2 py-0.5 rounded-lg bg-black/60 backdrop-blur-xs text-[11px] font-bold text-white">
                            ${prop.priceDaily || Math.round(prop.twoNightPriceUsd / 2)} / night
                          </div>
                        </div>

                        <div className="p-5">
                          <div className="flex items-center gap-2 text-xs text-slate-500">
                            <span className="font-semibold text-slate-900">{prop.subType || 'Apartment'}</span>
                            <span>·</span>
                            <span>{prop.area}</span>
                          </div>
                          <h3 className="text-sm font-bold text-slate-900 mt-1 line-clamp-1">
                            {prop.title}
                          </h3>
                          <p className="text-xs text-slate-500 mt-1">
                            {prop.bedrooms || '1 bedroom'} · Max {prop.maxGuests} guests
                          </p>

                          <div className="mt-3 flex items-center gap-3 text-xs text-slate-600">
                            <span>
                              Weekly: <strong>${prop.priceWeekly || (prop.priceDaily || 60) * 6}</strong>
                            </span>
                            <span>
                              Monthly: <strong>${prop.priceMonthly || (prop.priceDaily || 60) * 24}</strong>
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="px-5 pb-5 pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => handleToggleStatus(prop)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                            isActive
                              ? 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                              : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200'
                          }`}
                        >
                          <Power size={13} />
                          <span>{isActive ? 'Pause' : 'Activate'}</span>
                        </button>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(prop)}
                            className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-600"
                            title="Edit Listing"
                          >
                            <Edit size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteConfirmId(prop.id)}
                            className="w-8 h-8 rounded-lg hover:bg-rose-50 flex items-center justify-center text-rose-600 cursor-pointer transition-colors"
                            title="Delete Listing"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: INCOMING BOOKING REQUESTS */}
        {activeTab === 'requests' && (
          <div className="space-y-4">
            <h2 className="text-base font-bold text-slate-900">Incoming Booking Requests</h2>
            <p className="text-xs text-slate-500">
              Review guest reservations, accept or reject bookings, view contact numbers
            </p>

            {loadingBookings ? (
              <div className="space-y-3">
                {Array.from({ length: 3 }).map((_, idx) => (
                  <div key={idx} className="h-28 rounded-2xl qaaga-skeleton" />
                ))}
              </div>
            ) : bookings.length === 0 ? (
              <div className="bg-white rounded-2xl p-10 text-center border border-slate-200">
                <Clock size={28} className="text-slate-400 mx-auto mb-2" />
                <h3 className="text-sm font-bold text-slate-800">No incoming booking requests</h3>
                <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1">
                  When guests reserve your apartments on QAAGA.com, requests will appear here in real time.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {bookings.map((b) => {
                  const isPending = b.status === 'Pending';
                  const isAccepted = b.status === 'Accepted' || b.status === 'Confirmed';
                  const isRejected = b.status === 'Rejected' || b.status === 'Cancelled';

                  return (
                    <div
                      key={b.id}
                      className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-5"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-2">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              isAccepted
                                ? 'bg-emerald-100 text-emerald-800'
                                : isPending
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            {b.status}
                          </span>
                          <span className="font-mono text-xs text-slate-400">
                            #{b.confirmationCode || b.id}
                          </span>
                        </div>

                        <h3 className="text-sm font-bold text-slate-900">{b.title}</h3>
                        <div className="text-xs text-slate-600 flex items-center gap-3 flex-wrap">
                          <span>
                            <strong>Guest:</strong> {b.customerName || 'Verified Guest'}
                          </span>
                          <span>
                            <strong>Contact:</strong> {b.customerEmail}
                          </span>
                          <span>
                            <strong>Phone:</strong> {b.customerPhone || 'Provided upon acceptance'}
                          </span>
                        </div>

                        <div className="text-xs text-slate-500 flex items-center gap-3">
                          <span>
                            {b.checkInLabel || `${b.nights} nights`}
                          </span>
                          <span>·</span>
                          <span>{b.guests || 1} guest(s)</span>
                          <span>·</span>
                          <span className="font-bold text-slate-900">${b.totalUsd} USD</span>
                        </div>
                      </div>

                      {isPending && (
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleAcceptBooking(b.id)}
                            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm"
                          >
                            Accept Booking
                          </button>
                          <button
                            type="button"
                            onClick={() => setRejectBookingId(b.id)}
                            className="px-3 py-2 rounded-xl border border-slate-300 hover:bg-rose-50 hover:text-rose-600 text-xs font-semibold text-slate-700"
                          >
                            Decline
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: CUSTOMER PAYMENT SLIPS */}
        {activeTab === 'payments' && (
          <div className="space-y-4">
            <h2 className="text-base font-bold text-slate-900">Guest Direct Payment Slips</h2>
            <p className="text-xs text-slate-500">
              Inspect bank transfers, Wise receipts, and eWallet slips submitted by your guests.
            </p>

            {loadingPayments ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {Array.from({ length: 3 }).map((_, idx) => (
                  <div key={idx} className="h-56 rounded-2xl qaaga-skeleton" />
                ))}
              </div>
            ) : payments.length === 0 ? (
              <div className="bg-white rounded-2xl p-10 text-center border border-slate-200">
                <DollarSign size={28} className="text-slate-400 mx-auto mb-2" />
                <h3 className="text-sm font-bold text-slate-800">No payment proofs submitted yet</h3>
                <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1">
                  When guests submit payment transfer slips for your bookings, they will show up here for your verification.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {payments.map((p) => (
                  <div
                    key={p.id}
                    className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-mono font-bold text-slate-600">
                        {p.transactionReference}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          p.status === 'verified'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {p.status}
                      </span>
                    </div>

                    <div
                      onClick={() => setViewPaymentProof(p)}
                      className="aspect-video rounded-xl overflow-hidden bg-slate-100 border border-slate-200 cursor-pointer group relative"
                    >
                      <img
                        src={p.proofImageUrl}
                        alt="Payment Receipt"
                        width={400}
                        height={225}
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                      />
                    </div>

                    <div className="text-xs text-slate-600 space-y-1">
                      <div className="flex justify-between">
                        <span className="text-slate-400">Payer:</span>
                        <strong className="text-slate-900">{p.payerName}</strong>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400">Amount:</span>
                        <strong className="text-slate-900">${p.amount} {p.currency}</strong>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400">Method:</span>
                        <span className="capitalize">{p.paymentMethod.replace('_', ' ')}</span>
                      </div>
                    </div>

                    {p.status !== 'verified' && (
                      <button
                        type="button"
                        onClick={() => handleVerifyPayment(p.id)}
                        className="w-full py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs cursor-pointer"
                      >
                        Verify & Confirm Payment
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 4: AVAILABILITY & PRICING CALENDAR */}
        {activeTab === 'calendar' && (
          <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-xs space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900">Availability & Seasonal Pricing</h2>
                <p className="text-xs text-slate-500">
                  Manage blocked dates and weekend surcharge for Kuala Lumpur properties
                </p>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-600 leading-relaxed">
              <strong className="text-slate-900">Host Best Practice:</strong> QAAGA properties with active availability and instant booking confirm up to 3.4x faster. Ensure your daily, weekly, and monthly rates are up to date.
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="p-4 rounded-2xl border border-slate-200 bg-white">
                <p className="text-xs font-bold text-slate-500">Average Daily Rate</p>
                <p className="text-2xl font-black text-slate-900 mt-1">
                  {properties.length > 0
                    ? `$${Math.round(
                        properties.reduce(
                          (sum, p) => sum + (p.priceDaily || Math.round(p.twoNightPriceUsd / 2)),
                          0
                        ) / properties.length
                      )} USD`
                    : '—'}
                </p>
                <span className="text-[11px] text-slate-400">
                  {properties.length > 0 ? `Across ${properties.length} hosted properties` : 'Add a property to set rates'}
                </span>
              </div>
              <div className="p-4 rounded-2xl border border-slate-200 bg-white">
                <p className="text-xs font-bold text-slate-500">Weekly Rate Average (7+ nights)</p>
                <p className="text-2xl font-black text-emerald-600 mt-1">
                  {properties.length > 0
                    ? `$${Math.round(
                        properties.reduce(
                          (sum, p) => sum + (p.priceWeekly || (p.priceDaily || 65) * 6),
                          0
                        ) / properties.length
                      )} USD`
                    : '—'}
                </p>
                <span className="text-[11px] text-slate-400">Configured per listing</span>
              </div>
              <div className="p-4 rounded-2xl border border-slate-200 bg-white">
                <p className="text-xs font-bold text-slate-500">Monthly Furnished Average</p>
                <p className="text-2xl font-black text-[#C72B62] mt-1">
                  {properties.length > 0
                    ? `$${Math.round(
                        properties.reduce(
                          (sum, p) => sum + (p.priceMonthly || (p.priceDaily || 65) * 24),
                          0
                        ) / properties.length
                      )} USD`
                    : '—'}
                </p>
                <span className="text-[11px] text-slate-400">Long-stay monthly furnished rate</span>
              </div>
            </div>
          </div>
        )}
        {/* TAB 5: HOST PROFILE */}
        {activeTab === 'profile' && (
          <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-xs max-w-3xl space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
              <div className="flex items-center gap-4">
                <div className="w-16 h-16 rounded-2xl bg-slate-100 border border-slate-200 overflow-hidden flex items-center justify-center shrink-0">
                  {profileAvatarInput ? (
                    <img
                      src={profileAvatarInput}
                      alt={profileNameInput || hostProfile.fullName}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <User size={28} className="text-slate-400" />
                  )}
                </div>
                <div>
                  <h2 className="text-base sm:text-lg font-bold text-slate-900">
                    Host Identity &amp; Profile Settings
                  </h2>
                  <p className="text-xs text-slate-500">
                    Manage your public host name, contact phone, city, and hospitality bio shown on your listings.
                  </p>
                </div>
              </div>
              <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer shrink-0 self-start sm:self-auto">
                <ImagePlus size={14} />
                <span>{isUploadingAvatar ? 'Uploading...' : 'Upload Avatar'}</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleAvatarUpload}
                />
              </label>
            </div>

            {profileFeedback && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-2">
                <CheckCircle2 size={15} />
                <span>{profileFeedback}</span>
              </div>
            )}

            <form onSubmit={handleSaveHostProfile} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Host Display Name <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={profileNameInput}
                    onChange={(e) => setProfileNameInput(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl border border-slate-200 text-xs font-semibold focus:outline-none focus:border-[#C72B62]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Registered Host Email
                  </label>
                  <input
                    type="email"
                    disabled
                    value={hostProfile.email}
                    className="w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">City</label>
                  <input
                    type="text"
                    required
                    value={profileCityInput}
                    onChange={(e) => setProfileCityInput(e.target.value)}
                    placeholder="Kuala Lumpur / Dhaka"
                    className="w-full h-11 px-3.5 rounded-xl border border-slate-200 text-xs font-semibold focus:outline-none focus:border-[#C72B62]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Phone</label>
                  <input
                    type="text"
                    value={profilePhoneInput}
                    onChange={(e) => setProfilePhoneInput(e.target.value)}
                    placeholder="+60 12-345 6789"
                    className="w-full h-11 px-3.5 rounded-xl border border-slate-200 text-xs font-semibold focus:outline-none focus:border-[#C72B62]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Host Bio</label>
                <textarea
                  rows={3}
                  value={profileBioInput}
                  onChange={(e) => setProfileBioInput(e.target.value)}
                  placeholder="Share your hosting background and hospitality standards..."
                  className="w-full p-3 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-[#C72B62]"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('listings');
                    setModalError(null);
                    setEditingPropertyId(null);
                    setMainPhoto(DEFAULT_LISTING_PHOTO);
                    setGallery([DEFAULT_LISTING_PHOTO]);
                    setGalleryDetails([{ url: DEFAULT_LISTING_PHOTO, title: 'Cover Photo' }]);
                    setIsAddModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-300 hover:border-slate-900 text-xs font-bold text-slate-800 cursor-pointer"
                >
                  <Plus size={14} />
                  <span>Add Product / Property Listing</span>
                </button>
                <button
                  type="submit"
                  disabled={isSavingProfile}
                  className="px-5 py-2.5 rounded-xl bg-[#C72B62] hover:bg-[#ad2253] text-white text-xs font-bold shadow-sm cursor-pointer disabled:opacity-50"
                >
                  {isSavingProfile ? 'Saving Profile...' : 'Save Host Profile'}
                </button>
              </div>
            </form>
          </div>
        )}
      </main>

      {/* MODAL: ADD / EDIT FURNISHED APARTMENT */}
      {isAddModalOpen && (
        <div data-lenis-prevent
          role="presentation"
          className="fixed inset-0 z-[200] flex items-start sm:items-center justify-center bg-black/60 backdrop-blur-xs p-2 sm:p-4 overflow-y-auto overscroll-contain">
          <div role="dialog" aria-modal="true" aria-label="Add or edit listing" className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-2xl p-4 sm:p-8 space-y-5 my-2 max-h-[calc(100dvh-1rem)] overflow-y-auto overscroll-contain">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  {editingPropertyId ? 'Edit Listing Details' : 'Publish New Stay, Experience or Service'}
                </h3>
                <p className="text-xs text-slate-500">
                  Publish to QAAGA.com with instant Supabase database persistence
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                className="w-8 h-8 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveProperty} className="space-y-4">
              {modalError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2">
                  <AlertCircle size={15} className="shrink-0" />
                  <span>{modalError}</span>
                </div>
              )}
              {/* Listing Photo & Video Gallery */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <label className="block text-xs font-bold text-slate-700">
                      Listing Photos & Videos <span className="text-rose-500">*</span>
                    </label>
                    <p className="text-[11px] text-slate-500 mt-1">Add up to 10 photos and 3 videos. Upload a video or paste a YouTube link.</p>
                  </div>
                  <span className="text-xs font-semibold text-slate-500 tabular-nums">
                    {gallery.filter((url) => url !== DEFAULT_LISTING_PHOTO).length}/10 photos · {galleryDetails.filter((item) => item.type === 'video').length}/3 videos
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <div className="w-24 h-20 rounded-2xl bg-slate-100 border border-slate-200 overflow-hidden relative shrink-0">
                    <img src={mainPhoto} alt="Cover photo preview" className="w-full h-full object-cover" />
                    <span className="absolute bottom-1 left-1 rounded bg-black/65 px-1.5 py-0.5 text-[9px] font-bold text-white">COVER</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <label className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer ${isUploadingPhoto || gallery.length >= 10 ? 'opacity-50 pointer-events-none' : ''}`}>
                      <ImagePlus size={15} />
                      <span>{isUploadingPhoto ? 'Uploading photos...' : 'Upload photos'}</span>
                      <input type="file" accept="image/*" multiple disabled={isUploadingPhoto || gallery.length >= 10} className="hidden" onChange={handlePhotoUpload} />
                    </label>
                    <label className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#C72B62] hover:bg-[#ad2454] text-white text-xs font-bold cursor-pointer ${isUploadingVideo || galleryDetails.filter((item) => item.type === 'video').length >= 3 ? 'opacity-50 pointer-events-none' : ''}`}>
                      <Video size={15} />
                      <span>{isUploadingVideo ? 'Uploading video...' : 'Upload video'}</span>
                      <input type="file" accept="video/mp4,video/webm,video/quicktime" disabled={isUploadingVideo || galleryDetails.filter((item) => item.type === 'video').length >= 3} className="hidden" onChange={handleVideoUpload} />
                    </label>
                  </div>
                </div>
                <p className="text-[11px] text-slate-400">Photos: JPEG, PNG or WebP · Up to 10 MB each. Videos: MP4, WebM or MOV · Up to 50 MB each.</p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="url"
                    value={youtubeVideoUrl}
                    onChange={(event) => setYoutubeVideoUrl(event.target.value)}
                    placeholder="Paste YouTube video link"
                    aria-label="YouTube video link"
                    className="flex-1 h-10 px-3 rounded-xl border border-slate-300 bg-white text-slate-900 text-xs focus:outline-none focus:ring-2 focus:ring-[#C72B62]/20 focus:border-[#C72B62]"
                  />
                  <button type="button" onClick={handleAddYoutubeVideo} disabled={!youtubeVideoUrl.trim() || galleryDetails.filter((item) => item.type === 'video').length >= 3} className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold disabled:opacity-50">
                    <Youtube size={15} /> Add YouTube video
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {galleryDetails.map((photo, index) => {
                    const isVideo = photo.type === 'video';
                    const videoNumber = galleryDetails.slice(0, index + 1).filter((item) => item.type === 'video').length;
                    const photoNumber = galleryDetails.slice(0, index + 1).filter((item) => item.type !== 'video').length;
                    return (
                    <div key={`${photo.url}-${index}`} className="flex gap-3 p-2.5 rounded-xl border border-slate-200 bg-white">
                      <div className="w-24 h-20 rounded-lg overflow-hidden shrink-0 bg-slate-100 flex items-center justify-center">
                        {isVideo ? (
                          photo.source === 'youtube' ? <div className="flex flex-col items-center gap-1 text-rose-600"><Youtube size={24} /><span className="text-[9px] font-bold">YOUTUBE</span></div>
                          : <video src={photo.url} muted preload="metadata" className="w-full h-full object-cover" />
                        ) : <img src={photo.url} alt={photo.title} className="w-full h-full object-cover" />}
                      </div>
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] text-slate-500 font-semibold">{isVideo ? `Video ${videoNumber}` : `Photo ${photoNumber}`}</span>
                          {!isVideo && mainPhoto === photo.url && <span className="text-[10px] text-[#C72B62] font-bold">Cover photo</span>}
                        </div>
                        <input
                          type="text"
                          maxLength={60}
                          data-photo-title="true"
                          defaultValue={photo.title}
                          onBlur={(event) => {
                            const nextTitle = event.currentTarget.value;
                            setGalleryDetails((prev) => prev.map((item, itemIndex) => itemIndex === index ? { ...item, title: nextTitle } : item));
                          }}
                          placeholder={isVideo ? 'Video title' : 'Balcony, Washroom, Kitchen...'}
                          aria-label={`${isVideo ? 'Video' : 'Photo'} ${isVideo ? videoNumber : photoNumber} title`}
                          autoComplete="off"
                          className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-slate-900 text-xs focus:outline-none focus:ring-2 focus:ring-[#C72B62]/20 focus:border-[#C72B62]"
                        />
                        <div className="flex items-center gap-3">
                          {!isVideo && mainPhoto !== photo.url && (
                            <button type="button" onClick={() => setMainPhoto(photo.url)} className="text-[10px] font-semibold text-[#C72B62] hover:underline">Set as cover</button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              const next = galleryDetails.filter((item) => item.url !== photo.url);
                              const nextImages = next.filter((item) => item.type !== 'video');
                              setGalleryDetails(next);
                              setGallery(nextImages.map((item) => item.url));
                              if (mainPhoto === photo.url) setMainPhoto(nextImages[0]?.url || DEFAULT_LISTING_PHOTO);
                            }}
                            className="text-[10px] font-semibold text-rose-600 hover:underline"
                          >Remove</button>
                        </div>
                      </div>
                    </div>
                    );
                  })}
                </div>
                <div className="grid grid-cols-6 gap-2">
                  {[
                    '/assets/kl-ui/kl-1.jpg',
                    '/assets/kl-ui/kl-2.jpg',
                    '/assets/kl-ui/kl-3.jpg',
                    '/assets/kl-ui/kl-4.jpg',
                    '/assets/kl-ui/kl-5.jpg',
                    '/assets/kl-ui/kl-6.jpg',
                  ].map((src) => (
                    <button
                      key={src}
                      type="button"
                      onClick={() => {
                        const existing = galleryDetails.find((item) => item.url === src);
                        if (!existing && galleryDetails.length >= 10) {
                          setModalError('A listing can contain up to 10 photos.');
                          return;
                        }
                        setModalError(null);
                        setMainPhoto(src);
                        setGallery((prev) => [src, ...prev.filter((p) => p !== src)].slice(0, 10));
                        setGalleryDetails((prev) => [{ url: src, title: existing?.title || 'Cover Photo' }, ...prev.filter((p) => p.url !== src)].slice(0, 10));
                      }}
                      className={`aspect-video rounded-lg overflow-hidden border-2 cursor-pointer transition-all ${
                        mainPhoto === src
                          ? 'border-[#C72B62] scale-[1.03]'
                          : 'border-transparent opacity-70 hover:opacity-100'
                      }`}
                    >
                      <img src={src} alt="" className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
              </div>

              {/* Title */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Listing Title <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Luxury 2BR Sky Suite at Bukit Bintang with Infinity Pool"
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-200 text-xs font-semibold focus:outline-none focus:border-[#C72B62]"
                />
              </div>

              {/* Description */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Description</label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe your residence, neighborhood highlights, walking distance to transit..."
                  className="w-full p-3 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-[#C72B62]"
                />
              </div>

              {/* Category, City, Area, Type, Room Type */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Category</label>
                  <select
                    value={category}
                    onChange={(e) =>
                      setCategory(e.target.value as 'stay' | 'experiences' | 'services')
                    }
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
                  >
                    <option value="stay">Stay (Apartments / Rooms / Villas)</option>
                    <option value="experiences">Experiences (Tours / Activities)</option>
                    <option value="services">Services (Chauffeur / Chef / Spa)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Property Type</label>
                  <select
                    value={propertyType}
                    onChange={(e) => setPropertyType(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
                  >
                    <option value="Apartment">Furnished Apartment</option>
                    <option value="Studio">Studio Apartment</option>
                    <option value="Private Room">Private En-suite Room</option>
                    <option value="Sky Condo">Sky Condominium</option>
                    <option value="Penthouse">Sky Penthouse</option>
                    <option value="Villa">Urban Villa</option>
                    <option value="Suite">Executive Suite</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">City</label>
                  <input
                    type="text"
                    required
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="Kuala Lumpur"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Area / Neighborhood
                  </label>
                  <input
                    type="text"
                    required
                    list="qaaga-host-areas"
                    value={area}
                    onChange={(e) => setArea(e.target.value)}
                    placeholder="Bukit Bintang / Gulshan"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
                  />
                  <datalist id="qaaga-host-areas">
                    <option value="Bukit Bintang" />
                    <option value="KLCC" />
                    <option value="Mont Kiara" />
                    <option value="Bangsar" />
                    <option value="Chinatown" />
                    <option value="KL Sentral" />
                    <option value="Gulshan" />
                    <option value="Banani" />
                    <option value="Dhanmondi" />
                    <option value="Uttara" />
                  </datalist>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Space Type</label>
                  <select
                    value={roomType}
                    onChange={(e) => setRoomType(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
                  >
                    <option value="Entire place">Entire place</option>
                    <option value="Private room">Private room</option>
                    <option value="Shared room">Shared room</option>
                  </select>
                </div>
              </div>

              {/* Pricing: Daily, Weekly, Monthly */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Daily Rate ($ USD)
                  </label>
                  <input
                    type="number"
                    min="15"
                    required
                    value={priceDaily}
                    onChange={(e) => setPriceDaily(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Weekly Rate ($ USD)
                  </label>
                  <input
                    type="number"
                    min="50"
                    value={priceWeekly}
                    onChange={(e) => setPriceWeekly(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Monthly Rate ($ USD)
                  </label>
                  <input
                    type="number"
                    min="200"
                    value={priceMonthly}
                    onChange={(e) => setPriceMonthly(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-semibold"
                  />
                </div>
              </div>

              {/* Capacity: Guests, Bedrooms, Bathrooms */}
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Max Guests</label>
                  <input
                    type="number"
                    min="1"
                    max="16"
                    value={maxGuests}
                    onChange={(e) => setMaxGuests(parseInt(e.target.value, 10) || 1)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Bedrooms</label>
                  <input
                    type="text"
                    value={bedrooms}
                    onChange={(e) => setBedrooms(e.target.value)}
                    placeholder="1 bedroom / Studio"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Bathrooms</label>
                  <input
                    type="number"
                    min="1"
                    value={bathrooms}
                    onChange={(e) => setBathrooms(parseInt(e.target.value, 10) || 1)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-semibold"
                  />
                </div>
              </div>

              {/* Facilities Checklist */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-2">
                  Facilities & Amenities Included
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {COMMON_FACILITIES.map((f) => {
                    const checked = Boolean(facilities[f.id]);
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() =>
                          setFacilities((prev) => ({ ...prev, [f.id]: !checked }))
                        }
                        className={`p-2 rounded-xl border text-xs text-left font-medium flex items-center justify-between cursor-pointer transition-colors ${
                          checked
                            ? 'bg-[#C72B62]/10 border-[#C72B62] text-[#C72B62]'
                            : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        <span className="truncate">{f.label}</span>
                        {checked && <Check size={14} className="shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingProperty}
                  className="px-6 py-2.5 rounded-xl bg-[#C72B62] hover:bg-[#ad2253] text-white text-xs font-bold shadow-sm disabled:opacity-50"
                >
                  {isSavingProperty ? 'Saving to Database...' : editingPropertyId ? 'Update Listing' : 'Publish Property'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Reject Booking Reason */}
      {rejectBookingId && (
        <div data-lenis-prevent
          role="presentation"
          className="fixed inset-0 z-[200] flex items-center justify-center bg-black/60 backdrop-blur-xs p-2 sm:p-4 overscroll-contain">
          <div role="dialog" aria-modal="true" aria-label="Host confirmation dialog" className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-md p-5 sm:p-6 space-y-4 max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain">
            <h3 className="text-base font-bold text-slate-900">Decline Booking Request</h3>
            <p className="text-xs text-slate-500">
              Please specify why you cannot host this guest so they can book an alternate apartment.
            </p>
            <textarea
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="e.g. Apartment maintenance scheduled on these dates..."
              className="w-full p-3 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-[#C72B62]"
            />
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRejectBookingId(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100"
              >
                Go Back
              </button>
              <button
                type="button"
                onClick={handleConfirmReject}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-sm"
              >
                Decline Request
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: View Payment Proof Details */}
      {viewPaymentProof && (
        <div data-lenis-prevent
          role="presentation"
          className="fixed inset-0 z-[200] flex items-center justify-center bg-black/70 backdrop-blur-xs p-2 sm:p-4 overscroll-contain">
          <div role="dialog" aria-modal="true" aria-label="Payment receipt details" className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-lg p-5 sm:p-6 space-y-4 max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">Payment Receipt Details</h3>
                <p className="text-xs text-slate-500 font-mono">{viewPaymentProof.transactionReference}</p>
              </div>
              <button
                type="button"
                onClick={() => setViewPaymentProof(null)}
                className="w-8 h-8 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-500"
              >
                <X size={16} />
              </button>
            </div>

            <div className="rounded-2xl overflow-hidden bg-black max-h-80 flex items-center justify-center">
              <img
                src={viewPaymentProof.proofImageUrl}
                alt="Full Slip"
                className="max-h-80 object-contain"
              />
            </div>

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1.5">
              <div className="flex justify-between">
                <span className="text-slate-500">Payer Name:</span>
                <strong className="text-slate-900">{viewPaymentProof.payerName}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Payer Email:</span>
                <span className="font-mono text-slate-700">{viewPaymentProof.payerEmail}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Amount Paid:</span>
                <strong className="text-emerald-700 font-bold">${viewPaymentProof.amount} {viewPaymentProof.currency}</strong>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setViewPaymentProof(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
              {viewPaymentProof.status !== 'verified' && (
                <button
                  type="button"
                  onClick={() => handleVerifyPayment(viewPaymentProof.id)}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                >
                  Verify Payment
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Confirm Delete Property */}
      {deleteConfirmId && (
        <div data-lenis-prevent
          role="presentation"
          className="fixed inset-0 z-[200] flex items-center justify-center bg-black/60 backdrop-blur-xs p-2 sm:p-4 overscroll-contain">
          <div role="dialog" aria-modal="true" aria-label="Host confirmation dialog" className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-md p-5 sm:p-6 space-y-4 max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain">
            <h3 className="text-base font-bold text-slate-900">Delete Property Listing?</h3>
            <p className="text-xs text-slate-500">
              This will permanently remove the property listing from Supabase. This action cannot be undone.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmId(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteProperty}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-sm cursor-pointer"
              >
                Delete Listing
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
