// Pictures added to messages: taken or picked, made smaller, and kept on this phone only.
import * as FS from "expo-file-system/legacy";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as Picker from "expo-image-picker";
import type { PictureStore } from "@crewbit/shared/react";

const dir = `${FS.documentDirectory}pictures/`;
const fileOf = (id: string) => `${dir}${id}.jpg`;
const base64 = { encoding: FS.EncodingType.Base64 };

export const pictures: PictureStore = {
  async put(id, data) {
    await FS.makeDirectoryAsync(dir, { intermediates: true }).catch(() => {});
    await FS.writeAsStringAsync(fileOf(id), data, base64);
  },
  async get(id) {
    return (await FS.getInfoAsync(fileOf(id))).exists ? FS.readAsStringAsync(fileOf(id), base64) : null;
  },
  async uri(id) {
    return (await FS.getInfoAsync(fileOf(id))).exists ? fileOf(id) : null;
  },
  async remove(ids) {
    for (const id of ids) await FS.deleteAsync(fileOf(id), { idempotent: true });
  },
  async ids() {
    const names = await FS.readDirectoryAsync(dir).catch(() => [] as string[]);
    return names.map((n) => n.replace(/\.jpg$/, ""));
  },
};

/** Longest side in pixels: enough to read a page of text, small enough to send quickly. */
const MAX_SIDE = 1280;
export interface NewPicture {
  data: string;
  width: number;
  height: number;
}

async function shrink(asset: Picker.ImagePickerAsset): Promise<NewPicture> {
  const context = ImageManipulator.manipulate(asset.uri);
  if (Math.max(asset.width, asset.height) > MAX_SIDE) context.resize(asset.width > asset.height ? { width: MAX_SIDE } : { height: MAX_SIDE });
  const image = await context.renderAsync();
  // Saved anew, which also drops where it was taken.
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.82, base64: true });
  for (const copy of [saved.uri, asset.uri]) if (copy.startsWith(FS.cacheDirectory!)) await FS.deleteAsync(copy, { idempotent: true }).catch(() => {});
  return { data: saved.base64!, width: saved.width, height: saved.height };
}
const shrinkAll = async (result: Picker.ImagePickerResult) => {
  const out: NewPicture[] = [];
  for (const asset of result.assets ?? []) out.push(await shrink(asset));
  return out;
};

/** Pictures from the camera or the phone's gallery, `room` at most. Empty when the user goes back. */
export async function newPictures(from: "camera" | "gallery", room: number): Promise<NewPicture[]> {
  if (from === "gallery") {
    return shrinkAll(await Picker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsMultipleSelection: room > 1, selectionLimit: room, quality: 1 }));
  }
  const allowed = await Picker.requestCameraPermissionsAsync();
  if (!allowed.granted) throw new Error("Thingkin may not use the camera. Allow it in your phone's settings, under Apps → Thingkin.");
  return shrinkAll(await Picker.launchCameraAsync({ mediaTypes: ["images"], quality: 1 }));
}

/** A picture taken while Android had closed this app to make room for the camera. */
export async function pendingPictures(): Promise<NewPicture[]> {
  try {
    const result = await Picker.getPendingResultAsync();
    return result && "assets" in result ? await shrinkAll(result) : [];
  } catch {
    return [];
  }
}
