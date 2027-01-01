// Open models Thingkin offers for your own devices: who made them, where, how
// much memory each version needs and how fast it should run. Each was run once
// as Q4_K_M in Thingkin's engine, except Qwen3 14B and Mistral Small 24B, which are
// other sizes of ones that were. Sizes are those of the files on Hugging Face.

/** Versions of a model, smallest first. Fewer bits: smaller and faster, but less exact. */
export const VERSIONS = {
  IQ3_M: "Smallest; answers get noticeably worse",
  Q3_K_M: "Smaller; answers get noticeably worse",
  Q4_0: "Small; made for phone processors",
  Q4_K_M: "Best balance",
  Q5_K_M: "A bit more exact, a bit slower",
  Q6_K: "Close to the original; slower",
  Q8_0: "Almost the original; big and slow",
} as const;
export type Version = keyof typeof VERSIONS;
const ORDER = Object.keys(VERSIONS) as Version[];

/** Where each maker is based. */
export const MAKERS: Record<string, string> = {
  "Meta": "United States",
  "Google": "United States",
  "Microsoft": "United States",
  "IBM": "United States",
  "Ai2": "United States",
  "Hugging Face": "United States",
  "Liquid AI": "United States",
  "Alibaba": "China",
  "DeepSeek": "China",
  "Z.ai": "China",
  "Mistral AI": "France",
  "Swiss AI": "Switzerland",
  "EuroLLM": "European Union",
  "TII": "United Arab Emirates",
  "LG AI Research": "South Korea",
  "Cohere": "Canada",
};

export interface OpenModel {
  id: string;
  name: string;
  maker: string;
  repo: string;
  /** File names are this, the version and ".gguf". */
  stem: string;
  /** Bytes of each version. */
  sizes: Partial<Record<Version, number>>;
  /** Memory for the conversation, at 4,096 tokens. */
  chatMb: number;
  /** Part of the file read for each word, when that isn't all of it. */
  active?: number;
  /** Writes down its thoughts before it answers, so answers start later. */
  thinks?: boolean;
  /** Licence: "own" terms of the maker, or "personal" for non-commercial use only. Unset: free for any use. */
  terms?: "own" | "personal";
  note?: string;
}

