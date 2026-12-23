import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Eraser, EyeOff, Timer, Trash2, X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import {
  listAllSolves,
  type SessionScrambleType,
  type SolveRecord,
} from '../../modules/storage-backup';
import { useAppStore } from '../../stores/useAppStore';
import { formatTimeMs, getEffectiveTimeMs } from './stats';

interface SessionSummary {
  count: number;
  meanMs: number | null;
  avgMs: number | null;
}

function summarizeSessionSolves(list: readonly SolveRecord[]): SessionSummary {
  const valid = list
    .map(getEffectiveTimeMs)
    .filter((v) => Number.isFinite(v))
    .sort((a, b) => a - b);
  if (valid.length === 0) {
    return { count: list.length, meanMs: null, avgMs: null };
  }
  const meanMs = valid.reduce((a, b) => a + b, 0) / valid.length;
  let avgMs = meanMs;
  if (valid.length >= 5) {
    const trim = Math.max(1, Math.ceil(valid.length * 0.05));
    const core = valid.slice(trim, valid.length - trim);
    if (core.length > 0) {
      avgMs = core.reduce((a, b) => a + b, 0) / core.length;
    }
  }
  return { count: list.length, meanMs, avgMs };
}

const SCRAMBLE_TYPE_LABELS: Record<SessionScrambleType, string> = {
  random: 'Random State',
  hand: 'Hand Scramble',
  custom: 'Provide Scrambles',
};

