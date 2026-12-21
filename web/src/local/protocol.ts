import type { LocalMessage } from "@crewbit/shared";

export type WorkerRequest =
  | { type: "load"; id: string; model: string; dtype: string; device: "webgpu" | "wasm"; hfToken?: string }
  | {
      type: "generate";
      id: string;
      model: string;
      dtype: string;
      device: "webgpu" | "wasm";
      messages: LocalMessage[];
      maxNewTokens: number;
      hfToken?: string;
    }
  | { type: "interrupt" };

export type WorkerResponse =
  | { type: "progress"; id: string; loaded: number; total: number }
  | { type: "token"; id: string; text: string }
  | { type: "done"; id: string; inputTokens: number; outputTokens: number }
  | { type: "error"; id: string; message: string };
