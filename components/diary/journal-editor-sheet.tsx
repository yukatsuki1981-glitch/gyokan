"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { formatDateJa } from "@/lib/gyokan/iso-date";
import { fileToJournalPhoto } from "@/lib/gyokan/image-resize";
import {
  getDiaryEntryForDate,
  isJournalEntryEmpty,
  serializeJournalEntry,
  type JournalEntry,
} from "@/lib/gyokan/journal-entry";
import { queuePendingDailyDiary } from "@/lib/gyokan/local-cache";
import type { AppDailyDiary } from "@/lib/gyokan/types";
import "./diary-journal.css";

/** Body text is saved this long after the last change. */
const SAVE_DEBOUNCE_MS = 1000;
/** A failed save is tried again after this, doubling up to RETRY_MAX_MS. */
const RETRY_FIRST_MS = 3000;
const RETRY_MAX_MS = 60000;

export function JournalEditorSheet({
  date,
  diaries,
  onSave,
  onClose,
}: {
  date: string;
  diaries: AppDailyDiary[];
  onSave: (date: string, entry: JournalEntry) => Promise<boolean>;
  onClose: () => void;
}) {
  const serverEntry = getDiaryEntryForDate(diaries, date);
  const [entry, setEntry] = useState<JournalEntry>(serverEntry);
  const [saving, setSaving] = useState(false);
  // What the server has for this date (serialized). A save is needed only
  // when the entry differs from it.
  const baselineRef = useRef(serializeJournalEntry(serverEntry));
  const fileRef = useRef<HTMLInputElement>(null);
  const diariesRef = useRef(diaries);
  useEffect(() => { diariesRef.current = diaries; }, [diaries]);

  // Latest values for the save loop (it outlives renders).
  const entryRef = useRef(entry);
  const dateRef = useRef(date);
  const onSaveRef = useRef(onSave);
  useEffect(() => { entryRef.current = entry; }, [entry]);
  useEffect(() => { dateRef.current = date; }, [date]);
  useEffect(() => { onSaveRef.current = onSave; }, [onSave]);

  // Opening another date starts from what is saved for it. Later reloads of
  // the list don't touch the entry being written (diariesRef, e458b25).
  useEffect(() => {
    const next = getDiaryEntryForDate(diariesRef.current, date);
    entryRef.current = next;
    setEntry(next);
    baselineRef.current = serializeJournalEntry(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date]);

  // ── saving ──
  // One save at a time. A save always sends the latest entry; when the
  // entry changed while a save was running, the loop saves again right
  // after it, so an older text can never be saved after a newer one.
  // A failed save keeps the text and is tried again later.
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryDelayRef = useRef(RETRY_FIRST_MS);
  const runningRef = useRef<Promise<boolean> | null>(null);
  const lastSaveFailedRef = useRef(false);
  const mountedRef = useRef(true);
  // The retry timer calls the save through this (the save can't name itself).
  const retrySaveRef = useRef<() => void>(() => undefined);

  const runSave = useCallback((): Promise<boolean> => {
    if (runningRef.current) return runningRef.current;
    const run = (async () => {
      let ok = true;
      try {
        for (;;) {
          const current = entryRef.current;
          const saveDate = dateRef.current;
          const serialized = serializeJournalEntry(current);
          if (serialized === baselineRef.current) break;
          setSaving(true);
          ok = await onSaveRef.current(saveDate, current).catch(() => false);
          if (!ok) break;
          // Only the date this save was for (the sheet could have moved on).
          if (dateRef.current === saveDate) baselineRef.current = serialized;
        }
      } finally {
        runningRef.current = null;
        setSaving(false);
      }
      lastSaveFailedRef.current = !ok;
      if (ok) {
        retryDelayRef.current = RETRY_FIRST_MS;
      } else if (!retryTimerRef.current && mountedRef.current) {
        // Try again later; the entry stays as it is on screen.
        const delay = retryDelayRef.current;
        retryDelayRef.current = Math.min(delay * 2, RETRY_MAX_MS);
        retryTimerRef.current = setTimeout(() => {
          retryTimerRef.current = null;
          retrySaveRef.current();
        }, delay);
      }
      return ok;
    })();
    runningRef.current = run;
    return run;
  }, []);

  useEffect(() => {
    retrySaveRef.current = () => void runSave();
  }, [runSave]);

  /** Saves now (no waiting): closing, leaving the text box, the app going to the background. */
  const saveNow = useCallback((): Promise<boolean> => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    // A save already running picks up the latest entry when it loops.
    return runSave();
  }, [runSave]);

  // Body text: about 1 second after the last change. Anything else (photos;
  // weather and mood of an old entry) is saved right away, as before.
  const lastEntryRef = useRef(entry);
  useEffect(() => {
    const previous = lastEntryRef.current;
    lastEntryRef.current = entry;
    if (serializeJournalEntry(entry) === baselineRef.current) return;
    const onlyTextChanged =
      previous.photos === entry.photos &&
      previous.weather === entry.weather &&
      previous.moodEmoji === entry.moodEmoji &&
      previous.moodLabel === entry.moodLabel;
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = setTimeout(
      () => {
        debounceTimerRef.current = null;
        void runSave();
      },
      onlyTextChanged ? SAVE_DEBOUNCE_MS : 0,
    );
  }, [entry, runSave]);

  // The app going to the background (iPhone: home screen, app switcher,
  // locking) — save at once. Back online — retry a failed save.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") void saveNow();
    };
    const onPageHide = () => void saveNow();
    const onOnline = () => {
      if (lastSaveFailedRef.current) void saveNow();
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("online", onOnline);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("online", onOnline);
    };
  }, [saveNow]);

  // Closing in any way (incl. Escape) saves what is left. If that save
  // fails, the diary (already updated in the app's list by onSave) is put in
  // the device's queue of unsent diaries, sent at the next start.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
      void saveNow().then((ok) => {
        if (ok) return;
        const saveDate = dateRef.current;
        const row = diariesRef.current
          .filter((d) => d.date === saveDate)
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
        if (row && row.body === serializeJournalEntry(entryRef.current)) queuePendingDailyDiary(row);
      });
    };
  }, [saveNow]);

  const closeSheet = () => {
    void saveNow().then(onClose);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const handlePhotos = async (files: FileList | null) => {
    if (!files?.length) return;
    const added = await Promise.all(
      Array.from(files).map((f, i) => fileToJournalPhoto(f, entry.photos.length + i)),
    );
    setEntry((prev) => ({ ...prev, photos: [...prev.photos, ...added] }));
    if (fileRef.current) fileRef.current.value = "";
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="日記を書く"
    >
      <button
        type="button"
        className="absolute inset-0 bg-black/30 backdrop-blur-[2px]"
        aria-label="閉じる"
        onClick={() => {
          closeSheet();
        }}
      />
      <div
        className="relative flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-[#faf6ef] shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex shrink-0 items-center justify-between border-b border-black/[0.06] px-4 py-3">
          <div>
            <h2 className="journal-body-text journal-date-row text-[16px]">
              {formatDateJa(date)}
            </h2>
            {saving && (
              <p className="text-[11px] text-[#a09080]">保存中…</p>
            )}
          </div>
          <button
            type="button"
            onClick={closeSheet}
            className="rounded-xl p-2 text-[#8a7a68] hover:bg-black/[0.04]"
            aria-label="閉じる"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
            </svg>
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          {/* 天気・気分 are no longer entered here. An existing entry keeps its
              values: they stay in `entry` (loaded from the saved diary) and are
              saved back unchanged. */}
          <div className="mb-4">
            <span className="mb-1.5 block text-[11px] font-medium text-[#9a8a78]">本文</span>
            <textarea
              value={entry.text}
              // Every change goes into state, also while the IME is composing
              // (変換中). A controlled textarea whose onChange skips setState
              // gets its value put back by React after each input event — on
              // iPhone that wipes the composing text, so nothing ever shows.
              onChange={(e) => {
                const text = e.target.value;
                setEntry((prev) => ({ ...prev, text }));
              }}
              onBlur={() => void saveNow()}
              rows={8}
              placeholder="今日のことを書いてみましょう…"
              className="journal-body-text w-full resize-none rounded-xl border border-black/[0.06] bg-white/70 px-3 py-2.5 outline-none focus:border-[#c4a882] focus:ring-2 focus:ring-[#e8dcc8]"
              style={{ lineHeight: "28px" }}
            />
          </div>

          <div className="mb-2">
            <span className="mb-1.5 block text-[11px] font-medium text-[#9a8a78]">写真</span>
            <div className="flex flex-wrap gap-2">
              {entry.photos.map((photo) => (
                <figure
                  key={photo.id}
                  className="journal-photo-polaroid relative"
                  style={{ transform: `rotate(${photo.rotation}deg)` }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={photo.dataUrl}
                    alt=""
                    className="block h-20 w-20 object-cover"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setEntry((prev) => ({
                        ...prev,
                        photos: prev.photos.filter((p) => p.id !== photo.id),
                      }))
                    }
                    className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-[#5a4a38] text-[10px] text-white"
                    aria-label="写真を削除"
                  >
                    ×
                  </button>
                </figure>
              ))}
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="flex h-20 w-20 items-center justify-center rounded-lg border border-dashed border-[#c4b4a0] bg-white/40 text-[24px] text-[#b0a090] hover:bg-white/70"
                aria-label="写真を追加"
              >
                +
              </button>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => void handlePhotos(e.target.files)}
            />
            <p className="mt-2 text-[10px] text-[#b0a090]">
              スタンプは今後追加予定です
            </p>
          </div>
        </div>

        <footer className="shrink-0 border-t border-black/[0.06] px-4 py-3">
          <button
            type="button"
            onClick={closeSheet}
            className="w-full rounded-xl bg-[#8a7058] py-2.5 text-[14px] font-medium text-white transition-colors hover:bg-[#7a6048]"
          >
            {isJournalEntryEmpty(entry) ? "下書きを閉じる" : "保存して閉じる"}
          </button>
        </footer>
      </div>
    </div>
  );
}
