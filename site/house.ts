// The picture on the front page: the crew at work inside the house, the person out on a bike.
type Pal = (emoji: string, color: string) => string;

export function house(pal: Pal): string {
  const at = (x: number, y: number, size: number, emoji: string, color: string) =>
    pal(emoji, color).replace("<svg ", `<svg x="${x}" y="${y}" width="${size}" height="${size}" `);
  const room = (x: number, y: number, w: number, h: number, wall: string) => `<path d="M${x} ${y}h${w}v${h}h${-w}Z" fill="${wall}"/><path d="M${x} ${y + h - 12}h${w}v12h${-w}Z" class="floor"/>`;
  return `<svg class="house" viewBox="0 0 1200 560" role="img" aria-label="A house in cross-section. In its rooms little tools with faces, arms and legs plan a week, cook, read and check the bills. Outside, someone rides a bike over the hills.">
<path class="hill3" d="M560 430Q720 260 900 320T1200 300V560H560Z"/>
<path class="hill2" d="M480 470Q700 330 900 420T1200 360V560H480Z"/>
<circle class="sun" cx="1010" cy="120" r="54"/>
<path class="hill1" d="M0 500H640Q820 500 940 455T1200 440V560H0Z"/>
<path class="path" d="M612 508Q800 508 930 468T1200 452" fill="none"/>
<g class="tree"><path d="M770 470v-70" class="trunk"/><circle cx="770" cy="372" r="42"/><circle cx="742" cy="392" r="28"/><circle cx="800" cy="394" r="26"/></g>
<g class="tree"><path d="M1130 446v-46" class="trunk"/><circle cx="1130" cy="380" r="30"/><circle cx="1152" cy="394" r="19"/></g>
<path class="wall" d="M70 206 340 60l270 146v300H70Z"/>
<path class="roof" d="M34 216 340 48l306 168" fill="none"/>
<path class="roof" d="M486 118V70" fill="none"/>
${room(90, 216, 240, 134, "var(--room1)")}${room(350, 216, 240, 134, "var(--room2)")}${room(90, 364, 240, 134, "var(--room3)")}${room(350, 364, 240, 134, "var(--room4)")}
<path d="M250 196 340 116l90 80Z" fill="var(--room5)"/>
${at(304, 130, 70, "🔭", "#8b5cf6")}
<g><path d="M108 234h84v66h-84Z" fill="#fff" class="line"/><path d="M108 250h84" class="line"/><path d="M122 266h12M144 266h12M166 266h12M122 284h12M144 284h12" class="line"/><path d="M164 280l6 6 10-12" stroke="#e2485f" stroke-width="4" fill="none"/></g>
${at(212, 244, 96, "✍️", "#38bdf8")}
<g><path d="M480 236h92M480 280h92" class="line"/><path d="M488 236v-0M490 276v-34h10v34ZM503 276v-28h9v28ZM516 276v-36h11v36ZM534 276l-4-32 9-1 4 33Z" fill="#e2485f"/><path d="M548 276v-30h12v30Z" fill="#2f5fb3"/><path d="M492 320v-34h22v34ZM520 320v-28h12v28Z" fill="#6fbf62"/></g>
${at(366, 244, 96, "📚", "#f97316")}
<g><path d="M108 432h108v54h-108Z" class="steel"/><circle cx="126" cy="446" r="4" fill="#fff"/><circle cx="142" cy="446" r="4" fill="#fff"/><path d="M124 458h76v20h-76Z" fill="#2a1f2d"/><path d="M132 404h54v26h-54Z" fill="#e2485f"/><path d="M186 412h22" class="line"/><path class="steam" d="M146 396q-8-10 0-20t0-20M170 396q-8-10 0-20t0-20" fill="none"/></g>
${at(222, 392, 96, "🍽️", "#ef4444")}
<g><path d="M462 440h112M472 440v46M564 440v46" class="line"/><path d="M492 438v-36h56v36Z" fill="#2a1f2d"/><path d="M498 408h44v24h-44Z" fill="#8fd3ff"/><path d="M484 438h72" stroke="#2a1f2d" stroke-width="5"/></g>
${at(368, 392, 96, "💸", "#10b981")}
<g class="rider"><g class="bike" transform="translate(905 372)"><circle cx="0" cy="78" r="27"/><circle cx="84" cy="70" r="27"/><path d="M0 78 24 38l36-3 24 35M24 38l14 38 22-41M38 76 0 78M60 35l-4-14 13-4M16 34h16"/></g>
<g transform="translate(905 372)"><path d="M24 30 46 -12" stroke="#e2485f" stroke-width="22"/><path d="M46 -8 64 18" stroke="#e2485f" stroke-width="9"/><path d="M26 32 48 46 40 78" stroke="#2f5fb3" stroke-width="11" fill="none"/><path d="M36 80h16" stroke="#2a1f2d" stroke-width="7"/><circle cx="54" cy="-36" r="16" fill="#a8683f"/><path d="M37 -38a17 17 0 0 1 34 -3l-34 5Z" fill="#fff" stroke="#2a1f2d" stroke-width="2.5"/></g></g>
</svg>`;
}
