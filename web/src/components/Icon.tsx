import { useLook } from "../look";
import { AGENT_EMOJIS, character, glyphName, glyphPath, ICONS, splitGlyph, type IconName, type Mood } from "@crewbit/shared";

export function Icon({ name, size = 20, fill }: { name: IconName; size?: number; fill?: boolean }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill={fill ? "currentColor" : "none"} stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={ICONS[name]} />
    </svg>
  );
}

/** The line icon for an emoji from the data. An emoji without one shows as it is. Sized by the text around it. */
export function Glyph({ icon }: { icon: string }) {
  const path = glyphPath(icon);
  if (!path) return <span aria-hidden>{icon}</span>;
  return (
    <svg className="glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={path} />
    </svg>
  );
}

export function Character({ emoji, color, mood }: { emoji: string; color: string; mood?: Mood }) {
  return (
    <svg className={`character mood-${mood ?? "busy"}`} viewBox="0 0 48 48" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {character(emoji, color, mood).map((s, i) => (
        <path key={i} className={s.eye ? "eye" : s.light ? "light" : undefined} d={s.d} fill={s.fill} stroke={s.stroke} strokeWidth={s.width} />
      ))}
    </svg>
  );
}

/** An agent's little character, in looks that have them; its line icon in the others. */
export function AgentIcon({ emoji, color, mood }: { emoji: string; color: string; mood?: Mood }) {
  return useLook().characters ? <Character emoji={emoji} color={color} mood={mood} /> : <Glyph icon={emoji} />;
}

/** A label like "📁 Files", with its emoji drawn as a line icon. */
export function Label({ text }: { text: string }) {
  const { icon, text: rest } = splitGlyph(text);
  return icon ? (
    <>
      <Glyph icon={icon} /> {rest}
    </>
  ) : (
    <>{text}</>
  );
}

/** An agent's colour, softened behind its icon. */
export const tint = (color: string) => ({ background: `color-mix(in srgb, ${color} 22%, var(--panel))` });

/** Choose an agent's icon. One it already has stays available, also when it isn't in the list. */
export function IconPicker({ value, color, onChange }: { value: string; color: string; onChange: (icon: string) => void }) {
  return (
    <div className="field">
      Icon
      <div className="swatches">
        {(AGENT_EMOJIS.includes(value) ? AGENT_EMOJIS : [value, ...AGENT_EMOJIS]).map((e) => (
          <button type="button" key={e} className={`swatch emoji ${value === e ? "selected" : ""}`} onClick={() => onChange(e)} aria-label={`Icon ${glyphName(e)}`} aria-pressed={value === e}>
            <AgentIcon emoji={e} color={color} />
          </button>
        ))}
      </div>
    </div>
  );
}
