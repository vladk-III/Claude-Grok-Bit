// Open models to download, with what each needs and how fast it should answer on this phone.
import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { COUNTRIES, countryOf, findModels, offer, paceLine, SMOOTH, VERSIONS, versionsOf, type Device, type ModelFilter, type Offer, type Version } from "@crewbit/shared";
import { Text } from "../text";
import { thisPhone } from "../local/speed";
import type { GgufChoice } from "../local/gguf";
import { Button, Chip, Input, useTheme } from "../ui";
import { Note } from "./cluster";

const gb = (bytes: number) => `${(bytes / 1e9).toFixed(1)} GB`;
export const choiceOf = (o: Offer): GgufChoice => ({ repo: o.model.repo, file: o.file, sizeBytes: o.sizeBytes });

/** This phone's memory and speed, once known. */
export function useThisPhone() {
  const [phone, setPhone] = useState<(Device & { measured: boolean }) | null>(null);
  useEffect(() => {
    void thisPhone().then(setPhone);
  }, []);
  return phone;
}

const TERMS = { own: "The maker's own terms", personal: "Personal use only" } as const;
const FIRST = 6;

export function ModelFinder({ have, busy, togetherMb, onGet }: {
  /** Files on this phone. */
  have: string[];
  busy: { file: string; progress: number } | null;
  /** Memory for models on this phone and its helpers, when there are any. */
  togetherMb?: number;
  onGet(choice: GgufChoice): void;
}) {
  const t = useTheme();
  const phone = useThisPhone();
  const [filter, setFilter] = useState<ModelFilter>({ fits: true });
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const list = useMemo(() => (phone ? findModels(filter, phone) : []), [filter, phone]);
  if (!phone) return null;
  const set = (change: ModelFilter) => {
    setFilter((f) => ({ ...f, ...change }));
    setAll(false);
  };
  const strip = (items: { label: string; on: boolean; tap(): void }[]) => (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8 }}>
      {items.map((x) => (
        <Chip key={x.label} label={x.label} selected={x.on} onPress={x.tap} />
      ))}
    </ScrollView>
  );
  const fitLine = (o: Offer) =>
    o.fits ? `Needs ${o.ramGb} GB RAM · ${paceLine(o)}` : togetherMb && togetherMb >= o.needMb ? "Too big for this phone, but fits your devices together" : `Needs ${o.ramGb} GB RAM, too big for this phone`;
  const getButton = (o: Offer) => {
    const got = have.includes(o.file);
    const now = busy?.file === o.file;
    return <Button title={got ? "Downloaded" : now ? `${Math.round(busy.progress * 100)}%` : "Download"} disabled={got || !!busy} onPress={() => onGet(choiceOf(o))} />;
  };

  return (
    <>
      <Input value={filter.text ?? ""} onChangeText={(text) => set({ text })} placeholder="Model or maker" autoCapitalize="none" accessibilityLabel="Find a model" />
      {strip([
        { label: "Runs on this phone", on: !!filter.fits, tap: () => set({ fits: !filter.fits, smooth: false }) },
        { label: "Smooth", on: !!filter.smooth, tap: () => set({ smooth: !filter.smooth }) },
        ...(["Q3_K_M", "Q4_0", "Q4_K_M", "Q6_K", "Q8_0"] as Version[]).map((v) => ({ label: v, on: filter.version === v, tap: () => set({ version: filter.version === v ? undefined : v }) })),
      ])}
      {strip(COUNTRIES.map((c) => ({ label: c, on: filter.country === c, tap: () => set({ country: filter.country === c ? undefined : c }) })))}
      <Note>
        Smooth is {SMOOTH} tokens a second or more, a little faster than people read. Speeds are {phone.measured ? "worked out from replies on this phone" : "a guess until this phone has given its first reply"}.
      </Note>
      {list.slice(0, all ? undefined : FIRST).map((o) => (
        <View key={o.model.id} style={{ gap: 6, paddingVertical: 10, borderTopWidth: 1, borderColor: t.border }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Pressable style={{ flex: 1, gap: 2 }} onPress={() => setOpen(open === o.model.id ? null : o.model.id)} accessibilityRole="button" accessibilityLabel={`${o.model.name}, versions`} accessibilityState={{ expanded: open === o.model.id }}>
              <Text style={{ color: t.text, fontWeight: "600" }}>{o.model.name}</Text>
              <Note>{`${o.model.maker}, ${countryOf(o.model)} · ${gb(o.sizeBytes)}`}</Note>
              <Note color={!o.fits ? t.warn : o.pace === "smooth" ? t.ok : undefined}>{fitLine(o)}</Note>
              {o.model.note || o.model.terms || o.model.thinks ? (
                <Note>{[o.model.note, o.model.thinks && "Thinks before it answers", o.model.terms && TERMS[o.model.terms]].filter(Boolean).join(" · ")}</Note>
              ) : null}
            </Pressable>
            {getButton(o)}
          </View>
          {open === o.model.id &&
            versionsOf(o.model).map((v) => {
              const x = offer(o.model, v, phone);
              return (
                <View key={v} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingLeft: 12 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: t.text }}>{`${v} · ${gb(x.sizeBytes)}`}</Text>
                    <Note>{VERSIONS[v]}</Note>
                    <Note color={x.fits ? undefined : t.warn}>{fitLine(x)}</Note>
                  </View>
                  {getButton(x)}
                </View>
              );
            })}
        </View>
      ))}
      {!list.length && <Note>No model matches. Take off a filter.</Note>}
      {list.length > FIRST && !all && <Button title={`Show all ${list.length}`} onPress={() => setAll(true)} />}
    </>
  );
}
