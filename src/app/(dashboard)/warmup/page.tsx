'use client';

/**
 * Number Warmer — ChatPro Video 7 parity. One session per account (see
 * migration 041's comment: wacrm connects one WhatsApp number per
 * account, so there's no multi-bot tab switcher like ChatPro's UI —
 * and no "Red ChatPro" cross-tenant mode, dropped deliberately per the
 * source video's own note that even the presenter doesn't use it).
 */

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  Flame,
  Loader2,
  Play,
  Pause,
  Plus,
  Trash2,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  ShieldQuestion,
} from 'lucide-react';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  TEMPLATES,
  dailyLimitForDay,
  riskBandForScore,
  RISK_BAND_LABEL,
  type WarmupTemplate,
  type WarmupMode,
} from '@/lib/warmup/templates';

interface WarmupSession {
  id: string;
  template: WarmupTemplate;
  mode: WarmupMode;
  status: 'idle' | 'running' | 'paused' | 'completed';
  day: number;
  sent_today: number;
  total_sent: number;
  warmup_score: number;
  send_window_start: string;
  send_window_end: string;
  pause_weekends: boolean;
  notification_email: string | null;
  notification_whatsapp: string | null;
}

interface WarmupMessage {
  id: string;
  text: string;
  usage_count: number;
  is_default: boolean;
}

interface SeedNumber {
  id: string;
  phone: string;
}

const TEMPLATE_IDS: WarmupTemplate[] = ['standard', 'aggressive', 'conservative', 'post_ban'];

