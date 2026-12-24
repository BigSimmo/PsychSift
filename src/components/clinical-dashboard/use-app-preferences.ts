"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  DEFAULT_PREFERENCES,
  normalizePreferences,
  type AppPreferences,
  type LandingPreference,
} from "@/lib/account-preferences";
import { useAuthSession } from "@/lib/supabase/client";
import {
  ACCOUNT_SCOPED_PREFERENCE_KEYS,
  APP_PREFERENCES_STORAGE_KEY,
  subscribeAccountTransition,
} from "@/lib/account-scoped-browser-state";

export {
  ANSWER_STYLE_OPTIONS,
  DEFAULT_PREFERENCES,
  DENSITY_OPTIONS,
  JURISDICTION_OPTIONS,
  LANDING_OPTIONS,
  MOTION_OPTIONS,
  normalizePreferences,
  POPULATION_OPTIONS,
} from "@/lib/account-preferences";
export type {
  AnswerStylePreference,
  AppPreferences,
  DensityPreference,
  LandingPreference,
  MotionPreference,
  PopulationPreference,
} from "@/lib/account-preferences";

const emptyAuthorizationHeader: Record<string, string> = {};
const ignoreExpiredSession = () => undefined;

/**
 * Whether the last write of these preferences reached the signed-in account.
 *
 * `local-only` is the honest resting state for a signed-out browser rather than
 * a failure: the choice is saved, just not anywhere else. Before this existed
 * both the bootstrap read and every write swallowed their errors, so a failed
 * sync was indistinguishable from a successful one and the settings surface had
 * nothing truthful to show.
 */
export type PreferenceSyncState = "local-only" | "syncing" | "synced" | "error";

type PreferencePatch = Partial<AppPreferences>;

function normalizeAuthoritativePreferences(value: unknown): AppPreferences | null {
  if (typeof value !== "object" || value === null) return null;
  if (typeof (value as Record<string, unknown>).saveRecentSearches !== "boolean") return null;
  return normalizePreferences(value);
}

async function readAuthoritativePreferences(response: Response): Promise<AppPreferences | null> {
  const payload = (await response.json().catch(() => null)) as { preferences?: unknown } | null;
  return normalizeAuthoritativePreferences(payload?.preferences);
}

/**
 * A fresh browser's `true` is only a local default, not an affirmative account
 * choice. Omitting it lets the server create a new row with its own default but
 * preserves a concurrently created account opt-out. A local `false` is always
 * safe to send because it narrows retention.
 */
function bootstrapPreferencePatch(preferences: AppPreferences): PreferencePatch {
  const patch: PreferencePatch = { ...preferences };
  // The work stage describes a person, not this device: a shared phone's copy
  // may be the previous doctor's, so a new account never inherits it.
  delete patch.workStage;
  delete patch.ranzcpStage;
  if (preferences.saveRecentSearches) delete patch.saveRecentSearches;
  return patch;
}

function useAuthSessionIfAvailable() {
  try {
    return useAuthSession();
  } catch (error) {
    if (error instanceof Error && error.message === "useAuthSession must be used within AuthProvider.") return null;
    throw error;
  }
}

/**
 * App-wide, non-clinical preferences persisted per browser. This mirrors the
 * external-store pattern in use-theme.ts / use-sidebar-collapsed.ts so a choice
 * made in the settings surface survives route changes across every shell and
 * stays in sync between open tabs. Nothing here is PHI; values are plain enums.
 */

const storageKey = APP_PREFERENCES_STORAGE_KEY;
const changeEvent = "clinical-kb-preferences-change";

// In-memory fallback when localStorage is unavailable (private mode, quota).
let inMemoryFallback: AppPreferences | null = null;
// Cache the parsed snapshot so useSyncExternalStore gets a stable reference
// between reads (a fresh object each call would loop the store forever).
let cachedRaw: string | null = null;
let cachedValue: AppPreferences = DEFAULT_PREFERENCES;
let localPreferenceRevision = 0;
/**
 * Module mirror of bootstrap readiness for non-React one-shot callers of
 * `mayRecordRecentSearches()`. Updated only from an effect inside
 * `useAppPreferences` (never during render). Prefer the hook return value
 * `canRecordRecentSearches` in React trees.
 */
let accountPreferencesReadyForRecording = false;

