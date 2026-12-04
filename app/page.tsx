"use client";

import {
  ALL_PROJECTS_LABEL,
  DEFAULT_PROJECT_ACCENT,
  DEFAULT_PROJECT_NAMES,
  PRIVATE_PROJECT_NAME,
} from "@/lib/gyokan/constants";
import type { ProjectDeleteMode } from "@/lib/gyokan/repository";
import {
  memoDraftId,
  readDraft,
  clearDraft,
  resolveTaskDraft,
  type CaseDraftFields,
  type MemoDraftFields,
  type TaskDraftFields,
} from "@/lib/gyokan/drafts";
import { useAutosaveForm } from "@/lib/gyokan/use-autosave-form";
import { useImeEnterGuard } from "@/lib/gyokan/ime-enter";
import { newUuid } from "@/lib/gyokan/mappers";
import {
  parseCaseCreatedAt,
  sortCasesByProjectOrder,
  sortCaseDetailTasks,
} from "@/lib/gyokan/case-order";
import {
  caseSelectLabel,
  taskBelongsToPrivateProject,
  isWorkTaskInView,
} from "@/lib/gyokan/task-case";
import {
  normalizeTaskISODate,
  rememberTaskCompletedAt,
  resolveTaskCompletedAt,
} from "@/lib/gyokan/task-completed-at";
import { useGyokanData } from "@/lib/gyokan/use-gyokan-data";
import { useHousehold } from "@/lib/gyokan/use-household";
import { createClient, resetBrowserClient } from "@/lib/supabase/client";
import {
  ACCOUNT_DELETED_PARAM,
  DELETE_CONFIRM_WORD,
  clearAppDeviceData,
  deleteMyAccount,
  isDeleteConfirmed,
} from "@/lib/gyokan/account-deletion";
import { PASSWORD_MIN_LENGTH, changePassword, loginMethodLabel, loginMethodsOf } from "@/lib/gyokan/account";
import {
  buildExport,
  saveExportFile,
  type ExportAccount,
  type ExportDeviceSettings,
  type ExportResult,
} from "@/lib/gyokan/export-data";
import { APP_VERSION, BUILD_COMMIT_SHORT, formatBuildTime } from "@/lib/gyokan/build-info";
import { CONTACT_EMAIL, PRIVACY_PATH, TERMS_PATH } from "@/lib/gyokan/site-info";
import {
  DISPLAY_NAME_MAX,
  INVITE_STATUS_LABELS,
  REMOVE_MEMBER_ERROR_MESSAGES,
  memberLabel,
  readPendingInvite,
  type HouseholdInvite,
  type HouseholdInviteStatus,
  type HouseholdMember,
} from "@/lib/gyokan/household";
import type { RemoveMemberResult } from "@/lib/gyokan/use-household";
import {
  DEFAULT_MODE_PREFERENCES,
  isModeShown,
  startupMode,
} from "@/lib/gyokan/mode-preferences";
import type { AppModeKey, ModePreferences } from "@/lib/gyokan/types";
import { hasDiaryContent } from "@/lib/gyokan/journal-entry";
import { shiftISOMonth } from "@/lib/gyokan/iso-date";
import { getJapaneseCalendarDay } from "@/lib/gyokan/japanese-calendar-days";
import { getRokuyou } from "@/lib/gyokan/rokuyou";
import { CalendarOverflowBadge } from "@/components/calendar-overflow-badge";
import { useGyokanTheme, GyokanThemeProvider } from "@/components/gyokan-theme-provider";
import { ThemePickerModal } from "@/components/theme-picker";
import { ThemeDecorationLayer } from "@/components/theme-decoration-layer";
import { StoryMessageOverlay } from "@/components/story-message-overlay";
import { ThemedTaskCheckbox } from "@/components/themed-task-checkbox";
import { PrivateModeSection } from "@/components/private/PrivateModeSection";
import {
  DisplaySettingsProvider,
  useDisplaySettings,
} from "@/components/display-settings-provider";
import { isGyokanPaidMember } from "@/lib/gyokan/membership";
import {
  appTitleMark,
  DEFAULT_APP_TITLE,
  readAppTitle,
  writeAppTitle,
} from "@/lib/gyokan/app-title";
import {
  DEFAULT_CASE_LABEL,
  DEFAULT_DISPLAY_SETTINGS,
  DEFAULT_PROJECT_LABEL,
  MAX_HOME_CASE_COLUMNS,
  MIN_HOME_CASE_COLUMNS,
  readDisplaySettings,
  writeDisplaySettings,
} from "@/lib/gyokan/display-settings";
import { EVENT_COLOR_PALETTE } from "@/lib/gyokan/event-colors";
import { usePushNotifications, type PushStatus } from "@/lib/push/client";
import { insertIntoVisible, moveWithinVisible, reorderWithinVisible } from "@/lib/gyokan/reorder";
import {
  layoutWeekBands,
  type BandInput,
  type WeekBand,
  type WeekBandLayout,
} from "@/lib/gyokan/calendar-bands";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  DndContext,
  closestCorners,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type ClientRect,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  rectSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  createContext,
  Fragment,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
  type RefObject,
} from "react";

/* ─── Types ─── */

type Task = {
  id: string;
  title: string;
  time: string;
  date: string;
  dateEnd?: string;
  done: boolean;
  completedAt?: string | null;
  project: string;
  caseId?: string;
  starred?: boolean;
  sortOrder: number;
  memo?: string;
  color?: "red" | "yellow";
};

type CaseItem = {
  id: string;
  title: string;
  project: string;
  status: string;
  statusTone: "blue" | "amber" | "emerald" | "violet";
  deadline: string;
  progress: number;
  goal: string;
  subtasksDone: number;
  subtasksTotal: number;
  comments: number;
  done: boolean;
  createdAt: string;
  completedAt: string | null;
  sortOrder: number;
};

type ProjectMemo = {
  id: string;
  project: string;
  date: string;
  body: string;
};

type DailyMemo = {
  id: string;
  date: string;
  body: string;
  createdAt: string;
};

type DailyDiary = {
  id: string;
  date: string;
  body: string;
  createdAt: string;
};

type SidebarProject = {
  id: string;
  name: string;
};

type MobileTab = "home" | "projects" | "memo" | "diary" | "more";

/* ─── Constants ─── */

function isoDate(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function todayISO() {
  return isoDate(new Date());
}

function tomorrowISO() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return isoDate(d);
}

function shiftISODate(iso: string, delta: number) {
  const d = new Date(iso + "T12:00:00");
  d.setDate(d.getDate() + delta);
  return isoDate(d);
}

function formatDateJa(iso: string) {
  const d = new Date(iso + "T12:00:00");
  return new Intl.DateTimeFormat("ja-JP", {
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "short",
  }).format(d);
}

function taskSectionLabel(viewDate: string) {
  if (viewDate === todayISO()) return "今日のタスク";
  return `${formatMonthDay(viewDate)}のタスク`;
}

const PROJECT_OPTIONS_FALLBACK = [...DEFAULT_PROJECT_NAMES];
const TONE = {
  blue: { badge: "bg-blue-50 text-blue-600", bar: "bg-blue-500" },
  amber: { badge: "bg-amber-50 text-amber-600", bar: "bg-amber-400" },
  emerald: { badge: "bg-emerald-50 text-emerald-600", bar: "bg-emerald-500" },
  violet: { badge: "bg-violet-50 text-violet-600", bar: "bg-violet-500" },
} as const;

type ProjectColorStyle = {
  accent: string;
  bg: string;
  text: string;
};

function hexToRgb(hex: string): [number, number, number] | null {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  if (!m) return null;
  return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
        break;
      case g:
        h = ((b - r) / d + 2) / 6;
        break;
      default:
        h = ((r - g) / d + 4) / 6;
    }
  }
  return [Math.round(h * 360), Math.round(s * 100), Math.round(l * 100)];
}

function hexToHsl(hex: string): [number, number, number] {
  const rgb = hexToRgb(hex);
  if (!rgb) return [217, 91, 59];
  return rgbToHsl(...rgb);
}

function hslToHex(h: number, s: number, l: number) {
  const sat = s / 100;
  const light = l / 100;
  const c = (1 - Math.abs(2 * light - 1)) * sat;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = light - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) {
    r = c; g = x;
  } else if (h < 120) {
    r = x; g = c;
  } else if (h < 180) {
    g = c; b = x;
  } else if (h < 240) {
    g = x; b = c;
  } else if (h < 300) {
    r = x; b = c;
  } else {
    r = c; b = x;
  }
  const toHex = (v: number) =>
    Math.round((v + m) * 255).toString(16).padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

function isValidAccentHex(value: string) {
  return /^#[0-9a-fA-F]{6}$/.test(value);
}

function projectColorFromAccent(accent: string): ProjectColorStyle {
  const normalized = isValidAccentHex(accent) ? accent.toUpperCase() : DEFAULT_PROJECT_ACCENT;
  const [h, s, l] = hexToHsl(normalized);
  return {
    accent: normalized,
    bg: hslToHex(h, Math.min(s, 38), 93),
    text: hslToHex(h, Math.max(s, 45), Math.max(l - 18, 22)),
  };
}

function getProjectColor(accentHex: string | undefined): ProjectColorStyle {
  if (accentHex && isValidAccentHex(accentHex)) {
    return projectColorFromAccent(accentHex);
  }
  return projectColorFromAccent(DEFAULT_PROJECT_ACCENT);
}

type ProjectColorsContextValue = {
  colors: Record<string, string>;
  setProjectColor: (project: string, accent: string) => void;
  projectOptions: string[];
  cases: CaseItem[];
  ongoingCases: CaseItem[];
  caseTitleById: Record<string, string>;
};

const ProjectColorsContext = createContext<ProjectColorsContextValue>({
  colors: {},
  setProjectColor: () => {},
  projectOptions: [...PROJECT_OPTIONS_FALLBACK],
  cases: [],
  ongoingCases: [],
  caseTitleById: {},
});

function useProjectColors() {
  return useContext(ProjectColorsContext);
}

/* ─── Helpers ─── */

function formatCaseDate(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}.${m}.${d}`;
}

function sortProjectCases(list: CaseItem[]) {
  return [...list].sort((a, b) => {
    if (a.done !== b.done) return a.done ? 1 : -1;
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return parseCaseCreatedAt(a.createdAt) - parseCaseCreatedAt(b.createdAt);
  });
}

type ProjectTimelineEntry =
  | { kind: "case"; caseItem: CaseItem; sortDate: number; done: boolean }
  | { kind: "memo"; memo: ProjectMemo; sortDate: number };

function buildProjectTimeline(
  project: string,
  cases: CaseItem[],
  memos: ProjectMemo[],
): ProjectTimelineEntry[] {
  const entries: ProjectTimelineEntry[] = [
    ...cases
      .filter((c) => c.project === project)
      .map((c) => ({
        kind: "case" as const,
        caseItem: c,
        sortDate: parseCaseCreatedAt(c.createdAt),
        done: c.done,
      })),
    ...memos
      .filter((m) => m.project === project)
      .map((m) => ({
        kind: "memo" as const,
        memo: m,
        sortDate: parseCaseCreatedAt(m.date),
      })),
  ];

  return entries.sort((a, b) => {
    const aDone = a.kind === "case" ? a.done : false;
    const bDone = b.kind === "case" ? b.done : false;
    if (aDone !== bDone) return aDone ? 1 : -1;
    return a.sortDate - b.sortDate;
  });
}

function formatCaseDateForInput(date: string) {
  return date.replace(/\./g, "-").replace(/\//g, "-");
}

function parseMemoDateInput(value: string) {
  if (!value) return formatCaseDate(new Date());
  const [y, m, d] = value.split("-");
  if (!y || !m || !d) return formatCaseDate(new Date());
  return `${y}.${m}.${d}`;
}

function formatCaseDeadlineForInput(deadline: string) {
  if (!deadline) return "";
  return deadline.replace(/\./g, "-").replace(/\//g, "-");
}

function parseCaseDeadlineInput(value: string) {
  if (!value) return "";
  const [y, m, d] = value.split("-");
  if (!y || !m || !d) return "";
  return `${y}/${m}/${d}`;
}

function normalizeTask(item: Task): Task {
  const date = item.date ?? todayISO();
  return {
    ...item,
    date,
    dateEnd: item.dateEnd && item.dateEnd !== date ? item.dateEnd : undefined,
    completedAt: item.completedAt ?? null,
    sortOrder: item.sortOrder ?? 0,
  };
}

function isRangeTask(task: Task) {
  return !!task.dateEnd && task.dateEnd !== task.date;
}

function getTaskCompletedDate(task: Task): string {
  return resolveTaskCompletedAt(task);
}

function isTaskDoneOnViewDate(task: Task, viewDate: string): boolean {
  if (!task.done) return false;
  const day = normalizeTaskISODate(viewDate);
  if (day === getTaskCompletedDate(task)) return true;
  // A single-day task completed on another day (e.g. after it went overdue)
  // still reads as done on its own deadline day. Range tasks only show as
  // done on the day they were completed.
  return !isRangeTask(task) && day === normalizeTaskISODate(task.date);
}

function isRangeTaskCompletedOn(task: Task, viewDate: string): boolean {
  return isRangeTask(task) && isTaskDoneOnViewDate(task, viewDate);
}

function isRangeTaskVisibleOnViewDate(task: Task, viewDate: string): boolean {
  if (!isRangeTask(task)) return false;
  const day = normalizeTaskISODate(viewDate);
  const start = normalizeTaskISODate(task.date);
  const end = normalizeTaskISODate(task.dateEnd);
  if (!day || !start || !end || day < start || day > end) return false;
  if (!task.done) return true;
  return day === getTaskCompletedDate(task);
}

function isActiveRangeTask(task: Task, viewDate: string) {
  return isRangeTaskVisibleOnViewDate(task, viewDate);
}

function isRangeTaskEndingOn(task: Task, viewDate: string) {
  return isRangeTask(task) && task.dateEnd === viewDate && isRangeTaskVisibleOnViewDate(task, viewDate);
}

function isOngoingRangeTask(task: Task, viewDate: string) {
  if (!isActiveRangeTask(task, viewDate)) return false;
  if (task.dateEnd === viewDate) return false;
  if (isRangeTaskCompletedOn(task, viewDate)) return false;
  return true;
}

function isTopSectionTask(task: Task, viewDate: string) {
  if (!isRangeTask(task) && task.date === viewDate) return true;
  // A completed single-day task also lists on the day it was actually completed.
  if (!isRangeTask(task) && task.done && getTaskCompletedDate(task) === viewDate) return true;
  if (isRangeTaskEndingOn(task, viewDate)) return true;
  if (isRangeTaskCompletedOn(task, viewDate) && task.dateEnd !== viewDate) return true;
  return false;
}

function formatMonthDay(iso: string) {
  const d = new Date(iso + "T12:00:00");
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

function formatTaskTimeLabel(date: string) {
  if (date === todayISO()) return "今日";
  if (date === tomorrowISO()) return "明日";
  return date.replace(/-/g, "/");
}

function formatRangeTaskDeadline(task: Task) {
  return `${formatMonthDay(task.dateEnd!)}までの期限`;
}

function formatTaskPeriod(task: Task) {
  if (isRangeTask(task)) {
    return formatRangeTaskDeadline(task);
  }
  if (task.date === todayISO()) return "今日";
  if (task.date === tomorrowISO()) return "明日";
  return formatMonthDay(task.date);
}

type CalendarCell = {
  day: number;
  inMonth: boolean;
};

function getCalendarGrid(year: number, month: number): CalendarCell[] {
  const first = new Date(year, month, 1);
  const last = new Date(year, month + 1, 0);
  const cells: CalendarCell[] = [];

  const prevLast = new Date(year, month, 0).getDate();
  for (let i = first.getDay() - 1; i >= 0; i--) {
    cells.push({ day: prevLast - i, inMonth: false });
  }
  for (let d = 1; d <= last.getDate(); d++) {
    cells.push({ day: d, inMonth: true });
  }
  let next = 1;
  while (cells.length % 7 !== 0) {
    cells.push({ day: next++, inMonth: false });
  }
  return cells;
}

function getGridCellIso(year: number, month: number, cellIndex: number) {
  const startDow = new Date(year, month, 1).getDay();
  const d = new Date(year, month, 1 - startDow + cellIndex);
  return isoDate(d);
}

function buildSingleDayTasksByDate(tasks: Task[]) {
  const map = new Map<string, Task[]>();
  for (const task of tasks) {
    if (isRangeTask(task)) {
      let day = task.date;
      while (day <= task.dateEnd!) {
        if (isRangeTaskVisibleOnViewDate(task, day)) {
          const list = map.get(day) ?? [];
          list.push(task);
          map.set(day, list);
        }
        day = shiftISODate(day, 1);
      }
      continue;
    }
    const list = map.get(task.date) ?? [];
    list.push(task);
    map.set(task.date, list);
  }
  return map;
}

/**
 * Single-day tasks for the mobile month calendar, keyed by the days they
 * show on: their own date, plus — once completed on a different day — the
 * day they were completed. Range tasks are drawn as bands instead.
 */
function buildCalendarSingleTasksByDate(tasks: Task[]) {
  const map = new Map<string, Task[]>();
  const add = (day: string, task: Task) => {
    const list = map.get(day) ?? [];
    list.push(task);
    map.set(day, list);
  };
  for (const task of tasks) {
    if (isRangeTask(task)) continue;
    add(task.date, task);
    if (task.done) {
      const completed = getTaskCompletedDate(task);
      if (completed && completed !== task.date) add(completed, task);
    }
  }
  return map;
}

// Range-task bands sit in lanes directly under the day number: the cell's
// 2px top padding + the 11px number line + a 2px gap, then one lane per
// CALENDAR_BAND_PITCH.
const CALENDAR_BAND_TOP = 15;
const CALENDAR_BAND_H = 11;
const CALENDAR_BAND_PITCH = 12;

/** A band takes its task's bar colour; uncoloured tasks fall back to the project colour like single-day chips. */
function calendarBandStyle(task: Task, projectAccent: string): CSSProperties {
  if (task.done) return { backgroundColor: "rgba(229, 231, 235, 0.9)", color: "rgb(156, 163, 175)" };
  if (task.color === "red") return { backgroundColor: "#F87171", color: "#FFFFFF" }; // red-400, the "バーの色" swatch
  if (task.color === "yellow") return { backgroundColor: "#FDE047", color: "#713F12" }; // yellow-300 / yellow-900
  return { backgroundColor: `${projectAccent}E6`, color: "#FFFFFF" };
}

const CALENDAR_CELL_ROW_H = 80;
const CALENDAR_TASK_PREVIEW_MAX = 5;

/** Display slots in a mobile day cell; a holiday/commemorative-day line takes one of them. */
function calendarDaySlots(dayInfo: ReturnType<typeof getJapaneseCalendarDay>) {
  return dayInfo ? CALENDAR_TASK_PREVIEW_MAX - 1 : CALENDAR_TASK_PREVIEW_MAX;
}

const CALENDAR_TASK_CHARS = 6;

function truncateCalendarTaskTitle(title: string, max = CALENDAR_TASK_CHARS) {
  const trimmed = title.trim();
  if (trimmed.length <= max) return trimmed;
  return trimmed.slice(0, max);
}

function buildMonthRange(centerISO: string, before = 6, after = 6) {
  const center = new Date(centerISO + "T12:00:00");
  const months: { year: number; month: number }[] = [];
  for (let i = -before; i <= after; i++) {
    const d = new Date(center.getFullYear(), center.getMonth() + i, 1);
    months.push({ year: d.getFullYear(), month: d.getMonth() });
  }
  return months;
}

function sortTasksByDateWithDoneLast(tasks: Task[], date: string) {
  const forDate = tasks.filter((t) => !isRangeTask(t) && t.date === date);
  const active = forDate.filter((t) => !t.done);
  const done = forDate.filter((t) => t.done);
  let activeIdx = 0;
  let doneIdx = 0;
  return tasks.map((t) => {
    if (isRangeTask(t) || t.date !== date) return t;
    if (activeIdx < active.length) return active[activeIdx++]!;
    return done[doneIdx++]!;
  });
}

function calendarDayNumberClass(
  dayOfWeek: number,
  inMonth: boolean,
  isSelected: boolean,
  isToday: boolean,
  dayInfo: ReturnType<typeof getJapaneseCalendarDay>,
) {
  if (isSelected) return "text-white";
  if (isToday && inMonth) return "text-blue-600";
  if (!inMonth) return "text-gray-300";
  if (dayInfo?.kind === "holiday") return "text-rose-600";
  if (dayOfWeek === 0) return "text-rose-500";
  if (dayOfWeek === 6) return "text-blue-500";
  return "text-gray-700";
}

function mobileCalendarDayNumberClass(
  dayOfWeek: number,
  inMonth: boolean,
  isSelected: boolean,
  isToday: boolean,
  dayInfo: ReturnType<typeof getJapaneseCalendarDay>,
) {
  if (!inMonth) return "text-gray-300";
  if (dayInfo?.kind === "holiday") return "text-rose-600";
  if (isSelected || isToday) return "text-gray-900";
  if (dayOfWeek === 0) return "text-rose-500";
  if (dayOfWeek === 6) return "text-blue-500";
  return "text-gray-800";
}

function calendarDayCellClass(
  dayOfWeek: number,
  inMonth: boolean,
  isSelected: boolean,
  isToday: boolean,
) {
  if (isSelected) return "bg-blue-500 text-white";
  if (isToday && inMonth) return "bg-blue-100 text-blue-600";
  if (!inMonth) return "text-gray-300";
  if (dayOfWeek === 0) return "text-rose-500 hover:bg-rose-50";
  if (dayOfWeek === 6) return "text-blue-500 hover:bg-blue-50";
  return "text-gray-700 hover:bg-gray-50";
}

function mobileCalendarDayCellClass(
  dayOfWeek: number,
  inMonth: boolean,
  isSelected: boolean,
  isToday: boolean,
) {
  if (isSelected && isToday) return "ring-2 ring-inset ring-gray-900 font-semibold text-gray-900";
  if (isSelected) return "ring-2 ring-inset ring-blue-300 font-semibold text-gray-900";
  if (isToday && inMonth) return "ring-2 ring-inset ring-gray-900 font-semibold text-gray-900";
  if (!inMonth) return "text-gray-300";
  if (dayOfWeek === 0) return "text-rose-500";
  if (dayOfWeek === 6) return "text-blue-500";
  return "text-gray-800";
}

function tagColor(project: string, colors: Record<string, string>) {
  return getProjectColor(colors[project]);
}

function truncateTagText(text: string, maxLen = 5) {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen)}...`;
}

function CaseNameTag({
  caseId,
  muted,
}: {
  caseId?: string;
  muted?: boolean;
}) {
  const { colors, caseTitleById, cases } = useProjectColors();
  if (!caseId) return null;
  const title = caseTitleById[caseId];
  if (!title) return null;
  const project = cases.find((c) => c.id === caseId)?.project ?? "";
  const color = tagColor(project, colors);
  return (
    <span
      className="shrink-0 rounded-md px-2 py-0.5 text-[10px] font-medium"
      style={
        muted
          ? { backgroundColor: "#f3f4f6", color: "#9ca3af" }
          : { backgroundColor: color.bg, color: color.text }
      }
    >
      {truncateTagText(title)}
    </span>
  );
}

function ProjectNameTag({ name, muted }: { name: string; muted?: boolean }) {
  const { colors } = useProjectColors();
  const color = tagColor(name, colors);
  return (
    <span
      className="shrink-0 rounded-md px-2 py-0.5 text-[10px] font-medium"
      style={
        muted
          ? { backgroundColor: "#f3f4f6", color: "#9ca3af" }
          : { backgroundColor: color.bg, color: color.text }
      }
      title={name}
    >
      {truncateTagText(name)}
    </span>
  );
}

function ProjectColorSwatch({
  accent,
  size = "md",
  selected = false,
  onClick,
}: {
  accent?: string;
  size?: "sm" | "md";
  selected?: boolean;
  onClick?: () => void;
}) {
  const color = getProjectColor(accent);
  const dim = size === "sm" ? "h-4 w-4" : "h-7 w-7";
  const Tag = onClick ? "button" : "span";
  return (
    <Tag
      type={onClick ? "button" : undefined}
      aria-label={onClick ? "プロジェクトカラー" : undefined}
      onClick={onClick}
      className={`${dim} shrink-0 rounded-full ${onClick ? "transition-transform hover:scale-110" : ""} ${
        selected ? "ring-2 ring-[var(--gyokan-accent2)] ring-offset-2" : ""
      }`}
      style={{ backgroundColor: color.accent }}
    />
  );
}

const COLOR_MAP_LIGHTNESS_MIN = 20;
const COLOR_MAP_LIGHTNESS_MAX = 85;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function ProjectColorPickerModal({
  open,
  onClose,
  project,
  accent,
  onSave,
}: {
  open: boolean;
  onClose: () => void;
  project: string;
  accent?: string;
  onSave: (accent: string) => void;
}) {
  const mapRef = useRef<HTMLDivElement>(null);
  const draggingMap = useRef(false);
  const [hue, setHue] = useState(217);
  const [sat, setSat] = useState(91);
  const [light, setLight] = useState(59);

  useEffect(() => {
    if (!open) return;
    const [h, s, l] = hexToHsl(accent ?? DEFAULT_PROJECT_ACCENT);
    setHue(h);
    setSat(s);
    setLight(l);
  }, [open, accent]);

  const previewAccent = hslToHex(hue, sat, light);
  const previewStyle = getProjectColor(previewAccent);
  const mapX = sat;
  const mapY =
    ((COLOR_MAP_LIGHTNESS_MAX - light) / (COLOR_MAP_LIGHTNESS_MAX - COLOR_MAP_LIGHTNESS_MIN)) * 100;

  const updateFromMap = useCallback((clientX: number, clientY: number) => {
    const el = mapRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = clamp((clientX - rect.left) / rect.width, 0, 1);
    const y = clamp((clientY - rect.top) / rect.height, 0, 1);
    setSat(Math.round(x * 100));
    setLight(
      Math.round(COLOR_MAP_LIGHTNESS_MAX - y * (COLOR_MAP_LIGHTNESS_MAX - COLOR_MAP_LIGHTNESS_MIN)),
    );
  }, []);

  const onMapPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    draggingMap.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateFromMap(e.clientX, e.clientY);
  };

  const onMapPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!draggingMap.current) return;
    updateFromMap(e.clientX, e.clientY);
  };

  const onMapPointerUp = () => {
    draggingMap.current = false;
  };

  return (
    <DetailOverlay open={open} onClose={onClose} title="プロジェクトカラー">
      <p className="mb-4 text-[13px] text-gray-500">{project}</p>

      <div
        ref={mapRef}
        className="relative mb-4 h-44 w-full cursor-crosshair touch-none overflow-hidden rounded-2xl ring-1 ring-black/[0.08]"
        style={{
          background: `linear-gradient(to bottom, transparent, #000), linear-gradient(to right, #fff, ${hslToHex(hue, 100, 50)})`,
        }}
        onPointerDown={onMapPointerDown}
        onPointerMove={onMapPointerMove}
        onPointerUp={onMapPointerUp}
        onPointerCancel={onMapPointerUp}
      >
        <div
          className="pointer-events-none absolute h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-md ring-1 ring-black/25"
          style={{ left: `${mapX}%`, top: `${mapY}%`, backgroundColor: previewAccent }}
        />
      </div>

      <div className="mb-5">
        <label className="mb-1.5 block text-[11px] font-medium text-gray-400">色相</label>
        <input
          type="range"
          min={0}
          max={360}
          value={hue}
          onChange={(e) => setHue(Number(e.target.value))}
          className="h-2 w-full cursor-pointer appearance-none rounded-full"
          style={{
            background:
              "linear-gradient(to right, #f00 0%, #ff0 17%, #0f0 33%, #0ff 50%, #00f 67%, #f0f 83%, #f00 100%)",
          }}
        />
      </div>

      <div className="mb-6">
        <label className="mb-1.5 block text-[11px] font-medium text-gray-400">明るさ</label>
        <input
          type="range"
          min={COLOR_MAP_LIGHTNESS_MIN}
          max={COLOR_MAP_LIGHTNESS_MAX}
          value={light}
          onChange={(e) => setLight(Number(e.target.value))}
          className="h-2 w-full cursor-pointer appearance-none rounded-full bg-gradient-to-r from-black via-current to-white"
          style={{ color: hslToHex(hue, sat, 50) }}
        />
      </div>

      <div className="mb-6 flex items-center gap-3 rounded-xl bg-gray-50/80 px-3 py-2.5">
        <ProjectColorSwatch accent={previewAccent} />
        <div className="min-w-0 flex-1">
          <p className="text-[12px] font-medium text-gray-700">プレビュー</p>
          <p className="truncate text-[11px] text-gray-400">{previewAccent}</p>
        </div>
        <span
          className="shrink-0 rounded-md px-2 py-0.5 text-[10px] font-medium"
          style={{ backgroundColor: previewStyle.bg, color: previewStyle.text }}
        >
          {truncateTagText(project, 8)}
        </span>
      </div>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={onClose}
          className="flex-1 rounded-xl border border-black/[0.08] py-2.5 text-[14px] font-medium text-gray-600 hover:bg-gray-50"
        >
          キャンセル
        </button>
        <button
          type="button"
          onClick={() => {
            onSave(previewAccent);
            onClose();
          }}
          className="flex-1 rounded-xl bg-[var(--gyokan-accent2)] py-2.5 text-[14px] font-medium text-white hover:bg-[var(--gyokan-accent)]"
        >
          保存
        </button>
      </div>
    </DetailOverlay>
  );
}

function ProjectColorHeaderLink({ project }: { project: string }) {
  const { colors, setProjectColor } = useProjectColors();
  const [colorPickerOpen, setColorPickerOpen] = useState(false);
  const projectAccent = colors[project];

  return (
    <>
      <button
        type="button"
        onClick={() => setColorPickerOpen(true)}
        className="inline-flex shrink-0 items-center gap-1 text-[12px] font-medium text-[var(--gyokan-accent2)] hover:text-[var(--gyokan-accent)] sm:text-[13px]"
      >
        <ProjectColorSwatch accent={projectAccent} size="sm" />
        プロジェクトカラーを選択
      </button>
      <ProjectColorPickerModal
        open={colorPickerOpen}
        onClose={() => setColorPickerOpen(false)}
        project={project}
        accent={projectAccent}
        onSave={(accent) => setProjectColor(project, accent)}
      />
    </>
  );
}

/* ─── Icons ─── */

function Icon({ name, className = "h-5 w-5" }: { name: string; className?: string }) {
  const p = {
    className,
    fill: "none" as const,
    viewBox: "0 0 24 24",
    stroke: "currentColor",
    strokeWidth: 1.5,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };

  const map: Record<string, ReactNode> = {
    chevronLeft: <svg {...p}><path d="M15 6l-6 6 6 6" /></svg>,
    chevronRight: <svg {...p}><path d="M9 6l6 6-6 6" /></svg>,
    folder: <svg {...p}><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>,
    folderOpen: <svg {...p}><path d="M5 19V7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v2H5zM3 11h18v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>,
    plus: <svg {...p}><path d="M12 5v14M5 12h14" /></svg>,
    home: <svg {...p}><path d="M3 10.5 12 3l9 7.5V21a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z" /></svg>,
    grip: <svg {...p} strokeWidth={2}><circle cx="9" cy="6" r="1" fill="currentColor" stroke="none" /><circle cx="15" cy="6" r="1" fill="currentColor" stroke="none" /><circle cx="9" cy="12" r="1" fill="currentColor" stroke="none" /><circle cx="15" cy="12" r="1" fill="currentColor" stroke="none" /><circle cx="9" cy="18" r="1" fill="currentColor" stroke="none" /><circle cx="15" cy="18" r="1" fill="currentColor" stroke="none" /></svg>,
    check: <svg {...p} strokeWidth={2.5}><path d="M5 12l4 4L19 6" /></svg>,
    memo: <svg {...p}><path d="M8 4h8a2 2 0 0 1 2 2v12l-4-3H8a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" /><path d="M12 11h4M12 15h4M8 11h.01M8 15h.01" /></svg>,
    diary: <svg {...p}><path d="M6 4h9l3 3v13a1 1 0 0 1-1 1H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" /><path d="M15 4v4h4M8 13h8M8 17h6" /></svg>,
    refresh: (
      <svg {...p}>
        <path d="M4 12a8 8 0 0 1 13.7-5.7" />
        <path d="M20 4v5h-5" />
        <path d="M20 12a8 8 0 0 1-13.7 5.7" />
        <path d="M4 20v-5h5" />
      </svg>
    ),
    x: <svg {...p}><path d="M6 6l12 12M18 6 6 18" /></svg>,
    settings: (
      <svg {...p}>
        <path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z" />
        <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
      </svg>
    ),
    trash: <svg {...p}><path d="M4 7h16M9 7V5h6v2M10 11v6M14 11v6M6 7l1 13h10l1-13" /></svg>,
  };

  return map[name] ?? null;
}

function reloadApp(onRefresh?: () => Promise<void>) {
  if (onRefresh) {
    void onRefresh();
    return;
  }
  window.location.reload();
}

function RefreshButton({
  className = "",
  iconClassName = "h-5 w-5",
  label = "更新",
  onRefresh,
}: {
  className?: string;
  iconClassName?: string;
  label?: string;
  onRefresh?: () => Promise<void>;
}) {
  const [spinning, setSpinning] = useState(false);

  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={() => {
        setSpinning(true);
        void (async () => {
          try {
            if (onRefresh) await onRefresh();
            else reloadApp();
          } finally {
            setTimeout(() => setSpinning(false), 600);
          }
        })();
      }}
      className={`rounded-xl p-2 text-gray-500 transition-colors hover:bg-white hover:text-[var(--gyokan-accent2)] ${className}`}
    >
      <Icon
        name="refresh"
        className={`${iconClassName}${spinning ? " animate-spin" : ""}`}
      />
    </button>
  );
}

const PULL_REFRESH_THRESHOLD = 64;
const PULL_REFRESH_MAX = 96;