export const OPEN_MODELS: OpenModel[] = [
  { id: "llama-3.2-1b", name: "Llama 3.2 1B", maker: "Meta", repo: "bartowski/Llama-3.2-1B-Instruct-GGUF", stem: "Llama-3.2-1B-Instruct-", chatMb: 134, terms: "own", note: "Fast, fits any phone", sizes: { IQ3_M: 657289344, Q4_0: 773025920, Q4_K_M: 807694464, Q5_K_M: 911503488, Q6_K: 1021800576, Q8_0: 1321083008 } },
  { id: "llama-3.2-3b", name: "Llama 3.2 3B", maker: "Meta", repo: "bartowski/Llama-3.2-3B-Instruct-GGUF", stem: "Llama-3.2-3B-Instruct-", chatMb: 470, terms: "own", note: "Good all-rounder", sizes: { IQ3_M: 1599668768, Q4_0: 1921909280, Q4_K_M: 2019377696, Q5_K_M: 2322154016, Q6_K: 2643853856, Q8_0: 3421899296 } },
  { id: "llama-3.1-8b", name: "Llama 3.1 8B", maker: "Meta", repo: "bartowski/Meta-Llama-3.1-8B-Instruct-GGUF", stem: "Meta-Llama-3.1-8B-Instruct-", chatMb: 537, terms: "own", sizes: { Q3_K_M: 4018922912, Q4_K_M: 4920739232, Q5_K_M: 5732992416, Q6_K: 6596011424, Q8_0: 8540775840 } },
  { id: "gemma-3-1b", name: "Gemma 3 1B", maker: "Google", repo: "bartowski/google_gemma-3-1b-it-GGUF", stem: "google_gemma-3-1b-it-", chatMb: 40, terms: "own", note: "Fast, friendly chat", sizes: { Q3_K_M: 722416384, Q4_0: 721918720, Q4_K_M: 806058496, Q5_K_M: 851345920, Q6_K: 1011738880, Q8_0: 1069306624 } },
  { id: "gemma-3-4b", name: "Gemma 3 4B", maker: "Google", repo: "bartowski/google_gemma-3-4b-it-GGUF", stem: "google_gemma-3-4b-it-", chatMb: 266, terms: "own", note: "Writes well in many languages", sizes: { Q3_K_M: 2098323872, Q4_0: 2369929632, Q4_K_M: 2489758112, Q5_K_M: 2829562272, Q6_K: 3190604192, Q8_0: 4130226592 } },
  { id: "gemma-3-12b", name: "Gemma 3 12B", maker: "Google", repo: "bartowski/google_gemma-3-12b-it-GGUF", stem: "google_gemma-3-12b-it-", chatMb: 772, terms: "own", sizes: { Q3_K_M: 6008614944, Q4_0: 6909079584, Q4_K_M: 7300575264, Q5_K_M: 8444833824, Q6_K: 9660608544, Q8_0: 12509949984 } },
  { id: "gemma-4-e2b", name: "Gemma 4 E2B", maker: "Google", repo: "unsloth/gemma-4-E2B-it-GGUF", stem: "gemma-4-E2B-it-", chatMb: 50, active: 0.5, note: "Made for phones", sizes: { Q3_K_M: 2536786016, Q4_0: 3041378400, Q4_K_M: 3106738272, Q5_K_M: 3356037216, Q6_K: 4501721184, Q8_0: 5048352864 } },
  { id: "gemma-4-e4b", name: "Gemma 4 E4B", maker: "Google", repo: "unsloth/gemma-4-E4B-it-GGUF", stem: "gemma-4-E4B-it-", chatMb: 151, active: 0.63, note: "Made for phones; stronger", sizes: { Q3_K_M: 4058137728, Q4_0: 4836002944, Q4_K_M: 4977171584, Q5_K_M: 5481798784, Q6_K: 7074929792, Q8_0: 8192953472 } },
  { id: "phi-4-mini", name: "Phi-4 mini", maker: "Microsoft", repo: "unsloth/Phi-4-mini-instruct-GGUF", stem: "Phi-4-mini-instruct-", chatMb: 537, note: "Good at reasoning and sums", sizes: { Q3_K_M: 2117532640, Q4_K_M: 2491874272, Q5_K_M: 2848127968, Q6_K: 3155622880 } },
  { id: "granite-4.1-3b", name: "Granite 4.1 3B", maker: "IBM", repo: "ibm-granite/granite-4.1-3b-GGUF", stem: "granite-4.1-3b-", chatMb: 336, note: "Follows instructions closely", sizes: { Q3_K_M: 1725577824, Q4_0: 1984608864, Q4_K_M: 2099501664, Q5_K_M: 2437012064, Q6_K: 2795616864, Q8_0: 3619691104 } },
  { id: "granite-4.1-8b", name: "Granite 4.1 8B", maker: "IBM", repo: "ibm-granite/granite-4.1-8b-GGUF", stem: "granite-4.1-8b-", chatMb: 671, sizes: { Q3_K_M: 4347048608, Q4_0: 5055951520, Q4_K_M: 5347914400, Q5_K_M: 6253884064, Q6_K: 7216476832, Q8_0: 9345610400 } },
  { id: "olmo-2-1b", name: "OLMo 2 1B", maker: "Ai2", repo: "unsloth/OLMo-2-0425-1B-Instruct-GGUF", stem: "OLMo-2-0425-1B-Instruct-", chatMb: 537, note: "Training data is public too", sizes: { Q3_K_M: 778982624, Q4_0: 894358752, Q4_K_M: 935515360, Q5_K_M: 1074451680, Q6_K: 1222071520, Q8_0: 1581667552 } },
  { id: "olmo-3-7b", name: "Olmo 3 7B", maker: "Ai2", repo: "bartowski/allenai_Olmo-3-7B-Instruct-GGUF", stem: "allenai_Olmo-3-7B-Instruct-", chatMb: 2147, note: "Training data is public too", sizes: { Q3_K_M: 3651459008, Q4_0: 4227676800, Q4_K_M: 4471601792, Q5_K_M: 5208712832, Q6_K: 5991893312, Q8_0: 7759252416 } },
  { id: "smollm2-360m", name: "SmolLM2 360M", maker: "Hugging Face", repo: "bartowski/SmolLM2-360M-Instruct-GGUF", stem: "SmolLM2-360M-Instruct-", chatMb: 168, note: "Tiny; only for simple things", sizes: { Q3_K_M: 234686880, Q4_0: 229733280, Q4_K_M: 270590880, Q5_K_M: 289944480, Q6_K: 367358880, Q8_0: 386405280 } },
  { id: "smollm3-3b", name: "SmolLM3 3B", maker: "Hugging Face", repo: "bartowski/HuggingFaceTB_SmolLM3-3B-GGUF", stem: "HuggingFaceTB_SmolLM3-3B-", chatMb: 302, sizes: { Q3_K_M: 1571069760, Q4_0: 1811455808, Q4_K_M: 1915305792, Q5_K_M: 2213756736, Q6_K: 2530860864, Q8_0: 3275575104 } },
  { id: "lfm2.5-1.2b", name: "LFM2.5 1.2B", maker: "Liquid AI", repo: "LiquidAI/LFM2.5-1.2B-Instruct-GGUF", stem: "LFM2.5-1.2B-Instruct-", chatMb: 50, terms: "own", note: "Very fast for its size", sizes: { Q4_0: 695751488, Q4_K_M: 730895168, Q5_K_M: 843354944, Q6_K: 962843456, Q8_0: 1246253888 } },
  { id: "lfm2-2.6b", name: "LFM2 2.6B", maker: "Liquid AI", repo: "LiquidAI/LFM2-2.6B-GGUF", stem: "LFM2-2.6B-", chatMb: 67, terms: "own", note: "Fast for its size", sizes: { Q4_0: 1483108576, Q4_K_M: 1563668704, Q5_K_M: 1828958432, Q6_K: 2110828768, Q8_0: 2733011168 } },
  { id: "qwen3-0.6b", name: "Qwen3 0.6B", maker: "Alibaba", repo: "unsloth/Qwen3-0.6B-GGUF", stem: "Qwen3-0.6B-", chatMb: 470, thinks: true, note: "Tiny; only for simple things", sizes: { Q3_K_M: 347127488, Q4_0: 382156480, Q4_K_M: 396705472, Q5_K_M: 444415680, Q6_K: 495107776, Q8_0: 639447744 } },
  { id: "qwen3-1.7b", name: "Qwen3 1.7B", maker: "Alibaba", repo: "unsloth/Qwen3-1.7B-GGUF", stem: "Qwen3-1.7B-", chatMb: 470, thinks: true, note: "Good all-rounder", sizes: { Q3_K_M: 939539008, Q4_0: 1056782912, Q4_K_M: 1107409472, Q5_K_M: 1257880128, Q6_K: 1417755200, Q8_0: 1834426944 } },
  { id: "qwen3-4b", name: "Qwen3 4B", maker: "Alibaba", repo: "unsloth/Qwen3-4B-GGUF", stem: "Qwen3-4B-", chatMb: 604, thinks: true, note: "Strong for its size", sizes: { Q3_K_M: 2075618592, Q4_0: 2375773472, Q4_K_M: 2497281312, Q5_K_M: 2889514272, Q6_K: 3306261792, Q8_0: 4280405792 } },
  { id: "qwen3-8b", name: "Qwen3 8B", maker: "Alibaba", repo: "unsloth/Qwen3-8B-GGUF", stem: "Qwen3-8B-", chatMb: 604, thinks: true, sizes: { Q3_K_M: 4124161856, Q4_K_M: 5027784512, Q5_K_M: 5851113280, Q6_K: 6725900096, Q8_0: 8709519168 } },
  { id: "qwen3-14b", name: "Qwen3 14B", maker: "Alibaba", repo: "unsloth/Qwen3-14B-GGUF", stem: "Qwen3-14B-", chatMb: 671, thinks: true, sizes: { Q3_K_M: 7321313664, Q4_0: 8543001984, Q4_K_M: 9001753984, Q5_K_M: 10514570624, Q6_K: 12121938304, Q8_0: 15698534784 } },
  { id: "qwen3.5-2b", name: "Qwen3.5 2B", maker: "Alibaba", repo: "unsloth/Qwen3.5-2B-GGUF", stem: "Qwen3.5-2B-", chatMb: 50, note: "Newer; reads long texts", sizes: { Q3_K_M: 1107149056, Q4_0: 1214873856, Q4_K_M: 1280835840, Q5_K_M: 1435238656, Q6_K: 1574961408, Q8_0: 2012012800 } },
  { id: "qwen3.5-4b", name: "Qwen3.5 4B", maker: "Alibaba", repo: "unsloth/Qwen3.5-4B-GGUF", stem: "Qwen3.5-4B-", chatMb: 134, note: "Newer; reads long texts", sizes: { Q3_K_M: 2293388448, Q4_0: 2583221408, Q4_K_M: 2740937888, Q5_K_M: 3143656608, Q6_K: 3525956768, Q8_0: 4482403488 } },
  { id: "qwen3.5-9b", name: "Qwen3.5 9B", maker: "Alibaba", repo: "unsloth/Qwen3.5-9B-GGUF", stem: "Qwen3.5-9B-", chatMb: 134, sizes: { Q3_K_M: 4673643744, Q4_0: 5379417312, Q4_K_M: 5680522464, Q5_K_M: 6577841376, Q6_K: 7458301152, Q8_0: 9527502048 } },
  { id: "deepseek-r1-1.5b", name: "DeepSeek R1 1.5B", maker: "DeepSeek", repo: "unsloth/DeepSeek-R1-Distill-Qwen-1.5B-GGUF", stem: "DeepSeek-R1-Distill-Qwen-1.5B-", chatMb: 117, thinks: true, note: "Reasoning puzzles; slow to answer", sizes: { Q3_K_M: 924456544, Q4_K_M: 1117321312, Q5_K_M: 1285494880, Q6_K: 1464179296, Q8_0: 1894532416 } },
  { id: "deepseek-r1-8b", name: "DeepSeek R1 8B", maker: "DeepSeek", repo: "bartowski/DeepSeek-R1-Distill-Llama-8B-GGUF", stem: "DeepSeek-R1-Distill-Llama-8B-", chatMb: 537, thinks: true, note: "Reasoning puzzles; slow to answer", sizes: { Q3_K_M: 4018920288, Q4_0: 4675894112, Q4_K_M: 4920736608, Q5_K_M: 5732989792, Q6_K: 6596008800, Q8_0: 8540773216 } },
  { id: "glm-4-9b", name: "GLM-4 9B", maker: "Z.ai", repo: "bartowski/THUDM_GLM-4-9B-0414-GGUF", stem: "THUDM_GLM-4-9B-0414-", chatMb: 168, sizes: { Q3_K_M: 4974507392, Q4_0: 5477463424, Q4_K_M: 6166574464, Q5_K_M: 7050917248, Q6_K: 8266642816, Q8_0: 9999611264 } },
  { id: "ministral-3-3b", name: "Ministral 3 3B", maker: "Mistral AI", repo: "mistralai/Ministral-3-3B-Instruct-2512-GGUF", stem: "Ministral-3-3B-Instruct-2512-", chatMb: 436, note: "Good in European languages", sizes: { Q4_K_M: 2147023008, Q5_K_M: 2474178720, Q8_0: 3652204704 } },
  { id: "ministral-3-8b", name: "Ministral 3 8B", maker: "Mistral AI", repo: "mistralai/Ministral-3-8B-Instruct-2512-GGUF", stem: "Ministral-3-8B-Instruct-2512-", chatMb: 570, note: "Good in European languages", sizes: { Q4_K_M: 5198911904, Q5_K_M: 6059268512, Q8_0: 9029392800 } },
  { id: "mistral-small-24b", name: "Mistral Small 3.2 24B", maker: "Mistral AI", repo: "bartowski/mistralai_Mistral-Small-3.2-24B-Instruct-2506-GGUF", stem: "mistralai_Mistral-Small-3.2-24B-Instruct-2506-", chatMb: 671, note: "For computers and clusters", sizes: { Q3_K_M: 11474088064, Q4_0: 13494235264, Q4_K_M: 14333915264, Q5_K_M: 16763990144, Q6_K: 19345944704, Q8_0: 25054785664 } },
  { id: "apertus-8b", name: "Apertus 8B", maker: "Swiss AI", repo: "unsloth/Apertus-8B-Instruct-2509-GGUF", stem: "Apertus-8B-Instruct-2509-", chatMb: 537, note: "Training data is public too; over 1,000 languages", sizes: { Q3_K_M: 4165547264, Q4_0: 4699272448, Q4_K_M: 5057885440, Q5_K_M: 5812860160, Q6_K: 6615020800, Q8_0: 8565372160 } },
  { id: "eurollm-9b", name: "EuroLLM 9B", maker: "EuroLLM", repo: "bartowski/EuroLLM-9B-Instruct-GGUF", stem: "EuroLLM-9B-Instruct-", chatMb: 705, note: "All official EU languages", sizes: { Q3_K_M: 4553136864, Q4_0: 5303360224, Q4_K_M: 5582838496, Q5_K_M: 6518168288, Q6_K: 7511956192, Q8_0: 9728449248 } },
  { id: "falcon3-1b", name: "Falcon3 1B", maker: "TII", repo: "bartowski/Falcon3-1B-Instruct-GGUF", stem: "Falcon3-1B-Instruct-", chatMb: 302, terms: "own", sizes: { Q3_K_M: 884963488, Q4_0: 1015347360, Q4_K_M: 1057044640, Q5_K_M: 1210923168, Q6_K: 1374419104, Q8_0: 1778710688 } },
  { id: "falcon3-3b", name: "Falcon3 3B", maker: "TII", repo: "bartowski/Falcon3-3B-Instruct-GGUF", stem: "Falcon3-3B-Instruct-", chatMb: 369, terms: "own", sizes: { Q3_K_M: 1673220352, Q4_0: 1928122624, Q4_K_M: 2005684480, Q5_K_M: 2319470848, Q6_K: 2652868864, Q8_0: 3434533120 } },
  { id: "falcon3-7b", name: "Falcon3 7B", maker: "TII", repo: "bartowski/Falcon3-7B-Instruct-GGUF", stem: "Falcon3-7B-Instruct-", chatMb: 470, terms: "own", note: "Good at science and sums", sizes: { Q3_K_M: 3685850560, Q4_0: 4316175808, Q4_K_M: 4569726400, Q5_K_M: 5321948608, Q6_K: 6121184704, Q8_0: 7926783424 } },
  { id: "exaone-4-1.2b", name: "EXAONE 4.0 1.2B", maker: "LG AI Research", repo: "LGAI-EXAONE/EXAONE-4.0-1.2B-GGUF", stem: "EXAONE-4.0-1.2B-", chatMb: 252, terms: "personal", note: "English and Korean", sizes: { Q4_K_M: 812437792, Q5_K_M: 929616160, Q6_K: 1054118176, Q8_0: 1363939616 } },
  { id: "exaone-3.5-2.4b", name: "EXAONE 3.5 2.4B", maker: "LG AI Research", repo: "bartowski/EXAONE-3.5-2.4B-Instruct-GGUF", stem: "EXAONE-3.5-2.4B-Instruct-", chatMb: 315, terms: "personal", note: "English and Korean", sizes: { Q3_K_M: 1361793056, Q4_0: 1576213536, Q4_K_M: 1644918816, Q5_K_M: 1910585376, Q6_K: 2192856096, Q8_0: 2838846496 } },
  { id: "command-r7b", name: "Command R7B", maker: "Cohere", repo: "bartowski/c4ai-command-r7b-12-2024-GGUF", stem: "c4ai-command-r7b-12-2024-", chatMb: 537, terms: "personal", note: "Good at answers from documents", sizes: { Q3_K_M: 4224964736, Q4_0: 4812167296, Q4_K_M: 5057009792, Q5_K_M: 5803595904, Q6_K: 6596843648, Q8_0: 8541100160 } },
];

