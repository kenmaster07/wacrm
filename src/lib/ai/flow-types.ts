// ============================================================
// Types for the per-flow AI configuration (8 tabs) — migration 038.
// ============================================================

export type FlowAiProvider = 'auto' | 'openai' | 'anthropic' | 'gemini' | 'groq' | 'deepseek'
export type FlowAiIntelligenceLevel = 'veloz' | 'equilibrado' | 'experto' | 'razonador'
export type FlowAiMultimediaTriggerMode = 'keywords' | 'always' | 'manual'

export interface FewShotExample {
  user: string
  assistant: string
}

export interface FlowAiConfig {
  id: string
  flowId: string
  accountId: string

  // Prompt
  isActive: boolean
  systemPrompt: string | null

  // Motor IA
  provider: FlowAiProvider
  model: string | null
  intelligenceLevel: FlowAiIntelligenceLevel
  temperature: number
  maxTokens: number

  // Personalidad
  assistantName: string | null
  forcedLanguage: string | null
  welcomeMessage: string | null
  negativeInstructions: string | null
  fewShotExamples: FewShotExample[]

  // Memoria
  memoryWindow: number

  // Visión
  visionEnabled: boolean

  // Escalamiento
  escalationEnabled: boolean
  escalationKeywords: string[]
  aiHoursEnabled: boolean
  aiHoursStart: string | null
  aiHoursEnd: string | null

  // Voz
  voiceEnabled: boolean
  voiceId: string | null
}

export interface FlowAiMultimediaItem {
  id: string
  flowAiConfigId: string
  mediaType: 'image' | 'video' | 'audio' | 'document'
  mediaUrl: string
  caption: string | null
  responseText: string | null
  triggerMode: FlowAiMultimediaTriggerMode
  triggerKeywords: string[]
  position: number
}

/** Maps the video's 4 named levels to a temperature that biases
 *  toward speed/cost vs. depth — used only when the caller hasn't
 *  set an explicit `temperature` in Motor IA. */
export const INTELLIGENCE_LEVEL_TEMPERATURE: Record<FlowAiIntelligenceLevel, number> = {
  veloz: 0.3,
  equilibrado: 0.7,
  experto: 0.85,
  razonador: 0.9,
}

/** 10-voice catalog (5 countries x 2 genders) from the video spec.
 *  Selection only — see flow-reply.ts for what's actually wired. */
export const VOICE_CATALOG: { id: string; label: string; country: string }[] = [
  { id: 'pe-camila', label: 'Camila', country: 'Perú' },
  { id: 'pe-alex', label: 'Alex', country: 'Perú' },
  { id: 'ar-elena', label: 'Elena', country: 'Argentina' },
  { id: 'ar-tomas', label: 'Tomás', country: 'Argentina' },
  { id: 'co-salome', label: 'Salomé', country: 'Colombia' },
  { id: 'co-gonzalo', label: 'Gonzalo', country: 'Colombia' },
  { id: 'mx-dalia', label: 'Dalia', country: 'México' },
  { id: 'mx-jorge', label: 'Jorge', country: 'México' },
  { id: 'cl-antonia', label: 'Antonia', country: 'Chile' },
  { id: 'cl-mateo', label: 'Mateo', country: 'Chile' },
]
