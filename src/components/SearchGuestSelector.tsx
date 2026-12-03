'use client';

import React from 'react';
import { Minus, Plus } from 'lucide-react';

interface Props {
  adults: number;
  childrenCount: number;
  infants: number;
  pets: number;
  onChangeGuestCount: (type: 'adults' | 'children' | 'infants' | 'pets', val: number) => void;
  onClear: () => void;
  onApply: () => void;
}

export const SearchGuestSelector: React.FC<Props> = ({ adults, childrenCount, infants, pets, onChangeGuestCount, onClear, onApply }) => {
  const rows = [
    { key: 'adults' as const, title: 'Adults', subtitle: 'Ages 13 or above', value: adults, min: 1, max: 16 },
    { key: 'children' as const, title: 'Children', subtitle: 'Ages 2–12', value: childrenCount, min: 0, max: 10 },
    { key: 'infants' as const, title: 'Infants', subtitle: 'Under 2', value: infants, min: 0, max: 5 },
    { key: 'pets' as const, title: 'Pets', subtitle: 'Bringing a service animal?', value: pets, min: 0, max: 5 },
  ];

  const hasCustom = adults > 1 || childrenCount > 0 || infants > 0 || pets > 0;

  return (
    <section className="w-full px-1 text-left" aria-label="Choose guests">
      <div className="divide-y divide-[#EBEBEB]">
        {rows.map((row) => (
          <div key={row.key} className="flex min-h-[84px] sm:min-h-[96px] items-center justify-between gap-5 py-3.5 first:pt-1 last:pb-1">
            <div className="min-w-0">
              <h3 className="text-[16px] sm:text-[18px] font-semibold leading-6 tracking-[-0.015em] text-[#222222]">{row.title}</h3>
              <p className="mt-0.5 text-[14px] sm:text-[15px] leading-5 text-[#717171]">{row.subtitle}</p>
            </div>
            <div className="flex shrink-0 items-center gap-3.5">
              <button
                type="button"
                aria-label={`Decrease ${row.title}`}
                disabled={row.value <= row.min}
                onClick={() => onChangeGuestCount(row.key, Math.max(row.min, row.value - 1))}
                className="flex h-[38px] w-[38px] items-center justify-center rounded-full border border-slate-200 bg-[#F7F7F7] text-[#717171] transition hover:bg-[#EBEBEB] cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
              ><Minus size={16} strokeWidth={1.8} /></button>
              <span className="w-5 text-center text-[16px] font-medium tabular-nums text-[#222222]" aria-live="polite">{row.value}</span>
              <button
                type="button"
                aria-label={`Increase ${row.title}`}
                disabled={row.value >= row.max}
                onClick={() => onChangeGuestCount(row.key, Math.min(row.max, row.value + 1))}
                className="flex h-[38px] w-[38px] items-center justify-center rounded-full border border-slate-200 bg-[#F7F7F7] text-[#222222] transition hover:bg-[#EBEBEB] cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
              ><Plus size={16} strokeWidth={2} /></button>
            </div>
          </div>
        ))}
      </div>
      {(hasCustom || typeof onApply === 'function') && (
        <div className="mt-3 pt-3 border-t border-[#EBEBEB] flex items-center justify-between gap-3">
          {hasCustom ? (
            <button
              type="button"
              onClick={onClear}
              className="text-xs font-semibold text-slate-600 underline underline-offset-2 hover:text-slate-900 cursor-pointer"
            >
              Clear guests
            </button>
          ) : (
            <span className="text-xs text-slate-400">1 adult minimum</span>
          )}
          <button
            type="button"
            onClick={onApply}
            className="hidden md:inline-flex px-4 py-1.5 rounded-full bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer transition-colors"
          >
            Done
          </button>
        </div>
      )}
    </section>
  );
};
