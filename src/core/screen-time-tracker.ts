import { storage, PageRecord } from './storage.js';

export type { PageRecord };

export type SaveCallback = (record: PageRecord) => void;

export class ScreenTimeTracker {
  private startTime: Date | null = null;
  private currentPage: string = '';
  private isVisible: boolean = false;
  private saveCallbacks: SaveCallback[] = [];
  private boundVisibilityChange: () => void;

  constructor() {
    // No hacer nada en SSR
    if (typeof window === 'undefined') {
      this.boundVisibilityChange = () => {};
      return;
    }

    this.currentPage = window.location.href;
    this.isVisible = !document.hidden;
    this.boundVisibilityChange = this.handleVisibilityChange.bind(this);
    document.addEventListener('visibilitychange', this.boundVisibilityChange);
  }

  private handleVisibilityChange(): void {
    this.isVisible = !document.hidden;
    if (!this.isVisible) {
      this.stopTracking();
    } else {
      this.startTracking();
    }
  }

  // ─── API pública ───────────────────────────────────────────────────────────

  startTracking(): void {
    if (typeof window === 'undefined') return;
    if (this.isVisible && !this.startTime) {
      this.startTime = new Date();
      this.currentPage = window.location.href;
    }
  }

  stopTracking(): Promise<void> {
    if (!this.startTime) return Promise.resolve();

    const duration = Date.now() - this.startTime.getTime();
    const url = this.currentPage;
    this.startTime = null;

    return storage.get(url).then((existing) => {
      const record: PageRecord = existing ?? { url, durations: [] };
      record.durations.push({ visit: record.durations.length + 1, time: duration });
      return storage.put(record).then(() => {
        this.saveCallbacks.forEach((cb) => cb(record));
      });
    });
  }

  exportData(): Promise<string> {
    return storage.getAll().then((data) => JSON.stringify(data, null, 2));
  }

  calculateTotalTime(): Promise<Record<string, string>> {
    return storage.getAll().then((pages) => {
      const result: Record<string, string> = {};
      pages.forEach((page) => {
        const ms = page.durations.reduce((acc, d) => acc + d.time, 0);
        const totalSecs = Math.floor(ms / 1000);
        const h = Math.floor(totalSecs / 3600);
        const m = Math.floor((totalSecs % 3600) / 60);
        const s = totalSecs % 60;
        result[page.url] = [h, m, s]
          .map((v) => String(v).padStart(2, '0'))
          .join(':');
      });
      return result;
    });
  }

  /** Tiempo total de una URL específica (o la actual si no se indica) */
  getPageTime(url?: string): Promise<string> {
    const target = url ?? (typeof window !== 'undefined' ? window.location.href : '');
    return storage.get(target).then((record) => {
      if (!record) return '00:00:00';
      const ms = record.durations.reduce((acc, d) => acc + d.time, 0);
      const totalSecs = Math.floor(ms / 1000);
      const h = Math.floor(totalSecs / 3600);
      const m = Math.floor((totalSecs % 3600) / 60);
      const s = totalSecs % 60;
      return [h, m, s].map((v) => String(v).padStart(2, '0')).join(':');
    });
  }

  /** Todos los registros crudos */
  getAllRecords(): Promise<PageRecord[]> {
    return storage.getAll();
  }

  /** Registrar un callback que se ejecuta cada vez que se guarda una visita */
  onSave(callback: SaveCallback): void {
    this.saveCallbacks.push(callback);
  }

  /** Elimina la base de datos / storage */
  deleteIndexDB(): Promise<void> {
    return storage.clear();
  }

  /** Alias más semántico de deleteIndexDB */
  reset(): Promise<void> {
    return storage.clear();
  }

  /** Milliseconds elapsed in the current running session (0 if not tracking) */
  getElapsedTime(): number {
    if (!this.startTime) return 0;
    return Date.now() - this.startTime.getTime();
  }

  /** Qué driver de storage se está usando */
  getStorageDriver() {
    return storage.driver();
  }

  /** Limpia listeners — útil para SPAs al desmontar */
  destroy(): void {
    if (typeof window !== 'undefined') {
      document.removeEventListener('visibilitychange', this.boundVisibilityChange);
    }
  }
}
