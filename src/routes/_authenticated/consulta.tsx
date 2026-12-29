import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { FileText, Printer, Tag, Receipt, ExternalLink, Pencil, Save, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader, PageBody } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatDateBR, parseDateOnly, todayLocal } from "@/lib/dates";
import { orderRef } from "@/lib/order-ref";
import { formatPatientAge } from "@/lib/age";
import { parseSampleBarcode } from "@/lib/sample-barcode";
import { usePermissions } from "@/hooks/usePermissions";

type Search = { data?: string; num?: string; nome?: string; rg?: string; barras?: string; pedido?: string };

export const Route = createFileRoute("/_authenticated/consulta")({
  head: () => ({ meta: [{ title: "Consulta — DFLAB" }] }),
  validateSearch: (s: Record<string, unknown>): Search => {
    const str = (v: unknown) => (v == null || v === "" ? undefined : String(v));
    return { data: str(s.data), num: str(s.num), nome: str(s.nome), rg: str(s.rg), barras: str(s.barras), pedido: str(s.pedido) };
  },
  component: Consulta,
});

const LIST_SELECT = "id, order_number, daily_code, order_date, created_at, patient:patients!inner(name,rg), insurance:insurance_plans(name)";

function Consulta() {
  const s = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const set = (patch: Partial<Search>) => navigate({ search: (p: Search) => ({ ...p, ...patch }), replace: true });
  const [draft, setDraft] = useState({ data: s.data ?? todayLocal(), num: s.num ?? "", nome: s.nome ?? "", rg: s.rg ?? "", barras: s.barras ?? "" });
  const hasFilter = !!(s.num || s.nome || s.rg || s.barras);
  const date = s.data ?? todayLocal();

  const { data: results = [], isFetching } = useQuery({
    queryKey: ["consulta-list", s.data, s.num, s.nome, s.rg, s.barras],
    enabled: hasFilter || !!s.data,
    queryFn: async () => {
      let q = supabase.from("orders").select(LIST_SELECT).order("created_at", { ascending: false }).limit(60);
      const bc = s.barras ? parseSampleBarcode(s.barras) : null;
      if (s.barras && !bc) throw new Error("Código de barras inválido (10 dígitos)");
      const byBarcodeOrNumber = !!(bc || s.num);
      if (!byBarcodeOrNumber || s.data) { if (s.data || !(s.nome || s.rg)) q = q.eq("order_date", date); }
      if (bc) q = q.eq("order_number", bc.orderSeq);
      if (s.num) { const n = Number(s.num.replace(/\D/g, "")); if (Number.isFinite(n) && n > 0) q = q.eq("order_number", n); }
      if (s.nome) q = q.ilike("patients.name", `%${s.nome.replace(/[%,()]/g, " ")}%`);
      if (s.rg) q = q.ilike("patients.rg", `%${s.rg.replace(/[%,()]/g, " ")}%`);
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as any[];
    },
  });

  const edge = async (dir: "asc" | "desc") => {
    const { data, error } = await supabase.from("orders").select("id").eq("order_date", date)
      .order("created_at", { ascending: dir === "asc" }).limit(1);
    if (error) return toast.error(error.message);
    if (!data?.length) return toast.info("Nenhum pedido nessa data");
    set({ pedido: data[0].id });
  };
  const search = (e: React.FormEvent) => {
    e.preventDefault();
    set({ data: draft.data || undefined, num: draft.num || undefined, nome: draft.nome || undefined, rg: draft.rg || undefined, barras: draft.barras || undefined, pedido: undefined });
  };

  return (
    <>
      <PageHeader title="Consulta" description="Procure um atendimento e veja a ficha completa: exames, paciente, médico e convênio." />
      <PageBody>
        <form onSubmit={search} className="mb-4 grid gap-3 rounded-md border bg-card p-4 sm:grid-cols-6 items-end">
          <div><Label htmlFor="c-data">Data</Label><Input id="c-data" type="date" value={draft.data} onChange={(e) => setDraft({ ...draft, data: e.target.value })} /></div>
          <div><Label htmlFor="c-num">Número</Label><Input id="c-num" inputMode="numeric" value={draft.num} onChange={(e) => setDraft({ ...draft, num: e.target.value })} /></div>
          <div className="sm:col-span-2"><Label htmlFor="c-nome">Nome do paciente</Label><Input id="c-nome" value={draft.nome} onChange={(e) => setDraft({ ...draft, nome: e.target.value })} /></div>
          <div><Label htmlFor="c-rg">RG</Label><Input id="c-rg" value={draft.rg} onChange={(e) => setDraft({ ...draft, rg: e.target.value })} /></div>
          <div><Label htmlFor="c-barras">Código de barras</Label><Input id="c-barras" inputMode="numeric" value={draft.barras} onChange={(e) => setDraft({ ...draft, barras: e.target.value })} /></div>
          <div className="sm:col-span-6 flex flex-wrap gap-2">
            <Button type="submit">Consultar</Button>
            <Button type="button" variant="outline" onClick={() => edge("asc")}>Primeiro paciente do dia</Button>
            <Button type="button" variant="outline" onClick={() => edge("desc")}>Último paciente do dia</Button>
          </div>
        </form>

        {(hasFilter || s.data) && !s.pedido && (
          <div className="rounded-md border bg-card overflow-hidden">
            {isFetching && <div className="px-4 py-3 text-sm text-muted-foreground">Buscando...</div>}
            {!isFetching && results.length === 0 && <div className="px-4 py-6 text-center text-sm text-muted-foreground">Nenhum atendimento encontrado.</div>}
            {results.map((o) => (
              <button key={o.id} type="button" onClick={() => set({ pedido: o.id })}
                className="flex w-full items-center gap-4 border-b px-4 py-2 text-left text-sm last:border-0 hover:bg-muted/50">
                <span className="w-36 font-medium">{orderRef(o)}</span>
                <span className="w-24 text-muted-foreground">{formatDateBR(o.order_date)}</span>
                <span className="flex-1 truncate">{o.patient?.name}</span>
                <span className="w-40 truncate text-muted-foreground">{o.insurance?.name ?? "Particular"}</span>
              </button>
            ))}
          </div>
        )}

        {s.pedido && (
          <Ficha orderId={s.pedido} onBack={() => set({ pedido: undefined })} />
        )}
      </PageBody>
    </>
  );
}

