import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Plus, Pencil } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { platformCreateCompany } from "@/lib/platform.functions";
import { PageHeader, PageBody } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useLicense } from "@/hooks/useLicense";
import { formatDateBR } from "@/lib/dates";

export const Route = createFileRoute("/_authenticated/plataforma")({
  head: () => ({ meta: [{ title: "Empresas — Plataforma DFLAB" }] }),
  component: PlatformPage,
});

type Company = {
  id: string; name: string; license_status: string; license_expires_at: string | null; max_users: number | null;
  active: boolean; created_at: string; users_active: number; orders_total: number; last_order_at: string | null; admin_email: string | null; login_code: string;
};

const STATUS_LABEL: Record<string, string> = { trial: "Teste", active: "Ativa", suspended: "Suspensa" };

// Data (AAAA-MM-DD) no fuso local -> fim desse dia
const endOfDayISO = (d: string) => new Date(`${d}T23:59:59`).toISOString();
const toDateInput = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const addDays = (days: number) => { const d = new Date(); d.setDate(d.getDate() + days); return toDateInput(d.toISOString()); };

function effective(c: Company): { label: string; tone: "ok" | "warn" | "bad" } {
  if (!c.active || c.license_status === "suspended") return { label: "Suspensa", tone: "bad" };
  if (c.license_expires_at && new Date(c.license_expires_at) < new Date()) return { label: "Vencida", tone: "bad" };
  if (c.license_status === "trial") return { label: "Teste", tone: "warn" };
  return { label: "Ativa", tone: "ok" };
}

