// Who works where, when agents run on your own devices. A "lane" is one copy of
// a model: on one device, or spread over several when none can hold it alone.
// Lanes answer at the same time; within a lane, replies wait their turn.

/** "auto": every device that can hold the model gets a copy of its own. "together": always one copy, shared by all. */
export type Sharing = "auto" | "together";

export interface LaneDevice {
  id: string;
  name: string;
  /** Memory it can give to a model. */
  roomMb: number;
  /** Tokens a second it was last measured at with this model, if ever. */
  speed?: number;
}

export interface Lane {
  id: string;
  devices: LaneDevice[];
}

/** This phone or computer, among the devices. */
export const HERE = "here";

/** Of the memory a helper says is free, the part that can hold a model; the rest goes to the work itself. */
export const helperRoom = (freeMb: number | null | undefined) => Math.max(0, (freeMb ?? 0) * 0.85 - 150);

const laneOf = (devices: LaneDevice[]): Lane => ({ id: devices.map((d) => d.id).sort().join("+"), devices });

/**
 * The lanes for a model that needs `needMb`, fastest first. Spreading a model
 * that fits on one device makes no single reply faster, as every word then also
 * waits for the network. So devices only share a copy when none can hold it.
 */
export function planLanes(needMb: number, devices: LaneDevice[], sharing: Sharing, most = 6): Lane[] {
  if (sharing === "auto") {
    const able = devices.filter((d) => d.roomMb >= needMb);
    // Known speeds decide; otherwise this device first, as nothing has to be sent.
    const speed = (d: LaneDevice) => d.speed ?? (d.id === HERE ? Infinity : 0);
    able.sort((a, b) => speed(b) - speed(a));
    if (able.length) return able.slice(0, most).map((d) => laneOf([d]));
  }
  return devices.length ? [laneOf(devices)] : [];
}

interface Waiting {
  model: string;
  lanes: Lane[];
  start(lane: Lane): void;
}

/** Hands out lanes, first come first served, without letting two copies use one device. */
export class LaneDesk {
  private busy = new Set<string>();
  private waiting: Waiting[] = [];
  /** What each lane had loaded last. */
  private holds = new Map<string, { model: string; devices: string[] }>();

  /** Waits for one of `lanes`; call `done` when finished with it. `first`: goes before the others, to finish something started. */
  take(model: string, lanes: Lane[], options: { signal?: AbortSignal; first?: boolean; onWait?(): void } = {}): Promise<{ lane: Lane; done(): void }> {
    const { signal, first, onWait } = options;
    return new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(new Error("Stopped."));
      const leave = () => {
        this.waiting = this.waiting.filter((w) => w !== me);
        reject(new Error("Stopped."));
        this.next();
      };
      const me: Waiting = {
        model,
        lanes,
        start: (lane) => {
          signal?.removeEventListener("abort", leave);
          let over = false;
          resolve({
            lane,
            done: () => {
              if (over) return;
              over = true;
              for (const d of lane.devices) this.busy.delete(d.id);
              this.next();
            },
          });
        },
      };
      signal?.addEventListener("abort", leave);
      if (first) this.waiting.unshift(me);
      else this.waiting.push(me);
      this.next();
      if (this.waiting.includes(me)) onWait?.();
    });
  }

  private next() {
    // Devices that someone earlier in the queue is waiting for.
    const kept = new Set<string>();
    for (const w of [...this.waiting]) {
      const free = w.lanes.filter((l) => l.devices.every((d) => !this.busy.has(d.id) && !kept.has(d.id)));
      // One that has the model already, else an empty one, else one with another model.
      const cost = (l: Lane) => (this.holds.get(l.id)?.model === w.model ? 0 : this.touching(l) ? 2 : 1);
      const lane = free.sort((a, b) => cost(a) - cost(b))[0];
      if (!lane) {
        for (const l of w.lanes) for (const d of l.devices) kept.add(d.id);
        continue;
      }
      this.waiting = this.waiting.filter((x) => x !== w);
      for (const d of lane.devices) this.busy.add(d.id);
      for (const [id] of this.overlaps(lane)) this.holds.delete(id);
      this.holds.set(lane.id, { model: w.model, devices: lane.devices.map((d) => d.id) });
      w.start(lane);
    }
  }

  private overlaps(lane: Lane) {
    return [...this.holds].filter(([, h]) => h.devices.some((id) => lane.devices.some((d) => d.id === id)));
  }
  private touching = (lane: Lane) => this.overlaps(lane).length > 0;

  /** Forgets what a lane had loaded, e.g. after its helper left. */
  forget(laneId?: string) {
    if (laneId === undefined) this.holds.clear();
    else this.holds.delete(laneId);
  }
}
