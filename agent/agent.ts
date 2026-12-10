import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { defineAgent } from "eve";

// Local real-model path (verified $0 loopback llama.cpp server: http://127.0.0.1:11435/v1)
// Optional cloud path: Free-Tier-eligible AI Gateway model (only when hosted with verified credentials; never silent fallback).
const localBaseUrl = process.env.LOCAL_LLM_BASE_URL?.trim();
const localModelId = process.env.LOCAL_LLM_MODEL?.trim() || "qwen3-4b-instruct";
const gatewayModelId = process.env.EVE_GATEWAY_MODEL?.trim() || "openai/gpt-5-mini";

const model = localBaseUrl
  ? createOpenAICompatible({
      name: "local-llama",
      baseURL: localBaseUrl,
      apiKey: process.env.LOCAL_LLM_API_KEY?.trim() || "local",
    }).chatModel(localModelId)
  : (gatewayModelId as "openai/gpt-5-mini");

export default defineAgent({
  model,
  ...(localBaseUrl ? { modelContextWindowTokens: 16_384 } : {}),
  limits: {
    sessionUsage: ({ window }) => window.inputTokens - window.cacheReadTokens >= 80_000,
  },
});
