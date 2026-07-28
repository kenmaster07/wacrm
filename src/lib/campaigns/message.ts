export interface MessageCard {
  text: string
  media_url?: string | null
}

export interface CardRecipientVars {
  nombre?: string | null
  saludo?: string
  tel?: string | null
  empresa?: string | null
}

/**
 * Resolve `{opcion1|opcion2|opcion3}` spintax — one random branch per
 * placeholder, independently per call, so two recipients (or the same
 * recipient across two cards) get different variants. Anti-detection
 * technique from the ChatPro spec ("+spintax"), same spirit as the
 * flow builder's "rotativos" content nodes (Video 02) but inline
 * syntax instead of a separate UI.
 */
export function resolveSpintax(text: string): string {
  return text.replace(/\{([^{}]+)\}/g, (_, options: string) => {
    const parts = options.split('|')
    return parts[Math.floor(Math.random() * parts.length)]
  })
}

function defaultSaludo(): string {
  const hour = new Date().getUTCHours()
  if (hour < 12) return 'Buenos días'
  if (hour < 19) return 'Buenas tardes'
  return 'Buenas noches'
}

/** `+nombre`, `+saludo`, `+tel`, `+empresa` — the ChatPro spec's
 *  variable syntax (distinct from the flow engine's `{{vars.x}}`,
 *  matched to the wizard's own documented placeholders). */
export function interpolateCardVariables(text: string, vars: CardRecipientVars): string {
  return text
    .replace(/\+nombre\b/g, vars.nombre?.trim() || 'ahí')
    .replace(/\+saludo\b/g, vars.saludo ?? defaultSaludo())
    .replace(/\+tel\b/g, vars.tel ?? '')
    .replace(/\+empresa\b/g, vars.empresa?.trim() || '')
}

/** Full per-recipient resolution: variables first, then spintax (so a
 *  spintax branch can itself contain a resolved variable). */
export function resolveCardForRecipient(card: MessageCard, vars: CardRecipientVars): MessageCard {
  const withVars = interpolateCardVariables(card.text, vars)
  return { text: resolveSpintax(withVars), media_url: card.media_url ?? null }
}
