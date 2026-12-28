import { requireOptionalNativeModule } from "expo";

interface ReadPictureNative {
  /** The text in a picture, from top to bottom. Read on the phone itself. */
  read(uri: string): Promise<string>;
}

// The installed Android and iPhone apps; null in Expo Go and on the web.
export const readPicture = requireOptionalNativeModule<ReadPictureNative>("ReadPicture");
