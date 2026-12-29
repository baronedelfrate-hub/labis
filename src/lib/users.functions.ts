import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { LOCAL_DOMAIN_SUFFIX, localEmail } from "@/lib/local-login";

type Role = "admin" | "recepcao" | "tecnico" | "bioquimico";

async function assertAdmin(ctx: { supabase: any; userId: string }) {
  const { data, error } = await ctx.supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", ctx.userId)
    .eq("role", "admin")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Apenas administradores podem executar esta ação");
}

async function getCompanyId(ctx: { supabase: any; userId: string }): Promise<string> {
  const { data, error } = await ctx.supabase
    .from("profiles")
    .select("company_id")
    .eq("id", ctx.userId)
    .single();
  if (error) throw new Error(error.message);
  return data.company_id as string;
}


// Quantos administradores ativos a empresa tem. user_roles não tem relação direta com profiles
// (as duas apontam para auth.users), então a contagem é feita em duas consultas.
async function countActiveAdmins(ctx: { supabase: any }, companyId: string): Promise<number> {
  const { data: profs, error: pe } = await ctx.supabase
    .from("profiles").select("id").eq("company_id", companyId).eq("active", true);
  if (pe) throw new Error(pe.message);
  const ids = (profs ?? []).map((p: { id: string }) => p.id);
  if (!ids.length) return 0;
  const { data: admins, error: ae } = await ctx.supabase
    .from("user_roles").select("user_id").eq("role", "admin").in("user_id", ids);
  if (ae) throw new Error(ae.message);
  return admins?.length ?? 0;
}


async function assertUserLimit(ctx: { supabase: any }, companyId: string, ignoreEmail?: string) {
  const { data: comp } = await ctx.supabase.from("companies").select("max_users").eq("id", companyId).maybeSingle();
  const maxUsers = (comp as { max_users?: number | null } | null)?.max_users ?? null;
  if (maxUsers === null) return;
  const { count: activeUsers } = await ctx.supabase.from("profiles").select("id", { count: "exact", head: true }).eq("company_id", companyId).eq("active", true);
  let q = ctx.supabase.from("invitations").select("id", { count: "exact", head: true }).eq("company_id", companyId).eq("status", "pending");
  if (ignoreEmail) q = q.not("email", "ilike", ignoreEmail);
  const { count: pending } = await q;
  if ((activeUsers ?? 0) + (pending ?? 0) >= maxUsers) {
    throw new Error(`Limite de ${maxUsers} usuários da licença atingido. Fale com o suporte para ampliar.`);
  }
}

// List users of current company (profiles + roles) and pending invitations
export const listCompanyUsers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    // Tudo que não depende de outra coisa roda ao mesmo tempo (antes era uma consulta por vez, e o e-mail de
    // cada usuário era buscado em fila: a tela ficava lenta).
    const [, companyId] = await Promise.all([assertAdmin(context), getCompanyId(context)]);

    const [profRes, invRes, { supabaseAdmin }] = await Promise.all([
      context.supabase.from("profiles").select("id, full_name, active, company_id").eq("company_id", companyId),
      context.supabase.from("invitations").select("id, email, role, status, expires_at, created_at")
        .eq("company_id", companyId).order("created_at", { ascending: false }),
      import("@/integrations/supabase/client.server"),
    ]);
    if (profRes.error) throw new Error(profRes.error.message);
    if (invRes.error) throw new Error(invRes.error.message);
    const profiles = profRes.data as any[];
    const invites = invRes.data;
    const ids = (profiles ?? []).map((p: any) => p.id);

    const [rolesRes, emailPairs] = await Promise.all([
      ids.length ? context.supabase.from("user_roles").select("user_id, role").in("user_id", ids) : Promise.resolve({ data: [], error: null }),
      Promise.all(ids.map(async (id: string) => {
        const { data } = await supabaseAdmin.auth.admin.getUserById(id);
        return [id, data?.user?.email ?? ""] as const;
      })),
    ]);
    if (rolesRes.error) throw new Error(rolesRes.error.message);
    const roles = rolesRes.data as { user_id: string; role: string }[];
    const emails: Record<string, string> = Object.fromEntries(emailPairs);

    const rolesByUser: Record<string, Role> = {};
    for (const r of roles ?? []) rolesByUser[r.user_id] = r.role as Role;

    return {
      users: (profiles ?? []).map((p: any) => ({
        id: p.id,
        full_name: p.full_name,
        email: emails[p.id] ?? "",
        role: rolesByUser[p.id] ?? null,
        active: p.active,
      })),
      invitations: invites ?? [],
    };
  });

