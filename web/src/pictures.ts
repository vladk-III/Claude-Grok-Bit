// Pictures added to messages: made smaller, and kept in this browser only.
import { createStore, delMany, get, keys, set } from "idb-keyval";
import type { PictureStore } from "@crewbit/shared/react";

const store = createStore("crewbit-pictures", "pictures");

export const pictures: PictureStore = {
  put: (id, data) => set(id, data, store),
  get: async (id) => (await get<string>(id, store)) ?? null,
  uri: async (id) => {
    const data = await get<string>(id, store);
    return data ? `data:image/jpeg;base64,${data}` : null;
  },
  remove: (ids) => delMany(ids, store),
  ids: () => keys<string>(store),
};

/** Longest side in pixels: enough to read a page of text, small enough to send quickly. */
const MAX_SIDE = 1280;

/** A picture file as a JPEG no larger than needed. Drawing it again also drops where it was taken. */
export async function shrinkPicture(file: Blob): Promise<{ data: string; width: number; height: number }> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("This picture can't be opened here. Save it as a JPEG or PNG and try again.");
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const g = canvas.getContext("2d")!;
  // See-through parts would turn black in a JPEG.
  g.fillStyle = "#fff";
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.imageSmoothingQuality = "high";
  g.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const data = canvas.toDataURL("image/jpeg", 0.82).split(",")[1];
  return { data, width: canvas.width, height: canvas.height };
}
