'use client';

/**
 * 8-tab AI Configuration panel for a flow — ChatPro Video 3 parity
 * (Prompt, Motor IA, Personalidad, Memoria, Visión, Escalamiento, Voz,
 * Multimedia). Reads/writes `/api/flows/[id]/ai-config` (+
 * `/multimedia` for tab 8). One "Guardar" button PUTs the whole
 * config object — the API accepts partial updates, but a single save
 * point keeps the panel's UX simple.
 *
 * What's real vs. selection-only, so nobody mistakes a stored field
 * for working behavior:
 *   - Prompt/Motor IA/Personalidad/Memoria/Escalamiento: consumed by
 *     the flow engine's AI fallback (`src/lib/ai/flow-reply.ts`).
 *   - Visión: stored but not yet consumed — no multimodal wiring into
 *     the reply pipeline yet.
 *   - Voz: stored selection; the preview button uses the browser's
 *     Web Speech API (real audio, no cost) — actual outbound WhatsApp
 *     voice-note synthesis needs a TTS provider, not wired yet.
 *   - Motor IA provider grid shows all 6 per the spec, but only
 *     openai/anthropic (whichever the account has configured under
 *     Settings → AI Assistant) actually generate — see flow-reply.ts.
 */

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  Sparkles,
  Cpu,
  UserRound,
  Brain,
  Eye,
  ArrowUpRightFromCircle,
  Mic,
  Images,
  Loader2,
  Plus,
  Trash2,
  Play,
  X,
} from 'lucide-react';

import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import {
  type FewShotExample,
  type FlowAiConfig,
  type FlowAiMultimediaItem,
  type FlowAiProvider,
  type FlowAiIntelligenceLevel,
  INTELLIGENCE_LEVEL_TEMPERATURE,
  VOICE_CATALOG,
} from '@/lib/ai/flow-types';

interface FlowAiConfigPanelProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  flowId: string;
}

const DEFAULT_CONFIG: Omit<FlowAiConfig, 'id' | 'flowId' | 'accountId'> = {
  isActive: false,
  systemPrompt: '',
  provider: 'auto',
  model: '',
  intelligenceLevel: 'equilibrado',
  temperature: 0.7,
  maxTokens: 500,
  assistantName: '',
  forcedLanguage: '',
  welcomeMessage: '',
  negativeInstructions: '',
  fewShotExamples: [],
  memoryWindow: 4,
  visionEnabled: false,
  escalationEnabled: false,
  escalationKeywords: [],
  aiHoursEnabled: false,
  aiHoursStart: '09:00',
  aiHoursEnd: '18:00',
  voiceEnabled: false,
  voiceId: null,
};

const PROVIDERS: { id: FlowAiProvider; label: string; hint: string }[] = [
  { id: 'auto', label: 'Auto', hint: 'Usa el del sistema' },
  { id: 'openai', label: 'OpenAI', hint: 'Avanzado' },
  { id: 'gemini', label: 'Gemini', hint: '' },
  { id: 'groq', label: 'Groq', hint: 'Ultra rápido' },
  { id: 'anthropic', label: 'Anthropic', hint: '' },
  { id: 'deepseek', label: 'DeepSeek', hint: 'Económico' },
];

const INTELLIGENCE_LEVELS: { id: FlowAiIntelligenceLevel; label: string; hint: string }[] = [
  { id: 'veloz', label: 'Veloz', hint: 'Rápido y económico — FAQs simples' },
  { id: 'equilibrado', label: 'Equilibrado', hint: 'Calidad y velocidad — recomendado' },
  { id: 'experto', label: 'Experto', hint: 'Máxima calidad — ventas complejas' },
  { id: 'razonador', label: 'Razonador', hint: 'Deep thinking — lento pero preciso' },
];

type LocalConfig = Omit<FlowAiConfig, 'id' | 'flowId' | 'accountId'>;