function readStored(): AppPreferences {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(storageKey);
  } catch {
    return DEFAULT_PREFERENCES;
  }
  if (raw === cachedRaw) return cachedValue;
  cachedRaw = raw;
  if (!raw) {
    cachedValue = DEFAULT_PREFERENCES;
    return cachedValue;
  }
  try {
    cachedValue = normalizePreferences(JSON.parse(raw));
  } catch {
    cachedValue = DEFAULT_PREFERENCES;
  }
  return cachedValue;
}

function getSnapshot(): AppPreferences {
  if (inMemoryFallback) return inMemoryFallback;
  if (typeof window === "undefined") return DEFAULT_PREFERENCES;
  return readStored();
}

function getServerSnapshot(): AppPreferences {
  return DEFAULT_PREFERENCES;
}

// The auth provider strips the stored work stage at an account transition; the
// in-memory fallback (storage blocked) is dropped the same way.
subscribeAccountTransition(() => {
  if (!inMemoryFallback) return;
  const next = { ...inMemoryFallback };
  for (const key of ACCOUNT_SCOPED_PREFERENCE_KEYS) next[key] = DEFAULT_PREFERENCES[key] as never;
  inMemoryFallback = next;
});

function subscribe(onChange: () => void) {
  if (typeof window === "undefined") return () => undefined;
  window.addEventListener("storage", onChange);
  window.addEventListener(changeEvent, onChange);
  const stopTransition = subscribeAccountTransition(onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(changeEvent, onChange);
    stopTransition();
  };
}

function persist(next: AppPreferences) {
  localPreferenceRevision += 1;
  store(next);
}

/** Saves without counting as a local change: used to adopt what the account already holds. */
function store(next: AppPreferences) {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(next));
    inMemoryFallback = null;
  } catch {
    inMemoryFallback = next;
  }
  window.dispatchEvent(new Event(changeEvent));
}

/**
 * One account read for every mounted copy of `useAppPreferences` (Work-mode
 * speed fix, owner request 24 Dec 2026). A Work page mounts a dozen or more
 * copies at once and each used to read the account for itself, so one page load
 * asked for the same preferences up to 17 times.
 *
 * A copy joins the read in progress, or uses its answer for a short while after
 * it lands, as long as nobody has changed a preference on this device since the
 * read began. Failures are never kept, and the read is dropped as soon as no
 * copy uses it.
 */
type BootstrapOutcome =
  | { readonly kind: "read" | "created"; readonly preferences: AppPreferences }
  | { readonly kind: "expired" }
  | { readonly kind: "superseded" }
  | { readonly kind: "failed" };

interface SharedBootstrap {
  readonly key: string;
  /** `localPreferenceRevision` when the read began; a later local change is newer than its answer. */
  readonly revision: number;
  readonly controller: AbortController;
  readonly outcome: Promise<BootstrapOutcome>;
  /** Mounted copies using this read. */
  users: number;
  /** When a usable answer landed; null while still reading. */
  answeredAt: number | null;
  /** What this read put in the store, so the other copies do not store it again. */
  adopted: AppPreferences | null;
}

const BOOTSTRAP_REUSE_MS = 30_000;
let sharedBootstrap: SharedBootstrap | null = null;

function forgetSharedBootstrap(bootstrap: SharedBootstrap | null = sharedBootstrap) {
  if (sharedBootstrap === bootstrap) sharedBootstrap = null;
}

// The next account must never be handed the previous account's answer.
subscribeAccountTransition(() => forgetSharedBootstrap());

async function runBootstrap(
  authorizationHeader: Record<string, string>,
  revision: number,
  signal: AbortSignal,
): Promise<BootstrapOutcome> {
  const response = await fetch("/api/account/preferences", {
    cache: "no-store",
    headers: authorizationHeader,
    signal,
  });
  if (response.status === 401) return { kind: "expired" };
  if (!response.ok) return { kind: "failed" };
  const payload = (await response.json().catch(() => null)) as { preferences?: unknown } | null;
  // A local change made while this read was in flight is newer than what the
  // server returned, and it already queued its own write.
  if (localPreferenceRevision !== revision) return { kind: "superseded" };
  const accountPreferences = normalizeAuthoritativePreferences(payload?.preferences);
  if (accountPreferences) return { kind: "read", preferences: accountPreferences };
  if (payload?.preferences !== null) return { kind: "failed" };

  // The account has no row yet: create it from this browser's choices.
  const created = await fetch("/api/account/preferences", {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...authorizationHeader },
    body: JSON.stringify(bootstrapPreferencePatch(getSnapshot())),
    signal,
  });
  if (created.status === 401) return { kind: "expired" };
  const createdPreferences = created.ok ? await readAuthoritativePreferences(created) : null;
  return createdPreferences ? { kind: "created", preferences: createdPreferences } : { kind: "failed" };
}