function PullToRefresh({
  enabled,
  onRefresh,
}: {
  enabled: boolean;
  onRefresh?: () => Promise<void>;
}) {
  const [pullDistance, setPullDistance] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const touchStartY = useRef(0);
  const dragging = useRef(false);
  const pullDistanceRef = useRef(0);

  useEffect(() => {
    if (!enabled) return;

    const getScrollTop = () =>
      window.scrollY || document.documentElement.scrollTop || document.body.scrollTop;

    const reset = () => {
      dragging.current = false;
      pullDistanceRef.current = 0;
      setPullDistance(0);
    };

    const onTouchStart = (e: TouchEvent) => {
      if ((e.target as Element).closest("[data-mobile-calendar]")) {
        dragging.current = false;
        return;
      }
      if (refreshing || getScrollTop() > 2) return;
      touchStartY.current = e.touches[0]?.clientY ?? 0;
      dragging.current = true;
    };

    const onTouchMove = (e: TouchEvent) => {
      if ((e.target as Element).closest("[data-mobile-calendar]")) return;
      if (!dragging.current || refreshing) return;
      if (getScrollTop() > 2) {
        reset();
        return;
      }

      const y = e.touches[0]?.clientY ?? 0;
      const delta = y - touchStartY.current;
      if (delta <= 0) {
        pullDistanceRef.current = 0;
        setPullDistance(0);
        return;
      }

      const next = Math.min(delta * 0.5, PULL_REFRESH_MAX);
      pullDistanceRef.current = next;
      setPullDistance(next);
      if (delta > 10) e.preventDefault();
    };

    const onTouchEnd = () => {
      if (!dragging.current) return;
      dragging.current = false;

      if (pullDistanceRef.current >= PULL_REFRESH_THRESHOLD) {
        setRefreshing(true);
        pullDistanceRef.current = PULL_REFRESH_THRESHOLD;
        setPullDistance(PULL_REFRESH_THRESHOLD);
        void (async () => {
          try {
            if (onRefresh) await onRefresh();
            else reloadApp();
          } finally {
            setRefreshing(false);
            reset();
          }
        })();
        return;
      }

      reset();
    };

    document.addEventListener("touchstart", onTouchStart, { passive: true });
    document.addEventListener("touchmove", onTouchMove, { passive: false });
    document.addEventListener("touchend", onTouchEnd, { passive: true });
    document.addEventListener("touchcancel", onTouchEnd, { passive: true });

    return () => {
      document.removeEventListener("touchstart", onTouchStart);
      document.removeEventListener("touchmove", onTouchMove);
      document.removeEventListener("touchend", onTouchEnd);
      document.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [enabled, refreshing, onRefresh]);

  if (!enabled || pullDistance <= 0) return null;

  const ready = pullDistance >= PULL_REFRESH_THRESHOLD;

  return (
    <div
      className="pointer-events-none fixed inset-x-0 z-50 flex justify-center lg:hidden"
      style={{ top: `calc(${Math.max(8, pullDistance - 28)}px + env(safe-area-inset-top, 0px))` }}
    >
      <div
        className={`flex items-center gap-2 rounded-full bg-white/95 px-3 py-1.5 shadow-md ring-1 ring-black/[0.06] backdrop-blur-sm ${
          refreshing ? "animate-pulse" : ""
        }`}
      >
        <Icon
          name="refresh"
          className={`h-4 w-4 text-[var(--gyokan-accent2)] ${refreshing || ready ? "animate-spin" : ""}`}
        />
        <span className="text-[12px] font-medium text-gray-600">
          {refreshing ? "更新中…" : ready ? "離して更新" : "引っ張って更新"}
        </span>
      </div>
    </div>
  );
}

/* ─── UI Primitives ─── */

function StatusBadge({ label, tone }: { label: string; tone: CaseItem["statusTone"] }) {
  return (
    <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${TONE[tone].badge}`}>
      {label}
    </span>
  );
}

function Card({
  children,
  className = "",
  glass = true,
}: {
  children: ReactNode;
  className?: string;
  glass?: boolean;
}) {
  return (
    <div
      className={`gyokan-card rounded-2xl border transition-all duration-200 ${
        glass
          ? "shadow-[0_1px_2px_rgba(0,0,0,0.04),0_8px_24px_rgba(0,0,0,0.04)] backdrop-blur-xl"
          : "shadow-sm"
      } ${className}`}
    >
      {children}
    </div>
  );
}

// position:fixed + inset-0 (the CSS layout viewport) doesn't shrink when
// the on-screen keyboard opens on mobile, so a bottom-anchored sheet stays
// anchored to the full, keyboard-inclusive height — landing partly or
// fully behind the keyboard. window.visualViewport reports the actually-
// visible region (excluding the keyboard) and fires resize/scroll as it
// opens/closes, so DetailOverlay tracks it and re-sizes/re-positions itself
// to stay within whatever's really visible.
function useVisualViewportBox() {
  const [box, setBox] = useState<{ height: number; top: number } | null>(null);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => setBox({ height: vv.height, top: vv.offsetTop });
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
    };
  }, []);
  return box;
}

// While open, prevents whatever's behind the overlay from scrolling —
// otherwise a touch that lands on the dimmed backdrop (or, when one
// DetailOverlay opens on top of another, on the outer overlay's own
// scrollable content) still scrolls that background, visibly shifting it
// underneath. Locks document.body/<html> with the standard iOS-safe
// position:fixed trick (plain overflow:hidden alone doesn't reliably stop
// touch-scroll/rubber-banding on iOS Safari), restoring the exact scroll
// offset on close, and additionally locks the nearest scrollable ancestor
// of the overlay's own root — which is what actually needs locking in the
// nested-overlay case, since that ancestor is a local overflow-y-auto box
// rather than the document itself.
function useBackgroundScrollLock(open: boolean, rootRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return;

    const findScrollableAncestors = (el: HTMLElement | null) => {
      const found: HTMLElement[] = [];
      let node = el?.parentElement ?? null;
      while (node && node !== document.body) {
        const style = getComputedStyle(node);
        if (
          (style.overflowY === "auto" || style.overflowY === "scroll") &&
          node.scrollHeight > node.clientHeight
        ) {
          found.push(node);
        }
        node = node.parentElement;
      }
      return found;
    };

    const scrollY = window.scrollY;
    const body = document.body;
    const html = document.documentElement;
    const ancestors = findScrollableAncestors(rootRef.current);

    const prev = {
      bodyOverflow: body.style.overflow,
      bodyPosition: body.style.position,
      bodyTop: body.style.top,
      bodyWidth: body.style.width,
      htmlOverflow: html.style.overflow,
      // The longhand overflowY, not the overflow shorthand: ancestors here
      // are arbitrary app containers that may already set their own
      // overflow-x (or set overflow-y specifically, as React inline styles
      // do) — writing the shorthand would silently replace whatever they
      // had, and restoring the shorthand back to "" would then leave that
      // longhand permanently cleared instead of restored.
      ancestorOverflowY: ancestors.map((a) => a.style.overflowY),
      // Belt-and-suspenders: locking overflow can itself cause a few
      // pixels of incidental scroll (e.g. layout shifting once a
      // scrollbar disappears), so the exact scrollTop is captured and
      // restored too, not just the overflow style.
      ancestorScrollTop: ancestors.map((a) => a.scrollTop),
    };

    body.style.overflow = "hidden";
    body.style.position = "fixed";
    body.style.top = `-${scrollY}px`;
    body.style.width = "100%";
    html.style.overflow = "hidden";
    ancestors.forEach((a) => {
      a.style.overflowY = "hidden";
    });

    return () => {
      body.style.overflow = prev.bodyOverflow;
      body.style.position = prev.bodyPosition;
      body.style.top = prev.bodyTop;
      body.style.width = prev.bodyWidth;
      html.style.overflow = prev.htmlOverflow;
      ancestors.forEach((a, i) => {
        a.style.overflowY = prev.ancestorOverflowY[i];
        a.scrollTop = prev.ancestorScrollTop[i];
      });
      window.scrollTo(0, scrollY);
    };
  }, [open, rootRef]);
}

/** Can this element still scroll vertically in the direction the finger is
 * dragging? delta > 0 means the finger moved down, which scrolls content
 * back up, so it needs room above. */
function canScrollInDirection(el: HTMLElement, delta: number) {
  if (el.scrollHeight <= el.clientHeight) return false;
  return delta > 0 ? el.scrollTop > 0 : el.scrollTop + el.clientHeight < el.scrollHeight - 1;
}

/** Walks target -> boundary looking for something that can absorb this
 * drag, mirroring how the browser chains a touch-scroll outward through
 * nested scrollers. */
function findScrollableForGesture(
  target: EventTarget | null,
  delta: number,
  boundary: HTMLElement,
): HTMLElement | null {
  let node = target instanceof HTMLElement ? target : null;
  while (node) {
    const style = getComputedStyle(node);
    const scrollable =
      node instanceof HTMLTextAreaElement ||
      style.overflowY === "auto" ||
      style.overflowY === "scroll";
    if (scrollable && canScrollInDirection(node, delta)) return node;
    if (node === boundary) break;
    node = node.parentElement;
  }
  return null;
}

// The CSS lock above is necessary but not sufficient: body{position:fixed}
// does nothing about a *nested* scroll container behind the overlay, and is
// unreliable on iOS Safari while the keyboard is open — which is exactly
// when a text-input popup is on screen. So the overlay also actively
// cancels any touch-scroll that nothing inside the dialog can absorb.
// Because the overlay root covers the whole screen, this catches every
// touch, whatever would otherwise have scrolled underneath.
function useBlockBackgroundTouchScroll(
  open: boolean,
  rootRef: RefObject<HTMLElement | null>,
  scrollRef: RefObject<HTMLElement | null>,
) {
  useEffect(() => {
    if (!open) return;
    const root = rootRef.current;
    if (!root) return;

    let lastY = 0;

    const onTouchStart = (e: TouchEvent) => {
      lastY = e.touches[0]?.clientY ?? 0;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length > 1) return; // leave pinch-zoom alone
      const y = e.touches[0]?.clientY ?? 0;
      const delta = y - lastY;
      lastY = y;
      if (delta === 0) return;

      const scroller = scrollRef.current;
      const insideDialog =
        !!scroller && e.target instanceof Node && scroller.contains(e.target);
      if (!insideDialog) {
        e.preventDefault();
        return;
      }
      if (!findScrollableForGesture(e.target, delta, scroller)) {
        e.preventDefault();
      }
    };

    root.addEventListener("touchstart", onTouchStart, { passive: true });
    root.addEventListener("touchmove", onTouchMove, { passive: false });
    return () => {
      root.removeEventListener("touchstart", onTouchStart);
      root.removeEventListener("touchmove", onTouchMove);
    };
  }, [open, rootRef, scrollRef]);
}

function DetailOverlay({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const viewportBox = useVisualViewportBox();
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  useBackgroundScrollLock(open, rootRef);
  useBlockBackgroundTouchScroll(open, rootRef, scrollRef);

  if (!open) return null;

  const vpHeight = viewportBox?.height ?? (typeof window !== "undefined" ? window.innerHeight : 800);
  const vpTop = viewportBox?.top ?? 0;

  return (
    <div
      ref={rootRef}
      className="fixed inset-0 z-50 flex items-end justify-center p-4 sm:items-center"
      style={{ top: vpTop, height: vpHeight, bottom: "auto" }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="overlay-in absolute inset-0 bg-black/25 backdrop-blur-md" />
      <div
        className="modal-pop relative w-full max-w-md overflow-hidden rounded-3xl border border-white/60 bg-white/85 shadow-[0_24px_80px_rgba(0,0,0,0.18)] backdrop-blur-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {title && (
          <div className="flex items-center justify-between border-b border-black/[0.05] px-6 py-4">
            <h3 className="text-[17px] font-semibold tracking-tight text-gray-900">{title}</h3>
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-black/[0.04] text-gray-500 transition-colors hover:bg-black/[0.08]"
              aria-label="閉じる"
            >
              <Icon name="x" className="h-4 w-4" />
            </button>
          </div>
        )}
        <div
          ref={scrollRef}
          className="overflow-y-auto overscroll-contain px-6 py-5"
          style={{ maxHeight: Math.min(vpHeight * 0.9, 760) }}
        >
          {children}
        </div>
      </div>
    </div>
  );
}

function DetailField({
  label,
  children,
  compact = false,
}: {
  label: string;
  children: ReactNode;
  compact?: boolean;
}) {
  return (
    <label className={`block last:mb-0 ${compact ? "mb-2.5" : "mb-4"}`}>
      <span className={`block text-[12px] font-medium text-gray-400 ${compact ? "mb-1" : "mb-1.5"}`}>{label}</span>
      {children}
    </label>
  );
}

const fieldInputClass =
  "w-full rounded-xl border border-[var(--gyokan-border)] bg-[color-mix(in_srgb,var(--gyokan-bg2)_50%,transparent)] px-3 py-2.5 text-[14px] text-[var(--gyokan-text)] outline-none transition-colors focus:border-[var(--gyokan-accent2)] focus:ring-2 focus:ring-[var(--gyokan-accent-lt)]";

function CaseDetailTaskStack({
  tasks,
  onToggleTask,
  onOpenTask,
}: {
  tasks: Task[];
  onToggleTask?: (id: string) => void;
  onOpenTask?: (task: Task) => void;
}) {
  if (tasks.length === 0) return null;

  return (
    <div className="mt-2 flex w-full flex-col gap-1">
      {tasks.map((task) => (
        <div
          key={task.id}
          onClick={() => onOpenTask?.(task)}
          className={`group flex cursor-pointer items-center gap-1.5 rounded-lg border px-2 py-1 transition-all duration-200 ${
            task.done
              ? "border-black/[0.04] bg-black/[0.02] opacity-75"
              : "border-black/[0.06] bg-white/90 shadow-[0_1px_2px_rgba(0,0,0,0.03)] hover:bg-white"
          }`}
        >
          <ThemedTaskCheckbox
            done={task.done}
            size="sm"
            onClick={(e) => {
              e.stopPropagation();
              onToggleTask?.(task.id);
            }}
            aria-label={task.done ? "未完了に戻す" : "完了にする"}
          />
          <p
            className={`min-w-0 flex-1 truncate text-[11px] font-medium ${
              task.done ? "text-gray-400 line-through" : "text-gray-800"
            }`}
          >
            {task.title}
          </p>
          <span className="shrink-0 text-[9px] text-gray-400">{formatTaskPeriod(task)}</span>
        </div>
      ))}
    </div>
  );
}

function CaseDetailEditor({
  item,
  onSave,
  onClose,
  layout = "modal",
  onAddTask,
  caseTasks,
  onToggleTask,
  onOpenTask,
  onDelete,
}: {
  item: CaseItem;
  onSave: (
    id: string,
    data: {
      title: string;
      project: string;
      goal: string;
      status: string;
      statusTone: CaseItem["statusTone"];
      deadline: string;
    },
  ) => void | boolean | Promise<void | boolean>;
  onClose?: () => void;
  layout?: "modal" | "page";
  onAddTask?: () => void;
  caseTasks?: Task[];
  onToggleTask?: (id: string) => void;
  onOpenTask?: (task: Task) => void;
  onDelete?: () => void;
}) {
  const { projectOptions } = useProjectColors();
  const { showProjects, projectLabel, caseLabel } = useDisplaySettings();
  const itemIdRef = useRef(item.id);

  const loadCaseFields = useCallback((source: CaseItem): CaseDraftFields => ({
    title: source.title,
    project: source.project,
    goal: source.goal,
    status: source.status,
    statusTone: source.statusTone,
    deadline: formatCaseDeadlineForInput(source.deadline),
  }), []);

  const [title, setTitle] = useState(() => readDraft<CaseDraftFields>("case", item.id)?.title ?? item.title);
  const [project, setProject] = useState(() => readDraft<CaseDraftFields>("case", item.id)?.project ?? item.project);
  const [memo, setMemo] = useState(() => readDraft<CaseDraftFields>("case", item.id)?.goal ?? item.goal);

  useEffect(() => {
    if (item.id === itemIdRef.current) return;
    itemIdRef.current = item.id;
    const draft = readDraft<CaseDraftFields>("case", item.id);
    const next = draft ?? loadCaseFields(item);
    setTitle(next.title);
    setProject(next.project);
    setMemo(next.goal);
  }, [item, loadCaseFields]);

  const formValues = useMemo((): CaseDraftFields => ({
    title,
    project,
    goal: memo,
    status: item.status,
    statusTone: item.statusTone,
    deadline: formatCaseDeadlineForInput(item.deadline),
  }), [title, project, memo, item.status, item.statusTone, item.deadline]);

  const formBaseline = useMemo(() => loadCaseFields(item), [item, loadCaseFields]);

  const persistCase = useCallback((values: CaseDraftFields) => {
    if (!values.title.trim()) return false;
    return onSave(item.id, {
      title: values.title.trim(),
      project: values.project,
      goal: values.goal.trim(),
      status: values.status,
      statusTone: values.statusTone,
      deadline: parseCaseDeadlineInput(values.deadline),
    });
  }, [onSave, item.id]);

  useAutosaveForm({
    kind: "case",
    entityId: item.id,
    values: formValues,
    baseline: formBaseline,
    onPersist: persistCase,
  });

  const save = useCallback(() => {
    if (!title.trim()) return;
    persistCase(formValues);
    onClose?.();
  }, [title, formValues, persistCase, onClose]);

  return (
    <div>
      {layout === "page" && (
        <>
          <DetailField label="発生日">
            <p className="text-[14px] text-gray-900">{item.createdAt}</p>
          </DetailField>
          {item.done && item.completedAt && (
            <DetailField label="完了日">
              <p className="text-[14px] text-gray-900">{item.completedAt}</p>
            </DetailField>
          )}
        </>
      )}
      <DetailField label={`${caseLabel}名`}>
        <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} className={fieldInputClass} />
      </DetailField>
      {showProjects && (
        <DetailField label={projectLabel}>
          <select value={project} onChange={(e) => setProject(e.target.value)} className={fieldInputClass}>
            {projectOptions.map((p) => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>
        </DetailField>
      )}
      <DetailField label="メモ">
        <textarea
          value={memo}
          onChange={(e) => setMemo(e.target.value)}
          rows={4}
          placeholder="メモを入力"
          className={`${fieldInputClass} resize-none`}
        />
      </DetailField>
      {caseTasks && caseTasks.length > 0 && (
        <DetailField label="タスク">
          <CaseDetailTaskStack
            tasks={caseTasks}
            onToggleTask={onToggleTask}
            onOpenTask={onOpenTask}
          />
        </DetailField>
      )}
      {layout === "page" && onAddTask && (
        <div className="mt-1 flex justify-end">
          <button
            type="button"
            onClick={onAddTask}
            className="text-[13px] font-medium text-gray-400 transition-all duration-200 hover:text-[var(--gyokan-accent2)]"
          >
            ＋ タスクを追加
          </button>
        </div>
      )}
      <div className="mt-5 flex items-center justify-between gap-2">
        {onDelete ? (
          <button
            type="button"
            onClick={onDelete}
            className="rounded-xl px-4 py-2 text-[13px] font-medium text-rose-500 hover:bg-rose-50"
          >
            削除
          </button>
        ) : (
          <span />
        )}
        <div className={`flex gap-2 ${layout === "page" ? "justify-end" : ""}`}>
        {layout === "modal" && onClose && (
        <button type="button" onClick={onClose} className="rounded-xl px-4 py-2 text-[13px] font-medium text-gray-500 hover:bg-black/[0.04]">キャンセル</button>
        )}
        {layout === "modal" && (
        <button type="button" onClick={save} className="rounded-xl bg-[var(--gyokan-accent2)] px-4 py-2 text-[13px] font-medium text-white hover:bg-blue-600">保存</button>
        )}
        {layout === "page" && (
          <p className="text-[11px] text-gray-300">入力内容は自動保存されます</p>
        )}
        </div>
      </div>
    </div>
  );
}

function TaskDetailEditor({
  item,
  onSave,
  onClose,
}: {
  item: Task;
  onSave: (
    id: string,
    data: {
      title: string;
      caseId?: string;
      date: string;
      dateEnd?: string;
      project?: string;
      memo?: string;
      color?: "red" | "yellow";
    },
  ) => void | boolean | Promise<void | boolean>;
  onClose: () => void;
}) {
  const itemIdRef = useRef(item.id);
  const { ongoingCases, cases, projectOptions } = useProjectColors();
  const { showProjects, showCases, projectLabel, caseLabel } = useDisplaySettings();

  const caseOptions = useMemo(() => {
    const list = [...ongoingCases];
    if (item.caseId && !list.some((c) => c.id === item.caseId)) {
      const current = cases.find((c) => c.id === item.caseId);
      if (current) list.unshift(current);
    }
    return list;
  }, [ongoingCases, cases, item.caseId]);

  const loadTaskFields = useCallback((source: Task): TaskDraftFields => ({
    title: source.title,
    caseId: source.caseId ?? "",
    date: source.date,
    dateEnd: source.dateEnd ?? "",
    useRange: isRangeTask(source),
    memo: source.memo ?? "",
    color: source.color,
  }), []);

  // Resolved once: an unsaved draft only contributes the fields that were
  // actually edited, never values the server has since moved past.
  const [initialDraft] = useState(() => resolveTaskDraft(item));
  const initialCaseId = initialDraft?.caseId ?? item.caseId ?? "";
  const [title, setTitle] = useState(initialDraft?.title ?? item.title);
  const [underProjectDirect, setUnderProjectDirect] = useState(
    () => !initialCaseId && !!item.project.trim(),
  );
  const [project, setProject] = useState(item.project);
  const [caseId, setCaseId] = useState(initialCaseId);
  const [date, setDate] = useState(initialDraft?.date ?? item.date);
  const [dateEnd, setDateEnd] = useState(initialDraft?.dateEnd ?? item.dateEnd ?? "");
  const [useRange, setUseRange] = useState(initialDraft?.useRange ?? isRangeTask(item));
  const [memo, setMemo] = useState(initialDraft?.memo ?? item.memo ?? "");
  const [color, setColor] = useState<Task["color"]>(initialDraft?.color ?? item.color);

  useEffect(() => {
    if (item.id === itemIdRef.current) return;
    itemIdRef.current = item.id;
    const draft = resolveTaskDraft(item);
    const next = draft ?? loadTaskFields(item);
    setTitle(next.title);
    setUnderProjectDirect(!next.caseId && !!item.project.trim());
    setProject(item.project);
    setCaseId(next.caseId);
    setDate(next.date);
    setDateEnd(next.dateEnd ?? "");
    setUseRange(next.useRange);
    setMemo(next.memo ?? "");
    setColor(next.color);
  }, [item, loadTaskFields]);

  const formValues = useMemo((): TaskDraftFields => ({
    title,
    caseId,
      date,
    dateEnd,
    useRange,
    memo,
    color,
  }), [title, caseId, date, dateEnd, useRange, memo, color]);

  const formBaseline = useMemo((): TaskDraftFields => ({
    title: item.title,
    caseId: item.caseId ?? "",
    date: item.date,
    dateEnd: item.dateEnd ?? "",
    useRange: isRangeTask(item),
    memo: item.memo ?? "",
    color: item.color,
  }), [item]);

  const persistTask = useCallback(
    (values: TaskDraftFields, direct: boolean, projectName: string) => {
      if (!values.title.trim()) return false;
      if (direct && !projectName.trim()) return false;
      const end =
        values.useRange && values.dateEnd && values.dateEnd !== values.date
          ? values.dateEnd
          : undefined;
      return onSave(item.id, {
        title: values.title.trim(),
        caseId: direct ? undefined : (values.caseId || undefined),
        date: values.date,
      dateEnd: end,
        project: direct ? projectName : values.caseId ? undefined : "",
        memo: values.memo,
        color: values.color,
      });
    },
    [onSave, item.id],
  );

  useAutosaveForm({
    kind: "task",
    entityId: item.id,
    values: formValues,
    baseline: formBaseline,
    onPersist: (values) => persistTask(values, underProjectDirect, project),
  });

  const save = () => {
    if (!title.trim()) return;
    persistTask(formValues, underProjectDirect, project);
    onClose();
  };

  return (
    <div>
      <div className="mb-2.5">
        <div className="mb-1 flex items-center justify-between gap-2">
          <span className="text-[12px] font-medium text-gray-400">タスク名</span>
          <button
            type="button"
            onClick={onClose}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-black/[0.04] text-gray-500 transition-colors hover:bg-black/[0.08]"
            aria-label="閉じる"
          >
            <Icon name="x" className="h-3.5 w-3.5" />
          </button>
        </div>
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className={fieldInputClass}
        />
      </div>
      <DetailField label="バーの色" compact>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setColor((prev) => (prev === "red" ? undefined : "red"))}
            aria-label="赤"
            aria-pressed={color === "red"}
            className={`h-7 w-7 rounded-full bg-red-400 transition-all ${
              color === "red"
                ? "ring-2 ring-red-500 ring-offset-2"
                : "ring-1 ring-black/10 hover:ring-black/20"
            }`}
          />
          <button
            type="button"
            onClick={() => setColor((prev) => (prev === "yellow" ? undefined : "yellow"))}
            aria-label="黄色"
            aria-pressed={color === "yellow"}
            className={`h-7 w-7 rounded-full bg-yellow-300 transition-all ${
              color === "yellow"
                ? "ring-2 ring-yellow-500 ring-offset-2"
                : "ring-1 ring-black/10 hover:ring-black/20"
            }`}
          />
        </div>
      </DetailField>
      {(showCases || showProjects) && (
        <DetailField label={showCases ? caseLabel : projectLabel} compact>
          {showCases && (
            <select
              value={caseId}
              onChange={(e) => setCaseId(e.target.value)}
              disabled={underProjectDirect}
              className={`${fieldInputClass} mb-1.5 ${
                underProjectDirect ? "cursor-not-allowed bg-gray-100 text-gray-400 opacity-60" : ""
              }`}
            >
              {caseOptions.length === 0 ? (
                <option value="">進行中の{caseLabel}がありません</option>
              ) : (
                <>
                  <option value="">{caseLabel}を選択</option>
                  {caseOptions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {caseSelectLabel(c)}
                    </option>
                  ))}
                </>
              )}
            </select>
          )}
          {showProjects && showCases && (
            <label className="mb-1.5 flex cursor-pointer items-center gap-2 text-[13px] text-gray-600">
              <input
                type="checkbox"
                checked={underProjectDirect}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setUnderProjectDirect(checked);
                  if (checked) setCaseId("");
                }}
                className="h-4 w-4 rounded border-gray-300 text-blue-500 focus:ring-blue-200"
              />
              {projectLabel}直下
            </label>
          )}
          {(underProjectDirect || (showProjects && !showCases)) && showProjects && (
            <select
              value={project}
              onChange={(e) => setProject(e.target.value)}
              className={fieldInputClass}
            >
              {projectOptions.length === 0 && <option value="">なし</option>}
              {projectOptions.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          )}
        </DetailField>
      )}
      {!useRange && (
        <DetailField label="期限" compact>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={fieldInputClass} />
        </DetailField>
      )}
      <label className="mb-2 flex items-center gap-2 text-[13px] text-gray-600">
        <input
          type="checkbox"
          checked={useRange}
          onChange={(e) => {
            const checked = e.target.checked;
            setUseRange(checked);
            if (checked && !dateEnd) {
              setDateEnd(date);
            }
          }}
          className="rounded border-gray-300"
        />
        実施期間を選択
      </label>
      {useRange && (
        <DetailField label="実施期間" compact>
          <div className="flex items-center gap-2">
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className={`${fieldInputClass} min-w-0 flex-1`}
            />
            <span className="shrink-0 text-[13px] text-gray-400">～</span>
            <input
              type="date"
              value={dateEnd || date}
              onChange={(e) => setDateEnd(e.target.value)}
              className={`${fieldInputClass} min-w-0 flex-1`}
            />
          </div>
        </DetailField>
      )}
      <DetailField label="メモ" compact>
        <textarea
          value={memo}
          onChange={(e) => setMemo(e.target.value)}
          rows={3}
          placeholder="メモを入力"
          className={`${fieldInputClass} resize-none`}
        />
      </DetailField>
      <div className="mt-3 flex justify-end gap-2">
        <button type="button" onClick={onClose} className="rounded-xl px-4 py-2 text-[13px] font-medium text-gray-500 hover:bg-black/[0.04]">キャンセル</button>
        <button type="button" onClick={save} className="rounded-xl bg-[var(--gyokan-accent2)] px-4 py-2 text-[13px] font-medium text-white hover:bg-blue-600">保存</button>
      </div>
    </div>
  );
}

/* ─── Case Card ─── */

const TASK_DRAG_HANDLE_CLASS =
  "drag-handle flex h-5 w-4 shrink-0 cursor-grab items-center justify-center text-gray-400 hover:text-gray-600 active:cursor-grabbing";

function mergeDragHandleProps(props?: Record<string, unknown>) {
  const fromProps = (props ?? {}) as {
    className?: string;
    style?: CSSProperties;
    [key: string]: unknown;
  };
  const { className, style, ...rest } = fromProps;
  return {
    ...rest,
    className: `${TASK_DRAG_HANDLE_CLASS} ${className ?? ""}`.trim(),
    style: { touchAction: "none", ...style },
  };
}

function CaseCard({
  item,
  onToggle,
  onOpen,
  showProjectTag = false,
  hideStatus = false,
  sortable = false,
  dragHandleProps,
  isDragging = false,
}: {
  item: CaseItem;
  onToggle: (id: string) => void;
  onOpen: (item: CaseItem) => void;
  showProjectTag?: boolean;
  hideStatus?: boolean;
  sortable?: boolean;
  dragHandleProps?: Record<string, unknown>;
  isDragging?: boolean;
}) {
  const projectLabel = item.project;
  const caseName = item.title.trim() || "（無題）";
  const cardShellClass = `group w-full cursor-pointer rounded-xl border px-2.5 py-1.5 transition-all duration-300 ${
    isDragging
      ? "z-50 scale-[1.04] border-blue-200/60 bg-white shadow-[0_20px_40px_rgba(0,0,0,0.12)] ring-1 ring-blue-200/40"
      : "border-black/[0.05] bg-white/90 shadow-[0_1px_2px_rgba(0,0,0,0.03)] hover:-translate-y-0.5 hover:shadow-[0_8px_20px_rgba(0,0,0,0.06)]"
  } ${item.done ? "opacity-60" : ""} ${sortable ? "select-none" : ""}`;

  const toggleButton = (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onToggle(item.id);
      }}
      aria-label={item.done ? "進行中に戻す" : "完了にする"}
      className={`flex h-[20px] w-[20px] shrink-0 items-center justify-center rounded-full border-[1.5px] transition-all duration-200 ${
        item.done
          ? "border-[var(--gyokan-accent2)] bg-[var(--gyokan-accent2)] text-white"
          : "border-gray-300 bg-white hover:border-[var(--gyokan-accent2)]"
      }`}
    >
      {item.done && <Icon name="check" className="h-2.5 w-2.5" />}
    </button>
  );

  const gripButton = sortable ? (
    <button
      type="button"
      aria-label="並び替え"
      onClick={(e) => e.stopPropagation()}
      {...mergeDragHandleProps(dragHandleProps)}
    >
      <Icon name="grip" className="h-3.5 w-3.5" />
    </button>
  ) : null;

  return (
    <article onClick={() => onOpen(item)} className={`${cardShellClass} flex items-center gap-1.5`}>
      {gripButton}
      {toggleButton}
      <h4
        className={`min-w-0 flex-1 truncate text-[12px] font-medium ${
          item.done ? "text-gray-400 line-through" : "text-gray-900"
        }`}
        title={caseName}
      >
        {caseName}
      </h4>
      {item.done ? (
        <span className="shrink-0 text-[10px] font-medium text-gray-400">完了</span>
      ) : showProjectTag ? (
        <ProjectNameTag name={projectLabel} />
      ) : hideStatus ? null : (
        <StatusBadge label={item.status} tone={item.statusTone} />
      )}
    </article>
  );
}

function SortableCaseCard({
  item,
  onToggle,
  onOpen,
  showProjectTag,
  hideStatus,
}: {
  item: CaseItem;
  onToggle: (id: string) => void;
  onOpen: (item: CaseItem) => void;
  showProjectTag?: boolean;
  hideStatus?: boolean;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: item.id });

  return (
    <div
      ref={setNodeRef}
      className="min-w-0 w-full"
      style={{
        transform: CSS.Transform.toString(transform),
        transition: isDragging ? undefined : transition,
        zIndex: isDragging ? 50 : undefined,
      }}
    >
      <CaseCard
        item={item}
        onToggle={onToggle}
        onOpen={onOpen}
        showProjectTag={showProjectTag}
        hideStatus={hideStatus}
        sortable
        isDragging={isDragging}
        dragHandleProps={{ ...attributes, ...listeners }}
      />
    </div>
  );
}

const HOME_CASE_MAX_COLS = 4;

const HOME_CASE_GRID_COLS_CLASS: Record<number, string> = {
  1: "lg:grid-cols-1",
  2: "lg:grid-cols-2",
  3: "lg:grid-cols-3",
  4: "lg:grid-cols-4",
};

function homeCaseGridColsClass(cols: number) {
  return HOME_CASE_GRID_COLS_CLASS[cols] ?? HOME_CASE_GRID_COLS_CLASS[HOME_CASE_MAX_COLS];
}

function groupCasesByProjectOrder(
  cases: CaseItem[],
  projectOrder: string[],
): { project: string; cases: CaseItem[] }[] {
  const map = new Map<string, CaseItem[]>();
  for (const c of cases) {
    const list = map.get(c.project) ?? [];
    list.push(c);
    map.set(c.project, list);
  }
  const groups: { project: string; cases: CaseItem[] }[] = [];
  const seen = new Set<string>();
  for (const name of projectOrder) {
    const list = map.get(name);
    if (list?.length) {
      groups.push({ project: name, cases: list });
      seen.add(name);
    }
  }
  for (const [project, list] of map) {
    if (!seen.has(project)) groups.push({ project, cases: list });
  }
  return groups;
}

type HomeCaseRowSegment = {
  project: string;
  cases: CaseItem[];
  showProjectLabel: boolean;
};

type ProjectGroupPool = {
  project: string;
  cases: CaseItem[];
};

function projectSidebarIndex(project: string, projectOrder: string[]) {
  const idx = projectOrder.indexOf(project);
  return idx === -1 ? 9999 : idx;
}

function pickNextHomeCaseSegment(
  pool: ProjectGroupPool[],
  slotsLeft: number,
  projectOrder: string[],
): { group: ProjectGroupPool; take: number } | null {
  const available = pool.filter((group) => group.cases.length > 0);
  if (available.length === 0) return null;

  const bySidebarOrder = [...available].sort(
    (a, b) =>
      projectSidebarIndex(a.project, projectOrder) -
      projectSidebarIndex(b.project, projectOrder),
  );

  const exactFit = bySidebarOrder.find((group) => group.cases.length === slotsLeft);
  if (exactFit) {
    return { group: exactFit, take: slotsLeft };
  }

  const earliest = bySidebarOrder[0]!;
  if (earliest.cases.length <= slotsLeft) {
    return { group: earliest, take: earliest.cases.length };
  }

  return { group: earliest, take: slotsLeft };
}

/** Pack project groups into full-width rows; may reorder projects slightly to fill four slots. */
function packProjectGroupsIntoRows(
  groups: { project: string; cases: CaseItem[] }[],
  projectOrder: string[],
  cols: number,
): HomeCaseRowSegment[][] {
  const pool: ProjectGroupPool[] = groups.map((group) => ({
    project: group.project,
    cases: [...group.cases],
  }));

  const labelShown = new Set<string>();
  const rows: HomeCaseRowSegment[][] = [];

  while (pool.some((group) => group.cases.length > 0)) {
    let slotsLeft = cols;
    const row: HomeCaseRowSegment[] = [];

    while (slotsLeft > 0) {
      const pick = pickNextHomeCaseSegment(pool, slotsLeft, projectOrder);
      if (!pick) break;

      const taken = pick.group.cases.splice(0, pick.take);
      const showProjectLabel = !labelShown.has(pick.group.project);
      if (showProjectLabel) labelShown.add(pick.group.project);

      row.push({
        project: pick.group.project,
        cases: taken,
        showProjectLabel,
      });
      slotsLeft -= pick.take;
    }

    if (row.length > 0) rows.push(row);
    else break;
  }

  return rows;
}

function flattenPackedCaseIds(rows: HomeCaseRowSegment[][]) {
  return rows.flatMap((row) => row.flatMap((segment) => segment.cases.map((c) => c.id)));
}

type HomeCaseGridCell = {
  caseItem: CaseItem;
  project: string;
  showProjectLabel: boolean;
};

type HomeCaseCellConnections = {
  top: boolean;
  right: boolean;
  bottom: boolean;
  left: boolean;
};

function buildHomeCaseCellGrid(
  rows: HomeCaseRowSegment[][],
  cols: number,
): (HomeCaseGridCell | null)[][] {
  return rows.map((row) => {
    const cells: (HomeCaseGridCell | null)[] = Array.from(
      { length: cols },
      () => null,
    );
    let col = 0;
    for (const segment of row) {
      segment.cases.forEach((caseItem, index) => {
        if (col + index < cols) {
          cells[col + index] = {
            caseItem,
            project: segment.project,
            showProjectLabel: index === 0 && segment.showProjectLabel,
          };
        }
      });
      col += segment.cases.length;
    }
    return cells;
  });
}

function getHomeCaseCellConnections(
  grid: (HomeCaseGridCell | null)[][],
  row: number,
  col: number,
  cols: number,
): HomeCaseCellConnections {
  const cell = grid[row]?.[col];
  if (!cell) return { top: false, right: false, bottom: false, left: false };
  const project = cell.project;
  const sameProject = (r: number, c: number) => grid[r]?.[c]?.project === project;
  return {
    top: sameProject(row - 1, col),
    right: col + 1 < cols && sameProject(row, col + 1),
    bottom: sameProject(row + 1, col),
    left: col > 0 && sameProject(row, col - 1),
  };
}

function homeCaseCellMarginClass(connections: HomeCaseCellConnections): string {
  const parts = ["relative min-w-0"];
  if (!connections.top) parts.push("mt-0.5");
  if (!connections.bottom) parts.push("mb-0.5");
  if (!connections.left) parts.push("ml-0.5");
  if (!connections.right) parts.push("mr-0.5");
  return parts.join(" ");
}

function homeCaseCellBgClass(connections: HomeCaseCellConnections): string {
  const parts = ["absolute border border-black/[0.06]"];
  if (!connections.top && !connections.left) parts.push("rounded-tl-lg");
  if (!connections.top && !connections.right) parts.push("rounded-tr-lg");
  if (!connections.bottom && !connections.left) parts.push("rounded-bl-lg");
  if (!connections.bottom && !connections.right) parts.push("rounded-br-lg");
  if (connections.top) parts.push("border-t-0 -top-0.5");
  else parts.push("top-0");
  if (connections.bottom) parts.push("border-b-0 -bottom-0.5");
  else parts.push("bottom-0");
  if (connections.left) parts.push("border-l-0 -left-0.5");
  else parts.push("left-0");
  if (connections.right) parts.push("border-r-0 -right-0.5");
  else parts.push("right-0");
  return parts.join(" ");
}

function HomeCaseGridCell({
  cell,
  connections,
  sortable,
  onToggle,
  onOpen,
}: {
  cell: HomeCaseGridCell;
  connections: HomeCaseCellConnections;
  sortable?: boolean;
  onToggle: (id: string) => void;
  onOpen: (item: CaseItem) => void;
}) {
  const { colors } = useProjectColors();
  const { showProjects } = useDisplaySettings();
  const { bg } = tagColor(cell.project, colors);
  const cellBg = showProjects ? bg : "rgba(255,255,255,0.55)";

  return (
    <div className={homeCaseCellMarginClass(connections)}>
      <div
        className={homeCaseCellBgClass(connections)}
        style={{ backgroundColor: cellBg }}
      />
      {showProjects && cell.showProjectLabel && (
        <span
          className="absolute top-[4px] left-2 z-20 max-w-[calc(100%-16px)] truncate rounded-[3px] px-1 text-[9px] font-semibold leading-none text-gray-500"
          style={{ backgroundColor: cellBg }}
          title={cell.project}
        >
          {cell.project}
        </span>
      )}
      <div className="relative z-10 px-1.5 pt-4 pb-1">
      {sortable ? (
        <SortableCaseCard
          item={cell.caseItem}
          onToggle={onToggle}
          onOpen={onOpen}
          hideStatus
        />
      ) : (
        <CaseCard
          item={cell.caseItem}
          onToggle={onToggle}
          onOpen={onOpen}
          hideStatus
        />
      )}
      </div>
    </div>
  );
}

function HomeCaseProjectBlock({
  project,
  cases,
  sortable,
  onToggle,
  onOpen,
}: {
  project: string;
  cases: CaseItem[];
  sortable?: boolean;
  onToggle: (id: string) => void;
  onOpen: (item: CaseItem) => void;
}) {
  const { colors } = useProjectColors();
  const { showProjects } = useDisplaySettings();
  const { bg } = tagColor(project, colors);
  const cellBg = showProjects ? bg : "rgba(255,255,255,0.55)";

  return (
    <div
      className="relative min-w-0 rounded-lg border border-black/[0.06] px-1.5 pt-4 pb-1"
      style={{ backgroundColor: cellBg }}
    >
      {showProjects && (
        <span
          className="absolute top-[4px] left-2 z-10 max-w-[calc(100%-16px)] truncate rounded-[3px] px-1 text-[9px] font-semibold leading-none text-gray-500"
          style={{ backgroundColor: cellBg }}
          title={project}
        >
          {project}
        </span>
      )}
      <div className="grid w-full grid-cols-1 gap-1">
        {cases.map((caseItem) =>
          sortable ? (
            <SortableCaseCard
              key={caseItem.id}
              item={caseItem}
              onToggle={onToggle}
              onOpen={onOpen}
              hideStatus
            />
          ) : (
            <CaseCard
              key={caseItem.id}
              item={caseItem}
              onToggle={onToggle}
              onOpen={onOpen}
              hideStatus
            />
          ),
        )}
      </div>
    </div>
  );
}

function HomeCaseGridRows({
  groups,
  projectOrder,
  cols,
  sortable,
  onToggle,
  onOpen,
}: {
  groups: { project: string; cases: CaseItem[] }[];
  projectOrder: string[];
  cols: number;
  sortable?: boolean;
  onToggle: (id: string) => void;
  onOpen: (item: CaseItem) => void;
}) {
  const rows = useMemo(
    () => packProjectGroupsIntoRows(groups, projectOrder, cols),
    [groups, projectOrder, cols],
  );
  const grid = useMemo(() => buildHomeCaseCellGrid(rows, cols), [rows, cols]);

  if (rows.length === 0) return null;

  return (
    <div className="flex w-full flex-col gap-1">
      <div className={`hidden w-full lg:grid lg:gap-0 ${homeCaseGridColsClass(cols)}`}>
        {grid.map((row, rowIndex) =>
          row.map((cell, colIndex) =>
            cell ? (
              <HomeCaseGridCell
                key={cell.caseItem.id}
                cell={cell}
                connections={getHomeCaseCellConnections(grid, rowIndex, colIndex, cols)}
                sortable={sortable}
                onToggle={onToggle}
                onOpen={onOpen}
              />
            ) : (
              <div key={`empty-${rowIndex}-${colIndex}`} aria-hidden />
            ),
          ),
        )}
      </div>
      <div className="flex flex-col gap-1 lg:hidden">
        {groups.map((group) => (
          <HomeCaseProjectBlock
            key={group.project}
            project={group.project}
            cases={group.cases}
            sortable={sortable}
            onToggle={onToggle}
            onOpen={onOpen}
          />
        ))}
      </div>
    </div>
  );
}

function HomeCasesByProjectGrid({
  ongoingCases,
  projectOrder,
  cols,
  onToggle,
  onOpen,
  sensors,
  onDragEnd,
}: {
  ongoingCases: CaseItem[];
  projectOrder: string[];
  cols: number;
  onToggle: (id: string) => void;
  onOpen: (item: CaseItem) => void;
  sensors: ReturnType<typeof useSensors>;
  onDragEnd: (event: DragEndEvent) => void;
}) {
  const ongoingGroups = useMemo(
    () => groupCasesByProjectOrder(ongoingCases, projectOrder),
    [ongoingCases, projectOrder],
  );
  const ongoingDisplayIds = useMemo(
    () =>
      flattenPackedCaseIds(
        packProjectGroupsIntoRows(ongoingGroups, projectOrder, cols),
      ),
    [ongoingGroups, projectOrder, cols],
  );

  return (
    <>
      <DndContext sensors={sensors} collisionDetection={closestCorners} onDragEnd={onDragEnd}>
        <SortableContext items={ongoingDisplayIds} strategy={rectSortingStrategy}>
          <HomeCaseGridRows
            groups={ongoingGroups}
            projectOrder={projectOrder}
            cols={cols}
            sortable
            onToggle={onToggle}
            onOpen={onOpen}
          />
        </SortableContext>
      </DndContext>
    </>
  );
}

/* ─── Project Detail Case Row ─── */

function CaseDetailSection({
  item,
  onSave,
  onBack,
  onToggle,
  caseTasks,
  onAddTask,
  onToggleTask,
  onOpenTask,
  onDelete,
  className = "",
}: {
  item: CaseItem;
  onSave: (
    id: string,
    data: {
      title: string;
      project: string;
      goal: string;
      status: string;
      statusTone: CaseItem["statusTone"];
      deadline: string;
    },
  ) => void;
  onBack: () => void;
  onToggle: (id: string) => void;
  caseTasks?: Task[];
  onAddTask?: () => void;
  onToggleTask?: (id: string) => void;
  onOpenTask?: (task: Task) => void;
  onDelete?: () => void;
  className?: string;
}) {
  const { projectLabel } = useDisplaySettings();
  return (
    <section className={`mb-8 lg:mb-10 ${className}`}>
      <div className="mb-4 flex items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          className="-ml-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-gray-500 hover:bg-black/[0.04]"
          aria-label={`${projectLabel}詳細へ戻る`}
        >
          <Icon name="chevronLeft" className="h-5 w-5" />
        </button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[17px] font-semibold text-gray-900">{item.title}</p>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-gray-400">
            <ProjectNameTag name={item.project} />
            {item.done && <span>完了</span>}
          </div>
        </div>
        <button
          type="button"
          onClick={() => onToggle(item.id)}
          aria-label={item.done ? "進行中に戻す" : "完了にする"}
          className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-md border transition-all duration-200 ${
            item.done
              ? "border-gray-400 bg-gray-500 text-white"
              : "border-gray-300 bg-white hover:border-blue-400"
          }`}
        >
          {item.done && <Icon name="check" className="h-2.5 w-2.5" />}
        </button>
      </div>
      <Card className="p-4">
        <CaseDetailEditor
          key={item.id}
          item={item}
          onSave={onSave}
          layout="page"
          onAddTask={onAddTask}
          caseTasks={caseTasks}
          onToggleTask={onToggleTask}
          onOpenTask={onOpenTask}
          onDelete={onDelete}
        />
      </Card>
    </section>
  );
}

function DetailCaseCard({
  item,
  onToggle,
  onOpen,
  showProjectTag = false,
}: {
  item: CaseItem;
  onToggle: (id: string) => void;
  onOpen: (item: CaseItem) => void;
  showProjectTag?: boolean;
}) {
  const { colors } = useProjectColors();
  const accent = getProjectColor(colors[item.project]).accent;
  return (
    <article
      onClick={() => onOpen(item)}
      className={`flex cursor-pointer items-center gap-1.5 rounded-lg border px-2 py-1.5 transition-all duration-200 ${
        item.done
          ? "border-gray-200/80 bg-gray-200/70"
          : "border-gray-100 bg-white hover:bg-gray-50/80"
      }`}
      style={{ borderLeftWidth: 3, borderLeftColor: accent }}
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onToggle(item.id);
        }}
        aria-label={item.done ? "進行中に戻す" : "完了にする"}
        className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-md border transition-all duration-200 ${
          item.done
            ? "border-gray-400 bg-gray-500 text-white"
            : "border-gray-300 bg-white hover:border-blue-400"
        }`}
      >
        {item.done && <Icon name="check" className="h-2 w-2" />}
      </button>
      <h4
        className={`min-w-0 flex-1 truncate text-[12px] font-medium leading-tight ${
          item.done ? "text-gray-400 line-through" : "text-gray-900"
        }`}
      >
        {item.title}
      </h4>
      {showProjectTag && <ProjectNameTag name={item.project} muted={item.done} />}
    </article>
  );
}

function DetailMemoCard({
  memo,
  onOpen,
}: {
  memo: ProjectMemo;
  onOpen: (memo: ProjectMemo) => void;
}) {
  const { colors } = useProjectColors();
  const accent = getProjectColor(colors[memo.project]).accent;
  return (
    <article
      onClick={() => onOpen(memo)}
      className="flex h-full min-h-[88px] cursor-pointer flex-col rounded-lg border border-amber-100 bg-amber-50/40 px-2.5 py-2 transition-all duration-200 hover:bg-amber-50/70"
      style={{ borderLeftWidth: 3, borderLeftColor: accent }}
    >
      <p className="mb-1 text-[10px] font-semibold text-amber-700/80">メモ</p>
      <p className="min-h-0 flex-1 text-[12px] leading-snug text-gray-800 line-clamp-4">{memo.body}</p>
      <p className="mt-auto text-[10px] text-gray-400">{memo.date}</p>
    </article>
  );
}

function ProjectMemoEditor({
  memo,
  project,
  onSave,
  onDelete,
  onClose,
}: {
  memo: ProjectMemo | null;
  project: string;
  onSave: (data: { date: string; body: string }) => void;
  onDelete?: () => void;
  onClose: () => void;
}) {
  const draftId = memoDraftId(memo, project);
  const draftIdRef = useRef(draftId);

  const loadMemoFields = useCallback((): MemoDraftFields => ({
    date: memo ? formatCaseDateForInput(memo.date) : todayISO(),
    body: memo?.body ?? "",
  }), [memo]);

  const [date, setDate] = useState(
    () => readDraft<MemoDraftFields>("memo", draftId)?.date ?? loadMemoFields().date,
  );
  const [body, setBody] = useState(
    () => readDraft<MemoDraftFields>("memo", draftId)?.body ?? loadMemoFields().body,
  );

  useEffect(() => {
    if (draftId === draftIdRef.current) return;
    draftIdRef.current = draftId;
    const draft = readDraft<MemoDraftFields>("memo", draftId);
    const next = draft ?? loadMemoFields();
    setDate(next.date);
    setBody(next.body);
  }, [draftId, loadMemoFields]);

  const formValues = useMemo((): MemoDraftFields => ({ date, body }), [date, body]);
  const formBaseline = useMemo(() => loadMemoFields(), [loadMemoFields]);

  const persistMemo = useCallback((values: MemoDraftFields) => {
    if (!values.body.trim()) return;
    onSave({ date: parseMemoDateInput(values.date), body: values.body.trim() });
  }, [onSave]);

  useAutosaveForm({
    kind: "memo",
    entityId: draftId,
    values: formValues,
    baseline: formBaseline,
    onPersist: persistMemo,
  });

  const save = () => {
    if (!body.trim()) return;
    persistMemo(formValues);
    onClose();
  };

  return (
    <div>
      <DetailField label="日付">
        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className={fieldInputClass}
        />
      </DetailField>
      <DetailField label="メモ">
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={5}
          placeholder="メモを入力"
          className={`${fieldInputClass} resize-none`}
        />
      </DetailField>
      <div className="mt-5 flex items-center justify-between gap-2">
        {memo && onDelete ? (
          <button
            type="button"
            onClick={() => {
              onDelete();
              onClose();
            }}
            className="rounded-xl px-4 py-2 text-[13px] font-medium text-rose-500 hover:bg-rose-50"
          >
            削除
          </button>
        ) : (
          <span />
        )}
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl px-4 py-2 text-[13px] font-medium text-gray-500 hover:bg-black/[0.04]"
          >
            キャンセル
          </button>
          <button
            type="button"
            onClick={save}
            className="rounded-xl bg-[var(--gyokan-accent2)] px-4 py-2 text-[13px] font-medium text-white hover:bg-blue-600"
          >
            保存
          </button>
      </div>
      </div>
    </div>
  );
}

/* ─── Project Detail ─── */

function SortableMobileProjectRow({
  project,
  activeCount,
  accent,
  onSelect,
}: {
  project: SidebarProject;
  activeCount: number;
  accent: string;
  onSelect: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: project.id,
  });

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition: isDragging ? undefined : transition,
        zIndex: isDragging ? 50 : undefined,
      }}
      className={`flex items-center border-b border-black/[0.04] last:border-b-0 ${
        isDragging ? "bg-white shadow-sm" : ""
      }`}
    >
      <button
        type="button"
        aria-label={`${project.name}の順番を変更`}
        className="flex shrink-0 cursor-grab items-center self-stretch px-3 py-3.5 text-gray-300 hover:text-gray-500 active:cursor-grabbing"
        {...attributes}
        {...listeners}
      >
        <Icon name="grip" className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={onSelect}
        className="flex min-w-0 flex-1 items-center gap-3 py-3.5 pr-4 text-left transition-colors hover:bg-black/[0.02]"
      >
        <ProjectColorSwatch accent={accent} size="sm" />
        <span className="min-w-0 flex-1 truncate text-[15px] font-medium text-gray-900">{project.name}</span>
        <span className="shrink-0 text-[13px] text-gray-400">進行中 {activeCount}件</span>
        <Icon name="chevronRight" className="h-4 w-4 shrink-0 text-gray-300" />
      </button>
    </div>
  );
}

function MobileProjectList({
  projects,
  cases,
  sensors,
  onSelect,
  onAdd,
  onDragEnd,
}: {
  projects: readonly SidebarProject[];
  cases: CaseItem[];
  sensors: ReturnType<typeof useSensors>;
  onSelect: (name: string) => void;
  onAdd: () => void;
  onDragEnd: (event: DragEndEvent) => void;
}) {
  const { colors } = useProjectColors();
  const { projectLabel } = useDisplaySettings();
  return (
    <section className="mb-4 lg:hidden">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-[17px] font-semibold tracking-tight text-gray-900">{projectLabel}</h3>
        <button
          type="button"
          onClick={onAdd}
          className="flex h-8 w-8 items-center justify-center rounded-lg text-gray-400 hover:bg-black/[0.04]"
          aria-label={`${projectLabel}を追加`}
        >
          <Icon name="plus" className="h-4 w-4" />
        </button>
      </div>
      {projects.length === 0 && (
        <Card className="px-4 py-5">
          <p className="text-center text-[13px] leading-relaxed text-gray-400">
            {projectLabel}はまだありません。+ から作れます。
          </p>
        </Card>
      )}
      <Card className={`overflow-hidden p-0 ${projects.length === 0 ? "hidden" : ""}`}>
        <DndContext sensors={sensors} collisionDetection={closestCorners} onDragEnd={onDragEnd}>
          <SortableContext items={projects.map((p) => p.id)} strategy={verticalListSortingStrategy}>
            {projects.map((project) => {
              const activeCount = cases.filter((c) => c.project === project.name && !c.done).length;
              return (
                <SortableMobileProjectRow
                  key={project.id}
                  project={project}
                  activeCount={activeCount}
                  accent={colors[project.name] ?? DEFAULT_PROJECT_ACCENT}
                  onSelect={() => onSelect(project.name)}
                />
              );
            })}
          </SortableContext>
        </DndContext>
      </Card>
    </section>
  );
}

function ProjectDetailSection({
  project,
  cases,
  memos,
  onToggleCase,
  onOpenCase,
  onSaveMemo,
  onDeleteMemo,
  onAddCase,
  onBack,
  className = "",
}: {
  project: string;
  cases: CaseItem[];
  memos: ProjectMemo[];
  onToggleCase: (id: string) => void;
  onOpenCase: (item: CaseItem) => void;
  onSaveMemo: (data: { id?: string; project: string; date: string; body: string }) => void;
  onDeleteMemo: (id: string) => void;
  onAddCase?: () => void;
  onBack?: () => void;
  className?: string;
}) {
  const [memoModalOpen, setMemoModalOpen] = useState(false);
  const [editingMemo, setEditingMemo] = useState<ProjectMemo | null>(null);
  // Id for the memo being created, fixed when the editor opens so that every
  // autosave (and the 保存 button) writes to the same memo.
  const [newMemoId, setNewMemoId] = useState(() => newUuid());
  const { showCases, projectLabel, caseLabel } = useDisplaySettings();

  const projectCases = sortProjectCases(cases.filter((c) => c.project === project));
  const projectMemos = memos.filter((m) => m.project === project);
  const timeline = buildProjectTimeline(project, cases, memos);
  const visibleTimeline = showCases ? timeline : timeline.filter((entry) => entry.kind === "memo");
  const active = projectCases.filter((c) => !c.done);
  const completed = projectCases.filter((c) => c.done);

  const openNewMemo = () => {
    setEditingMemo(null);
    setNewMemoId(newUuid());
    setMemoModalOpen(true);
  };

  const openEditMemo = (memo: ProjectMemo) => {
    setEditingMemo(memo);
    setMemoModalOpen(true);
  };

  const closeMemoModal = () => {
    setMemoModalOpen(false);
    setEditingMemo(null);
  };

  return (
    <section className={`mb-8 lg:mb-10 ${className}`}>
      <div className="mb-4 flex items-center justify-between gap-4">
        <div className="flex min-w-0 items-baseline gap-3">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label={`${projectLabel}一覧へ戻る`}
              className="-ml-1 shrink-0 rounded-xl p-1.5 text-gray-500 hover:bg-black/[0.04] lg:hidden"
            >
              <Icon name="chevronLeft" className="h-5 w-5" />
            </button>
          )}
          <h3 className="text-[17px] font-semibold text-gray-900">{project}</h3>
        </div>
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-gray-400">
        {showCases && (
          <>
            <span>進行中 {active.length}件</span>
            <span aria-hidden>·</span>
            <span>完了 {completed.length}件</span>
          </>
        )}
        {projectMemos.length > 0 && (
          <>
            {showCases && <span aria-hidden>·</span>}
            <span>メモ {projectMemos.length}件</span>
          </>
        )}
      </div>
      {showCases && (
      <div className="mb-2 flex items-center justify-between gap-4">
        <h4 className="shrink-0 text-[17px] font-semibold tracking-tight text-gray-900">{caseLabel}一覧</h4>
        {onAddCase && (
          <button
            type="button"
            onClick={onAddCase}
            className="shrink-0 text-[13px] font-medium text-gray-400 transition-all duration-200 hover:text-[var(--gyokan-accent2)]"
          >
            ＋ {caseLabel}を追加
          </button>
        )}
      </div>
      )}
      <Card className="overflow-hidden p-2">
        {visibleTimeline.length === 0 ? (
          <p className="px-2 py-6 text-center text-[13px] text-gray-400">
            {showCases
              ? `この${projectLabel}に紐づく${caseLabel}はありません`
              : "メモはまだありません"}
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {visibleTimeline.map((entry) =>
              entry.kind === "case" ? (
                <DetailCaseCard
                  key={entry.caseItem.id}
                  item={entry.caseItem}
                  onToggle={onToggleCase}
                  onOpen={onOpenCase}
                />
              ) : (
                <DetailMemoCard
                  key={entry.memo.id}
                  memo={entry.memo}
                  onOpen={openEditMemo}
                />
              ),
            )}
          </div>
        )}
        <button
          type="button"
          onClick={openNewMemo}
          className={`flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-gray-200 bg-gray-50/50 px-3 py-3 text-[13px] font-medium text-gray-500 transition-colors hover:border-[var(--gyokan-accent2)]/40 hover:bg-blue-50/40 hover:text-[var(--gyokan-accent2)] ${
            visibleTimeline.length > 0 ? "mt-2" : ""
          }`}
        >
          メモ
        </button>
      </Card>

      <DetailOverlay
        open={memoModalOpen}
        onClose={closeMemoModal}
        title={editingMemo ? "メモを編集" : "メモを追加"}
      >
        <ProjectMemoEditor
          key={editingMemo?.id ?? `new-${project}`}
          memo={editingMemo}
          project={project}
          onSave={(data) => {
            onSaveMemo({
              id: editingMemo?.id ?? newMemoId,
              project,
              date: data.date,
              body: data.body,
            });
            if (!editingMemo) {
              clearDraft("memo", memoDraftId(null, project));
            }
          }}
          onDelete={
            editingMemo
              ? () => onDeleteMemo(editingMemo.id)
              : undefined
          }
          onClose={closeMemoModal}
        />
      </DetailOverlay>
    </section>
  );
}

type ProjectDeleteSummary = {
  taskCount: number;
  doneTaskCount: number;
  caseCount: number;
  memoCount: number;
};

/**
 * Right end of the header's project-color row. Not shown for the private
 * project (it sorts private tasks; see task-case.ts). At least 44×44px to
 * tap on phones; on very narrow screens the label shortens to 「削除」, the
 * accessible name stays the full one.
 */
function ProjectDeleteHeaderButton({
  project,
  onRequestDelete,
  className = "",
}: {
  project: string;
  onRequestDelete: () => void;
  className?: string;
}) {
  const { projectLabel } = useDisplaySettings();
  if (project === PRIVATE_PROJECT_NAME) return null;
  const label = `${projectLabel}を削除`;
  return (
    <button
      type="button"
      onClick={onRequestDelete}
      aria-label={label}
      title={label}
      className={`inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center whitespace-nowrap rounded-lg px-3 text-[12px] font-medium text-red-500 transition-colors hover:bg-red-50 hover:text-red-600 sm:text-[13px] lg:min-h-9 ${className}`}
    >
      <span aria-hidden className="max-[359px]:hidden">{label}</span>
      <span aria-hidden className="hidden max-[359px]:inline">削除</span>
    </button>
  );
}

function ProjectDeleteSheet({
  open,
  project,
  summary,
  busy,
  error,
  onClose,
  onConfirm,
}: {
  open: boolean;
  project: string;
  summary: ProjectDeleteSummary;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: (mode: ProjectDeleteMode) => void;
}) {
  const { projectLabel, caseLabel } = useDisplaySettings();
  const { taskCount, doneTaskCount, caseCount, memoCount } = summary;
  const alsoDeleted = [
    caseCount > 0 ? `${caseLabel} ${caseCount}件` : null,
    memoCount > 0 ? `メモ ${memoCount}件` : null,
  ].filter(Boolean);
  const redButton =
    "w-full rounded-xl bg-red-500 py-2.5 text-[13px] font-semibold text-white hover:bg-red-600 disabled:opacity-50";
  const plainButton =
    "w-full rounded-xl border border-black/[0.08] py-2.5 text-[13px] font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-50";

  return (
    <DetailOverlay open={open} onClose={busy ? () => {} : onClose} title={`${projectLabel}の削除`}>
      <div className="space-y-2 text-[13px] leading-relaxed text-gray-600">
        <p>
          「<span className="font-semibold text-gray-900">{project}</span>」を削除します。
        </p>
        {taskCount > 0 ? (
          <p>
            この{projectLabel}のタスクは <span className="font-semibold text-gray-900">{taskCount}件</span> あります
            (完了したタスク {doneTaskCount}件を含みます)。
          </p>
        ) : (
          <p>この{projectLabel}のタスクはありません。</p>
        )}
        {alsoDeleted.length > 0 && (
          <p>{alsoDeleted.join("と")}も、いっしょに消えます。</p>
        )}
        <p className="font-semibold text-red-600">削除すると、元に戻せません。</p>
      </div>

      {error && (
        <p role="alert" className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-[12px] leading-relaxed text-red-700">
          {error}
        </p>
      )}

      <div className="mt-4 flex flex-col gap-2">
        {taskCount > 0 ? (
          <>
            <button type="button" disabled={busy} onClick={() => onConfirm("keepTasks")} className={redButton}>
              {projectLabel}だけ削除(タスクは残す)
            </button>
            <p className="-mt-1 px-1 text-[11px] leading-relaxed text-gray-400">
              タスクは消えずに、{projectLabel}なしのタスクとして残ります。
            </p>
            <button type="button" disabled={busy} onClick={() => onConfirm("deleteTasks")} className={redButton}>
              {projectLabel}とタスクをすべて削除
            </button>
          </>
        ) : (
          <button type="button" disabled={busy} onClick={() => onConfirm("deleteTasks")} className={redButton}>
            削除する
          </button>
        )}
        <button type="button" disabled={busy} onClick={onClose} className={plainButton}>
          キャンセル
        </button>
        {busy && <p className="text-center text-[12px] text-gray-400">削除しています…</p>}
      </div>
    </DetailOverlay>
  );
}

function TodayTasksSection({
  viewDateISO,
  activeTaskCount,
  completedTaskCount,
  workDisplayedTasks,
  workIncompleteOtherTasks,
  workOngoingRangeTasks,
  privateDisplayedTasks,
  privateIncompleteOtherTasks,
  privateOngoingRangeTasks,
  showPrivateSection,
  renderTaskList,
  renderWorkTodayAndOverdue,
  renderPrivateTodayAndOverdue,
  onAddTask,
  className = "",
}: {
  viewDateISO: string;
  activeTaskCount: number;
  completedTaskCount: number;
  workDisplayedTasks: Task[];
  workIncompleteOtherTasks: Task[];
  workOngoingRangeTasks: Task[];
  privateDisplayedTasks: Task[];
  privateIncompleteOtherTasks: Task[];
  privateOngoingRangeTasks: Task[];
  showPrivateSection: boolean;
  renderTaskList: (
    list: Task[],
    dragScope: TaskDragScope,
    options?: { showOriginalDeadline?: boolean; subdued?: boolean },
  ) => ReactNode;
  renderWorkTodayAndOverdue: (today: Task[], overdue: Task[]) => ReactNode;
  renderPrivateTodayAndOverdue: (today: Task[], overdue: Task[]) => ReactNode;
  onAddTask: () => void;
  className?: string;
}) {
  const hasWorkTasks =
    workDisplayedTasks.length > 0 ||
    workIncompleteOtherTasks.length > 0 ||
    workOngoingRangeTasks.length > 0;

  return (
    <section className={`mb-4 ${className}`}>
      <div className="mb-2 flex flex-nowrap items-center justify-between gap-2 overflow-hidden">
        <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
          <h3 className="min-w-0 truncate text-[17px] font-semibold tracking-tight text-gray-900">
            {taskSectionLabel(viewDateISO)}
          </h3>
          <span className="shrink-0 whitespace-nowrap text-[11px] text-gray-400">
            未完了{activeTaskCount}件·完了{completedTaskCount}件
          </span>
        </div>
        <button
          type="button"
          onClick={onAddTask}
          className="shrink-0 whitespace-nowrap text-[11px] font-medium text-gray-400 transition-all duration-200 hover:text-[var(--gyokan-accent2)] sm:text-[13px]"
        >
          ＋タスク追加
        </button>
      </div>

      <Card className="overflow-hidden p-1.5">
        {!hasWorkTasks && !showPrivateSection ? (
          <div className="px-4 py-8 text-center">
            <p className="text-[12px] text-gray-400">タスクがありません</p>
          </div>
        ) : (
          <>
            <div className="px-1 pt-1">
              <p className="mb-1.5 text-[11px] font-medium text-gray-400">仕事のタスク</p>
              <TaskListPanel
                displayedTasks={workDisplayedTasks}
                incompleteOtherTasks={workIncompleteOtherTasks}
                ongoingRangeTasks={workOngoingRangeTasks}
                renderTaskList={renderTaskList}
                renderTodayAndOverdue={renderWorkTodayAndOverdue}
              />
            </div>

            {showPrivateSection && (
              <>
                <div className="my-2 border-t border-black/[0.06]" />
                <div className="rounded-xl bg-gray-50/60 px-1 pb-1 pt-1">
                  <p className="mb-1.5 px-0.5 text-[11px] font-medium text-gray-400">
                    🏠 プライベート
                  </p>
                  <PrivateTaskListPanel
                    displayedTasks={privateDisplayedTasks}
                    incompleteOtherTasks={privateIncompleteOtherTasks}
                    ongoingRangeTasks={privateOngoingRangeTasks}
                    renderTaskList={renderTaskList}
                    renderTodayAndOverdue={renderPrivateTodayAndOverdue}
                  />
                </div>
              </>
            )}
          </>
        )}
      </Card>
    </section>
  );
}

/* ─── Sortable Task Row ─── */

function taskColorRowClasses(color: Task["color"], displayDone: boolean): string | null {
  if (!color) return null;
  const palette =
    color === "red"
      ? { border: "border-red-200", bg: "bg-red-50", hover: "hover:bg-red-100/70" }
      : { border: "border-yellow-200", bg: "bg-yellow-50", hover: "hover:bg-yellow-100/70" };
  return displayDone
    ? `cursor-pointer ${palette.border} ${palette.bg} opacity-60`
    : `cursor-pointer ${palette.border} ${palette.bg} shadow-[0_1px_2px_rgba(0,0,0,0.03)] hover:-translate-y-0.5 hover:shadow-[0_8px_20px_rgba(0,0,0,0.06)] ${palette.hover}`;
}

function TaskRowContent({
  task,
  viewDateISO,
  onToggle,
  onDelete,
  onOpen,
  showOriginalDeadline = false,
  subdued = false,
  sortable = false,
  isDragging = false,
  dragHandleProps,
}: {
  task: Task;
  viewDateISO: string;
  onToggle: (id: string) => void;
  onDelete: (id: string) => void;
  onOpen: (task: Task) => void;
  showOriginalDeadline?: boolean;
  subdued?: boolean;
  sortable?: boolean;
  isDragging?: boolean;
  dragHandleProps?: Record<string, unknown>;
}) {
  const { showProjects, showCases } = useDisplaySettings();
  const displayDone = isTaskDoneOnViewDate(task, viewDateISO);
  return (
    <div
      onClick={() => onOpen(task)}
      className={`group flex w-full items-center gap-1.5 rounded-xl border px-2.5 py-1.5 transition-all duration-300 ${
        isDragging
          ? "z-50 scale-[1.04] border-blue-200/60 bg-white shadow-[0_20px_40px_rgba(0,0,0,0.12)] ring-1 ring-blue-200/40"
          : taskColorRowClasses(task.color, displayDone) ??
            (displayDone
              ? subdued
                ? "cursor-pointer border-black/[0.03] bg-gray-100/70 opacity-55"
                : "cursor-pointer border-black/[0.05] bg-black/[0.02] opacity-60"
              : subdued
                ? "cursor-pointer border-black/[0.03] bg-gray-100/50 hover:bg-gray-100/80"
                : "cursor-pointer border-black/[0.05] bg-white/90 shadow-[0_1px_2px_rgba(0,0,0,0.03)] hover:-translate-y-0.5 hover:shadow-[0_8px_20px_rgba(0,0,0,0.06)]")
      } ${sortable ? "select-none" : ""}`}
    >
      <button
        type="button"
        aria-label="並び替え"
        aria-hidden={!sortable}
        tabIndex={sortable ? 0 : -1}
        onClick={(e) => e.stopPropagation()}
        {...(sortable
          ? mergeDragHandleProps(dragHandleProps)
          : {
              className: TASK_DRAG_HANDLE_CLASS,
              style: { touchAction: "none" },
            })}
      >
        <Icon name="grip" className="h-3.5 w-3.5 shrink-0" />
      </button>

      <ThemedTaskCheckbox
        done={displayDone}
        size="md"
        onClick={(e) => {
          e.stopPropagation();
          onToggle(task.id);
        }}
        aria-label={displayDone ? "未完了に戻す" : "完了にする"}
      />

      <p
        className={`min-w-0 flex-1 truncate text-[12px] font-medium ${
          displayDone ? "text-gray-400" : subdued ? "text-gray-500" : "text-gray-900"
        }`}
      >
        {task.title}
      </p>
      {!subdued && showCases && task.caseId ? (
        <CaseNameTag caseId={task.caseId} muted={displayDone} />
      ) : !subdued && showProjects && task.project.trim() ? (
      <ProjectNameTag name={task.project} muted={displayDone} />
      ) : null}
      {isRangeTask(task) && (
        <span className="shrink-0 text-[10px] text-gray-400">{formatTaskPeriod(task)}</span>
      )}
      {showOriginalDeadline && !isRangeTask(task) && (
        <span className="shrink-0 text-[10px] text-gray-400">{formatMonthDay(task.date)}</span>
      )}

      {!displayDone && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onDelete(task.id);
          }}
          aria-label="削除"
          className="shrink-0 rounded-md p-1 text-gray-300 opacity-0 transition-opacity duration-150 hover:bg-rose-50 hover:text-rose-500 group-hover:opacity-100"
        >
          <Icon name="trash" className="h-3 w-3" />
        </button>
      )}
    </div>
  );
}

function SortableTaskRow({
  task,
  viewDateISO,
  onToggle,
  onDelete,
  onOpen,
  showOriginalDeadline = false,
  subdued = false,
}: {
  task: Task;
  viewDateISO: string;
  onToggle: (id: string) => void;
  onDelete: (id: string) => void;
  onOpen: (task: Task) => void;
  showOriginalDeadline?: boolean;
  subdued?: boolean;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: task.id });

  return (
    <div
      ref={setNodeRef}
      className="min-w-0"
      style={{
        transform: CSS.Transform.toString(transform),
        transition: isDragging ? undefined : transition,
        zIndex: isDragging ? 50 : undefined,
      }}
    >
      <TaskRowContent
        task={task}
        viewDateISO={viewDateISO}
        onToggle={onToggle}
        onDelete={onDelete}
        onOpen={onOpen}
        showOriginalDeadline={showOriginalDeadline}
        subdued={subdued}
        sortable
        isDragging={isDragging}
        dragHandleProps={{ ...attributes, ...listeners }}
      />
    </div>
  );
}

function SortableTaskList({
  list,
  viewDateISO,
  sensors,
  onDragEnd,
  onToggle,
  onDelete,
  onOpen,
  showOriginalDeadline = false,
  sortable = true,
  subdued = false,
}: {
  list: Task[];
  viewDateISO: string;
  sensors: ReturnType<typeof useSensors>;
  onDragEnd: (event: DragEndEvent) => void;
  onToggle: (id: string) => void;
  onDelete: (id: string) => void;
  onOpen: (task: Task) => void;
  showOriginalDeadline?: boolean;
  sortable?: boolean;
  subdued?: boolean;
}) {
  const listClass = "flex flex-col gap-1 lg:grid lg:grid-cols-2 lg:gap-1";

  if (!sortable) {
    return (
      <div className={listClass}>
        {list.map((task) => (
          <TaskRowContent
            key={task.id}
            task={task}
            viewDateISO={viewDateISO}
            onToggle={onToggle}
            onDelete={onDelete}
            onOpen={onOpen}
            showOriginalDeadline={showOriginalDeadline}
            subdued={subdued}
          />
        ))}
      </div>
    );
  }

  return (
    <DndContext sensors={sensors} collisionDetection={closestCorners} onDragEnd={onDragEnd}>
      <SortableContext items={list.map((t) => t.id)} strategy={rectSortingStrategy}>
        <div className={listClass}>
          {list.map((task) => (
            <SortableTaskRow
              key={task.id}
              task={task}
              viewDateISO={viewDateISO}
              onToggle={onToggle}
              onDelete={onDelete}
              onOpen={onOpen}
              showOriginalDeadline={showOriginalDeadline}
              subdued={subdued}
            />
          ))}
        </div>
      </SortableContext>
    </DndContext>
  );
}

/** True when `activeRect` has ended up after `overRect` in reading order. */
function isAfterInReadingOrder(activeRect: ClientRect, overRect: ClientRect) {
  const dy =
    activeRect.top + activeRect.height / 2 - (overRect.top + overRect.height / 2);
  // Rows further apart than half a row are unambiguously above/below; within
  // that band they are side by side in the two-column desktop grid, so the
  // horizontal centres decide instead.
  if (Math.abs(dy) > overRect.height / 2) return dy > 0;
  return activeRect.left + activeRect.width / 2 > overRect.left + overRect.width / 2;
}

/** Lists rendered through SortableTaskList; today/overdue have their own component. */
type TaskDragScope = "upcoming" | "private-upcoming";

type TodayOverdueSection = "today" | "overdue";
type TodayOverdueIds = Record<TodayOverdueSection, string[]>;

function sectionContaining(lists: TodayOverdueIds, id: string): TodayOverdueSection | null {
  if (lists.today.includes(id)) return "today";
  if (lists.overdue.includes(id)) return "overdue";
  return null;
}

/**
 * Renders the "today" and "overdue" task sections — two sortable containers
 * split by a divider — under one DndContext, following dnd-kit's multiple-
 * containers pattern so an overdue task can be dragged up into the today list
 * and placed anywhere in it.
 *
 * While a drag is in flight the rows are laid out from a local copy of the two
 * id lists. The moment an overdue row crosses into the today section it is
 * moved into the today list there, so from then on it sorts exactly like a
 * today row: the rows around it make room, the end of the list is reachable,
 * and what the preview shows is what the drop commits. Nothing is persisted
 * until the drop, which resolves the final position from that same local copy.
 *
 * Today rows can't be dragged down into the overdue section — that would mean
 * pushing their deadline into the past — so that direction stays inert.
 */
function TodayAndOverdueTaskList({
  todayTasks,
  overdueTasks,
  viewDateISO,
  sensors,
  onToggle,
  onDelete,
  onOpen,
  onReorderToday,
  onReorderOverdue,
  onMoveToToday,
  subdued = false,
}: {
  todayTasks: Task[];
  overdueTasks: Task[];
  viewDateISO: string;
  sensors: ReturnType<typeof useSensors>;
  onToggle: (id: string) => void;
  onDelete: (id: string) => void;
  onOpen: (task: Task) => void;
  onReorderToday: (taskId: string, index: number) => void;
  onReorderOverdue: (taskId: string, index: number) => void;
  onMoveToToday: (taskId: string, index: number) => void;
  subdued?: boolean;
}) {
  const listClass = "flex flex-col gap-1 lg:grid lg:grid-cols-2 lg:gap-1";

  const committedLists = useMemo<TodayOverdueIds>(
    () => ({ today: todayTasks.map((t) => t.id), overdue: overdueTasks.map((t) => t.id) }),
    [todayTasks, overdueTasks],
  );
  const taskById = useMemo(
    () => new Map([...todayTasks, ...overdueTasks].map((t) => [t.id, t])),
    [todayTasks, overdueTasks],
  );

  const [dragLists, setDragLists] = useState<TodayOverdueIds | null>(null);
  const dragOriginRef = useRef<TodayOverdueSection | null>(null);
  // Moving a row between sections reflows both of them, which can briefly
  // report the section it just left as "over" again; ignore cross-section
  // moves until the new layout has been painted and re-measured.
  const settlingRef = useRef(false);
  const lists = dragLists ?? committedLists;

  useEffect(() => {
    if (!settlingRef.current) return;
    const frame = requestAnimationFrame(() => {
      settlingRef.current = false;
    });
    return () => cancelAnimationFrame(frame);
  }, [dragLists]);

  const endDrag = () => {
    setDragLists(null);
    dragOriginRef.current = null;
    settlingRef.current = false;
  };

  const handleDragStart = ({ active }: DragStartEvent) => {
    dragOriginRef.current = sectionContaining(committedLists, String(active.id));
    setDragLists(committedLists);
  };

  const handleDragOver = ({ active, over }: DragOverEvent) => {
    if (!over || !dragLists || settlingRef.current) return;
    if (dragOriginRef.current !== "overdue") return;

    const activeId = String(active.id);
    const overId = String(over.id);
    const from = sectionContaining(dragLists, activeId);
    const to = sectionContaining(dragLists, overId);
    if (!from || !to || from === to) return;

    // Enter the other section beside the row being hovered, on whichever side
    // of it the dragged row's centre has reached.
    const activeRect = active.rect.current.translated;
    const after = !!activeRect && isAfterInReadingOrder(activeRect, over.rect);
    const target = [...dragLists[to]];
    target.splice(target.indexOf(overId) + (after ? 1 : 0), 0, activeId);

    settlingRef.current = true;
    setDragLists({
      ...dragLists,
      [from]: dragLists[from].filter((id) => id !== activeId),
      [to]: target,
    } as TodayOverdueIds);
  };

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    const current = dragLists;
    const origin = dragOriginRef.current;
    endDrag();
    if (!over || !current || !origin) return;

    const activeId = String(active.id);
    const section = sectionContaining(current, activeId);
    if (!section) return;

    // Same semantics as arrayMove: dropping on a row of the active row's
    // section takes that row's slot; anywhere else leaves it where it is.
    const list = current[section];
    const overIndex = list.indexOf(String(over.id));
    const index = overIndex === -1 ? list.indexOf(activeId) : overIndex;

    if (section !== origin) {
      onMoveToToday(activeId, index);
    } else if (committedLists[section].indexOf(activeId) !== index) {
      (section === "today" ? onReorderToday : onReorderOverdue)(activeId, index);
    }
  };

  const renderRow = (id: string, inOverdue: boolean) => {
    const task = taskById.get(id);
    if (!task) return null;
    return (
      <SortableTaskRow
        key={id}
        task={task}
        viewDateISO={viewDateISO}
        onToggle={onToggle}
        onDelete={onDelete}
        onOpen={onOpen}
        showOriginalDeadline={inOverdue}
        subdued={subdued}
      />
    );
  };

  // Keyed to the committed lists so the divider doesn't jump mid-drag when
  // the only overdue row is pulled up into the today list.
  const showDivider = committedLists.today.length > 0 && committedLists.overdue.length > 0;

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDragEnd={handleDragEnd}
      onDragCancel={endDrag}
    >
      {lists.today.length > 0 && (
        <SortableContext items={lists.today} strategy={rectSortingStrategy}>
          <div className={listClass}>{lists.today.map((id) => renderRow(id, false))}</div>
        </SortableContext>
      )}
      {(lists.overdue.length > 0 || showDivider) && (
        <div className={showDivider ? "mt-2 border-t border-black/[0.04] pt-2" : ""}>
          <SortableContext items={lists.overdue} strategy={rectSortingStrategy}>
            <div className={listClass}>{lists.overdue.map((id) => renderRow(id, true))}</div>
          </SortableContext>
        </div>
      )}
    </DndContext>
  );
}

/* ─── Calendar Widget ─── */

function CalendarWidget({
  tasks,
  selectedDate,
  onSelectDate,
  onShiftMonth,
}: {
  tasks: Task[];
  selectedDate: string;
  onSelectDate: (iso: string) => void;
  /**
   * When given (private mode), ＜/＞ move the selected date by a month
   * instead of only paging this widget, so the month calendar follows.
   */
  onShiftMonth?: (delta: number) => void;
}) {
  const selected = new Date(selectedDate + "T12:00:00");
  const [viewDate, setViewDate] = useState(() => selected);
  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();
  const grid = getCalendarGrid(year, month);
  const monthLabel = new Intl.DateTimeFormat("ja-JP", {
    year: "numeric",
    month: "long",
  }).format(viewDate);
  const weekdays = ["日", "月", "火", "水", "木", "金", "土"];

  const tasksByDate = useMemo(() => buildSingleDayTasksByDate(tasks), [tasks]);

  const goPrev = () => (onShiftMonth ? onShiftMonth(-1) : setViewDate(new Date(year, month - 1, 1)));
  const goNext = () => (onShiftMonth ? onShiftMonth(1) : setViewDate(new Date(year, month + 1, 1)));
  const goToday = () => {
    const today = todayISO();
    onSelectDate(today);
    setViewDate(new Date(today + "T12:00:00"));
  };

  useEffect(() => {
    setViewDate(new Date(selectedDate + "T12:00:00"));
  }, [selectedDate]);

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <button
          type="button"
          onClick={goPrev}
          aria-label="前の月"
          className="flex h-6 w-6 items-center justify-center rounded-md text-gray-400 hover:bg-gray-50"
        >
          <Icon name="chevronLeft" className="h-3.5 w-3.5" />
        </button>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={goToday}
            className="rounded-md px-1.5 py-0.5 text-[11px] font-medium text-[var(--gyokan-accent2)] hover:bg-blue-50"
          >
            今日
          </button>
          <span className="text-[12px] font-semibold text-gray-800">{monthLabel}</span>
        </div>
        <button
          type="button"
          onClick={goNext}
          aria-label="次の月"
          className="flex h-6 w-6 items-center justify-center rounded-md text-gray-400 hover:bg-gray-50"
        >
          <Icon name="chevronRight" className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="mb-0.5 grid grid-cols-7 gap-0">
        {weekdays.map((d) => (
          <div
            key={d}
            className={`py-0.5 text-center text-[10px] font-medium leading-none ${
              d === "日" ? "text-rose-400" : d === "土" ? "text-blue-400" : "text-gray-400"
            }`}
          >
            {d}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-0">
        {grid.map((cell, i) => {
          const cellIso = getGridCellIso(year, month, i);
          const isToday = cellIso === todayISO();
          const isSelected = cellIso === selectedDate;
          const hasTask = (tasksByDate.get(cellIso) ?? []).length > 0;
          const dayOfWeek = i % 7;
          const dayInfo = cell.inMonth ? getJapaneseCalendarDay(cellIso) : null;

          return (
            <button
              key={`${i}-${cell.day}-${cell.inMonth}`}
              type="button"
              onClick={() => onSelectDate(cellIso)}
              title={dayInfo?.label}
              className={`relative flex min-h-7 flex-col items-center justify-start rounded-md px-0.5 py-0.5 text-center transition-all duration-200 ${calendarDayCellClass(dayOfWeek, cell.inMonth, isSelected, isToday)}`}
            >
              <span
                className={`text-[11px] font-medium leading-none ${calendarDayNumberClass(dayOfWeek, cell.inMonth, isSelected, isToday, dayInfo)}`}
              >
                {cell.day}
              </span>
              {dayInfo && cell.inMonth && (
                <span
                  className={`mt-0.5 max-w-full truncate text-[6px] leading-none ${
                    dayInfo.kind === "holiday"
                      ? "font-medium text-rose-600"
                      : "font-medium text-gray-500"
                  }`}
                >
                  {dayInfo.label}
                </span>
              )}
              {hasTask && !isSelected && (
                <span className="absolute bottom-0 left-1/2 h-0.5 w-0.5 -translate-x-1/2 rounded-full bg-blue-500" />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Selected day’s week plus the following week (2 weeks). */
function getPeekWeekStartIndex(selectedISO: string, year: number, month: number) {
  const selected = new Date(selectedISO + "T12:00:00");
  const weekStart = new Date(selected);
  weekStart.setDate(weekStart.getDate() - weekStart.getDay());
  const anchorISO = isoDate(weekStart);

  const grid = getCalendarGrid(year, month);
  for (let i = 0; i < grid.length; i++) {
    if (getGridCellIso(year, month, i) === anchorISO) {
      return Math.floor(i / 7) * 7;
    }
  }
  for (let i = 0; i < grid.length; i++) {
    if (getGridCellIso(year, month, i) >= anchorISO) {
      return Math.floor(i / 7) * 7;
    }
  }
  return 0;
}

function getMonthWeekCount(year: number, month: number) {
  return Math.ceil(getCalendarGrid(year, month).length / 7);
}

function getMonthIndexInRange(iso: string, months: { year: number; month: number }[]) {
  const d = new Date(iso + "T12:00:00");
  return months.findIndex(({ year, month }) => year === d.getFullYear() && month === d.getMonth());
}

function MobileCalendarDayCell({
  cell,
  cellIndex,
  year,
  month,
  selectedDate,
  dayTasks,
  bands,
  bandLanes,
  hiddenBands,
  onSelect,
}: {
  cell: CalendarCell;
  cellIndex: number;
  year: number;
  month: number;
  selectedDate: string;
  dayTasks: Task[];
  /** Range-task bands whose segment in this week starts on this day; drawn from here to the right. */
  bands: WeekBand<Task>[];
  /** Lanes the week's bands take up on this day — that much room is kept free under the day number. */
  bandLanes: number;
  /** Bands covering this day that didn't fit; counted in "+n". */
  hiddenBands: number;
  onSelect: (iso: string) => void;
}) {
  const { colors } = useProjectColors();
  const cellIso = getGridCellIso(year, month, cellIndex);
  const isSelected = cellIso === selectedDate;
  const isToday = cellIso === todayISO();
  const dayOfWeek = cellIndex % 7;
  const dayInfo = cell.inMonth ? getJapaneseCalendarDay(cellIso) : null;
  const rokuyou = cell.inMonth ? getRokuyou(cellIso) : null;
  // Band lanes, the holiday line and single-day chips share the same slots.
  const slots = calendarDaySlots(dayInfo);
  const preview = dayTasks.slice(0, Math.max(0, slots - bandLanes));
  const overflow = dayTasks.length - preview.length + hiddenBands;

  return (
    <button
      type="button"
      onClick={() => onSelect(cellIso)}
      className={`relative flex flex-col border-b border-r border-black/[0.04] p-0.5 text-left transition-colors ${mobileCalendarDayCellClass(dayOfWeek, cell.inMonth, isSelected, isToday)}`}
      style={{ height: CALENDAR_CELL_ROW_H, touchAction: "pan-x" }}
    >
      {/* The date row: the 7px 六曜 (as in the private calendar) sits beside
          the 11px date and never makes the row taller, so the bands and
          chips below keep their room. It truncates before overflowing. */}
      <span className="flex shrink-0 items-center gap-0.5">
        <span
          className={`shrink-0 px-0.5 text-[11px] font-semibold leading-none ${mobileCalendarDayNumberClass(dayOfWeek, cell.inMonth, isSelected, isToday, dayInfo)}`}
        >
          {cell.day}
        </span>
        {rokuyou && (
          <span className="min-w-0 truncate text-[7px] font-medium leading-none text-gray-400">{rokuyou}</span>
        )}
      </span>
      {bands.map((band) => {
        const span = band.endCol - band.startCol + 1;
        const insetLeft = band.continuesBefore ? 0 : 1;
        const insetRight = band.continuesAfter ? 0 : 1;
        return (
          <span
            key={band.item.id}
            className="pointer-events-none absolute z-[1] overflow-hidden whitespace-nowrap px-0.5 text-[8px] leading-[11px]"
            style={{
              ...calendarBandStyle(band.item, getProjectColor(colors[band.item.project]).accent),
              top: CALENDAR_BAND_TOP + band.lane * CALENDAR_BAND_PITCH,
              left: insetLeft,
              height: CALENDAR_BAND_H,
              // 100% is this cell's padding box, which excludes its 1px right
              // border; add those borders back for the cells the band crosses.
              width: `calc(${span} * 100% + ${span - 1}px - ${insetLeft + insetRight}px)`,
              borderTopLeftRadius: band.continuesBefore ? 0 : 2,
              borderBottomLeftRadius: band.continuesBefore ? 0 : 2,
              borderTopRightRadius: band.continuesAfter ? 0 : 2,
              borderBottomRightRadius: band.continuesAfter ? 0 : 2,
            }}
            title={band.item.title}
          >
            {band.item.title}
          </span>
        );
      })}
      {bandLanes > 0 && (
        <span
          aria-hidden
          className="shrink-0"
          style={{ height: bandLanes * CALENDAR_BAND_PITCH, marginTop: CALENDAR_BAND_TOP - 13 }}
        />
      )}
      {preview.length === 0 && overflow > 0 && (
        <CalendarOverflowBadge count={overflow} className="absolute bottom-0.5 right-0.5" />
      )}
      {dayInfo && (
        <span
          className={`mt-0.5 shrink-0 truncate px-0.5 text-[7px] leading-[9px] ${
            dayInfo.kind === "holiday"
              ? "font-medium text-rose-600"
              : "font-medium text-gray-500"
          }`}
          title={dayInfo.label}
        >
          {dayInfo.label}
        </span>
      )}
      {preview.length > 0 && (
        <div className="mt-0.5 flex min-h-0 flex-1 flex-col gap-px overflow-hidden">
          {preview.map((task, i) => {
            const taskColor = getProjectColor(colors[task.project]);
            const displayDone = isTaskDoneOnViewDate(task, cellIso);
            return (
            <span
              key={task.id}
              className="relative overflow-hidden whitespace-nowrap rounded-[2px] px-px py-[0.8px] text-[8px] leading-[10px]"
              style={
                displayDone
                  ? { backgroundColor: "rgba(229, 231, 235, 0.9)", color: "rgb(156, 163, 175)" }
                  : { backgroundColor: `${taskColor.accent}E6`, color: "#ffffff" }
              }
              title={task.title}
            >
              {truncateCalendarTaskTitle(task.title)}
              {overflow > 0 && i === preview.length - 1 && (
                <CalendarOverflowBadge count={overflow} className="absolute -bottom-px -right-px" />
              )}
            </span>
            );
          })}
        </div>
      )}
    </button>
  );
}

function MobileCalendarWidget({
  tasks,
  selectedDate,
  onSelectDate,
  peekMode,
  peekResetSignal = 0,
}: {
  tasks: Task[];
  selectedDate: string;
  onSelectDate: (iso: string) => void;
  peekMode: boolean;
  peekResetSignal?: number;
}) {
  const weekdays = ["日", "月", "火", "水", "木", "金", "土"];
  const [peekEngaged, setPeekEngaged] = useState(!peekMode);
  const horizontalRef = useRef<HTMLDivElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const peekSuppressClickRef = useRef(false);
  const lastScrolledMonthRef = useRef<string | null>(null);
  const gestureStartMonthIdxRef = useRef(0);
  const gestureStartScrollLeftRef = useRef(0);
  const gestureDeltaXRef = useRef(0);
  const isSnappingRef = useRef(false);
  const isPeekRef = useRef(false);
  // Set while a swipe-driven smooth scroll-to-month is in flight (from
  // touchend to scroll settle). The month index that drives the shell's
  // height is only committed once that settles, so the height never
  // animates mid-swipe — see commitPendingHeightIdx below.
  const pendingVisibleIdxRef = useRef<number | null>(null);
  const pendingSettleTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isPeek = peekMode && !peekEngaged;
  isPeekRef.current = isPeek;
  const PEEK_WEEKS = 2;
  const PEEK_GRID_H = CALENDAR_CELL_ROW_H * PEEK_WEEKS;
  const PEEK_HEADER_H = 58;
  const MONTH_PANEL_Y_PAD = 16;
  const PEEK_WRAP_H = PEEK_HEADER_H + PEEK_GRID_H + MONTH_PANEL_Y_PAD;
  const SWIPE_MONTH_THRESHOLD_PX = 8;
  const TAP_SLOP_PX = 10;
  // Fraction of the calendar's width a swipe must cross to commit to the
  // next/previous month; short of this it bounces back to the current one.
  const SWIPE_COMMIT_RATIO = 0.3;

  const calendarAnchorISO = useMemo(() => {
    const d = new Date(selectedDate + "T12:00:00");
    return isoDate(new Date(d.getFullYear(), d.getMonth(), 1));
  }, [selectedDate.slice(0, 7)]);

  const months = useMemo(() => buildMonthRange(calendarAnchorISO, 12, 12), [calendarAnchorISO]);
  const tasksByDate = useMemo(() => buildCalendarSingleTasksByDate(tasks), [tasks]);

  // Range tasks are drawn as bands, laid out per week row of each month
  // panel. Holidays only show on in-month days, so the same calendar week can
  // have different lane room in two neighbouring panels — hence per panel.
  const bandLayoutsByMonth = useMemo(() => {
    const inputs: BandInput<Task>[] = tasks.filter(isRangeTask).map((task) => {
      // A completed range task shows only on the day it was completed — even
      // when that falls after its period ended — as a one-day band.
      const completed = task.done ? getTaskCompletedDate(task) : null;
      return {
        item: task,
        order: task.sortOrder,
        isVisibleOn: (iso: string) =>
          completed ? iso === completed : isRangeTaskVisibleOnViewDate(task, iso),
      };
    });
    const map = new Map<string, WeekBandLayout<Task>[]>();
    for (const { year, month } of months) {
      const grid = getCalendarGrid(year, month);
      const weeks: WeekBandLayout<Task>[] = [];
      for (let start = 0; start < grid.length; start += 7) {
        const days = Array.from({ length: 7 }, (_, c) => getGridCellIso(year, month, start + c));
        const inWeek = inputs.filter((input) => days.some(input.isVisibleOn));
        const capacity = days.map((iso, c) =>
          calendarDaySlots(grid[start + c]!.inMonth ? getJapaneseCalendarDay(iso) : null),
        );
        weeks.push(layoutWeekBands(days, inWeek, capacity));
      }
      map.set(`${year}-${month}`, weeks);
    }
    return map;
  }, [tasks, months]);

  const [visibleMonthIdx, setVisibleMonthIdx] = useState(12);

  const displayMonth = months[visibleMonthIdx];
  const displayMonthKey = displayMonth
    ? `${displayMonth.year}-${String(displayMonth.month + 1).padStart(2, "0")}`
    : "";

  const getMonthIndexFromScroll = useCallback(() => {
    const strip = horizontalRef.current;
    if (!strip || strip.clientWidth <= 0) return 0;
    return Math.round(strip.scrollLeft / strip.clientWidth);
  }, []);

  // Instantly (no CSS transition) commits the month index that drives the
  // shell's height, once a swipe-driven scroll has actually settled.
  const commitPendingHeightIdx = useCallback(() => {
    if (pendingSettleTimeoutRef.current) {
      clearTimeout(pendingSettleTimeoutRef.current);
      pendingSettleTimeoutRef.current = null;
    }
    const idx = pendingVisibleIdxRef.current;
    isSnappingRef.current = false;
    if (idx == null) return;
    pendingVisibleIdxRef.current = null;
    const shell = shellRef.current;
    if (shell) shell.style.transition = "none";
    setVisibleMonthIdx(idx);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (shell) shell.style.transition = "";
      });
    });
  }, []);

  const scrollToMonthIndex = useCallback(
    (idx: number, behavior: ScrollBehavior = "auto") => {
      const strip = horizontalRef.current;
      if (!strip || strip.clientWidth <= 0) return;
      const clamped = Math.max(0, Math.min(months.length - 1, idx));
      const left = clamped * strip.clientWidth;
      if (behavior === "smooth") {
        // Height must not animate mid-swipe: defer committing the index
        // (and the height it drives) until the scroll actually settles —
        // via the native `scrollend` event, with a timeout fallback for
        // browsers that don't fire it.
        pendingVisibleIdxRef.current = clamped;
        if (pendingSettleTimeoutRef.current) clearTimeout(pendingSettleTimeoutRef.current);
        pendingSettleTimeoutRef.current = setTimeout(commitPendingHeightIdx, 500);
        strip.scrollTo({ left, behavior: "smooth" });
      } else {
        pendingVisibleIdxRef.current = null;
        setVisibleMonthIdx(clamped);
        strip.scrollLeft = left;
      }
    },
    [months.length, commitPendingHeightIdx],
  );

  const scrollToMonth = useCallback(
    (iso: string, behavior: ScrollBehavior = "auto") => {
      const idx = getMonthIndexInRange(iso, months);
      if (idx < 0) return;
      scrollToMonthIndex(idx, behavior);
    },
    [months, scrollToMonthIndex],
  );

  // Below this fraction of the calendar's width, a swipe bounces back to
  // the current month instead of committing to the next/previous one.
  const resolveGestureTargetMonth = useCallback(() => {
    const strip = horizontalRef.current;
    if (!strip) return gestureStartMonthIdxRef.current;

    const startIdx = gestureStartMonthIdxRef.current;
    const touchDx = gestureDeltaXRef.current;
    const threshold = Math.max(40, strip.clientWidth * SWIPE_COMMIT_RATIO);

    if (Math.abs(touchDx) < threshold) return startIdx;

    const dir = touchDx > 0 ? 1 : -1;
    return Math.max(0, Math.min(months.length - 1, startIdx + dir));
  }, [months.length]);

  const snapToGestureMonth = useCallback(
    (behavior: ScrollBehavior = "smooth") => {
      if (isSnappingRef.current) return;
      isSnappingRef.current = true;
      const targetIdx = resolveGestureTargetMonth();
      if (peekMode && !peekEngaged) {
        setPeekEngaged(true);
      }
      requestAnimationFrame(() => {
        scrollToMonthIndex(targetIdx, behavior);
      });
    },
    [peekMode, peekEngaged, resolveGestureTargetMonth, scrollToMonthIndex],
  );

  const goToday = useCallback(() => {
    const today = todayISO();
    onSelectDate(today);
    const todayMonth = today.slice(0, 7);
    const idx = months.findIndex(
      ({ year, month }) =>
        `${year}-${String(month + 1).padStart(2, "0")}` === todayMonth,
    );
    if (peekMode) {
      setPeekEngaged(false);
    } else {
      lastScrolledMonthRef.current = null;
    }
    if (idx >= 0) {
      requestAnimationFrame(() => scrollToMonthIndex(idx));
    }
  }, [onSelectDate, peekMode, months, scrollToMonthIndex]);

  useLayoutEffect(() => {
    const idx = getMonthIndexInRange(calendarAnchorISO, months);
    if (idx < 0) return;
    setVisibleMonthIdx(idx);
    scrollToMonthIndex(idx, "auto");
  }, [calendarAnchorISO, months, scrollToMonthIndex]);

  useLayoutEffect(() => {
    if (isPeek) {
      lastScrolledMonthRef.current = null;
    }
    const monthKey = calendarAnchorISO.slice(0, 7);
    if (!isPeek && lastScrolledMonthRef.current === monthKey) return;
    scrollToMonth(calendarAnchorISO);
    if (!isPeek) {
      lastScrolledMonthRef.current = monthKey;
    }
  }, [isPeek, calendarAnchorISO, scrollToMonth]);

  useEffect(() => {
    if (peekMode) {
      setPeekEngaged(false);
    } else {
      setPeekEngaged(true);
    }
  }, [peekMode]);

  useEffect(() => {
    if (peekMode) {
      setPeekEngaged(false);
    }
  }, [peekMode, selectedDate]);

  useEffect(() => {
    if (!peekMode || peekResetSignal <= 0) return;
    setPeekEngaged(false);
    lastScrolledMonthRef.current = null;
  }, [peekMode, peekResetSignal]);

  const handleDaySelect = (cellIso: string) => {
    if (peekSuppressClickRef.current) return;
    if (peekMode) {
      setPeekEngaged(false);
    }
    onSelectDate(cellIso);
  };

  useEffect(() => {
    const strip = horizontalRef.current;
    if (!strip) return;

    let touchStartX = 0;
    let touchStartY = 0;
    let tracking = false;
    let didDrag = false;
    const onTouchStart = (e: TouchEvent) => {
      touchStartX = e.touches[0]?.clientX ?? 0;
      touchStartY = e.touches[0]?.clientY ?? 0;
      tracking = true;
      didDrag = false;
      peekSuppressClickRef.current = false;
      gestureDeltaXRef.current = 0;
      gestureStartMonthIdxRef.current = getMonthIndexFromScroll();
      gestureStartScrollLeftRef.current = strip.scrollLeft;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!tracking) return;

      const x = e.touches[0]?.clientX ?? 0;
      const y = e.touches[0]?.clientY ?? 0;
      const dx = touchStartX - x;
      const dy = touchStartY - y;

      if (Math.abs(dx) <= 2 && Math.abs(dy) <= 2) return;

      if (Math.abs(dx) >= Math.abs(dy) && Math.abs(dx) >= TAP_SLOP_PX) {
        didDrag = true;
        gestureDeltaXRef.current = dx;
        peekSuppressClickRef.current = true;
      }
    };

    const onTouchEnd = () => {
      if (!tracking) return;
      tracking = false;

      if (didDrag && Math.abs(gestureDeltaXRef.current) >= SWIPE_MONTH_THRESHOLD_PX) {
        snapToGestureMonth("smooth");
        window.setTimeout(() => {
          peekSuppressClickRef.current = false;
        }, 300);
      } else {
        peekSuppressClickRef.current = false;
      }
    };

    const onPointerDown = () => {
      gestureStartMonthIdxRef.current = getMonthIndexFromScroll();
      gestureStartScrollLeftRef.current = strip.scrollLeft;
      gestureDeltaXRef.current = 0;
      isSnappingRef.current = false;
    };

    strip.addEventListener("pointerdown", onPointerDown, { passive: true });
    strip.addEventListener("touchstart", onTouchStart, { passive: true });
    strip.addEventListener("touchmove", onTouchMove, { passive: true });
    const onScrollEnd = () => {
      if (tracking) return;
      if (pendingVisibleIdxRef.current != null) {
        // The swipe-driven smooth scroll just settled — commit the height
        // it drives now, instantly (no transition).
        commitPendingHeightIdx();
        return;
      }
      if (isPeekRef.current || isSnappingRef.current) return;
      const idx = getMonthIndexFromScroll();
      scrollToMonthIndex(idx, "smooth");
    };

    strip.addEventListener("touchend", onTouchEnd, { passive: true });
    strip.addEventListener("touchcancel", onTouchEnd, { passive: true });
    strip.addEventListener("scrollend", onScrollEnd);

    return () => {
      strip.removeEventListener("pointerdown", onPointerDown);
      strip.removeEventListener("touchstart", onTouchStart);
      strip.removeEventListener("touchmove", onTouchMove);
      strip.removeEventListener("touchend", onTouchEnd);
      strip.removeEventListener("touchcancel", onTouchEnd);
      strip.removeEventListener("scrollend", onScrollEnd);
    };
  }, [getMonthIndexFromScroll, scrollToMonthIndex, snapToGestureMonth, commitPendingHeightIdx]);

  const renderDayButton = (
    cell: CalendarCell,
    cellIndex: number,
    year: number,
    month: number,
  ) => {
    const cellIso = getGridCellIso(year, month, cellIndex);
    const dayTasks = tasksByDate.get(cellIso) ?? [];
    const col = cellIndex % 7;
    const week = bandLayoutsByMonth.get(`${year}-${month}`)?.[Math.floor(cellIndex / 7)];

  return (
      <MobileCalendarDayCell
        key={`${year}-${month}-${cellIndex}-${cell.day}-${cell.inMonth}`}
        cell={cell}
        cellIndex={cellIndex}
        year={year}
        month={month}
        selectedDate={selectedDate}
        dayTasks={dayTasks}
        bands={week?.bands.filter((band) => band.startCol === col) ?? []}
        bandLanes={week?.lanesUsed[col] ?? 0}
        hiddenBands={week?.hiddenCount[col] ?? 0}
        onSelect={handleDaySelect}
      />
    );
  };

  const weekdayHeader = (year: number, month: number) => (
    <div data-weekday-header className="grid grid-cols-7 border-b border-black/[0.04]">
      {weekdays.map((d) => (
        <div
          key={`${year}-${month}-${d}`}
          className={`py-1.5 text-center text-[11px] font-medium ${
            d === "日" ? "text-rose-400" : d === "土" ? "text-blue-400" : "text-gray-400"
          }`}
        >
          {d}
        </div>
      ))}
    </div>
  );

  const renderMonthHeader = (year: number, month: number, monthLabel: string) => (
    <div data-month-header className="relative mb-1 flex items-center justify-between px-2">
      <span className="text-[16px] font-semibold text-gray-900">{monthLabel}</span>
        <button
          type="button"
        onClick={goToday}
        aria-label="今日へ"
        className="relative z-10 rounded-lg px-2 py-0.5 text-[13px] font-medium text-[var(--gyokan-accent2)] hover:bg-blue-50"
      >
        今日
        </button>
      <span className="pointer-events-none absolute right-12 top-1/2 -translate-y-1/2 select-none text-[4.5rem] font-bold leading-none text-gray-100">
        {month + 1}
      </span>
      </div>
  );

  const renderDayGrid = (year: number, month: number, grid: CalendarCell[]) => (
    <div className="grid grid-cols-7 border-l border-t border-black/[0.04]" style={{ touchAction: "pan-x" }}>
      {grid.map((cell, i) => renderDayButton(cell, i, year, month))}
    </div>
  );

  const visibleMonth = months[visibleMonthIdx];
  const visibleWeekCount = visibleMonth
    ? getMonthWeekCount(visibleMonth.year, visibleMonth.month)
    : 5;
  const engagedWrapH =
    PEEK_HEADER_H + visibleWeekCount * CALENDAR_CELL_ROW_H + MONTH_PANEL_Y_PAD;
  const calendarShellH = isPeek ? PEEK_WRAP_H : engagedWrapH;

  return (
    <div
      ref={shellRef}
      data-mobile-calendar
      className="relative overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-black/[0.04] transition-[height,max-height] duration-300 ease-out"
      style={{
        height: `${calendarShellH}px`,
        maxHeight: `${calendarShellH}px`,
        touchAction: "pan-x pinch-zoom",
        overscrollBehavior: "contain",
      }}
    >
      <div
        ref={horizontalRef}
        className={`flex h-full w-full overscroll-contain scrollbar-none ${
          isPeek ? "overflow-x-hidden" : "overflow-x-auto"
        }`}
        style={{
          WebkitOverflowScrolling: "touch",
          touchAction: isPeek ? "pan-y pinch-zoom" : "pan-x pinch-zoom",
        }}
      >
        {months.map(({ year, month }, monthIdx) => {
          const grid = getCalendarGrid(year, month);
          const monthKey = `${year}-${String(month + 1).padStart(2, "0")}`;
          const isFocusMonth = monthKey === displayMonthKey;
          const monthPanelBg = monthIdx % 2 === 0 ? "bg-white" : "bg-gray-50";
          const weekCount = getMonthWeekCount(year, month);
          const peekRowOffset =
            isPeek && isFocusMonth
              ? Math.floor(getPeekWeekStartIndex(selectedDate, year, month) / 7) *
                CALENDAR_CELL_ROW_H
              : 0;
          const fullGridH = weekCount * CALENDAR_CELL_ROW_H;
          const monthLabel = new Intl.DateTimeFormat("ja-JP", {
            year: "numeric",
            month: "long",
          }).format(new Date(year, month, 1));

          return (
            <div
              key={`${year}-${month}`}
              className={`box-border h-full min-w-full flex-[0_0_100%] shrink-0 overflow-hidden px-0.5 py-2 ${monthPanelBg}`}
            >
              {renderMonthHeader(year, month, monthLabel)}
              {weekdayHeader(year, month)}
              <div
                data-calendar-grid-clip
                className="overflow-hidden transition-[height] duration-300 ease-out"
                style={
                  isPeek && isFocusMonth
                    ? { height: `${PEEK_GRID_H}px` }
                    : { height: `${fullGridH}px` }
                }
              >
                <div
                  data-calendar-grid-inner
                  className="will-change-transform transition-transform duration-300 ease-out"
                  style={
                    isPeek && isFocusMonth && peekRowOffset > 0
                      ? { transform: `translateY(-${peekRowOffset}px)` }
                      : undefined
                  }
                >
                  {renderDayGrid(year, month, grid)}
          </div>
      </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function DailyMemoEditor({
  date,
  body: serverBody,
  onSave,
  placeholder = "メモを書き込む…",
}: {
  date: string;
  body: string;
  onSave: (date: string, body: string) => Promise<boolean>;
  placeholder?: string;
}) {
  const [body, setBody] = useState(serverBody);
  const dateRef = useRef(date);
  const baselineRef = useRef(serverBody);
  const bodyRef = useRef(serverBody);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  bodyRef.current = body;

  const resizeTextarea = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, []);

  useEffect(() => {
    if (date !== dateRef.current) {
      dateRef.current = date;
      setBody(serverBody);
      baselineRef.current = serverBody;
      return;
    }
    if (bodyRef.current === baselineRef.current && serverBody !== baselineRef.current) {
      setBody(serverBody);
      baselineRef.current = serverBody;
    }
  }, [date, serverBody]);

  useEffect(() => {
    resizeTextarea();
  }, [body, resizeTextarea]);

  const flush = useCallback(async () => {
    if (bodyRef.current === baselineRef.current) return;
    const ok = await onSave(date, bodyRef.current);
    if (ok) {
      baselineRef.current = bodyRef.current;
    }
  }, [date, onSave]);

  useEffect(() => {
    if (body === baselineRef.current) return;
    const timer = setTimeout(() => {
      void flush();
    }, 400);
    return () => clearTimeout(timer);
  }, [body, flush]);

  useEffect(() => {
    return () => {
      void flush();
    };
  }, [date, flush]);

  useEffect(() => {
    const onPageHide = () => {
      void flush();
    };
    window.addEventListener("pagehide", onPageHide);
    return () => window.removeEventListener("pagehide", onPageHide);
  }, [flush]);

          return (
    <article className="rounded-md border border-black/[0.06] bg-[var(--gyokan-bg)]/80 px-3 py-2.5">
      <textarea
        ref={textareaRef}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        rows={1}
        className="w-full resize-none overflow-hidden bg-transparent text-[12px] leading-relaxed text-gray-800 outline-none placeholder:text-gray-300"
        placeholder={placeholder}
      />
    </article>
  );
}

function DailyDiaryBoard({
  diaries,
  viewDateISO,
  onSave,
}: {
  diaries: DailyDiary[];
  viewDateISO: string;
  onSave: (date: string, body: string) => Promise<boolean>;
}) {
  const [writeDate, setWriteDate] = useState(viewDateISO);

  useEffect(() => {
    setWriteDate(viewDateISO);
  }, [viewDateISO]);

  const dayDiary = useMemo(() => {
    const sameDay = diaries
      .filter((d) => d.date === writeDate)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    if (sameDay.length === 0) return null;
    return {
      id: sameDay[0].id,
      date: writeDate,
      body: sameDay
        .map((d) => d.body.trim())
        .filter(Boolean)
        .join("\n"),
      createdAt: sameDay[0].createdAt,
    };
  }, [diaries, writeDate]);

  return (
    <div>
      <h3 className="mb-3 text-sm font-semibold text-gray-900">日記</h3>
      <label className="mb-3 block">
        <input
          type="date"
          value={writeDate}
          onChange={(e) => setWriteDate(e.target.value)}
          className="w-full rounded-md border border-gray-100 bg-gray-50/60 px-3 py-2 text-[13px] outline-none focus:border-blue-200 focus:ring-2 focus:ring-blue-50"
        />
      </label>
      <DailyMemoEditor
        key={writeDate}
        date={writeDate}
        body={dayDiary?.body ?? ""}
        onSave={onSave}
        placeholder="日記を書き込む…"
      />
      <Link
        href={
          hasDiaryContent(diaries, writeDate)
            ? `/diary?date=${encodeURIComponent(writeDate)}`
            : "/diary"
        }
        className="mt-3 block text-[12px] font-medium text-[var(--gyokan-accent2)] hover:text-[var(--gyokan-accent)]"
      >
        全ての日記を見る
      </Link>
    </div>
  );
}

function MobileMemoModal({
  onClose,
  memos,
  viewDateISO,
  onSave,
}: {
  onClose: () => void;
  memos: DailyMemo[];
  viewDateISO: string;
  onSave: (date: string, body: string) => Promise<boolean>;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 lg:hidden"
      role="dialog"
      aria-modal="true"
      aria-label="メモ"
    >
            <button
              type="button"
        className="absolute inset-0 bg-white/55 backdrop-blur-[1px]"
        aria-label="メモを閉じる"
        onClick={onClose}
      />
      <div
        className="relative flex h-[84vh] w-[84vw] max-h-[84dvh] flex-col overflow-hidden rounded-3xl bg-white shadow-[0_24px_80px_rgba(0,0,0,0.15)] ring-1 ring-black/[0.06]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-black/[0.06] px-4 py-3">
          <h2 className="text-[17px] font-semibold text-gray-900">メモ</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="rounded-xl p-2 text-gray-400 transition-colors hover:bg-gray-50"
          >
            <Icon name="x" className="h-5 w-5" />
            </button>
      </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <DailyMemoBoard memos={memos} viewDateISO={viewDateISO} onSave={onSave} />
        </div>
      </div>
    </div>
  );
}

function DailyMemoBoard({
  memos,
  viewDateISO,
  onSave,
}: {
  memos: DailyMemo[];
  viewDateISO: string;
  onSave: (date: string, body: string) => Promise<boolean>;
}) {
  const [writeDate, setWriteDate] = useState(viewDateISO);

  useEffect(() => {
    setWriteDate(viewDateISO);
  }, [viewDateISO]);

  const dayMemo = useMemo(() => {
    const sameDay = memos
      .filter((m) => m.date === writeDate)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    if (sameDay.length === 0) return null;
    return {
      id: sameDay[0].id,
      date: writeDate,
      body: sameDay
        .map((m) => m.body.trim())
        .filter(Boolean)
        .join("\n"),
      createdAt: sameDay[0].createdAt,
    };
  }, [memos, writeDate]);

  return (
    <div>
      <h3 className="mb-3 text-sm font-semibold text-gray-900">メモ</h3>
      <label className="mb-3 block">
        <input
          type="date"
          value={writeDate}
          onChange={(e) => setWriteDate(e.target.value)}
          className="w-full rounded-md border border-gray-100 bg-gray-50/60 px-3 py-2 text-[13px] outline-none focus:border-blue-200 focus:ring-2 focus:ring-blue-50"
        />
      </label>
      <DailyMemoEditor
        key={writeDate}
        date={writeDate}
        body={dayMemo?.body ?? ""}
        onSave={onSave}
      />
      <Link
        href={
          dayMemo?.body.trim()
            ? `/memo?date=${encodeURIComponent(writeDate)}`
            : "/memo"
        }
        className="mt-3 block text-[12px] font-medium text-[var(--gyokan-accent2)] hover:text-[var(--gyokan-accent)]"
      >
        全てのメモを見る
      </Link>
    </div>
  );
}

/* ─── Add Project Modal ─── */

function AddProjectModalForm({
  onClose,
  onSubmit,
  existingNames,
}: {
  onClose: () => void;
  onSubmit: (name: string) => boolean;
  existingNames: readonly string[];
}) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const { projectLabel } = useDisplaySettings();

  const ime = useImeEnterGuard();
  const submit = () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setError(`${projectLabel}名を入力してください`);
      return;
    }
    if (existingNames.includes(trimmed)) {
      setError(`同じ名前の${projectLabel}が既にあります`);
      return;
    }
    const ok = onSubmit(trimmed);
    if (!ok) {
      setError(`${projectLabel}を追加できませんでした`);
      return;
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/20 p-4 backdrop-blur-[2px] sm:items-center"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="w-full max-w-md rounded-xl border border-gray-100 bg-white p-7 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-6 flex items-center justify-between">
          <h3 className="text-lg font-semibold text-gray-900">{projectLabel}を追加</h3>
          <button type="button" onClick={onClose} className="rounded-xl p-2 text-gray-400 hover:bg-gray-50">
            <Icon name="x" className="h-5 w-5" />
          </button>
        </div>
        <label className="mb-4 block">
          <span className="mb-2 block text-[12px] font-medium text-gray-400">{projectLabel}名</span>
          <input
            type="text"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setError(null);
            }}
            {...ime.compositionProps}
            onKeyDown={(e) => ime.isSubmitEnter(e) && submit()}
            placeholder="例：DP新宿"
            className="w-full rounded-lg border border-gray-100 bg-gray-50/60 px-4 py-3 text-[15px] outline-none focus:border-blue-200 focus:ring-2 focus:ring-blue-50"
            autoFocus
          />
        </label>
        {error && <p className="mb-4 text-[13px] text-red-500">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-2xl px-5 py-2.5 text-sm font-medium text-gray-500 hover:bg-gray-50">
            キャンセル
          </button>
          <button type="button" onClick={submit} className="rounded-2xl bg-[var(--gyokan-accent2)] px-5 py-2.5 text-sm font-medium text-white shadow-sm hover:bg-[var(--gyokan-accent)]">
            追加する
          </button>
        </div>
      </div>
    </div>
  );
}

function AddProjectModal({
  open,
  onClose,
  onSubmit,
  existingNames,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (name: string) => boolean;
  existingNames: readonly string[];
}) {
  if (!open) return null;
  return (
    <AddProjectModalForm onClose={onClose} onSubmit={onSubmit} existingNames={existingNames} />
  );
}

function SortableSidebarProjectItem({
  project,
  active,
  accent,
  onSelect,
}: {
  project: SidebarProject;
  active: boolean;
  accent: string;
  onSelect: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: project.id,
  });

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition: isDragging ? undefined : transition,
        zIndex: isDragging ? 50 : undefined,
      }}
      className="flex items-center gap-0.5"
    >
      <button
        type="button"
        aria-label={`${project.name}の順番を変更`}
        className="flex h-7 w-5 shrink-0 cursor-grab items-center justify-center rounded text-gray-300 hover:text-gray-500 active:cursor-grabbing"
        {...attributes}
        {...listeners}
      >
        <Icon name="grip" className="h-3 w-3" />
      </button>
      <button
        type="button"
        onClick={onSelect}
        className={`flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12px] transition-all duration-200 ${
          active
            ? "bg-[var(--gyokan-accent2)]/10 font-medium text-[var(--gyokan-accent2)]"
            : "text-gray-600 hover:bg-black/[0.03]"
        }`}
      >
        <ProjectColorSwatch accent={accent} size="sm" />
        <span className="truncate">{project.name}</span>
      </button>
    </div>
  );
}

function DesktopProjectSidebar({
  projects,
  activeProject,
  projectColors,
  sensors,
  onSelect,
  onAdd,
  onDragEnd,
}: {
  projects: SidebarProject[];
  activeProject: string;
  projectColors: Record<string, string>;
  sensors: ReturnType<typeof useSensors>;
  onSelect: (name: string) => void;
  onAdd: () => void;
  onDragEnd: (event: DragEndEvent) => void;
}) {
  const { projectLabel } = useDisplaySettings();
  return (
    <>
      <div className="mb-1.5 flex items-center justify-between px-1.5">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">{projectLabel}</span>
        <button
          type="button"
          onClick={onAdd}
          className="flex h-5 w-5 items-center justify-center rounded-md text-gray-400 hover:bg-black/[0.04]"
          aria-label={`${projectLabel}を追加`}
        >
          <Icon name="plus" className="h-3 w-3" />
        </button>
      </div>

      <DndContext sensors={sensors} collisionDetection={closestCorners} onDragEnd={onDragEnd}>
        <nav className="flex-1 space-y-0.5 overflow-y-auto">
          <button
            type="button"
            onClick={() => onSelect(ALL_PROJECTS_LABEL)}
            className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12px] transition-all duration-200 ${
              activeProject === ALL_PROJECTS_LABEL
                ? "bg-[var(--gyokan-accent2)]/10 font-medium text-[var(--gyokan-accent2)]"
                : "text-gray-600 hover:bg-black/[0.03]"
            }`}
          >
            <Icon
              name={activeProject === ALL_PROJECTS_LABEL ? "folderOpen" : "folder"}
              className={`h-3.5 w-3.5 shrink-0 ${activeProject === ALL_PROJECTS_LABEL ? "text-[var(--gyokan-accent2)]" : "text-gray-400"}`}
            />
            <span className="truncate">すべて</span>
          </button>

          {projects.length === 0 && (
            <p className="px-2 py-1.5 text-[11px] leading-relaxed text-gray-400">
              {projectLabel}はまだありません。+ から作れます。
            </p>
          )}
          <SortableContext items={projects.map((p) => p.id)} strategy={verticalListSortingStrategy}>
            {projects.map((project) => (
              <SortableSidebarProjectItem
                key={project.id}
                project={project}
                active={activeProject === project.name}
                accent={projectColors[project.name] ?? DEFAULT_PROJECT_ACCENT}
                onSelect={() => onSelect(project.name)}
              />
            ))}
          </SortableContext>
        </nav>
      </DndContext>
    </>
  );
}