function fromApiRow(row: Record<string, unknown>): LocalConfig {
  return {
    isActive: Boolean(row.is_active),
    systemPrompt: (row.system_prompt as string) ?? '',
    provider: (row.provider as FlowAiProvider) ?? 'auto',
    model: (row.model as string) ?? '',
    intelligenceLevel: (row.intelligence_level as FlowAiIntelligenceLevel) ?? 'equilibrado',
    temperature: row.temperature != null ? Number(row.temperature) : 0.7,
    maxTokens: (row.max_tokens as number) ?? 500,
    assistantName: (row.assistant_name as string) ?? '',
    forcedLanguage: (row.forced_language as string) ?? '',
    welcomeMessage: (row.welcome_message as string) ?? '',
    negativeInstructions: (row.negative_instructions as string) ?? '',
    fewShotExamples: Array.isArray(row.few_shot_examples) ? (row.few_shot_examples as FewShotExample[]) : [],
    memoryWindow: (row.memory_window as number) ?? 4,
    visionEnabled: Boolean(row.vision_enabled),
    escalationEnabled: Boolean(row.escalation_enabled),
    escalationKeywords: (row.escalation_keywords as string[]) ?? [],
    aiHoursEnabled: Boolean(row.ai_hours_enabled),
    aiHoursStart: (row.ai_hours_start as string) ?? '09:00',
    aiHoursEnd: (row.ai_hours_end as string) ?? '18:00',
    voiceEnabled: Boolean(row.voice_enabled),
    voiceId: (row.voice_id as string) ?? null,
  };
}

function toApiBody(c: LocalConfig) {
  return {
    is_active: c.isActive,
    system_prompt: c.systemPrompt || null,
    provider: c.provider,
    model: c.model || null,
    intelligence_level: c.intelligenceLevel,
    temperature: c.temperature,
    max_tokens: c.maxTokens,
    assistant_name: c.assistantName || null,
    forced_language: c.forcedLanguage || null,
    welcome_message: c.welcomeMessage || null,
    negative_instructions: c.negativeInstructions || null,
    few_shot_examples: c.fewShotExamples,
    memory_window: c.memoryWindow,
    vision_enabled: c.visionEnabled,
    escalation_enabled: c.escalationEnabled,
    escalation_keywords: c.escalationKeywords,
    ai_hours_enabled: c.aiHoursEnabled,
    ai_hours_start: c.aiHoursStart || null,
    ai_hours_end: c.aiHoursEnd || null,
    voice_enabled: c.voiceEnabled,
    voice_id: c.voiceId,
  };
}

