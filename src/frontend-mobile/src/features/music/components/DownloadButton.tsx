// Offline copies of a track, in two sizes:
// - DownloadIconButton: a small circle in track rows that fills up as the MP3 arrives, then turns solid with a tick.
// - DownloadActionButton: a pill under the big player that fills left to right, then reads "On this phone · 4.2 MB".
// Tapping a kept track opens a sheet to copy the MP3 out of the app or remove it.
// Hidden when the track's licence does not allow downloads.
import React, { useState } from "react";
import { Modal, Platform, Pressable, StyleSheet, TouchableOpacity, View, type StyleProp, type ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText as Text } from "@/components/ui/AppText";
import { Button } from "@/components/ui/Button";
import { BreaklyThemeId, FontFamilies, getThemeColors, ThemeMode, Typography } from "@/constants/theme";
import { useDownloadsStore } from "../downloads";
import type { Track } from "../types";

type Theme = ThemeMode | BreaklyThemeId;

function useTrackDownload(track: Track) {
  const item = useDownloadsStore((s) => s.items[track.id]);
  const status = useDownloadsStore((s) => s.status[track.id]);
  const progress = useDownloadsStore((s) => s.progress[track.id]);
  const [sheetOpen, setSheetOpen] = useState(false);
  return {
    allowed: !!track.downloadUrl,
    item,
    downloading: status === "downloading",
    failed: status === "error",
    progress,
    sheetOpen,
    closeSheet: () => setSheetOpen(false),
    onPress: () => (item ? setSheetOpen(true) : void useDownloadsStore.getState().download(track)),
  };
}