/* ─── Add Case Modal ─── */

function AddCaseModalForm({
  onClose,
  onSubmit,
  defaultProject,
}: {
  onClose: () => void;
  onSubmit: (data: { title: string; project: string }) => void;
  defaultProject?: string;
}) {
  const { projectOptions } = useProjectColors();
  const { showProjects, projectLabel, caseLabel } = useDisplaySettings();
  const [title, setTitle] = useState("");
  const [project, setProject] = useState<string>(defaultProject ?? projectOptions[0] ?? "");

  useEffect(() => {
    if (defaultProject) {
      setProject(defaultProject);
    }
  }, [defaultProject]);

  const ime = useImeEnterGuard();
  // A case always belongs to a project (cases.project_id is required).
  const noProjects = projectOptions.length === 0;
  const submit = () => {
    if (!title.trim() || noProjects) return;
    onSubmit({ title: title.trim(), project });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/20 p-4 backdrop-blur-[2px] sm:items-center"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="w-full max-w-md rounded-xl border border-gray-100 bg-white p-7 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-6 flex items-center justify-between">
          <h3 className="text-lg font-semibold text-gray-900">{caseLabel}を追加</h3>
          <button type="button" onClick={onClose} className="rounded-xl p-2 text-gray-400 hover:bg-gray-50">
            <Icon name="x" className="h-5 w-5" />
          </button>
        </div>
        <label className="mb-4 block">
          <span className="mb-2 block text-[12px] font-medium text-gray-400">{caseLabel}名</span>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            {...ime.compositionProps}
            onKeyDown={(e) => ime.isSubmitEnter(e) && submit()}
            placeholder="例：未入力"
            className="w-full rounded-lg border border-gray-100 bg-gray-50/60 px-4 py-3 text-[15px] outline-none focus:border-blue-200 focus:ring-2 focus:ring-blue-50"
            autoFocus
          />
        </label>
        {showProjects && (
        <label className="mb-6 block">
          <span className="mb-2 block text-[12px] font-medium text-gray-400">{projectLabel}</span>
          <select
            value={project}
            onChange={(e) => setProject(e.target.value)}
            className="w-full rounded-lg border border-gray-100 bg-gray-50/60 px-3 py-2.5 text-sm outline-none focus:border-blue-200 focus:ring-2 focus:ring-blue-50"
          >
            {projectOptions.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </label>
        )}
        {!showProjects && <div className="mb-6" />}
        {noProjects && (
          <p role="note" className="-mt-2 mb-5 rounded-lg bg-amber-50 px-3 py-2 text-[12px] leading-relaxed text-amber-800">
            {caseLabel}は{projectLabel}の中に作ります。先に{projectLabel}を作ってください。
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg px-5 py-2.5 text-sm font-medium text-gray-500 hover:bg-gray-50">
            キャンセル
          </button>
          <button type="button" onClick={submit} disabled={noProjects} className="rounded-lg bg-[var(--gyokan-accent2)] px-5 py-2.5 text-sm font-medium text-white hover:bg-[var(--gyokan-accent)] disabled:opacity-40">
            追加する
          </button>
        </div>
      </div>
    </div>
  );
}

function AddCaseModal({
  open,
  onClose,
  onSubmit,
  defaultProject,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (data: { title: string; project: string }) => void;
  defaultProject?: string;
}) {
  if (!open) return null;
  return (
    <AddCaseModalForm
      key={defaultProject ?? "default"}
      onClose={onClose}
      onSubmit={onSubmit}
      defaultProject={defaultProject}
    />
  );
}

/* ─── Add Task Modal ─── */

function AddTaskModalForm({
  onClose,
  onSubmit,
  ongoingCases,
  projectOptions,
  defaultProject,
  defaultDate,
  defaultCaseId,
}: {
  onClose: () => void;
  onSubmit: (data: {
    title: string;
    date: string;
    dateEnd?: string;
    project: string;
    caseId?: string;
  }) => void;
  ongoingCases: CaseItem[];
  projectOptions: readonly string[];
  defaultProject?: string;
  defaultDate?: string;
  defaultCaseId?: string;
}) {
  const { showProjects, showCases, projectLabel, caseLabel } = useDisplaySettings();
  const [title, setTitle] = useState("");
  const [underProjectDirect, setUnderProjectDirect] = useState(
    () => (showProjects && !showCases) || (!defaultCaseId && !!defaultProject),
  );
  const [project, setProject] = useState(
    defaultProject ?? projectOptions[0] ?? "",
  );
  const casePool = useMemo(() => {
    if (defaultProject) {
      return ongoingCases.filter((c) => c.project === defaultProject);
    }
    return ongoingCases;
  }, [ongoingCases, defaultProject]);
  const [caseId, setCaseId] = useState(defaultCaseId ?? "");
  const [date, setDate] = useState(defaultDate ?? todayISO());
  const [dateEnd, setDateEnd] = useState(defaultDate ?? todayISO());
  const [useRange, setUseRange] = useState(false);

  useEffect(() => {
    if (defaultProject) {
      setProject(defaultProject);
    }
  }, [defaultProject]);

  useEffect(() => {
    if (defaultCaseId) {
      setUnderProjectDirect(false);
      setCaseId(defaultCaseId);
      return;
    }
    setCaseId("");
  }, [defaultCaseId]);

  useEffect(() => {
    if (defaultDate) {
      setDate(defaultDate);
    }
  }, [defaultDate]);

  const ime = useImeEnterGuard();
  const submit = () => {
    if (!title.trim()) return;
    const end =
      useRange && dateEnd && dateEnd !== date ? dateEnd : undefined;
    const payload = {
      title: title.trim(),
      date,
      dateEnd: end,
    };

    if (showCases && !underProjectDirect) {
      if (!caseId) {
        onSubmit({
          ...payload,
          project: "",
          caseId: undefined,
        });
        onClose();
        return;
      }
      const linked = ongoingCases.find((c) => c.id === caseId);
      if (!linked) return;
      onSubmit({
        ...payload,
        project: linked.project,
        caseId,
      });
      onClose();
      return;
    }

    if (showProjects) {
      // No projects yet: the task is saved without one (shown in every view).
      const effectiveProject = project || projectOptions[0] || "";
      onSubmit({
        ...payload,
        project: effectiveProject,
        caseId: undefined,
      });
      onClose();
      return;
    }

    onSubmit({
      ...payload,
      project: "",
      caseId: undefined,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/20 p-4 backdrop-blur-[2px] sm:items-center" onClick={onClose} role="dialog" aria-modal="true">
      <div className="w-full max-w-md rounded-3xl border border-gray-100 bg-white p-7 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-6 flex items-center justify-between">
          <h3 className="text-lg font-semibold text-gray-900">タスクを追加</h3>
          <button type="button" onClick={onClose} className="rounded-xl p-2 text-gray-400 hover:bg-gray-50"><Icon name="x" className="h-5 w-5" /></button>
        </div>
        <label className="mb-4 block">
          <span className="mb-2 block text-[12px] font-medium text-gray-400">タスク名</span>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            {...ime.compositionProps}
            onKeyDown={(e) => ime.isSubmitEnter(e) && submit()}
            placeholder="例：内見日程の調整"
            className="w-full rounded-2xl border border-gray-100 bg-gray-50/60 px-4 py-3 text-[15px] outline-none transition-all duration-200 focus:border-blue-200 focus:bg-white focus:ring-2 focus:ring-blue-50"
            autoFocus
          />
        </label>
        {(showCases || showProjects) && (
        <label className="mb-4 block">
          <span className="mb-2 block text-[12px] font-medium text-gray-400">
            {showCases ? `${caseLabel}（任意）` : projectLabel}
          </span>
          {showCases && (
          <select
            value={caseId}
            onChange={(e) => {
              const nextCaseId = e.target.value;
              setCaseId(nextCaseId);
              if (nextCaseId) setUnderProjectDirect(false);
            }}
            disabled={underProjectDirect}
            className={`mb-2 w-full rounded-2xl border border-gray-100 px-3 py-2.5 text-sm outline-none focus:border-blue-200 focus:ring-2 focus:ring-blue-50 ${
              underProjectDirect
                ? "cursor-not-allowed bg-gray-100 text-gray-400 opacity-60"
                : "bg-gray-50/60"
            }`}
          >
            <option value="">{caseLabel}を選択</option>
            {casePool.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
                </option>
              ))}
            </select>
          )}
          {showProjects && showCases && (
          <label className="mb-2 flex cursor-pointer items-center gap-2 text-[13px] text-gray-700">
            <input
              type="checkbox"
              checked={underProjectDirect}
              onChange={(e) => {
                const checked = e.target.checked;
                setUnderProjectDirect(checked);
                if (checked) setCaseId("");
              }}
              className="h-4 w-4 rounded border-gray-300 text-blue-500 focus:ring-blue-200"
            />
            {projectLabel}直下
          </label>
          )}
          {(underProjectDirect || (showProjects && !showCases)) && showProjects && (
            <select
              value={project}
              onChange={(e) => setProject(e.target.value)}
              className="w-full rounded-2xl border border-gray-100 bg-gray-50/60 px-3 py-2.5 text-sm outline-none focus:border-blue-200 focus:ring-2 focus:ring-blue-50"
            >
              {projectOptions.length === 0 && <option value="">なし</option>}
              {projectOptions.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          )}
          </label>
        )}
        {!useRange && (
          <label className="mb-3 block">
            <span className="mb-2 block text-[12px] font-medium text-gray-400">期限</span>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full rounded-2xl border border-gray-100 bg-gray-50/60 px-3 py-2.5 text-sm outline-none focus:border-blue-200 focus:ring-2 focus:ring-blue-50"
            />
          </label>
        )}
        <label className="mb-3 flex items-center gap-2 text-[13px] text-gray-700">
          <input
            type="checkbox"
            checked={useRange}
            onChange={(e) => {
              const checked = e.target.checked;
              setUseRange(checked);
              if (checked && !dateEnd) {
                setDateEnd(date);
              }
            }}
            className="rounded border-gray-300"
          />
          実施期間を選択
        </label>
        {useRange && (
          <label className="mb-6 block">
            <span className="mb-2 block text-[12px] font-medium text-gray-400">実施期間</span>
            <div className="flex items-center gap-2">
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="min-w-0 flex-1 rounded-2xl border border-gray-100 bg-gray-50/60 px-3 py-2.5 text-sm outline-none focus:border-blue-200 focus:ring-2 focus:ring-blue-50"
              />
              <span className="shrink-0 text-[13px] text-gray-400">～</span>
              <input
                type="date"
                value={dateEnd || date}
                onChange={(e) => setDateEnd(e.target.value)}
                className="min-w-0 flex-1 rounded-2xl border border-gray-100 bg-gray-50/60 px-3 py-2.5 text-sm outline-none focus:border-blue-200 focus:ring-2 focus:ring-blue-50"
              />
            </div>
          </label>
        )}
        <div className={`flex justify-end gap-2 ${useRange ? "" : "mt-2"}`}>
          <button type="button" onClick={onClose} className="rounded-2xl px-5 py-2.5 text-sm font-medium text-gray-500 hover:bg-gray-50">キャンセル</button>
          <button type="button" onClick={submit} className="rounded-2xl bg-[var(--gyokan-accent2)] px-5 py-2.5 text-sm font-medium text-white shadow-sm hover:bg-[var(--gyokan-accent)]">追加する</button>
        </div>
      </div>
    </div>
  );
}

function AddTaskModal({
  open,
  onClose,
  onSubmit,
  ongoingCases,
  projectOptions,
  defaultProject,
  defaultDate,
  defaultCaseId,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (data: {
    title: string;
    date: string;
    dateEnd?: string;
    project: string;
    caseId?: string;
  }) => void;
  ongoingCases: CaseItem[];
  projectOptions: readonly string[];
  defaultProject?: string;
  defaultDate?: string;
  defaultCaseId?: string;
}) {
  if (!open) return null;
  return (
    <AddTaskModalForm
      key={`${defaultProject ?? "default"}-${defaultDate ?? "default"}-${defaultCaseId ?? "default"}`}
      onClose={onClose}
      onSubmit={onSubmit}
      ongoingCases={ongoingCases}
      projectOptions={projectOptions}
      defaultProject={defaultProject}
      defaultDate={defaultDate}
      defaultCaseId={defaultCaseId}
    />
  );
}

/* ─── Main Page ─── */

function taskColorPriority(task: Task) {
  return task.color === "red" ? 0 : task.color === "yellow" ? 1 : 2;
}

function sortByColorPriority(list: Task[]) {
  return [...list].sort((a, b) => taskColorPriority(a) - taskColorPriority(b));
}

function sortTasksForViewDate(list: Task[], viewDateISO: string) {
  const active = list.filter((t) => !isTaskDoneOnViewDate(t, viewDateISO));
  const done = list.filter((t) => isTaskDoneOnViewDate(t, viewDateISO));
  return [...sortByColorPriority(active), ...sortByColorPriority(done)];
}

function sortOngoingRangeTasks(list: Task[], viewDateISO: string) {
  const active = list
    .filter((task) => !isTaskDoneOnViewDate(task, viewDateISO))
    .sort((a, b) => (a.dateEnd ?? "").localeCompare(b.dateEnd ?? ""));
  const done = list.filter((task) => isTaskDoneOnViewDate(task, viewDateISO));
  return [...active, ...done];
}

function buildTaskViewBuckets(
  tasks: Task[],
  viewDateISO: string,
  belongs: (task: Task) => boolean,
) {
  const scoped = (predicate: (task: Task) => boolean) =>
    tasks.filter((task) => belongs(task) && predicate(task));

  const displayed = sortTasksForViewDate(
    scoped((task) => isTopSectionTask(task, viewDateISO)),
    viewDateISO,
  );

  const incompleteOther =
    viewDateISO > todayISO()
      ? []
      : sortTasksActiveFirst(
          scoped((task) => !task.done && !isRangeTask(task) && task.date < viewDateISO),
        );

  const ongoingRange = sortOngoingRangeTasks(
    scoped((task) => isOngoingRangeTask(task, viewDateISO)),
    viewDateISO,
  );

  const activeCount = displayed.filter((task) => !isTaskDoneOnViewDate(task, viewDateISO)).length;
  const completedCount = displayed.filter((task) => isTaskDoneOnViewDate(task, viewDateISO)).length;

  return {
    displayed,
    incompleteOther,
    ongoingRange,
    activeCount,
    completedCount,
    hasAny: displayed.length + incompleteOther.length + ongoingRange.length > 0,
  };
}

function TaskListPanel({
  displayedTasks,
  incompleteOtherTasks,
  ongoingRangeTasks,
  renderTaskList,
  renderTodayAndOverdue,
  emptyLabel = "タスクがありません",
}: {
  displayedTasks: Task[];
  incompleteOtherTasks: Task[];
  ongoingRangeTasks: Task[];
  renderTaskList: (
    list: Task[],
    dragScope: TaskDragScope,
    options?: { showOriginalDeadline?: boolean; subdued?: boolean },
  ) => ReactNode;
  renderTodayAndOverdue: (today: Task[], overdue: Task[]) => ReactNode;
  emptyLabel?: string;
}) {
  if (
    displayedTasks.length === 0 &&
    incompleteOtherTasks.length === 0 &&
    ongoingRangeTasks.length === 0
  ) {
    return (
      <div className="px-4 py-6 text-center">
        <p className="text-[12px] text-gray-400">{emptyLabel}</p>
      </div>
    );
  }

  return (
    <>
      {(displayedTasks.length > 0 || incompleteOtherTasks.length > 0) &&
        renderTodayAndOverdue(displayedTasks, incompleteOtherTasks)}
      {ongoingRangeTasks.length > 0 && (
        <div
          className={
            displayedTasks.length > 0 || incompleteOtherTasks.length > 0
              ? "mt-2 border-t border-black/[0.04] pt-2"
              : ""
          }
        >
          {renderTaskList(ongoingRangeTasks, "upcoming")}
        </div>
      )}
    </>
  );
}

function PrivateTaskListPanel({
  displayedTasks,
  incompleteOtherTasks,
  ongoingRangeTasks,
  renderTaskList,
  renderTodayAndOverdue,
}: {
  displayedTasks: Task[];
  incompleteOtherTasks: Task[];
  ongoingRangeTasks: Task[];
  renderTaskList: (
    list: Task[],
    dragScope: TaskDragScope,
    options?: { showOriginalDeadline?: boolean; subdued?: boolean },
  ) => ReactNode;
  renderTodayAndOverdue: (today: Task[], overdue: Task[]) => ReactNode;
}) {
  return (
    <>
      {(displayedTasks.length > 0 || incompleteOtherTasks.length > 0) &&
        renderTodayAndOverdue(displayedTasks, incompleteOtherTasks)}
      {ongoingRangeTasks.length > 0 && (
        <div
          className={
            displayedTasks.length > 0 || incompleteOtherTasks.length > 0
              ? "mt-2 border-t border-black/[0.04] pt-2"
              : ""
          }
        >
          {renderTaskList(ongoingRangeTasks, "private-upcoming", { subdued: true })}
        </div>
      )}
    </>
  );
}

function sortTasksActiveFirst(list: Task[]) {
  const active = list.filter((t) => !t.done);
  const done = list.filter((t) => t.done);
  return [...sortByColorPriority(active), ...sortByColorPriority(done)];
}

function useIsClient() {
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
}

// PC layout (Tailwind's lg) — where the mobile bars aren't shown.
const WIDE_SCREEN_QUERY = "(min-width: 1024px)";
function subscribeWideScreen(onChange: () => void) {
  const mq = window.matchMedia(WIDE_SCREEN_QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}
function useIsWideScreen() {
  return useSyncExternalStore(
    subscribeWideScreen,
    () => window.matchMedia(WIDE_SCREEN_QUERY).matches,
    () => false,
  );
}

// iOS Settings-style compact list: related rows grouped into one white
// card, each row a single flush line. Designed to keep scaling as more
// settings are added, without ever growing beyond one line per row.
function SettingsCard({ children }: { children: ReactNode }) {
  return <Card className="overflow-hidden py-0">{children}</Card>;
}

// A quiet heading over a card whose settings belong to one mode only — the
// same 12px grey as the notes under cards, set 8px above its card (mb-2
// replaces the list's space-y gap below it).
function SettingsSectionHeading({ children }: { children: ReactNode }) {
  return <h3 className="mb-2 px-1 text-[12px] font-medium text-gray-400">{children}</h3>;
}

function SettingsDivider() {
  return <div className="h-px bg-black/[0.05]" style={{ marginLeft: 16 }} />;
}

function SettingsRow({
  label,
  value,
  onClick,
  destructive = false,
}: {
  label: string;
  value?: ReactNode;
  onClick?: () => void;
  destructive?: boolean;
}) {
  const inner = (
    <>
      <span className={`truncate text-[13px] ${destructive ? "text-red-500" : "text-[var(--gyokan-text)]"}`}>
        {label}
      </span>
      <span className="flex min-w-0 shrink-0 items-center gap-1">
        {value != null && (
          <span className="gyokan-muted max-w-[45vw] truncate text-[13px] sm:max-w-[220px]">{value}</span>
        )}
        {onClick && <Icon name="chevronRight" className="h-3.5 w-3.5 shrink-0 text-gray-300" />}
      </span>
    </>
  );
  if (!onClick) {
    return <div className="flex items-center justify-between gap-2 px-4 py-2.5">{inner}</div>;
  }
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left transition-colors hover:bg-black/[0.02] active:bg-black/[0.04]"
    >
      {inner}
    </button>
  );
}

function SettingsToggleRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2 px-4 py-2.5">
      <span className="truncate text-[13px] text-[var(--gyokan-text)]">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={`relative h-6 w-10 shrink-0 rounded-full transition-colors duration-200 ${
          checked ? "bg-[var(--gyokan-accent2)]" : "bg-gray-200"
        }`}
      >
        <span
          className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-200 ${
            checked ? "translate-x-4" : "translate-x-0"
          }`}
        />
      </button>
    </div>
  );
}

// Shared edit sheet for every plain-text setting (app name, project/case
// label) — tapping the row opens this instead of an always-visible input.
function SettingsEditSheet({
  open,
  title,
  value,
  maxLength,
  placeholder,
  onSave,
  onClose,
}: {
  open: boolean;
  title: string;
  value: string;
  maxLength: number;
  placeholder: string;
  onSave: (value: string) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => {
    if (open) setDraft(value);
  }, [open, value]);

  // Not the `autoFocus` prop: React's autoFocus calls the DOM's plain
  // .focus(), whose default behavior scrolls the nearest scrollable
  // ancestor to reveal the newly-focused input — even though this input
  // sits inside a fixed, full-screen overlay that doesn't need any
  // ancestor scrolled to be visible. That scroll was landing on the
  // settings screen behind the overlay, which is exactly the background
  // movement this sheet's scroll lock is meant to prevent. preventScroll
  // suppresses that side effect while still focusing normally.
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (open) inputRef.current?.focus({ preventScroll: true });
  }, [open]);

  return (
    <DetailOverlay open={open} onClose={onClose} title={title}>
      <input
        ref={inputRef}
        type="text"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        maxLength={maxLength}
        placeholder={placeholder}
        className="w-full rounded-xl border border-black/[0.08] bg-white px-3 py-2.5 text-[14px] text-[var(--gyokan-text)] outline-none focus:border-[var(--gyokan-accent2)] focus:ring-2 focus:ring-[var(--gyokan-accent2)]/15"
      />
      <div className="mt-4 flex gap-2">
        <button
          type="button"
          onClick={onClose}
          className="flex-1 rounded-xl border border-black/[0.08] py-2.5 text-[13px] font-medium text-gray-600 hover:bg-gray-50"
        >
          キャンセル
        </button>
        <button
          type="button"
          onClick={() => {
            onSave(draft);
            onClose();
          }}
          className="flex-1 rounded-xl bg-[var(--gyokan-accent2)] py-2.5 text-[13px] font-medium text-white hover:bg-blue-600"
        >
          保存
        </button>
      </div>
    </DetailOverlay>
  );
}

function ColumnsPickerSheet({
  open,
  onClose,
  value,
  caseLabel,
  onSelect,
}: {
  open: boolean;
  onClose: () => void;
  value: number;
  caseLabel: string;
  onSelect: (n: number) => void;
}) {
  return (
    <DetailOverlay open={open} onClose={onClose} title={`進行中の${caseLabel}の列数`}>
      <div className="flex flex-col gap-1">
        {Array.from(
          { length: MAX_HOME_CASE_COLUMNS - MIN_HOME_CASE_COLUMNS + 1 },
          (_, i) => MIN_HOME_CASE_COLUMNS + i,
        ).map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => {
              onSelect(n);
              onClose();
            }}
            className="flex items-center justify-between rounded-xl px-3 py-2.5 text-[14px] transition-colors hover:bg-black/[0.03]"
          >
            <span className="text-[var(--gyokan-text)]">{n}列</span>
            {value === n && <Icon name="check" className="h-4 w-4 text-[var(--gyokan-accent2)]" />}
          </button>
        ))}
      </div>
    </DetailOverlay>
  );
}

function EventColorPickerSheet({
  open,
  onClose,
  value,
  onSelect,
}: {
  open: boolean;
  onClose: () => void;
  value: string;
  onSelect: (color: string) => void;
}) {
  return (
    <DetailOverlay open={open} onClose={onClose} title="予定の既定の色">
      <div className="flex flex-wrap gap-2">
        {EVENT_COLOR_PALETTE.map((color) => {
          const selected = color.toUpperCase() === value.toUpperCase();
          return (
            <button
              key={color}
              type="button"
              aria-label={`色を選択 ${color}`}
              aria-pressed={selected}
              onClick={() => {
                onSelect(color);
                onClose();
              }}
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-transform ${
                selected ? "ring-2 ring-offset-1" : ""
              }`}
              style={
                selected
                  ? ({ backgroundColor: color, "--tw-ring-color": color } as React.CSSProperties)
                  : { backgroundColor: color }
              }
            >
              {selected && <span className="h-2 w-2 rounded-full bg-white" />}
            </button>
          );
        })}
      </div>
    </DetailOverlay>
  );
}

