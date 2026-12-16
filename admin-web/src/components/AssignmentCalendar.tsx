/**
 * Month calendar of field visits: which agriculturist is going where, day by day.
 *
 * Shown on the Agriculturists page. Every day lists its agriculturists as
 * coloured name chips (each person keeps their own colour); click a day to
 * see the full list - barangay, farmer, report status - with a link to open
 * the report. One agriculturist can do several visits in a day as long as
 * they do not overlap, so a name can appear more than once in a day - each
 * chip then starts with its time.
 */

import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import { MonthCalendar } from './MonthCalendar';
import { useSchedule } from '../hooks/useSchedule';
import { holdsAgriculturist } from '../utils/visitSlots';
import * as agriculturistService from '../services/agriculturist.service';
import {
  formatDayLong,
  formatTime,
  gridRange,
  manilaToday,
  monthOf,
  type IsoDate,
  type YearMonth,
} from '../utils/dates';
import { STATUS_LABEL, type AgriculturistSummary, type ScheduleEntry } from '../types';

/** One chip colour per agriculturist (by id), so a person is easy to follow across days. */
const CHIP_COLORS = [
  'bg-leaf-100 text-leaf-800',
  'bg-sky-100 text-sky-800',
  'bg-amber-100 text-amber-800',
  'bg-purple-100 text-purple-800',
  'bg-rose-100 text-rose-800',
  'bg-teal-100 text-teal-800',
  'bg-orange-100 text-orange-800',
  'bg-indigo-100 text-indigo-800',
];

function chipColor(agriculturistId: number): string {
  return CHIP_COLORS[agriculturistId % CHIP_COLORS.length];
}

/** Chips shown inside a day cell before "+N more". */
const MAX_CHIPS = 3;