export function FlowAiConfigPanel({ open, onOpenChange, flowId }: FlowAiConfigPanelProps) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [config, setConfig] = useState<LocalConfig>(DEFAULT_CONFIG);
  const [items, setItems] = useState<FlowAiMultimediaItem[]>([]);
  const [loadingItems, setLoadingItems] = useState(false);

  // "API Key Propia" (own_api_keys, comma-separated, rotated round-
  // robin — see flow-ai-keys.ts). Never round-tripped from the server
  // (only a count is), so the field starts blank and is sent only when
  // the admin actually types into it — same masked-field convention as
  // the account-level AI settings panel.
  const [ownApiKeysInput, setOwnApiKeysInput] = useState('');
  const [ownApiKeysEdited, setOwnApiKeysEdited] = useState(false);
  const [ownKeysCount, setOwnKeysCount] = useState(0);
  const [validating, setValidating] = useState(false);
  const [validation, setValidation] = useState<{ valid: boolean; error?: string } | null>(null);

  const fetchConfig = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/flows/${flowId}/ai-config`);
      const payload = await res.json().catch(() => ({}));
      if (res.ok && payload.configured) {
        setConfig(fromApiRow(payload.config));
      } else {
        setConfig(DEFAULT_CONFIG);
      }
      setOwnKeysCount(payload.own_keys_count ?? 0);
      setOwnApiKeysInput('');
      setOwnApiKeysEdited(false);
      setValidation(null);
    } finally {
      setLoading(false);
    }
  }, [flowId]);

  const fetchItems = useCallback(async () => {
    setLoadingItems(true);
    try {
      const res = await fetch(`/api/flows/${flowId}/ai-config/multimedia`);
      const payload = await res.json().catch(() => ({ items: [] }));
      setItems(
        (payload.items ?? []).map((row: Record<string, unknown>) => ({
          id: row.id,
          flowAiConfigId: row.flow_ai_config_id,
          mediaType: row.media_type,
          mediaUrl: row.media_url,
          caption: row.caption,
          responseText: row.response_text,
          triggerMode: row.trigger_mode,
          triggerKeywords: row.trigger_keywords ?? [],
          position: row.position,
        })),
      );
    } finally {
      setLoadingItems(false);
    }
  }, [flowId]);

  useEffect(() => {
    if (open) {
      fetchConfig();
      fetchItems();
    }
  }, [open, fetchConfig, fetchItems]);

  const handleSave = useCallback(async () => {
    setSaving(true);
    try {
      const body: Record<string, unknown> = toApiBody(config);
      if (ownApiKeysEdited) body.own_api_keys = ownApiKeysInput;
      const res = await fetch(`/api/flows/${flowId}/ai-config`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(payload?.error ?? 'No se pudo guardar la configuración');
        return;
      }
      if (payload.own_keys_count !== undefined) {
        setOwnKeysCount(payload.own_keys_count);
        setOwnApiKeysInput('');
        setOwnApiKeysEdited(false);
      }
      toast.success('Configuración IA guardada');
    } catch {
      toast.error('No se pudo guardar la configuración');
    } finally {
      setSaving(false);
    }
  }, [flowId, config, ownApiKeysEdited, ownApiKeysInput]);

  const handleValidateKey = useCallback(async () => {
    const firstKey = ownApiKeysInput.split(',')[0]?.trim();
    if (!firstKey || config.provider === 'auto') return;
    setValidating(true);
    setValidation(null);
    try {
      const res = await fetch(`/api/flows/${flowId}/ai-config/validate-key`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: config.provider, api_key: firstKey, model: config.model }),
      });
      const payload = await res.json().catch(() => ({}));
      setValidation({ valid: Boolean(payload.valid), error: payload.error });
    } catch {
      setValidation({ valid: false, error: 'No se pudo validar' });
    } finally {
      setValidating(false);
    }
  }, [flowId, ownApiKeysInput, config.provider, config.model]);

  const set = <K extends keyof LocalConfig>(key: K, value: LocalConfig[K]) =>
    setConfig((prev) => ({ ...prev, [key]: value }));

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full border-border bg-popover p-0 text-popover-foreground sm:max-w-2xl"
      >
        <SheetHeader className="border-b border-border/50 p-4">
          <SheetTitle className="flex items-center gap-2 text-popover-foreground">
            <Sparkles className="size-4 text-primary" />
            Configuración IA
          </SheetTitle>
          <SheetDescription className="text-muted-foreground">
            Personaliza cómo responde la IA dentro de este flujo.
          </SheetDescription>
        </SheetHeader>

        {loading ? (
          <div className="flex h-64 items-center justify-center">
            <Loader2 className="size-6 animate-spin text-primary" />
          </div>
        ) : (
          <Tabs defaultValue="prompt" className="flex min-h-0 flex-1 flex-col">
            <TabsList className="mx-4 mt-3 flex-wrap bg-muted/50">
              <TabsTrigger value="prompt"><Sparkles className="size-3.5" />Prompt</TabsTrigger>
              <TabsTrigger value="engine"><Cpu className="size-3.5" />Motor IA</TabsTrigger>
              <TabsTrigger value="persona"><UserRound className="size-3.5" />Personalidad</TabsTrigger>
              <TabsTrigger value="memory"><Brain className="size-3.5" />Memoria</TabsTrigger>
              <TabsTrigger value="vision"><Eye className="size-3.5" />Visión</TabsTrigger>
              <TabsTrigger value="escalation"><ArrowUpRightFromCircle className="size-3.5" />Escalamiento</TabsTrigger>
              <TabsTrigger value="voice"><Mic className="size-3.5" />Voz</TabsTrigger>
              <TabsTrigger value="media"><Images className="size-3.5" />Multimedia</TabsTrigger>
            </TabsList>

            {/* Tab 1: Prompt */}
            <TabsContent value="prompt" className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
              <div className="flex items-center justify-between rounded-lg bg-muted/50 p-3">
                <div>
                  <p className="text-sm font-medium text-foreground">IA activa en este flujo</p>
                  <p className="text-xs text-muted-foreground">
                    Cuando el flujo no sepa qué responder, la IA toma el control.
                  </p>
                </div>
                <Switch checked={config.isActive} onCheckedChange={(v) => set('isActive', v)} />
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label className="text-xs text-muted-foreground">Prompt del flujo</Label>
                  <span className="text-[11px] text-muted-foreground">
                    {(config.systemPrompt ?? '').length}/5000
                  </span>
                </div>
                <Textarea
                  value={config.systemPrompt ?? ''}
                  onChange={(e) => set('systemPrompt', e.target.value.slice(0, 5000))}
                  placeholder="Contexto de negocio, tono, reglas..."
                  className="min-h-[220px] resize-none bg-muted text-sm"
                />
              </div>
            </TabsContent>

            {/* Tab 2: Motor IA */}
            <TabsContent value="engine" className="flex-1 space-y-5 overflow-y-auto px-4 py-4">
              <div>
                <Label className="text-xs text-muted-foreground">Proveedor</Label>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {PROVIDERS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => set('provider', p.id)}
                      className={`relative rounded-lg border p-2.5 text-left text-sm transition-colors ${
                        config.provider === p.id
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'border-border bg-muted/40 text-foreground hover:bg-muted'
                      }`}
                    >
                      {p.label}
                      {p.hint && (
                        <span className="mt-0.5 block text-[10px] text-muted-foreground">
                          {p.hint}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </div>

              {config.provider !== 'auto' && (
                <div className="space-y-1.5 rounded-lg border border-border bg-muted/40 p-3">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs text-muted-foreground">API Key Propia</Label>
                    {ownKeysCount > 0 && !ownApiKeysEdited && (
                      <span className="text-[11px] text-primary">
                        {ownKeysCount} key{ownKeysCount > 1 ? 's' : ''} con rotación
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Si no configuras ninguna, se usará la clave de Settings → IA. Pega varias
                    separadas por coma para rotación automática.
                  </p>
                  <div className="flex gap-2">
                    <Input
                      type="password"
                      value={ownApiKeysInput}
                      onChange={(e) => {
                        setOwnApiKeysInput(e.target.value);
                        setOwnApiKeysEdited(true);
                        setValidation(null);
                      }}
                      placeholder={ownKeysCount > 0 ? '•••• (reemplaza las guardadas)' : 'sk-..., sk-...'}
                      className="flex-1 bg-background font-mono text-sm"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={validating || !ownApiKeysInput.trim()}
                      onClick={handleValidateKey}
                      className="border-border text-foreground hover:bg-muted"
                    >
                      {validating ? <Loader2 className="size-3.5 animate-spin" /> : null}
                      Validar
                    </Button>
                  </div>
                  {validation && (
                    <p className={`text-[11px] ${validation.valid ? 'text-primary' : 'text-red-400'}`}>
                      {validation.valid ? 'Key válida' : validation.error || 'Key inválida'}
                    </p>
                  )}
                </div>
              )}

              <div>
                <Label className="text-xs text-muted-foreground">Nivel de inteligencia</Label>
                <div className="mt-2 space-y-1.5">
                  {INTELLIGENCE_LEVELS.map((lvl) => (
                    <button
                      key={lvl.id}
                      type="button"
                      onClick={() => {
                        set('intelligenceLevel', lvl.id);
                        set('temperature', INTELLIGENCE_LEVEL_TEMPERATURE[lvl.id]);
                      }}
                      className={`flex w-full items-center justify-between rounded-lg border p-2.5 text-left text-sm transition-colors ${
                        config.intelligenceLevel === lvl.id
                          ? 'border-primary bg-primary/10'
                          : 'border-border bg-muted/40 hover:bg-muted'
                      }`}
                    >
                      <span className="font-medium text-foreground">{lvl.label}</span>
                      <span className="text-xs text-muted-foreground">{lvl.hint}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <Label>Temperatura</Label>
                  <span>{config.temperature.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={config.temperature}
                  onChange={(e) => set('temperature', Number(e.target.value))}
                  className="w-full accent-primary"
                />
                <div className="flex justify-between text-[11px] text-muted-foreground">
                  <span>Preciso</span>
                  <span>Creativo</span>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <Label>Max Tokens</Label>
                  <span>{config.maxTokens}</span>
                </div>
                <input
                  type="range"
                  min={50}
                  max={4000}
                  step={50}
                  value={config.maxTokens}
                  onChange={(e) => set('maxTokens', Number(e.target.value))}
                  className="w-full accent-primary"
                />
                <div className="flex justify-between text-[11px] text-muted-foreground">
                  <span>Breve</span>
                  <span>Extenso</span>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">Modelo (opcional)</Label>
                <Input
                  value={config.model ?? ''}
                  onChange={(e) => set('model', e.target.value)}
                  placeholder="Vacío = usa el modelo de Settings → IA"
                  className="bg-muted text-sm"
                />
              </div>
            </TabsContent>

            {/* Tab 3: Personalidad */}
            <TabsContent value="persona" className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">Nombre del asistente</Label>
                <Input
                  value={config.assistantName ?? ''}
                  onChange={(e) => set('assistantName', e.target.value)}
                  className="bg-muted text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">Idioma forzado</Label>
                <Input
                  value={config.forcedLanguage ?? ''}
                  onChange={(e) => set('forcedLanguage', e.target.value)}
                  placeholder="ej. español"
                  className="bg-muted text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">Mensaje de bienvenida (opcional)</Label>
                <Textarea
                  value={config.welcomeMessage ?? ''}
                  onChange={(e) => set('welcomeMessage', e.target.value)}
                  placeholder="Se enviará la primera vez que el contacto interactúe con la IA"
                  className="min-h-[70px] resize-none bg-muted text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">Instrucciones negativas</Label>
                <Textarea
                  value={config.negativeInstructions ?? ''}
                  onChange={(e) => set('negativeInstructions', e.target.value)}
                  placeholder="Cosas que la IA nunca debe hacer o decir"
                  className="min-h-[70px] resize-none bg-muted text-sm"
                />
              </div>
              <div className="space-y-2">
                <Label className="text-xs text-muted-foreground">Ejemplos de respuesta (few-shot)</Label>
                {config.fewShotExamples.map((ex, i) => (
                  <div key={i} className="space-y-1.5 rounded-lg border border-border bg-muted/40 p-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-medium text-muted-foreground">Ejemplo {i + 1}</span>
                      <button
                        type="button"
                        onClick={() =>
                          set('fewShotExamples', config.fewShotExamples.filter((_, j) => j !== i))
                        }
                        className="text-muted-foreground hover:text-red-400"
                      >
                        <X className="size-3.5" />
                      </button>
                    </div>
                    <Input
                      value={ex.user}
                      onChange={(e) => {
                        const next = [...config.fewShotExamples];
                        next[i] = { ...next[i], user: e.target.value };
                        set('fewShotExamples', next);
                      }}
                      placeholder="Cliente dice..."
                      className="bg-background text-sm"
                    />
                    <Input
                      value={ex.assistant}
                      onChange={(e) => {
                        const next = [...config.fewShotExamples];
                        next[i] = { ...next[i], assistant: e.target.value };
                        set('fewShotExamples', next);
                      }}
                      placeholder="Tú respondes..."
                      className="bg-background text-sm"
                    />
                  </div>
                ))}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    set('fewShotExamples', [...config.fewShotExamples, { user: '', assistant: '' }])
                  }
                  className="border-border text-foreground hover:bg-muted"
                >
                  <Plus className="size-3.5" />
                  Agregar
                </Button>
              </div>
            </TabsContent>

            {/* Tab 4: Memoria */}
            <TabsContent value="memory" className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <Label>Intercambios en memoria</Label>
                  <span>{config.memoryWindow}</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={20}
                  step={1}
                  value={config.memoryWindow}
                  onChange={(e) => set('memoryWindow', Number(e.target.value))}
                  className="w-full accent-primary"
                />
                <p className="text-xs text-muted-foreground">
                  Cuántos turnos recientes de la conversación ve la IA al responder.
                </p>
              </div>
            </TabsContent>

            {/* Tab 5: Visión */}
            <TabsContent value="vision" className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
              <div className="flex items-center justify-between rounded-lg bg-muted/50 p-3">
                <div>
                  <p className="text-sm font-medium text-foreground">Análisis de imágenes</p>
                  <p className="text-xs text-muted-foreground">
                    Distingue comprobantes de pago de otras imágenes para no validarlas como pago.
                  </p>
                </div>
                <Switch checked={config.visionEnabled} onCheckedChange={(v) => set('visionEnabled', v)} />
              </div>
              <p className="text-xs text-amber-500">
                Guardado como preferencia — el análisis multimodal aún no está conectado al
                generador de respuestas.
              </p>
            </TabsContent>

            {/* Tab 6: Escalamiento */}
            <TabsContent value="escalation" className="flex-1 space-y-5 overflow-y-auto px-4 py-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between rounded-lg bg-muted/50 p-3">
                  <div>
                    <p className="text-sm font-medium text-foreground">Escalamiento a humano</p>
                    <p className="text-xs text-muted-foreground">
                      Transfiere la conversación si el cliente escribe ciertas palabras.
                    </p>
                  </div>
                  <Switch
                    checked={config.escalationEnabled}
                    onCheckedChange={(v) => set('escalationEnabled', v)}
                  />
                </div>
                {config.escalationEnabled && (
                  <Input
                    value={config.escalationKeywords.join(', ')}
                    onChange={(e) =>
                      set(
                        'escalationKeywords',
                        e.target.value.split(',').map((k) => k.trim()).filter(Boolean),
                      )
                    }
                    placeholder="hablar con alguien, humano, agente..."
                    className="bg-muted text-sm"
                  />
                )}
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between rounded-lg bg-muted/50 p-3">
                  <div>
                    <p className="text-sm font-medium text-foreground">Horario de IA</p>
                    <p className="text-xs text-muted-foreground">
                      La IA solo responde dentro de este horario (UTC).
                    </p>
                  </div>
                  <Switch
                    checked={config.aiHoursEnabled}
                    onCheckedChange={(v) => set('aiHoursEnabled', v)}
                  />
                </div>
                {config.aiHoursEnabled && (
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      type="time"
                      value={config.aiHoursStart ?? '09:00'}
                      onChange={(e) => set('aiHoursStart', e.target.value)}
                      className="bg-muted text-sm"
                    />
                    <Input
                      type="time"
                      value={config.aiHoursEnd ?? '18:00'}
                      onChange={(e) => set('aiHoursEnd', e.target.value)}
                      className="bg-muted text-sm"
                    />
                  </div>
                )}
              </div>
            </TabsContent>

            {/* Tab 7: Voz */}
            <TabsContent value="voice" className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
              <div className="flex items-center justify-between rounded-lg bg-muted/50 p-3">
                <div>
                  <p className="text-sm font-medium text-foreground">Responder con audio de voz</p>
                  <p className="text-xs text-muted-foreground">Selección de voz — ver nota abajo.</p>
                </div>
                <Switch checked={config.voiceEnabled} onCheckedChange={(v) => set('voiceEnabled', v)} />
              </div>
              {config.voiceEnabled && (
                <div className="grid grid-cols-2 gap-2">
                  {VOICE_CATALOG.map((voice) => (
                    <div
                      key={voice.id}
                      className={`flex items-center justify-between rounded-lg border p-2.5 ${
                        config.voiceId === voice.id
                          ? 'border-primary bg-primary/10'
                          : 'border-border bg-muted/40'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => set('voiceId', voice.id)}
                        className="flex-1 text-left"
                      >
                        <p className="text-sm text-foreground">{voice.label}</p>
                        <p className="text-[11px] text-muted-foreground">{voice.country}</p>
                      </button>
                      <button
                        type="button"
                        title="Escuchar preview"
                        onClick={() => {
                          if (typeof window === 'undefined' || !window.speechSynthesis) return;
                          const u = new SpeechSynthesisUtterance(
                            `Hola, soy ${voice.label}, tu asistente virtual.`,
                          );
                          window.speechSynthesis.speak(u);
                        }}
                        className="rounded-full p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                      >
                        <Play className="size-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <p className="text-xs text-amber-500">
                El preview usa la síntesis de voz del navegador. El envío de notas de voz reales
                por WhatsApp necesita un proveedor TTS — aún no conectado.
              </p>
            </TabsContent>

            {/* Tab 8: Multimedia */}
            <TabsContent value="media" className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
              <p className="text-xs text-muted-foreground">
                Imagen 3MB · Video/Audio/Documento 15MB · Texto hasta 2000 caracteres · Máx. 20
                items.
              </p>
              {loadingItems ? (
                <div className="flex justify-center py-8">
                  <Loader2 className="size-5 animate-spin text-muted-foreground" />
                </div>
              ) : items.length === 0 ? (
                <p className="py-4 text-center text-sm text-muted-foreground">
                  Aún no hay items multimedia.
                </p>
              ) : (
                <div className="space-y-2">
                  {items.map((item) => (
                    <div key={item.id} className="rounded-lg border border-border bg-muted/40 p-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm text-foreground">
                            {item.caption || item.mediaUrl}
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            {item.mediaType} ·{' '}
                            {item.triggerMode === 'keywords'
                              ? 'Por keywords (silencia IA)'
                              : item.triggerMode === 'manual'
                                ? 'Manual (desde nodo)'
                                : 'Siempre (con IA)'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await fetch(
                              `/api/flows/${flowId}/ai-config/multimedia/${item.id}`,
                              { method: 'DELETE' },
                            );
                            if (res.ok) {
                              setItems((prev) => prev.filter((i) => i.id !== item.id));
                            } else {
                              toast.error('No se pudo eliminar el item');
                            }
                          }}
                          className="shrink-0 text-muted-foreground hover:text-red-400"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <NewMultimediaItemForm flowId={flowId} onAdded={(item) => setItems((prev) => [...prev, item])} />
            </TabsContent>
          </Tabs>
        )}

        <div className="border-t border-border/50 p-4">
          <Button
            onClick={handleSave}
            disabled={saving || loading}
            className="w-full bg-primary text-primary-foreground hover:bg-primary/90"
          >
            {saving ? <Loader2 className="size-4 animate-spin" /> : null}
            Guardar configuración
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function NewMultimediaItemForm({
  flowId,
  onAdded,
}: {
  flowId: string;
  onAdded: (item: FlowAiMultimediaItem) => void;
}) {
  const [mediaUrl, setMediaUrl] = useState('');
  const [mediaType, setMediaType] = useState<'image' | 'video' | 'audio' | 'document'>('image');
  const [caption, setCaption] = useState('');
  const [triggerMode, setTriggerMode] = useState<'keywords' | 'always' | 'manual'>('always');
  const [triggerKeywords, setTriggerKeywords] = useState('');
  const [adding, setAdding] = useState(false);

  const handleAdd = async () => {
    if (!mediaUrl.trim()) {
      toast.error('La URL del archivo es obligatoria');
      return;
    }
    setAdding(true);
    try {
      const res = await fetch(`/api/flows/${flowId}/ai-config/multimedia`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          media_type: mediaType,
          media_url: mediaUrl.trim(),
          caption: caption.trim() || null,
          trigger_mode: triggerMode,
          trigger_keywords:
            triggerMode === 'keywords'
              ? triggerKeywords.split(',').map((k) => k.trim()).filter(Boolean)
              : [],
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(payload?.error ?? 'No se pudo agregar el item');
        return;
      }
      const row = payload.item;
      onAdded({
        id: row.id,
        flowAiConfigId: row.flow_ai_config_id,
        mediaType: row.media_type,
        mediaUrl: row.media_url,
        caption: row.caption,
        responseText: row.response_text,
        triggerMode: row.trigger_mode,
        triggerKeywords: row.trigger_keywords ?? [],
        position: row.position,
      });
      setMediaUrl('');
      setCaption('');
      setTriggerKeywords('');
    } finally {
      setAdding(false);
    }
  };

  return (
    <div className="space-y-2 rounded-lg border border-dashed border-border p-3">
      <div className="grid grid-cols-2 gap-2">
        <select
          value={mediaType}
          onChange={(e) => setMediaType(e.target.value as typeof mediaType)}
          className="rounded-lg border border-border bg-muted px-2 py-1.5 text-xs text-foreground"
        >
          <option value="image">Imagen</option>
          <option value="video">Video</option>
          <option value="audio">Audio</option>
          <option value="document">Documento</option>
        </select>
        <select
          value={triggerMode}
          onChange={(e) => setTriggerMode(e.target.value as typeof triggerMode)}
          className="rounded-lg border border-border bg-muted px-2 py-1.5 text-xs text-foreground"
        >
          <option value="always">Siempre (con IA)</option>
          <option value="keywords">Por keywords (silencia IA)</option>
          <option value="manual">Manual (desde nodo)</option>
        </select>
      </div>
      <Input
        value={mediaUrl}
        onChange={(e) => setMediaUrl(e.target.value)}
        placeholder="URL del archivo"
        className="bg-muted text-sm"
      />
      <Input
        value={caption}
        onChange={(e) => setCaption(e.target.value)}
        placeholder="Caption (opcional)"
        className="bg-muted text-sm"
      />
      {triggerMode === 'keywords' && (
        <Input
          value={triggerKeywords}
          onChange={(e) => setTriggerKeywords(e.target.value)}
          placeholder="keywords separadas por coma"
          className="bg-muted text-sm"
        />
      )}
      <Button
        variant="outline"
        size="sm"
        disabled={adding}
        onClick={handleAdd}
        className="w-full border-border text-foreground hover:bg-muted"
      >
        {adding ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
        Agregar item
      </Button>
    </div>
  );
}