function LogoutConfirmSheet({
  open,
  onClose,
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <DetailOverlay open={open} onClose={onClose} title="ログアウト">
      <p className="mb-4 text-[13px] text-gray-500">ログアウトしますか？</p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={onClose}
          className="flex-1 rounded-xl border border-black/[0.08] py-2.5 text-[13px] font-medium text-gray-600 hover:bg-gray-50"
        >
          キャンセル
        </button>
        <button
          type="button"
          onClick={() => {
            onClose();
            onConfirm();
          }}
          className="flex-1 rounded-xl bg-red-500 py-2.5 text-[13px] font-semibold text-white hover:bg-red-600"
        >
          ログアウト
        </button>
      </div>
    </DetailOverlay>
  );
}

// A group of settings (アカウント, 表示, 予定の共有, …): a little stronger than
// SettingsSectionHeading, which names the sub-parts inside a group.
function SettingsGroupTitle({ children }: { children: ReactNode }) {
  return (
    <h2 className="px-1 pt-3 text-[13px] font-semibold tracking-wide text-[var(--gyokan-text)] opacity-60">
      {children}
    </h2>
  );
}

// A row that opens another page (規約など) in a new tab.
function SettingsLinkRow({ label, href }: { label: string; href: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left transition-colors hover:bg-black/[0.02] active:bg-black/[0.04]"
    >
      <span className="truncate text-[13px] text-[var(--gyokan-text)]">{label}</span>
      <Icon name="chevronRight" className="h-3.5 w-3.5 shrink-0 text-gray-300" />
    </a>
  );
}

