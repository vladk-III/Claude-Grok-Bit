// QR code drawn with plain Views (no native or SVG dependency).
import qrcode from "qrcode-generator";
import { useMemo } from "react";
import { View } from "react-native";

export function QrCode({ value, size = 220 }: { value: string; size?: number }) {
  const rows = useMemo(() => {
    const qr = qrcode(0, "M");
    qr.addData(value);
    qr.make();
    const n = qr.getModuleCount();
    // Merge runs of dark modules into one View each, to keep the tree small.
    return Array.from({ length: n }, (_, r) => {
      const runs: { start: number; len: number }[] = [];
      for (let c = 0; c < n; c++) {
        if (!qr.isDark(r, c)) continue;
        const last = runs[runs.length - 1];
        if (last && last.start + last.len === c) last.len++;
        else runs.push({ start: c, len: 1 });
      }
      return { n, runs };
    });
  }, [value]);
  const n = rows.length;
  const quiet = 4; // the blank margin scanners need
  const cell = Math.floor(size / (n + quiet * 2)) || 1;
  const side = cell * (n + quiet * 2);
  return (
    <View accessibilityLabel="Pairing QR code" style={{ width: side, height: side, backgroundColor: "#fff", padding: cell * quiet, borderRadius: 8 }}>
      {rows.map((row, r) => (
        <View key={r} style={{ height: cell, width: cell * n }}>
          {row.runs.map((run) => (
            <View key={run.start} style={{ position: "absolute", left: run.start * cell, width: run.len * cell, height: cell, backgroundColor: "#000" }} />
          ))}
        </View>
      ))}
    </View>
  );
}
