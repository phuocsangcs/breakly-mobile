// "On this phone": the tracks kept offline, shown as their own card above the genre chips instead of as a genre.
// Shows up to three covers stacked like records, the count and size; tapping lists them (like a genre, nothing plays yet).
import React from "react";
import { Image, StyleSheet, TouchableOpacity, View } from "react-native";
import { AppText as Text } from "@/components/ui/AppText";
import { BreaklyThemeId, getThemeColors, ThemeMode, Typography } from "@/constants/theme";
import { useOfflineShelf } from "../hooks";

function formatSize(bytes: number): string {
  if (!bytes) return "";
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function OfflineShelf({ active, onPress, theme = "dark" }: {
  active: boolean; onPress: () => void; theme?: ThemeMode | BreaklyThemeId;
}) {
  const palette = getThemeColors(theme);
  const { tracks, totalBytes } = useOfflineShelf();
  if (tracks.length === 0) return null;

  const covers = tracks.slice(0, 3);
  const meta = [`${tracks.length} ${tracks.length === 1 ? "track" : "tracks"}`, formatSize(totalBytes), "no internet needed"]
    .filter(Boolean).join(" · ");

  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={`On this phone, ${meta}`}
      style={[styles.card, { backgroundColor: palette.surface, borderColor: active ? palette.accent : palette.line }]}
    >
      <View style={[styles.stack, { width: 44 + (covers.length - 1) * 14 }]}>
        {covers.map((t, i) => (
          <View
            key={t.id}
            style={[styles.cover, { left: i * 14, zIndex: covers.length - i, borderColor: palette.surface, backgroundColor: palette.artworkBg }]}
          >
            {t.artworkUrl ? <Image source={{ uri: t.artworkUrl }} style={styles.coverImg} /> : null}
          </View>
        ))}
      </View>

      <View style={styles.text}>
        <Text style={[styles.title, { color: palette.text }]}>On this phone</Text>
        <Text style={[styles.meta, { color: palette.textSecondary }]} numberOfLines={1}>{meta}</Text>
      </View>

      <View style={[styles.chevron, { borderColor: active ? palette.accent : palette.textSecondary }]} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 24,
    marginTop: 18,
    paddingVertical: 12,
    paddingLeft: 12,
    paddingRight: 14,
    borderRadius: 18,
    borderWidth: 1.5,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  stack: { height: 44 },
  cover: { position: "absolute", top: 0, width: 44, height: 44, borderRadius: 11, borderWidth: 2, overflow: "hidden" },
  coverImg: { width: "100%", height: "100%" },
  text: { flex: 1, gap: 2 },
  title: { fontSize: Typography.sizes.label, fontWeight: Typography.weights.semibold },
  meta: { fontSize: Typography.sizes.caption },
  chevron: { width: 9, height: 9, marginRight: 6, borderTopWidth: 2, borderRightWidth: 2, transform: [{ rotate: "45deg" }] },
});
