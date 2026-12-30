'use client';

import React, { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import {
  CheckCircle2,
  HelpCircle,
  Home,
  ImagePlus,
  Loader2,
  LogIn,
  Mail,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  User,
  X,
} from 'lucide-react';
import {
  BookingRecord,
  GuestProfile,
  HostThread,
  ListingGalleryPhoto,
  QaagaListing,
} from '@/data/listings';
import { ListingCard, ListingImage } from './ListingCard';
import { uploadFileToSupabaseStorage } from '@/lib/supabaseService';

const DEFAULT_HOST_PHOTO = '/assets/kl-ui/kl-1.jpg';

function getSuggestedHostPhotoTitle(fileName: string, index: number): string {
  const base = fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
  if (!base || /^image\s*\d*$/i.test(base)) return `Photo ${index}`;
  return base.replace(/\b\w/g, (char) => char.toUpperCase()).slice(0, 60);
}

/* ========================================================================= */
/* 1. BECOME A HOST / CREATE & MANAGE LISTINGS MODAL                         */
/* ========================================================================= */
export interface HostListingDraft {
  title: string;
  city: string;
  area: string;
  category: 'stay' | 'experiences' | 'services';
  propertyType: 'Apartment' | 'Studio' | 'Private Room' | 'Sky Condo' | 'Villa' | 'Suite' | 'Penthouse';
  roomType: 'Entire place' | 'Private room' | 'Shared room';
  maxGuests: number;
  bedrooms: string;
  description: string;
  twoNightUsd: number;
  photo: string;
  gallery: string[];
  galleryDetails: ListingGalleryPhoto[];
  guestFav: boolean;
}

export const HostStudioModal: React.FC<{
  profile?: GuestProfile;
  customListings: QaagaListing[];
  onClose: () => void;
  onOpenAuth?: () => void;
  onCreateHostProfile?: (hostData: Partial<GuestProfile>) => Promise<GuestProfile>;
  onPublish: (data: HostListingDraft) => Promise<void> | void;
  onDeleteCustomListing: (id: string) => void;
}> = ({
  profile,
  customListings,
  onClose,
  onOpenAuth,
  onCreateHostProfile,
  onPublish,
  onDeleteCustomListing,
}) => {
  const isSignedIn = Boolean(profile?.email);
  const isHostReady = profile?.role === 'host' || profile?.role === 'admin';

  // Step 1: Host Profile onboarding state
  const [hostName, setHostName] = useState(profile?.fullName && profile.fullName !== 'Guest User' ? profile.fullName : '');
  const [hostCity, setHostCity] = useState(profile?.city || 'Kuala Lumpur');
  const [hostPhone, setHostPhone] = useState(profile?.phone || '');
  const [hostBio, setHostBio] = useState(profile?.bio || '');
  const [isSavingHostProfile, setIsSavingHostProfile] = useState(false);

  // Step 2: Listing creation state
  const [title, setTitle] = useState('');
  const [city, setCity] = useState(profile?.city || 'Kuala Lumpur');
  const [area, setArea] = useState('Bukit Bintang');
  const [category, setCategory] = useState<'stay' | 'experiences' | 'services'>('stay');
  const [propertyType, setPropertyType] = useState<HostListingDraft['propertyType']>('Apartment');
  const [roomType, setRoomType] = useState<HostListingDraft['roomType']>('Entire place');
  const [maxGuests, setMaxGuests] = useState(2);
  const [bedrooms, setBedrooms] = useState('1 bedroom');
  const [description, setDescription] = useState('');
  const [twoNightUsd, setTwoNightUsd] = useState('120');
  const [photo, setPhoto] = useState(DEFAULT_HOST_PHOTO);
  const [galleryDetails, setGalleryDetails] = useState<ListingGalleryPhoto[]>([
    { url: DEFAULT_HOST_PHOTO, title: 'Cover Photo' },
  ]);
  const [guestFav, setGuestFav] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleHostProfileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onCreateHostProfile) return;
    if (!hostName.trim() || hostName.trim().length < 2) {
      setUploadError('Enter your host display name (at least 2 characters).');
      return;
    }
    setUploadError('');
    setIsSavingHostProfile(true);
    try {
      const updated = await onCreateHostProfile({
        fullName: hostName.trim(),
        city: hostCity.trim() || 'Kuala Lumpur',
        phone: hostPhone.trim() || undefined,
        bio: hostBio.trim() || undefined,
        role: 'host',
      });
      setCity(updated.city || hostCity.trim() || 'Kuala Lumpur');
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Unable to create host profile in Supabase.'
      );
    } finally {
      setIsSavingHostProfile(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    const replacingDefault = galleryDetails.length === 1 && galleryDetails[0].url === DEFAULT_HOST_PHOTO;
    const available = replacingDefault ? 10 : Math.max(0, 10 - galleryDetails.length);
    if (available <= 0) {
      setUploadError('A listing can contain up to 10 photos. Remove a photo before adding more.');
      return;
    }
    const selectedFiles = files.slice(0, available);
    setUploadError(files.length > available ? 'Only the first available photos were selected; the maximum is 10.' : '');
    setIsUploading(true);
    try {
      const results = await Promise.allSettled(selectedFiles.map(async (file, index) => {
        const res = await uploadFileToSupabaseStorage(file, 'qaaga-listings');
        if (res.error || !res.url) throw new Error(`${file.name}: ${res.error || 'Upload failed'}`);
        return { url: res.url, title: getSuggestedHostPhotoTitle(file.name, (replacingDefault ? 0 : galleryDetails.length) + index + 1) };
      }));
      const uploaded = results.flatMap((result) => result.status === 'fulfilled' ? [result.value] : []);
      const failed = results.filter((result) => result.status === 'rejected');
      if (uploaded.length > 0) {
        setGalleryDetails((prev) => (replacingDefault
          ? uploaded
          : [...prev, ...uploaded.filter((item) => !prev.some((photoItem) => photoItem.url === item.url))]
        ).slice(0, 10));
        if (replacingDefault || galleryDetails.length === 0 || !photo) setPhoto(uploaded[0].url);
      }
      if (failed.length > 0) setUploadError(`${uploaded.length} photo(s) uploaded; ${failed.length} failed. Please retry the failed photos.`);
    } finally {
      setIsUploading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // Read the visible input values only when the listing is submitted.
    // This avoids rerendering the entire host modal on every typed character.
    const form = e.currentTarget as HTMLFormElement;
    const photoTitleInputs = Array.from(
      form.querySelectorAll<HTMLInputElement>('[data-photo-title]')
    );
    const submittedGalleryDetails = galleryDetails.map((item, index) => ({
      ...item,
      title: photoTitleInputs[index]?.value ?? item.title,
    }));
    const parsedPrice = Number(twoNightUsd);
    if (!title.trim() || title.trim().length < 3) {
      setUploadError('Enter a listing title (at least 3 characters).');
      return;
    }
    if (!area.trim() || area.trim().length < 2) {
      setUploadError('Enter a neighborhood or area.');
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setUploadError('Enter a valid two-night base price in USD.');
      return;
    }
    if (!photo) {
      setUploadError('Upload or select a property photo before submitting.');
      return;
    }
    setUploadError('');
    setIsPublishing(true);
    try {
      await onPublish({
        title: title.trim(),
        city: city.trim() || 'Kuala Lumpur',
        area: area.trim(),
        category,
        propertyType,
        roomType,
        maxGuests: Math.max(1, maxGuests),
        bedrooms: bedrooms.trim() || '1 bedroom',
        description: description.trim(),
        twoNightUsd: Math.round(parsedPrice * 100) / 100,
        photo,
        gallery: galleryDetails.map((item) => item.url).slice(0, 10),
        galleryDetails: submittedGalleryDetails.slice(0, 10),
        guestFav,
      });
      setTitle('');
      setDescription('');
      setTwoNightUsd('120');
      setPhoto(DEFAULT_HOST_PHOTO);
      setGalleryDetails([{ url: DEFAULT_HOST_PHOTO, title: 'Cover Photo' }]);
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Unable to publish listing to Supabase.'
      );
    } finally {
      setIsPublishing(false);
    }
  };

  return (
    <div
      onClick={onClose}
      data-lenis-prevent
      className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 backdrop-blur-xs p-3 sm:p-5"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="QAAGA dialog"
        className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-lg max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-5"
      >
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div>
            <h3 className="text-lg font-bold text-slate-950">
              {!isSignedIn
                ? 'Become a host on qaaga.com'
                : !isHostReady
                ? 'Step 1 · Create Host Profile'
                : 'Host Studio · Publish Product Listing'}
            </h3>
            <p className="text-xs text-slate-500">
              {!isSignedIn
                ? 'Sign in to create your Host Profile and publish listings'
                : !isHostReady
                ? 'Set up your host profile to unlock property, experience, and service listings'
                : 'Publish stays, experiences, or services directly to the live marketplace'}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close host modal"
            onClick={onClose}
            className="w-8 h-8 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-600 cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {!isSignedIn ? (
          <div className="py-6 text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-[#C72B62]/10 text-[#C72B62] flex items-center justify-center mx-auto">
              <LogIn size={24} />
            </div>
            <div className="space-y-1.5">
              <p className="text-sm font-bold text-slate-900">Sign in to start hosting</p>
              <p className="text-xs text-slate-500 max-w-xs mx-auto">
                Verify your account with Email OTP or password to create a host profile and publish listings.
              </p>
            </div>
            <div className="flex items-center justify-center gap-2.5 pt-1">
              {onOpenAuth ? (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAuth();
                  }}
                  className="px-5 py-2.5 rounded-xl bg-[#C72B62] hover:bg-[#ad2253] text-white text-xs font-bold cursor-pointer shadow-sm"
                >
                  Sign In / Register
                </button>
              ) : (
                <Link
                  href="/login"
                  className="px-5 py-2.5 rounded-xl bg-[#C72B62] hover:bg-[#ad2253] text-white text-xs font-bold shadow-sm"
                >
                  Sign In / Register
                </Link>
              )}
              <Link
                href="/host/dashboard"
                className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold"
              >
                Open Host Studio
              </Link>
            </div>
          </div>
        ) : !isHostReady ? (
          <form onSubmit={handleHostProfileSubmit} className="space-y-4">
            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-600 flex items-center gap-2.5">
              <Sparkles size={16} className="text-[#C72B62] shrink-0" />
              <span>
                Signed in as <strong className="text-slate-900">{profile?.email}</strong>. Create your host profile to unlock listing creation.
              </span>
            </div>

            {uploadError && (
              <p className="text-xs text-rose-600 font-semibold">{uploadError}</p>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-800 mb-1">
                Host Display Name <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                minLength={2}
                value={hostName}
                onChange={(e) => setHostName(e.target.value)}
                placeholder="e.g., Rafsan Khan Hosting"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#C72B62]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1">
                  Primary City <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={hostCity}
                  onChange={(e) => setHostCity(e.target.value)}
                  placeholder="Kuala Lumpur / Dhaka"
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#C72B62]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1">
                  Host Phone
                </label>
                <input
                  type="text"
                  value={hostPhone}
                  onChange={(e) => setHostPhone(e.target.value)}
                  placeholder="+60 12-345 6789"
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#C72B62]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-800 mb-1">
                Host Bio &amp; Hospitality Note
              </label>
              <textarea
                rows={3}
                value={hostBio}
                onChange={(e) => setHostBio(e.target.value)}
                placeholder="Describe your apartments, check-in style, and neighborhood tips..."
                className="w-full p-3 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-[#C72B62]"
              />
            </div>

            <button
              type="submit"
              disabled={isSavingHostProfile}
              className="w-full py-3 rounded-xl bg-[#C72B62] hover:bg-[#ad2253] text-white font-semibold text-sm cursor-pointer transition-colors disabled:opacity-50"
            >
              {isSavingHostProfile ? 'Saving Host Profile...' : 'Save Host Profile & Continue'}
            </button>
          </form>
        ) : (
          <>
            <div className="flex items-center justify-between gap-2 p-3 rounded-2xl bg-slate-50 border border-slate-200 text-xs">
              <div className="min-w-0">
                <p className="font-bold text-slate-900 truncate">
                  Host: {profile?.fullName}
                </p>
                <p className="text-[11px] text-slate-500 truncate">
                  {profile?.city || 'Kuala Lumpur'} · {profile?.email}
                </p>
              </div>
              <Link
                href="/host/dashboard"
                onClick={onClose}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:border-slate-900 text-[11px] font-bold text-slate-800 shrink-0"
              >
                <Home size={12} />
                <span>Full Studio</span>
              </Link>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1">
                  Listing Title <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Skyline Apartment in Bukit Bintang"
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#C72B62]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    Category
                  </label>
                  <select
                    value={category}
                    onChange={(e) =>
                      setCategory(e.target.value as 'stay' | 'experiences' | 'services')
                    }
                    className="w-full h-11 px-3 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:border-[#C72B62]"
                  >
                    <option value="stay">Stay</option>
                    <option value="experiences">Experiences</option>
                    <option value="services">Services</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    Property Type
                  </label>
                  <select
                    value={propertyType}
                    onChange={(e) =>
                      setPropertyType(e.target.value as HostListingDraft['propertyType'])
                    }
                    className="w-full h-11 px-3 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:border-[#C72B62]"
                  >
                    <option value="Apartment">Apartment</option>
                    <option value="Studio">Studio</option>
                    <option value="Private Room">Private Room</option>
                    <option value="Sky Condo">Sky Condo</option>
                    <option value="Suite">Suite</option>
                    <option value="Penthouse">Penthouse</option>
                    <option value="Villa">Villa</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    City
                  </label>
                  <input
                    type="text"
                    required
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="Kuala Lumpur"
                    className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:border-[#C72B62]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    Neighborhood / Area
                  </label>
                  <input
                    type="text"
                    required
                    list="qaaga-modal-areas"
                    value={area}
                    onChange={(e) => setArea(e.target.value)}
                    placeholder="Bukit Bintang / Gulshan"
                    className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:border-[#C72B62]"
                  />
                  <datalist id="qaaga-modal-areas">
                    <option value="Bukit Bintang" />
                    <option value="KLCC" />
                    <option value="Mont Kiara" />
                    <option value="Bangsar" />
                    <option value="Gulshan" />
                    <option value="Banani" />
                    <option value="Dhanmondi" />
                    <option value="Uttara" />
                  </datalist>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    Space Type
                  </label>
                  <select
                    value={roomType}
                    onChange={(e) =>
                      setRoomType(e.target.value as HostListingDraft['roomType'])
                    }
                    className="w-full h-10 px-2.5 rounded-xl border border-slate-300 text-xs bg-white focus:outline-none focus:border-[#C72B62]"
                  >
                    <option value="Entire place">Entire place</option>
                    <option value="Private room">Private room</option>
                    <option value="Shared room">Shared room</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    Max Guests
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={maxGuests}
                    onChange={(e) => setMaxGuests(Math.max(1, parseInt(e.target.value, 10) || 1))}
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-[#C72B62]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    Bedrooms
                  </label>
                  <input
                    type="text"
                    value={bedrooms}
                    onChange={(e) => setBedrooms(e.target.value)}
                    placeholder="1 bedroom"
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-[#C72B62]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 items-end">
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    Base price for 2 nights (USD)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={50000}
                    required
                    value={twoNightUsd}
                    onChange={(e) => setTwoNightUsd(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm tabular-nums focus:outline-none focus:border-[#C72B62]"
                  />
                </div>

                <label className="flex items-center gap-2 h-11 px-3 rounded-xl border border-slate-200 cursor-pointer text-xs font-semibold text-slate-800">
                  <input
                    type="checkbox"
                    checked={guestFav}
                    onChange={(e) => setGuestFav(e.target.checked)}
                    className="accent-[#C72B62] w-4 h-4"
                  />
                  <span>Guest favorite badge</span>
                </label>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1">
                  Description
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Highlights, check-in perks, nearby transit..."
                  className="w-full p-3 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-[#C72B62]"
                />
              </div>

                            <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <label className="block text-xs font-bold text-slate-800">Listing Photos</label>
                    <p className="text-[11px] text-slate-500 mt-1">Select up to 10 pictures together and title each one.</p>
                  </div>
                  <span className="text-xs font-semibold text-slate-500 tabular-nums">{galleryDetails.length}/10</span>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isUploading || galleryDetails.length >= 10}
                    className="text-xs font-semibold text-[#C72B62] hover:underline flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    {isUploading ? <><Loader2 size={13} className="animate-spin" /><span>Uploading...</span></> : <><Upload size={13} /><span>Upload photos</span></>}
                  </button>
                </div>

                <input ref={fileInputRef} type="file" accept="image/*" multiple onChange={handleFileUpload} className="hidden" />

                {uploadError && <p className="text-xs text-rose-600 font-semibold">{uploadError}</p>}

                <div className="relative aspect-[16/9] w-full rounded-2xl overflow-hidden border border-slate-200 bg-slate-100">
                  <ListingImage src={photo} alt="Listing cover preview" className="w-full h-full object-cover" />
                  <div className="absolute bottom-2 left-2 bg-slate-900/75 backdrop-blur-xs text-white text-[11px] font-medium px-2 py-0.5 rounded-md">Active Cover Photo</div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {galleryDetails.map((item, index) => (
                    <div key={`${item.url}-${index}`} className="flex gap-3 p-2.5 rounded-xl border border-slate-200 bg-white">
                      <ListingImage src={item.url} alt={item.title} className="w-24 h-20 rounded-lg object-cover shrink-0" />
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] text-slate-500 font-semibold">Photo {index + 1}</span>
                          {photo === item.url && <span className="text-[10px] text-[#C72B62] font-bold">Cover</span>}
                        </div>
                        <input
                          type="text"
                          maxLength={60}
                          data-photo-title="true"
                          defaultValue={item.title}
                          onBlur={(event) => {
                            const nextTitle = event.currentTarget.value;
                            setGalleryDetails((prev) => prev.map((entry, entryIndex) => entryIndex === index ? { ...entry, title: nextTitle } : entry));
                          }}
                          placeholder="Balcony, Washroom, Kitchen..."
                          aria-label={`Photo ${index + 1} title`}
                          autoComplete="off"
                          className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-slate-900 text-xs focus:outline-none focus:ring-2 focus:ring-[#C72B62]/20 focus:border-[#C72B62]"
                        />
                        <div className="flex items-center gap-3">
                          {photo !== item.url && <button type="button" onClick={() => setPhoto(item.url)} className="text-[10px] font-semibold text-[#C72B62] hover:underline">Set as cover</button>}
                          <button type="button" onClick={() => { const next = galleryDetails.filter((entry) => entry.url !== item.url); setGalleryDetails(next); if (photo === item.url) setPhoto(next[0]?.url || DEFAULT_HOST_PHOTO); }} className="text-[10px] font-semibold text-rose-600 hover:underline">Remove</button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <div>
                  <p className="text-[11px] text-slate-500 mb-1.5 font-medium">Or choose from architectural presets:</p>
                  <div className="grid grid-cols-6 gap-2">
                    {[
                      '/assets/kl-ui/kl-1.jpg',
                      '/assets/kl-ui/kl-2.jpg',
                      '/assets/kl-ui/kl-3.jpg',
                      '/assets/kl-ui/kl-4.jpg',
                      '/assets/kl-ui/kl-5.jpg',
                      '/assets/kl-ui/kl-6.jpg',
                    ].map((src) => (
                      <button key={src} type="button"
                        onClick={() => {
                          const existing = galleryDetails.find((item) => item.url === src);
                          if (!existing && galleryDetails.length >= 10) { setUploadError('A listing can contain up to 10 photos.'); return; }
                          setUploadError('');
                          setPhoto(src);
                          setGalleryDetails((prev) => [{ url: src, title: existing?.title || 'Cover Photo' }, ...prev.filter((item) => item.url !== src)].slice(0, 10));
                        }}
                        className={`aspect-square rounded-xl overflow-hidden border-2 transition-all cursor-pointer ${photo === src ? 'border-[#C72B62] scale-105' : 'border-transparent opacity-70 hover:opacity-100'}`}>
                        <ListingImage src={src} alt="" className="w-full h-full object-cover" />
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              <button
                type="submit"
                disabled={isPublishing}
                className="w-full py-3 rounded-xl bg-[#C72B62] hover:bg-[#ad2253] text-white font-semibold text-sm cursor-pointer transition-colors disabled:opacity-50"
              >
                {isPublishing ? 'Publishing Listing...' : 'Publish Listing'}
              </button>
            </form>
          </>
        )}

        {customListings.length > 0 && (
          <div className="pt-4 border-t border-slate-100 space-y-2.5">
            <p className="text-xs font-bold text-slate-500">
              Your Published Listings ({customListings.length})
            </p>
            <div className="space-y-2">
              {customListings.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 p-2.5 rounded-2xl border border-slate-200"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <ListingImage
                      src={item.image}
                      alt={item.title}
                      className="w-11 h-11 rounded-xl object-cover shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 truncate">{item.title}</p>
                      <p className="text-[11px] text-slate-500">
                        {item.area}, {item.city} · ${item.twoNightPriceUsd}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove ${item.title}`}
                    onClick={() => onDeleteCustomListing(item.id)}
                    className="w-8 h-8 rounded-full hover:bg-rose-50 text-rose-600 flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

/* ========================================================================= */
/* 2. MESSAGES / LIVE HOST CHAT INBOX MODAL                                  */
/* ========================================================================= */
export const MessagesInboxModal: React.FC<{
  threads: HostThread[];
  activeThreadId: string;
  currentUserEmail: string;
  onSelectThread: (id: string) => void | Promise<void>;
  onSendMessage: (text: string) => Promise<boolean>;
  onClose: () => void;
}> = ({ threads, activeThreadId, currentUserEmail, onSelectThread, onSendMessage, onClose }) => {
  const [draft, setDraft] = useState('');
  const [isSending, setIsSending] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const activeThread = threads.find((t) => t.id === activeThreadId) || threads[0];
  const currentEmail = currentUserEmail.trim().toLowerCase();
  const isCurrentUserHost = Boolean(activeThread?.hostEmail && activeThread.hostEmail.toLowerCase() === currentEmail);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [activeThread?.id, activeThread?.messages.length]);

  const formatTime = (value?: string) => {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    const today = new Date();
    const sameDay = date.toDateString() === today.toDateString();
    return sameDay
      ? date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
      : date.toLocaleDateString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const message = draft.trim();
    if (!message || isSending) return;
    setIsSending(true);
    try {
      const sent = await onSendMessage(message);
      if (sent) setDraft('');
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div
      onClick={onClose}
      data-lenis-prevent
      className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 backdrop-blur-xs p-3 sm:p-5"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="QAAGA messages inbox"
        className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-4xl h-[min(680px,calc(100dvh-2rem))] max-h-[calc(100dvh-2rem)] min-h-0 flex flex-col overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-slate-950">Messages</h3>
            <p className="text-xs text-slate-500">Your conversations on QAAGA</p>
          </div>
          <button
            type="button"
            aria-label="Close messages"
            onClick={onClose}
            className="w-9 h-9 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-600 cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 grid grid-cols-1 sm:grid-cols-12 min-h-0">
          <aside className={`sm:col-span-5 border-b sm:border-b-0 sm:border-r border-slate-100 overflow-y-auto divide-y divide-slate-100 ${activeThread ? 'max-h-36 sm:max-h-none' : ''}`}>
            {threads.length === 0 ? (
              <div className="h-full min-h-32 flex flex-col items-center justify-center text-center p-6">
                <Mail size={24} className="text-slate-300 mb-2" />
                <p className="text-sm font-semibold text-slate-700">No conversations yet</p>
                <p className="text-xs text-slate-400 mt-1">Messages about your listings will appear here.</p>
              </div>
            ) : threads.map((thread) => {
              const active = activeThread?.id === thread.id;
              const lastMsg = thread.messages[thread.messages.length - 1];
              const isHostForThread = thread.hostEmail?.toLowerCase() === currentEmail;
              const contactName = isHostForThread ? 'Customer' : thread.hostName;
              const preview = lastMsg?.text || thread.lastMessage || 'Conversation started';
              return (
                <button
                  key={thread.id}
                  type="button"
                  onClick={() => onSelectThread(thread.id)}
                  className={`w-full p-3.5 flex items-center gap-3 text-left transition-colors cursor-pointer ${active ? 'bg-[#C72B62]/[0.06]' : 'hover:bg-slate-50'}`}
                >
                  <span className="relative shrink-0">
                    <ListingImage src={thread.listingImage} alt={thread.listingTitle} className="w-11 h-11 rounded-full object-cover" />
                    {thread.unread && <span className="absolute -right-0.5 -top-0.5 w-3 h-3 rounded-full bg-[#C72B62] ring-2 ring-white" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-1">
                      <span className="text-xs font-bold text-slate-900 truncate">{contactName}</span>
                      <span className="text-[10px] text-slate-400 shrink-0">{formatTime(lastMsg?.time || thread.updatedAt)}</span>
                    </span>
                    <span className="block text-[11px] text-slate-500 truncate">{thread.listingTitle}</span>
                    <span className={`block text-xs truncate mt-0.5 ${thread.unread ? 'font-bold text-slate-800' : 'text-slate-500'}`}>{preview}</span>
                  </span>
                </button>
              );
            })}
          </aside>

          <section className="sm:col-span-7 flex flex-col min-h-0">
            {activeThread ? (
              <>
                <div className="px-4 py-3 bg-slate-50/70 border-b border-slate-100 flex items-center gap-3">
                  <ListingImage src={activeThread.listingImage} alt={activeThread.listingTitle} className="w-9 h-9 rounded-xl object-cover" />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900">{isCurrentUserHost ? 'Customer conversation' : activeThread.hostName}</p>
                    <p className="text-[11px] text-slate-500 truncate">{activeThread.listingTitle}</p>
                  </div>
                  <span className="ml-auto text-[10px] font-semibold text-emerald-600 flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-emerald-500" /> QAAGA Inbox</span>
                </div>

                <div className="flex-1 p-4 overflow-y-auto overscroll-contain space-y-3 bg-slate-50/30">
                  {activeThread.messages.length === 0 ? (
                    <div className="h-full min-h-32 flex flex-col items-center justify-center text-center">
                      <Mail size={24} className="text-slate-300 mb-2" />
                      <p className="text-sm font-semibold text-slate-700">Start the conversation</p>
                      <p className="text-xs text-slate-400 mt-1">Send a message about this listing.</p>
                    </div>
                  ) : activeThread.messages.map((message) => {
                    const mine = message.senderEmail
                      ? message.senderEmail.toLowerCase() === currentEmail
                      : message.sender === (isCurrentUserHost ? 'host' : 'guest');
                    return (
                      <div key={message.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                        <div className={`max-w-[86%] sm:max-w-[78%] px-3.5 py-2.5 rounded-2xl text-xs leading-relaxed shadow-xs ${mine ? 'bg-[#C72B62] text-white rounded-br-sm' : 'bg-white border border-slate-200 text-slate-800 rounded-bl-sm'}`}>
                          <p className="whitespace-pre-wrap break-words">{message.text}</p>
                          <span className={`block text-[10px] mt-1 text-right ${mine ? 'text-white/75' : 'text-slate-400'}`}>{formatTime(message.time)}</span>
                        </div>
                      </div>
                    );
                  })}
                  <div ref={messagesEndRef} />
                </div>

                <form onSubmit={handleSubmit} className="p-3 border-t border-slate-100 flex items-end gap-2 bg-white">
                  <textarea
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        e.currentTarget.form?.requestSubmit();
                      }
                    }}
                    placeholder="Write a message..."
                    rows={1}
                    maxLength={4000}
                    disabled={isSending}
                    className="flex-1 min-h-11 max-h-28 resize-y px-4 py-3 rounded-2xl border border-slate-300 text-xs focus:outline-none focus:border-[#C72B62] disabled:opacity-60"
                  />
                  <button
                    type="submit"
                    aria-label="Send message"
                    disabled={!draft.trim() || isSending}
                    className="w-11 h-11 rounded-2xl bg-[#C72B62] hover:bg-[#ad2253] text-white flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isSending ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
                  </button>
                </form>
                <p className="px-4 pb-2 text-[10px] text-slate-400 bg-white">Enter to send · Shift + Enter for a new line</p>
              </>
            ) : (
              <div className="h-full flex items-center justify-center text-center p-8">
                <p className="text-sm text-slate-500">Select a conversation to view messages.</p>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};

/* ========================================================================= */
/* 3. TRIPS & RESERVATIONS MODAL                                             */
/* ========================================================================= */
export const TripsModal: React.FC<{
  bookings: BookingRecord[];
  formatPrice: (twoNightUsd: number, nightsOverride?: number) => string;
  onCancelBooking: (id: string) => void;
  onOpenListingById: (listingId: string) => void;
  onClose: () => void;
}> = ({ bookings, formatPrice, onCancelBooking, onOpenListingById, onClose }) => {
  return (
    <div
      onClick={onClose}
      data-lenis-prevent
      className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 backdrop-blur-xs p-3 sm:p-5"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="QAAGA dialog"
        className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-4"
      >
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div>
            <h3 className="text-lg font-bold text-slate-950">
              Trips & Reservations ({bookings.length})
            </h3>
            <p className="text-xs text-slate-500">
              Manage your Dhaka stays, experiences & host check-ins
            </p>
          </div>
          <button
            type="button"
            aria-label="Close trips"
            onClick={onClose}
            className="w-8 h-8 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-600 cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {bookings.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-500">
            No upcoming trips yet. Click any home on qaaga.com to reserve!
          </div>
        ) : (
          <div className="space-y-3">
            {bookings.map((bk) => (
              <div
                key={bk.id}
                className="p-3.5 rounded-2xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div
                  onClick={() => onOpenListingById(bk.listingId)}
                  className="flex items-center gap-3.5 min-w-0 cursor-pointer"
                >
                  <ListingImage
                    src={bk.image}
                    alt={bk.title}
                    className="w-20 h-16 rounded-xl object-cover shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-[11px] text-slate-500 tabular-nums">
                      <span className="font-semibold text-emerald-700">{bk.status}</span>
                      <span>·</span>
                      <span className="font-mono">{bk.confirmationCode}</span>
                    </div>
                    <h4 className="text-sm font-bold text-slate-900 truncate mt-0.5 hover:underline">
                      {bk.title}
                    </h4>
                    <p className="text-xs text-slate-500 tabular-nums">
                      {bk.checkInLabel} · {bk.nights} night{bk.nights > 1 ? 's' : ''} ·{' '}
                      {bk.guests} guest{bk.guests > 1 ? 's' : ''} ·{' '}
                      <strong className="text-slate-900">
                        {formatPrice(bk.totalUsd, 2)}
                      </strong>
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onCancelBooking(bk.id)}
                  className="px-3.5 py-2 rounded-xl border border-slate-300 hover:border-rose-500 hover:text-rose-600 text-xs font-semibold text-slate-700 shrink-0 cursor-pointer transition-colors"
                >
                  Cancel trip
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

/* ========================================================================= */
/* 4. COLLECTION / WISHLIST EXPLORER MODAL                                   */
/* ========================================================================= */
export const CollectionExplorerModal: React.FC<{
  title: string;
  items: QaagaListing[];
  wishlistIds: string[];
  userToggledHearts: Record<string, boolean>;
  activeNights: number;
  onlyGuestFavorites: boolean;
  sortBy: 'recommended' | 'price-asc' | 'price-desc' | 'rating';
  onToggleGuestFavorites: () => void;
  onChangeSort: (s: 'recommended' | 'price-asc' | 'price-desc' | 'rating') => void;
  formatPrice: (twoNightUsd: number, nightsOverride?: number) => string;
  onOpenListing: (item: QaagaListing) => void;
  onToggleWishlist: (e: React.MouseEvent, item: QaagaListing) => void;
  onClose: () => void;
}> = ({
  title,
  items,
  wishlistIds,
  userToggledHearts,
  activeNights,
  onlyGuestFavorites,
  sortBy,
  onToggleGuestFavorites,
  onChangeSort,
  formatPrice,
  onOpenListing,
  onToggleWishlist,
  onClose,
}) => {
  return (
    <div
      onClick={onClose}
      data-lenis-prevent
      className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 backdrop-blur-xs p-3 sm:p-6"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="QAAGA dialog"
        className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-6xl max-h-[calc(100dvh-2rem)] min-h-0 flex flex-col overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold text-slate-950">
              {title} ({items.length})
            </h3>
            <p className="text-xs text-slate-500">
              Dhaka stays and furnished apartments · Instant reservation
            </p>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={onToggleGuestFavorites}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                onlyGuestFavorites
                  ? 'bg-[#C72B62] text-white border-[#C72B62]'
                  : 'bg-white text-slate-700 border-slate-300 hover:border-slate-900'
              }`}
            >
              Guest favorites only
            </button>

            <select
              value={sortBy}
              onChange={(e) => onChangeSort(e.target.value as typeof sortBy)}
              aria-label="Sort listings"
              className="h-8 px-3 rounded-full border border-slate-300 text-xs font-semibold text-slate-700 bg-white focus:outline-none focus:border-[#C72B62]"
            >
              <option value="recommended">Sort: Recommended</option>
              <option value="price-asc">Price: Low to High</option>
              <option value="price-desc">Price: High to Low</option>
              <option value="rating">Highest Rated</option>
            </select>

            <button
              type="button"
              aria-label="Close explorer"
              onClick={onClose}
              className="w-8 h-8 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-600 cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="p-6 overflow-y-auto grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 2xl:grid-cols-6 min-[1920px]:grid-cols-7 gap-5">
          {items.map((item) => (
            <ListingCard
              key={`explorer-${item.id}`}
              item={item}
              isSaved={wishlistIds.includes(item.id)}
              isUserToggled={Boolean(userToggledHearts[item.id])}
              formattedPrice={formatPrice(
                item.category === 'stay'
                  ? (item.oneNightPriceUsd ?? item.twoNightPriceUsd / 2) * 2
                  : item.twoNightPriceUsd,
                item.category === 'stay' ? 1 : 2
              )}
              activeNights={item.category === 'stay' ? 1 : activeNights}
              vividSavedState={true}
              onOpen={(selected) => {
                onClose();
                onOpenListing(selected);
              }}
              onToggleWishlist={onToggleWishlist}
            />
          ))}
        </div>
      </div>
    </div>
  );
};

/* ========================================================================= */
/* 5. GUEST PROFILE & ACCOUNT MODAL                                          */
/* ========================================================================= */
export const ProfileModal: React.FC<{
  profile: GuestProfile;
  onSave: (updated: GuestProfile) => void;
  onClose: () => void;
  onLogout?: () => void;
}> = ({ profile, onSave, onClose, onLogout }) => {
  const [fullName, setFullName] = useState(profile.fullName);
  const [email, setEmail] = useState(profile.email);
  const [city, setCity] = useState(profile.city);
  const [phone, setPhone] = useState(profile.phone || '');
  const [role, setRole] = useState<'customer' | 'guest' | 'host'>(
    profile.role === 'host' ? 'host' : profile.role === 'customer' ? 'customer' : 'guest'
  );
  const [bio, setBio] = useState(profile.bio || '');
  const [avatarUrl, setAvatarUrl] = useState(profile.avatarUrl || '');

  const AVATARS = [
    'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=160&q=80',
    'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=160&q=80',
    'https://images.unsplash.com/photo-1517841905240-472988babdf9?auto=format&fit=crop&w=160&q=80',
    'https://images.unsplash.com/photo-1539571696357-5a69c17a67c6?auto=format&fit=crop&w=160&q=80',
    'https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&w=160&q=80',
  ];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !email.trim()) return;
    onSave({
      fullName: fullName.trim(),
      email: email.trim(),
      city: city.trim() || 'Dhaka',
      phone: phone.trim() || undefined,
      role: profile.role === 'admin' ? 'admin' : role,
      bio: bio.trim() || undefined,
      avatarUrl: avatarUrl || undefined,
      verified: Boolean(profile.verified),
      joinedDate: profile.joinedDate,
      status: profile.status || 'active',
    });
    onClose();
  };

  return (
    <div
      onClick={onClose}
      data-lenis-prevent
      className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="QAAGA dialog"
        className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-lg p-4 sm:p-6 space-y-5 max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain"
      >
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div className="flex items-center gap-3">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={fullName}
                className="w-12 h-12 rounded-full object-cover border-2 border-[#C72B62]"
              />
            ) : (
              <div className="w-12 h-12 rounded-full bg-[#C72B62] text-white flex items-center justify-center font-bold text-base uppercase">
                {fullName.charAt(0) || 'U'}
              </div>
            )}
            <div>
              <h3 className="text-base font-bold text-slate-950 flex items-center gap-1.5">
                <span>Account Profile</span>
                <CheckCircle2 size={15} className="text-emerald-600" />
              </h3>
              <p className="text-xs text-slate-500 capitalize">
                Verified member · Role: <span className="font-semibold text-slate-800">{role}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close profile modal"
            onClick={onClose}
            className="w-8 h-8 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-600 cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Avatar Selector */}
        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1.5">Choose Avatar</label>
          <div className="flex items-center gap-2">
            {AVATARS.map((url, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setAvatarUrl(url)}
                className={`w-9 h-9 rounded-full overflow-hidden border-2 transition-all cursor-pointer ${
                  avatarUrl === url ? 'border-[#C72B62] scale-110 shadow-xs' : 'border-slate-200 opacity-60 hover:opacity-100'
                }`}
              >
                <img src={url} alt={`Avatar ${idx + 1}`} className="w-full h-full object-cover" />
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-bold text-slate-800 mb-1">Full Name</label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#C72B62]"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-800 mb-1">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#C72B62]"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-800 mb-1">Phone</label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+880 1711..."
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#C72B62]"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-800 mb-1">Home City</label>
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#C72B62]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-800 mb-1">About / Bio</label>
            <textarea
              rows={2}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Tell other guests and hosts about yourself..."
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-[#C72B62] resize-none"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-800 mb-1">Account Role</label>
            <div className="grid grid-cols-2 gap-2">
              {(['guest', 'host'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRole(r)}
                  className={`py-2 px-3 rounded-xl border text-xs font-semibold capitalize transition-all cursor-pointer ${
                    role === r
                      ? 'bg-[#C72B62] text-white border-[#C72B62]'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>

          {/* Account verification badge */}
          <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs text-slate-700">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <span
                className={`w-2 h-2 rounded-full ${
                  profile.verified ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
              />
              {profile.verified ? 'Identity Verified' : 'Identity Verification Pending'}
            </span>
            <span className="text-[10px] text-slate-500 font-bold uppercase">Supabase Sync</span>
          </div>

          <div className="flex items-center gap-2 pt-1">
            <button
              type="submit"
              className="flex-1 py-3 rounded-xl bg-[#C72B62] hover:bg-[#ad2253] text-white text-sm font-semibold cursor-pointer transition-colors shadow-sm"
            >
              Save Profile Changes
            </button>
            {onLogout && (
              <button
                type="button"
                onClick={() => {
                  onLogout();
                  onClose();
                }}
                className="px-4 py-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold cursor-pointer transition-colors"
              >
                Sign Out
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};

/* ========================================================================= */
/* 6. HELP CENTER & GUEST PROTECTION MODAL                                   */
/* ========================================================================= */
export const HelpCenterModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  return (
    <div
      onClick={onClose}
      data-lenis-prevent
      className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="QAAGA dialog"
        className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-lg p-4 sm:p-6 space-y-4 max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain"
      >
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <HelpCircle size={20} className="text-[#C72B62]" />
            <h3 className="text-base font-bold text-slate-950">
              Help Center & QaagaCover Protection
            </h3>
          </div>
          <button
            type="button"
            aria-label="Close help modal"
            onClick={onClose}
            className="w-8 h-8 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-600 cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <div className="space-y-3 text-xs text-slate-600 leading-relaxed">
          <div className="p-4 rounded-2xl bg-[#C72B62]/[0.05] border border-[#C72B62]/15 space-y-1">
            <p className="font-bold text-slate-900 flex items-center gap-1.5">
              <ShieldCheck size={16} className="text-[#C72B62]" />
              <span>Every booking includes free QaagaCover</span>
            </p>
            <p>
              Full check-in guarantee, accuracy protection, and 24-hour safety support
              across all stays, experiences, and hospitality services on qaaga.com.
            </p>
          </div>

          <div className="divide-y divide-slate-100">
            <div className="py-2.5">
              <p className="font-semibold text-slate-900">How does self check-in work?</p>
              <p className="mt-0.5">
                Smart-lock codes and building concierge instructions are delivered directly
                in your Messages & Notifications 24 hours prior to arrival.
              </p>
            </div>
            <div className="py-2.5">
              <p className="font-semibold text-slate-900">Cancellation policy</p>
              <p className="mt-0.5">
                Cancel any upcoming trip free of charge from Trips & Reservations within 48
                hours of booking.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
