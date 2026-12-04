import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Printer } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader, PageBody } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatDateBR, parseDateOnly, todayLocal } from "@/lib/dates";
import { orderRef } from "@/lib/order-ref";
import { useCompanyBranding } from "@/hooks/useCompanyBranding";

type Opcao = "total" | "parcial" | "pendentes" | "urgente" | "deve_material" | "completo_nao_liberado";
type Search = { de?: string; ate?: string; opcao?: Opcao; ordem?: "cadastro" | "entrega"; todos?: "0" | "1"; sep?: "0" | "1"; n1?: string; n2?: string };

const OPCOES: { value: Opcao; label: string }[] = [
  { value: "total", label: "Total" },
  { value: "pendentes", label: "Pendentes (sem resultado)" },
  { value: "urgente", label: "Urgentes" },
  { value: "deve_material", label: "Deve material / nova coleta" },
  { value: "parcial", label: "Assinatura parcial (parte liberada, parte pendente)" },
  { value: "completo_nao_liberado", label: "Completos, ainda não liberados" },
];

export const Route = createFileRoute("/_authenticated/diario")({
  head: () => ({ meta: [{ title: "Diário — DFLAB" }] }),
  validateSearch: (s: Record<string, unknown>): Search => ({
    de: typeof s.de === "string" ? s.de : undefined,
    ate: typeof s.ate === "string" ? s.ate : undefined,
    opcao: OPCOES.some((o) => o.value === s.opcao) ? (s.opcao as Opcao) : "total",
    ordem: s.ordem === "entrega" ? "entrega" : "cadastro",
    todos: String(s.todos) === "0" ? "0" : "1",
    sep: String(s.sep) === "1" ? "1" : "0",
    n1: s.n1 != null && s.n1 !== "" ? String(s.n1) : undefined,
    n2: s.n2 != null && s.n2 !== "" ? String(s.n2) : undefined,
  }),
  component: Diario,
});

// Símbolo na frente do exame (como no XLAB7):  *  sem resultado  |  :  com resultado  |  (nada) liberado/listado  |  #  deve material
type Sym = "*" | ":" | "" | "#";
export function itemSymbol(it: { status: string; sample?: { status?: string } | null }): Sym {
  if (it.sample?.status === "rejeitada") return "#";
  if (it.status === "liberado") return "";
  if (it.status === "com_resultado") return ":";
  return "*";
}
const SYM_COLOR: Record<string, string> = { "*": "#b91c1c", ":": "#1d4ed8", "": "#111", "#": "#c2410c" };

function orderMatches(opcao: Opcao, o: any, syms: Sym[]) {
  switch (opcao) {
    case "pendentes": return syms.includes("*");
    case "urgente": return !!o.is_urgent;
    case "deve_material": return syms.includes("#");
    case "parcial": return syms.includes("") && syms.some((x) => x !== "");
    case "completo_nao_liberado": return syms.length > 0 && syms.every((s) => s === ":" || s === "") && syms.includes(":");
    default: return true;
  }
}
function itemMatches(opcao: Opcao, sym: Sym) {
  switch (opcao) {
    case "pendentes": return sym === "*";
    case "deve_material": return sym === "#";
    case "parcial": return sym !== "";
    case "completo_nao_liberado": return sym === ":";
    default: return true;
  }
}