export function AssignmentCalendar() {
  const today = manilaToday();
  const [month, setMonth] = useState<YearMonth>(() => monthOf(today));
  const [selectedDate, setSelectedDate] = useState<IsoDate | null>(today);
  const [filterId, setFilterId] = useState<number | 'all'>('all');
  const [directory, setDirectory] = useState<AgriculturistSummary[]>([]);

  const range = useMemo(() => gridRange(month), [month]);
  const { entries, isLoading, error } = useSchedule(range.from, range.to);

  // The active directory fills the "who" filter, so it lists everyone
  // (including people with no visits this month), not just who is booked.
  useEffect(() => {
    agriculturistService
      .listAgriculturists({ status: 'active', pageSize: 100 })
      .then((result) => setDirectory(result.agriculturists))
      .catch(() => setDirectory([]));
  }, []);

  const visible = useMemo(
    () => (filterId === 'all' ? entries : entries.filter((entry) => entry.agriculturistId === filterId)),
    [entries, filterId]
  );

  const byDate = useMemo(() => {
    const map = new Map<IsoDate, ScheduleEntry[]>();
    for (const entry of visible) {
      const list = map.get(entry.assignedDate);
      if (list) list.push(entry);
      else map.set(entry.assignedDate, [entry]);
    }
    return map;
  }, [visible]);

  const monthPrefix = `${month.year}-${String(month.month).padStart(2, '0')}-`;
  const visitsThisMonth = visible.filter((entry) => entry.assignedDate.startsWith(monthPrefix)).length;

  const selectedEntries = selectedDate ? (byDate.get(selectedDate) ?? []) : [];

  function changeMonth(next: YearMonth) {
    setMonth(next);
    // The details panel only knows the days on the grid being shown.
    setSelectedDate(
      next.year === monthOf(today).year && next.month === monthOf(today).month ? today : null
    );
  }

  return (
    <div>
      {/* ---------- Filter + month total ---------- */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-gray-500">
          <span className="font-semibold text-gray-900">{visitsThisMonth}</span>{' '}
          {visitsThisMonth === 1 ? 'visit' : 'visits'} this month
          <span className="text-gray-400"> · visits of one agriculturist cannot overlap · faded visits are finished and free the time</span>
        </p>

        <select
          value={filterId}
          onChange={(e) => setFilterId(e.target.value === 'all' ? 'all' : Number(e.target.value))}
          aria-label="Show one agriculturist"
          className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm text-gray-700 focus:border-leaf-500 focus:outline-none"
        >
          <option value="all">All agriculturists</option>
          {directory.map((agriculturist) => (
            <option key={agriculturist.id} value={agriculturist.id}>
              {agriculturist.fullName}
            </option>
          ))}
        </select>
      </div>

      {error && (
        <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* ---------- Month grid ---------- */}
      <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white p-4">
        <div className="min-w-[44rem]">
          <MonthCalendar
            month={month}
            onMonthChange={changeMonth}
            size="roomy"
            headerExtra={
              isLoading ? (
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-leaf-200 border-t-leaf-600" />
              ) : null
            }
            renderDay={(day) => {
              const dayEntries = byDate.get(day.date) ?? [];
              const isSelected = day.date === selectedDate;
              const extra = dayEntries.length - MAX_CHIPS;

              return (
                <button
                  type="button"
                  onClick={() => setSelectedDate(day.date)}
                  aria-pressed={isSelected}
                  aria-label={`${formatDayLong(day.date)}: ${dayEntries.length} ${
                    dayEntries.length === 1 ? 'visit' : 'visits'
                  }`}
                  className={`block h-24 w-full overflow-hidden p-1.5 text-left align-top transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-leaf-500 ${
                    isSelected ? 'bg-leaf-50' : 'hover:bg-gray-50'
                  } ${day.inMonth ? '' : 'opacity-50'}`}
                >
                  <span
                    className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-xs ${
                      day.isToday
                        ? 'bg-leaf-600 font-semibold text-white'
                        : day.inMonth
                          ? 'font-medium text-gray-700'
                          : 'text-gray-400'
                    }`}
                  >
                    {day.day}
                  </span>
                  <span className="mt-0.5 block space-y-0.5">
                    {dayEntries.slice(0, MAX_CHIPS).map((entry) => (
                      <span
                        key={entry.reportId}
                        title={`${entry.agriculturistName}${entry.assignedTime ? ` · ${formatTime(entry.assignedTime)}` : ''}${
                          holdsAgriculturist(entry.status) ? '' : ' · finished'
                        }`}
                        className={`block truncate rounded px-1.5 py-px text-[11px] font-medium ${chipColor(entry.agriculturistId)} ${
                          holdsAgriculturist(entry.status) ? '' : 'opacity-50'
                        }`}
                      >
                        {holdsAgriculturist(entry.status) ? '' : '✓ '}
                        {entry.assignedTime ? `${formatTime(entry.assignedTime)} ` : ''}
                        {entry.agriculturistName}
                      </span>
                    ))}
                    {extra > 0 && (
                      <span className="block px-1 text-[11px] text-gray-500">+{extra} more</span>
                    )}
                  </span>
                </button>
              );
            }}
          />
        </div>
      </div>

      {/* ---------- Selected day ---------- */}
      <div className="mt-4 rounded-xl border border-gray-200 bg-white">
        {selectedDate ? (
          <>
            <div className="border-b border-gray-100 px-4 py-3">
              <h3 className="text-sm font-semibold text-gray-900">{formatDayLong(selectedDate)}</h3>
            </div>
            {selectedEntries.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-gray-400">
                {filterId === 'all' ? 'No field visits on this day.' : 'This agriculturist is free on this day.'}
              </p>
            ) : (
              <ul className="divide-y divide-gray-100">
                {selectedEntries.map((entry) => (
                  <li key={entry.reportId} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
                    <span className="w-[4.5rem] text-xs font-semibold text-gray-600">
                      {entry.assignedTime ? formatTime(entry.assignedTime) : <span className="font-normal text-gray-400">No set time</span>}
                    </span>
                    <span
                      className={`rounded px-2 py-0.5 text-xs font-medium ${chipColor(entry.agriculturistId)}`}
                    >
                      {entry.agriculturistName}
                    </span>
                    <span className="text-sm text-gray-700">
                      {entry.barangay ?? 'Barangay not set'} · {entry.farmerName}
                    </span>
                    <span className="text-xs text-gray-400">{STATUS_LABEL[entry.status]}</span>
                    <Link
                      to={`/reports?open=${entry.reportId}`}
                      className="ml-auto text-xs font-medium text-leaf-700 underline underline-offset-2 hover:text-leaf-800"
                    >
                      Open report
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : (
          <p className="px-4 py-6 text-center text-sm text-gray-400">
            Select a day to see who is going where.
          </p>
        )}
      </div>
    </div>
  );
}
