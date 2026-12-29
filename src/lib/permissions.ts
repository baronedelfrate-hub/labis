// Permissões por papel. O administrador de cada empresa edita o que cada papel pode fazer (tela Papéis e permissões).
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

// Modelo padrão de cada papel (vale enquanto a empresa não gravar uma lista própria).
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

/**
 * Administrador: tudo. Demais papéis: para cada papel vale a lista gravada pela empresa (role_permissions);
 * papel sem lista gravada usa o modelo padrão. Com vários papéis, vale a soma.
 */
export function resolvePermissions(roles: Role[], saved: { role: Role; permissions: string[] }[] | null | undefined): string[] {
  if (roles.includes("admin")) return ALL_PERMISSIONS;
  const set = new Set<string>();
  for (const r of roles) {
    const row = (saved ?? []).find((x) => x.role === r);
    for (const p of row ? row.permissions : ROLE_TEMPLATES[r] ?? []) set.add(p);
  }
  return ALL_PERMISSIONS.filter((p) => set.has(p));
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
