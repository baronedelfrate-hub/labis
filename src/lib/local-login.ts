// Usuários sem e-mail ("estilo Windows"): o login é "usuario" + código do laboratório (endereço do portal).
// Internamente o Supabase Auth exige um e-mail, então usamos um endereço interno que nunca recebe mensagem.
export const LOCAL_DOMAIN_SUFFIX = ".dflab.local";
export const localEmail = (username: string, labCode: string) =>
  `${username.trim().toLowerCase()}@${labCode.trim().toLowerCase()}${LOCAL_DOMAIN_SUFFIX}`;
export const isLocalEmail = (email: string | null | undefined) => (email ?? "").endsWith(LOCAL_DOMAIN_SUFFIX);
export const localUsername = (email: string) => email.split("@")[0];