const settingsInputClass =
  "w-full rounded-xl border border-black/[0.08] bg-white px-3 py-2.5 text-[15px] text-gray-900 outline-none focus:border-[var(--gyokan-accent2)]";

function PasswordChangeSheet({
  open,
  email,
  onClose,
}: {
  open: boolean;
  email: string;
  onClose: () => void;
}) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const close = () => {
    if (saving) return;
    setCurrent("");
    setNext("");
    setConfirm("");
    setError(null);
    setDone(false);
    onClose();
  };

  const problem =
    next.length > 0 && next.length < PASSWORD_MIN_LENGTH
      ? `新しいパスワードは、${PASSWORD_MIN_LENGTH}文字以上にしてください。`
      : confirm.length > 0 && next !== confirm
        ? "確認のパスワードが、新しいパスワードと同じではありません。"
        : null;
  const canSave = !saving && current !== "" && next.length >= PASSWORD_MIN_LENGTH && next === confirm;

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    setError(null);
    const result = await changePassword({ email, currentPassword: current, newPassword: next });
    setSaving(false);
    if (result.ok) {
      setDone(true);
      setCurrent("");
      setNext("");
      setConfirm("");
    } else {
      setError(result.message);
    }
  };

  return (
    <DetailOverlay open={open} onClose={close} title="パスワードを変更">
      {done ? (
        <>
          <p role="status" className="mb-4 rounded-xl bg-emerald-50 px-4 py-3 text-[13px] leading-relaxed text-emerald-800">
            パスワードを変えました。次にログインするときから、新しいパスワードを使ってください。
          </p>
          <button
            type="button"
            onClick={close}
            className="w-full rounded-xl bg-[var(--gyokan-accent2)] py-2.5 text-[13px] font-semibold text-white"
          >
            閉じる
          </button>
        </>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
          className="space-y-3"
        >
          {/* For password managers: which account this is. */}
          <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
          <label className="block">
            <span className="mb-1 block text-[12px] font-medium text-gray-500">今のパスワード</span>
            <input
              type="password"
              autoComplete="current-password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              className={settingsInputClass}
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-[12px] font-medium text-gray-500">
              新しいパスワード({PASSWORD_MIN_LENGTH}文字以上)
            </span>
            <input
              type="password"
              autoComplete="new-password"
              value={next}
              onChange={(e) => setNext(e.target.value)}
              className={settingsInputClass}
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-[12px] font-medium text-gray-500">新しいパスワード(確認のため、もう一度)</span>
            <input
              type="password"
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              className={settingsInputClass}
            />
          </label>
          {problem && <p className="text-[12px] text-amber-700">{problem}</p>}
          {error && (
            <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-[13px] leading-relaxed text-red-600">
              {error}
            </p>
          )}
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={close}
              className="flex-1 rounded-xl border border-black/[0.08] py-2.5 text-[13px] font-medium text-gray-600 hover:bg-gray-50"
            >
              キャンセル
            </button>
            <button
              type="submit"
              disabled={!canSave}
              className="flex-1 rounded-xl bg-[var(--gyokan-accent2)] py-2.5 text-[13px] font-semibold text-white disabled:opacity-40"
            >
              {saving ? "変えています…" : "変更する"}
            </button>
          </div>
        </form>
      )}
    </DetailOverlay>
  );
}

