// Bottom sheet opened from a History row: when the break was, how it ended, and what was used in it
// (same icons and wording as the Summary screen), with the songs, articles, videos and games listed under each one.
// Breaks recorded before activities were kept show the counts only.
import React from "react";
import { Modal, Pressable, ScrollView, StyleSheet, TouchableOpacity, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText as Text } from "@/components/ui/AppText";
import { FigmaImage } from "@/components/ui/FigmaImage";
import { BreaklyThemeId, FontFamilies, getThemeColors, ThemeMode, Typography } from "@/constants/theme";
import { formatMmSs, type ServiceType, type SessionRecord } from "@/features/session";

type Theme = ThemeMode | BreaklyThemeId;
type IconName = React.ComponentProps<typeof FigmaImage>["name"];

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

function whenText(r: SessionRecord): string {
  const s = new Date(r.startedAt);
  const e = new Date(r.endedAt);
  const t = (d: Date) => d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
  const day = s.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" });
  return `${day} · ${t(s)} – ${t(e)}`;
}

export function SessionDetailSheet({ session, theme, onClose }: {
  session: SessionRecord | null; theme: Theme; onClose: () => void;
}) {
  const palette = getThemeColors(theme);
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const garden = theme === "garden";
  if (!session) return null;

  const actualMin = Math.max(1, Math.round(session.actualSeconds / 60));
  const plannedMin = Math.max(1, Math.round(session.plannedSeconds / 60));
  const early = session.endReason === "ENDED_EARLY";
  const share = Math.min(1, session.actualSeconds / Math.max(1, session.plannedSeconds));
  const games = session.gamesPlayed ?? 0;

  const rows: { key: ServiceType; title: string; icon: IconName | null; tint: string; used: boolean; detail: string }[] = [
    {
      key: "MUSIC", title: "Radio", icon: garden ? "12-1239-imgMusic" : "10-72-imgMusic", tint: palette.accent,
      used: session.musicSeconds > 0,
      detail: session.musicSeconds > 0 ? `${formatMmSs(session.musicSeconds)} of music` : "Not played",
    },
    {
      key: "NEWS", title: "Newspaper", icon: garden ? "12-1239-imgNews" : "10-72-imgNews", tint: "#8FA9A6",
      used: session.articlesOpened > 0,
      detail: session.articlesOpened > 0 ? `${plural(session.articlesOpened, "article", "articles")} read` : "Not opened",
    },
    {
      key: "VIDEO", title: "TV", icon: garden ? "12-1239-imgTv" : "10-72-imgTv", tint: "#C1683F",
      used: session.videosWatched > 0,
      detail: session.videosWatched > 0 ? `${plural(session.videosWatched, "video", "videos")} watched` : "Not switched on",
    },
    {
      key: "GAME", title: "Games", icon: null, tint: "#5E8C61",
      used: games > 0,
      detail: games > 0 ? `${plural(games, "puzzle", "puzzles")} played` : "Not played",
    },
  ];
  const usedCount = rows.filter((r) => r.used).length;

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.card, { backgroundColor: palette.background, paddingBottom: Math.max(insets.bottom, 16) + 12 }]}>
        <View style={[styles.handle, { backgroundColor: palette.line }]} />

        <Text style={[styles.kicker, { color: palette.accent }]}>{early ? "ENDED EARLY" : "FINISHED ON TIME"}</Text>
        <Text style={[styles.headline, { color: palette.text }]}>
          {early ? `${actualMin} of ${plannedMin} minutes` : `${actualMin}-minute break`}
        </Text>
        <Text style={[styles.when, { color: palette.textSecondary }]}>{whenText(session)}</Text>

        {/* How much of the planned break was taken */}
        <View style={[styles.track, { backgroundColor: palette.surface2 }]}>
          <View style={[styles.fill, { width: `${share * 100}%`, backgroundColor: palette.accent }]} />
        </View>

        <ScrollView style={{ maxHeight: height * 0.5 }} showsVerticalScrollIndicator={false}
          contentContainerStyle={[styles.list, { backgroundColor: palette.surface }]}>
          {rows.map((r, i) => {
            const items = (session.activities ?? []).filter((a) => a.kind === r.key);
            return (
              <View key={r.key} style={[styles.row, i > 0 && { borderTopColor: palette.line, borderTopWidth: StyleSheet.hairlineWidth }]}>
                <View style={[styles.badge, { backgroundColor: r.used ? r.tint : palette.surface2, opacity: r.used ? 1 : 0.6 }]}>
                  {r.icon ? <FigmaImage name={r.icon} /> : <Text style={styles.glyph}>🧩</Text>}
                </View>
                <View style={styles.meta}>
                  <Text style={[styles.rowTitle, { color: r.used ? palette.text : palette.textSecondary }]}>{r.title}</Text>
                  <Text style={[styles.rowSub, { color: palette.textSecondary }]}>{r.detail}</Text>
                  {items.length > 0 ? (
                    <View style={[styles.items, { borderLeftColor: r.tint }]}>
                      {items.map((a, k) => (
                        <View key={`${a.kind}-${k}`} style={styles.item}>
                          <Text style={[styles.itemTitle, { color: palette.text }]} numberOfLines={2}>{a.title}</Text>
                          {a.detail ? (
                            <Text style={[styles.itemDetail, { color: palette.textSecondary }]} numberOfLines={1}>{a.detail}</Text>
                          ) : null}
                        </View>
                      ))}
                    </View>
                  ) : null}
                </View>
              </View>
            );
          })}
        </ScrollView>

        {usedCount === 0 ? (
          <Text style={[styles.quiet, { color: palette.textSecondary }]}>
            Nothing opened: a quiet break in the room.
          </Text>
        ) : null}

        <TouchableOpacity onPress={onClose} style={styles.close} accessibilityRole="button">
          <Text style={[styles.closeText, { color: palette.text }]}>Close</Text>
        </TouchableOpacity>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(10, 10, 20, 0.45)" },
  card: { borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 24, paddingTop: 10 },
  handle: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, marginBottom: 18 },
  kicker: { fontSize: Typography.sizes.xs, fontWeight: Typography.weights.semibold, letterSpacing: 1.2 },
  headline: { fontFamily: FontFamilies.display, fontSize: Typography.sizes.xl, lineHeight: 34, marginTop: 6 },
  when: { fontSize: Typography.sizes.caption, marginTop: 4 },
  track: { height: 6, borderRadius: 3, overflow: "hidden", marginTop: 16, marginBottom: 18 },
  fill: { height: "100%", borderRadius: 3 },
  list: { borderRadius: 20, paddingHorizontal: 14 },
  row: { flexDirection: "row", alignItems: "flex-start", gap: 14, paddingVertical: 12 },
  items: { marginTop: 8, paddingLeft: 10, borderLeftWidth: 2, gap: 8 },
  item: { gap: 1 },
  itemTitle: { fontSize: Typography.sizes.sm, lineHeight: 19 },
  itemDetail: { fontSize: Typography.sizes.xs },
  badge: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  glyph: { fontSize: 18 },
  meta: { flex: 1, gap: 2, paddingTop: 2 },
  rowTitle: { fontSize: Typography.sizes.label, fontWeight: Typography.weights.semibold },
  rowSub: { fontSize: Typography.sizes.caption },
  quiet: { fontSize: Typography.sizes.caption, textAlign: "center", marginTop: 12 },
  close: { alignSelf: "center", paddingVertical: 14, paddingHorizontal: 24, marginTop: 6 },
  closeText: { fontSize: Typography.sizes.sm, fontWeight: Typography.weights.semibold },
});
