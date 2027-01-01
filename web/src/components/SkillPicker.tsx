// The skills of one Thing, in its editor and in the wizard: its spots, and what it can learn.
import { canLearn, hasSkill, isStepwise, KINDS, kindOf, SCOUT_HINT, SCOUT_LABEL, skillList, skillsOf, spotsOf, withSkill, worksOn, type Agent, type Kind, type Provider } from "@crewbit/shared";
import { useShelf } from "@crewbit/shared/react";
import { skills } from "../connectors/host";
import { Glyph, Label } from "./Icon";

export function SkillPicker({ agent: a, provider, onChange }: { agent: Agent; provider: Provider | undefined; onChange: (a: Agent) => void }) {
  const all = skillList(useShelf(skills));
  const kind = kindOf(a);
  const mine = skillsOf(a, all);
  const spots = spotsOf(provider);
  const shown = all.filter((s) => hasSkill(a, s.id) || (worksOn(s, "web") && (kind === "helper" || !s.kinds.length || s.kinds.includes(kind))));
  return (
    <fieldset className="tools-box">
      <legend>
        Skills <span className="muted small">{mine.length} of {Math.max(spots, mine.length)}</span>
      </legend>
      <label className="field">
        Kind of Thing
        <select value={kind} onChange={(e) => onChange({ ...a, kind: e.target.value as Kind })}>
          {KINDS.map((k) => (
            <option key={k.id} value={k.id}>
              {k.name}: {k.about.toLowerCase()}
            </option>
          ))}
        </select>
      </label>
      {shown.map((s) => {
        const can = canLearn(a, s, all, provider);
        return (
          <label key={s.id} className="check">
            <input type="checkbox" checked={hasSkill(a, s.id)} disabled={!can.ok} onChange={(e) => onChange(withSkill(a, s, e.target.checked))} />
            <span>
              <Glyph icon={s.icon} /> {s.name} <span className="muted small">{can.ok ? (worksOn(s, "web") ? s.about : "Phone app only") : can.why}</span>
            </span>
          </label>
        );
      })}
      {(a.webSearch || a.connectors?.includes("research")) && (
        <label className="check">
          <input type="checkbox" checked={!!a.scout} onChange={(e) => onChange({ ...a, scout: e.target.checked })} />
          <span>
            <Label text={SCOUT_LABEL} /> <span className="muted small">{SCOUT_HINT}</span>
          </span>
        </label>
      )}
      <label className="check">
        <input type="checkbox" checked={a.friends !== false} onChange={(e) => onChange({ ...a, friends: e.target.checked ? undefined : false })} />
        <span>
          <Glyph icon="🤝" /> Asks a friend <span className="muted small">For a skill it doesn't have, it asks another Thing. That one sees only the question.</span>
        </span>
      </label>
      {mine.some((s) => s.personal) && !isStepwise(provider) && (
        <p className={`note ${provider?.baseUrl.includes("deepseek.com") ? "warn" : ""}`}>
          What it reads of yours is sent to <strong>{provider?.name ?? "this Thing's provider"}</strong>. Set these up under Settings → Connectors.
        </p>
      )}
    </fieldset>
  );
}