/**
 * Tokens a second at which a reply reads smoothly. People read about 240 words
 * a minute (Brysbaert 2019), which is 5 to 6 tokens a second; 8 also keeps up
 * with fast readers (300 words) and leaves a little to spare.
 */
export const SMOOTH = 8;
/** Below this, most people read faster than the reply comes. */
export const READING = 5.5;

export type Pace = "smooth" | "reading" | "slow";
export const paceOf = (tokensPerSecond: number): Pace => (tokensPerSecond >= SMOOTH ? "smooth" : tokensPerSecond >= READING ? "reading" : "slow");
export const PACE_TEXT: Record<Pace, string> = { smooth: "smooth", reading: "about as fast as you read", slow: "slower than you read" };

export const countryOf = (m: OpenModel) => MAKERS[m.maker] ?? "Other";
export const COUNTRIES = [...new Set(OPEN_MODELS.map(countryOf))];
export const versionsOf = (m: OpenModel) => ORDER.filter((v) => m.sizes[v]);
export const fileOf = (m: OpenModel, v: Version) => `${m.stem}${v}.gguf`;

/** The model and version a file is, if it's one of these. */
export function openModelOf(file: string): { model: OpenModel; version: Version } | null {
  for (const model of OPEN_MODELS) {
    const version = versionsOf(model).find((v) => fileOf(model, v) === file);
    if (version) return { model, version };
  }
  return null;
}