export default function WarmupPage() {
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<WarmupSession | null>(null);
  const [messages, setMessages] = useState<WarmupMessage[]>([]);
  const [seedNumbers, setSeedNumbers] = useState<SeedNumber[]>([]);
  const [log, setLog] = useState<{ id: string; to_phone: string; message_text: string; sent_at: string }[]>([]);
  const [alerts, setAlerts] = useState<{ id: string; type: string; message: string; created_at: string }[]>([]);
  const [saving, setSaving] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [newMessage, setNewMessage] = useState('');
  const [newNumber, setNewNumber] = useState('');

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const [sessionRes, messagesRes, numbersRes, logRes, alertsRes] = await Promise.all([
        fetch('/api/warmup'),
        fetch('/api/warmup/messages'),
        fetch('/api/warmup/seed-numbers'),
        fetch('/api/warmup/log'),
        fetch('/api/warmup/alerts'),
      ]);
      const sessionPayload = await sessionRes.json().catch(() => ({}));
      if (sessionRes.ok) setSession(sessionPayload.session);
      const messagesPayload = await messagesRes.json().catch(() => ({ messages: [] }));
      setMessages(messagesPayload.messages ?? []);
      const numbersPayload = await numbersRes.json().catch(() => ({ numbers: [] }));
      setSeedNumbers(numbersPayload.numbers ?? []);
      const logPayload = await logRes.json().catch(() => ({ log: [] }));
      setLog(logPayload.log ?? []);
      const alertsPayload = await alertsRes.json().catch(() => ({ alerts: [] }));
      setAlerts(alertsPayload.alerts ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const saveConfig = useCallback(
    async (patch: Partial<WarmupSession>) => {
      if (!session) return;
      setSaving(true);
      try {
        const res = await fetch('/api/warmup', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        });
        const payload = await res.json().catch(() => ({}));
        if (!res.ok) {
          toast.error(payload?.error ?? 'No se pudo guardar');
          return;
        }
        setSession(payload.session);
        toast.success('Configuración guardada');
      } finally {
        setSaving(false);
      }
    },
    [session],
  );

  const handleToggle = useCallback(async () => {
    if (!session) return;
    setToggling(true);
    try {
      const endpoint = session.status === 'running' ? '/api/warmup/pause' : '/api/warmup/start';
      const res = await fetch(endpoint, { method: 'POST' });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(payload?.error ?? 'No se pudo actualizar el estado');
        return;
      }
      await fetchAll();
    } finally {
      setToggling(false);
    }
  }, [session, fetchAll]);

  const handleAddMessage = useCallback(async () => {
    if (!newMessage.trim()) return;
    const res = await fetch('/api/warmup/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: newMessage.trim() }),
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(payload?.error ?? 'No se pudo agregar el mensaje');
      return;
    }
    setMessages((prev) => [...prev, payload.message]);
    setNewMessage('');
  }, [newMessage]);

  const handleDeleteMessage = useCallback(async (id: string) => {
    const res = await fetch(`/api/warmup/messages/${id}`, { method: 'DELETE' });
    if (res.ok) setMessages((prev) => prev.filter((m) => m.id !== id));
  }, []);

  const handleRestoreDefaults = useCallback(async () => {
    const res = await fetch('/api/warmup/messages/restore-defaults', { method: 'POST' });
    const payload = await res.json().catch(() => ({}));
    if (res.ok) setMessages(payload.messages ?? []);
  }, []);

  const handleAddNumber = useCallback(async () => {
    if (!newNumber.trim()) return;
    const res = await fetch('/api/warmup/seed-numbers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: newNumber.trim() }),
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(payload?.error ?? 'No se pudo agregar el número');
      return;
    }
    setSeedNumbers((prev) => [...prev, payload.number]);
    setNewNumber('');
  }, [newNumber]);

  const handleDeleteNumber = useCallback(async (id: string) => {
    const res = await fetch(`/api/warmup/seed-numbers/${id}`, { method: 'DELETE' });
    if (res.ok) setSeedNumbers((prev) => prev.filter((n) => n.id !== id));
  }, []);

  if (loading || !session) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="size-6 animate-spin text-primary" />
      </div>
    );
  }

  const riskBand = riskBandForScore(session.warmup_score);
  const spec = TEMPLATES[session.template];
  const todayLimit = dailyLimitForDay(session.template, session.day);
  const RiskIcon = riskBand === 'risk' ? ShieldAlert : riskBand === 'caution' ? ShieldQuestion : ShieldCheck;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-foreground">
            <Flame className="h-6 w-6 text-orange-400" />
            Calentador de Números
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Protección anti-ban para números nuevos o inactivos.
          </p>
        </div>
        <Button
          onClick={handleToggle}
          disabled={toggling || session.status === 'completed'}
          className="bg-primary text-primary-foreground hover:bg-primary/90"
        >
          {toggling ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : session.status === 'running' ? (
            <Pause className="h-4 w-4" />
          ) : (
            <Play className="h-4 w-4" />
          )}
          {session.status === 'running' ? 'Pausar' : session.status === 'completed' ? 'Completado' : 'Iniciar Calentamiento'}
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-card/60 p-4 sm:grid-cols-5">
        <Metric label="Warmup Score" value={`${session.warmup_score}/100`} />
        <Metric label="Día actual" value={`${session.day}/${spec.totalDays}`} />
        <Metric label="Enviados hoy" value={`${session.sent_today}/${todayLimit}`} />
        <Metric label="Total enviado" value={String(session.total_sent)} />
        <Metric label="Progreso" value={`${Math.round((session.day / spec.totalDays) * 100)}%`} />
      </div>

      <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 p-3 text-sm">
        <RiskIcon
          className={`size-4 ${riskBand === 'risk' ? 'text-red-400' : riskBand === 'caution' ? 'text-amber-500' : 'text-primary'}`}
        />
        <span className="text-foreground">{RISK_BAND_LABEL[riskBand]}</span>
      </div>

      <Tabs defaultValue="config">
        <TabsList className="flex-wrap bg-muted/50">
          <TabsTrigger value="config">Configuración</TabsTrigger>
          <TabsTrigger value="messages">Mensajes</TabsTrigger>
          <TabsTrigger value="ramp">Rampa</TabsTrigger>
          <TabsTrigger value="history">Historial</TabsTrigger>
          <TabsTrigger value="alerts">Alertas</TabsTrigger>
          <TabsTrigger value="info">Info</TabsTrigger>
        </TabsList>

        {/* Configuración */}
        <TabsContent value="config" className="space-y-5 py-4">
          <div>
            <Label className="text-xs text-muted-foreground">Plantilla de calentamiento</Label>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {TEMPLATE_IDS.map((id) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => saveConfig({ template: id })}
                  className={`rounded-lg border p-3 text-left text-sm transition-colors ${
                    session.template === id
                      ? 'border-primary bg-primary/10 text-primary'
                      : 'border-border bg-muted/40 text-foreground hover:bg-muted'
                  }`}
                >
                  <p className="font-medium">{TEMPLATES[id].label}</p>
                  <p className="text-[11px] text-muted-foreground">{TEMPLATES[id].totalDays} días</p>
                  <p className="mt-1 text-[11px] text-muted-foreground">{TEMPLATES[id].description}</p>
                </button>
              ))}
            </div>
          </div>

          <div>
            <Label className="text-xs text-muted-foreground">Modo de calentamiento</Label>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => saveConfig({ mode: 'seed_numbers' })}
                className={`rounded-lg border p-3 text-left text-sm transition-colors ${
                  session.mode === 'seed_numbers'
                    ? 'border-primary bg-primary/10 text-primary'
                    : 'border-border bg-muted/40 text-foreground hover:bg-muted'
                }`}
              >
                <p className="font-medium">Números Semilla</p>
                <p className="text-[11px] text-muted-foreground">
                  Ingresa tus propios números de confianza (tu cel, equipo, etc)
                </p>
              </button>
              <button
                type="button"
                onClick={() => saveConfig({ mode: 'my_contacts' })}
                className={`rounded-lg border p-3 text-left text-sm transition-colors ${
                  session.mode === 'my_contacts'
                    ? 'border-primary bg-primary/10 text-primary'
                    : 'border-border bg-muted/40 text-foreground hover:bg-muted'
                }`}
              >
                <p className="font-medium">Mis Contactos</p>
                <p className="text-[11px] text-muted-foreground">
                  Usa contactos aleatorios ya guardados en el CRM
                </p>
              </button>
            </div>
          </div>

          {session.mode === 'seed_numbers' && (
            <div className="space-y-2">
              <Label className="text-xs text-muted-foreground">Números de confianza</Label>
              <p className="text-[11px] text-muted-foreground">
                Mínimo 1 número con código de país. Pueden ser tu celular personal, el de tu
                equipo, etc.
              </p>
              {seedNumbers.map((n) => (
                <div key={n.id} className="flex items-center gap-2 rounded-lg bg-muted/40 p-2">
                  <span className="flex-1 text-sm text-foreground">{n.phone}</span>
                  <button
                    onClick={() => handleDeleteNumber(n.id)}
                    className="text-muted-foreground hover:text-red-400"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              ))}
              <div className="flex gap-2">
                <Input
                  value={newNumber}
                  onChange={(e) => setNewNumber(e.target.value)}
                  placeholder="+51999999999"
                  className="bg-muted text-sm"
                />
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleAddNumber}
                  className="border-border text-foreground hover:bg-muted"
                >
                  <Plus className="size-3.5" />
                  Agregar
                </Button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Horario de envío (UTC)</Label>
              <div className="flex items-center gap-2">
                <Input
                  type="time"
                  defaultValue={session.send_window_start}
                  onBlur={(e) => saveConfig({ send_window_start: e.target.value })}
                  className="bg-muted text-sm"
                />
                <span className="text-muted-foreground">→</span>
                <Input
                  type="time"
                  defaultValue={session.send_window_end}
                  onBlur={(e) => saveConfig({ send_window_end: e.target.value })}
                  className="bg-muted text-sm"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  defaultChecked={session.pause_weekends}
                  onChange={(e) => saveConfig({ pause_weekends: e.target.checked })}
                />
                Pausar los fines de semana
              </label>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Notificaciones</Label>
              <Input
                type="email"
                defaultValue={session.notification_email ?? ''}
                onBlur={(e) => saveConfig({ notification_email: e.target.value || null })}
                placeholder="Email"
                className="bg-muted text-sm"
              />
              <p className="text-[11px] text-muted-foreground">
                Alertas de límite alcanzado o fallo de envío se guardan en la pestaña Alertas.
              </p>
            </div>
          </div>

          {saving && <p className="text-xs text-muted-foreground">Guardando…</p>}
        </TabsContent>

        {/* Mensajes */}
        <TabsContent value="messages" className="space-y-3 py-4">
          <p className="text-xs text-muted-foreground">
            Se envían aleatoriamente. Usa textos cortos y naturales para no activar filtros. Evita
            URLs, imágenes o texto largo.
          </p>
          <p className="text-xs text-muted-foreground">
            {messages.length} mensajes · máx. {20}
          </p>
          <div className="space-y-1.5">
            {messages.map((m, i) => (
              <div key={m.id} className="flex items-center gap-2 rounded-lg bg-muted/40 p-2">
                <span className="w-5 text-xs text-muted-foreground">{i + 1}</span>
                <span className="flex-1 text-sm text-foreground">{m.text}</span>
                <span className="text-xs text-muted-foreground">{m.usage_count}</span>
                <button
                  onClick={() => handleDeleteMessage(m.id)}
                  className="text-muted-foreground hover:text-red-400"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            ))}
          </div>
          <div className="flex gap-2">
            <Input
              value={newMessage}
              onChange={(e) => setNewMessage(e.target.value.slice(0, 200))}
              placeholder="Hola! 👋"
              className="bg-muted text-sm"
            />
            <Button
              variant="outline"
              size="sm"
              onClick={handleAddMessage}
              disabled={messages.length >= 20}
              className="border-border text-foreground hover:bg-muted"
            >
              <Plus className="size-3.5" />
              Agregar Mensaje
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleRestoreDefaults}
              className="border-border text-foreground hover:bg-muted"
            >
              <RotateCcw className="size-3.5" />
              Restaurar
            </Button>
          </div>
        </TabsContent>

        {/* Rampa */}
        <TabsContent value="ramp" className="py-4">
          <p className="mb-3 text-xs text-muted-foreground">
            Límite diario estimado para la plantilla &quot;{spec.label}&quot; ({spec.totalDays}{' '}
            días).
          </p>
          <div className="max-h-80 overflow-y-auto rounded-lg border border-border">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-muted/60 text-xs text-muted-foreground">
                <tr>
                  <th className="p-2 text-left">Día</th>
                  <th className="p-2 text-left">Límite diario</th>
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: spec.totalDays }, (_, i) => i + 1).map((day) => (
                  <tr key={day} className={day === session.day ? 'bg-primary/10' : ''}>
                    <td className="p-2 text-foreground">{day}</td>
                    <td className="p-2 text-muted-foreground">{dailyLimitForDay(session.template, day)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </TabsContent>

        {/* Historial */}
        <TabsContent value="history" className="py-4">
          {log.length === 0 ? (
            <p className="text-sm text-muted-foreground">Aún no hay envíos registrados.</p>
          ) : (
            <div className="space-y-1.5">
              {log.map((l) => (
                <div key={l.id} className="flex items-center justify-between rounded-lg bg-muted/40 p-2 text-sm">
                  <span className="text-foreground">{l.to_phone}</span>
                  <span className="flex-1 truncate px-3 text-muted-foreground">{l.message_text}</span>
                  <span className="text-xs text-muted-foreground">
                    {new Date(l.sent_at).toLocaleString('es')}
                  </span>
                </div>
              ))}
            </div>
          )}
        </TabsContent>

        {/* Alertas */}
        <TabsContent value="alerts" className="py-4">
          {alerts.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sin alertas.</p>
          ) : (
            <div className="space-y-1.5">
              {alerts.map((a) => (
                <div key={a.id} className="rounded-lg border border-border bg-muted/40 p-2.5">
                  <p className="text-sm text-foreground">{a.message}</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    {a.type} · {new Date(a.created_at).toLocaleString('es')}
                  </p>
                </div>
              ))}
            </div>
          )}
        </TabsContent>

        {/* Info */}
        <TabsContent value="info" className="space-y-4 py-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-border bg-muted/40 p-3">
              <p className="mb-1 text-sm font-medium text-foreground">🔥 El problema</p>
              <p className="text-xs text-muted-foreground">
                WhatsApp detecta números nuevos que envían muchos mensajes de golpe y los banea
                automáticamente. Un número nuevo que envía 500 mensajes el primer día tiene
                altísima probabilidad de ser baneado.
              </p>
            </div>
            <div className="rounded-lg border border-border bg-muted/40 p-3">
              <p className="mb-1 text-sm font-medium text-foreground">🔥 La solución</p>
              <p className="text-xs text-muted-foreground">
                El calentamiento simula comportamiento humano: comienza con pocos mensajes con
                pausas largas y aumenta gradualmente, hasta que el número tiene historial
                suficiente para no levantar alertas.
              </p>
            </div>
          </div>
          <div className="rounded-lg border border-border bg-muted/40 p-3">
            <p className="mb-1 text-sm font-medium text-foreground">✅ ¿Cuándo usarlo?</p>
            <p className="text-xs text-muted-foreground">
              Siempre que conectes un número nuevo o haya estado mucho tiempo inactivo. Usa la
              plantilla Post-ban para números recuperados de una suspensión temporal.
            </p>
          </div>
          <div className="rounded-lg border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
            Bandas de Warmup Score: 0-39 = riesgo (no apto para campañas), 40-79 = precaución, 80+
            = seguro (apto para campañas). El score es un indicador heurístico interno — no una
            métrica real de reputación de WhatsApp, que no expone ninguna API pública para eso.
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-muted/50 p-3">
      <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
        {label}
      </p>
      <p className="mt-1 text-base font-semibold text-foreground">{value}</p>
    </div>
  );
}
