// Text and text boxes in the typeface of the chosen look. Use these, not React Native's own.
import type { Ref } from "react";
import { Text as Plain, TextInput as PlainInput, type TextInputProps, type TextProps } from "react-native";
import { useLook } from "./look";

/** The bundled typefaces, by the names they get in app.json. */
export const FACE = { hanken: "Hanken Grotesk" };

export function Text({ style, ...rest }: TextProps & { ref?: Ref<Plain> }) {
  const { font } = useLook();
  return <Plain style={font ? [{ fontFamily: FACE[font] }, style] : style} {...rest} />;
}
export function TextInput({ style, ...rest }: TextInputProps & { ref?: Ref<PlainInput> }) {
  const { font } = useLook();
  return <PlainInput style={font ? [{ fontFamily: FACE[font] }, style] : style} {...rest} />;
}