const SYM_COLOR: Record<string, string> = { "*": "#b91c1c", ":": "#1d4ed8", "": "#111", "#": "#c2410c" };
const sym = (it: any) => it.sample?.status === "rejeitada" ? "#" : it.status === "liberado" ? "" : it.status === "com_resultado" ? ":" : "*";

type Form = {
  weight_kg: string; height_cm: string; last_menstruation: string; room: string; bed: string; is_urgent: boolean;
  solicitation_number: string; attendance_number: string; plan_type: string; insurance_number: string; insurance_guide: string;
  insurance_password: string; insurance_password_valid: string; insurance_card_valid: string; insurance_holder: string; cns: string;
};

function Ficha({ orderId, onBack }: { orderId: string; onBack: () => void }) {
  const qc = useQueryClient();
  const perms = usePermissions();
  const canEdit = perms.can("pedidos.editar");
  const [editing, setEditing] = useState(false);
  const [f, setF] = useState<Form | null>(null);

  const { data: o, isLoading, error } = useQuery({
    queryKey: ["consulta-ficha", orderId],
    queryFn: async () => {
      const { data, error } = await supabase.from("orders").select(`
        id, order_number, daily_code, order_date, created_at, delivery_date, is_urgent, status, cid10_code,
        solicitation_number, attendance_number, weight_kg, height_cm, last_menstruation, room, bed, plan_type,
        insurance_number, insurance_guide, insurance_password, insurance_password_valid, insurance_card_valid, insurance_holder,
        patient:patients(id,code,name,rg,cpf,birth_date,sex,cns),
        doctor:doctors(name,crm,crm_uf),
        insurance:insurance_plans(name),
        unit:units(name),
        order_items(id,status,exam:exams(code,name),sample:samples!order_items_sample_id_fkey(status))
      `).eq("id", orderId).single();
      if (error) throw error;
      return data as any;
    },
  });

  const toForm = (x: any): Form => ({
    weight_kg: x.weight_kg?.toString() ?? "", height_cm: x.height_cm?.toString() ?? "", last_menstruation: x.last_menstruation ?? "",
    room: x.room ?? "", bed: x.bed ?? "", is_urgent: !!x.is_urgent,
    solicitation_number: x.solicitation_number ?? "", attendance_number: x.attendance_number ?? "", plan_type: x.plan_type ?? "",
    insurance_number: x.insurance_number ?? "", insurance_guide: x.insurance_guide ?? "", insurance_password: x.insurance_password ?? "",
    insurance_password_valid: x.insurance_password_valid ?? "", insurance_card_valid: x.insurance_card_valid ?? "",
    insurance_holder: x.insurance_holder ?? "", cns: x.patient?.cns ?? "",
  });
  useEffect(() => { if (o) { setF(toForm(o)); setEditing(false); } }, [o?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = useMutation({
    mutationFn: async () => {
      if (!f || !o) return;
      const num = (v: string) => (v.trim() === "" ? null : Number(v.replace(",", ".")));
      const txt = (v: string) => (v.trim() === "" ? null : v.trim());
      const dt = (v: string) => (v === "" ? null : v);
      const { error } = await supabase.from("orders").update({
        weight_kg: num(f.weight_kg), height_cm: num(f.height_cm), last_menstruation: dt(f.last_menstruation),
        room: txt(f.room), bed: txt(f.bed), is_urgent: f.is_urgent,
        solicitation_number: txt(f.solicitation_number), attendance_number: txt(f.attendance_number), plan_type: txt(f.plan_type),
        insurance_number: txt(f.insurance_number), insurance_guide: txt(f.insurance_guide), insurance_password: txt(f.insurance_password),
        insurance_password_valid: dt(f.insurance_password_valid), insurance_card_valid: dt(f.insurance_card_valid), insurance_holder: txt(f.insurance_holder),
      }).eq("id", orderId);
      if (error) throw error;
      if (o.patient?.id) {
        const { error: pe } = await supabase.from("patients").update({ cns: txt(f.cns) }).eq("id", o.patient.id);
        if (pe) throw pe;
      }
    },
    onSuccess: () => { toast.success("Dados gravados"); setEditing(false); qc.invalidateQueries({ queryKey: ["consulta-ficha", orderId] }); qc.invalidateQueries({ queryKey: ["order", orderId] }); },
    onError: (e: Error) => toast.error(e.message),
  });

  if (isLoading || !f) return <div className="text-sm text-muted-foreground">Carregando...</div>;
  if (error || !o) return <div role="alert" className="rounded-md border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900">Não foi possível abrir o atendimento: {String((error as Error)?.message ?? "")}</div>;

  const items = ((o.order_items ?? []) as any[]).slice().sort((a, b) => (a.exam?.code ?? "").localeCompare(b.exam?.code ?? "", "pt-BR", { numeric: true }));
  const released = items.filter((i) => i.status === "liberado").length;
  const signed = items.length > 0 && released === items.length ? "Assinado" : released > 0 ? "Parcial" : "Não assinado";
  const hasMaterialDue = items.some((i) => sym(i) === "#");
  const created = new Date(o.created_at);
  const age = formatPatientAge(o.patient?.birth_date, o.order_date);
  const ro = !editing;
  const inp = (key: keyof Form, props: Record<string, unknown> = {}) => (
    <Input value={f[key] as string} readOnly={ro} onChange={(e) => setF({ ...f, [key]: e.target.value })} className={ro ? "bg-muted/40" : ""} {...props} />
  );
  const L = ({ t, children, cls }: { t: string; children: React.ReactNode; cls?: string }) => <div className={cls}><Label className="text-xs text-muted-foreground">{t}</Label>{children}</div>;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" onClick={onBack}>← Voltar à lista</Button>
        <Badge variant={signed === "Assinado" ? "secondary" : "outline"}>{signed}</Badge>
        {hasMaterialDue && <Badge variant="destructive">Deve material / nova coleta</Badge>}
        {o.is_urgent && <Badge variant="destructive">Urgente</Badge>}
        <div className="ml-auto flex gap-2">
          {canEdit && !editing && <Button size="sm" onClick={() => setEditing(true)}><Pencil className="size-4 mr-1" />Editar dados</Button>}
          {editing && (<>
            <Button size="sm" variant="outline" onClick={() => { setF(toForm(o)); setEditing(false); }}><X className="size-4 mr-1" />Cancelar</Button>
            <Button size="sm" disabled={save.isPending} onClick={() => save.mutate()}><Save className="size-4 mr-1" />Gravar</Button>
          </>)}
        </div>
      </div>

      <section className="rounded-md border bg-card p-3" aria-label="Exames">
        <div className="mb-1 text-xs text-muted-foreground">Exames <span className="ml-3">* sem resultado · : com resultado · sem sinal liberado · # deve material</span></div>
        <div className="flex flex-wrap gap-2">
          {items.map((i) => (
            <span key={i.id} title={i.exam?.name} className="min-w-14 rounded border bg-background px-2 py-1 text-center text-sm font-semibold"
              style={{ color: SYM_COLOR[sym(i)] }}>{sym(i)}{i.exam?.code}</span>
          ))}
          {items.length === 0 && <span className="text-sm text-muted-foreground">Sem exames.</span>}
        </div>
      </section>

      <section className="grid gap-3 rounded-md border bg-card p-3 sm:grid-cols-6">
        <L t="Número"><div className="h-9 rounded-md border bg-muted/40 px-3 py-2 text-sm">{orderRef(o)}</div></L>
        <L t="Data"><div className="h-9 rounded-md border bg-muted/40 px-3 py-2 text-sm">{formatDateBR(o.order_date)}</div></L>
        <L t="Hora"><div className="h-9 rounded-md border bg-muted/40 px-3 py-2 text-sm">{created.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</div></L>
        <L t="Unidade"><div className="h-9 rounded-md border bg-muted/40 px-3 py-2 text-sm">{o.unit?.name ?? "—"}</div></L>
        <L t="RG do paciente"><div className="h-9 rounded-md border bg-muted/40 px-3 py-2 text-sm">{o.patient?.rg ?? "—"}</div></L>
        <L t="Atendimento">{inp("attendance_number")}</L>
        <L t="Código do paciente"><div className="h-9 rounded-md border bg-muted/40 px-3 py-2 text-sm">{o.patient?.code ?? "—"}</div></L>
        <L t="Nome do paciente" cls="sm:col-span-4"><div className="h-9 rounded-md border bg-muted/40 px-3 py-2 text-sm font-semibold text-blue-900">{o.patient?.name}</div></L>
        <L t="Nº solicitação">{inp("solicitation_number")}</L>
      </section>

      <Tabs defaultValue="info">
        <TabsList>
          <TabsTrigger value="info">Informações</TabsTrigger>
          <TabsTrigger value="conv">Convênio</TabsTrigger>
          <TabsTrigger value="tiss">Informações TISS</TabsTrigger>
        </TabsList>
        <TabsContent value="info" className="rounded-md border bg-card p-3">
          <div className="grid gap-3 sm:grid-cols-6">
            <L t="Dt. nascimento"><div className="h-9 rounded-md border bg-muted/40 px-3 py-2 text-sm">{o.patient?.birth_date ? formatDateBR(o.patient.birth_date) : "—"}</div></L>
            <L t="Sexo"><div className="h-9 rounded-md border bg-muted/40 px-3 py-2 text-sm">{o.patient?.sex ?? "—"}</div></L>
            <L t="Peso (kg)">{inp("weight_kg", { inputMode: "decimal" })}</L>
            <L t="Altura (cm)">{inp("height_cm", { inputMode: "decimal" })}</L>
            <L t="Última menstruação" cls="sm:col-span-2">{inp("last_menstruation", { type: "date" })}</L>
            <L t="Idade" cls="sm:col-span-6"><div className="text-sm">{age ? `Idade em ${formatDateBR(o.order_date)}: ${age}` : "—"}</div></L>
            <L t="Médico" cls="sm:col-span-3"><div className="h-9 rounded-md border bg-muted/40 px-3 py-2 text-sm">{o.doctor?.name ?? "—"}</div></L>
            <L t="C.R.M."><div className="h-9 rounded-md border bg-muted/40 px-3 py-2 text-sm">{o.doctor ? `${o.doctor.crm ?? ""}${o.doctor.crm_uf ? `/${o.doctor.crm_uf}` : ""}` : "—"}</div></L>
            <L t="Quarto">{inp("room")}</L>
            <L t="Leito">{inp("bed")}</L>
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <Checkbox disabled={ro} checked={f.is_urgent} onCheckedChange={(v) => setF({ ...f, is_urgent: !!v })} />Urgente
            </label>
          </div>
        </TabsContent>
        <TabsContent value="conv" className="rounded-md border bg-card p-3">
          <div className="grid gap-3 sm:grid-cols-6">
            <L t="Convênio" cls="sm:col-span-2"><div className="h-9 rounded-md border bg-muted/40 px-3 py-2 text-sm">{o.insurance?.name ?? "Particular"}</div></L>
            <L t="Número do convênio" cls="sm:col-span-2">{inp("insurance_number")}</L>
            <L t="Tipo do plano">{inp("plan_type")}</L>
            <L t="Guia do convênio">{inp("insurance_guide")}</L>
            <L t="Senha do convênio" cls="sm:col-span-2">{inp("insurance_password")}</L>
            <L t="Validade da senha">{inp("insurance_password_valid", { type: "date" })}</L>
            <L t="Vencimento da carteira">{inp("insurance_card_valid", { type: "date" })}</L>
            <L t="Titular do convênio" cls="sm:col-span-3">{inp("insurance_holder", { placeholder: "O mesmo" })}</L>
            <L t="Nº cartão nacional de saúde (SUS)" cls="sm:col-span-2">{inp("cns")}</L>
            <L t="Dt. entrega"><div className="h-9 rounded-md border bg-muted/40 px-3 py-2 text-sm">{o.delivery_date ? formatDateBR(o.delivery_date) : "—"}</div></L>
          </div>
        </TabsContent>
        <TabsContent value="tiss" className="rounded-md border bg-card p-3">
          <div className="grid gap-3 sm:grid-cols-3 text-sm">
            <L t="CID-10"><div className="h-9 rounded-md border bg-muted/40 px-3 py-2">{o.cid10_code ?? "—"}</div></L>
            <L t="CPF do paciente"><div className="h-9 rounded-md border bg-muted/40 px-3 py-2">{o.patient?.cpf ?? "—"}</div></L>
          </div>
        </TabsContent>
      </Tabs>

      <div className="flex flex-wrap gap-2 rounded-md border bg-card p-3">
        <Button asChild variant="outline"><Link to="/pedidos/$orderId/laudo" params={{ orderId }}><FileText className="size-4 mr-1" />Imprime laudo</Link></Button>
        <Button asChild variant="outline"><Link to="/pedidos/$orderId/comprovante" params={{ orderId }}><Receipt className="size-4 mr-1" />Comprovante</Link></Button>
        <Button asChild variant="outline"><Link to="/pedidos/$orderId/etiquetas" params={{ orderId }}><Tag className="size-4 mr-1" />Etiquetas</Link></Button>
        <Button asChild variant="ghost" className="ml-auto"><Link to="/pedidos/$orderId" params={{ orderId }}><ExternalLink className="size-4 mr-1" />Abrir pedido completo</Link></Button>
      </div>
    </div>
  );
}