function Diario() {
  const s = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const { data: branding } = useCompanyBranding();
  const today = todayLocal();
  const de = s.de ?? today;
  const ate = s.ate ?? today;
  const opcao = s.opcao ?? "total";
  const ordem = s.ordem ?? "cadastro";
  const todos = (s.todos ?? "1") === "1";
  const sep = s.sep === "1";
  const set = (patch: Partial<Search>) => navigate({ search: (prev: Search) => ({ ...prev, ...patch }), replace: true });
  const n1 = s.n1 && /^\d+$/.test(s.n1) ? Number(s.n1) : null;
  const n2 = s.n2 && /^\d+$/.test(s.n2) ? Number(s.n2) : null;

  const { data, isLoading, error } = useQuery({
    queryKey: ["diario", de, ate, ordem, n1, n2],
    queryFn: async () => {
      let q = supabase.from("orders")
        .select("id, order_number, daily_code, order_date, created_at, delivery_date, is_urgent, patient:patients(name), insurance:insurance_plans(name), order_items(id, status, exam:exams(code,name), sample:samples!order_items_sample_id_fkey(status))")
        .gte("order_date", de).lte("order_date", ate);
      if (n1 !== null) q = q.gte("order_number", n1);
      if (n2 !== null) q = q.lte("order_number", n2);
      q = ordem === "entrega"
        ? q.order("delivery_date", { ascending: true, nullsFirst: false }).order("order_number", { ascending: true })
        : q.order("created_at", { ascending: true });
      const { data, error } = await q.limit(2000);
      if (error) throw error;
      return data ?? [];
    },
  });

  type Row = { o: any; items: { id: string; code: string; sym: Sym }[] };
  const rows: Row[] = [];
  for (const o of (data ?? []) as any[]) {
    const all = ((o.order_items ?? []) as any[])
      .map((it) => ({ id: it.id, code: it.exam?.code ?? it.exam?.name ?? "?", sym: itemSymbol(it) }))
      .sort((a, b) => a.code.localeCompare(b.code, "pt-BR", { numeric: true }));
    if (!orderMatches(opcao, o, all.map((x) => x.sym))) continue;
    rows.push({ o, items: todos || opcao === "total" || opcao === "urgente" ? all : all.filter((x) => itemMatches(opcao, x.sym)) });
  }

  const groups: { title: string | null; rows: Row[] }[] = [];
  if (sep) {
    const m = new Map<string, Row[]>();
    for (const r of rows) { const k = r.o.insurance?.name ?? "Particular"; if (!m.has(k)) m.set(k, []); m.get(k)!.push(r); }
    for (const [k, v] of [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], "pt-BR"))) groups.push({ title: k, rows: v });
  } else groups.push({ title: null, rows });

  const totExames = (rs: Row[]) => rs.reduce((n, r) => n + r.items.length, 0);
  const fmtDT = (iso: string) => { const d = new Date(iso); return `${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" })} ${d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`; };
  const delivery = (v: string | null) => { const d = v ? parseDateOnly(v) : null; return d ? formatDateBR(v!) : ""; };
  const period = de === ate ? formatDateBR(de) : `${formatDateBR(de)} - ${formatDateBR(ate)}`;

  const Totals = ({ rs }: { rs: Row[] }) => (
    <div className="dz-row mt-3 flex justify-around border-2 border-slate-800 py-1.5 text-center">
      <div><div className="text-[10px] text-slate-600">Qt. Pacientes</div><div className="font-semibold">{rs.length}</div></div>
      <div><div className="text-[10px] text-slate-600">Qt. Exames</div><div className="font-semibold">{totExames(rs)}</div></div>
    </div>
  );

  return (
    <div>
      <style>{`
        @media print {
          @page { size: A4; margin: 0; }
          html, body, main, #root { background: white !important; }
          body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          .dz-noprint, aside, nav { display: none !important; }
          .min-h-screen.flex { display: block !important; }
          .dz-sheet { box-shadow: none !important; border: none !important; margin: 0 !important; max-width: none !important; width: 100% !important; padding: 0 12mm !important; }
        }
        .dz-sheet { font-family: Inter, system-ui, sans-serif; color: #111; font-size: 11px; }
        .dz-sheet table { border-collapse: collapse; width: 100%; table-layout: fixed; }
        .dz-sheet td, .dz-sheet th { overflow-wrap: anywhere; }
        .dz-sheet td, .dz-sheet th { padding: 2px 6px; font-size: 11px; line-height: 1.3; text-align: left; vertical-align: top; }
        .dz-sheet thead { display: table-header-group; }
        .dz-row { break-inside: avoid; page-break-inside: avoid; }
        .dz-spacer { height: 11mm; padding: 0 !important; }
      `}</style>

      <div className="dz-noprint">
        <PageHeader title="Diário" description="Lista dos pedidos do período, com o andamento de cada exame."
          actions={<Button onClick={() => window.print()} disabled={!rows.length}><Printer className="size-4 mr-1" />Imprimir</Button>} />
        <PageBody>
          <div className="mb-3 grid gap-3 sm:grid-cols-6 items-end">
            <div><Label>De</Label><Input type="date" value={de} onChange={(e) => set({ de: e.target.value })} /></div>
            <div><Label>Até</Label><Input type="date" value={ate} onChange={(e) => set({ ate: e.target.value })} /></div>
            <div><Label>Nº inicial</Label><Input inputMode="numeric" placeholder="opcional" value={s.n1 ?? ""} onChange={(e) => set({ n1: e.target.value || undefined })} /></div>
            <div><Label>Nº final</Label><Input inputMode="numeric" placeholder="opcional" value={s.n2 ?? ""} onChange={(e) => set({ n2: e.target.value || undefined })} /></div>
            <div className="sm:col-span-2">
              <Label>Mostrar</Label>
              <Select value={opcao} onValueChange={(v) => set({ opcao: v as Opcao })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{OPCOES.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
            <div className="flex items-center gap-2">
              <Label>Ordenar por</Label>
              <Select value={ordem} onValueChange={(v) => set({ ordem: v as Search["ordem"] })}>
                <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="cadastro">Data de cadastro</SelectItem><SelectItem value="entrega">Data de entrega</SelectItem></SelectContent>
              </Select>
            </div>
            <label className="flex items-center gap-2"><Checkbox checked={todos} onCheckedChange={(v) => set({ todos: v ? "1" : "0" })} />Mostrar todos os exames do paciente</label>
            <label className="flex items-center gap-2"><Checkbox checked={sep} onCheckedChange={(v) => set({ sep: v ? "1" : "0" })} />Convênios separados (uma lista para cada)</label>
          </div>
          <div className="mb-3 text-xs text-muted-foreground flex flex-wrap gap-4">
            <span style={{ color: SYM_COLOR["*"] }}><b>*</b> sem resultado</span>
            <span style={{ color: SYM_COLOR[":"] }}><b>:</b> com resultado</span>
            <span><b>(sem sinal)</b> resultado liberado</span>
            <span style={{ color: SYM_COLOR["#"] }}><b>#</b> deve material / nova coleta</span>
          </div>
          {error && <div role="alert" className="rounded-md border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900">Não foi possível carregar o diário: {String((error as Error).message)}</div>}
          {isLoading && <div className="text-sm text-muted-foreground">Carregando...</div>}
        </PageBody>
      </div>

      {!isLoading && !error && (
        <div className="dz-sheet mx-auto my-4 bg-white border shadow-sm max-w-[210mm] px-8 py-6">
          {groups.map((g, gi) => (
            <div key={gi} style={gi > 0 ? { breakBefore: "page", pageBreakBefore: "always" } : undefined}><table className="dz-group">
              <thead><tr><td className="dz-spacer" /></tr></thead>
              <tfoot><tr><td className="dz-spacer" /></tr></tfoot>
              <tbody><tr><td style={{ padding: 0 }}>
                <div>
                  <header className="flex items-start justify-between border-b-2 border-slate-700 pb-2">
                    <div>
                      <div className="text-base font-bold uppercase tracking-wide">{branding?.name ?? ""}</div>
                      <div className="text-lg italic font-semibold">Diário{g.title ? ` — ${g.title}` : ""}</div>
                    </div>
                    <div className="text-right text-xs">
                      <div>Impresso em: {new Date().toLocaleString("pt-BR")}</div>
                      <div>Período: {period}</div>
                      <div>{OPCOES.find((o) => o.value === opcao)?.label}</div>
                    </div>
                  </header>
                  <table className="mt-1">
                    <thead><tr className="text-[10px] text-slate-600 border-b border-slate-400">
                      <th style={{ width: 120 }}>Num.</th><th style={{ width: 105 }}>Data</th><th>Nome</th><th style={{ width: 120 }}>Conv.</th><th style={{ width: 80 }}>Dt.Entrega</th>
                    </tr></thead>
                  </table>
                  {g.rows.length === 0 && <div className="py-6 text-center text-muted-foreground">Nenhum pedido encontrado.</div>}
                  {g.rows.map(({ o, items }) => (
                    <div key={o.id} className="dz-row border-b border-slate-300 py-1">
                      <table><tbody><tr>
                        <td style={{ width: 120 }}>{orderRef(o)}{o.is_urgent && <b style={{ color: "#b91c1c" }}> URG</b>}</td>
                        <td style={{ width: 105 }}>{fmtDT(o.created_at)}</td>
                        <td className="font-medium">{o.patient?.name ?? "—"}</td>
                        <td style={{ width: 120 }}>{o.insurance?.name ?? "Particular"}</td>
                        <td style={{ width: 80 }}>{delivery(o.delivery_date)}</td>
                      </tr></tbody></table>
                      <div className="flex flex-wrap gap-x-4 gap-y-0.5 pl-3 pt-0.5">
                        {items.map((it) => (
                          <span key={it.id} style={{ color: SYM_COLOR[it.sym], fontFamily: "ui-monospace, monospace" }}>{it.sym}{it.code}</span>
                        ))}
                      </div>
                    </div>
                  ))}
                  <Totals rs={g.rows} />
                </div>
              </td></tr></tbody>
            </table></div>
          ))}
        </div>
      )}
    </div>
  );
}