function formatSize(bytes: number): string {
  if (!bytes) return "";
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** Arrow dropping into a tray, drawn with views so it takes the theme colour. */
function TrayIcon({ color }: { color: string }) {
  return (
    <View style={icon.tray}>
      <View style={[icon.stem, { backgroundColor: color }]} />
      <View style={[icon.head, { borderTopColor: color }]} />
      <View style={[icon.base, { borderColor: color }]} />
    </View>
  );
}

function Tick({ color }: { color: string }) {
  return <View style={[icon.tick, { borderColor: color }]} />;
}

/** Compact control for track rows. */
export function DownloadIconButton({ track, theme = "dark", style }: { track: Track; theme?: Theme; style?: StyleProp<ViewStyle> }) {
  const palette = getThemeColors(theme);
  const d = useTrackDownload(track);
  if (!d.allowed) return null;

  const label = d.item ? "On this phone, more options"
    : d.downloading ? `Downloading${d.progress != null ? ` ${Math.round(d.progress * 100)}%` : ""}`
    : d.failed ? "Download failed, try again" : "Keep offline";

  let face: React.ReactNode;
  if (d.item) {
    face = <View style={[row.dot, { backgroundColor: palette.accent }]}><Tick color={palette.onAccent} /></View>;
  } else if (d.downloading) {
    // The circle fills from the bottom, like a cup, as the bytes arrive.
    const fill = Math.max(0.12, d.progress ?? 0.12);
    face = (
      <View style={[row.dot, row.cup, { borderColor: palette.accent }]}>
        <View style={[row.water, { height: `${fill * 100}%`, backgroundColor: palette.accent }]} />
      </View>
    );
  } else {
    face = (
      <View style={row.dot}>
        <TrayIcon color={d.failed ? palette.danger : palette.textSecondary} />
        {d.failed ? <View style={[row.flag, { backgroundColor: palette.danger, borderColor: palette.background }]} /> : null}
      </View>
    );
  }

  return (
    <>
      <TouchableOpacity onPress={d.onPress} disabled={d.downloading} accessibilityRole="button" accessibilityLabel={label}
        hitSlop={6} activeOpacity={0.7} style={[row.hit, style]}>
        {face}
      </TouchableOpacity>
      {d.item ? <OfflineSheet track={track} theme={theme} open={d.sheetOpen} onClose={d.closeSheet} /> : null}
    </>
  );
}

/** Pill under the expanded player. */
export function DownloadActionButton({ track, theme = "dark" }: { track: Track; theme?: Theme }) {
  const palette = getThemeColors(theme);
  const d = useTrackDownload(track);
  if (!d.allowed) return <View />;

  const pct = d.progress != null ? Math.round(d.progress * 100) : null;
  const tone = d.failed ? palette.danger : d.downloading ? palette.accent : palette.line;

  return (
    <>
      <TouchableOpacity onPress={d.onPress} disabled={d.downloading} activeOpacity={0.75} accessibilityRole="button"
        accessibilityLabel={d.item ? "On this phone, more options" : d.downloading ? "Downloading" : "Keep offline"}
        style={[pill.box, d.item ? { backgroundColor: palette.surface2, borderColor: palette.surface2 } : { borderColor: tone }]}>
        {d.downloading ? (
          <View style={[pill.fill, { width: `${pct ?? 8}%`, backgroundColor: palette.accent }]} />
        ) : null}
        {d.item ? <Tick color={palette.accent} /> : d.downloading ? null : <TrayIcon color={d.failed ? palette.danger : palette.text} />}
        <Text style={[pill.label, { color: d.failed ? palette.danger : palette.text }]} numberOfLines={1}>
          {d.item ? "On this phone"
            : d.downloading ? (pct != null ? `Saving ${pct}%` : "Saving…")
            : d.failed ? "Didn't save, try again" : "Keep offline"}
        </Text>
        {d.item && formatSize(d.item.sizeBytes) ? (
          <Text style={[pill.meta, { color: palette.textSecondary }]}>{formatSize(d.item.sizeBytes)}</Text>
        ) : null}
      </TouchableOpacity>
      {d.item ? <OfflineSheet track={track} theme={theme} open={d.sheetOpen} onClose={d.closeSheet} /> : null}
    </>
  );
}

/** Bottom sheet for a kept track: copy the MP3 out of the app, or remove it. */
function OfflineSheet({ track, theme, open, onClose }: { track: Track; theme: Theme; open: boolean; onClose: () => void }) {
  const palette = getThemeColors(theme);
  const insets = useSafeAreaInsets();
  const item = useDownloadsStore((s) => s.items[track.id]);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const close = () => { setNote(null); onClose(); };

  const exportCopy = async () => {
    setBusy(true);
    try {
      const r = await useDownloadsStore.getState().saveToDevice(track.id);
      if (r === "saved") setNote({ text: "Copied. Other apps can play it from that folder now." });
    } catch {
      setNote({ text: "That folder didn't take it. Try Music or Download.", bad: true });
    } finally {
      setBusy(false);
    }
  };

  const remove = () => {
    void useDownloadsStore.getState().remove(track.id);
    close();
  };

  const saved = item ? new Date(item.downloadedAt).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "";
  const size = item ? formatSize(item.sizeBytes) : "";

  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={close} statusBarTranslucent>
      <Pressable style={sheet.backdrop} onPress={close} accessibilityLabel="Close" />
      <View style={[sheet.card, { backgroundColor: palette.surface, paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
        <View style={[sheet.handle, { backgroundColor: palette.line }]} />

        <Text style={[sheet.kicker, { color: palette.accent }]}>ON THIS PHONE</Text>
        <Text style={[sheet.title, { color: palette.text }]} numberOfLines={2}>{track.title}</Text>
        <Text style={[sheet.sub, { color: palette.textSecondary }]} numberOfLines={1}>
          {[track.artist, size, saved && `saved ${saved}`].filter(Boolean).join("  ·  ")}
        </Text>

        <Text style={[sheet.body, { color: palette.textSecondary }]}>
          It plays here without internet. The file lives inside Breakly, so other apps can’t see it until you copy it out.
        </Text>

        <Button
          label={Platform.OS === "ios" ? "Save to Files" : "Copy to a folder"}
          variant="primary"
          size="md"
          theme={theme}
          fullWidth
          loading={busy}
          onPress={() => void exportCopy()}
        />
        {note ? (
          <Text style={[sheet.note, { color: note.bad ? palette.danger : palette.accent }]}>{note.text}</Text>
        ) : Platform.OS === "android" ? (
          <Text style={[sheet.note, { color: palette.textSecondary }]}>Pick Music or Download.</Text>
        ) : null}

        <TouchableOpacity onPress={remove} style={sheet.remove} accessibilityRole="button">
          <Text style={[sheet.removeText, { color: palette.danger }]}>Remove from Breakly</Text>
        </TouchableOpacity>
      </View>
    </Modal>
  );
}

const icon = StyleSheet.create({
  tray: { width: 14, height: 15 },
  stem: { position: "absolute", left: 6.2, top: 0, width: 1.6, height: 7.5, borderRadius: 1 },
  head: {
    position: "absolute", left: 3, top: 6, width: 0, height: 0,
    borderLeftWidth: 4, borderRightWidth: 4, borderTopWidth: 4.5,
    borderLeftColor: "transparent", borderRightColor: "transparent",
  },
  base: {
    position: "absolute", left: 0, bottom: 0, width: 14, height: 5,
    borderWidth: 1.6, borderTopWidth: 0, borderBottomLeftRadius: 2.5, borderBottomRightRadius: 2.5,
  },
  tick: {
    width: 10, height: 5.5, marginTop: -2,
    borderLeftWidth: 2, borderBottomWidth: 2, transform: [{ rotate: "-45deg" }],
  },
});

const row = StyleSheet.create({
  hit: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  dot: { width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  cup: { borderWidth: 1.5, overflow: "hidden", justifyContent: "flex-end" },
  water: { width: "100%", opacity: 0.85 },
  flag: { position: "absolute", right: 1, top: 2, width: 8, height: 8, borderRadius: 4, borderWidth: 1.5 },
});

const pill = StyleSheet.create({
  box: {
    height: 36, borderRadius: 18, borderWidth: 1.5, paddingHorizontal: 14,
    flexDirection: "row", alignItems: "center", gap: 8, overflow: "hidden",
  },
  fill: { position: "absolute", left: 0, top: 0, bottom: 0, opacity: 0.22 },
  label: { fontSize: Typography.sizes.sm, fontWeight: Typography.weights.semibold },
  meta: { fontSize: Typography.sizes.caption },
});

const sheet = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(10, 10, 20, 0.45)" },
  card: { borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 24, paddingTop: 10 },
  handle: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, marginBottom: 18 },
  kicker: { fontSize: Typography.sizes.xs, fontWeight: Typography.weights.semibold, letterSpacing: 1.2, marginBottom: 6 },
  title: { fontFamily: FontFamilies.display, fontSize: Typography.sizes.xl, lineHeight: 34 },
  sub: { fontSize: Typography.sizes.caption, marginTop: 4 },
  body: { fontSize: Typography.sizes.sm, lineHeight: 21, marginTop: 16, marginBottom: 20 },
  note: { fontSize: Typography.sizes.caption, textAlign: "center", marginTop: 10 },
  remove: { alignSelf: "center", paddingVertical: 14, marginTop: 8 },
  removeText: { fontSize: Typography.sizes.sm, fontWeight: Typography.weights.semibold },
});
