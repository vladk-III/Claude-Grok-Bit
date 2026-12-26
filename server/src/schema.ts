import { z } from "zod";
import type { RunRequest } from "@crewbit/shared";

const agent = z.object({
  id: z.string().min(1).max(100),
  name: z.string().min(1).max(60),
  emoji: z.string().max(16),
  color: z.string().max(32),
  tagline: z.string().max(200),
  systemPrompt: z.string().max(20_000),
  provider: z.string().min(1).max(100),
  model: z.string().min(1).max(200),
  effort: z.enum(["low", "medium", "high", "xhigh", "max"]),
  webSearch: z.boolean(),
});

const provider = z.object({
  id: z.string().min(1).max(100),
  name: z.string().max(100),
  kind: z.enum(["anthropic", "openai-compatible", "local"]),
  baseUrl: z.string().max(500),
  apiKey: z.string().max(500),
  supportsTools: z.boolean().optional(),
  contextTokens: z.number().optional(),
});

const message = z.object({
  id: z.string().max(100),
  role: z.enum(["user", "agent"]),
  agentId: z.string().max(100).optional(),
  agentName: z.string().max(60).optional(),
  model: z.string().max(200).optional(),
  text: z.string().max(200_000),
  pictures: z.array(z.object({ id: z.string().max(100), width: z.number(), height: z.number() })).max(10).optional(),
  seen: z.string().max(20_000).optional(),
  thinking: z.string().optional(),
  searches: z.array(z.string()).optional(),
  asks: z.boolean().optional(),
  error: z.string().optional(),
  inputTokens: z.number().optional(),
  outputTokens: z.number().optional(),
  createdAt: z.number(),
});

export const runRequestSchema = z
  .object({
    agents: z.array(agent).min(1).max(12),
    providers: z.array(provider).max(20),
    crew: z.object({
      agentIds: z.array(z.string()).min(1).max(8),
      mode: z.enum(["parallel", "relay", "roundtable", "chain", "director"]),
      rounds: z.number().int().min(1).max(5),
      synthesizerId: z.string().optional(),
      depth: z.enum(["quick", "thorough"]).optional(),
      hours: z.number().min(0.05).max(7).optional(),
      noQuestions: z.boolean().optional(),
    }),
    history: z.array(message).min(1).max(500),
    memories: z
      .array(
        z.object({
          id: z.string().max(100),
          kind: z.enum(["fact", "style", "format"]),
          text: z.string().max(500),
          outline: z.string().max(2000).optional(),
          createdAt: z.number(),
          updatedAt: z.number(),
        }),
      )
      .max(200)
      .optional(),
    /** JPEG data in base64, by picture id. */
    pictures: z
      .record(z.string().max(100), z.string().max(3_000_000).regex(/^[A-Za-z0-9+/=]*$/))
      .refine((p) => Object.keys(p).length <= 10, { message: "too many pictures" })
      .optional(),
  })
  .refine((r) => r.history[r.history.length - 1].role === "user", {
    message: "history must end with a user message",
  })
  .refine(
    (r) => {
      const ids = new Set(r.agents.map((a) => a.id));
      return r.crew.agentIds.every((id) => ids.has(id)) && (!r.crew.synthesizerId || ids.has(r.crew.synthesizerId));
    },
    { message: "crew references an agent that was not sent" },
  ) as unknown as z.ZodType<RunRequest>;