const EXPORT_COUNT_LABELS: Record<string, string> = {
  projects: "プロジェクト",
  cases: "案件",
  tasks: "タスク",
  projectMemos: "プロジェクトのメモ",
  dailyMemos: "日ごとのメモ",
  diaries: "日記",
  events: "予定",
  eventHistory: "予定の編集履歴",
};

function ExportDataSheet({
  open,
  onClose,
  userId,
  account,
  deviceSettings,
}: {
  open: boolean;
  onClose: () => void;
  userId: string;
  account: ExportAccount;
  deviceSettings: ExportDeviceSettings;
}) {
  const [state, setState] = useState<"idle" | "reading" | "ready" | "saved">("idle");
  const [result, setResult] = useState<ExportResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    if (state === "reading") return;
    setState("idle");
    setResult(null);
    setError(null);
    onClose();
  };

  const prepare = async () => {
    setState("reading");
    setError(null);
    try {
      const built = await buildExport(createClient(), userId, account, deviceSettings);
      setResult(built);
      setState("ready");
    } catch (err) {
      setError(
        `データを読み込めませんでした。時間をおいて、もう一度ためしてください。${
          err instanceof Error && err.message ? `(${err.message})` : ""
        }`,
      );
      setState("idle");
    }
  };

  // Runs straight from the tap, so iPhone's share sheet is allowed to open.
  const save = async () => {
    if (!result) return;
    try {
      const outcome = await saveExportFile(result);
      if (outcome !== "cancelled") setState("saved");
    } catch {
      setError("ファイルを保存できませんでした。もう一度ためしてください。");
    }
  };

  return (
    <DetailOverlay open={open} onClose={close} title="データの書き出し">
      <p className="mb-3 text-[13px] leading-relaxed text-gray-500">
        あなたが見られるデータ(プロジェクト、案件、タスク、メモ、日記、予定、設定)を、1つのファイル(JSON)にして保存します。共有している予定には「共有」の印が付きます。ほかのメンバーのメールアドレスなどは入りません。
      </p>
      {result && (
        <ul className="mb-3 grid grid-cols-2 gap-x-3 gap-y-1 rounded-xl bg-gray-50 px-4 py-3 text-[12px] text-gray-600">
          {Object.entries(EXPORT_COUNT_LABELS).map(([key, label]) => (
            <li key={key} className="flex justify-between gap-2">
              <span className="truncate">{label}</span>
              <span className="tabular-nums">{result.counts[key] ?? 0}件</span>
            </li>
          ))}
        </ul>
      )}
      {state === "saved" && (
        <p role="status" className="mb-3 rounded-xl bg-emerald-50 px-4 py-3 text-[13px] leading-relaxed text-emerald-800">
          保存しました。iPhone では「ファイル」アプリの中に入ります。
        </p>
      )}
      {error && (
        <p role="alert" className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-[13px] leading-relaxed text-red-600">
          {error}
        </p>
      )}
      {state === "idle" || state === "reading" ? (
        <button
          type="button"
          disabled={state === "reading"}
          onClick={() => void prepare()}
          className="w-full rounded-xl bg-[var(--gyokan-accent2)] py-2.5 text-[13px] font-semibold text-white disabled:opacity-40"
        >
          {state === "reading" ? "データを集めています…" : "書き出しを始める"}
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void save()}
          className="w-full rounded-xl bg-[var(--gyokan-accent2)] py-2.5 text-[13px] font-semibold text-white"
        >
          {result?.fileName ?? "ファイル"}を保存
        </button>
      )}
      <button type="button" onClick={close} className="mt-2 w-full py-2 text-center text-[12px] text-gray-400">
        閉じる
      </button>
    </DetailOverlay>
  );
}

function AccountDeletionSheet({
  open,
  onClose,
  onOpenExport,
  othersInFamily,
}: {
  open: boolean;
  onClose: () => void;
  /** Opens 「データの書き出し」 (this sheet closes first). */
  onOpenExport: () => void;
  /** How many others share my household; null while unknown. */
  othersInFamily: number | null;
}) {
  const [confirmText, setConfirmText] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const deletingRef = useRef(false);
  const confirmed = isDeleteConfirmed(confirmText);

  const close = () => {
    if (deletingRef.current) return;
    setConfirmText("");
    setError(null);
    onClose();
  };

  const runDelete = async () => {
    if (!confirmed || deletingRef.current) return;
    deletingRef.current = true;
    setDeleting(true);
    setError(null);
    const supabase = createClient();
    const result = await deleteMyAccount(supabase);
    if (!result.ok) {
      // Nothing is signed out or cleared: the account is still there.
      setError(
        result.reason === "unavailable"
          ? "いまは退会できません。時間をおいて、もう一度お試しください。"
          : "退会できませんでした。もう一度お試しください。",
      );
      deletingRef.current = false;
      setDeleting(false);
      return;
    }
    // The account is gone: sign out here, clear this device, go to login.
    try {
      await supabase.auth.signOut({ scope: "local" });
    } catch (err) {
      console.error("[account-deletion] sign out after deletion:", err);
    }
    resetBrowserClient();
    await clearAppDeviceData();
    window.location.replace(`/login?${ACCOUNT_DELETED_PARAM}=1`);
  };

  const section = "mb-3 rounded-xl px-4 py-3 text-[13px] leading-relaxed";

  return (
    <DetailOverlay open={open} onClose={close} title="退会する">
      <div className={`${section} bg-gray-50 text-gray-700`}>
        <p className="mb-1 font-semibold text-gray-900">消えるもの</p>
        <p>
          あなたの予定(自分だけ・タスク管理モード)、タスク、プロジェクト、案件、メモ、日記、設定、変更履歴、ログイン用のアカウント。
        </p>
      </div>
      <div className={`${section} bg-gray-50 text-gray-700`}>
        <p className="mb-1 font-semibold text-gray-900">共有の予定について</p>
        {othersInFamily === null ? (
          <>
            <p className="mb-1">
              ほかのメンバーがいるとき:あなたが作った「共有」の予定は、グループに残ります。作った人は「以前のメンバー」と表示されます。
            </p>
            <p>
              あなたが最後のメンバーのとき:グループごと、予定・履歴・招待も、すべて消えます。
            </p>
          </>
        ) : othersInFamily > 0 ? (
          <p>
            いま、ほかのメンバーと予定を共有しています。あなたが作った「共有」の予定は、グループに残ります。作った人は「以前のメンバー」と表示されます。
          </p>
        ) : (
          <p>
            いまは、あなたひとりです。グループごと、予定・履歴・招待も、すべて消えます。
          </p>
        )}
      </div>
      <p role="note" className={`${section} bg-red-50 font-semibold text-red-700`}>
        退会すると、元に戻せません。すぐに実行されます。
      </p>
      <button
        type="button"
        onClick={() => {
          if (deletingRef.current) return;
          close();
          onOpenExport();
        }}
        disabled={deleting}
        className="mb-4 w-full rounded-xl border border-black/[0.08] py-2.5 text-[13px] font-medium text-[var(--gyokan-accent2)] hover:bg-gray-50 disabled:opacity-40"
      >
        先にデータを書き出す
      </button>
      <label className="mb-3 block">
        <span className="mb-1 block text-[12px] font-medium text-gray-500">
          確認のため、「{DELETE_CONFIRM_WORD}」と入力してください
        </span>
        <input
          type="text"
          value={confirmText}
          onChange={(e) => setConfirmText(e.target.value)}
          disabled={deleting}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder={DELETE_CONFIRM_WORD}
          className={settingsInputClass}
        />
      </label>
      {error && (
        <p role="alert" className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-[13px] leading-relaxed text-red-600">
          {error}
        </p>
      )}
      {deleting && (
        <p role="status" className="mb-3 text-center text-[13px] text-gray-500">
          退会の手続き中です…
        </p>
      )}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={close}
          disabled={deleting}
          className="flex-1 rounded-xl border border-black/[0.08] py-2.5 text-[13px] font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-40"
        >
          やめる
        </button>
        <button
          type="button"
          onClick={() => void runDelete()}
          disabled={!confirmed || deleting}
          className="flex-1 rounded-xl bg-red-500 py-2.5 text-[13px] font-semibold text-white hover:bg-red-600 disabled:opacity-40"
        >
          {deleting ? "手続き中…" : "退会する"}
        </button>
      </div>
    </DetailOverlay>
  );
}

type SettingsEditField = {
  key: "appTitle" | "projectLabel" | "caseLabel" | "displayName";
  title: string;
  value: string;
  maxLength: number;
  placeholder: string;
};

const MODE_NAMES: Record<AppModeKey, string> = { work: "タスク管理", private: "プライベート" };

function StartupModePickerSheet({
  open,
  onClose,
  value,
  onSelect,
}: {
  open: boolean;
  onClose: () => void;
  value: AppModeKey;
  onSelect: (mode: AppModeKey) => void;
}) {
  return (
    <DetailOverlay open={open} onClose={onClose} title="起動時に表示するモード">
      <div className="flex flex-col gap-1">
        {(["work", "private"] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            onClick={() => {
              onSelect(mode);
              onClose();
            }}
            className="flex items-center justify-between rounded-xl px-3 py-2.5 text-[14px] transition-colors hover:bg-black/[0.03]"
          >
            <span className="text-[var(--gyokan-text)]">{MODE_NAMES[mode]}</span>
            {value === mode && <Icon name="check" className="h-4 w-4 text-[var(--gyokan-accent2)]" />}
          </button>
        ))}
      </div>
    </DetailOverlay>
  );
}

function HouseholdInviteSheet({
  open,
  onClose,
  link,
  hasExpiry,
  sharesWithJoiner,
}: {
  open: boolean;
  onClose: () => void;
  link: string | null;
  /** The database has invite expiry (migration 20261122_invite_expiry.sql). */
  hasExpiry: boolean;
  /**
   * My household already has 2 or more members: whoever joins sees all the
   * events shared so far. False when alone, or while the count isn't known.
   */
  sharesWithJoiner: boolean;
}) {
  // Reset per link: the caller keys this sheet by the link it shows.
  const [copied, setCopied] = useState(false);
  return (
    <DetailOverlay open={open} onClose={onClose} title="メンバーを招待">
      <p className="mb-3 text-[13px] text-gray-500">
        このリンクを、予定を共有したい人に送ってください。その人がリンクを開いてログイン(または新規登録)し、参加を確認すると、プライベートモードの予定の共有が始まります。
        {hasExpiry
          ? "リンクは1回だけ、作ってから7日間使えます。あなたが前に作った、使われていないリンクは、使えなくなります。ほかのメンバーが作ったリンクは、そのまま使えます。"
          : "リンクは1回だけ使えます。"}
      </p>
      {sharesWithJoiner && (
        <p className="mb-3 text-[13px] text-gray-500">このリンクで参加した人には、いま共有している予定が、すべて見えます。</p>
      )}
      <input
        type="text"
        readOnly
        value={link ?? "リンクを作成しています…"}
        onFocus={(e) => e.currentTarget.select()}
        aria-label="招待リンク"
        className="w-full rounded-xl border border-black/[0.08] bg-white px-3 py-2.5 text-[12px] text-[var(--gyokan-text)] outline-none"
      />
      <div className="mt-4 flex gap-2">
        <button
          type="button"
          onClick={onClose}
          className="flex-1 rounded-xl border border-black/[0.08] py-2.5 text-[13px] font-medium text-gray-600 hover:bg-gray-50"
        >
          閉じる
        </button>
        <button
          type="button"
          disabled={!link}
          onClick={() => {
            if (!link) return;
            void navigator.clipboard?.writeText(link).then(
              () => setCopied(true),
              () => setCopied(false),
            );
          }}
          className="flex-1 rounded-xl bg-[var(--gyokan-accent2)] py-2.5 text-[13px] font-medium text-white hover:bg-blue-600 disabled:opacity-50"
        >
          {copied ? "コピーしました" : "リンクをコピー"}
        </button>
      </div>
    </DetailOverlay>
  );
}

/** "11月22日" or, with the time, "11月29日 14:05" (local time). */
function formatInviteDate(iso: string, withTime: boolean) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const date = `${d.getMonth() + 1}月${d.getDate()}日`;
  return withTime ? `${date} ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}` : date;
}

const INVITE_STATUS_STYLES: Record<HouseholdInviteStatus, string> = {
  active: "bg-emerald-50 text-emerald-700",
  used: "bg-gray-100 text-gray-500",
  expired: "bg-amber-50 text-amber-700",
  revoked: "bg-gray-100 text-gray-500",
};

