import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

// Cria uma empresa (já com o conteúdo padrão) e convida o administrador dela. Só o administrador da plataforma.
export const platformCreateCompany = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: { name: string; adminEmail: string; days: number | null; maxUsers: number | null }) => {
    if (!d?.name || d.name.trim().length < 2) throw new Error("Informe o nome da empresa");
    if (!d?.adminEmail || !/.+@.+\..+/.test(d.adminEmail)) throw new Error("E-mail do administrador inválido");
    return { name: d.name.trim(), adminEmail: d.adminEmail.trim().toLowerCase(), days: d.days, maxUsers: d.maxUsers };
  })
  .handler(async ({ data, context }) => {
    const { data: isAdmin, error: ae } = await context.supabase.rpc("platform_is_admin");
    if (ae) throw new Error(ae.message);
    if (!isAdmin) throw new Error("Apenas o administrador da plataforma pode criar empresas");

    const { data: companyId, error: ce } = await context.supabase.rpc("platform_create_company", {
      _name: data.name, _days: data.days, _max_users: data.maxUsers,
    });
    if (ce) throw new Error(ce.message);

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: inv, error: ie } = await supabaseAdmin
      .from("invitations")
      .insert({ company_id: companyId as string, email: data.adminEmail, role: "admin" })
      .select("id, token")
      .single();
    if (ie) throw new Error(ie.message);

    const origin = process.env.SITE_URL || process.env.VITE_SITE_URL || "";
    const { error: mailErr } = await supabaseAdmin.auth.admin.inviteUserByEmail(data.adminEmail, {
      data: { invitation_token: inv.token, company_id: companyId, role: "admin" },
      redirectTo: origin ? `${origin}/auth` : undefined,
    });
    if (mailErr) console.warn("[platformCreateCompany] inviteUserByEmail:", mailErr.message);
    return { ok: true, companyId: companyId as string, emailSent: !mailErr };
  });
