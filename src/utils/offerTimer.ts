export const DEFAULT_OFFER_START_AT = '2026-12-19T08:00';
export const DEFAULT_OFFER_END_AT = '2026-12-20T23:59';

const JORDAN_UTC_OFFSET = '+03:00';
const JORDAN_OFFSET_MS = 3 * 60 * 60 * 1000;
const DATETIME_LOCAL_RE =
  /^([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2})(?::([0-9]{2}))?$/;

const ARABIC_WEEKDAYS = [
  'الأحد',
  'الإثنين',
  'الثلاثاء',
  'الأربعاء',
  'الخميس',
  'الجمعة',
  'السبت',
] as const;

export type OfferPhase = 'unscheduled' | 'upcoming' | 'active' | 'ended';

export interface OfferCountdownSnapshot {
  phase: OfferPhase;
  remainingMs: number;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  startMs: number | null;
  endMs: number | null;
  isUrgent: boolean;
}

export function normalizeOfferDateTime(value?: string): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  const match = DATETIME_LOCAL_RE.exec(trimmed);
  if (!match) return '';
  const [, year, month, day, hour, minute] = match;
  const parsed = parseOfferDateTimeMs(`${year}-${month}-${day}T${hour}:${minute}`);
  if (parsed === null) return '';
  return `${year}-${month}-${day}T${hour}:${minute}`;
}

export function parseOfferDateTimeMs(value?: string): number | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  const match = DATETIME_LOCAL_RE.exec(trimmed);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] ? Number(match[6]) : 0;

  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  if (hour > 23 || minute > 59 || second > 59) return null;

  // Reject overflowing dates such as Feb 30
  const checkUtc = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (
    checkUtc.getUTCFullYear() !== year ||
    checkUtc.getUTCMonth() !== month - 1 ||
    checkUtc.getUTCDate() !== day
  ) {
    return null;
  }

  const iso = `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${String(second).padStart(2, '0')}${JORDAN_UTC_OFFSET}`;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

export function getOfferCountdownSnapshot(
  startAt?: string,
  endAt?: string,
  nowMs: number = Date.now()
): OfferCountdownSnapshot {
  const startMs = parseOfferDateTimeMs(startAt);
  const endMs = parseOfferDateTimeMs(endAt);

  if (startMs === null && endMs === null) {
    return {
      phase: 'unscheduled',
      remainingMs: 0,
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
      startMs: null,
      endMs: null,
      isUrgent: false,
    };
  }

  if (startMs !== null && endMs !== null && endMs <= startMs) {
    return {
      phase: 'unscheduled',
      remainingMs: 0,
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
      startMs,
      endMs,
      isUrgent: false,
    };
  }

  let phase: OfferPhase = 'unscheduled';
  let remainingMs = 0;

  if (startMs !== null && nowMs < startMs) {
    phase = 'upcoming';
    remainingMs = startMs - nowMs;
  } else if (endMs !== null && nowMs < endMs) {
    phase = 'active';
    remainingMs = endMs - nowMs;
  } else if (endMs !== null && nowMs >= endMs) {
    phase = 'ended';
    remainingMs = 0;
  } else {
    // Only start time was set and it has already passed
    phase = 'active';
    remainingMs = 0;
  }

  const totalSeconds = Math.max(0, Math.floor(remainingMs / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const isUrgent = phase === 'active' && remainingMs > 0 && remainingMs <= 3 * 3600 * 1000;

  return {
    phase,
    remainingMs,
    days,
    hours,
    minutes,
    seconds,
    startMs,
    endMs,
    isUrgent,
  };
}

export function padTimerUnit(value: number): string {
  return String(Math.max(0, Math.floor(value))).padStart(2, '0');
}

function formatArabicDateTimePart(value: string): string | null {
  const normalized = normalizeOfferDateTime(value);
  if (!normalized) return null;
  const match = DATETIME_LOCAL_RE.exec(normalized);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour24 = Number(match[4]);
  const minute = Number(match[5]);

  const weekdayIndex = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  const weekday = ARABIC_WEEKDAYS[weekdayIndex] ?? '';
  const period = hour24 >= 12 ? 'م' : 'ص';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const timeText = `${hour12}:${String(minute).padStart(2, '0')} ${period}`;

  return `${day}/${month} يوم ${weekday} (${timeText})`;
}

export function formatOfferWindowArabic(startAt?: string, endAt?: string): string {
  const normStart = normalizeOfferDateTime(startAt);
  const normEnd = normalizeOfferDateTime(endAt);

  if (normStart === DEFAULT_OFFER_START_AT && normEnd === DEFAULT_OFFER_END_AT) {
    return 'من 19/12 يوم السبت إلى 20/12 مساء يوم الأحد';
  }

  const startPart = normStart ? formatArabicDateTimePart(normStart) : null;
  const endPart = normEnd ? formatArabicDateTimePart(normEnd) : null;

  if (startPart && endPart) {
    return `من ${startPart} إلى ${endPart}`;
  }
  if (endPart) {
    return `مستمر حتى ${endPart}`;
  }
  if (startPart) {
    return `يبدأ في ${startPart}`;
  }
  return '';
}

export function shiftOfferDateTimeByHours(value: string, hoursDelta: number): string {
  const baseMs = parseOfferDateTimeMs(value) ?? Date.now();
  const shiftedMs = baseMs + hoursDelta * 3600 * 1000;
  // Convert epoch ms back into Jordan local date-time (UTC+3)
  const jordanDate = new Date(shiftedMs + JORDAN_OFFSET_MS);
  const y = jordanDate.getUTCFullYear();
  const m = String(jordanDate.getUTCMonth() + 1).padStart(2, '0');
  const d = String(jordanDate.getUTCDate()).padStart(2, '0');
  const hh = String(jordanDate.getUTCHours()).padStart(2, '0');
  const mm = String(jordanDate.getUTCMinutes()).padStart(2, '0');
  return `${y}-${m}-${d}T${hh}:${mm}`;
}

export function getJordanEndOfDay(value?: string): string {
  const baseMs = parseOfferDateTimeMs(value) ?? Date.now();
  const jordanDate = new Date(baseMs + JORDAN_OFFSET_MS);
  const y = jordanDate.getUTCFullYear();
  const m = String(jordanDate.getUTCMonth() + 1).padStart(2, '0');
  const d = String(jordanDate.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}T23:59`;
}
