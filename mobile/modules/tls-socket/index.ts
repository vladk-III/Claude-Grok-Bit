import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo";
import type { MailConnect } from "@crewbit/shared";

interface TlsSocketNative {
  connect(host: string, port: number): Promise<number>;
  write(id: number, base64: string): Promise<void>;
  read(id: number): Promise<string | null>;
  close(id: number): Promise<void>;
}

// Present only in the Android app build (not in Expo Go, iOS or the web).
const native = Platform.OS === "android" ? requireOptionalNativeModule<TlsSocketNative>("TlsSocket") : null;

/** Opens connections to mail servers; undefined where the device can't. */
export const mailConnect: MailConnect | undefined = native
  ? async (host, port) => {
      const id = await native.connect(host, port);
      return {
        write: (bytes) => native.write(id, btoa(bytes)),
        read: async () => {
          const base64 = await native.read(id);
          return base64 === null ? null : atob(base64);
        },
        close: () => void native.close(id).catch(() => {}),
      };
    }
  : undefined;
