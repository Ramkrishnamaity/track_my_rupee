import { GoogleGenAI, ThinkingLevel } from "@google/genai"
import { z, type ZodType } from "zod"

import { env } from "@/config/env"
import { ApiError } from "@/utils/api-error"
import { logger } from "@/utils/logger"

// One Gemini client for every AI task. No retries: each retry uses the free daily quota,
// and the user is waiting in a popup. The timeout is also sent to Google as the server deadline.
const client = new GoogleGenAI({
  apiKey: env.GEMINI_API_KEY,
  httpOptions: { timeout: 15_000, retryOptions: { attempts: 1 } },
})

type GenerateJsonOptions<T> = {
  /** From LLM_MODELS */
  model: string
  /** From LLM_PROMPTS */
  system: string
  /** Per-request data; sent as JSON */
  input: unknown
  /** The reply's shape: sent to Gemini as a JSON schema, and checked again on the reply */
  schema: ZodType<T>
  /** Shown to the user (503) if anything goes wrong */
  errorMessage: string
}

/** Asks Gemini for a JSON reply of the given shape. Any failure → ApiError(503, errorMessage). */
export async function generateJson<T>({
  model,
  system,
  input,
  schema,
  errorMessage,
}: GenerateJsonOptions<T>) {
  try {
    const response = await client.models.generateContent({
      model,
      contents: JSON.stringify(input),
      config: {
        systemInstruction: system,
        responseMimeType: "application/json",
        responseJsonSchema: z.toJSONSchema(schema),
        // Reading text into fields needs no reasoning; minimal thinking keeps replies fast.
        thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
      },
    })
    return schema.parse(JSON.parse(response.text ?? ""))
  } catch (err) {
    logger.error({ err, model }, "LLM call failed")
    throw new ApiError(503, errorMessage)
  }
}
