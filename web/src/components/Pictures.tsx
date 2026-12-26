import { useEffect, useState } from "react";
import type { Picture } from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import { Icon } from "./Icon";

/** A picture kept on this device, or a note that it is on another one. */
export function PictureView({ app, picture, onRemove }: { app: CrewbitState; picture: Picture; onRemove?: () => void }) {
  const [uri, setUri] = useState<string | null | undefined>();
  const [big, setBig] = useState(false);
  const { pictureUri } = app;
  useEffect(() => {
    let gone = false;
    void pictureUri(picture.id).then((u) => !gone && setUri(u));
    return () => {
      gone = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picture.id]);
  useEffect(() => {
    if (!big) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setBig(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [big]);
  if (uri === null) {
    return (
      <span className="picture missing">
        <Icon name="picture" size={18} /> Picture on another device
      </span>
    );
  }
  return (
    <span className="picture">
      <button type="button" aria-label="Show the picture larger" onClick={() => setBig(true)}>
        <img src={uri} alt="" style={{ aspectRatio: `${picture.width} / ${picture.height}` }} />
      </button>
      {onRemove && (
        <button type="button" className="remove" aria-label="Remove the picture" onClick={onRemove}>
          <Icon name="close" size={14} />
        </button>
      )}
      {big && (
        <button type="button" className="picture-big" aria-label="Close the picture" autoFocus onClick={() => setBig(false)}>
          <img src={uri} alt="" />
        </button>
      )}
    </span>
  );
}
