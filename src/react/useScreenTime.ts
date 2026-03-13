import { useEffect, useRef, useState, useCallback } from 'react';
import { ScreenTimeTracker, PageRecord } from '../core/screen-time-tracker.js';

// ─── URL change detection (router-agnostic) ───────────────────────────────────
// Patches history.pushState and history.replaceState once globally so that
// programmatic SPA navigation (React Router, TanStack Router, etc.) is detected.

const NAV_EVENT = 'stt:urlchange';
let historyPatched = false;

function ensureHistoryPatched(): void {
  if (historyPatched || typeof window === 'undefined') return;
  historyPatched = true;
  (['pushState', 'replaceState'] as const).forEach((method) => {
    const original = history[method].bind(history);
    history[method] = (...args: Parameters<typeof history.pushState>) => {
      original(...args);
      window.dispatchEvent(new Event(NAV_EVENT));
    };
  });
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function msToHHMMSS(ms: number): string {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return [h, m, sec].map((v) => String(v).padStart(2, '0')).join(':');
}

// ─── Types ────────────────────────────────────────────────────────────────────

export interface UseScreenTimeReturn {
  /** Raw records for all visited pages */
  data: PageRecord[];
  /** Total saved time per URL in HH:MM:SS (persisted sessions only) */
  totalTime: Record<string, string>;
  /**
   * Live elapsed time for the current page in HH:MM:SS.
   * Updates every second while tracking is active.
   * Does not require a tab switch or navigation to update.
   */
  currentPageTime: string;
  /** Whether the tracker is currently active */
  isTracking: boolean;
  /** Exports all data as a JSON string */
  exportData: () => Promise<string>;
  /** Clears all stored data and resets state */
  reset: () => Promise<void>;
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

/**
 * Starts tracking automatically on mount and stops on unmount.
 * Handles SPA route changes automatically (React Router, TanStack Router, etc.)
 * Safe to use in Next.js — does nothing during SSR.
 *
 * @example
 * useScreenTime(); // tracking only
 *
 * const { currentPageTime, totalTime } = useScreenTime(); // with data
 */
export function useScreenTime(): UseScreenTimeReturn {
  const trackerRef = useRef<ScreenTimeTracker | null>(null);
  const [data, setData] = useState<PageRecord[]>([]);
  const [totalTime, setTotalTime] = useState<Record<string, string>>({});
  const [currentPageTime, setCurrentPageTime] = useState('00:00:00');
  const [isTracking, setIsTracking] = useState(false);

  const refreshData = useCallback((tracker: ScreenTimeTracker) => {
    tracker.getAllRecords().then(setData);
    tracker.calculateTotalTime().then(setTotalTime);
  }, []);

  // ─── Main effect: setup tracker and URL-change listener ───────────────────
  useEffect(() => {
    if (typeof window === 'undefined') return;

    ensureHistoryPatched();

    const tracker = new ScreenTimeTracker();
    trackerRef.current = tracker;

    tracker.onSave(() => refreshData(tracker));
    tracker.startTracking();
    setIsTracking(true);
    refreshData(tracker);

    // Fired on every SPA route change (pushState, replaceState, popstate)
    const handleUrlChange = () => {
      tracker.stopTracking().then(() => {
        setCurrentPageTime('00:00:00');
        tracker.startTracking();
        refreshData(tracker);
      });
    };

    window.addEventListener('popstate', handleUrlChange);
    window.addEventListener(NAV_EVENT, handleUrlChange);

    return () => {
      window.removeEventListener('popstate', handleUrlChange);
      window.removeEventListener(NAV_EVENT, handleUrlChange);
      tracker.stopTracking().then(() => {
        setIsTracking(false);
        refreshData(tracker);
        tracker.destroy();
      });
    };
  }, [refreshData]);

  // ─── Live timer: updates currentPageTime every second ─────────────────────
  useEffect(() => {
    if (!isTracking) return;
    const interval = setInterval(() => {
      const ms = trackerRef.current?.getElapsedTime() ?? 0;
      setCurrentPageTime(msToHHMMSS(ms));
    }, 1000);
    return () => clearInterval(interval);
  }, [isTracking]);

  // ─── Actions ──────────────────────────────────────────────────────────────
  const exportData = useCallback((): Promise<string> => {
    return trackerRef.current?.exportData() ?? Promise.resolve('[]');
  }, []);

  const reset = useCallback((): Promise<void> => {
    return (
      trackerRef.current?.reset().then(() => {
        setData([]);
        setTotalTime({});
        setCurrentPageTime('00:00:00');
      }) ?? Promise.resolve()
    );
  }, []);

  return { data, totalTime, currentPageTime, isTracking, exportData, reset };
}

