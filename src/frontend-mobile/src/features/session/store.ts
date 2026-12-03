// Session lifecycle store: timestamp-based countdown (accurate across backgrounding, FR 2.4),
// one-minute notice (FR 2.5), usage tracker (music, news, videos, games), local history & offline upload queue (FR 7.2).
import { create } from "zustand";
import { queryClient, queryKeys } from "@/core/query";
import { kv, StorageKeys } from "@/core/storage/kv";
import { onSignedIn, onSigningOut, useAuthStore } from "@/features/auth";
import { onMusicPlayingSecond, useMusicStore } from "@/features/music";
import { sessionApi } from "./api";
import type { EndReason, ServiceType, SessionActivity, SessionRecord } from "./types";

function uuid(): string {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/**
 * Each account keeps its own local history, and guests have theirs, so nobody sees another
 * person's breaks on a shared phone (signed in: the server list is shown, this is the offline copy).
 */
function historyKey(): string {
  const { status, user } = useAuthStore.getState();
  return StorageKeys.sessionHistory + (status === "authenticated" && user ? `user:${user.id}` : "guest");
}

const MAX_ACTIVITIES = 100;

/** What a screen knows about the thing just opened; only the title is required. */
export interface ActivityInfo {
  title?: string | null;
  detail?: string | null;
  url?: string | null;
}

/** Best-effort video title and channel from YouTube's public oEmbed endpoint (no key needed). */
async function youtubeTitle(videoId: string): Promise<{ title: string; author: string | null } | null> {
  try {
    const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}`);
    if (!res.ok) return null;
    const j = (await res.json()) as { title?: string; author_name?: string };
    return j.title ? { title: j.title, author: j.author_name ?? null } : null;
  } catch {
    return null;
  }
}

interface SessionState {
  isActive: boolean;
  selectedMinutes: 10 | 20 | 30;
  startedAtMs: number | null;
  plannedSeconds: number;
  remainingSeconds: number;
  oneMinuteFired: boolean;
  showOneMinuteBanner: boolean;
  musicSeconds: number;
  articlesOpened: number;
  videosWatched: number;
  gameIdsPlayed: string[];
  servicesUsed: ServiceType[];
  /** Songs, articles, videos and games of the running break, in order. */
  activities: SessionActivity[];
  lastCompleted: SessionRecord | null;
  localHistory: SessionRecord[];
  setSelectedMinutes: (minutes: 10 | 20 | 30) => void;
  startOrContinue: (initialService?: ServiceType) => void;
  tick: () => void;
  endSession: (reason: EndReason) => Promise<SessionRecord | null>;
  dismissOneMinuteBanner: () => void;
  markServiceUsed: (service: ServiceType) => void;
  recordArticleOpened: (article?: ActivityInfo) => void;
  /** `youtubeId` lets the title be looked up when the screen only knows the video id. */
  recordVideoWatched: (video?: ActivityInfo & { youtubeId?: string }) => void;
  recordGamePlayed: (gameId: string, game?: ActivityInfo) => void;
  hydrate: () => Promise<void>;
  flushSyncQueue: () => Promise<void>;
}

export const useSessionStore = create<SessionState>((set, get) => {
  /** Adds an entry once per break (the same song, article, video or game opened again is not repeated). */
  const addActivity = (kind: ServiceType, info: ActivityInfo | undefined, fallbackTitle: string) => {
    if (!get().isActive) return;
    const title = info?.title?.trim() || fallbackTitle;
    const url = info?.url || null;
    const list = get().activities;
    const same = (a: SessionActivity) => a.kind === kind && (url ? a.url === url : a.title === title && a.detail === (info?.detail ?? null));
    if (list.length >= MAX_ACTIVITIES || list.some(same)) return;
    set({ activities: [...list, { kind, title, detail: info?.detail ?? null, url, at: new Date().toISOString() }] });
  };

  onMusicPlayingSecond(() => {
    if (!get().isActive) return;
    const used = get().servicesUsed.includes("MUSIC") ? get().servicesUsed : [...get().servicesUsed, "MUSIC" as const];
    set({ musicSeconds: get().musicSeconds + 1, servicesUsed: used });
    // A song counts once it has actually played, not when it was merely tapped.
    const { queue, currentIndex } = useMusicStore.getState();
    const track = queue[currentIndex];
    if (track) addActivity("MUSIC", { title: track.title, detail: track.artist }, "A song");
  });

  const enqueueAndFlush = async (record: SessionRecord) => {
    const history = [record, ...get().localHistory.filter((r) => r.clientId !== record.clientId)].slice(0, 100);
    set({ localHistory: history });
    await kv.set(historyKey(), history);

    const queue = (await kv.get<SessionRecord[]>(StorageKeys.sessionSyncQueue)) ?? [];
    if (!queue.some((q) => q.clientId === record.clientId)) {
      queue.push(record);
      await kv.set(StorageKeys.sessionSyncQueue, queue);
    }
    await get().flushSyncQueue();
  };

  return {
    isActive: false,
    selectedMinutes: 20,
    startedAtMs: null,
    plannedSeconds: 20 * 60,
    remainingSeconds: 20 * 60,
    oneMinuteFired: false,
    showOneMinuteBanner: false,
    musicSeconds: 0,
    articlesOpened: 0,
    videosWatched: 0,
    gameIdsPlayed: [],
    servicesUsed: [],
    activities: [],
    lastCompleted: null,
    localHistory: [],

    setSelectedMinutes: (minutes) => {
      if (get().isActive) return; // FR 2.1: cannot change while active
      set({ selectedMinutes: minutes, plannedSeconds: minutes * 60, remainingSeconds: minutes * 60 });
    },

    startOrContinue: (initialService) => {
      if (get().isActive) {
        if (initialService) get().markServiceUsed(initialService);
        return;
      }
      const planned = get().selectedMinutes * 60;
      const now = Date.now();
      set({
        isActive: true,
        startedAtMs: now,
        plannedSeconds: planned,
        remainingSeconds: planned,
        oneMinuteFired: false,
        showOneMinuteBanner: false,
        musicSeconds: 0,
        articlesOpened: 0,
        videosWatched: 0,
        gameIdsPlayed: [],
        servicesUsed: initialService ? [initialService] : [],
        activities: [],
      });
    },

    tick: () => {
      const { isActive, startedAtMs, plannedSeconds, oneMinuteFired } = get();
      if (!isActive || !startedAtMs) return;
      const elapsed = Math.floor((Date.now() - startedAtMs) / 1000);
      const remaining = Math.max(0, plannedSeconds - elapsed);
      const hittingOneMin = !oneMinuteFired && remaining <= 60 && remaining > 0;
      set({
        remainingSeconds: remaining,
        oneMinuteFired: oneMinuteFired || hittingOneMin,
        showOneMinuteBanner: hittingOneMin ? true : get().showOneMinuteBanner,
      });
      if (remaining === 0) {
        void get().endSession("COMPLETED");
      }
    },

    endSession: async (reason) => {
      const s = get();
      if (!s.isActive || !s.startedAtMs) return null;
      useMusicStore.getState().stop(); // FR 2.6: stop playback when session ends
      const endedAtMs = Date.now();
      const actualSeconds = Math.min(s.plannedSeconds, Math.max(1, Math.round((endedAtMs - s.startedAtMs) / 1000)));
      const record: SessionRecord = {
        clientId: uuid(),
        startedAt: new Date(s.startedAtMs).toISOString(),
        endedAt: new Date(endedAtMs).toISOString(),
        plannedSeconds: s.plannedSeconds,
        actualSeconds,
        endReason: reason,
        musicSeconds: s.musicSeconds,
        articlesOpened: s.articlesOpened,
        videosWatched: s.videosWatched,
        gamesPlayed: s.gameIdsPlayed.length,
        servicesUsed: s.servicesUsed,
        activities: s.activities,
      };
      set({
        isActive: false,
        startedAtMs: null,
        remainingSeconds: s.selectedMinutes * 60,
        showOneMinuteBanner: false,
        lastCompleted: record,
      });
      await enqueueAndFlush(record);
      return record;
    },

    dismissOneMinuteBanner: () => set({ showOneMinuteBanner: false }),

    markServiceUsed: (service) => {
      const cur = get().servicesUsed;
      if (!cur.includes(service)) set({ servicesUsed: [...cur, service] });
    },

    recordArticleOpened: (article) => {
      if (!get().isActive) return;
      get().markServiceUsed("NEWS");
      set({ articlesOpened: get().articlesOpened + 1 });
      addActivity("NEWS", article, "An article");
    },

    recordVideoWatched: (video) => {
      if (!get().isActive) return;
      get().markServiceUsed("VIDEO");
      set({ videosWatched: get().videosWatched + 1 });
      const id = video?.youtubeId;
      const url = video?.url ?? (id ? `https://www.youtube.com/watch?v=${id}` : null);
      addActivity("VIDEO", { ...video, url }, "A YouTube video");
      if (id && !video?.title) {
        // The in-app YouTube only reports the video id; fill in its title when YouTube answers.
        void youtubeTitle(id).then((meta) => {
          if (!meta) return;
          set({
            activities: get().activities.map((a) =>
              a.kind === "VIDEO" && a.url === url ? { ...a, title: meta.title, detail: meta.author } : a),
          });
        });
      }
    },

    // Counts distinct games per session, so reopening the same puzzle is not double-counted.
    recordGamePlayed: (gameId, game) => {
      if (!get().isActive) return;
      get().markServiceUsed("GAME");
      if (!get().gameIdsPlayed.includes(gameId)) set({ gameIdsPlayed: [...get().gameIdsPlayed, gameId] });
      addActivity("GAME", game, "A game");
    },

    hydrate: async () => {
      await kv.remove(StorageKeys.sessionHistoryLegacy);
      await loadHistory();
      await get().flushSyncQueue();
    },

    flushSyncQueue: async () => {
      if (useAuthStore.getState().status !== "authenticated") return;
      const queue = (await kv.get<SessionRecord[]>(StorageKeys.sessionSyncQueue)) ?? [];
      if (queue.length === 0) return;
      const remaining: SessionRecord[] = [];
      for (const item of queue) {
        try {
          await sessionApi.record(item);
        } catch {
          remaining.push(item);
        }
      }
      await kv.set(StorageKeys.sessionSyncQueue, remaining);
      void queryClient.invalidateQueries({ queryKey: queryKeys.sessions });
      void queryClient.invalidateQueries({ queryKey: queryKeys.sessionStats });
    },
  };
});

async function loadHistory() {
  const key = historyKey();
  const history = (await kv.get<SessionRecord[]>(key)) ?? [];
  if (historyKey() === key) useSessionStore.setState({ localHistory: history });
}

// Show the right person's history whenever the signed-in account changes (sign in, sign out, expired token).
let shownOwner = historyKey();
useAuthStore.subscribe(() => {
  const key = historyKey();
  if (key === shownOwner) return;
  shownOwner = key;
  useSessionStore.setState({ localHistory: [] });
  void loadHistory();
});

onSignedIn(() => {
  // Breaks taken as a guest are uploaded to this account through the queue, so they leave the guest list.
  void kv.remove(StorageKeys.sessionHistory + "guest");
  void useSessionStore.getState().flushSyncQueue();
});

onSigningOut(async () => {
  // Send what is still pending while the token works; whatever is left must not go to the next account.
  await useSessionStore.getState().flushSyncQueue();
  await kv.set(StorageKeys.sessionSyncQueue, []);
});