function PlatformPage() {
  const license = useLicense();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const createFn = useServerFn(platformCreateCompany);
  const [editing, setEditing] = useState<Company | null>(null);
  const [eName, setEName] = useState("");
  const [status, setStatus] = useState("active");
  const [expires, setExpires] = useState("");
  const [maxUsers, setMaxUsers] = useState("");
  const [newOpen, setNewOpen] = useState(false);
  const [nName, setNName] = useState("");
  const [nEmail, setNEmail] = useState("");
  const [nDays, setNDays] = useState("14");
  const [nMax, setNMax] = useState("5");

  const { data: companies = [], isLoading, error } = useQuery({
    queryKey: ["platform-companies"],
    enabled: license.isPlatformAdmin,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("platform_list_companies");
      if (error) throw error;
      return (data ?? []) as Company[];
    },
  });

  const open = (c: Company) => {
    setEditing(c); setEName(c.name); setStatus(c.license_status); setExpires(toDateInput(c.license_expires_at)); setMaxUsers(c.max_users?.toString() ?? "");
  };
  const save = useMutation({
    mutationFn: async () => {
      if (!editing) return;
      const mu = maxUsers.trim() === "" ? null : Number(maxUsers);
      if (mu !== null && (!Number.isInteger(mu) || mu < 1)) throw new Error("Limite de usuários inválido");
      const { error } = await supabase.rpc("platform_update_company", {
        _company_id: editing.id, _name: eName, _status: status, _expires: expires ? endOfDayISO(expires) : null, _max_users: mu,
      });
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Empresa atualizada"); setEditing(null); qc.invalidateQueries({ queryKey: ["platform-companies"] }); },
    onError: (e: Error) => toast.error(e.message),
  });
  const create = useMutation({
    mutationFn: () => createFn({ data: {
      name: nName, adminEmail: nEmail,
      days: nDays.trim() === "" ? null : Number(nDays),
      maxUsers: nMax.trim() === "" ? null : Number(nMax),
    } }),
    onSuccess: (r) => {
      toast.success(r.emailSent ? "Empresa criada e convite enviado" : "Empresa criada. O e-mail de convite não pôde ser enviado: use Reenviar em Usuários.");
      setNewOpen(false); setNName(""); setNEmail(""); qc.invalidateQueries({ queryKey: ["platform-companies"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (license.loaded && !license.isPlatformAdmin) {
    return (
      <>
        <PageHeader title="Empresas" />
        <PageBody>
          <div className="rounded-md border bg-card p-8 text-center text-sm text-muted-foreground">
            Esta área é só para o administrador da plataforma.
            <div className="mt-4"><Button variant="outline" onClick={() => navigate({ to: "/dashboard" })}>Voltar</Button></div>
          </div>
        </PageBody>
      </>
    );
  }

  return (
    <>
      <PageHeader title="Empresas" description="Laboratórios cadastrados, licenças e limites de uso"
        actions={<Button onClick={() => setNewOpen(true)}><Plus className="size-4 mr-1" />Nova empresa</Button>} />
      <PageBody>
        {error && <div role="alert" className="mb-3 rounded-md border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900">Não foi possível carregar: {String((error as Error).message)}</div>}
        <div className="rounded-md border bg-card overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Empresa</TableHead><TableHead>Código</TableHead><TableHead>Situação</TableHead><TableHead>Vence em</TableHead>
                <TableHead>Usuários</TableHead><TableHead>Pedidos</TableHead><TableHead>Último pedido</TableHead>
                <TableHead>Administrador</TableHead><TableHead className="text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && <TableRow><TableCell colSpan={9} className="text-center py-6 text-muted-foreground">Carregando...</TableCell></TableRow>}
              {companies.map((c) => {
                const eff = effective(c);
                const over = c.max_users !== null && c.users_active > c.max_users;
                return (
                  <TableRow key={c.id}>
                    <TableCell className="font-medium">{c.name}<div className="text-[11px] font-normal text-muted-foreground">criada em {formatDateBR(c.created_at.slice(0, 10))}</div></TableCell>
                    <TableCell className="font-mono text-sm">{c.login_code}</TableCell>
                    <TableCell>
                      <Badge variant={eff.tone === "bad" ? "destructive" : eff.tone === "warn" ? "outline" : "secondary"}>{eff.label}</Badge>
                    </TableCell>
                    <TableCell>{c.license_expires_at ? new Date(c.license_expires_at).toLocaleDateString("pt-BR") : "Sem vencimento"}</TableCell>
                    <TableCell className={over ? "text-red-700 font-medium" : ""}>{c.users_active}{c.max_users !== null ? ` / ${c.max_users}` : ""}</TableCell>
                    <TableCell>{c.orders_total}</TableCell>
                    <TableCell>{c.last_order_at ? new Date(c.last_order_at).toLocaleDateString("pt-BR") : "—"}</TableCell>
                    <TableCell className="text-muted-foreground">{c.admin_email ?? "—"}</TableCell>
                    <TableCell className="text-right">
                      <Button variant="ghost" size="sm" onClick={() => open(c)} aria-label={`Editar ${c.name}`}><Pencil className="size-4 mr-1" />Editar</Button>
                    </TableCell>
                  </TableRow>
                );
              })}
              {!isLoading && companies.length === 0 && <TableRow><TableCell colSpan={9} className="text-center py-6 text-muted-foreground">Nenhuma empresa.</TableCell></TableRow>}
            </TableBody>
          </Table>
        </div>
      </PageBody>

      <Dialog open={!!editing} onOpenChange={(o) => { if (!o) setEditing(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Empresa — {editing?.name}</DialogTitle>
            <DialogDescription>Empresa suspensa ou vencida fica sem acesso (os dados continuam guardados).</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="lic-name">Nome da empresa</Label>
              <Input id="lic-name" value={eName} onChange={(e) => setEName(e.target.value)} />
              <p className="text-[11px] text-muted-foreground">Código da empresa para login sem e-mail: <b>{editing?.login_code}</b> (não muda quando o nome muda).</p>
            </div>
            <div className="space-y-1.5">
              <Label>Situação</Label>
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="trial">Teste</SelectItem>
                  <SelectItem value="active">Ativa</SelectItem>
                  <SelectItem value="suspended">Suspensa</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lic-exp">Vencimento (último dia de uso)</Label>
              <Input id="lic-exp" type="date" value={expires} onChange={(e) => setExpires(e.target.value)} />
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => setExpires(addDays(14))}>14 dias</Button>
                <Button type="button" size="sm" variant="outline" onClick={() => setExpires(addDays(30))}>30 dias</Button>
                <Button type="button" size="sm" variant="outline" onClick={() => setExpires(addDays(365))}>1 ano</Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setExpires("")}>Sem vencimento</Button>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lic-max">Máximo de usuários ativos (vazio = ilimitado)</Label>
              <Input id="lic-max" inputMode="numeric" value={maxUsers} onChange={(e) => setMaxUsers(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>Cancelar</Button>
            <Button disabled={save.isPending} onClick={() => save.mutate()}>Gravar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={newOpen} onOpenChange={setNewOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Nova empresa</DialogTitle>
            <DialogDescription>Cria o laboratório com o conteúdo padrão e convida o administrador por e-mail.</DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
            <div className="space-y-1.5"><Label htmlFor="n-name">Nome do laboratório</Label><Input id="n-name" required value={nName} onChange={(e) => setNName(e.target.value)} /></div>
            <div className="space-y-1.5"><Label htmlFor="n-email">E-mail do administrador</Label><Input id="n-email" type="email" required value={nEmail} onChange={(e) => setNEmail(e.target.value)} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5"><Label htmlFor="n-days">Dias de teste (vazio = ativa sem vencimento)</Label><Input id="n-days" inputMode="numeric" value={nDays} onChange={(e) => setNDays(e.target.value)} /></div>
              <div className="space-y-1.5"><Label htmlFor="n-max">Máx. de usuários</Label><Input id="n-max" inputMode="numeric" value={nMax} onChange={(e) => setNMax(e.target.value)} /></div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setNewOpen(false)}>Cancelar</Button>
              <Button type="submit" disabled={create.isPending}>Criar e convidar</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