/** One invite in the settings list: when it was made, until when, its state — never the link. */
function HouseholdInviteRow({
  invite,
  onRevoke,
}: {
  invite: HouseholdInvite;
  onRevoke: (invite: HouseholdInvite) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2 px-4 py-2.5">
      <div className="min-w-0">
        <p className="truncate text-[13px] text-[var(--gyokan-text)]">
          {formatInviteDate(invite.createdAt, false)}に作成
        </p>
        <p className="gyokan-muted truncate text-[11px]">期限: {formatInviteDate(invite.expiresAt, true)}</p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${INVITE_STATUS_STYLES[invite.status]}`}>
          {INVITE_STATUS_LABELS[invite.status]}
        </span>
        {invite.status === "active" && (
          <button
            type="button"
            onClick={() => onRevoke(invite)}
            className="rounded-lg border border-red-200 px-2.5 py-1 text-[12px] font-medium text-red-500 hover:bg-red-50"
          >
            取り消し
          </button>
        )}
      </div>
    </div>
  );
}

function RevokeInviteConfirmSheet({
  invite,
  onClose,
  onConfirm,
}: {
  invite: HouseholdInvite | null;
  onClose: () => void;
  onConfirm: (invite: HouseholdInvite) => void;
}) {
  return (
    <DetailOverlay open={!!invite} onClose={onClose} title="招待リンクの取り消し">
      <p className="mb-4 text-[13px] text-gray-500">
        {invite ? `${formatInviteDate(invite.createdAt, false)}に作った招待リンクを取り消しますか？` : ""}
        取り消したリンクは、もう使えなくなります。メンバーを招待するときは、新しいリンクを作ってください。
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={onClose}
          className="flex-1 rounded-xl border border-black/[0.08] py-2.5 text-[13px] font-medium text-gray-600 hover:bg-gray-50"
        >
          キャンセル
        </button>
        <button
          type="button"
          onClick={() => {
            if (!invite) return;
            onClose();
            onConfirm(invite);
          }}
          className="flex-1 rounded-xl bg-red-500 py-2.5 text-[13px] font-semibold text-white hover:bg-red-600"
        >
          取り消す
        </button>
      </div>
    </DetailOverlay>
  );
}

function LeaveHouseholdConfirmSheet({
  open,
  onClose,
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}) {
  const [leaving, setLeaving] = useState(false);
  return (
    <DetailOverlay open={open} onClose={leaving ? () => {} : onClose} title="共有をやめる">
      <p className="mb-2 text-[13px] font-medium text-[var(--gyokan-text)]">予定の共有をやめますか？</p>
      <ul className="mb-4 list-disc space-y-1 pl-5 text-[13px] leading-relaxed text-gray-500">
        <li>あなたが作った共有の予定は、コピーがあなたの手元に残ります。元の予定は、グループに残ります。</li>
        <li>ほかの人が作った予定は、あなたからは見えなくなります。</li>
        <li>あなたが、ほかの人の予定にした編集は、そのまま残ります。履歴では「以前のメンバー」と表示されます。</li>
        <li>予定が消えることはありません。</li>
        <li>あなたが作った、使われていない招待リンクは、使えなくなります。</li>
        <li>もう一度共有するには、新しい招待が必要です。</li>
      </ul>
      <div className="flex gap-2">
        <button
          type="button"
          disabled={leaving}
          onClick={onClose}
          className="flex-1 rounded-xl border border-black/[0.08] py-2.5 text-[13px] font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-50"
        >
          キャンセル
        </button>
        <button
          type="button"
          disabled={leaving}
          onClick={async () => {
            setLeaving(true);
            await onConfirm();
            // Still here: it failed (the error is shown on the settings screen).
            setLeaving(false);
            onClose();
          }}
          className="flex-1 rounded-xl bg-red-500 py-2.5 text-[13px] font-semibold text-white hover:bg-red-600 disabled:opacity-50"
        >
          {leaving ? "処理しています…" : "共有をやめる"}
        </button>
      </div>
    </DetailOverlay>
  );
}

/**
 * One member in 「共有しているメンバー」: the name, 「グループを作った人」 under
 * the owner's name, and a red 「外す」 for the others when I may remove them
 * (get_member_remove_info decides).
 */
function HouseholdMemberRow({
  member,
  isOwner,
  onRemove,
}: {
  member: HouseholdMember;
  isOwner: boolean;
  /** Set only when this member can be removed by me. */
  onRemove?: () => void;
}) {
  const name = member.isMe ? `${member.displayName?.trim() || "未設定"}(自分)` : memberLabel(member);
  return (
    <div className="flex items-center justify-between gap-2 px-4 py-2.5">
      <div className="min-w-0">
        <p className="truncate text-[13px] text-[var(--gyokan-text)]">{name}</p>
        {isOwner && <p className="gyokan-muted truncate text-[11px]">グループを作った人</p>}
      </div>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={`${name}を外す`}
          className="shrink-0 rounded-lg border border-red-200 px-2.5 py-1 text-[12px] font-medium text-red-500 hover:bg-red-50"
        >
          外す
        </button>
      )}
    </div>
  );
}

function RemoveMemberConfirmSheet({
  member,
  onClose,
  onConfirm,
}: {
  member: HouseholdMember | null;
  onClose: () => void;
  /** Removes the member; the sheet stays open (with the message) when it failed. */
  onConfirm: (member: HouseholdMember) => Promise<RemoveMemberResult>;
}) {
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const removingRef = useRef(false);

  const name = member?.displayName?.trim() || null;
  // "〇〇さん", or "このメンバー" without a name (never "メンバーさん").
  const subject = name ? `${name}さん` : "このメンバー";

  const close = () => {
    if (removingRef.current) return;
    setError(null);
    onClose();
  };

  const runRemove = async () => {
    if (!member || removingRef.current) return;
    removingRef.current = true;
    setRemoving(true);
    setError(null);
    const result = await onConfirm(member);
    removingRef.current = false;
    setRemoving(false);
    if (result.ok) {
      onClose();
      return;
    }
    setError(REMOVE_MEMBER_ERROR_MESSAGES[result.code]);
  };

  return (
    <DetailOverlay open={!!member} onClose={close} title="メンバーを外す">
      <p className="mb-2 text-[15px] font-semibold leading-snug text-[var(--gyokan-text)]">
        {subject}を、グループから外しますか？
      </p>
      <ul className="mb-4 list-disc space-y-1 pl-5 text-[13px] leading-relaxed text-gray-500">
        <li>{subject}は、これからは、グループの予定を見られなくなります。</li>
        <li>{subject}が作った共有の予定は、グループに残ります。作った人は、「以前のメンバー」と表示されます。</li>
        <li>
          {subject}の「自分だけ」の予定は、{subject}のものとして残ります。
        </li>
        <li>{subject}が作った、まだ使われていない招待リンクは、使えなくなります。</li>
        <li>元に戻せません。もう一度招待すれば、参加できます。</li>
      </ul>
      {error && (
        <p role="alert" className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-[13px] leading-relaxed text-red-600">
          {error}
        </p>
      )}
      {removing && (
        <p role="status" className="mb-3 text-center text-[13px] text-gray-500">
          手続き中です…
        </p>
      )}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={close}
          disabled={removing}
          className="flex-1 rounded-xl border border-black/[0.08] py-2.5 text-[13px] font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-40"
        >
          やめる
        </button>
        <button
          type="button"
          onClick={() => void runRemove()}
          disabled={removing}
          className="flex-1 rounded-xl bg-red-500 py-2.5 text-[13px] font-semibold text-white hover:bg-red-600 disabled:opacity-40"
        >
          外す
        </button>
      </div>
    </DetailOverlay>
  );
}

const PUSH_STATUS_LABELS: Record<PushStatus, string> = {
  checking: "確認しています…",
  unsupported: "この端末では使えません",
  ios_needs_home_screen: "ホーム画面に追加が必要です",
  not_configured: "準備中",
  default: "オフ",
  denied: "許可されていません",
  granted_off: "オフ",
  on: "オン",
};

const PUSH_ABOUT =
  "毎朝「今日の予定」を、前の日の夜に「明日の予定」を、まとめて通知でお知らせします。予定が無い日は、届きません。";

const PUSH_STATUS_NOTES: Record<PushStatus, string | null> = {
  checking: null,
  unsupported:
    "このブラウザでは、通知を受け取れません。通知に対応したブラウザ(Chrome、Edge など)や、ホーム画面に追加した行間で開いてください。",
  ios_needs_home_screen:
    "iPhone・iPad では、行間を「ホーム画面に追加」して、そこから開くと、通知を受け取れます。Safari の共有ボタン(四角と上向きの矢印)から、「ホーム画面に追加」を選んでください。",
  not_configured: "通知の準備をしています。もうしばらくお待ちください。",
  default: PUSH_ABOUT,
  denied:
    "この端末で、行間の通知が許可されていません。端末やブラウザの設定で、通知を許可してから、もう一度この画面を開いてください。",
  granted_off: PUSH_ABOUT,
  on: "この端末で、予定のまとめを受け取っています。予定が無い日は、届きません。",
};

function SettingsActionRow({
  label,
  onClick,
  disabled,
  destructive = false,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  destructive?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`flex w-full items-center px-4 py-2.5 text-left text-[13px] font-medium transition-colors hover:bg-black/[0.02] active:bg-black/[0.04] disabled:opacity-40 ${
        destructive ? "text-red-500" : "text-[var(--gyokan-accent2)]"
      }`}
    >
      {label}
    </button>
  );
}

function SettingsTimeRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-2 px-4 py-2">
      <span className="truncate text-[13px] text-[var(--gyokan-text)]">{label}</span>
      {/* 16px: iPhone zooms the page into a smaller input on focus. */}
      <input
        type="time"
        value={value}
        onChange={(e) => {
          if (/^\d{2}:\d{2}$/.test(e.target.value)) onChange(e.target.value);
        }}
        className="shrink-0 rounded-lg border border-black/[0.08] bg-white px-2 py-1 text-[16px] text-[var(--gyokan-text)] outline-none focus:border-[var(--gyokan-accent2)]"
      />
    </label>
  );
}

// 設定 › 通知: Web Push of the morning / evening summaries of events
// (lib/push/client.ts, public/sw.js, app/api/push/).
function NotificationSettingsSection({ push }: { push: ReturnType<typeof usePushNotifications> }) {
  const { status, prefs, busy, message, enable, disable, sendTest, updatePrefs } = push;
  const canTurnOn = status === "default" || status === "granted_off";
  const note = PUSH_STATUS_NOTES[status];
  return (
    <>
      <SettingsGroupTitle>通知</SettingsGroupTitle>
      <SettingsCard>
        <SettingsRow label="予定のまとめの通知" value={PUSH_STATUS_LABELS[status]} />
        {canTurnOn && (
          <>
            <SettingsDivider />
            <SettingsActionRow
              label={busy ? "準備しています…" : "通知を受け取る"}
              onClick={() => void enable()}
              disabled={busy}
            />
          </>
        )}
        {status === "on" && (
          <>
            <SettingsDivider />
            <SettingsActionRow label="テスト通知を送る" onClick={() => void sendTest()} disabled={busy} />
            <SettingsDivider />
            <SettingsActionRow
              label="この端末の通知をやめる"
              onClick={() => void disable()}
              disabled={busy}
              destructive
            />
          </>
        )}
      </SettingsCard>
      {note && <p className="-mt-2 px-1 text-[12px] leading-relaxed text-gray-400">{note}</p>}
      {message && (
        <p
          role={message.tone === "error" ? "alert" : "status"}
          className={`-mt-2 rounded-xl px-4 py-3 text-[12px] ${
            message.tone === "error" ? "bg-red-50 text-red-600" : "bg-black/[0.03] text-gray-600"
          }`}
        >
          {message.text}
        </p>
      )}

      {prefs !== null && prefs !== "missing" && prefs !== "error" && (
        <>
          <SettingsSectionHeading>通知する内容</SettingsSectionHeading>
            <SettingsCard>
              <SettingsToggleRow
                label="朝の通知(今日の予定)"
                checked={prefs.morningEnabled}
                onChange={(value) => updatePrefs({ ...prefs, morningEnabled: value })}
              />
              {prefs.morningEnabled && (
                <>
                  <SettingsDivider />
                  <SettingsTimeRow
                    label="朝の通知の時刻"
                    value={prefs.morningTime}
                    onChange={(value) => updatePrefs({ ...prefs, morningTime: value }, { debounce: true })}
                  />
                </>
              )}
              <SettingsDivider />
              <SettingsToggleRow
                label="夜の通知(明日の予定)"
                checked={prefs.eveningEnabled}
                onChange={(value) => updatePrefs({ ...prefs, eveningEnabled: value })}
              />
              {prefs.eveningEnabled && (
                <>
                  <SettingsDivider />
                  <SettingsTimeRow
                    label="夜の通知の時刻"
                    value={prefs.eveningTime}
                    onChange={(value) => updatePrefs({ ...prefs, eveningTime: value }, { debounce: true })}
                  />
                </>
              )}
              <SettingsDivider />
              <SettingsToggleRow
                label="予定のタイトルを表示する"
                checked={prefs.includeTitles}
                onChange={(value) => updatePrefs({ ...prefs, includeTitles: value })}
              />
            </SettingsCard>
          <p className="-mt-2 px-1 text-[12px] leading-relaxed text-gray-400">
            この設定は、通知を受け取るすべての端末で同じです。タイトルを表示しないときは、「予定が◯件あります」とだけ届きます。通知は、ロック画面にも表示されることがあります。
          </p>
        </>
      )}
      {prefs === "error" && (
        <p role="alert" className="-mt-2 rounded-xl bg-red-50 px-4 py-3 text-[12px] text-red-600">
          通知の設定を読み込めませんでした。
        </p>
      )}
    </>
  );
}

function AppSettingsPanel({
  userId,
  userEmail,
  loadError,
  caseSaveError,
  modePreferences,
  onModePreferencesChange,
  modePrefsSaveError,
  appTitle,
  onAppTitleChange,
  onOpenTheme,
  onShowCompletedTasks,
  onSignOut,
  loginMethods,
}: {
  /** How this account signs in ("email", "google"); see loginMethodsOf. */
  loginMethods: string[];
  userEmail?: string | null;
  loadError?: string | null;
  caseSaveError?: string | null;
  modePreferences: ModePreferences;
  onModePreferencesChange: (next: ModePreferences) => void;
  modePrefsSaveError?: string | null;
  appTitle: string;
  onAppTitleChange: (title: string) => void;
  onOpenTheme: () => void;
  onShowCompletedTasks: () => void;
  onSignOut: () => void;
  userId: string;
}) {
  const household = useHousehold(userId);
  const push = usePushNotifications(userId);
  // Logging out stops this device's notifications first (so the next person
  // signing in here doesn't get mine) — but never holds up the logout.
  const signOutStoppingPush = async () => {
    if (push.status === "on") {
      await Promise.race([push.disable({ quiet: true }), new Promise((resolve) => setTimeout(resolve, 2000))]);
    }
    onSignOut();
  };
  const [inviteSheetOpen, setInviteSheetOpen] = useState(false);
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<HouseholdInvite | null>(null);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<HouseholdMember | null>(null);
  const [removedNotice, setRemovedNotice] = useState<string | null>(null);
  // The 「外しました」 notice goes away by itself after a few seconds.
  useEffect(() => {
    if (!removedNotice) return;
    const timer = setTimeout(() => setRemovedNotice(null), 4000);
    return () => clearTimeout(timer);
  }, [removedNotice]);
  const removeMember = async (member: HouseholdMember): Promise<RemoveMemberResult> => {
    const result = await household.removeMember(member.userId);
    if (result.ok) {
      const name = member.displayName?.trim();
      setRemovedNotice(name ? `${name}さんをグループから外しました。` : "メンバーをグループから外しました。");
    }
    return result;
  };
  const removeInfo = household.removeInfo;
  const hasOtherMembers = household.members.some((member) => !member.isMe);
  const leaveHousehold = async () => {
    // The events on screen still include the others' — reload everything so
    // the app shows only what is mine now.
    if (await household.leave()) window.location.reload();
  };
  const openInvite = async () => {
    setInviteLink(null);
    const link = await household.createInviteLink();
    if (!link) return;
    setInviteLink(link);
    setInviteSheetOpen(true);
  };
  const {
    showProjects,
    showCases,
    projectLabel,
    caseLabel,
    homeCaseColumns,
    defaultEventColor,
    setShowProjects,
    setShowCases,
    setProjectLabel,
    setCaseLabel,
    setHomeCaseColumns,
    setDefaultEventColor,
  } = useDisplaySettings();
  const { theme } = useGyokanTheme();

  const [editField, setEditField] = useState<SettingsEditField | null>(null);
  const [columnsPickerOpen, setColumnsPickerOpen] = useState(false);
  const [eventColorPickerOpen, setEventColorPickerOpen] = useState(false);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [startupModePickerOpen, setStartupModePickerOpen] = useState(false);
  const [modeNotice, setModeNotice] = useState<string | null>(null);
  const [passwordSheetOpen, setPasswordSheetOpen] = useState(false);
  const [exportSheetOpen, setExportSheetOpen] = useState(false);
  const [deleteSheetOpen, setDeleteSheetOpen] = useState(false);

  const usesEmailLogin = loginMethods.includes("email");
  const usesGoogleLogin = loginMethods.includes("google");
  const loginMethodText = loginMethods.length > 0 ? loginMethods.map(loginMethodLabel).join("・") : "不明";
  const buildTimeText = formatBuildTime();
  // Settings kept on this device (not in the database), for the export.
  const exportDeviceSettings: ExportDeviceSettings = {
    app_title: appTitle,
    theme: theme.name,
    show_projects: showProjects,
    show_cases: showCases,
    project_label: projectLabel,
    case_label: caseLabel,
    home_case_columns: homeCaseColumns,
    default_event_color: defaultEventColor,
    show_work_mode: modePreferences.showWorkMode,
    show_private_mode: modePreferences.showPrivateMode,
    default_mode: modePreferences.defaultMode,
  };

  const setModeShown = (mode: AppModeKey, shown: boolean) => {
    const next: ModePreferences = {
      ...modePreferences,
      ...(mode === "work" ? { showWorkMode: shown } : { showPrivateMode: shown }),
    };
    // One mode must always be shown: the one being switched off stays on.
    if (!next.showWorkMode && !next.showPrivateMode) {
      setModeNotice(
        `両方のモードを非表示にはできません。${MODE_NAMES[mode]}モードは表示したままにしました。`,
      );
      return;
    }
    setModeNotice(null);
    onModePreferencesChange(next);
  };

  const saveEditField = (value: string) => {
    if (!editField) return;
    if (editField.key === "appTitle") onAppTitleChange(value);
    else if (editField.key === "projectLabel") setProjectLabel(value);
    else if (editField.key === "displayName") void household.saveDisplayName(value);
    else setCaseLabel(value);
  };

  return (
    <section className="space-y-4">
      {loadError && (
        <p className="rounded-xl bg-red-50 px-4 py-3 text-[13px] text-red-600">
          {loadError}
        </p>
      )}
      {caseSaveError && (
        <p className="rounded-xl bg-red-50 px-4 py-3 text-[13px] text-red-600">
          案件の保存に失敗しました: {caseSaveError}
        </p>
      )}

      <SettingsGroupTitle>アカウント</SettingsGroupTitle>
      <SettingsCard>
        <SettingsRow label="ログイン方法" value={loginMethodText} />
        <SettingsDivider />
        <SettingsRow label="メールアドレス" value={userEmail ?? "—"} />
        {usesEmailLogin && userEmail && (
          <>
            <SettingsDivider />
            <SettingsRow label="パスワードを変更" onClick={() => setPasswordSheetOpen(true)} />
          </>
        )}
        <SettingsDivider />
        <SettingsRow label="ログアウト" destructive onClick={() => setLogoutConfirmOpen(true)} />
      </SettingsCard>
      {usesGoogleLogin && !usesEmailLogin && (
        <p className="-mt-2 px-1 text-[12px] text-gray-400">
          Google でログインしています。パスワードは Google で管理されます。
        </p>
      )}

      <SettingsGroupTitle>表示</SettingsGroupTitle>
      <SettingsCard>
        <SettingsRow
          label="アプリ名"
          value={appTitle.trim() || DEFAULT_APP_TITLE}
          onClick={() =>
            setEditField({
              key: "appTitle",
              title: "アプリ名",
              value: appTitle,
              maxLength: 24,
              placeholder: DEFAULT_APP_TITLE,
            })
          }
        />
        <SettingsDivider />
        <SettingsRow label="テーマ" value={theme.name} onClick={onOpenTheme} />
      </SettingsCard>

      <SettingsCard>
        <SettingsToggleRow
          label="タスク管理モードを表示する"
          checked={modePreferences.showWorkMode}
          onChange={(shown) => setModeShown("work", shown)}
        />
        <SettingsDivider />
        <SettingsToggleRow
          label="プライベートモードを表示する"
          checked={modePreferences.showPrivateMode}
          onChange={(shown) => setModeShown("private", shown)}
        />
        {modePreferences.showWorkMode && modePreferences.showPrivateMode && (
          <>
            <SettingsDivider />
            <SettingsRow
              label="起動時に表示するモード"
              value={MODE_NAMES[modePreferences.defaultMode]}
              onClick={() => setStartupModePickerOpen(true)}
            />
          </>
        )}
      </SettingsCard>
      {modeNotice && (
        <p role="status" className="-mt-2 rounded-xl bg-amber-50 px-4 py-3 text-[12px] text-amber-700">
          {modeNotice}
        </p>
      )}
      {modePrefsSaveError && (
        <p role="alert" className="-mt-2 rounded-xl bg-red-50 px-4 py-3 text-[13px] text-red-600">
          モードの設定を保存できませんでした: {modePrefsSaveError}
        </p>
      )}

      {/* Tasks-mode-only settings: gone with the mode itself (the left
          menu's project list is hidden then too, see Home). */}
      {modePreferences.showWorkMode && (
        <>
          <SettingsSectionHeading>タスク管理モード</SettingsSectionHeading>
          <SettingsCard>
            <SettingsToggleRow label={`${projectLabel}の表示`} checked={showProjects} onChange={setShowProjects} />
            <SettingsDivider />
            <SettingsRow
              label={`${projectLabel}の名称`}
              value={projectLabel}
              onClick={() =>
                setEditField({
                  key: "projectLabel",
                  title: `${projectLabel}の名称`,
                  value: projectLabel,
                  maxLength: 16,
                  placeholder: DEFAULT_PROJECT_LABEL,
                })
              }
            />
            <SettingsDivider />
            <SettingsToggleRow label={`${caseLabel}の表示`} checked={showCases} onChange={setShowCases} />
            <SettingsDivider />
            <SettingsRow
              label={`${caseLabel}の名称`}
              value={caseLabel}
              onClick={() =>
                setEditField({
                  key: "caseLabel",
                  title: `${caseLabel}の名称`,
                  value: caseLabel,
                  maxLength: 16,
                  placeholder: DEFAULT_CASE_LABEL,
                })
              }
            />
            <SettingsDivider />
            <SettingsRow
              label={`進行中の${caseLabel}の列数`}
              value={`${homeCaseColumns}列`}
              onClick={() => setColumnsPickerOpen(true)}
            />
          </SettingsCard>
        </>
      )}

      {/* Private-mode-only settings, likewise gone with the mode. */}
      {modePreferences.showPrivateMode && (
        <>
          <SettingsSectionHeading>プライベートモード</SettingsSectionHeading>
          <SettingsCard>
            <SettingsRow
              label="予定の既定の色"
              value={
                <span
                  className="inline-block h-4 w-4 rounded-full"
                  style={{ backgroundColor: defaultEventColor }}
                />
              }
              onClick={() => setEventColorPickerOpen(true)}
            />
          </SettingsCard>
        </>
      )}

      {/* Sharing private-mode events with family (households). */}
      <SettingsGroupTitle>予定の共有</SettingsGroupTitle>
      <SettingsCard>
        <SettingsRow
          label="表示名"
          value={household.myDisplayName ?? "未設定"}
          onClick={() =>
            setEditField({
              key: "displayName",
              title: "表示名",
              value: household.myDisplayName ?? "",
              maxLength: DISPLAY_NAME_MAX,
              placeholder: "メンバーに表示される名前",
            })
          }
        />
      </SettingsCard>
      <div>
        <SettingsSectionHeading>
          共有しているメンバー
          {household.membersLoaded && household.memberLimit != null
            ? `(${household.members.length}/${household.memberLimit}人)`
            : ""}
        </SettingsSectionHeading>
        <SettingsCard>
          {/* In join order; my own row is marked (自分). Who is the owner and
              whether I may remove anyone come from the database
              (get_member_remove_info); without it, no 「外す」. */}
          {household.members.map((member) => (
            <Fragment key={member.userId}>
              <HouseholdMemberRow
                member={member}
                isOwner={removeInfo?.ownerUserId != null && removeInfo.ownerUserId === member.userId}
                onRemove={removeInfo?.canRemove && !member.isMe ? () => setRemoveTarget(member) : undefined}
              />
              <SettingsDivider />
            </Fragment>
          ))}
          <SettingsRow
            label="メンバーを招待"
            value={
              household.isFull
                ? `上限(${household.memberLimit}人)に達しています`
                : household.remainingSeats != null
                  ? `あと${household.remainingSeats}人招待できます`
                  : undefined
            }
            onClick={household.isFull || household.loading ? undefined : () => void openInvite()}
          />
          {/* Only while I share with someone. */}
          {hasOtherMembers && (
            <>
              <SettingsDivider />
              <SettingsRow label="共有をやめる" destructive onClick={() => setLeaveConfirmOpen(true)} />
            </>
          )}
        </SettingsCard>
      </div>
      {removedNotice && (
        <p role="status" className="-mt-2 rounded-xl bg-emerald-50 px-4 py-3 text-[13px] leading-relaxed text-emerald-800">
          {removedNotice}
        </p>
      )}
      {removeInfo && !removeInfo.canRemove && hasOtherMembers && (
        <p className="-mt-2 px-1 text-[12px] text-gray-400">メンバーを外せるのは、グループを作った人だけです。</p>
      )}
      <p className="-mt-2 px-1 text-[12px] text-gray-400">
        プライベートモードの予定を、メンバーと一緒に見て、追加・編集できます。タスクは共有されません。
      </p>
      {/* Alone in the household: the first person to join makes my events so
          far 自分だけ (migration 20261124_join_inviter_private.sql). */}
      {household.membersLoaded && household.members.length === 1 && !household.isFull && (
        <p role="note" className="-mt-2 rounded-xl bg-amber-50 px-4 py-3 text-[12px] leading-relaxed text-amber-800">
          このリンクで誰かが参加すると、あなたのこれまでの予定は、すべて「自分だけ」になります。ほかのメンバーには見えません。あとから、予定を1件ずつ「共有」に変えられます。
        </p>
      )}
      {/* Invite links (left out while the database has no invite list —
          migration 20261122_invite_expiry.sql not run yet). */}
      {household.invites && (
        <>
          <div>
            <SettingsSectionHeading>招待リンク</SettingsSectionHeading>
            <SettingsCard>
              {household.invites.length === 0 ? (
                <SettingsRow label="まだ招待リンクはありません" />
              ) : (
                household.invites.map((invite, index) => (
                  <Fragment key={invite.id}>
                    {index > 0 && <SettingsDivider />}
                    <HouseholdInviteRow invite={invite} onRevoke={setRevokeTarget} />
                  </Fragment>
                ))
              )}
            </SettingsCard>
          </div>
          <p className="-mt-2 px-1 text-[12px] text-gray-400">
            招待リンクの有効期限は7日間です。使われていないリンクは、ここから取り消せます。
          </p>
          {/* More open invites than free seats (possible once the limit is
              above 2): whoever joins first gets in. */}
          {!household.isFull &&
            household.remainingSeats != null &&
            household.activeInviteCount > household.remainingSeats && (
              <p role="status" className="-mt-2 rounded-xl bg-amber-50 px-4 py-3 text-[12px] text-amber-700">
                使われていない招待が{household.activeInviteCount}件あります。先に参加した人から順に入れます。
              </p>
            )}
        </>
      )}
      {household.error && (
        <p role="alert" className="-mt-2 rounded-xl bg-red-50 px-4 py-3 text-[13px] text-red-600">
          {household.error}
        </p>
      )}

      <NotificationSettingsSection push={push} />

      <SettingsGroupTitle>データ</SettingsGroupTitle>
      <SettingsCard>
        <SettingsRow label="完了済みタスクを見る" onClick={onShowCompletedTasks} />
        <SettingsDivider />
        <SettingsRow label="データの書き出し" onClick={() => setExportSheetOpen(true)} />
        <SettingsDivider />
        <SettingsRow label="データ保存" value="Supabase" />
      </SettingsCard>

      <SettingsGroupTitle>規約とお問い合わせ</SettingsGroupTitle>
      <SettingsCard>
        <SettingsLinkRow label="利用規約" href={TERMS_PATH} />
        <SettingsDivider />
        <SettingsLinkRow label="プライバシーポリシー" href={PRIVACY_PATH} />
        <SettingsDivider />
        {CONTACT_EMAIL ? (
          <SettingsLinkRow label="お問い合わせ" href={`mailto:${CONTACT_EMAIL}`} />
        ) : (
          <SettingsRow label="お問い合わせ" value="準備中" />
        )}
      </SettingsCard>
      {!CONTACT_EMAIL && (
        <p className="-mt-2 px-1 text-[12px] text-gray-400">お問い合わせ窓口は準備中です。</p>
      )}

      <SettingsGroupTitle>アプリについて</SettingsGroupTitle>
      <p className="px-1 pb-2 text-[11px] leading-relaxed text-gray-400">
        行間 バージョン {APP_VERSION || "—"}
        {BUILD_COMMIT_SHORT ? `(${BUILD_COMMIT_SHORT})` : ""}
        {buildTimeText ? <><br />ビルド日時 {buildTimeText}</> : null}
      </p>

      {/* 退会: kept quiet, at the very bottom. */}
      <div className="px-1 pb-2">
        <button
          type="button"
          onClick={() => setDeleteSheetOpen(true)}
          className="text-[12px] text-red-500 underline-offset-2 hover:underline"
        >
          退会する
        </button>
      </div>
      <AccountDeletionSheet
        open={deleteSheetOpen}
        onClose={() => setDeleteSheetOpen(false)}
        onOpenExport={() => setExportSheetOpen(true)}
        // Unknown (null) until the member list, including me, has loaded:
        // then both cases are explained.
        othersInFamily={
          household.membersLoaded && household.members.some((m) => m.isMe)
            ? household.members.filter((m) => !m.isMe).length
            : null
        }
      />

      {userEmail && usesEmailLogin && (
        <PasswordChangeSheet
          open={passwordSheetOpen}
          email={userEmail}
          onClose={() => setPasswordSheetOpen(false)}
        />
      )}
      <ExportDataSheet
        open={exportSheetOpen}
        onClose={() => setExportSheetOpen(false)}
        userId={userId}
        account={{ email: userEmail ?? null, loginMethods }}
        deviceSettings={exportDeviceSettings}
      />

      <SettingsEditSheet
        open={!!editField}
        title={editField?.title ?? ""}
        value={editField?.value ?? ""}
        maxLength={editField?.maxLength ?? 24}
        placeholder={editField?.placeholder ?? ""}
        onSave={saveEditField}
        onClose={() => setEditField(null)}
      />

      <HouseholdInviteSheet
        key={inviteLink ?? "none"}
        open={inviteSheetOpen}
        onClose={() => setInviteSheetOpen(false)}
        link={inviteLink}
        hasExpiry={household.invites !== null}
        sharesWithJoiner={household.membersLoaded && household.members.length >= 2}
      />
      <RemoveMemberConfirmSheet
        key={removeTarget?.userId ?? "none"}
        member={removeTarget}
        onClose={() => setRemoveTarget(null)}
        onConfirm={removeMember}
      />
      <RevokeInviteConfirmSheet
        invite={revokeTarget}
        onClose={() => setRevokeTarget(null)}
        onConfirm={(invite) => void household.revokeInvite(invite.id)}
      />
      <LeaveHouseholdConfirmSheet
        open={leaveConfirmOpen}
        onClose={() => setLeaveConfirmOpen(false)}
        onConfirm={leaveHousehold}
      />
      <ColumnsPickerSheet
        open={columnsPickerOpen}
        onClose={() => setColumnsPickerOpen(false)}
        value={homeCaseColumns}
        caseLabel={caseLabel}
        onSelect={setHomeCaseColumns}
      />

      <StartupModePickerSheet
        open={startupModePickerOpen}
        onClose={() => setStartupModePickerOpen(false)}
        value={modePreferences.defaultMode}
        onSelect={(mode) => onModePreferencesChange({ ...modePreferences, defaultMode: mode })}
      />

      <EventColorPickerSheet
        open={eventColorPickerOpen}
        onClose={() => setEventColorPickerOpen(false)}
        value={defaultEventColor}
        onSelect={setDefaultEventColor}
      />

      <LogoutConfirmSheet
        open={logoutConfirmOpen}
        onClose={() => setLogoutConfirmOpen(false)}
        onConfirm={() => void signOutStoppingPush()}
      />
    </section>
  );
}


/**
 * Single shared render path for both the tasks-mode bottom nav and the
 * private-mode footer, so their icon row can never visually drift apart —
 * only the outer positioning (fixed overlay vs. in-flow flex sibling)
 * differs, since the two modes' surrounding page shells differ. The row
 * height and bottom padding both read from the --gyokan-mobile-bar-* CSS
 * variables defined once in globals.css — nothing else may hardcode this
 * bar's size; anything that needs to reserve space for it must read
 * --gyokan-mobile-bar-h from there too.
 */
function MobileBarShell({
  as,
  hidden = false,
  children,
}: {
  as: "nav" | "footer";
  hidden?: boolean;
  children: ReactNode;
}) {
  const Tag = as;
  return (
    <Tag
      className={`${as === "nav" ? "fixed bottom-0 left-0 right-0 z-40" : "shrink-0"} border-t border-[var(--gyokan-border)] bg-[color-mix(in_srgb,var(--gyokan-surface)_88%,transparent)] backdrop-blur-2xl lg:hidden ${hidden ? "hidden" : ""}`}
      style={{ paddingBottom: "var(--gyokan-mobile-bar-pad-b)" }}
    >
      <div
        className="mx-auto flex max-w-lg items-center justify-around px-1"
        style={{ height: "var(--gyokan-mobile-bar-row-h)" }}
      >
        {children}
      </div>
    </Tag>
  );
}

function MobileBarButton({
  icon,
  label,
  active,
  onClick,
}: {
  icon: string;
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex flex-1 flex-col items-center gap-0.5 py-2.5 transition-all duration-200 ${
        active ? "text-[var(--gyokan-accent2)]" : "text-gray-500"
      }`}
    >
      <Icon name={icon} className="h-5 w-5" />
      <span className="text-[9px] font-medium">{label}</span>
    </button>
  );
}

