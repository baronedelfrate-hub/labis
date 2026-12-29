import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

// Situação da licença da empresa do usuário logado e se ele é administrador da plataforma.
export function useLicense() {
  const { data, isSuccess } = useQuery({
    queryKey: ["my-license"],
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_license");
      if (error) return null; // função ainda não instalada: não bloqueia
      return (data ?? [])[0] ?? null;
    },
  });
  return {
    loaded: isSuccess,
    status: data?.license_status ?? "active",
    daysLeft: data?.days_left ?? null,
    expiresAt: data?.expires_at ?? null,
    ok: data ? data.license_ok : true,
    isPlatformAdmin: !!data?.is_platform_admin,
    companyName: data?.company_name ?? "",
  };
}