function joinBootstrap(authEpoch: number, authorizationHeader: Record<string, string>): SharedBootstrap {
  const key = `${authEpoch}|${JSON.stringify(authorizationHeader)}`;
  const current = sharedBootstrap;
  if (
    current &&
    current.key === key &&
    current.revision === localPreferenceRevision &&
    (current.answeredAt === null || Date.now() - current.answeredAt < BOOTSTRAP_REUSE_MS)
  ) {
    current.users += 1;
    return current;
  }
  const controller = new AbortController();
  const revision = localPreferenceRevision;
  const bootstrap: SharedBootstrap = {
    key,
    revision,
    controller,
    outcome: runBootstrap(authorizationHeader, revision, controller.signal).then(
      (outcome) => {
        if (outcome.kind === "read" || outcome.kind === "created") bootstrap.answeredAt = Date.now();
        else forgetSharedBootstrap(bootstrap);
        return outcome;
      },
      (): BootstrapOutcome => {
        forgetSharedBootstrap(bootstrap);
        return { kind: "failed" };
      },
    ),
    users: 1,
    answeredAt: null,
    adopted: null,
  };
  sharedBootstrap = bootstrap;
  return bootstrap;
}

function leaveBootstrap(bootstrap: SharedBootstrap) {
  bootstrap.users -= 1;
  if (bootstrap.users > 0) return;
  forgetSharedBootstrap(bootstrap);
  bootstrap.controller.abort();
}

/** Reflects density, motion and Bright light onto <html> so the choice takes real visual effect. */
export function applyPreferenceSideEffects(preferences: AppPreferences) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (preferences.density === "comfortable") {
    root.removeAttribute("data-density");
  } else {
    root.setAttribute("data-density", preferences.density);
  }
  // "system" is the absence of the attribute, so the CSS falls through to plain
  // prefers-reduced-motion. "reduced"/"full" are explicit overrides in either
  // direction and both need to reach the stylesheet.
  if (preferences.motion === "system") {
    root.removeAttribute("data-motion");
  } else {
    root.setAttribute("data-motion", preferences.motion);
  }
  root.toggleAttribute("data-bright", preferences.brightLight);
}

/**
 * Maps the saved default-landing preference onto the mode home a bare "/" load
 * should open. "ask" is the built-in default (no override needed), so it — and
 * any unset/invalid value — returns null. Callers must navigate to `/tools` for
 * its real home: it is the only one of these two still a distinct surface.
 * "documents" resolves to the shared home with Documents preselected
 * (`/?mode=documents`) — Documents no longer has a Start-here surface of its
 * own to navigate to.
 */
export function landingModeForPreference(landing: LandingPreference): "documents" | "tools" | null {
  if (landing === "search") return "documents";
  if (landing === "browse") return "tools";
  return null;
}

/**
 * One-shot, non-hook read of the stored preferences for callers that apply a
 * preference outside React state (e.g. the landing-mode redirect on mount).
 * Live consumers should use `useAppPreferences` so they re-render on change.
 */
export function readAppPreferences(): AppPreferences {
  return getSnapshot();
}

/**
 * Subscribes to stored-preference changes without mounting `useAppPreferences`
 * (and its account bootstrap) again. Pair with `readAppPreferences` in a
 * `useSyncExternalStore` for a read-only live value.
 */
export function subscribeAppPreferences(onChange: () => void): () => void {
  return subscribe(onChange);
}

/**
 * Whether it is safe to write a recent query right now. Returns false while an
 * authenticated account preference bootstrap has not settled, and false when
 * the resolved preference opts out. Callers that only need this gate should
 * still mount `useAppPreferences` somewhere in the tree so the bootstrap runs.
 */
export function mayRecordRecentSearches(): boolean {
  if (!accountPreferencesReadyForRecording) return false;
  return getSnapshot().saveRecentSearches;
}