/** Memory a file needs to run, in MB: itself, the conversation, and room to work. */
export function needMb(file: string, sizeBytes: number): number {
  const known = openModelOf(file);
  return sizeBytes / 1e6 + (known ? known.model.chatMb : 500) + 400;
}

/** The part of a device's memory a model can have; the system and other apps keep the rest. */
const SHARE = 0.6;
export const roomMb = (totalRamMb: number) => totalRamMb * SHARE;

/** Memory a device should be sold with to run this, in GB. A little of what's on the box is never usable. */
export function ramGbFor(need: number): number {
  const gb = need / SHARE / 1000 / 0.95;
  return [2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64].find((x) => x >= gb) ?? Math.ceil(gb);
}

/** GB read for every word. Speed is close to a device's reading speed divided by this. */
export function readGb(file: string, sizeBytes: number): number {
  return (sizeBytes / 1e9) * (openModelOf(file)?.model.active ?? 1);
}

/**
 * How many GB a second a device gets through while answering. Best known from a
 * reply it gave; before the first one, guessed from its memory speed, of which
 * phones reach about a third.
 */
export const guessedGbps = (memoryGbps: number) => Math.min(20, memoryGbps * 0.35);
export const speedOf = (file: string, sizeBytes: number, gbps: number) => gbps / readGb(file, sizeBytes);