export const inviteUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: { email: string; role: Role }) => {
    if (!d?.email || !/.+@.+\..+/.test(d.email)) throw new Error("E-mail inválido");
    if (!["admin", "recepcao", "tecnico", "bioquimico"].includes(d.role)) throw new Error("Papel inválido");
    return { email: d.email.trim().toLowerCase(), role: d.role };
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const companyId = await getCompanyId(context);

    await assertUserLimit(context, companyId, data.email);

    // Prevent inviting an email that already belongs to a user of any company (basic check by auth)
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Upsert-like: revoke any existing pending invite for same email in this company, then insert
    await context.supabase
      .from("invitations")
      .update({ status: "revoked" })
      .eq("company_id", companyId)
      .eq("status", "pending")
      .ilike("email", data.email);

    const { data: inv, error } = await context.supabase
      .from("invitations")
      .insert({
        company_id: companyId,
        email: data.email,
        role: data.role,
        invited_by: context.userId,
      })
      .select("id, token")
      .single();
    if (error) throw new Error(error.message);

    // Send Supabase Auth invite email
    const origin = process.env.SITE_URL || process.env.VITE_SITE_URL || "";
    const redirectTo = origin ? `${origin}/auth` : undefined;
    const { error: mailErr } = await supabaseAdmin.auth.admin.inviteUserByEmail(data.email, {
      data: { invitation_token: inv.token, company_id: companyId, role: data.role },
      redirectTo,
    });
    if (mailErr) {
      // If email already registered, Supabase returns error. Keep invitation record for the trigger.
      console.warn("[inviteUser] inviteUserByEmail:", mailErr.message);
    }
    return { ok: true, invitationId: inv.id };
  });

export const resendInvitation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: { invitationId: string }) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const companyId = await getCompanyId(context);
    const { data: inv, error } = await context.supabase
      .from("invitations")
      .select("id, email, role, token, status, company_id")
      .eq("id", data.invitationId)
      .single();
    if (error) throw new Error(error.message);
    if (inv.company_id !== companyId) throw new Error("Convite de outra empresa");
    if (inv.status !== "pending") throw new Error("Convite não está pendente");

    // Extend expiration
    await context.supabase
      .from("invitations")
      .update({ expires_at: new Date(Date.now() + 7 * 86400_000).toISOString() })
      .eq("id", inv.id);

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const origin = process.env.SITE_URL || process.env.VITE_SITE_URL || "";
    const redirectTo = origin ? `${origin}/auth` : undefined;
    const { error: mailErr } = await supabaseAdmin.auth.admin.inviteUserByEmail(inv.email, {
      data: { invitation_token: inv.token, company_id: companyId, role: inv.role },
      redirectTo,
    });
    if (mailErr) console.warn("[resendInvitation]", mailErr.message);
    return { ok: true };
  });

export const revokeInvitation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: { invitationId: string }) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const companyId = await getCompanyId(context);
    const { error } = await context.supabase
      .from("invitations")
      .update({ status: "revoked" })
      .eq("id", data.invitationId)
      .eq("company_id", companyId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const changeUserRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: { userId: string; role: Role }) => {
    if (!["admin", "recepcao", "tecnico", "bioquimico"].includes(d.role)) throw new Error("Papel inválido");
    return d;
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const companyId = await getCompanyId(context);

    // Target must be in same company
    const { data: target, error: te } = await context.supabase
      .from("profiles")
      .select("id, company_id")
      .eq("id", data.userId)
      .single();
    if (te) throw new Error(te.message);
    if (target.company_id !== companyId) throw new Error("Usuário de outra empresa");

    // If demoting the only admin, block
    if (data.role !== "admin") {
      const { data: current } = await context.supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", data.userId)
        .maybeSingle();
      if (current?.role === "admin") {
        if ((await countActiveAdmins(context, companyId)) <= 1) {
          throw new Error("Não é possível remover o único administrador da empresa");
        }
      }
    }

    // Replace role (one role per user in this app)
    const { error: de } = await context.supabase.from("user_roles").delete().eq("user_id", data.userId);
    if (de) throw new Error(de.message);
    const { error: ie } = await context.supabase.from("user_roles").insert({ user_id: data.userId, role: data.role });
    if (ie) throw new Error(ie.message);
    return { ok: true };
  });

