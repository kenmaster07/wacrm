export type WarmupTemplate = 'standard' | 'aggressive' | 'conservative' | 'post_ban'
export type WarmupMode = 'seed_numbers' | 'my_contacts'

export interface TemplateSpec {
  label: string
  totalDays: number
  description: string
  dayOneLimit: number
  finalDayLimit: number
}

export const TEMPLATES: Record<WarmupTemplate, TemplateSpec> = {
  standard: {
    label: 'Estándar',
    totalDays: 14,
    description: 'Equilibrio velocidad/seguridad — recomendado',
    dayOneLimit: 5,
    finalDayLimit: 100,
  },
  aggressive: {
    label: 'Agresivo',
    totalDays: 10,
    description: 'Más rápido, mayor riesgo — para urgencias',
    dayOneLimit: 10,
    finalDayLimit: 150,
  },
  conservative: {
    label: 'Conservador',
    totalDays: 21,
    description: 'Máxima seguridad, proceso más lento',
    dayOneLimit: 3,
    finalDayLimit: 80,
  },
  post_ban: {
    label: 'Post-ban',
    totalDays: 30,
    description: 'Para números recuperados de una suspensión',
    dayOneLimit: 2,
    finalDayLimit: 60,
  },
}

/** Linear ramp from dayOneLimit to finalDayLimit across totalDays —
 *  the exact curve shape isn't observable from the source video (only
 *  day-1 and steady-state numbers are), so this is a documented,
 *  reasonable interpolation rather than a claimed-exact replica. */
export function dailyLimitForDay(template: WarmupTemplate, day: number): number {
  const spec = TEMPLATES[template]
  const clampedDay = Math.min(Math.max(day, 1), spec.totalDays)
  if (spec.totalDays <= 1) return spec.finalDayLimit
  const t = (clampedDay - 1) / (spec.totalDays - 1)
  return Math.round(spec.dayOneLimit + (spec.finalDayLimit - spec.dayOneLimit) * t)
}

export type RiskBand = 'risk' | 'caution' | 'safe'

export function riskBandForScore(score: number): RiskBand {
  if (score < 40) return 'risk'
  if (score < 80) return 'caution'
  return 'safe'
}

export const RISK_BAND_LABEL: Record<RiskBand, string> = {
  risk: 'Riesgo — no apto para campañas',
  caution: 'Precaución',
  safe: 'Seguro — apto para campañas',
}

/**
 * Heuristic score, not a real WhatsApp reputation signal (there's no
 * such API) — a documented proxy combining ramp progress with how
 * consistently the account has actually hit its daily targets so far.
 * A session that's on day 10/14 but skipped most days scores lower
 * than one that's kept pace, even at the same day count.
 */
export function computeWarmupScore(args: {
  template: WarmupTemplate
  day: number
  totalSent: number
}): number {
  const spec = TEMPLATES[args.template]
  const progress = Math.min(1, args.day / spec.totalDays)

  let expectedSoFar = 0
  for (let d = 1; d < args.day; d++) expectedSoFar += dailyLimitForDay(args.template, d)
  const consistency = expectedSoFar > 0 ? Math.min(1, args.totalSent / expectedSoFar) : 1

  return Math.round(progress * 70 + consistency * 30)
}

export const DEFAULT_WARMUP_MESSAGES = [
  'Hola! 👋',
  '¿Todo bien?',
  'Saludos! 😊',
  'Buenas! 🖐',
  '¿Cómo estás?',
  'Hola, espero que estés bien 🙂',
]

export const MAX_WARMUP_MESSAGES = 20