export interface Device {
  totalRamMb: number;
  /** From guessedGbps, or measured. */
  gbps: number;
  /** Memory a model can have, when that's known; otherwise a part of the total. */
  roomMb?: number;
}

export interface Offer {
  model: OpenModel;
  version: Version;
  file: string;
  sizeBytes: number;
  needMb: number;
  ramGb: number;
  fits: boolean;
  tokensPerSecond: number;
  pace: Pace;
}

export const paceLine = (o: Offer) => `about ${o.tokensPerSecond < 10 ? o.tokensPerSecond.toFixed(1) : Math.round(o.tokensPerSecond)} tokens/s, ${PACE_TEXT[o.pace]}`;

export function offer(model: OpenModel, version: Version, device: Device): Offer {
  const file = fileOf(model, version);
  const sizeBytes = model.sizes[version]!;
  const need = needMb(file, sizeBytes);
  const tokensPerSecond = speedOf(file, sizeBytes, device.gbps);
  return { model, version, file, sizeBytes, needMb: need, ramGb: ramGbFor(need), fits: need <= (device.roomMb ?? roomMb(device.totalRamMb)), tokensPerSecond, pace: paceOf(tokensPerSecond) };
}

/** The version to suggest: the best balance, or a smaller one when only that fits. */
export function bestOffer(model: OpenModel, device: Device): Offer {
  const all = versionsOf(model).map((v) => offer(model, v, device));
  const usual = all.find((o) => o.version === "Q4_K_M") ?? all[0];
  return usual.fits ? usual : ([...all].reverse().find((o) => o.fits && o.sizeBytes < usual.sizeBytes) ?? usual);
}

