import { createFileRoute, Outlet, redirect, Link, useNavigate, useLocation } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { useEffect, useState } from "react";
import { Sheet, SheetContent, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import {
  LayoutDashboard, ClipboardList, Plus, Users, Stethoscope,
  ShieldCheck, Building2, Tags, TestTubes, Layers, LogOut, ChevronRight, UserCog,
  Beaker, ClipboardCheck, CheckCheck, Search, Settings, Wallet, Landmark, Receipt, Menu, FileText, Truck, Send,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { useQueryClient } from "@tanstack/react-query";
import { useIsAdmin } from "@/hooks/useIsAdmin";
import { useMyRoles } from "@/hooks/useMyRoles";
import { usePermissions } from "@/hooks/usePermissions";
import { useLicense } from "@/hooks/useLicense";
import { permissionForPath } from "@/lib/permissions";
import { LogoFull } from "@/components/Logo";
import { useSupportSummary } from "@/hooks/useSupportReturns";
import { HelpButton } from "@/components/HelpButton";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) throw redirect({ to: "/auth" });
    return { user: data.user };
  },
  component: AuthedLayout,
});

const nav = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/pedidos", label: "Pedidos", icon: ClipboardList, perm: "pedidos.ver" },
  { to: "/consulta", label: "Consulta", icon: Search, perm: "pedidos.ver" },
  { to: "/diario", label: "Diário", icon: FileText, perm: "diario.ver" },
  { to: "/pedidos/novo", label: "Novo pedido", icon: Plus, highlight: true, perm: "pedidos.criar" },
];

const workflow = [
  { to: "/coleta", label: "Coleta", icon: Beaker, perm: "coleta.usar" },
  { to: "/resultados", label: "Resultados", icon: ClipboardCheck, perm: "resultados.lancar" },
  { to: "/liberacao", label: "Liberação", icon: CheckCheck, perm: "resultados.liberar" },
  { to: "/apoio", label: "Envio ao apoio", icon: Send, perm: "apoio.usar" },
];

const cadastros = [
  { to: "/cadastros/pacientes", label: "Pacientes", icon: Users, perm: "cadastros.pacientes" },
  { to: "/cadastros/medicos", label: "Médicos", icon: Stethoscope, perm: "cadastros.medicos" },
  { to: "/cadastros/convenios", label: "Convênios", icon: ShieldCheck, perm: "cadastros.convenios" },
  { to: "/cadastros/unidades", label: "Unidades", icon: Building2, perm: "cadastros.outros" },
  { to: "/cadastros/tabelas-preco", label: "Tabelas de preço", icon: Tags, perm: "cadastros.outros" },
  { to: "/cadastros/exames", label: "Exames", icon: TestTubes, perm: "cadastros.exames" },
  { to: "/cadastros/grupos-exames", label: "Grupos de exames", icon: Layers, perm: "cadastros.exames" },
  { to: "/cadastros/textos-modelo", label: "Textos-modelo", icon: FileText, perm: "cadastros.outros" },
  { to: "/cadastros/laboratorios-apoio", label: "Laboratórios de apoio", icon: Truck, perm: "cadastros.outros" },
];

function AuthedLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const qc = useQueryClient();
  const [email, setEmail] = useState<string>("");
  const [menuOpen, setMenuOpen] = useState(false);
  const isAdmin = useIsAdmin();
  const myRoles = useMyRoles();
  const perms = usePermissions();
  const license = useLicense();
  const support = useSupportSummary();

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setEmail(data.user?.email ?? ""));
  }, []);

  // Fecha a gaveta do menu ao navegar (celular)
  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  const signOut = async () => {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  };

  const neededPerm = permissionForPath(location.pathname);
  const isActive = (to: string) => location.pathname === to || (to !== "/dashboard" && location.pathname.startsWith(to));

  const sidebar = (
      <div className="flex h-full w-full flex-col bg-sidebar text-sidebar-foreground">
        <div className="px-4 py-4 flex items-center gap-2 border-b border-sidebar-border">
          <LogoFull dark height={48} />
        </div>
        <nav className="flex-1 overflow-y-auto px-2 py-3 space-y-1 text-sm">
          {nav.filter(item => !item.perm || perms.can(item.perm)).map(item => (
            <Link key={item.to} to={item.to} className={cn(
              "flex items-center gap-2 px-3 py-2 rounded-md transition-colors",
              isActive(item.to) ? "bg-sidebar-accent text-sidebar-accent-foreground" : "hover:bg-sidebar-accent/60",
              item.highlight && !isActive(item.to) && "text-sidebar-primary",
            )}>
              <item.icon className="size-4" />{item.label}
            </Link>
          ))}
          <div className="pt-4 pb-1 px-3 text-[11px] uppercase tracking-wider text-sidebar-foreground/50">Fluxo</div>
          {workflow.map(item => {
            if (item.perm && !perms.can(item.perm)) return null;
            return (
              <Link key={item.to} to={item.to} className={cn(
                "flex items-center gap-2 px-3 py-2 rounded-md transition-colors",
                isActive(item.to) ? "bg-sidebar-accent text-sidebar-accent-foreground" : "hover:bg-sidebar-accent/60",
              )}>
                <item.icon className="size-4" />{item.label}
                {item.to === "/apoio" && support.late > 0 && (
                  <span className="ml-auto rounded-full bg-red-600 px-1.5 text-[10px] font-semibold text-white" aria-label={`${support.late} exames de apoio atrasados`}>{support.late}</span>
                )}
                {isActive(item.to) && <ChevronRight className={cn("size-3.5 opacity-60", !(item.to === "/apoio" && support.late > 0) && "ml-auto")} />}
              </Link>
            );
          })}
          {(perms.can("financeiro.ver") || perms.can("financeiro.faturamento")) && (
            <>
              <div className="pt-4 pb-1 px-3 text-[11px] uppercase tracking-wider text-sidebar-foreground/50">Financeiro</div>
              {[
                { to: "/financeiro", label: "Dashboard", icon: Wallet, show: perms.can("financeiro.ver") },
                { to: "/financeiro/convenios", label: "Convênios", icon: Landmark, show: perms.can("financeiro.faturamento") },
                { to: "/financeiro/lotes", label: "Lotes", icon: Receipt, show: perms.can("financeiro.faturamento") },
                { to: "/financeiro/relatorio", label: "Relatório de faturamento", icon: FileText, show: perms.can("financeiro.faturamento") },
              ].filter(i => i.show).map(item => (
                <Link key={item.to} to={item.to} className={cn(
                  "flex items-center gap-2 px-3 py-2 rounded-md transition-colors",
                  isActive(item.to) ? "bg-sidebar-accent text-sidebar-accent-foreground" : "hover:bg-sidebar-accent/60",
                )}>
                  <item.icon className="size-4" />{item.label}
                  {isActive(item.to) && <ChevronRight className="ml-auto size-3.5 opacity-60" />}
                </Link>
              ))}
            </>
          )}
          <div className="pt-4 pb-1 px-3 text-[11px] uppercase tracking-wider text-sidebar-foreground/50">Cadastros</div>

          {cadastros.filter(item => perms.can(item.perm)).map(item => (
            <Link key={item.to} to={item.to} className={cn(
              "flex items-center gap-2 px-3 py-2 rounded-md transition-colors",
              isActive(item.to) ? "bg-sidebar-accent text-sidebar-accent-foreground" : "hover:bg-sidebar-accent/60",
            )}>
              <item.icon className="size-4" />{item.label}
              {isActive(item.to) && <ChevronRight className="ml-auto size-3.5 opacity-60" />}
            </Link>
          ))}
          {isAdmin && (
            <>
              <Link to="/cadastros/usuarios" className={cn(
                "flex items-center gap-2 px-3 py-2 rounded-md transition-colors",
                isActive("/cadastros/usuarios") ? "bg-sidebar-accent text-sidebar-accent-foreground" : "hover:bg-sidebar-accent/60",
              )}>
                <UserCog className="size-4" />Usuários
                {isActive("/cadastros/usuarios") && <ChevronRight className="ml-auto size-3.5 opacity-60" />}
              </Link>
              <Link to="/cadastros/permissoes" className={cn(
                "flex items-center gap-2 px-3 py-2 rounded-md transition-colors",
                isActive("/cadastros/permissoes") ? "bg-sidebar-accent text-sidebar-accent-foreground" : "hover:bg-sidebar-accent/60",
              )}>
                <ShieldCheck className="size-4" />Papéis e permissões
                {isActive("/cadastros/permissoes") && <ChevronRight className="ml-auto size-3.5 opacity-60" />}
              </Link>
              <Link to="/configuracoes" className={cn(
                "flex items-center gap-2 px-3 py-2 rounded-md transition-colors",
                isActive("/configuracoes") ? "bg-sidebar-accent text-sidebar-accent-foreground" : "hover:bg-sidebar-accent/60",
              )}>
                <Settings className="size-4" />Configurações
                {isActive("/configuracoes") && <ChevronRight className="ml-auto size-3.5 opacity-60" />}
              </Link>
              {license.isPlatformAdmin && (
                <Link to="/plataforma" className={cn(
                  "flex items-center gap-2 px-3 py-2 rounded-md transition-colors",
                  isActive("/plataforma") ? "bg-sidebar-accent text-sidebar-accent-foreground" : "hover:bg-sidebar-accent/60",
                )}>
                  <Building2 className="size-4" />Empresas (plataforma)
                  {isActive("/plataforma") && <ChevronRight className="ml-auto size-3.5 opacity-60" />}
                </Link>
              )}
            </>
          )}
        </nav>
        <div className="p-3 border-t border-sidebar-border">
          <div className="text-xs text-sidebar-foreground/70 mb-2 truncate">{email}</div>
          <Button variant="secondary" size="sm" className="w-full justify-start" onClick={signOut}>
            <LogOut className="size-4 mr-2" />Sair
          </Button>
        </div>
      </div>
  );

  return (
    <div className="min-h-screen flex bg-background">
      {/* Computador: menu fixo na lateral */}
      <aside className="hidden md:flex w-60 shrink-0 sticky top-0 h-screen print:hidden">{sidebar}</aside>

      {/* Celular: menu em gaveta, aberto pelo botão ☰ */}
      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent side="left" className="w-64 max-w-[80vw] border-0 bg-sidebar p-0 text-sidebar-foreground md:hidden [&>button]:text-sidebar-foreground">
          <SheetTitle className="sr-only">Menu</SheetTitle>
          <SheetDescription className="sr-only">Navegação do sistema</SheetDescription>
          {sidebar}
        </SheetContent>
      </Sheet>

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="md:hidden print:hidden sticky top-0 z-30 flex items-center gap-2 border-b border-sidebar-border bg-sidebar px-3 pb-2 pt-[calc(0.5rem+env(safe-area-inset-top))] text-sidebar-foreground">
          <Button variant="ghost" size="icon" className="text-sidebar-foreground hover:bg-sidebar-accent" onClick={() => setMenuOpen(true)} aria-label="Abrir menu">
            <Menu className="size-5" />
          </Button>
          <LogoFull dark height={36} />
        </header>
        <main className="flex-1 min-w-0 overflow-x-hidden pb-20 print:pb-0">
          {license.loaded && license.ok && license.daysLeft !== null && (license.status === "trial" || license.daysLeft <= 7) && (
            <div role="status" className="border-b border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-900 print:hidden">
              {license.status === "trial" ? "Período de teste" : "Licença"}: restam {license.daysLeft} dia(s). Para continuar usando depois, fale com o suporte.
            </div>
          )}
          {license.loaded && !license.ok ? (
            <div className="p-8">
              <div className="mx-auto max-w-md rounded-md border bg-card p-6 text-center text-sm text-muted-foreground">
                <div className="mb-1 text-base font-semibold text-foreground">{license.status === "suspended" ? "Licença suspensa" : "Licença expirada"}</div>
                O acesso de {license.companyName || "sua empresa"} está bloqueado. Entre em contato com o suporte para regularizar. Seus dados continuam guardados.
                <div className="mt-4"><Button variant="outline" onClick={signOut}>Sair</Button></div>
              </div>
            </div>
          ) : perms.ready && neededPerm && !perms.can(neededPerm) ? (
            <div className="p-8">
              <div className="mx-auto max-w-md rounded-md border bg-card p-6 text-center text-sm text-muted-foreground">
                <div className="mb-1 text-base font-semibold text-foreground">Sem permissão</div>
                Seu usuário não tem acesso a esta tela. Fale com o administrador do laboratório.
              </div>
            </div>
          ) : (
            <Outlet />
          )}
        </main>
        <HelpButton />
      </div>
    </div>
  );
}
