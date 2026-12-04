import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Printer } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader, PageBody } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatDateBR, todayLocal } from "@/lib/dates";
import { orderRef } from "@/lib/order-ref";
import { useCompanyBranding } from "@/hooks/useCompanyBranding";

type Search = { insurance?: string; from?: string; to?: string; batch?: string; status?: "finalizado" | "todos"; codigo?: "tuss" | "sus" };

export const Route = createFileRoute("/_authenticated/financeiro/relatorio")({
  head: () => ({ meta: [{ title: "Relatório de faturamento — DFLAB" }] }),
  validateSearch: (s: Record<string, unknown>): Search => ({
    insurance: typeof s.insurance === "string" ? s.insurance : undefined,
    from: typeof s.from === "string" ? s.from : undefined,
    to: typeof s.to === "string" ? s.to : undefined,
    batch: typeof s.batch === "string" ? s.batch : undefined,
    status: s.status === "todos" ? "todos" : "finalizado",
    codigo: s.codigo === "tuss" || s.codigo === "sus" ? s.codigo : undefined,
  }),
  component: BillingReport,
});

const brl = (n: number) => n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function BillingReport() {
  const search = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const { data: branding } = useCompanyBranding();
  const today = todayLocal();
  const from = search.from ?? `${today.slice(0, 8)}01`;
  const to = search.to ?? today;
  const status = search.status ?? "finalizado";
  const set = (patch: Partial<Search>) => navigate({ search: (prev: Search) => ({ ...prev, ...patch }), replace: true });

  const { data: insurances = [] } = useQuery({
    queryKey: ["billing-report-insurances"],
    queryFn: async () => {
      const { data, error } = await supabase.from("insurance_plans").select("id,name,code_type,is_particular").eq("is_particular", false).order("name");
      if (error) throw error;
      return data ?? [];
    },
  });

  const enabled = !!search.batch || !!search.insurance;
  const { data, isLoading, error } = useQuery({
    queryKey: ["billing-report", search.batch, search.insurance, from, to, status],
    enabled,
    queryFn: async () => {
      let q = supabase.from("orders")
        .select("id, order_number, daily_code, order_date, status, patient:patients(id,name), insurance:insurance_plans(id,name,code_type), order_items(id, price, exam:exams(code,name,tiss_codigo_procedimento,sus_codigo))")
        .order("order_date", { ascending: true })
        .order("order_number", { ascending: true });
      if (search.batch) q = q.eq("billing_batch_id", search.batch);
      else q = q.eq("insurance_plan_id", search.insurance!).gte("order_date", from).lte("order_date", to);
      if (!search.batch && status === "finalizado") q = q.eq("status", "finalizado");
      const { data, error } = await q;
      if (error) throw error;
      return data ?? [];
    },
  });

  const orders = (data ?? []) as any[];
  const insurance = orders[0]?.insurance ?? insurances.find((i: any) => i.id === search.insurance) ?? null;
  const insuranceType: "tuss" | "sus" = insurance?.code_type === "sus" ? "sus" : "tuss";
  const codeType: "tuss" | "sus" = search.codigo ?? insuranceType;
  const codeOf = (ex: any) => (codeType === "sus" ? ex?.sus_codigo : ex?.tiss_codigo_procedimento) || "";

  let totalExams = 0;
  let totalValue = 0;
  let missing = 0;
  const patients = new Set<string>();
  for (const o of orders) {
    if (o.patient?.id) patients.add(o.patient.id);
    for (const it of o.order_items ?? []) {
      totalExams += 1;
      totalValue += Number(it.price ?? 0);
      if (!codeOf(it.exam)) missing += 1;
    }
  }
  const labName = branding?.name || "";

  return (
    <div className="report-root">
      <style>{`
        @media print {
          @page { size: A4; margin: 0; }
          html, body, main, #root { background: white !important; }
          body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          .report-noprint, aside, nav { display: none !important; }
          .min-h-screen.flex { display: block !important; }
          .report-sheet { box-shadow: none !important; border: none !important; margin: 0 !important; max-width: none !important; width: 100% !important; padding: 0 12mm !important; }
          .report-spacer { height: 11mm; }
        }
        .report-sheet { font-family: Inter, system-ui, sans-serif; color: #111; font-size: 11px; }
        .report-sheet table { border-collapse: collapse; width: 100%; }
        .report-sheet td, .report-sheet th { padding: 2px 6px; font-size: 11px; line-height: 1.3; text-align: left; vertical-align: top; }
        .report-sheet thead { display: table-header-group; }
        .report-sheet .rp-row { break-inside: avoid; page-break-inside: avoid; }
        .report-sheet .rp-patient { break-after: avoid; }
      `}</style>

      <div className="report-noprint">
        <PageHeader
          title="Relatório de faturamento"
          description="Exames por paciente, com o código TUSS ou SUS do convênio, para conferir e imprimir."
          actions={<Button onClick={() => window.print()} disabled={!orders.length}><Printer className="size-4 mr-1" />Imprimir</Button>}
        />
        <PageBody>
          {search.batch ? (
            <div className="mb-4 text-sm text-muted-foreground">Mostrando os pedidos do lote selecionado.</div>
          ) : (
            <div className="mb-4 grid gap-3 sm:grid-cols-5 items-end">
              <div className="sm:col-span-2">
                <Label>Convênio</Label>
                <Select value={search.insurance ?? ""} onValueChange={(v) => set({ insurance: v })}>
                  <SelectTrigger><SelectValue placeholder="Selecione..." /></SelectTrigger>
                  <SelectContent>{insurances.map((i: any) => <SelectItem key={i.id} value={i.id}>{i.name}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div><Label>De</Label><Input type="date" value={from} onChange={(e) => set({ from: e.target.value })} /></div>
              <div><Label>Até</Label><Input type="date" value={to} onChange={(e) => set({ to: e.target.value })} /></div>
              <div>
                <Label>Pedidos</Label>
                <Select value={status} onValueChange={(v) => set({ status: v as Search["status"] })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="finalizado">Só finalizados</SelectItem>
                    <SelectItem value="todos">Todos</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}
          {enabled && (
            <div className="mb-4 flex flex-wrap items-center gap-3 text-sm">
              <Label>Código nos exames</Label>
              <Select value={search.codigo ?? "auto"} onValueChange={(v) => set({ codigo: v === "auto" ? undefined : (v as "tuss" | "sus") })}>
                <SelectTrigger className="w-60"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="auto">Do convênio ({insuranceType === "sus" ? "SUS" : "TUSS"})</SelectItem>
                  <SelectItem value="tuss">Sempre TUSS</SelectItem>
                  <SelectItem value="sus">Sempre SUS</SelectItem>
                </SelectContent>
              </Select>
              {!search.codigo && insuranceType === "tuss" && /sus/i.test(insurance?.name ?? "") && (
                <span className="text-amber-800 text-xs">Este convênio está configurado como TUSS. Ajuste em Cadastros → Convênios → "Código dos exames no faturamento", ou escolha "Sempre SUS" aqui.</span>
              )}
            </div>
          )}
          {!enabled && <div className="text-sm text-muted-foreground">Escolha o convênio para gerar o relatório.</div>}
          {error && <div role="alert" className="rounded-md border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900">Não foi possível carregar o relatório: {String((error as Error).message)}</div>}
          {isLoading && <div className="text-sm text-muted-foreground">Carregando...</div>}
          {enabled && !isLoading && !error && missing > 0 && (
            <div role="status" className="mb-4 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              {missing} exame(s) sem o código {codeType === "sus" ? "SUS" : "TUSS"} cadastrado. No relatório eles saem com "sem código". Preencha em Cadastros → Exames.
            </div>
          )}
        </PageBody>
      </div>

      {enabled && !isLoading && !error && (
        <div className="report-sheet mx-auto my-4 bg-white border shadow-sm max-w-[210mm] px-8 py-6">
          <table>
            <thead><tr><td className="report-spacer" style={{ padding: 0 }} /></tr></thead>
            <tfoot><tr><td className="report-spacer" style={{ padding: 0, height: "11mm" }} /></tr></tfoot>
            <tbody><tr><td style={{ padding: 0 }}>
              <header className="flex items-start justify-between border-b-2 border-slate-700 pb-2">
                <div>
                  <div className="text-base font-bold uppercase tracking-wide">{labName}</div>
                  <div className="text-sm mt-0.5 uppercase">{insurance?.name ?? "Convênio"}</div>
                </div>
                <div className="text-right text-xs">
                  <div className="font-semibold text-sm">Faturamento — Convênio</div>
                  <div>Período: {search.batch ? "lote" : `${formatDateBR(from)} a ${formatDateBR(to)}`}</div>
                  <div>Impresso em: {new Date().toLocaleString("pt-BR")}</div>
                  <div>Código dos exames: {codeType === "sus" ? "SUS" : "TUSS"}</div>
                </div>
              </header>

              {orders.length === 0 && <div className="py-6 text-center text-muted-foreground">Nenhum pedido encontrado no período.</div>}

              {orders.map((o) => {
                const items = (o.order_items ?? []) as any[];
                const sub = items.reduce((s, it) => s + Number(it.price ?? 0), 0);
                return (
                  <section key={o.id} className="mt-3">
                    <div className="rp-patient flex items-baseline justify-between border-b border-slate-400 pb-0.5 font-semibold">
                      <span>{o.patient?.name ?? "—"}</span>
                      <span className="text-[10px] font-normal text-slate-600">{orderRef(o)} · {formatDateBR(o.order_date)}</span>
                    </div>
                    <table>
                      <thead>
                        <tr className="text-[10px] text-slate-500">
                          <th>Exame</th><th style={{ width: "120px" }}>Código {codeType === "sus" ? "SUS" : "TUSS"}</th><th style={{ width: "80px", textAlign: "right" }}>Valor</th>
                        </tr>
                      </thead>
                      <tbody>
                        {items.map((it) => {
                          const code = codeOf(it.exam);
                          return (
                            <tr key={it.id} className="rp-row">
                              <td>{it.exam?.name}</td>
                              <td className="tabular-nums">{code || <span className="text-red-700">sem código</span>}</td>
                              <td className="tabular-nums" style={{ textAlign: "right" }}>{brl(Number(it.price ?? 0))}</td>
                            </tr>
                          );
                        })}
                        <tr className="rp-row">
                          <td colSpan={2} style={{ textAlign: "right", fontSize: 10 }}>Subtotal</td>
                          <td className="tabular-nums font-semibold" style={{ textAlign: "right", borderTop: "1px solid #94a3b8" }}>{brl(sub)}</td>
                        </tr>
                      </tbody>
                    </table>
                  </section>
                );
              })}

              {orders.length > 0 && (
                <div className="rp-row mt-5 flex justify-around border-2 border-slate-800 py-2 text-center">
                  <div><div className="text-[10px] text-slate-600">Qt. Pacientes</div><div className="font-semibold">{patients.size}</div></div>
                  <div><div className="text-[10px] text-slate-600">Qt. Exames</div><div className="font-semibold">{totalExams}</div></div>
                  <div><div className="text-[10px] text-slate-600">Valor total</div><div className="font-semibold">{brl(totalValue)}</div></div>
                </div>
              )}
            </td></tr></tbody>
          </table>
        </div>
      )}
    </div>
  );
}
