// Permissões por usuário (como no XLAB). O papel serve de modelo; o administrador pode personalizar cada usuário.
export type Role = "admin" | "recepcao" | "tecnico" | "bioquimico";

export const PERMISSION_GROUPS: { title: string; items: { key: string; label: string }[] }[] = [
  { title: "Pedidos", items: [
    { key: "pedidos.ver", label: "Ver pedidos" },
    { key: "pedidos.criar", label: "Criar pedido" },
    { key: "pedidos.editar", label: "Editar pedido (exames, cancelar)" },
    { key: "pedidos.excluir", label: "Excluir pedido" },
  ] },
  { title: "Fluxo do laboratório", items: [
    { key: "coleta.usar", label: "Coleta" },
    { key: "resultados.lancar", label: "Lançar resultados" },
    { key: "resultados.liberar", label: "Liberar e assinar resultados / laudo" },
    { key: "apoio.usar", label: "Envio ao apoio" },
  ] },
  { title: "Relatórios e financeiro", items: [
    { key: "diario.ver", label: "Diário" },
    { key: "financeiro.ver", label: "Financeiro (painel)" },
    { key: "financeiro.faturamento", label: "Convênios, lotes e relatório de faturamento" },
  ] },
  { title: "Cadastros", items: [
    { key: "cadastros.pacientes", label: "Pacientes" },
    { key: "cadastros.medicos", label: "Médicos" },
    { key: "cadastros.convenios", label: "Convênios" },
    { key: "cadastros.exames", label: "Exames e grupos de exames" },
    { key: "cadastros.outros", label: "Unidades, tabelas de preço, textos-modelo e laboratórios de apoio" },
  ] },
];

export const ALL_PERMISSIONS: string[] = PERMISSION_GROUPS.flatMap((g) => g.items.map((i) => i.key));

const BASE = ["pedidos.ver", "pedidos.criar", "coleta.usar", "apoio.usar", "diario.ver",
  "cadastros.pacientes", "cadastros.medicos", "cadastros.convenios", "cadastros.exames", "cadastros.outros"];

// Modelo de cada papel = o que o papel já podia fazer antes das permissões por usuário.
export const ROLE_TEMPLATES: Record<Role, string[]> = {
  admin: ALL_PERMISSIONS,
  recepcao: [...BASE, "pedidos.editar", "pedidos.excluir", "financeiro.ver"],
  tecnico: [...BASE, "resultados.lancar"],
  bioquimico: [...BASE, "resultados.lancar", "resultados.liberar"],
};

export function templateFor(roles: Role[]): string[] {
  const set = new Set<string>();
  for (const r of roles) for (const p of ROLE_TEMPLATES[r] ?? []) set.add(p);
  return ALL_PERMISSIONS.filter((p) => set.has(p));
}

/** Administrador: tudo. Com permissões personalizadas: só elas. Senão: o modelo do papel. */
export function resolvePermissions(roles: Role[], custom: string[] | null | undefined): string[] {
  if (roles.includes("admin")) return ALL_PERMISSIONS;
  return custom ? custom.filter((p) => ALL_PERMISSIONS.includes(p)) : templateFor(roles);
}

// Qual permissão cada tela exige (o mais específico primeiro). Telas só de administrador ficam fora.
export const ROUTE_PERMISSIONS: [string, string][] = [
  ["/pedidos/novo", "pedidos.criar"],
  ["/pedidos", "pedidos.ver"],
  ["/consulta", "pedidos.ver"],
  ["/coleta", "coleta.usar"],
  ["/resultados", "resultados.lancar"],
  ["/liberacao", "resultados.liberar"],
  ["/apoio", "apoio.usar"],
  ["/diario", "diario.ver"],
  ["/financeiro/convenios", "financeiro.faturamento"],
  ["/financeiro/lotes", "financeiro.faturamento"],
  ["/financeiro/relatorio", "financeiro.faturamento"],
  ["/financeiro", "financeiro.ver"],
  ["/cadastros/pacientes", "cadastros.pacientes"],
  ["/cadastros/medicos", "cadastros.medicos"],
  ["/cadastros/convenios", "cadastros.convenios"],
  ["/cadastros/exames", "cadastros.exames"],
  ["/cadastros/grupos-exames", "cadastros.exames"],
  ["/cadastros/unidades", "cadastros.outros"],
  ["/cadastros/tabelas-preco", "cadastros.outros"],
  ["/cadastros/textos-modelo", "cadastros.outros"],
  ["/cadastros/laboratorios-apoio", "cadastros.outros"],
];

export function permissionForPath(pathname: string): string | null {
  for (const [prefix, perm] of ROUTE_PERMISSIONS) {
    if (pathname === prefix || pathname.startsWith(prefix + "/")) return perm;
  }
  return null;
}
