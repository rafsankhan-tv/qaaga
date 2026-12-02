'use client';

import React, { useRef, useEffect, useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { motion, AnimatePresence } from 'motion/react';
import {
  Bell,
  CalendarCheck2,
  ChevronRight,
  Heart,
  HelpCircle,
  Home,
  Globe,
  LogOut,
  LayoutDashboard,
  Menu,
  MessageSquare,
  Plus,
  Search,
  Shield,
  Settings,
  SlidersHorizontal,
  User,
  X,
} from 'lucide-react';
import {
  AppNotification,
  CATEGORY_TABS,
  CURRENCY_CONFIG,
  CurrencyCode,
  DATE_OPTIONS,
  GuestProfile,
  QaagaCategory,
  SiteBranding,
} from '@/data/listings';
import { BrandLogo } from './BrandLogo';

const SearchLocationPanel = dynamic(
  () => import('./SearchLocationPanel').then((m) => m.SearchLocationPanel),
  { ssr: false }
);
const SearchCalendar = dynamic(
  () => import('./SearchCalendar').then((m) => m.SearchCalendar),
  { ssr: false }
);
const SearchGuestSelector = dynamic(
  () => import('./SearchGuestSelector').then((m) => m.SearchGuestSelector),
  { ssr: false }
);
const MobileSearchModal = dynamic(
  () => import('./MobileSearchModal').then((m) => m.MobileSearchModal),
  { ssr: false }
);

interface HeaderSearchProps {
  branding: SiteBranding;
  activeCategory: QaagaCategory;
  onSelectCategory: (cat: QaagaCategory) => void;
  onResetHome: () => void;

  // Search state
  whereQuery: string;
  onWhereChange: (val: string) => void;
  selectedDates: (typeof DATE_OPTIONS)[number];
  onSelectDates: (opt: (typeof DATE_OPTIONS)[number]) => void;
  calendarMonth: 'Nov' | 'Dec';
  onToggleCalendarMonth: () => void;
  customCheckInDay: number | null;
  customCheckOutDay: number | null;
  onSelectCalendarDay: (day: number) => void;

  checkInIso?: string | null;
  checkOutIso?: string | null;
  onSelectDateRange?: (checkIn: string | null, checkOut: string | null, display: string, nights: number) => void;
  onClearDates?: () => void;

  adults: number;
  childrenCount: number;
  infants: number;
  pets: number;
  onChangeGuestCount: (type: 'adults' | 'children' | 'infants' | 'pets', val: number) => void;
  onClearGuests: () => void;
  guestSummaryText: string;

  activePopover: 'where' | 'when' | 'who' | null;
  onSetActivePopover: (p: 'where' | 'when' | 'who' | null) => void;
  onExecuteSearch: () => void;
  matchingCount: number;

  // Right utility controls
  notifications: AppNotification[];
  isNotifOpen: boolean;
  onToggleNotif: () => void;
  onMarkAllNotifsRead: () => void;
  onClickNotification: (notif: AppNotification) => void;

  isAccountOpen: boolean;
  onToggleAccount: () => void;
  onCloseMenus: () => void;

  profile: GuestProfile;
  bookingsCount: number;
  threadsCount: number;
  unreadThreadsCount?: number;
  wishlistCount: number;
  currency: CurrencyCode;
  onChangeCurrency: (c: CurrencyCode) => void;

  onOpenHostModal: () => void;
  onSwitchToHosting?: () => void;
  onOpenTrips: () => void;
  onOpenMessages: () => void;
  onOpenWishlist: () => void;
  onOpenProfileModal: () => void;
  onOpenHelpModal: () => void;
  onOpenAdminModal: () => void;
  onOpenAuthModal: () => void;
  onLogout?: () => void | Promise<void>;
}

export const HeaderSearch: React.FC<HeaderSearchProps> = React.memo(({
  branding,
  activeCategory,
  onSelectCategory,
  onResetHome,
  whereQuery,
  onWhereChange,
  selectedDates,
  onSelectDates,
  calendarMonth,
  onToggleCalendarMonth,
  customCheckInDay,
  customCheckOutDay,
  onSelectCalendarDay,
  checkInIso,
  checkOutIso,
  onSelectDateRange,
  onClearDates,
  adults,
  childrenCount,
  infants,
  pets,
  onChangeGuestCount,
  onClearGuests,
  guestSummaryText,
  activePopover,
  onSetActivePopover,
  onExecuteSearch,
  matchingCount,
  notifications,
  isNotifOpen,
  onToggleNotif,
  onMarkAllNotifsRead,
  onClickNotification,
  isAccountOpen,
  onToggleAccount,
  onCloseMenus,
  profile,
  bookingsCount,
  threadsCount,
  unreadThreadsCount = 0,
  wishlistCount,
  currency,
  onChangeCurrency,
  onOpenHostModal,
  onSwitchToHosting,
  onOpenTrips,
  onOpenMessages,
  onOpenWishlist,
  onOpenProfileModal,
  onOpenHelpModal,
  onOpenAdminModal,
  onOpenAuthModal,
  onLogout,
}) => {
  const hasAccount = Boolean(profile.email?.trim());
  const searchRef = useRef<HTMLDivElement | null>(null);
  const compactPillRef = useRef<HTMLDivElement | null>(null);
  const whereInputRef = useRef<HTMLInputElement | null>(null);
  const rightUtilsRef = useRef<HTMLDivElement | null>(null);

  const [isScrolled, setIsScrolled] = useState(false);
  const [isManualExpand, setIsManualExpand] = useState(false);
  const [isMobileModalOpen, setIsMobileModalOpen] = useState(false);
  const [mobileInitialTab, setMobileInitialTab] = useState<'where' | 'when' | 'who'>('where');

  const shouldCollapse = isScrolled && !isManualExpand;

  const handleOpenSearchModal = (tab: 'where' | 'when' | 'who' = 'where') => {
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      setMobileInitialTab(tab);
      setIsMobileModalOpen(true);
    } else {
      setIsManualExpand(true);
      onSetActivePopover(tab);
    }
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onSetActivePopover(null);
        setIsManualExpand(false);
        setIsMobileModalOpen(false);
        onCloseMenus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onSetActivePopover, onCloseMenus]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      const inSearch = searchRef.current && searchRef.current.contains(target);
      const inCompact = compactPillRef.current && compactPillRef.current.contains(target);
      if (!inSearch && !inCompact) {
        onSetActivePopover(null);
        setIsManualExpand(false);
      }
      if (rightUtilsRef.current && !rightUtilsRef.current.contains(target)) {
        onCloseMenus();
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [onSetActivePopover, onCloseMenus]);

  const isScrolledRef = useRef(false);
  const isManualExpandRef = useRef(false);
  const lastToggleTimeRef = useRef(0);

  useEffect(() => {
    isScrolledRef.current = isScrolled;
  }, [isScrolled]);

  useEffect(() => {
    isManualExpandRef.current = isManualExpand;
  }, [isManualExpand]);

  useEffect(() => {
    const getScrollY = () => {
      if (typeof window === 'undefined') return 0;
      const lenis = (window as any).__lenis;
      if (lenis && typeof lenis.scroll === 'number') {
        return lenis.scroll;
      }
      return (
        window.pageYOffset ||        window.scrollY ||
        document.documentElement?.scrollTop ||
        document.body?.scrollTop ||
        0
      );
    };

    // Airbnb-style asymmetric threshold & transition protection:
    // 1. Scrolling down past 45px smoothly compacts the navigation bar.
    // 2. Scrolling back up expands when reaching the very top (scrollY <= 8px).
    // 3. A 280ms transition lock discards synthetic reflow scroll events, preventing animation jitter.
    const COLLAPSE_THRESHOLD = 45;
    const EXPAND_THRESHOLD = 8;

    let ticking = false;

    const updateScrollState = () => {
      const scrollY = getScrollY();
      const now = Date.now();

      // Guard against synthetic scroll oscillations during CSS transitions
      if (now - lastToggleTimeRef.current < 280) {
        if (scrollY > EXPAND_THRESHOLD) {
          return;
        }
      }

      if (scrollY > COLLAPSE_THRESHOLD) {
        if (!isScrolledRef.current) {
          isScrolledRef.current = true;
          lastToggleTimeRef.current = now;
          setIsScrolled(true);
        }
      } else if (scrollY <= EXPAND_THRESHOLD) {
        if (isScrolledRef.current) {
          isScrolledRef.current = false;
          lastToggleTimeRef.current = now;
          setIsScrolled(false);
          if (isManualExpandRef.current) {
            setIsManualExpand(false);
          }
        }
      }
    };

    const handleScroll = () => {
      if (!ticking) {
        window.requestAnimationFrame(() => {
          updateScrollState();
          ticking = false;
        });
        ticking = true;
      }
    };

    // Initialize on mount
    updateScrollState();

    window.addEventListener('scroll', handleScroll, { passive: true });
    const lenis = (window as any).__lenis;
    if (lenis?.on) {
      lenis.on('scroll', handleScroll);
    }

    return () => {
      window.removeEventListener('scroll', handleScroll);
      if (lenis?.off) {
        lenis.off('scroll', handleScroll);
      }
    };
  }, []);

  useEffect(() => {
    if (activePopover === 'where') {
      const id = window.setTimeout(() => {
        whereInputRef.current?.focus();
      }, 20);
      return () => window.clearTimeout(id);
    }
  }, [activePopover]);

  const handleExecuteSearch = () => {
    setIsManualExpand(false);
    onExecuteSearch();
  };

  const unreadNotifCount = notifications.filter((n) => n.unread).length;
  const totalAlertsCount = unreadNotifCount + unreadThreadsCount;
  const activeTabObj =
    CATEGORY_TABS.find((tab) => tab.id === activeCategory) || CATEGORY_TABS[0];
  const stayTab = CATEGORY_TABS.find((tab) => tab.id === 'stay');
  const displayCategoryIcon =
    activeCategory === 'experiences' || activeCategory === 'services'
      ? activeTabObj.iconSrc
      : stayTab?.iconSrc || '/assets/kl-ui/icon-stay.png';
  const displayWhere = whereQuery.trim() ? whereQuery : 'Where';
  const displayWhen = selectedDates.display ? selectedDates.display : 'When';
  const displayWho = guestSummaryText ? guestSummaryText : 'Who';

  return (
    <div
      className={`sticky top-0 z-50 bg-white/98 backdrop-blur-md w-full transition-[box-shadow,border-color] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
        shouldCollapse
          ? "after:content-[''] after:absolute after:bottom-0 after:left-[34px] after:right-[34px] after:h-px after:bg-slate-200/90 shadow-[0_4px_20px_rgba(15,23,42,0.06)]"
          : "after:content-[''] after:absolute after:bottom-0 after:left-[34px] after:right-[34px] after:h-px after:bg-slate-200/60 shadow-none"
      }`}
    >
      <div
        className={`w-full px-5 sm:px-6 lg:px-10 xl:px-12 2xl:px-16 ${
          shouldCollapse
            ? 'py-2 sm:py-2.5 space-y-0'
            : 'pt-3 sm:pt-4 pb-3 sm:pb-4 space-y-2.5 sm:space-y-4'
        }`}
      >
        {/* ================================================================= */}
        {/* ROW 1: qaaga.com — Centered Tabs / Compact Pill — Host, Bell, User */}
        {/* ================================================================= */}
        <header className="w-full flex items-center justify-between gap-1.5 sm:gap-3 md:gap-4">
          {/* Top-Left Official Brand Logo */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              aria-label="qaaga.com home"
              onClick={onResetHome}
              className={`inline-flex items-center leading-none cursor-pointer shrink-0 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C72B62] rounded-xl transition-transform duration-350 ease-[cubic-bezier(0.16,1,0.3,1)] origin-left ${
                shouldCollapse ? 'scale-[0.82] sm:scale-[0.92]' : 'scale-100'
              }`}
            >
              <BrandLogo branding={branding} variant="header" />
            </button>
          </div>

          {/* Center: Desktop Category Tabs (Top) OR Compact Search Pill + Plus Button (Scrolled) */}
          <div
            ref={compactPillRef}
            className={`flex items-center justify-center relative min-h-[44px] sm:min-h-[48px] px-1 sm:px-2 min-w-0 ${
              shouldCollapse ? 'flex-1 md:flex-initial' : 'hidden md:flex flex-1'
            }`}
          >
            {/* Desktop Category Tabs: Shown at top on md+ */}
            <nav
              aria-label="Listing categories"
              className={`hidden md:flex items-center justify-center gap-4 sm:gap-7 lg:gap-10 overflow-x-auto scrollbar-none px-0.5 transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                shouldCollapse
                  ? 'opacity-0 scale-95 pointer-events-none -translate-y-2 absolute invisible'
                  : 'opacity-100 scale-100 pointer-events-auto translate-y-0 visible'
              }`}
            >
              {CATEGORY_TABS.map((tab) => {
                const isActive = activeCategory === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => onSelectCategory(tab.id)}
                    className={`relative flex items-center gap-1.5 sm:gap-2 whitespace-nowrap shrink-0 transition-colors duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] cursor-pointer pb-2.5 pt-1 ${
                      isActive
                        ? 'text-slate-950 font-semibold'
                        : 'text-slate-500 hover:text-slate-800 font-semibold'
                    }`}
                  >
                    <img
                      src={tab.iconSrc}
                      alt=""
                      width={36}
                      height={36}
                      decoding="async"
                      aria-hidden="true"
                      referrerPolicy="no-referrer"
                      className={`w-6 h-6 min-[410px]:w-7 min-[410px]:h-7 sm:w-9 sm:h-9 object-contain transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                        isActive ? 'scale-105' : 'opacity-95 hover:opacity-100'
                      }`}
                    />
                    <span className="text-[12.5px] min-[410px]:text-[13.5px] sm:text-[14.5px] font-semibold tracking-[-0.01em]">
                      {tab.label}
                    </span>

                    {isActive && (
                      <motion.span layoutId="qaaga-category-underline-desktop" transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }} className="absolute bottom-0 left-0 right-0 h-[2px] bg-slate-900 rounded-full" />
                    )}
                  </button>
                );
              })}
            </nav>

            {/* Compact Search Pill + Adjacent '+' Button: Shown on scroll on all screen sizes */}
            <div
              className={`flex items-center gap-1.5 sm:gap-2.5 transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] max-w-full ${
                shouldCollapse
                  ? 'opacity-100 scale-100 pointer-events-auto translate-y-0 visible'
                  : 'opacity-0 scale-95 pointer-events-none translate-y-2 absolute invisible'
              }`}
            >
              <button
                type="button"
                data-testid="compact-search-pill"
                aria-label="Search destination, dates, guests"
                onClick={() => handleOpenSearchModal('where')}
                className="inline-flex items-center gap-1.5 sm:gap-2.5 bg-white border border-slate-300/90 hover:border-slate-400 rounded-full pl-2 sm:pl-3.5 pr-1 sm:pr-1.5 py-1 sm:py-1.5 shadow-[0_2px_8px_rgba(15,23,42,0.08)] hover:shadow-[0_4px_14px_rgba(15,23,42,0.14)] transition-shadow cursor-pointer group min-w-0"
              >
                {/* Stay / Category Logo beside Where */}
                <img
                  src={displayCategoryIcon}
                  alt="Stay"
                  width={24}
                  height={24}
                  decoding="async"
                  aria-hidden="true"
                  referrerPolicy="no-referrer"
                  className="w-4 h-4 sm:w-5 sm:h-5 md:w-6 md:h-6 object-contain shrink-0"
                />

                <span className="text-[11px] sm:text-[12.5px] md:text-[13.5px] font-bold text-slate-900 truncate max-w-[65px] sm:max-w-[100px] md:max-w-[130px]">
                  {displayWhere}
                </span>

                <span className="w-[1px] sm:w-[1.5px] h-3 sm:h-3.5 md:h-4 bg-slate-300 shrink-0" aria-hidden="true" />

                <span className="text-[11px] sm:text-[12.5px] md:text-[13.5px] font-bold text-slate-900 truncate max-w-[55px] sm:max-w-[90px] md:max-w-[120px]">
                  {displayWhen}
                </span>

                <span className="hidden sm:inline-block w-[1px] sm:w-[1.5px] h-3 sm:h-3.5 md:h-4 bg-slate-300 shrink-0" aria-hidden="true" />

                <span className="hidden sm:inline-block text-[11px] sm:text-[12.5px] md:text-[13.5px] font-normal text-slate-700 truncate max-w-[55px] sm:max-w-[85px] md:max-w-[110px]">
                  {displayWho}
                </span>

                {/* Gradient Search Button */}
                <span
                  className="search-button w-7 h-7 sm:w-8 sm:h-8 flex items-center justify-center shrink-0 ml-0.5 sm:ml-1 transition-transform duration-200 ease-out group-hover:scale-105"
                  style={{ borderRadius: '32px' }}
                >
                  <Search size={14} className="text-white" strokeWidth={2.5} />
                </span>
              </button>

              {/* Compact '+' action — remains visible beside the search pill */}
              <button
                type="button"
                data-testid="compact-create-listing"
                aria-label="Create new listing"
                title="Create new listing"
                onClick={onOpenHostModal}
                className="hidden md:inline-flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-full border border-[#DDDDDD] bg-white text-[#FF385C] shadow-none transition-[transform,border-color,box-shadow] duration-200 ease-out hover:border-[#B0B0B0] hover:shadow-[0_2px_8px_rgba(0,0,0,0.10)] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF385C] focus-visible:ring-offset-2"
              >
                <Plus size={18} strokeWidth={2.6} aria-hidden="true" />
              </button>
            </div>
          </div>
          {/* Right: Switch to hosting + separate Profile + Hamburger menu */}
          <div ref={rightUtilsRef} className="relative hidden md:flex items-center justify-end shrink-0 gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => {
                if (!hasAccount) onOpenAuthModal();
                else (onSwitchToHosting || onOpenHostModal)();
              }}
              className="hidden md:inline-flex items-center whitespace-nowrap rounded-full px-3 py-2 text-[14px] sm:text-[15px] font-semibold text-[#222222] hover:bg-[#F7F7F7] transition-colors cursor-pointer"
            >
              {hasAccount ? 'Switch to hosting' : 'Become a host'}
            </button>

            {/* Profile photo is an independent action, not part of the hamburger button */}
            <button
              type="button"
              aria-label="Open profile"
              onClick={() => {
                onCloseMenus();
                if (hasAccount) onOpenProfileModal();
                else onOpenAuthModal();
              }}
              className="w-10 h-10 sm:w-12 sm:h-12 rounded-full overflow-hidden border border-[#DDDDDD] bg-[#F7F7F7] flex items-center justify-center hover:shadow-md transition-all cursor-pointer shrink-0"
            >
              {hasAccount && profile.avatarUrl ? (
                <img src={profile.avatarUrl} alt={profile.fullName || 'Profile'} className="w-full h-full object-cover" />
              ) : hasAccount ? (
                <span className="text-base font-semibold text-[#222222]">{profile.fullName?.charAt(0)?.toUpperCase() || 'U'}</span>
              ) : (
                <User size={22} className="text-[#222222]" />
              )}
            </button>

            {/* Independent three-line menu */}
            <button
              type="button"
              aria-label="Open main menu"
              aria-expanded={isAccountOpen}
              onClick={() => {
                onToggleAccount();
              }}
              className="w-10 h-10 sm:w-12 sm:h-12 rounded-full border border-[#DDDDDD] bg-white hover:shadow-md hover:border-[#B0B0B0] flex items-center justify-center transition-all cursor-pointer shrink-0"
            >
              <Menu size={21} strokeWidth={2} className="text-[#222222]" />
            </button>

            <AnimatePresence>
              {isAccountOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 8, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 6, scale: 0.98 }}
                  transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                  className="absolute right-0 top-[calc(100%+10px)] w-[min(340px,calc(100vw-24px))] max-h-[min(780px,calc(100vh-110px))] overflow-y-auto bg-white rounded-2xl shadow-[0_8px_28px_rgba(0,0,0,0.18)] border border-[#EBEBEB] py-2 z-[80] text-left"
                >
                  <div className="px-4 py-2 border-b border-[#EBEBEB]">
                    {hasAccount ? (
                      <button type="button" onClick={() => { onCloseMenus(); onOpenProfileModal(); }} className="w-full text-left py-1 cursor-pointer">
                        <p className="text-[15px] font-semibold text-[#222222] truncate">{profile.fullName}</p>
                        <p className="text-[13px] text-[#717171] truncate">{profile.email}</p>
                      </button>
                    ) : (
                      <button type="button" onClick={() => { onCloseMenus(); onOpenAuthModal(); }} className="w-full text-left py-2 cursor-pointer">
                        <p className="text-[15px] font-semibold text-[#222222]">Log in or sign up</p>
                        <p className="text-[13px] text-[#717171]">Access your QAAGA account</p>
                      </button>
                    )}
                  </div>

                  <div className="py-2 border-b border-[#EBEBEB]">
                    <button type="button" onClick={() => { onCloseMenus(); onOpenWishlist(); }} className="w-full flex items-center gap-3 px-4 py-2.5 text-[14px] font-semibold text-[#222222] hover:bg-[#F7F7F7] cursor-pointer"><Heart size={19}/>Wishlists</button>
                    <button type="button" onClick={() => { onCloseMenus(); onOpenTrips(); }} className="w-full flex items-center gap-3 px-4 py-2.5 text-[14px] font-semibold text-[#222222] hover:bg-[#F7F7F7] cursor-pointer"><CalendarCheck2 size={19}/>Trips</button>
                    <button type="button" onClick={() => { onCloseMenus(); onOpenMessages(); }} className="w-full flex items-center gap-3 px-4 py-2.5 text-[14px] font-semibold text-[#222222] hover:bg-[#F7F7F7] cursor-pointer"><MessageSquare size={19}/>Messages{unreadThreadsCount > 0 && <span className="ml-auto text-xs text-[#C72B62]">{unreadThreadsCount} new</span>}</button>
                    <button type="button" onClick={() => { onCloseMenus(); if (hasAccount) onOpenProfileModal(); else onOpenAuthModal(); }} className="w-full flex items-center gap-3 px-4 py-2.5 text-[14px] font-semibold text-[#222222] hover:bg-[#F7F7F7] cursor-pointer"><User size={19}/>Profile</button>
                  </div>

                  <div className="py-2 border-b border-[#EBEBEB]">
                    <button type="button" onClick={() => { onCloseMenus(); onToggleNotif(); }} className="w-full flex items-center gap-3 px-4 py-2.5 text-[14px] text-[#222222] hover:bg-[#F7F7F7] cursor-pointer"><Bell size={19}/>Notifications{totalAlertsCount > 0 && <span className="ml-auto text-xs font-semibold text-[#C72B62]">{totalAlertsCount}</span>}</button>
                    <button type="button" onClick={() => { onCloseMenus(); if (hasAccount) onOpenProfileModal(); else onOpenAuthModal(); }} className="w-full flex items-center gap-3 px-4 py-2.5 text-[14px] text-[#222222] hover:bg-[#F7F7F7] cursor-pointer"><Settings size={19}/>Account settings</button>
                    <div className="px-4 py-2.5">
                      <div className="flex items-center gap-3 mb-2 text-[14px] text-[#222222]"><Globe size={19}/>Languages & currency</div>
                      <div className="grid grid-cols-4 gap-1 rounded-xl bg-[#F7F7F7] p-1">
                        {(['USD', 'MYR', 'EUR', 'BDT'] as CurrencyCode[]).map((code) => (
                          <button key={code} type="button" onClick={() => onChangeCurrency(code)} className={`rounded-lg py-1.5 text-[12px] font-semibold cursor-pointer ${currency === code ? 'bg-white text-[#C72B62] shadow-sm' : 'text-[#717171] hover:text-[#222222]'}`}>{code}</button>
                        ))}
                      </div>
                    </div>
                    <button type="button" onClick={() => { onCloseMenus(); onOpenHelpModal(); }} className="w-full flex items-center gap-3 px-4 py-2.5 text-[14px] text-[#222222] hover:bg-[#F7F7F7] cursor-pointer"><HelpCircle size={19}/>Help Center</button>
                  </div>

                  <div className="py-2 border-b border-[#EBEBEB]">
                    <button type="button" onClick={() => { onCloseMenus(); if (hasAccount) onOpenHostModal(); else onOpenAuthModal(); }} className="w-full flex items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-[#F7F7F7] cursor-pointer">
                      <span><span className="block text-[14px] font-semibold text-[#222222]">Become a host</span><span className="block text-[12px] text-[#717171]">It’s easy to start hosting and earn extra income.</span></span>
                      <Home size={24} className="text-[#717171] shrink-0"/>
                    </button>
                    <button type="button" onClick={() => { onCloseMenus(); onOpenHelpModal(); }} className="w-full px-4 py-2.5 text-left text-[14px] text-[#222222] hover:bg-[#F7F7F7] cursor-pointer">Refer a Host</button>
                    <button type="button" onClick={() => { onCloseMenus(); onOpenHelpModal(); }} className="w-full px-4 py-2.5 text-left text-[14px] text-[#222222] hover:bg-[#F7F7F7] cursor-pointer">Find a co-host</button>
                    <button type="button" onClick={() => { onCloseMenus(); onOpenHelpModal(); }} className="w-full px-4 py-2.5 text-left text-[14px] text-[#222222] hover:bg-[#F7F7F7] cursor-pointer">Gift cards</button>
                  </div>

                  <div className="py-1">
                    {hasAccount ? (
                      <button type="button" onClick={async () => { onCloseMenus(); await onLogout?.(); }} className="w-full flex items-center gap-3 px-4 py-3 text-[14px] text-[#222222] hover:bg-[#F7F7F7] cursor-pointer"><LogOut size={19}/>Log out</button>
                    ) : (
                      <button type="button" onClick={() => { onCloseMenus(); onOpenAuthModal(); }} className="w-full flex items-center gap-3 px-4 py-3 text-[14px] text-[#222222] hover:bg-[#F7F7F7] cursor-pointer"><User size={19}/>Log in</button>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </header>

        {/* ================================================================= */}
        {/* ROW 2: Search Section (Mobile Dedicated Card & Categories + Desktop 3-Segment) */}
        {/* ================================================================= */}
        {!shouldCollapse && (
          <div
            ref={searchRef}
            className="relative flex flex-col items-center justify-center gap-2 sm:gap-3.5 w-full mt-2 sm:mt-4 mb-0 overflow-visible"
          >
          {/* MOBILE ONLY: Reference order — category tabs above the three-part search pill */}
          <div className="md:hidden w-full space-y-2.5">
            <nav
              aria-label="Mobile listing categories"
              className="flex items-center justify-center gap-3 min-[380px]:gap-5 overflow-x-auto scrollbar-none px-0.5 pt-0.5"
            >
              {CATEGORY_TABS.map((tab) => {
                const isActive = activeCategory === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => onSelectCategory(tab.id)}
                    className={`relative flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors duration-300 cursor-pointer pb-2 pt-1 ${
                      isActive ? 'text-slate-950 font-bold' : 'text-slate-500 font-semibold'
                    }`}
                  >
                    <img
                      src={tab.iconSrc}
                      alt=""
                      width={28}
                      height={28}
                      decoding="async"
                      aria-hidden="true"
                      referrerPolicy="no-referrer"
                      className={`w-5 h-5 min-[380px]:w-6 min-[380px]:h-6 object-contain transition-transform duration-300 ${
                        isActive ? 'scale-110' : 'opacity-90'
                      }`}
                    />
                    <span className="text-[11.5px] min-[380px]:text-[12px] font-semibold tracking-[-0.01em]">
                      {tab.label}
                    </span>
                    {isActive && (
                      <motion.span
                        layoutId="qaaga-category-underline-mobile"
                        transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
                        className="absolute bottom-0 left-0 right-0 h-[2px] bg-slate-900 rounded-full"
                      />
                    )}
                  </button>
                );
              })}
            </nav>

            <div className="flex w-full min-w-0 items-center gap-0.5 rounded-full border border-[#DDDDDD] bg-white h-[46px] px-1 shadow-[0_2px_8px_rgba(0,0,0,0.06)]">
              <button
                type="button"
                onClick={() => handleOpenSearchModal('where')}
                aria-label="Choose destination"
                className="flex-[1.15] min-w-0 text-left rounded-full px-2 py-1.5 cursor-pointer hover:bg-slate-50 transition-colors"
              >
                <span className="block text-[12px] min-[390px]:text-[13px] font-bold text-slate-950 leading-tight">Where</span>
                <span className="block text-[9.5px] min-[390px]:text-[10px] text-[#717171] leading-tight truncate">Search destination</span>
              </button>

              <span className="w-px h-6 bg-[#DDDDDD] shrink-0" aria-hidden="true" />

              <button
                type="button"
                onClick={() => handleOpenSearchModal('when')}
                aria-label="Choose dates"
                className="flex-1 min-w-0 text-left rounded-full px-2 py-1.5 cursor-pointer hover:bg-slate-50 transition-colors"
              >
                <span className="block text-[12px] min-[390px]:text-[13px] font-bold text-slate-950 leading-tight">When</span>
                <span className="block text-[9.5px] min-[390px]:text-[10px] text-[#717171] leading-tight truncate">{selectedDates.display || 'Add dates'}</span>
              </button>

              <span className="w-px h-6 bg-[#DDDDDD] shrink-0" aria-hidden="true" />

              <button
                type="button"
                onClick={() => handleOpenSearchModal('who')}
                aria-label="Choose guests"
                className="flex-1 min-w-0 text-left rounded-full px-2 py-1.5 cursor-pointer hover:bg-slate-50 transition-colors"
              >
                <span className="block text-[12px] min-[390px]:text-[13px] font-bold text-slate-950 leading-tight">Who</span>
                <span className="block text-[9.5px] min-[390px]:text-[10px] text-[#717171] leading-tight truncate">{guestSummaryText || 'Add guests'}</span>
              </button>

              <button
                type="button"
                aria-label="Search"
                onClick={handleExecuteSearch}
                className="search-button inline-flex w-9 h-9 shrink-0 items-center justify-center rounded-full text-white active:scale-95 transition-transform"
              >
                <Search size={16} strokeWidth={2.5} aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* DESKTOP ONLY (hidden md:flex): Centered 3-Segment Search Pill + Adjacent '+' Button */}
          <div data-testid="desktop-search-row" className="hidden md:grid items-center mx-auto" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 44px", gridTemplateRows: "52px", alignItems: "center", justifyContent: "center", width: "min(100%, 860px)", maxWidth: "860px", minWidth: 0, marginLeft: "auto", marginRight: "auto", columnGap: "10px", rowGap: 0 }}>
            <div
              className="min-w-0 h-[52px] min-h-[52px] rounded-full bg-white border border-[#DDDDDD] shadow-[0_2px_8px_rgba(0,0,0,0.08)] grid grid-cols-[minmax(0,2fr)_1px_minmax(0,1fr)_1px_minmax(0,2fr)] items-center gap-0 px-1 py-0" style={{ gridColumn: "1", gridRow: "1", minWidth: 0, width: "100%", maxWidth: "none", height: "52px" }}
            >
            {/* Segment 1: Where */}
            <div
              onClick={() => handleOpenSearchModal('where')}
              data-testid="search-where-segment"
              className={`flex-1 min-w-0 py-1.5 sm:py-2 px-3 sm:px-4 rounded-full flex items-center justify-between gap-1 cursor-pointer transition-all ${
                activePopover === 'where'
                  ? 'bg-white shadow-[0_4px_16px_rgba(0,0,0,0.12)] border border-slate-200/90'
                  : 'hover:bg-slate-100/60'
              }`}
            >
              <div className="min-w-0 flex-1">
                <label
                  htmlFor="qaaga-where-input"
                  className={`block font-bold text-slate-950 leading-tight cursor-pointer transition-all ${
                    shouldCollapse ? 'text-[11px]' : 'text-[14px]'
                  }`}
                >
                  Where
                </label>
                <input
                  ref={whereInputRef}
                  id="qaaga-where-input"
                  type="text"
                  value={whereQuery}
                  onFocus={() => {
                    if (typeof window !== 'undefined' && window.innerWidth >= 768) {
                      onSetActivePopover('where');
                    }
                  }}
                  onChange={(e) => onWhereChange(e.target.value)}                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleExecuteSearch();
                    }
                  }}
                  placeholder="Where are you going?"
                  className={`w-full bg-transparent text-slate-800 placeholder:text-slate-400 focus:outline-none truncate transition-all ${
                    shouldCollapse
                      ? 'text-[12px] sm:text-[13px] mt-0'
                      : 'text-[12.5px] sm:text-[14px] mt-0.5'
                  }`}
                />
              </div>
              {whereQuery && (
                <button
                  type="button"
                  aria-label="Clear destination"
                  onClick={(e) => {
                    e.stopPropagation();
                    onWhereChange('');
                  }}
                  className="w-5 h-5 rounded-full bg-slate-200 hover:bg-slate-300 text-slate-700 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                >
                  <X size={11} />
                </button>
              )}
            </div>

            {/* Crisp Divider 1: Fades out when adjacent segment is active */}
            <div
              className={`w-px bg-[#DDDDDD] shrink-0 transition-opacity ${
                activePopover === 'where' || activePopover === 'when' ? 'opacity-0' : 'opacity-100'
              } ${shouldCollapse ? 'h-4 sm:h-5' : 'h-6 sm:h-7'}`}
              aria-hidden="true"
            />

            {/* Segment 2: When */}
            <button
              type="button"
              onClick={() => handleOpenSearchModal('when')}
              data-testid="search-when-segment"
              className={`w-full min-w-0 text-left py-1.5 sm:py-2 px-3 sm:px-4 rounded-full transition-all cursor-pointer ${
                activePopover === 'when'
                  ? 'bg-white shadow-[0_4px_16px_rgba(0,0,0,0.12)] border border-slate-200/90'
                  : 'hover:bg-slate-100/60'
              }`}
            >
              <span
                className={`block font-bold text-slate-950 leading-tight transition-all ${
                  shouldCollapse ? 'text-[11px]' : 'text-[12px]'
                }`}
              >
                When
              </span>
              <span
                className={`block leading-tight truncate transition-all ${
                  shouldCollapse
                    ? 'text-[12px] sm:text-[13px] mt-0'
                    : 'text-[12.5px] sm:text-[14px] mt-0.5'
                } ${
                  selectedDates.display ? 'text-slate-900 font-medium' : 'text-slate-400'
                }`}
              >
                {selectedDates.display || 'Add dates'}
              </span>
            </button>

            {/* Crisp Divider 2: Fades out when adjacent segment is active */}
            <div
              className={`w-px bg-[#DDDDDD] shrink-0 transition-opacity ${
                activePopover === 'when' || activePopover === 'who' ? 'opacity-0' : 'opacity-100'
              } ${shouldCollapse ? 'h-4 sm:h-5' : 'h-6 sm:h-7'}`}
              aria-hidden="true"
            />

            {/* White active capsule containing Who + Search, as in the reference */}
            <div className="flex w-full min-w-0 items-center rounded-full bg-white p-0 shadow-none" style={{ gridColumn: "5", display: "flex", alignItems: "center", minWidth: 0, width: "100%", overflow: "visible" }}>
              {/* Segment 3: Who */}
              <button
                type="button"
                onClick={() => handleOpenSearchModal('who')}
                data-testid="search-who-segment"
                className={`flex-1 min-w-0 text-left py-1.5 sm:py-2 px-3 sm:px-4 rounded-full transition-all cursor-pointer ${
                  activePopover === 'who' ? 'bg-white' : 'hover:bg-slate-50'
                }`}
              >
                <span className={`block font-bold text-slate-950 leading-tight transition-all ${
                  shouldCollapse ? 'text-[11px]' : 'text-[12px]'
                }`}>Who</span>
                <span className={`block leading-tight truncate tabular-nums transition-all ${
                  shouldCollapse ? 'text-[12px]' : 'text-[12.5px] sm:text-[13px]'
                } ${guestSummaryText ? 'text-slate-900 font-medium' : 'text-[#717171]'}`}>
                  {guestSummaryText || 'Add guests'}
                </span>
              </button>

              {/* Pink Search capsule inside the white active area */}
              <button
                type="button"
                aria-label="Search"
                onClick={handleExecuteSearch}
                className="search-button inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full border-0 p-0 text-white cursor-pointer select-none opacity-100 visible transition-all duration-200 ease-out hover:brightness-95 hover:scale-[1.03] active:scale-[0.97]" style={{ display: "inline-flex", flex: "0 0 48px", width: "48px", minWidth: "48px", maxWidth: "48px", height: "48px", backgroundColor: "#FF385C", color: "#FFFFFF", borderRadius: "9999px", opacity: 1, visibility: "visible", position: "relative", zIndex: 2 }}
              >
                <Search size={20} className="shrink-0 text-white" strokeWidth={2.5} aria-hidden="true" />
              </button>
            </div>

            {/* Desktop '+' action — aligned beside the full search capsule */}
            <button
              type="button"
              data-testid="desktop-create-listing"
              aria-label="Create new listing"
              title="Create new listing"
              onClick={onOpenHostModal}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center justify-self-end rounded-full border border-[#DDDDDD] bg-white text-[#FF385C] shadow-none transition-[transform,border-color,box-shadow] duration-200 ease-out hover:border-[#B0B0B0] hover:shadow-[0_2px_8px_rgba(0,0,0,0.10)] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF385C] focus-visible:ring-offset-2" style={{ gridColumn: "2", gridRow: "1", justifySelf: "end", width: "44px", minWidth: "44px", height: "44px", position: "relative" }}
            >
              <Plus size={20} strokeWidth={2.6} aria-hidden="true" />
            </button>
          </div>

        </div>

          {/* POPOVER 1: WHERE */}
          <AnimatePresence>
            {activePopover === 'where' && (
              <motion.div
                key="popover-where"
                initial={{ opacity: 0, y: 12, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.98 }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                className={`hidden md:block absolute left-0 right-0 mx-auto md:left-0 md:translate-x-0 md:mx-0 w-full max-w-[554px] bg-white rounded-[32px] shadow-[0_12px_40px_rgba(0,0,0,0.16)] border border-[#EBEBEB] p-6 z-40 text-left ${
                  shouldCollapse ? 'top-[50px] sm:top-[56px]' : 'top-[66px] sm:top-[74px]'
                }`}
              >
                <SearchLocationPanel
                  whereQuery={whereQuery}
                  onSelectLocation={(chosen) => {
                    onWhereChange(chosen);
                    onSetActivePopover('when');
                  }}
                  onClear={() => onWhereChange('')}
                  onClose={() => onSetActivePopover(null)}
                />
              </motion.div>
            )}
          </AnimatePresence>

          {/* POPOVER 2: WHEN (Two-month calendar on Desktop) */}
          <AnimatePresence>
            {activePopover === 'when' && (
              <motion.div
                key="popover-when"
                initial={{ opacity: 0, y: 12, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.98 }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                className={`hidden md:block absolute left-0 right-0 mx-auto md:left-1/2 md:-translate-x-1/2 md:mx-0 w-full max-w-[1110px] bg-white rounded-[32px] shadow-[0_12px_40px_rgba(0,0,0,0.16)] border border-[#EBEBEB] p-7 z-40 text-left ${
                  shouldCollapse ? 'top-[50px] sm:top-[56px]' : 'top-[66px] sm:top-[74px]'
                }`}
              >
                <SearchCalendar
                  checkInDate={checkInIso || null}
                  checkOutDate={checkOutIso || null}
                  onSelectRange={(start, end, display, nights) => {
                    if (onSelectDateRange) {
                      onSelectDateRange(start, end, display, nights);
                    } else {
                      onSelectDates({
                        id: `range-${start}-${end}`,
                        label: display,
                        display: display,
                        nights: nights,
                        tag: `${display} · ${nights} night${nights > 1 ? 's' : ''}`,
                      });
                    }
                  }}
                  onClear={() => {
                    if (onClearDates) {
                      onClearDates();
                    } else {
                      onSelectDates(DATE_OPTIONS[0]);
                    }
                  }}
                  onClose={() => onSetActivePopover(null)}
                  onNext={() => onSetActivePopover('who')}
                  isMobileSheet={false}
                />
              </motion.div>
            )}
          </AnimatePresence>

          {/* POPOVER 3: WHO */}
          <AnimatePresence>
            {activePopover === 'who' && (
              <motion.div
                key="popover-who"
                initial={{ opacity: 0, y: 12, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.98 }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                className={`hidden md:block absolute left-0 right-0 mx-auto md:left-auto md:mx-0 md:right-0 w-full max-w-[552px] bg-white rounded-[32px] shadow-[0_12px_40px_rgba(0,0,0,0.16)] border border-[#EBEBEB] p-7 z-40 text-left ${
                  shouldCollapse ? 'top-[50px] sm:top-[56px]' : 'top-[66px] sm:top-[74px]'
                }`}
              >
                <SearchGuestSelector
                  adults={adults}
                  childrenCount={childrenCount}
                  infants={infants}
                  pets={pets}
                  onChangeGuestCount={onChangeGuestCount}
                  onClear={onClearGuests}
                  onApply={() => onSetActivePopover(null)}
                />
              </motion.div>
            )}
          </AnimatePresence>
          </div>
        )}
      </div>

      {/* Mobile Dedicated Search Bottom Sheet / Modal */}
      <MobileSearchModal
        isOpen={isMobileModalOpen}
        onClose={() => setIsMobileModalOpen(false)}
        whereQuery={whereQuery}
        onSelectLocation={(chosen) => onWhereChange(chosen)}
        onClearLocation={() => onWhereChange('')}
        checkInDate={checkInIso || null}
        checkOutDate={checkOutIso || null}
        onSelectDateRange={(start, end, display, nights) => {
          if (onSelectDateRange) {
            onSelectDateRange(start, end, display, nights);
          } else {
            onSelectDates({
              id: `range-${start}-${end}`,
              label: display,
              display: display,
              nights: nights,
              tag: `${display} · ${nights} night${nights > 1 ? 's' : ''}`,
            });
          }
        }}
        onClearDates={() => {
          if (onClearDates) {
            onClearDates();
          } else {
            onSelectDates(DATE_OPTIONS[0]);
          }
        }}
        selectedDatesDisplay={selectedDates.display}
        adults={adults}
        childrenCount={childrenCount}
        infants={infants}
        pets={pets}
        onChangeGuestCount={onChangeGuestCount}
        onClearGuests={onClearGuests}
        guestSummaryText={guestSummaryText}
        onExecuteSearch={handleExecuteSearch}
        matchingCount={matchingCount}
        initialTab={mobileInitialTab}
      />
    </div>
  );
});

HeaderSearch.displayName = 'HeaderSearch';