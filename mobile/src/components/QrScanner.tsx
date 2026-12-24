// Full-screen camera that reads a Crewbit pairing QR code.
import { CameraView, useCameraPermissions } from "expo-camera";
import { useRef } from "react";
import { Modal, Pressable, Text, View } from "react-native";
import { decodeAnyPairing, type AnyPairing } from "@crewbit/shared";
import { Button } from "../ui";

export function QrScanner({ visible, onClose, onPaired }: { visible: boolean; onClose: () => void; onPaired: (p: AnyPairing) => void }) {
  const [permission, requestPermission] = useCameraPermissions();
  const done = useRef(false);
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} onShow={() => (done.current = false)}>
      <View style={{ flex: 1, backgroundColor: "#000" }}>
        {permission?.granted ? (
          <CameraView
            style={{ flex: 1 }}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
            onBarcodeScanned={({ data }) => {
              const info = decodeAnyPairing(data);
              if (!info || done.current) return;
              done.current = true;
              onPaired(info);
            }}
          />
        ) : (
          <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 16 }}>
            <Text style={{ color: "#fff", textAlign: "center", fontSize: 16 }}>
              Crewbit needs the camera to scan the code shown on the main phone. Nothing is recorded.
            </Text>
            <Button title="Allow camera" kind="primary" onPress={() => void requestPermission()} />
          </View>
        )}
        <View style={{ position: "absolute", left: 0, right: 0, bottom: 40, alignItems: "center", gap: 12 }}>
          <Text style={{ color: "#fff", backgroundColor: "#0008", paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8 }}>
            Point at the QR code on the main phone
          </Text>
          <Pressable onPress={onClose} style={{ backgroundColor: "#fff", paddingHorizontal: 24, paddingVertical: 10, borderRadius: 999 }}>
            <Text style={{ fontWeight: "600" }}>Cancel</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}
