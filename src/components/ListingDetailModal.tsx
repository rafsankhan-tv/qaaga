'use client';

import React, { useState, useEffect, useMemo } from 'react';
import {
  AlertCircle,
  Calendar,
  Check,
  CheckCircle2,
  Heart,
  Loader2,
  Mail,
  Play,
  Share2,
  ShieldCheck,
  Star,
  X,
} from 'lucide-react';
import { ListingReview, QaagaListing } from '@/data/listings';
import { checkPropertyAvailability } from '@/lib/supabaseService';
import { ListingImage } from './ListingCard';

export interface BookingConfirmDetails {
  checkIn: string;
  checkOut: string;
  checkInLabel: string;
  specialRequests?: string;
}

interface ListingDetailModalProps {
  listing: QaagaListing;
  isSaved: boolean;
  reviews: ListingReview[];
  initialNights: number;
  initialGuests: number;
  initialCheckIn?: string | null;
  initialCheckOut?: string | null;
  dateRangeLabel: string;
  formatPrice: (twoNightUsd: number, nightsOverride?: number) => string;
  bookingSuccessCode: string | null;
  onClose: () => void;
  onToggleWishlist: (e: React.MouseEvent, item: QaagaListing) => void;
  onShare: () => void;
  onMessageHost: (item: QaagaListing) => void;
  onConfirmBooking: (
    nights: number,
    guests: number,
    details?: BookingConfirmDetails
  ) => Promise<void> | void;
  onOpenTrips: () => void;
  onAddReview: (rating: number, comment: string) => void;
}

function toLocalIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysIso(isoDate: string, days: number): string {
  const dt = new Date(`${isoDate}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function diffDaysIso(startIso: string, endIso: string): number {
  const s = new Date(`${startIso}T00:00:00Z`).getTime();
  const e = new Date(`${endIso}T00:00:00Z`).getTime();
  if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) return 1;
  return Math.max(1, Math.min(90, Math.round((e - s) / 86400000)));
}

function formatDateRangeShort(startIso: string, endIso: string): string {
  const s = new Date(`${startIso}T00:00:00`);
  const e = new Date(`${endIso}T00:00:00`);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) {
    return `${startIso} – ${endIso}`;
  }
  const fmt = (d: Date) =>
    d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return `${fmt(s)} – ${fmt(e)}`;
}

export const ListingDetailModal: React.FC<ListingDetailModalProps> = React.memo(({
  listing,
  isSaved,
  reviews,
  initialNights,
  initialGuests,
  initialCheckIn,
  initialCheckOut,
  formatPrice,
  bookingSuccessCode,
  onClose,
  onToggleWishlist,
  onShare,
  onMessageHost,
  onConfirmBooking,
  onOpenTrips,
  onAddReview,
}) => {
  const todayIso = useMemo(() => toLocalIsoDate(new Date()), []);
  const defaultCheckIn = useMemo(() => {
    if (initialCheckIn && /^\d{4}-\d{2}-\d{2}$/.test(initialCheckIn) && initialCheckIn >= todayIso) {
      return initialCheckIn;
    }
    return addDaysIso(todayIso, 1);
  }, [initialCheckIn, todayIso]);

  const defaultCheckOut = useMemo(() => {
    if (
      initialCheckOut &&
      /^\d{4}-\d{2}-\d{2}$/.test(initialCheckOut) &&
      initialCheckOut > defaultCheckIn
    ) {
      return initialCheckOut;
    }
    return addDaysIso(defaultCheckIn, Math.max(1, Math.min(90, initialNights || 2)));
  }, [initialCheckOut, defaultCheckIn, initialNights]);

  const [activePhoto, setActivePhoto] = useState<string>(listing.image);
  const [checkIn, setCheckIn] = useState<string>(defaultCheckIn);
  const [checkOut, setCheckOut] = useState<string>(defaultCheckOut);
  const [nights, setNights] = useState<number>(() => diffDaysIso(defaultCheckIn, defaultCheckOut));
  const [guests, setGuests] = useState<number>(
    Math.min(Math.max(1, listing.maxGuests || 1), Math.max(1, initialGuests))
  );
  const [specialRequests, setSpecialRequests] = useState<string>('');
  const [availabilityStatus, setAvailabilityStatus] = useState<
    'idle' | 'checking' | 'available' | 'unavailable'
  >('idle');
  const [availabilityMessage, setAvailabilityMessage] = useState<string>('');
  const [isSubmittingBooking, setIsSubmittingBooking] = useState<boolean>(false);
  const [bookingError, setBookingError] = useState<string>('');
  const [reviewText, setReviewText] = useState<string>('');
  const [reviewRating, setReviewRating] = useState<number>(5);

  useEffect(() => {
    setActivePhoto(listing.image);
    setBookingError('');
  }, [listing.id, listing.image]);

  useEffect(() => {
    if (!checkIn || !checkOut || checkOut <= checkIn) return;
    let active = true;
    setAvailabilityStatus('checking');
    setAvailabilityMessage('');

    const timer = window.setTimeout(async () => {
      const res = await checkPropertyAvailability(listing.id, checkIn, checkOut);
      if (!active) return;
      if (res.isAvailable) {
        setAvailabilityStatus('available');
        setAvailabilityMessage('Selected dates are available');
      } else {
        setAvailabilityStatus('unavailable');
        setAvailabilityMessage(
          res.conflictReason || 'Selected dates are unavailable.'
        );
      }
    }, 250);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [listing.id, checkIn, checkOut]);

  const handleCheckInChange = (nextCheckIn: string) => {
    if (!nextCheckIn) return;
    setBookingError('');
    const safeCheckIn = nextCheckIn < todayIso ? todayIso : nextCheckIn;
    setCheckIn(safeCheckIn);
    if (checkOut <= safeCheckIn) {
      const nextOut = addDaysIso(safeCheckIn, Math.max(1, nights));
      setCheckOut(nextOut);
      setNights(diffDaysIso(safeCheckIn, nextOut));
    } else {
      setNights(diffDaysIso(safeCheckIn, checkOut));
    }
  };

  const handleCheckOutChange = (nextCheckOut: string) => {
    if (!nextCheckOut || nextCheckOut <= checkIn) return;
    setBookingError('');
    setCheckOut(nextCheckOut);
    setNights(diffDaysIso(checkIn, nextCheckOut));
  };

  const handleNightsStep = (delta: number) => {
    setBookingError('');
    const nextNights = Math.max(1, Math.min(90, nights + delta));
    setNights(nextNights);
    setCheckOut(addDaysIso(checkIn, nextNights));
  };

  const handleReserveClick = async () => {
    if (availabilityStatus === 'unavailable') {
      setBookingError(
        availabilityMessage || 'Selected dates are unavailable. Choose another range.'
      );
      return;
    }
    setBookingError('');
    setIsSubmittingBooking(true);
    try {
      await onConfirmBooking(nights, guests, {
        checkIn,
        checkOut,
        checkInLabel: formatDateRangeShort(checkIn, checkOut),
        specialRequests: specialRequests.trim() || undefined,
      });
    } catch (err) {
      setBookingError(
        err instanceof Error ? err.message : 'Unable to submit reservation.'
      );
    } finally {
      setIsSubmittingBooking(false);
    }
  };

  const handleReviewSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewText.trim()) return;
    onAddReview(reviewRating, reviewText.trim());
    setReviewText('');
  };

  const galleryMedia = listing.galleryDetails?.length
    ? listing.galleryDetails
    : listing.gallery.map((url, index) => ({ url, title: index === 0 ? 'Cover Photo' : `Photo ${index + 1}`, type: 'image' as const }));
  const activeMedia = galleryMedia.find((item) => item.url === activePhoto);

  return (
    <div
      onClick={onClose}
      data-lenis-prevent
      className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 backdrop-blur-xs p-3 sm:p-5"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="qaaga-listing-detail-title"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain"
      >
        {/* Sticky Modal Top Bar */}
        <div className="sticky top-0 z-10 bg-white/95 backdrop-blur-xs px-5 sm:px-7 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 id="qaaga-listing-detail-title" className="text-lg sm:text-xl font-bold text-slate-950 truncate">
              {listing.title}
            </h3>
            <div className="flex items-center gap-2 text-xs text-slate-600 tabular-nums mt-0.5">
              <span className="inline-flex items-center gap-1 font-semibold text-slate-900">
                <Star size={12} className="fill-slate-900 text-slate-900" />
                {listing.rating}
              </span>
              <span>·</span>
              <span>{listing.reviewsCount} reviews</span>
              <span>·</span>
              <span>
                {listing.area}, {listing.city}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onShare}
              className="px-3 py-2 rounded-full hover:bg-slate-100 text-xs font-semibold text-slate-700 flex items-center gap-1.5 cursor-pointer"
            >
              <Share2 size={15} />
              <span className="hidden sm:inline">Share</span>
            </button>
            <button
              type="button"
              onClick={(e) => onToggleWishlist(e, listing)}
              className="px-3 py-2 rounded-full hover:bg-slate-100 text-xs font-semibold text-slate-700 flex items-center gap-1.5 cursor-pointer"
            >
              <Heart
                size={15}
                className={
                  isSaved ? 'fill-[#C72B62] text-[#C72B62]' : 'text-slate-700'
                }
              />
              <span className="hidden sm:inline">{isSaved ? 'Saved' : 'Save'}</span>
            </button>
            <button
              type="button"
              aria-label="Close modal"
              onClick={onClose}
              className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-700 cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Two-Column Detail & Contiguous Reservation Layout */}
        <div className="p-5 sm:p-7 grid grid-cols-1 lg:grid-cols-12 gap-7">
          {/* Left 7 Columns: Gallery, Host, Description, Amenities, Reviews */}
          <div className="lg:col-span-7 space-y-5">
            <div className="space-y-2.5">
              <div className="relative aspect-[1.35/1] rounded-2xl overflow-hidden bg-slate-100">
                {activeMedia?.type === 'video' ? (
                  activeMedia.source === 'youtube' ? (
                    <iframe
                      src={activeMedia.url}
                      title={activeMedia.title || `${listing.title} video`}
                      className="w-full h-full"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                      allowFullScreen
                      referrerPolicy="strict-origin-when-cross-origin"
                    />
                  ) : (
                    <video src={activeMedia.url} controls playsInline preload="metadata" className="w-full h-full object-contain bg-black" />
                  )
                ) : (
                  <ListingImage
                    src={activePhoto || listing.image}
                    alt={listing.title}
                    priority={true}
                    sizes="(max-width: 1023px) 100vw, 560px"
                    className="w-full h-full object-cover scale-[1.03]"
                  />
                )}
                {listing.guestFavorite && (
                  <span className="absolute top-3.5 left-3.5 bg-white/95 text-slate-900 text-xs font-semibold px-3.5 py-1.5 rounded-full shadow-sm">
                    Guest favorite · Top 5% of homes
                  </span>
                )}
              </div>

              {galleryMedia.length > 1 && (
                <div className="flex items-start gap-3 overflow-x-auto pb-1">
                  {galleryMedia.map((media, idx) => {
                    const caption = media.title || (idx === 0 ? 'Cover Photo' : `Media ${idx + 1}`);
                    const isVideo = media.type === 'video';
                    return (
                      <button
                        key={`${media.url}-${idx}`}
                        type="button"
                        onClick={() => setActivePhoto(media.url)}
                        className={`flex w-24 shrink-0 flex-col gap-1 rounded-xl text-left transition-transform duration-200 cursor-pointer ${activePhoto === media.url ? 'scale-[1.02]' : 'opacity-80 hover:opacity-100'}`}
                      >
                        <span className={`block w-24 h-16 rounded-xl overflow-hidden border-2 ${activePhoto === media.url ? 'border-[#C72B62]' : 'border-transparent'}`}>
                          {isVideo ? (
                            <span className="flex w-full h-full items-center justify-center bg-slate-900 text-white"><Play size={22} fill="currentColor" /></span>
                          ) : (
                            <ListingImage src={media.url} alt={caption} sizes="96px" className="w-full h-full object-cover" />
                          )}
                        </span>
                        <span className="w-full truncate text-[10px] font-semibold text-slate-600">{caption}{isVideo ? ' · Video' : ''}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div>
                <p className="text-base font-bold text-slate-900">
                  Hosted by {listing.hostName}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">
                  {listing.bedrooms} · Up to {listing.maxGuests} guests · {listing.hostYears}{' '}
                  years hosting
                </p>
              </div>
              <div className="w-11 h-11 rounded-full bg-[#C72B62]/10 text-[#C72B62] font-bold flex items-center justify-center shrink-0">
                {listing.hostName.charAt(0)}
              </div>
            </div>

            <p className="text-sm text-slate-600 leading-relaxed">{listing.description}</p>

            <div>
              <h4 className="text-sm font-bold text-slate-900 mb-2.5">
                What this place offers
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {listing.amenities.map((am) => (
                  <div
                    key={am}
                    className="flex items-center gap-2 text-xs text-slate-700 py-1"
                  >
                    <Check size={14} className="text-[#C72B62] shrink-0" />
                    <span>{am}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Guest Reviews & Live Review Form */}
            <div className="pt-4 border-t border-slate-100 space-y-3.5">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-slate-900">
                  Guest Reviews ({listing.reviewsCount})
                </h4>
                <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-800">
                  <Star size={13} className="fill-[#C72B62] text-[#C72B62]" />
                  {listing.rating}
                </span>
              </div>

              <div className="space-y-2.5 max-h-52 overflow-y-auto pr-1">
                {reviews.map((rev) => (
                  <div
                    key={rev.id}
                    className="p-3 rounded-2xl bg-slate-50 border border-slate-100 space-y-1"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-900">{rev.author}</span>
                      <span className="text-slate-400">{rev.date}</span>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">{rev.comment}</p>
                  </div>
                ))}
              </div>

              <form onSubmit={handleReviewSubmit} className="flex items-center gap-2 pt-1">
                <select
                  value={reviewRating}
                  onChange={(e) => setReviewRating(Number(e.target.value))}
                  aria-label="Rating"
                  className="h-9 px-2.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-800 bg-white focus:outline-none focus:border-[#C72B62]"
                >
                  <option value={5}>★ 5</option>
                  <option value={4}>★ 4</option>
                  <option value={3}>★ 3</option>
                </select>
                <input
                  type="text"
                  value={reviewText}
                  onChange={(e) => setReviewText(e.target.value)}
                  placeholder="Write a review about this stay..."
                  className="flex-1 h-9 px-3.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-[#C72B62]"
                />
                <button
                  type="submit"
                  className="h-9 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
                >
                  Post
                </button>
              </form>
            </div>
          </div>

          {/* Right 5 Columns: Sticky Contiguous Reservation Card */}
          <div className="lg:col-span-5">
            <div className="rounded-2xl border border-slate-200 p-5 shadow-[0_8px_28px_rgba(15,23,42,0.08)] space-y-4 sticky top-20">
              <div className="flex items-baseline justify-between">
                <div className="tabular-nums">
                  <span className="text-2xl font-bold text-slate-950">
                    {formatPrice(listing.twoNightPriceUsd, nights)}
                  </span>
                  <span className="text-xs text-slate-500 ml-1.5">
                    {listing.category === 'stay'
                      ? `for ${nights} night${nights > 1 ? 's' : ''}`
                      : 'total'}
                  </span>
                </div>
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 tabular-nums">
                  <Star size={12} className="fill-slate-900 text-slate-900" />
                  {listing.rating}
                </span>
              </div>

              <div className="rounded-xl border border-slate-300 divide-y divide-slate-300 text-xs">
                <div className="grid grid-cols-2 divide-x divide-slate-300">
                  <label className="p-2.5 block cursor-pointer">
                    <span className="flex items-center gap-1 text-[10px] font-bold uppercase text-slate-500">
                      <Calendar size={10} />
                      <span>Check-in</span>
                    </span>
                    <input
                      type="date"
                      aria-label="Check-in date"
                      min={todayIso}
                      value={checkIn}
                      onChange={(e) => handleCheckInChange(e.target.value)}
                      className="mt-1 w-full bg-transparent text-xs font-semibold text-slate-900 outline-none cursor-pointer"
                    />
                  </label>
                  <label className="p-2.5 block cursor-pointer">
                    <span className="flex items-center gap-1 text-[10px] font-bold uppercase text-slate-500">
                      <Calendar size={10} />
                      <span>Check-out</span>
                    </span>
                    <input
                      type="date"
                      aria-label="Check-out date"
                      min={addDaysIso(checkIn, 1)}
                      value={checkOut}
                      onChange={(e) => handleCheckOutChange(e.target.value)}
                      className="mt-1 w-full bg-transparent text-xs font-semibold text-slate-900 outline-none cursor-pointer"
                    />
                  </label>
                </div>

                <div className="p-3 flex items-center justify-between">
                  <div>
                    <span className="block text-[10px] font-bold uppercase text-slate-500">
                      Stay Length
                    </span>
                    <span className="font-semibold text-slate-900 tabular-nums">
                      {nights} {nights > 1 ? 'nights' : 'night'} · {formatDateRangeShort(checkIn, checkOut)}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-label="Decrease nights"
                      onClick={() => handleNightsStep(-1)}
                      className="w-6 h-6 rounded-full border border-slate-300 flex items-center justify-center hover:border-slate-900 cursor-pointer"
                    >
                      -
                    </button>
                    <button
                      type="button"
                      aria-label="Increase nights"
                      onClick={() => handleNightsStep(1)}
                      className="w-6 h-6 rounded-full border border-slate-300 flex items-center justify-center hover:border-slate-900 cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                </div>

                <div className="p-3 flex items-center justify-between">
                  <div>
                    <span className="block text-[10px] font-bold uppercase text-slate-500">
                      Guests
                    </span>
                    <span className="font-semibold text-slate-900 tabular-nums">
                      {guests} guest{guests > 1 ? 's' : ''} (max {listing.maxGuests})
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      aria-label="Decrease guests"
                      onClick={() => setGuests((g) => Math.max(1, g - 1))}
                      className="w-6 h-6 rounded-full border border-slate-300 flex items-center justify-center hover:border-slate-900 cursor-pointer"
                    >
                      -
                    </button>
                    <button
                      type="button"
                      aria-label="Increase guests"
                      onClick={() => setGuests((g) => Math.min(listing.maxGuests, g + 1))}
                      className="w-6 h-6 rounded-full border border-slate-300 flex items-center justify-center hover:border-slate-900 cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>

              {/* Live Availability Status */}
              {availabilityStatus === 'checking' ? (
                <div className="flex items-center gap-2 text-xs text-slate-500 px-1">
                  <Loader2 size={13} className="animate-spin shrink-0" />
                  <span>Checking date availability...</span>
                </div>
              ) : availabilityStatus === 'available' ? (
                <div className="flex items-center gap-2 text-xs text-emerald-700 font-semibold px-1">
                  <CheckCircle2 size={14} className="shrink-0" />
                  <span>{availabilityMessage}</span>
                </div>
              ) : availabilityStatus === 'unavailable' ? (
                <div className="flex items-center gap-2 p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-semibold">
                  <AlertCircle size={14} className="shrink-0" />
                  <span>{availabilityMessage}</span>
                </div>
              ) : null}

              {/* Optional Special Requests */}
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Note for Host (Optional)
                </label>
                <input
                  type="text"
                  maxLength={500}
                  value={specialRequests}
                  onChange={(e) => setSpecialRequests(e.target.value)}
                  placeholder="Check-in time, flight arrival, extra requests..."
                  className="w-full h-9 px-3 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-[#C72B62]"
                />
              </div>

              {/* Itemized Subtotal */}
              <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600 tabular-nums">
                <span>
                  {formatPrice(listing.twoNightPriceUsd, 1)} × {nights} night{nights > 1 ? 's' : ''}
                </span>
                <strong className="text-slate-950 font-bold">
                  {formatPrice(listing.twoNightPriceUsd, nights)}
                </strong>
              </div>

              {bookingError && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2"
                >
                  <AlertCircle size={14} className="shrink-0" />
                  <span>{bookingError}</span>
                </div>
              )}

              {bookingSuccessCode ? (
                <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-950 space-y-2">
                  <div className="flex items-center gap-2 font-bold text-sm">
                    <ShieldCheck size={18} className="text-amber-600 shrink-0" />
                    <span>Booking request sent</span>
                  </div>
                  <p className="text-xs text-amber-800">
                    Request reference:{' '}
                    <strong className="font-mono">{bookingSuccessCode}</strong>. Your request is pending host approval.
                  </p>
                  <button
                    type="button"
                    onClick={onOpenTrips}
                    className="w-full py-2 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold cursor-pointer"
                  >
                    View in Trips
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={isSubmittingBooking || availabilityStatus === 'unavailable'}
                  onClick={handleReserveClick}
                  className="w-full py-3.5 rounded-xl bg-[#C72B62] hover:bg-[#ad2253] active:scale-[0.99] text-white font-semibold text-sm shadow-[0_4px_14px_rgba(199,43,98,0.28)] transition-all cursor-pointer disabled:opacity-50"
                >
                  {isSubmittingBooking ? 'Submitting Reservation...' : 'Reserve'}
                </button>
              )}

              <button
                type="button"
                onClick={() => onMessageHost(listing)}
                className="w-full py-2.5 rounded-xl border border-slate-300 hover:border-slate-900 text-slate-800 text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Mail size={14} />
                <span>Message {listing.hostName}</span>
              </button>

              <p className="text-[11px] text-center text-slate-400">
                Free cancellation within 48 hours · Protected by QaagaCover
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});

ListingDetailModal.displayName = 'ListingDetailModal';