export const setUserActive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: { userId: string; active: boolean }) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const companyId = await getCompanyId(context);
    if (data.userId === context.userId && !data.active) {
      throw new Error("Você não pode desativar a si mesmo");
    }

    const { data: target, error: te } = await context.supabase
      .from("profiles")
      .select("id, company_id, active")
      .eq("id", data.userId)
      .single();
    if (te) throw new Error(te.message);
    if (target.company_id !== companyId) throw new Error("Usuário de outra empresa");

    // Block deactivating the last active admin
    if (!data.active) {
      const { data: current } = await context.supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", data.userId)
        .maybeSingle();
      if (current?.role === "admin") {
        if ((await countActiveAdmins(context, companyId)) <= 1) {
          throw new Error("Não é possível desativar o único administrador da empresa");
        }
      }
    }

    const { error } = await context.supabase
      .from("profiles")
      .update({ active: data.active })
      .eq("id", data.userId);
    if (error) throw new Error(error.message);

    // Also ban/unban the auth user so sessions can't operate
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin.auth.admin.updateUserById(data.userId, {
      ban_duration: data.active ? "none" : "876000h",
    });

    return { ok: true };
  });


// Cria um usuário sem e-mail: nome de usuário + senha definidos pelo administrador.
export const createLocalUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: { username: string; fullName: string; password: string; role: Role }) => {
    const username = (d?.username ?? "").trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,30}$/.test(username)) throw new Error("Usuário: 3 a 30 caracteres, só letras, números, ponto, hífen e sublinhado");
    if (!d.fullName || d.fullName.trim().length < 2) throw new Error("Informe o nome da pessoa");
    if (!d.password || d.password.length < 6) throw new Error("A senha precisa ter ao menos 6 caracteres");
    if (!["admin", "recepcao", "tecnico", "bioquimico"].includes(d.role)) throw new Error("Papel inválido");
    return { username, fullName: d.fullName.trim(), password: d.password, role: d.role };
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const companyId = await getCompanyId(context);
    const { data: comp, error: ce } = await context.supabase.from("companies").select("login_code").eq("id", companyId).maybeSingle();
    if (ce) throw new Error(ce.message);
    const labCode = ((comp as { login_code?: string | null } | null)?.login_code ?? "").trim().toLowerCase();
    if (!labCode) throw new Error("Código da empresa não encontrado. Fale com o suporte.");
    const email = localEmail(data.username, labCode);
    await assertUserLimit(context, companyId, email);

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // O gatilho de cadastro encaixa o novo usuário na empresa pelo convite pendente deste e-mail interno
    await supabaseAdmin.from("invitations").update({ status: "revoked" }).eq("company_id", companyId).eq("status", "pending").ilike("email", email);
    const { data: inv, error: ie } = await supabaseAdmin
      .from("invitations").insert({ company_id: companyId, email, role: data.role }).select("id").single();
    if (ie) throw new Error(ie.message);

    const { error: ue } = await supabaseAdmin.auth.admin.createUser({
      email, password: data.password, email_confirm: true, user_metadata: { full_name: data.fullName },
    });
    if (ue) {
      await supabaseAdmin.from("invitations").update({ status: "revoked" }).eq("id", inv.id);
      throw new Error(/already|registered|exists/i.test(ue.message) ? "Este nome de usuário já existe neste laboratório" : ue.message);
    }
    return { ok: true, loginCode: labCode };
  });

// Define uma nova senha para um usuário sem e-mail da própria empresa.
export const setLocalUserPassword = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: { userId: string; password: string }) => {
    if (!d?.userId) throw new Error("Usuário inválido");
    if (!d.password || d.password.length < 6) throw new Error("A senha precisa ter ao menos 6 caracteres");
    return d;
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const companyId = await getCompanyId(context);
    const { data: target, error: te } = await context.supabase.from("profiles").select("id, company_id").eq("id", data.userId).single();
    if (te) throw new Error(te.message);
    if (target.company_id !== companyId) throw new Error("Usuário de outra empresa");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: u, error: ge } = await supabaseAdmin.auth.admin.getUserById(data.userId);
    if (ge || !u?.user) throw new Error("Usuário não encontrado");
    if (!(u.user.email ?? "").endsWith(LOCAL_DOMAIN_SUFFIX)) throw new Error("Só é possível redefinir aqui a senha de usuários sem e-mail");
    const { error } = await supabaseAdmin.auth.admin.updateUserById(data.userId, { password: data.password });
    if (error) throw new Error(error.message);
    return { ok: true };
  });