export default function Home() {
  const isClient = useIsClient();
  const isWideScreen = useIsWideScreen();
  const router = useRouter();
  const {
    user,
    authReady,
    authChecked,
    dataReady,
    loadError,
    caseSaveError,
    taskSaveError,
    dismissTaskSaveError,
    modePreferences,
    saveModePreferences,
    modePrefsSaveError,
    projectNames,
    projects,
    projectColors,
    tasks,
    cases,
    memos,
    dailyMemos,
    dailyDiaries,
    setProjectColor,
    addProject,
    replaceProjects,
    deleteProject,
    saveViewDate,
    signOut,
    reload,
    addTask: persistAddTask,
    replaceTasks,
    replaceCases,
    updateCase,
    toggleCase,
    deleteCase,
    deleteTask,
    addCase,
    saveProjectMemo,
    deleteProjectMemo,
    saveDailyMemo,
    saveDailyDiary,
  } = useGyokanData();

  const isPaidMember = useMemo(() => isGyokanPaidMember(user), [user]);

  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [taskModalDefaultProject, setTaskModalDefaultProject] = useState<string | undefined>();
  const [taskModalDefaultDate, setTaskModalDefaultDate] = useState<string | undefined>();
  const [taskModalDefaultCaseId, setTaskModalDefaultCaseId] = useState<string | undefined>();
  const [caseModalOpen, setCaseModalOpen] = useState(false);
  const [caseModalDefaultProject, setCaseModalDefaultProject] = useState<string | undefined>();
  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [selectedCase, setSelectedCase] = useState<CaseItem | null>(null);
  const [viewingCaseId, setViewingCaseId] = useState<string | null>(null);
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);
  const [mobileTab, setMobileTab] = useState<MobileTab>("home");
  const [memoSheetOpen, setMemoSheetOpen] = useState(false);
  const [themePickerOpen, setThemePickerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [allCasesListOpen, setAllCasesListOpen] = useState(false);
  const [completedTasksOpen, setCompletedTasksOpen] = useState(false);
  const [appTitle, setAppTitle] = useState(DEFAULT_APP_TITLE);
  const [displaySettings, setDisplaySettings] = useState(DEFAULT_DISPLAY_SETTINGS);
  const [appModeState, setAppMode] = useState<"tasks" | "private">("tasks");
  const modePrefs = modePreferences ?? DEFAULT_MODE_PREFERENCES;
  // Only switchable when both modes are shown.
  const canSwitchMode = modePrefs.showWorkMode && modePrefs.showPrivateMode;
  // A hidden mode is never the one on screen, whatever got it there.
  const appMode: "tasks" | "private" = isModeShown(modePrefs, appModeState === "private" ? "private" : "work")
    ? appModeState
    : appModeState === "private"
      ? "tasks"
      : "private";

  // Open in the configured mode once the settings have loaded.
  const startupModeAppliedRef = useRef(false);
  useEffect(() => {
    if (!modePreferences || startupModeAppliedRef.current) return;
    startupModeAppliedRef.current = true;
    // "?mode=private" (e.g. right after joining a family's shared calendar)
    // opens private mode once, when it's shown; the parameter is then dropped.
    const url = new URL(window.location.href);
    const requested = url.searchParams.get("mode");
    if (requested) {
      url.searchParams.delete("mode");
      window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    }
    const opening =
      requested === "private" && isModeShown(modePreferences, "private")
        ? "private"
        : startupMode(modePreferences);
    setAppMode(opening === "private" ? "private" : "tasks");
  }, [modePreferences]);

  // An invite opened while signed out is picked up again here once signed
  // in (Google sign-in and sign-up confirmation e-mails both land on "/").
  useEffect(() => {
    if (!user || !dataReady) return;
    const pendingInvite = readPendingInvite();
    if (pendingInvite) router.replace(`/invite/${pendingInvite}`);
  }, [user, dataReady, router]);

  const handleModePreferencesChange = useCallback(
    (next: ModePreferences) => {
      // Leaving a mode that's being hidden: move to the one still shown.
      setAppMode((current) =>
        isModeShown(next, current === "private" ? "private" : "work")
          ? current
          : current === "private"
            ? "tasks"
            : "private",
      );
      void saveModePreferences(next);
    },
    [saveModePreferences],
  );

  useEffect(() => {
    if (!user?.id) return;
    setAppTitle(readAppTitle(user.id));
    setDisplaySettings(readDisplaySettings(user.id));
  }, [user?.id]);

  const handleDisplaySettingsChange = useCallback(
    (next: typeof DEFAULT_DISPLAY_SETTINGS) => {
      setDisplaySettings(next);
      writeDisplaySettings(next, user?.id);
    },
    [user?.id],
  );

  const { showProjects, showCases, projectLabel, caseLabel, homeCaseColumns } = displaySettings;
  // The left menu (PC) and the header show projects in both modes — but not
  // when tasks mode is hidden: projects belong to tasks mode, and with the
  // mode gone their settings are hidden too (AppSettingsPanel).
  const menuShowsProjects = showProjects && modePrefs.showWorkMode;

  const handleAppTitleChange = useCallback(
    (title: string) => {
      setAppTitle(title);
      writeAppTitle(title, user?.id);
    },
    [user?.id],
  );

  const openSettings = useCallback(() => {
    setSettingsOpen(true);
  }, []);
  const [activeProject, setActiveProject] = useState<string>(ALL_PROJECTS_LABEL);
  const [viewDateISO, setViewDateISO] = useState(() => todayISO());
  const [calendarPeekReset, setCalendarPeekReset] = useState(0);

  const viewDateLabel = formatDateJa(viewDateISO);
  const isAllProjects = activeProject === ALL_PROJECTS_LABEL;
  const effectiveAllProjects = isAllProjects || !showProjects;
  const viewingCase = viewingCaseId
    ? cases.find((c) => c.id === viewingCaseId) ?? null
    : null;

  const viewingCaseTasks = useMemo(() => {
    if (!viewingCaseId) return [];
    return sortCaseDetailTasks(tasks.filter((t) => t.caseId === viewingCaseId));
  }, [tasks, viewingCaseId]);

  const selectedCaseTasks = useMemo(() => {
    if (!selectedCase) return [];
    return sortCaseDetailTasks(tasks.filter((t) => t.caseId === selectedCase.id));
  }, [tasks, selectedCase]);

  useEffect(() => {
    if (!authReady || !authChecked) return;
    if (!user) {
      router.replace("/login");
    }
  }, [authReady, authChecked, user, router]);

  useEffect(() => {
    setViewingCaseId(null);
  }, [activeProject, mobileTab]);

  useEffect(() => {
    if (!showProjects) {
      setActiveProject(ALL_PROJECTS_LABEL);
      if (mobileTab === "projects") setMobileTab("home");
    }
  }, [showProjects, mobileTab]);

  useEffect(() => {
    if (!showCases) {
      setViewingCaseId(null);
      setSelectedCase(null);
    }
  }, [showCases]);

  useEffect(() => {
    if (!user || !dataReady) return;
    saveViewDate(viewDateISO);
  }, [viewDateISO, user, dataReady, saveViewDate]);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { delay: 220, tolerance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 280, tolerance: 10 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const ongoingCases = useMemo(
    () => cases.filter((c) => !c.done),
    [cases],
  );

  const orderedCases = useMemo(
    () => sortCasesByProjectOrder(cases, projects),
    [cases, projects],
  );

  const orderedOngoingCases = useMemo(
    () => orderedCases.filter((c) => !c.done),
    [orderedCases],
  );

  const caseById = useMemo(() => {
    const map: Record<string, CaseItem> = {};
    for (const item of cases) {
      map[item.id] = item;
    }
    return map;
  }, [cases]);

  const caseTitleById = useMemo(() => {
    const map: Record<string, string> = {};
    for (const item of cases) {
      map[item.id] = item.title;
    }
    return map;
  }, [cases]);

  const workTaskBuckets = useMemo(
    () =>
      buildTaskViewBuckets(tasks, viewDateISO, (task) =>
        isWorkTaskInView(task, activeProject, effectiveAllProjects, caseById),
      ),
    [tasks, viewDateISO, activeProject, effectiveAllProjects, caseById],
  );

  const privateTaskBuckets = useMemo(
    () =>
      buildTaskViewBuckets(tasks, viewDateISO, (task) =>
        taskBelongsToPrivateProject(task, caseById),
      ),
    [tasks, viewDateISO, caseById],
  );

  // "完了済みタスクを見る" in settings — all completed tasks belonging to
  // the mode the panel was opened from, most recently completed first, not
  // scoped to the currently-viewed date (unlike the buckets above).
  const completedTasksForMode = useMemo(() => {
    const wantPrivate = appMode === "private";
    return tasks
      .filter((t) => t.done && ((t.scope ?? "work") === "private") === wantPrivate)
      .sort((a, b) => (b.completedAt ?? b.date).localeCompare(a.completedAt ?? a.date));
  }, [tasks, appMode]);

  const showPrivateTaskSection = privateTaskBuckets.hasAny;

  const projectColorsValue = useMemo(
    () => ({
      colors: projectColors,
      setProjectColor,
      projectOptions: projectNames,
      cases,
      ongoingCases,
      caseTitleById,
    }),
    [projectColors, setProjectColor, projectNames, cases, ongoingCases, caseTitleById],
  );

  const incompleteOtherTasks = workTaskBuckets.incompleteOther;
  const ongoingRangeTasks = workTaskBuckets.ongoingRange;
  const displayedTasks = workTaskBuckets.displayed;

  const completedCasesCount = useMemo(
    () => cases.filter((c) => c.done).length,
    [cases],
  );

  const filterWorkTask = useCallback(
    (task: Task) => isWorkTaskInView(task, activeProject, effectiveAllProjects, caseById),
    [activeProject, effectiveAllProjects, caseById],
  );

  const filterPrivateTask = useCallback(
    (task: Task) => taskBelongsToPrivateProject(task, caseById),
    [caseById],
  );

  const goToToday = useCallback(() => {
    setViewDateISO(todayISO());
    setCalendarPeekReset((n) => n + 1);
  }, []);

  const goToDate = useCallback((iso: string) => {
    setViewDateISO(iso);
    setMobileTab("home");
  }, []);

  const handleRefresh = useCallback(async () => {
    await reload();
    goToToday();
  }, [reload, goToToday]);

  /*
   * Visible-list selectors for drag reordering.
   *
   * These have to reproduce the order buildTaskViewBuckets *renders*, sort and
   * all — a dnd-kit drop index refers to the list the user was looking at, so
   * resolving it against raw sort_order order silently lands the task in the
   * wrong slot as soon as any row is colour-flagged or completed.
   */
  const selectTopSectionTasks = useCallback(
    (prev: Task[], belongs: (task: Task) => boolean) =>
      sortTasksForViewDate(
        prev.filter((t) => belongs(t) && isTopSectionTask(t, viewDateISO)),
        viewDateISO,
      ),
    [viewDateISO],
  );

  const selectOngoingRangeTasks = useCallback(
    (prev: Task[], belongs: (task: Task) => boolean) =>
      sortOngoingRangeTasks(
        prev.filter((t) => belongs(t) && isOngoingRangeTask(t, viewDateISO)),
        viewDateISO,
      ),
    [viewDateISO],
  );

  const selectOverdueTasks = useCallback(
    (prev: Task[], belongs: (task: Task) => boolean) =>
      // Past deadlines are only surfaced up to today; future dates show none.
      viewDateISO > todayISO()
        ? []
        : sortTasksActiveFirst(
            prev.filter(
              (t) => belongs(t) && !t.done && !isRangeTask(t) && t.date < viewDateISO,
            ),
          ),
    [viewDateISO],
  );

  /**
   * Drag handlers for every task list, built once per mode — work and private
   * lists behave identically and differ only in which tasks belong to them.
   */
  const taskDrag = useMemo(() => {
    const handlersFor = (belongs: (task: Task) => boolean) => {
      const moveTo =
        (select: (prev: Task[], belongs: (task: Task) => boolean) => Task[]) =>
        (taskId: string, index: number) =>
          replaceTasks((prev) => moveWithinVisible(prev, select(prev, belongs), taskId, index));

      return {
        reorderToday: moveTo(selectTopSectionTasks),
        reorderOverdue: moveTo(selectOverdueTasks),
        /** Retags an overdue task as due today and splices it in at `index`. */
        moveToToday: (taskId: string, index: number) =>
          replaceTasks((prev) =>
            insertIntoVisible(prev, taskId, selectTopSectionTasks(prev, belongs), index, (t) => ({
              ...t,
              date: viewDateISO,
              dateEnd: undefined,
            })),
          ),
        reorderOngoingRange: ({ active, over }: DragEndEvent) => {
          if (!over || active.id === over.id) return;
          replaceTasks((prev) =>
            reorderWithinVisible(
              prev,
              selectOngoingRangeTasks(prev, belongs),
              String(active.id),
              String(over.id),
            ),
          );
        },
      };
    };

    return { work: handlersFor(filterWorkTask), private: handlersFor(filterPrivateTask) };
  }, [
    replaceTasks,
    viewDateISO,
    filterWorkTask,
    filterPrivateTask,
    selectTopSectionTasks,
    selectOngoingRangeTasks,
    selectOverdueTasks,
  ]);

  const handleCaseDragEnd = useCallback((event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    replaceCases((prev) => {
      const ongoing = prev.filter((c) => !c.done);
      const completed = prev.filter((c) => c.done);
      const oldIndex = ongoing.findIndex((c) => c.id === active.id);
      const newIndex = ongoing.findIndex((c) => c.id === over.id);
      if (oldIndex === -1 || newIndex === -1) return prev;
      return [...arrayMove(ongoing, oldIndex, newIndex), ...completed];
    });
  }, [replaceCases]);

  const handleProjectDragEnd = useCallback((event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    replaceProjects((prev) => {
      const oldIndex = prev.findIndex((p) => p.id === active.id);
      const newIndex = prev.findIndex((p) => p.id === over.id);
      if (oldIndex === -1 || newIndex === -1) return prev;
      return arrayMove(prev, oldIndex, newIndex);
    });
  }, [replaceProjects]);

  const handleAddProject = useCallback((name: string) => {
    const ok = addProject(name);
    if (ok) setActiveProject(name);
    return ok;
  }, [addProject]);

  const addTask = useCallback(
    (data: {
      title: string;
      date: string;
      dateEnd?: string;
      project: string;
      caseId?: string;
    }) => {
      const draft: Task = normalizeTask({
        id: "",
        title: data.title,
        time: "",
        date: data.date,
        dateEnd: data.dateEnd,
        done: false,
        project: data.project,
        caseId: data.caseId,
        sortOrder: 0,
      });
      persistAddTask({
        title: data.title,
        time: isRangeTask(draft)
          ? formatRangeTaskDeadline(draft)
          : formatTaskTimeLabel(data.date),
        date: data.date,
        dateEnd: draft.dateEnd,
        project: data.project,
        caseId: data.caseId,
      });
    },
    [persistAddTask],
  );

  const updateTask = useCallback(
    (
      id: string,
      data: {
        title: string;
        caseId?: string;
        date: string;
        dateEnd?: string;
        project?: string;
        memo?: string;
        color?: "red" | "yellow";
      },
    ) => {
      const linked = data.caseId ? caseById[data.caseId] : undefined;
      replaceTasks((prev) =>
        prev.map((t) => {
          if (t.id !== id) return t;
          const next: Task = {
            ...t,
            title: data.title,
            caseId: data.caseId || undefined,
            project: linked?.project ?? (data.project !== undefined ? data.project : t.project),
            date: data.date,
            dateEnd: data.dateEnd,
            memo: data.memo,
            color: data.color,
          };
          if (isRangeTask(next)) {
            next.time = formatRangeTaskDeadline(next);
          } else {
            next.time =
              data.date === todayISO()
                ? "今日"
                : data.date === tomorrowISO()
                  ? "明日"
                  : data.date.replace(/-/g, "/");
            next.dateEnd = undefined;
          }
          return normalizeTask(next);
        }),
      );
    },
    [replaceTasks, caseById],
  );

  const toggleTask = useCallback((id: string) => {
    replaceTasks((prev) => {
      const updated = prev.map((t) => {
        if (t.id !== id) return t;
        const nextDone = !t.done;
        const completedAt = nextDone ? normalizeTaskISODate(viewDateISO) : null;
        rememberTaskCompletedAt(id, completedAt);
        return {
          ...t,
          done: nextDone,
          completedAt,
        };
      });
      const task = updated.find((t) => t.id === id);
      if (!task || isRangeTask(task)) return updated;
      return sortTasksByDateWithDoneLast(updated, task.date);
    });
  }, [replaceTasks, viewDateISO]);

  const openAddCaseModal = useCallback((project?: string) => {
    setCaseModalDefaultProject(project);
    setCaseModalOpen(true);
  }, []);

  const closeAddCaseModal = useCallback(() => {
    setCaseModalOpen(false);
    setCaseModalDefaultProject(undefined);
  }, []);

  const openAddTaskModal = useCallback((project?: string, date?: string, caseId?: string) => {
    setTaskModalDefaultProject(project);
    setTaskModalDefaultDate(date);
    setTaskModalDefaultCaseId(caseId);
    setTaskModalOpen(true);
  }, []);

  const closeAddTaskModal = useCallback(() => {
    setTaskModalOpen(false);
    setTaskModalDefaultProject(undefined);
    setTaskModalDefaultDate(undefined);
    setTaskModalDefaultCaseId(undefined);
  }, []);

  const openTaskModalForView = useCallback(() => {
    openAddTaskModal(effectiveAllProjects ? undefined : activeProject, viewDateISO);
  }, [openAddTaskModal, effectiveAllProjects, activeProject, viewDateISO]);

  const openTaskModalForCase = useCallback(
    (caseItem: CaseItem) => {
      openAddTaskModal(caseItem.project, viewDateISO, caseItem.id);
    },
    [openAddTaskModal, viewDateISO],
  );

  const openProjectCase = useCallback((item: CaseItem) => {
    setViewingCaseId(item.id);
  }, []);

  const handleDeleteCase = useCallback(
    (id: string) => {
      deleteCase(id);
      setViewingCaseId((prev) => (prev === id ? null : prev));
      setSelectedCase((prev) => (prev?.id === id ? null : prev));
    },
    [deleteCase],
  );

  // ─── Project deletion ───
  const [projectDeleteTarget, setProjectDeleteTarget] = useState<string | null>(null);
  const [projectDeleteBusy, setProjectDeleteBusy] = useState(false);
  const [projectDeleteError, setProjectDeleteError] = useState<string | null>(null);

  const openProjectDelete = useCallback(() => {
    if (activeProject === ALL_PROJECTS_LABEL || activeProject === PRIVATE_PROJECT_NAME) return;
    setProjectDeleteError(null);
    setProjectDeleteTarget(activeProject);
  }, [activeProject]);

  // Only where the project's own page is on screen (tasks mode, a project
  // chosen, not a case's page, not the phones' settings page).
  const showProjectDelete =
    appMode === "tasks" &&
    showProjects &&
    !isAllProjects &&
    activeProject !== PRIVATE_PROJECT_NAME &&
    !(showCases && viewingCase) &&
    !(mobileTab === "more" && !isWideScreen);

  const closeProjectDelete = useCallback(() => {
    setProjectDeleteTarget(null);
    setProjectDeleteError(null);
  }, []);

  // Same membership the views use (taskBelongsToProject): the task's own
  // project, or the project of the case it is linked to.
  const projectDeleteSummary = useMemo(() => {
    const name = projectDeleteTarget;
    if (!name) return { taskCount: 0, doneTaskCount: 0, caseCount: 0, memoCount: 0 };
    const projectTasks = tasks.filter(
      (t) => t.project === name || (!!t.caseId && caseById[t.caseId]?.project === name),
    );
    return {
      taskCount: projectTasks.length,
      doneTaskCount: projectTasks.filter((t) => t.done).length,
      caseCount: cases.filter((c) => c.project === name).length,
      memoCount: memos.filter((m) => m.project === name).length,
    };
  }, [projectDeleteTarget, tasks, cases, memos, caseById]);

  const confirmProjectDelete = useCallback(
    async (mode: ProjectDeleteMode) => {
      const name = projectDeleteTarget;
      if (!name || projectDeleteBusy) return;
      setProjectDeleteBusy(true);
      setProjectDeleteError(null);
      const result = await deleteProject(name, mode);
      setProjectDeleteBusy(false);
      if (!result.ok) {
        setProjectDeleteError(
          result.partial
            ? `途中で失敗したため、一部だけ削除された可能性があります。いまの状態を読み込み直しました。画面を確かめて、必要ならもう一度お試しください。(${result.message})`
            : `${projectLabel}は削除されませんでした。通信の状態を確かめて、もう一度お試しください。(${result.message})`,
        );
        return;
      }
      setProjectDeleteTarget(null);
      setViewingCaseId(null);
      setSelectedCase(null);
      setSelectedTask(null);
      // Back to the project list: phones show it on the projects tab, PC in the left menu.
      setActiveProject(ALL_PROJECTS_LABEL);
      if (!isWideScreen) setMobileTab("projects");
    },
    [projectDeleteTarget, projectDeleteBusy, deleteProject, projectLabel, isWideScreen],
  );

  const mobileTabs = useMemo(() => {
    const tabs: {
      id: MobileTab;
      label: string;
      icon: "home" | "folder" | "memo" | "diary" | "settings";
    }[] = [{ id: "home", label: "ホーム", icon: "home" }];
    if (showProjects) {
      tabs.push({ id: "projects", label: projectLabel, icon: "folder" });
    }
    tabs.push(
      { id: "memo", label: "メモ", icon: "memo" },
      { id: "diary", label: "日記", icon: "diary" },
      { id: "more", label: "設定", icon: "settings" },
    );
    return tabs;
  }, [showProjects, projectLabel]);

  if (!isClient || !authReady || (user && !dataReady)) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[var(--gyokan-bg)] px-6">
        <div className="h-7 w-7 animate-pulse rounded-full bg-gray-200" />
        {loadError && (
          <p className="max-w-sm text-center text-[13px] text-red-600">
            データの読み込みに問題があります: {loadError}
          </p>
        )}
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[var(--gyokan-bg)] px-6">
        <div className="h-7 w-7 animate-pulse rounded-full bg-gray-200" />
        <p className="text-[13px] text-gray-400">ログイン画面へ移動しています…</p>
      </div>
    );
  }

  const renderTaskList = (
    list: Task[],
    dragScope: TaskDragScope,
    options?: { showOriginalDeadline?: boolean; subdued?: boolean },
  ) => (
    <SortableTaskList
      list={list}
      viewDateISO={viewDateISO}
      sensors={sensors}
      onDragEnd={(dragScope === "upcoming" ? taskDrag.work : taskDrag.private).reorderOngoingRange}
      onToggle={toggleTask}
      onDelete={deleteTask}
      onOpen={setSelectedTask}
      showOriginalDeadline={options?.showOriginalDeadline}
      subdued={options?.subdued}
      sortable
    />
  );

  const renderWorkTodayAndOverdue = (today: Task[], overdue: Task[]) => (
    <TodayAndOverdueTaskList
      todayTasks={today}
      overdueTasks={overdue}
      viewDateISO={viewDateISO}
      sensors={sensors}
      onToggle={toggleTask}
      onDelete={deleteTask}
      onOpen={setSelectedTask}
      onReorderToday={taskDrag.work.reorderToday}
      onReorderOverdue={taskDrag.work.reorderOverdue}
      onMoveToToday={taskDrag.work.moveToToday}
    />
  );

  const renderPrivateTodayAndOverdue = (today: Task[], overdue: Task[]) => (
    <TodayAndOverdueTaskList
      todayTasks={today}
      overdueTasks={overdue}
      viewDateISO={viewDateISO}
      sensors={sensors}
      onToggle={toggleTask}
      onDelete={deleteTask}
      onOpen={setSelectedTask}
      onReorderToday={taskDrag.private.reorderToday}
      onReorderOverdue={taskDrag.private.reorderOverdue}
      onMoveToToday={taskDrag.private.moveToToday}
      subdued
    />
  );

  const showHomeCaseGrid = mobileTab === "home";
  const showTasks = mobileTab === "home";

  const modeToggle = (
    <button
      type="button"
      onClick={() => {
        if (!canSwitchMode) return;
        setAppMode(appMode === "tasks" ? "private" : "tasks");
      }}
      aria-label={appMode === "tasks" ? "プライベートモードに切り替え" : "タスク管理モードに切り替え"}
      className="relative flex shrink-0 items-center rounded-full bg-black/[0.08] p-1 transition-colors"
    >
      {/* A single invisible placeholder (sized to the longer label,
          "プライベート") plus a small fixed spacer set the button's total
          width in ordinary flex content-sizing — no percentage widths or
          1fr grid tracks, which is what let the track balloon unpredictably
          depending on its flex siblings. The knob is absolutely positioned
          and shares the placeholder's min-width so it doesn't resize between
          the two (differently-long) labels, sliding by that same fixed
          spacer width instead of a fraction of its own size. */}
      <span className="invisible min-w-[70px] whitespace-nowrap rounded-full px-2.5 py-1.5 text-center text-[13px] font-semibold">
        プライベート
      </span>
      <span aria-hidden="true" className="w-[9px] shrink-0" />
      <span
        className={`absolute inset-y-1 left-1 flex min-w-[70px] items-center justify-center whitespace-nowrap rounded-full bg-white px-2.5 py-1.5 text-[13px] font-semibold text-gray-800 shadow-sm transition-transform duration-200 ease-out ${
          appMode === "private" ? "translate-x-[9px]" : "translate-x-0"
        }`}
      >
        {appMode === "tasks" ? "タスク管理" : "プライベート"}
      </span>
    </button>
  );

  // Tasks mode's home content — calendar peek + today's tasks + ongoing
  // cases. Private mode used to render this exact same content (to confirm
  // the shared header/footer shell held up with real data); it now has its
  // own content below instead, so this is tasks-mode-only again.
  // The phones' settings page (the bottom bar's 設定), in place of the
  // screen's content — the same page in both modes. On PC settings open as
  // an overlay instead (settingsOpen).
  const settingsPage = (
    <AppSettingsPanel
      userId={user.id}
      userEmail={user.email}
      loginMethods={loginMethodsOf(user)}
      loadError={loadError}
      caseSaveError={caseSaveError}
      modePreferences={modePrefs}
      onModePreferencesChange={handleModePreferencesChange}
      modePrefsSaveError={modePrefsSaveError}
      appTitle={appTitle}
      onAppTitleChange={handleAppTitleChange}
      onOpenTheme={() => setThemePickerOpen(true)}
      onShowCompletedTasks={() => setCompletedTasksOpen(true)}
      onSignOut={() => void signOut()}
    />
  );

  // One bottom-bar button, shared by tasks mode's bar and private mode's.
  const renderMobileTab = (tab: (typeof mobileTabs)[number]) => (
    <MobileBarButton
      key={tab.id}
      icon={tab.icon}
      label={tab.label}
      active={
        tab.id === "memo"
          ? memoSheetOpen
          : // Private mode has no projects page: anything but settings is home.
            appMode === "private" && tab.id === "home"
            ? mobileTab !== "more"
            : mobileTab === tab.id
      }
      onClick={() => {
        if (tab.id === "projects") {
          if (!showProjects) return;
          setMemoSheetOpen(false);
          setActiveProject(ALL_PROJECTS_LABEL);
          setMobileTab("projects");
        } else if (tab.id === "memo") {
          setMemoSheetOpen(true);
        } else if (tab.id === "diary") {
          setMemoSheetOpen(false);
          router.push("/diary");
        } else {
          setMemoSheetOpen(false);
          setMobileTab(tab.id);
          if (tab.id === "home") {
            setCalendarPeekReset((n) => n + 1);
          }
        }
      }}
    />
  );

  const homeTabContent = (
    <div className="flex flex-col">
            {showTasks && (
              <section className="order-1 mb-3 lg:hidden">
                <MobileCalendarWidget
                  tasks={tasks}
                  selectedDate={viewDateISO}
                  onSelectDate={goToDate}
                  peekMode
                  peekResetSignal={calendarPeekReset}
                />
              </section>
            )}

            {showProjects && !isAllProjects && (
              showCases && viewingCase ? (
                <CaseDetailSection
                  item={viewingCase}
                  onSave={updateCase}
                  onBack={() => setViewingCaseId(null)}
                  onToggle={toggleCase}
                  caseTasks={viewingCaseTasks}
                  onAddTask={() => openTaskModalForCase(viewingCase)}
                  onToggleTask={toggleTask}
                  onOpenTask={setSelectedTask}
                  onDelete={() => handleDeleteCase(viewingCase.id)}
                  className="order-2 mb-4 lg:order-2 lg:mb-4"
                />
              ) : (
                <ProjectDetailSection
                  project={activeProject}
                  cases={cases}
                  memos={memos}
                  onToggleCase={toggleCase}
                  onOpenCase={openProjectCase}
                  onSaveMemo={saveProjectMemo}
                  onDeleteMemo={deleteProjectMemo}
                  onAddCase={() => openAddCaseModal(activeProject)}
                  className="order-2 mb-4 lg:order-2 lg:mb-4"
                />
              )
            )}

            {showTasks && (
              <TodayTasksSection
                viewDateISO={viewDateISO}
                activeTaskCount={workTaskBuckets.activeCount}
                completedTaskCount={workTaskBuckets.completedCount}
                workDisplayedTasks={displayedTasks}
                workIncompleteOtherTasks={incompleteOtherTasks}
                workOngoingRangeTasks={ongoingRangeTasks}
                privateDisplayedTasks={privateTaskBuckets.displayed}
                privateIncompleteOtherTasks={privateTaskBuckets.incompleteOther}
                privateOngoingRangeTasks={privateTaskBuckets.ongoingRange}
                showPrivateSection={showPrivateTaskSection}
                renderTaskList={renderTaskList}
                renderWorkTodayAndOverdue={renderWorkTodayAndOverdue}
                renderPrivateTodayAndOverdue={renderPrivateTodayAndOverdue}
                onAddTask={openTaskModalForView}
                className={
                  showProjects && !isAllProjects
                    ? "order-3 lg:order-3"
                    : "order-2 lg:order-1"
                }
              />
            )}

            {showCases && effectiveAllProjects && (
              <section
                className={`order-3 mt-3 mb-2 lg:order-3 lg:mb-3 lg:mt-0 ${showHomeCaseGrid ? "" : "hidden lg:block"}`}
              >
                <div className="mb-1.5 flex items-center justify-between gap-4">
                  <div className="flex min-w-0 items-baseline gap-3">
                    <h3 className="shrink-0 text-[17px] font-semibold text-gray-900">進行中の{caseLabel}</h3>
                    <span className="hidden text-[13px] text-gray-400 lg:inline">
                      全{cases.length}件（進行中 {ongoingCases.length}件 · 完了 {completedCasesCount}件）
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setAllCasesListOpen(true)}
                      className="text-[13px] font-medium text-gray-400 transition-all duration-200 hover:text-[var(--gyokan-accent2)]"
                    >
                      {caseLabel}一覧
                    </button>
                    <button
                      type="button"
                      onClick={() => openAddCaseModal()}
                      className="text-[13px] font-medium text-gray-400 transition-all duration-200 hover:text-[var(--gyokan-accent2)]"
                    >
                      ＋ {caseLabel}を追加
                    </button>
                  </div>
                </div>
                <HomeCasesByProjectGrid
                  ongoingCases={orderedOngoingCases}
                  projectOrder={projectNames}
                  cols={homeCaseColumns}
                  onToggle={toggleCase}
                  onOpen={setSelectedCase}
                  sensors={sensors}
                  onDragEnd={handleCaseDragEnd}
                />
              </section>
            )}
    </div>
  );

  return (
    <GyokanThemeProvider isPaidMember={isPaidMember}>
    <DisplaySettingsProvider
      userId={user?.id}
      settings={displaySettings}
      onSettingsChange={handleDisplaySettingsChange}
    >
    <ProjectColorsContext.Provider value={projectColorsValue}>
    <div
      className={`gyokan-app relative min-h-screen text-[var(--gyokan-text)] antialiased ${
        appMode === "private"
          ? // min-h-0 is required, not cosmetic: min-height always beats height
            // in CSS, so the base min-h-screen (100vh) would otherwise override
            // h-dvh and make this box taller than the visible viewport, pushing
            // the footer below the fold on mobile browsers with a toolbar.
            "max-lg:fixed max-lg:inset-x-0 max-lg:top-0 max-lg:h-dvh max-lg:min-h-0 max-lg:overflow-hidden"
          : ""
      }`}
    >
      <div
        className="pointer-events-none fixed inset-0 z-0 bg-[var(--gyokan-bg)]"
        aria-hidden
      />
      <ThemeDecorationLayer />
      <StoryMessageOverlay tasks={tasks} dataReady={dataReady} isAuthenticated={!!user} />
      {taskSaveError && (
        // Fixed rather than inline: a drag that fails to save usually
        // happens well below the top of the page.
        <div
          role="alert"
          className="fixed inset-x-0 z-[300] flex justify-center px-3"
          style={{ top: "calc(env(safe-area-inset-top, 0px) + 8px)" }}
        >
          <div className="flex w-full max-w-md items-start gap-2 rounded-xl bg-red-50 px-4 py-3 text-[13px] text-red-600 shadow-[0_8px_24px_rgba(0,0,0,0.12)] ring-1 ring-red-200">
            <p className="min-w-0 flex-1">
              タスクの保存に失敗しました: {taskSaveError}
              <span className="mt-1 block text-[12px] text-red-500/80">
                画面の変更はまだ保存されていません。通信状態を確認して、もう一度操作してください。
              </span>
            </p>
            <button
              type="button"
              onClick={dismissTaskSaveError}
              aria-label="閉じる"
              className="shrink-0 rounded-md p-1 text-red-400 hover:bg-red-100 hover:text-red-600"
            >
              <Icon name="x" className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
      <div className={`relative z-[2] ${appMode === "private" ? "max-lg:h-full max-lg:overflow-hidden" : ""}`}>
      <PullToRefresh enabled={isClient && appMode !== "private"} onRefresh={handleRefresh} />
      <div
        className={`mx-auto flex min-h-screen max-w-[1480px] lg:h-screen lg:overflow-hidden ${
          appMode === "private"
            ? "max-lg:h-full max-lg:min-h-0 max-lg:overflow-hidden"
            : ""
        }`}
      >
        {/* Left Sidebar */}
        <aside className={`gyokan-panel hidden shrink-0 flex-col border-r px-3 py-5 backdrop-blur-xl lg:flex lg:flex-col lg:h-full ${menuShowsProjects ? "w-[168px]" : "w-[132px]"}`}>
          <div className="mb-6 flex items-center justify-between gap-2 px-1">
            <button
              type="button"
              onClick={openSettings}
              className="flex min-w-0 flex-1 items-center gap-2 rounded-lg text-left transition-colors hover:bg-black/[0.03]"
              aria-label="設定を開く"
            >
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--gyokan-accent2)] text-[11px] font-bold text-white shadow-sm">
                {appTitleMark(appTitle)}
              </div>
              <span className="gyokan-heading truncate text-[13px] font-semibold tracking-tight">
                {appTitle.trim() || DEFAULT_APP_TITLE}
              </span>
            </button>
            <RefreshButton iconClassName="h-4 w-4" className="shrink-0 p-1.5 hover:bg-black/[0.04]" onRefresh={handleRefresh} />
          </div>

          {menuShowsProjects && (
          <DesktopProjectSidebar
            projects={projects}
            activeProject={activeProject}
            projectColors={projectColors}
            sensors={sensors}
            onSelect={setActiveProject}
            onAdd={() => setProjectModalOpen(true)}
            onDragEnd={handleProjectDragEnd}
          />
          )}

          {menuShowsProjects && (
          <button type="button" className="mt-2 flex w-full items-center gap-2 rounded-lg border border-black/[0.05] px-2 py-1.5 text-[11px] text-gray-500 transition-all duration-200 hover:bg-black/[0.02]">
            <Icon name="folder" className="h-3.5 w-3.5 text-gray-400" />
            完了済み
          </button>
          )}

          <div className="mt-auto border-t border-black/[0.06] pt-2">
            <Link
              href="/diary"
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-[11px] text-gray-500 transition-all duration-200 hover:bg-black/[0.02]"
            >
              <Icon name="diary" className="h-3.5 w-3.5 text-gray-400" />
              日記
            </Link>
            <button
              type="button"
              onClick={() => void signOut()}
              className="mt-1 w-full rounded-lg border border-black/[0.08] px-3 py-1 text-center text-[10px] font-medium text-gray-600 transition-colors hover:bg-black/[0.02]"
            >
              ログアウト
            </button>
          </div>
        </aside>

        {/* Main + Right Panel */}
        <div
          className={`flex min-w-0 flex-1 lg:h-full lg:overflow-hidden ${
            appMode === "private"
              ? "max-lg:h-full max-lg:min-h-0 max-lg:overflow-hidden"
              : ""
          }`}
        >
        <main
          className={`min-w-0 flex-1 lg:h-full lg:overflow-y-auto lg:pb-0 ${
            appMode === "private"
              ? // Private mode is a column flex at every width, so the calendar
                // below gets a definite height to fill. On PC <main> used to be
                // a plain scroll box: the calendar's container was only as tall
                // as its content, and the calendar — which measures that once
                // and fixes its row heights — froze at the height of whatever
                // events were there on first render (an account with few events
                // got rows too short to show more than part of one chip).
                "flex h-full min-h-0 flex-col overflow-hidden pb-0"
              : "pb-[var(--gyokan-mobile-bar-h)]"
          }`}
        >
          <div className="mx-auto w-full shrink-0 max-w-3xl px-2.5 pt-2 sm:px-4 lg:max-w-none lg:px-5 lg:pt-2">
            {loadError && (
              <p className="mb-3 rounded-xl bg-red-50 px-4 py-3 text-[13px] text-red-600">
                データの読み込みに問題があります: {loadError}
                <span className="mt-1 block text-[12px] text-red-500/80">
                  表示中のデータは保持されています。更新ボタンで再読み込みしてください。
                </span>
              </p>
            )}
            {caseSaveError && (
              <p className="mb-3 rounded-xl bg-red-50 px-4 py-3 text-[13px] text-red-600">
                案件の保存に失敗しました: {caseSaveError}
              </p>
            )}
            <header className="mb-2 lg:mb-3">
              {canSwitchMode && (
                <div className="mb-2 hidden lg:flex lg:justify-start">
                  {modeToggle}
                </div>
              )}
              <div className="mb-2 flex items-center justify-between gap-2 lg:hidden">
                {canSwitchMode ? (
                  modeToggle
                ) : (
                  // With only one mode shown there's nothing to switch to; an
                  // invisible stand-in keeps the date where it always sits.
                  <div aria-hidden className="invisible shrink-0">
                    {modeToggle}
                  </div>
                )}
                <div className="flex min-w-0 flex-1 items-center justify-center gap-2">
                  <span className="shrink-0 text-[14px] font-medium text-gray-900">{viewDateLabel}</span>
                </div>
                <RefreshButton className="shrink-0" onRefresh={handleRefresh} />
              </div>
              {/* Phones: the project's color and delete get a row of their
                  own — beside the date they don't fit a 375px screen. The
                  delete button keeps to the right end, well away from the
                  color swatch, and moves down a line when it doesn't fit. */}
              {!isAllProjects && menuShowsProjects && (
                <div className="mb-2 flex flex-wrap items-center gap-x-6 lg:hidden">
                  <ProjectColorHeaderLink project={activeProject} />
                  {showProjectDelete && (
                    <ProjectDeleteHeaderButton
                      project={activeProject}
                      onRequestDelete={openProjectDelete}
                      className="-mr-2 ml-auto"
                    />
                  )}
                </div>
              )}

              <div className="hidden flex-wrap items-center gap-3 lg:flex">
                <div className="flex items-center gap-1">
                  {/* Tasks mode steps a day; private mode steps a month (the
                      month calendar, mini calendar and this label follow). */}
                  <button
                    type="button"
                    onClick={() =>
                      setViewDateISO((d) => (appMode === "private" ? shiftISOMonth(d, -1) : shiftISODate(d, -1)))
                    }
                    className="rounded-lg p-1.5 text-gray-500 hover:bg-white"
                    aria-label={appMode === "private" ? "前の月" : "前の日"}
                  >
                    <Icon name="chevronLeft" className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setViewDateISO((d) => (appMode === "private" ? shiftISOMonth(d, 1) : shiftISODate(d, 1)))
                    }
                    className="rounded-lg p-1.5 text-gray-500 hover:bg-white"
                    aria-label={appMode === "private" ? "次の月" : "次の日"}
                  >
                    <Icon name="chevronRight" className="h-4 w-4" />
                  </button>
                </div>
                <span className="text-[15px] font-semibold text-gray-900">{viewDateLabel}</span>
                {!isAllProjects && menuShowsProjects && <ProjectColorHeaderLink project={activeProject} />}
                <div className="ml-auto flex items-center gap-4">
                  <RefreshButton iconClassName="h-4 w-4" className="rounded-lg p-1.5" onRefresh={handleRefresh} />
                  {showProjectDelete && (
                    <ProjectDeleteHeaderButton project={activeProject} onRequestDelete={openProjectDelete} />
                  )}
                </div>
              </div>
            </header>
          </div>

          <div
            className={`mx-auto max-w-3xl px-2.5 pb-2 sm:px-4 lg:max-w-none lg:px-5 lg:pb-2 ${
              appMode === "private"
                ? // w-full is required here, not cosmetic: this div is a flex
                  // item of <main>'s column flex (mobile), and mx-auto's auto
                  // margins make a flex item's auto-width skip stretch and
                  // shrink to its content's max-content size instead — capped
                  // by max-w-3xl (768px), wider than any phone viewport — so
                  // without an explicit width the calendar strip inside
                  // rendered far wider than the screen and got clipped after
                  // ~3.5 columns.
                  // On PC this is the column's flex-1 too, giving the calendar
                  // the rest of the screen's height.
                  "max-lg:w-full max-lg:min-h-0 max-lg:flex-1 max-lg:overflow-y-auto max-lg:pb-2 lg:flex lg:min-h-0 lg:w-full lg:flex-1 lg:flex-col"
                : ""
            }`}
          >

            {appMode === "private" ? (
              // Phones: the bar's 設定 shows the settings page here, as in
              // tasks mode. PC always shows the calendar.
              mobileTab === "more" && !isWideScreen ? (
                settingsPage
              ) : (
                <PrivateModeSection
                  tasks={tasks}
                  onToggleTask={toggleTask}
                  viewDateISO={viewDateISO}
                  onViewDateChange={setViewDateISO}
                />
              )
            ) : showProjects && mobileTab === "projects" ? (
              isAllProjects ? (
                <MobileProjectList
                  projects={projects}
                  cases={cases}
                  sensors={sensors}
                  onSelect={setActiveProject}
                  onAdd={() => setProjectModalOpen(true)}
                  onDragEnd={handleProjectDragEnd}
              />
            ) : (
              <>
                  {showCases && viewingCase ? (
                    <CaseDetailSection
                      item={viewingCase}
                      onSave={updateCase}
                      onBack={() => setViewingCaseId(null)}
                      onToggle={toggleCase}
                      caseTasks={viewingCaseTasks}
                      onAddTask={() => openTaskModalForCase(viewingCase)}
                      onToggleTask={toggleTask}
                      onOpenTask={setSelectedTask}
                      onDelete={() => handleDeleteCase(viewingCase.id)}
                    />
                  ) : (
                    <>
                      <ProjectDetailSection
                        project={activeProject}
                        cases={cases}
                        memos={memos}
                        onToggleCase={toggleCase}
                        onOpenCase={openProjectCase}
                        onSaveMemo={saveProjectMemo}
                        onDeleteMemo={deleteProjectMemo}
                        onAddCase={() => openAddCaseModal(activeProject)}
                        onBack={() => setActiveProject(ALL_PROJECTS_LABEL)}
                      />
                      <TodayTasksSection
                        viewDateISO={viewDateISO}
                        activeTaskCount={workTaskBuckets.activeCount}
                        completedTaskCount={workTaskBuckets.completedCount}
                        workDisplayedTasks={displayedTasks}
                        workIncompleteOtherTasks={incompleteOtherTasks}
                        workOngoingRangeTasks={ongoingRangeTasks}
                        privateDisplayedTasks={privateTaskBuckets.displayed}
                        privateIncompleteOtherTasks={privateTaskBuckets.incompleteOther}
                        privateOngoingRangeTasks={privateTaskBuckets.ongoingRange}
                        showPrivateSection={showPrivateTaskSection}
                        renderTaskList={renderTaskList}
                        renderWorkTodayAndOverdue={renderWorkTodayAndOverdue}
                        renderPrivateTodayAndOverdue={renderPrivateTodayAndOverdue}
                        onAddTask={openTaskModalForView}
                      />
                    </>
                  )}
                </>
              )
            ) : mobileTab === "more" ? (
              settingsPage
            ) : (
              homeTabContent
            )}
          </div>

          {appMode === "private" && (
            // Tasks mode's bar without its projects item (ホーム・メモ・日記・
            // 設定): same buttons, same behaviour; ホーム is the calendar.
            <MobileBarShell as="footer">
              {mobileTabs.filter((tab) => tab.id !== "projects").map(renderMobileTab)}
            </MobileBarShell>
          )}
        </main>

        {/* Right Panel - calendar and stats */}
        <aside className="gyokan-panel hidden w-[280px] shrink-0 border-l px-4 py-3 backdrop-blur-xl lg:block lg:h-full lg:overflow-y-auto">
          <Card className="mb-4 p-4">
            <CalendarWidget
              key={viewDateISO.slice(0, 7)}
              tasks={tasks}
              selectedDate={viewDateISO}
              onSelectDate={goToDate}
              // Private mode: the header label, this widget and the month
              // calendar always show one month, so paging here moves the
              // selected date (same day, or the month's last day).
              onShiftMonth={
                appMode === "private" ? (delta) => setViewDateISO((d) => shiftISOMonth(d, delta)) : undefined
              }
            />
          </Card>
          <Card className="mb-4 p-4">
            <DailyMemoBoard
              memos={dailyMemos}
              viewDateISO={viewDateISO}
              onSave={saveDailyMemo}
            />
          </Card>
          <Card className="mb-4 p-4">
            <DailyDiaryBoard
              diaries={dailyDiaries}
              viewDateISO={viewDateISO}
              onSave={saveDailyDiary}
            />
          </Card>
        </aside>
        </div>
      </div>

      {memoSheetOpen && (
        <MobileMemoModal
          onClose={() => setMemoSheetOpen(false)}
          memos={dailyMemos}
          viewDateISO={viewDateISO}
          onSave={saveDailyMemo}
        />
      )}

      {/* Mobile Tab Bar */}
      <MobileBarShell as="nav" hidden={appMode === "private"}>
        {mobileTabs.map(renderMobileTab)}
      </MobileBarShell>

      <AddTaskModal
        open={taskModalOpen}
        onClose={closeAddTaskModal}
        onSubmit={addTask}
        ongoingCases={ongoingCases}
        projectOptions={projectNames}
        defaultProject={
          taskModalDefaultProject ??
          (effectiveAllProjects ? undefined : activeProject)
        }
        defaultDate={taskModalDefaultDate}
        defaultCaseId={taskModalDefaultCaseId}
      />
      <AddProjectModal
        open={projectModalOpen}
        onClose={() => setProjectModalOpen(false)}
        onSubmit={handleAddProject}
        existingNames={projectNames}
      />
      <ProjectDeleteSheet
        open={projectDeleteTarget !== null}
        project={projectDeleteTarget ?? ""}
        summary={projectDeleteSummary}
        busy={projectDeleteBusy}
        error={projectDeleteError}
        onClose={closeProjectDelete}
        onConfirm={confirmProjectDelete}
      />
      <AddCaseModal
        open={caseModalOpen}
        onClose={closeAddCaseModal}
        onSubmit={addCase}
        defaultProject={caseModalDefaultProject}
      />

      <ThemePickerModal open={themePickerOpen} onClose={() => setThemePickerOpen(false)} />

      <DetailOverlay
        open={showCases && allCasesListOpen}
        onClose={() => setAllCasesListOpen(false)}
        title={`${caseLabel}一覧`}
      >
        {orderedCases.length === 0 ? (
          <p className="py-6 text-center text-[13px] text-gray-400">
            {caseLabel}はまだありません
          </p>
        ) : (
          <div className="flex flex-col gap-1.5">
            {orderedCases.map((c) => (
              <DetailCaseCard
                key={c.id}
                item={c}
                onToggle={toggleCase}
                onOpen={(caseItem) => {
                  setAllCasesListOpen(false);
                  setSelectedCase(caseItem);
                }}
                showProjectTag
              />
            ))}
          </div>
        )}
      </DetailOverlay>

      <DetailOverlay open={settingsOpen} onClose={() => setSettingsOpen(false)} title="設定">
        <AppSettingsPanel
          userId={user.id}
          userEmail={user.email}
      loginMethods={loginMethodsOf(user)}
          loadError={loadError}
          caseSaveError={caseSaveError}
          modePreferences={modePrefs}
          onModePreferencesChange={handleModePreferencesChange}
          modePrefsSaveError={modePrefsSaveError}
          appTitle={appTitle}
          onAppTitleChange={handleAppTitleChange}
          onOpenTheme={() => {
            setSettingsOpen(false);
            setThemePickerOpen(true);
          }}
          onShowCompletedTasks={() => {
            setSettingsOpen(false);
            setCompletedTasksOpen(true);
          }}
          onSignOut={() => void signOut()}
        />
      </DetailOverlay>

      <DetailOverlay
        open={completedTasksOpen}
        onClose={() => setCompletedTasksOpen(false)}
        title="完了済みタスク"
      >
        {completedTasksForMode.length === 0 ? (
          <p className="py-6 text-center text-[13px] text-gray-400">
            完了済みのタスクはまだありません
          </p>
        ) : (
          <div className="flex flex-col gap-1.5">
            {completedTasksForMode.map((task) => (
              <TaskRowContent
                key={task.id}
                task={task}
                viewDateISO={viewDateISO}
                onToggle={toggleTask}
                onDelete={deleteTask}
                onOpen={(t) => {
                  setCompletedTasksOpen(false);
                  setSelectedTask(t);
                }}
              />
            ))}
          </div>
        )}
      </DetailOverlay>

      <DetailOverlay
        open={showCases && !!selectedCase}
        onClose={() => setSelectedCase(null)}
        title={`${caseLabel}を編集`}
      >
        {showCases && selectedCase && (
          <CaseDetailEditor
            key={selectedCase.id}
            item={selectedCase}
            onSave={updateCase}
            onClose={() => setSelectedCase(null)}
            layout="modal"
            caseTasks={selectedCaseTasks}
            onToggleTask={toggleTask}
            onOpenTask={setSelectedTask}
            onDelete={() => handleDeleteCase(selectedCase.id)}
          />
        )}
      </DetailOverlay>

      <DetailOverlay
        open={!!selectedTask}
        onClose={() => setSelectedTask(null)}
      >
        {selectedTask && (
          <TaskDetailEditor
            key={selectedTask.id}
            item={selectedTask}
            onSave={updateTask}
            onClose={() => setSelectedTask(null)}
          />
        )}
      </DetailOverlay>
    </div>
    </div>
    </ProjectColorsContext.Provider>
    </DisplaySettingsProvider>
    </GyokanThemeProvider>
  );
}