export function useAppPreferences() {
  const auth = useAuthSessionIfAvailable();
  const authStatus = auth?.status ?? "signed_out";
  const authorizationHeader = auth?.authorizationHeader ?? emptyAuthorizationHeader;
  const authEpoch = auth?.authEpoch ?? 0;
  const markSessionExpired = auth?.markSessionExpired ?? ignoreExpiredSession;
  const preferences = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  // `null` means "nothing observed for this session yet", which reads as
  // "syncing" below. Keeping it nullable is what lets the resting states be
  // derived rather than written from an effect: a signed-out browser is always
  // `local-only`, and a freshly signed-in one is always `syncing` until the
  // bootstrap request answers.
  const [observedSync, setObservedSync] = useState<PreferenceSyncState | null>(null);
  const [sessionKey, setSessionKey] = useState(`${authEpoch}:${authStatus}`);
  const [bootstrapAttempt, setBootstrapAttempt] = useState(0);
  // Only the newest write may set the resting sync state. Two quick toggles
  // otherwise race, and a slow first response can overwrite a fast second one —
  // showing "couldn't sync" for a write that has already succeeded.
  const writeSequenceRef = useRef(0);
  // Serialize account PUTs so a delayed older patch cannot overwrite a newer
  // one that already reached the server. The pending ref coalesces bursts:
  // only the latest combined patch is sent when the chain drains.
  const writeChainRef = useRef(Promise.resolve());
  const pendingWriteRef = useRef<PreferencePatch | null>(null);
  // The last patch a PUT failed to deliver, tagged with the auth epoch it was
  // made in. It rides along with the next write (or Retry) and is overlaid on
  // any account snapshot until then, so a failed sync never lets the server's
  // older value overwrite the local choice — a "Save recent searches" opt-out
  // in particular. Another account's epoch never sees it.
  const failedWriteRef = useRef<{ authEpoch: number; patch: PreferencePatch } | null>(null);

  const undeliveredPatch = useCallback((epoch: number): PreferencePatch | null => {
    const failed = failedWriteRef.current;
    return failed && failed.authEpoch === epoch ? failed.patch : null;
  }, []);

  const acceptAccountPreferences = useCallback(
    (accountPreferences: AppPreferences, epoch: number) => {
      // A later local change may already be queued behind the request whose
      // response supplied this account snapshot, or an earlier one may not have
      // reached the server. Keep both visible while adopting the authoritative
      // privacy value returned by the server.
      const localPatch = { ...undeliveredPatch(epoch), ...pendingWriteRef.current };
      persist(normalizePreferences({ ...accountPreferences, ...localPatch }));
    },
    [undeliveredPatch],
  );

  const adoptBootstrap = useCallback(
    (bootstrap: SharedBootstrap, accountPreferences: AppPreferences, epoch: number) => {
      const localPatch = { ...undeliveredPatch(epoch), ...pendingWriteRef.current };
      // One copy stores the answer. Another stores again only to put back a
      // change of its own that has not reached the account.
      if (bootstrap.adopted && Object.keys(localPatch).length === 0) return;
      bootstrap.adopted = normalizePreferences({ ...(bootstrap.adopted ?? accountPreferences), ...localPatch });
      store(bootstrap.adopted);
    },
    [undeliveredPatch],
  );

  // Adjust during render rather than in an effect: a new session must not spend
  // a frame reporting the previous session's sync outcome, and an effect always
  // lands one render too late for that.
  const currentSessionKey = `${authEpoch}:${authStatus}`;
  if (sessionKey !== currentSessionKey) {
    setSessionKey(currentSessionKey);
    setObservedSync(null);
  }

  const syncState: PreferenceSyncState = authStatus !== "authenticated" ? "local-only" : (observedSync ?? "syncing");
  const accountBootstrapReady =
    authStatus !== "authenticated" || observedSync === "synced" || observedSync === "local-only";
  const canRecordRecentSearches = accountBootstrapReady && preferences.saveRecentSearches;

  useEffect(() => {
    accountPreferencesReadyForRecording = accountBootstrapReady;
  }, [accountBootstrapReady]);

  useEffect(() => {
    if (authStatus !== "authenticated") return;
    let active = true;
    const bootstrap = joinBootstrap(authEpoch, authorizationHeader);
    void bootstrap.outcome.then((outcome) => {
      if (!active) return;
      if (outcome.kind === "expired") {
        markSessionExpired();
        setObservedSync("local-only");
        return;
      }
      // A preference changed on this device after the read began. That change's
      // own write is now the authority on both the value and the sync state.
      // (A row this read has just created is still adopted, under that change.)
      if (outcome.kind !== "created" && localPreferenceRevision !== bootstrap.revision) return;
      if (outcome.kind === "superseded") return;
      if (outcome.kind === "failed") {
        setObservedSync("error");
        return;
      }
      adoptBootstrap(bootstrap, outcome.preferences, authEpoch);
      // A change that failed to send is still not on the account.
      setObservedSync(undeliveredPatch(authEpoch) ? "error" : "synced");
    });
    return () => {
      active = false;
      leaveBootstrap(bootstrap);
    };
  }, [
    adoptBootstrap,
    authEpoch,
    authStatus,
    authorizationHeader,
    bootstrapAttempt,
    markSessionExpired,
    undeliveredPatch,
  ]);

  useEffect(() => {
    applyPreferenceSideEffects(preferences);
  }, [preferences]);

  const persistAccountPreferences = useCallback(
    (patch: PreferencePatch) => {
      if (authStatus !== "authenticated") {
        setObservedSync("local-only");
        return;
      }
      const sequence = ++writeSequenceRef.current;
      const queuedPatch = { ...pendingWriteRef.current, ...patch };
      pendingWriteRef.current = queuedPatch;
      const settle = (state: PreferenceSyncState) => {
        if (sequence === writeSequenceRef.current) setObservedSync(state);
      };
      setObservedSync("syncing");
      writeChainRef.current = writeChainRef.current
        .catch(() => undefined)
        .then(async () => {
          // A newer setPreference already replaced the pending patch; let that
          // later chain step send it instead of upserting this stale one.
          if (pendingWriteRef.current !== queuedPatch) return;
          const pendingPatch = pendingWriteRef.current;
          pendingWriteRef.current = null;
          // Resend whatever an earlier failed PUT could not deliver; the newer
          // patch wins any key both carry.
          const sentPatch = { ...undeliveredPatch(authEpoch), ...pendingPatch };
          const keepUndelivered = () => {
            failedWriteRef.current = { authEpoch, patch: sentPatch };
          };
          try {
            const response = await fetch("/api/account/preferences", {
              method: "PUT",
              headers: { "Content-Type": "application/json", ...authorizationHeader },
              body: JSON.stringify(sentPatch),
            });
            if (response.status === 401) {
              markSessionExpired();
              settle("local-only");
              return;
            }
            if (!response.ok) {
              keepUndelivered();
              settle("error");
              return;
            }
            const accountPreferences = await readAuthoritativePreferences(response);
            if (!accountPreferences) {
              keepUndelivered();
              settle("error");
              return;
            }
            failedWriteRef.current = null;
            acceptAccountPreferences(accountPreferences, authEpoch);
            settle("synced");
          } catch {
            keepUndelivered();
            settle("error");
          }
        });
    },
    [acceptAccountPreferences, authEpoch, authStatus, authorizationHeader, markSessionExpired, undeliveredPatch],
  );

  const setPreference = useCallback(
    <Key extends keyof AppPreferences>(key: Key, value: AppPreferences[Key]) => {
      const current = getSnapshot();
      if (current[key] === value) return;
      const next = { ...current, [key]: value };
      persist(next);
      persistAccountPreferences({ [key]: value } as Pick<AppPreferences, Key>);
    },
    [persistAccountPreferences],
  );

  /**
   * Reset every preference, or only the named keys. A partial reset exists so
   * repairing one section (appearance, say) does not also discard the clinical
   * defaults, which the single all-or-nothing reset used to do silently.
   */
  const resetPreferences = useCallback(
    (keys?: ReadonlyArray<keyof AppPreferences>) => {
      const next = keys
        ? keys.reduce<AppPreferences>((draft, key) => ({ ...draft, [key]: DEFAULT_PREFERENCES[key] }), getSnapshot())
        : DEFAULT_PREFERENCES;
      const resetKeys = keys ?? (Object.keys(DEFAULT_PREFERENCES) as ReadonlyArray<keyof AppPreferences>);
      const patch = Object.fromEntries(resetKeys.map((key) => [key, DEFAULT_PREFERENCES[key]])) as PreferencePatch;
      persist(next);
      persistAccountPreferences(patch);
    },
    [persistAccountPreferences],
  );

  const retrySync = useCallback(() => {
    if (authStatus !== "authenticated") {
      setObservedSync("local-only");
      return;
    }
    // A change that failed to send is retried by sending it again: re-reading
    // the account alone would adopt the server's older value over it.
    const failedPatch = undeliveredPatch(authEpoch);
    if (failedPatch) {
      persistAccountPreferences(failedPatch);
      return;
    }
    setObservedSync(null);
    forgetSharedBootstrap();
    setBootstrapAttempt((attempt) => attempt + 1);
  }, [authEpoch, authStatus, persistAccountPreferences, undeliveredPatch]);

  return {
    preferences,
    setPreference,
    resetPreferences,
    syncState,
    retrySync,
    canRecordRecentSearches,
  };
}