export function SessionsSheet() {
  const {
    db,
    sessions,
    activeSessionId,
    solves: activeSolves,
    sessionsSheetOpen,
    setSessionsSheetOpen,
    selectSession,
    createSession,
    removeSession,
    clearSessionSolves,
    setSessionIncognito,
  } = useAppStore(
    useShallow((s) => ({
      db: s.db,
      sessions: s.sessions,
      activeSessionId: s.activeSessionId,
      solves: s.solves,
      sessionsSheetOpen: s.sessionsSheetOpen,
      setSessionsSheetOpen: s.setSessionsSheetOpen,
      selectSession: s.selectSession,
      createSession: s.createSession,
      removeSession: s.removeSession,
      clearSessionSolves: s.clearSessionSolves,
      setSessionIncognito: s.setSessionIncognito,
    })),
  );

  const [summaries, setSummaries] = useState<Map<string, SessionSummary>>(new Map());
  const [expandedId, setExpandedId] = useState<string | null>(activeSessionId);
  const [confirmClearId, setConfirmClearId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [inspection15s, setInspection15s] = useState(false);
  const [incognitoNew, setIncognitoNew] = useState(false);
  const [scrambleType, setScrambleType] = useState<SessionScrambleType>('random');
  const [customScramblesText, setCustomScramblesText] = useState('');

  useEffect(() => {
    if (!sessionsSheetOpen) return;
    setExpandedId(activeSessionId);
    setConfirmClearId(null);
    void listAllSolves(db).then((all) => {
      const bySession = new Map<string, SolveRecord[]>();
      for (const s of all) {
        const arr = bySession.get(s.sessionId) ?? [];
        arr.push(s);
        bySession.set(s.sessionId, arr);
      }
      const next = new Map<string, SessionSummary>();
      for (const sess of sessions) {
        if (sess.incognito) {
          const memList = sess.id === activeSessionId ? activeSolves : [];
          next.set(sess.id, summarizeSessionSolves(memList));
        } else {
          next.set(sess.id, summarizeSessionSolves(bySession.get(sess.id) ?? []));
        }
      }
      setSummaries(next);
    });
  }, [sessionsSheetOpen, db, sessions, activeSessionId, activeSolves]);

  if (!sessionsSheetOpen) return null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const customScrambles =
      scrambleType === 'custom'
        ? customScramblesText
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean)
        : undefined;
    await createSession(name, {
      inspectionEnabled: inspection15s,
      incognito: incognitoNew,
      scrambleType,
      customScrambles,
    });
    setName('');
    setIncognitoNew(false);
    setCustomScramblesText('');
    setSessionsSheetOpen(false);
  };

  const handleClearSolves = async (sessionId: string) => {
    if (confirmClearId !== sessionId) {
      setConfirmClearId(sessionId);
      return;
    }
    await clearSessionSolves(sessionId);
    setConfirmClearId(null);
    setSummaries((prev) => {
      const next = new Map(prev);
      next.set(sessionId, { count: 0, meanMs: null, avgMs: null });
      return next;
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sessions-sheet-title"
    >
      <div
        className="w-full sm:max-w-lg max-h-[90dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-[var(--color-border-strong)] bg-[var(--color-surface)] p-5 flex flex-col gap-4 shadow-2xl"
        style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}
      >
        <div className="mx-auto h-1 w-10 rounded-full bg-[var(--color-border-strong)] sm:hidden" />

        <div className="flex items-center justify-between">
          <h2 id="sessions-sheet-title" className="text-xl font-semibold">
            Sessions
          </h2>
          <button
            type="button"
            onClick={() => setSessionsSheetOpen(false)}
            aria-label="Đóng quản lý session"
            className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-full bg-[var(--color-surface-elevated)] text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Column Header */}
        <div className="flex items-center justify-between px-2 font-mono-tabular text-[11px] uppercase tracking-wider text-[var(--color-muted-foreground)]">
          <span>NAME</span>
          <span>SOLVES</span>
        </div>

        {/* Session Rows */}
        <div className="divide-y divide-[var(--color-border)]/70">
          {sessions.map((sess) => {
            const active = sess.id === activeSessionId;
            const expanded = expandedId === sess.id;
            const sum = summaries.get(sess.id) ?? { count: 0, meanMs: null, avgMs: null };
            const sType: SessionScrambleType = sess.scrambleType ?? 'random';
            const isIncognito = Boolean(sess.incognito);
            const isConfirmingClear = confirmClearId === sess.id;

            return (
              <div key={sess.id} className="py-1.5">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      void selectSession(sess.id);
                      setExpandedId(sess.id);
                      setConfirmClearId(null);
                    }}
                    className="flex-1 min-h-11 px-2 flex items-center gap-3 text-left rounded-xl hover:bg-[var(--color-surface-elevated)]/60 cursor-pointer min-w-0"
                  >
                    <span
                      className={`h-5 w-5 rounded-full border-2 inline-flex items-center justify-center shrink-0 ${
                        active
                          ? isIncognito
                            ? 'border-[var(--color-purple)]'
                            : 'border-[var(--color-optimal)]'
                          : 'border-[var(--color-border-strong)]'
                      }`}
                    >
                      {active && (
                        <span
                          className={`h-2.5 w-2.5 rounded-full ${
                            isIncognito ? 'bg-[var(--color-purple)]' : 'bg-[var(--color-optimal)]'
                          }`}
                        />
                      )}
                    </span>
                    <span className="font-medium text-sm truncate">{sess.name}</span>
                    {isIncognito && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-[var(--color-purple)]/35 bg-[var(--color-purple-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--color-purple-text)] shrink-0">
                        <EyeOff className="h-3 w-3" aria-hidden="true" />
                        <span>Ẩn danh</span>
                      </span>
                    )}
                  </button>

                  <span className="font-tabular text-sm text-[var(--color-foreground)] min-w-10 text-right">
                    {sum.count}
                  </span>

                  <button
                    type="button"
                    onClick={() => {
                      setExpandedId(expanded ? null : sess.id);
                      setConfirmClearId(null);
                    }}
                    aria-label={`Xem chi tiết ${sess.name}`}
                    className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-xl text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] cursor-pointer"
                  >
                    {expanded ? (
                      <ChevronDown className="h-4 w-4" />
                    ) : (
                      <ChevronRight className="h-4 w-4" />
                    )}
                  </button>
                </div>

                {expanded && (
                  <div className="mt-1.5 ml-9 mr-1 rounded-xl border border-white/[0.06] bg-[var(--color-background)]/75 px-3.5 py-3 space-y-3 text-xs">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-tabular">
                      <span>
                        <span className="text-[var(--color-muted-foreground)]">AVG </span>
                        <span className="font-semibold">{formatTimeMs(sum.avgMs)}</span>
                      </span>
                      <span>
                        <span className="text-[var(--color-muted-foreground)]">MEAN </span>
                        <span className="font-semibold">{formatTimeMs(sum.meanMs)}</span>
                      </span>
                      <span className="inline-flex items-center gap-1 text-[var(--color-muted-foreground)]">
                        <Timer className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>15s: {sess.inspectionEnabled ? 'Bật' : 'Tắt'}</span>
                      </span>
                      <span className="text-[var(--color-muted-foreground)]">
                        {SCRAMBLE_TYPE_LABELS[sType]}
                      </span>
                    </div>

                    {/* Per-Session Incognito (Ẩn danh) Toggle */}
                    <div className="flex items-center justify-between gap-3 rounded-lg border border-white/[0.06] bg-[var(--color-surface)]/70 px-3 py-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 font-medium text-[var(--color-foreground)]">
                          <EyeOff
                            className={`h-3.5 w-3.5 shrink-0 ${
                              isIncognito
                                ? 'text-[var(--color-purple)]'
                                : 'text-[var(--color-muted-foreground)]'
                            }`}
                            aria-hidden="true"
                          />
                          <span>Chế độ Ẩn danh (Incognito)</span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-[var(--color-muted-foreground)] leading-snug">
                          Không lưu hay tính vào Lịch sử, Insights, Smart SRS và sao lưu.
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        data-testid={`session-incognito-toggle-${sess.id}`}
                        aria-label={`Bật hoặc tắt chế độ ẩn danh cho ${sess.name}`}
                        aria-checked={isIncognito}
                        onClick={() => void setSessionIncognito(sess.id, !isIncognito)}
                        className="min-h-10 min-w-12 inline-flex items-center justify-center cursor-pointer rounded-lg shrink-0"
                      >
                        <span
                          className={`relative h-6 w-11 rounded-full transition-colors flex items-center ${
                            isIncognito ? 'bg-[var(--color-purple)]' : 'bg-[var(--color-muted)]'
                          }`}
                        >
                          <span
                            className={`block h-4.5 w-4.5 rounded-full bg-white transition-transform ${
                              isIncognito ? 'translate-x-5.5' : 'translate-x-1'
                            }`}
                          />
                        </span>
                      </button>
                    </div>

                    {/* Session Actions: Clear All Solves (2-step) + Delete Session */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      <button
                        type="button"
                        data-testid={`clear-session-solves-${sess.id}`}
                        disabled={sum.count === 0}
                        onClick={() => void handleClearSolves(sess.id)}
                        className={`min-h-10 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                          isConfirmingClear
                            ? 'border-[var(--color-destructive)] bg-[var(--color-destructive)] text-white font-semibold'
                            : 'border-[var(--color-destructive)]/35 bg-[var(--color-destructive)]/10 text-[var(--color-destructive-text)] hover:bg-[var(--color-destructive)]/18'
                        }`}
                      >
                        <Eraser className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          {isConfirmingClear
                            ? `Bấm lại để xóa ${sum.count} lượt`
                            : `Xóa toàn bộ lượt giải (${sum.count})`}
                        </span>
                      </button>

                      {sessions.length > 1 && (
                        <button
                          type="button"
                          onClick={() => void removeSession(sess.id)}
                          aria-label={`Xóa session ${sess.name}`}
                          className="min-h-10 px-2.5 inline-flex items-center gap-1 rounded-lg text-xs text-[var(--color-muted-foreground)] hover:text-[var(--color-destructive)] hover:bg-[var(--color-destructive)]/10 cursor-pointer transition-colors"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Xóa session</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Create Session Card (Acubemy Style + Incognito Toggle) */}
        <form
          onSubmit={(e) => void handleCreate(e)}
          className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-background)] p-4 space-y-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-semibold">Tạo session mới</h3>
            <div className="flex items-center gap-3">
              {/* Incognito switch for new session */}
              <div className="flex items-center gap-1.5">
                <span className="inline-flex items-center gap-1 text-xs text-[var(--color-muted-foreground)]">
                  <EyeOff
                    className={`h-3.5 w-3.5 ${incognitoNew ? 'text-[var(--color-purple)]' : ''}`}
                    aria-hidden="true"
                  />
                  <span>Ẩn danh</span>
                </span>
                <button
                  type="button"
                  role="switch"
                  data-testid="new-session-incognito-toggle"
                  aria-label="Bật chế độ ẩn danh (Incognito) cho session mới"
                  aria-checked={incognitoNew}
                  onClick={() => setIncognitoNew((v) => !v)}
                  className="min-h-10 min-w-11 inline-flex items-center justify-center cursor-pointer rounded-lg"
                >
                  <span
                    className={`relative h-6 w-11 rounded-full transition-colors flex items-center ${
                      incognitoNew ? 'bg-[var(--color-purple)]' : 'bg-[var(--color-muted)]'
                    }`}
                  >
                    <span
                      className={`block h-4.5 w-4.5 rounded-full bg-white transition-transform ${
                        incognitoNew ? 'translate-x-5.5' : 'translate-x-1'
                      }`}
                    />
                  </span>
                </button>
              </div>

              {/* 15s inspection switch */}
              <div className="flex items-center gap-1.5">
                <span className="font-mono-tabular text-xs text-[var(--color-muted-foreground)]">
                  [15s]
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-label="Bật inspection 15s cho session mới"
                  aria-checked={inspection15s}
                  onClick={() => setInspection15s((v) => !v)}
                  className="min-h-10 min-w-11 inline-flex items-center justify-center cursor-pointer rounded-lg"
                >
                  <span
                    className={`relative h-6 w-11 rounded-full transition-colors flex items-center ${
                      inspection15s ? 'bg-[var(--color-accent)]' : 'bg-[var(--color-muted)]'
                    }`}
                  >
                    <span
                      className={`block h-4.5 w-4.5 rounded-full bg-white transition-transform ${
                        inspection15s ? 'translate-x-5.5' : 'translate-x-1'
                      }`}
                    />
                  </span>
                </button>
              </div>
            </div>
          </div>

          {incognitoNew && (
            <p className="rounded-xl border border-[var(--color-purple)]/30 bg-[var(--color-purple-soft)] px-3 py-2 text-[11px] text-[var(--color-purple-text)] leading-relaxed">
              Session Ẩn danh (Incognito): bạn vẫn bấm giờ và xem pha CFOP trực tiếp, nhưng mọi lượt giải sẽ không lưu và không tính vào Lịch sử, Insights hay Smart SRS.
            </p>
          )}

          <div className="relative">
            <input
              type="text"
              maxLength={20}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={incognitoNew ? 'VD: Warmup ẩn danh...' : 'Tên session...'}
              aria-label="Tên session mới"
              className="w-full min-h-11 rounded-xl border border-[var(--color-border-strong)] bg-[var(--color-surface)] pl-3.5 pr-12 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]"
            />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono-tabular text-xs text-[var(--color-muted-foreground)]">
              {name.length}/20
            </span>
          </div>

          {scrambleType === 'custom' && (
            <textarea
              rows={3}
              value={customScramblesText}
              onChange={(e) => setCustomScramblesText(e.target.value)}
              placeholder="Dán mỗi scramble 1 dòng..."
              className="w-full rounded-xl border border-[var(--color-border-strong)] bg-[var(--color-surface)] p-3 font-mono-tabular text-xs"
            />
          )}

          <div className="flex items-center gap-2.5">
            <select
              aria-label="Loại scramble của session"
              value={scrambleType}
              onChange={(e) => setScrambleType(e.target.value as SessionScrambleType)}
              className="flex-1 min-h-11 rounded-full border border-[var(--color-border-strong)] bg-[var(--color-surface)] px-4 text-xs font-medium cursor-pointer"
            >
              <option value="random">Random State</option>
              <option value="hand">Hand Scramble</option>
              <option value="custom">Provide Scrambles</option>
            </select>

            <button
              type="submit"
              disabled={!name.trim()}
              className="min-h-11 px-5 rounded-full bg-[var(--color-surface-elevated)] enabled:bg-[var(--color-accent)] enabled:text-[var(--color-on-accent)] text-sm font-semibold text-[var(--color-muted-foreground)] cursor-pointer disabled:opacity-50 transition-colors"
            >
              Tạo
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
