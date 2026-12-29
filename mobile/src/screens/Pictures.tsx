import { useEffect, useState } from "react";
import { Image, Modal, Pressable, View } from "react-native";
import { Text } from "../text";
import { contextText, type ContextUse, type Picture } from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import { Icon, Press, useTheme } from "../ui";

/** A picture kept on this phone, or a note that it is on another device. */
export function PictureView({ app, picture, height, onRemove }: { app: CrewbitState; picture: Picture; height: number; onRemove?: () => void }) {
  const t = useTheme();
  const [uri, setUri] = useState<string | null | undefined>();
  const [big, setBig] = useState(false);
  useEffect(() => {
    let gone = false;
    void app.pictureUri(picture.id).then((u) => !gone && setUri(u));
    return () => {
      gone = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picture.id]);
  if (uri === null) {
    return (
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingVertical: 10, borderRadius: t.r, borderWidth: 1, borderStyle: "dashed", borderColor: t.border }}>
        <Icon name="picture" color={t.muted} size={18} />
        <Text style={{ color: t.muted, fontSize: 13 }}>Picture on another device</Text>
      </View>
    );
  }
  const width = Math.min(height * 1.6, Math.max(height * 0.6, (height * picture.width) / picture.height));
  return (
    <View>
      <Pressable onPress={() => setBig(true)} accessibilityRole="imagebutton" accessibilityLabel="Show the picture larger">
        <Image source={uri ? { uri } : undefined} style={{ width, height, borderRadius: t.r, backgroundColor: t.panel2 }} resizeMode="cover" />
      </Pressable>
      {onRemove && (
        <Pressable
          onPress={onRemove}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Remove the picture"
          style={{ position: "absolute", top: -6, right: -6, width: 24, height: 24, borderRadius: t.r, alignItems: "center", justifyContent: "center", backgroundColor: t.panel, borderWidth: 1, borderColor: t.border }}
        >
          <Icon name="close" color={t.text} size={14} />
        </Pressable>
      )}
      <Modal visible={big} transparent animationType="fade" onRequestClose={() => setBig(false)}>
        <Pressable onPress={() => setBig(false)} accessibilityLabel="Close the picture" style={{ flex: 1, padding: 12, backgroundColor: "rgba(0,0,0,0.9)" }}>
          {uri ? <Image source={{ uri }} style={{ flex: 1 }} resizeMode="contain" /> : null}
        </Pressable>
      </Modal>
    </View>
  );
}

/** How much more the chat can hold before its agents start to forget. */
export function ContextBar({ use }: { use: ContextUse }) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const { percent, label, detail, low } = contextText(use);
  const color = low ? t.warn : t.muted;
  return (
    <View style={{ paddingHorizontal: 18 }}>
      <Press onPress={() => setOpen(!open)} style={{ flexDirection: "row", alignItems: "center", alignSelf: "flex-end", gap: 8, paddingVertical: 5 }}>
        <View style={{ width: 72, height: 4, borderRadius: 2, backgroundColor: t.border, overflow: "hidden" }}>
          <View style={{ width: `${percent}%`, height: 4, borderRadius: 2, backgroundColor: color }} />
        </View>
        <Text style={{ color, fontSize: 12, fontVariant: ["tabular-nums"] }}>{label}</Text>
      </Press>
      {open && <Text style={{ color: t.muted, fontSize: 13, lineHeight: 18, paddingBottom: 6 }}>{detail}</Text>}
    </View>
  );
}
