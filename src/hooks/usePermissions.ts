import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useMyRoles } from "@/hooks/useMyRoles";
import { resolvePermissions, type Role } from "@/lib/permissions";

// Permissões do usuário logado: personalizadas (tabela user_permissions) ou o modelo do papel.
export function usePermissions() {
  const { roles, loaded } = useMyRoles();
  const { data, isFetched } = useQuery({
    queryKey: ["my-permissions"],
    staleTime: 60_000,
    queryFn: async () => {
      const { data: u } = await supabase.auth.getUser();
      if (!u.user) return null;
      const { data, error } = await supabase.from("user_permissions").select("permissions").eq("user_id", u.user.id).maybeSingle();
      if (error) return null; // sem a tabela/permissão de leitura: vale o modelo do papel
      return (data?.permissions as string[] | undefined) ?? null;
    },
  });
  const list = resolvePermissions(roles as Role[], data ?? null);
  return { ready: loaded && isFetched, list, can: (key: string) => list.includes(key) };
}
