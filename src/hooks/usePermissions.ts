import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useMyRoles } from "@/hooks/useMyRoles";
import { resolvePermissions, type Role } from "@/lib/permissions";

// Permissões do usuário logado: as do papel dele na empresa (tabela role_permissions) ou o modelo padrão do papel.
export function usePermissions() {
  const { roles, loaded } = useMyRoles();
  const { data, isFetched } = useQuery({
    queryKey: ["my-permissions", roles.join(",")],
    enabled: loaded,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("role_permissions").select("role,permissions").in("role", roles as Role[]);
      if (error) return null; // sem a tabela/permissão de leitura: vale o modelo do papel
      return (data ?? []) as { role: Role; permissions: string[] }[];
    },
  });
  const list = resolvePermissions(roles as Role[], data ?? null);
  return { ready: loaded && isFetched, list, can: (key: string) => list.includes(key) };
}