export interface ModelFilter {
  country?: string;
  maker?: string;
  /** Only ones that fit this device. */
  fits?: boolean;
  /** Only ones that should be smooth on it. */
  smooth?: boolean;
  /** Only this version. */
  version?: Version;
  text?: string;
}

/** Models matching a filter: ones that run well first, and of those the most capable (largest) first. */
export function findModels(filter: ModelFilter, device: Device): Offer[] {
  const words = (filter.text ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  const rank = (o: Offer) => (!o.fits ? 3 : o.pace === "smooth" ? 0 : o.pace === "reading" ? 1 : 2);
  return OPEN_MODELS.filter(
    (m) =>
      (!filter.country || countryOf(m) === filter.country) &&
      (!filter.maker || m.maker === filter.maker) &&
      (!filter.version || m.sizes[filter.version]) &&
      words.every((w) => `${m.name} ${m.maker} ${countryOf(m)} ${m.note ?? ""}`.toLowerCase().includes(w)),
  )
    .map((m) => (filter.version ? offer(m, filter.version, device) : bestOffer(m, device)))
    .filter((o) => (!filter.fits || o.fits) && (!filter.smooth || (o.fits && o.pace === "smooth")))
    .sort((a, b) => rank(a) - rank(b) || (rank(a) === 3 ? a.sizeBytes - b.sizeBytes : b.sizeBytes - a.sizeBytes));
}
