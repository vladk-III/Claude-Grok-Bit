import { ICONS, type IconName } from "@crewbit/shared";

export function Icon({ name, size = 20, fill }: { name: IconName; size?: number; fill?: boolean }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill={fill ? "currentColor" : "none"} stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={ICONS[name]} />
    </svg>
  );
}

/** An agent's colour, softened behind its emoji. */
export const tint = (color: string) => ({ background: `color-mix(in srgb, ${color} 22%, var(--panel))` });
