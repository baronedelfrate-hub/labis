import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader, PageBody } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useIsAdmin } from "@/hooks/useIsAdmin";
import { useCompanyId } from "@/hooks/useCompanyId";
import { ALL_PERMISSIONS, PERMISSION_GROUPS, ROLE_TEMPLATES, type Role } from "@/lib/permissions";

export const Route = createFileRoute("/_authenticated/cadastros/permissoes")({
  head: () => ({ meta: [{ title: "Papéis e permissões — DFLAB" }] }),
  component: RolePermissionsPage,
});

const ROLES: { key: Role; label: string }[] = [
  { key: "recepcao", label: "Recepção" },
  { key: "tecnico", label: "Técnico" },
  { key: "bioquimico", label: "Bioquímico" },
  { key: "admin", label: "Administrador" },
];

function RolePermissionsPage() {
  const isAdmin = useIsAdmin();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const companyId = useCompanyId();
  const [role, setRole] = useState<Role>("recepcao");
  const [draft, setDraft] = useState<string[]>([]);

  const { data: saved } = useQuery({
    queryKey: ["role-permissions", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase.from("role_permissions").select("role,permissions");
      if (error) throw error;
      return Object.fromEntries((data ?? []).map((r) => [r.role, r.permissions as string[]])) as Record<string, string[]>;
    },
  });
  const custom = saved?.[role];
  useEffect(() => {
    if (!saved) return;
    setDraft(role === "admin" ? ALL_PERMISSIONS : saved[role] ?? ROLE_TEMPLATES[role]);
  }, [saved, role]);

  const refresh = () => { qc.invalidateQueries({ queryKey: ["role-permissions"] }); qc.invalidateQueries({ queryKey: ["my-permissions"] }); };
  const save = useMutation({
    mutationFn: async () => {
      if (!companyId) throw new Error("Empresa não identificada");
      const { error } = await supabase.from("role_permissions").upsert(
        { company_id: companyId, role, permissions: draft.filter((p) => ALL_PERMISSIONS.includes(p)) }, { onConflict: "company_id,role" });
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Permissões do papel gravadas"); refresh(); },
    onError: (e: Error) => toast.error(e.message),
  });
  const reset = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("role_permissions").delete().eq("company_id", companyId!).eq("role", role);
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Voltou ao padrão do papel"); refresh(); },
    onError: (e: Error) => toast.error(e.message),
  });

  if (!isAdmin) {
    return (
      <>
        <PageHeader title="Papéis e permissões" />
        <PageBody>
          <div className="rounded-md border bg-card p-8 text-center text-sm text-muted-foreground">
            Somente administradores podem editar as permissões.
            <div className="mt-4"><Button variant="outline" onClick={() => navigate({ to: "/dashboard" })}>Voltar</Button></div>
          </div>
        </PageBody>
      </>
    );
  }
  const locked = role === "admin";
  return (
    <>
      <PageHeader title="Papéis e permissões" description="Marque o que cada papel pode fazer. Todo usuário segue as permissões do papel dele." />
      <PageBody>
        <Tabs value={role} onValueChange={(v) => setRole(v as Role)}>
          <TabsList>{ROLES.map((r) => <TabsTrigger key={r.key} value={r.key}>{r.label}</TabsTrigger>)}</TabsList>
        </Tabs>
        <div className="mt-4 rounded-md border bg-card p-4">
          {locked && <p className="mb-3 text-sm text-muted-foreground">Administrador sempre tem todas as permissões.</p>}
          {!locked && <p className="mb-3 text-sm text-muted-foreground">{custom ? "Lista personalizada desta empresa." : "Usando o padrão do sistema para este papel."}</p>}
          <div className="grid gap-6 md:grid-cols-2">
            {PERMISSION_GROUPS.map((g) => (
              <div key={g.title} className="space-y-2">
                <h3 className="text-sm font-semibold">{g.title}</h3>
                {g.items.map((it) => (
                  <label key={it.key} className="flex items-center gap-2 text-sm">
                    <Checkbox disabled={locked} checked={draft.includes(it.key)}
                      onCheckedChange={(v) => setDraft((d) => v ? [...new Set([...d, it.key])] : d.filter((x) => x !== it.key))} />
                    {it.label}
                  </label>
                ))}
              </div>
            ))}
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={locked} onClick={() => setDraft(ALL_PERMISSIONS)}>Marcar todos</Button>
            <Button size="sm" variant="outline" disabled={locked} onClick={() => setDraft([])}>Desmarcar</Button>
            <Button size="sm" variant="ghost" disabled={locked || !custom || reset.isPending} onClick={() => reset.mutate()}>Voltar ao padrão</Button>
            <Button size="sm" className="ml-auto" disabled={locked || save.isPending} onClick={() => save.mutate()}>Gravar</Button>
          </div>
        </div>
      </PageBody>
    </>
  );
}
