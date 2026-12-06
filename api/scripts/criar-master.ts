/**
 * Cria (ou atualiza a senha de) um login do master geral da
 * plataforma em plataforma_admins.
 *
 * Uso (na pasta api/, com o .env preenchido):
 *   npm run criar-master -- <usuario> <email> <senha>
 *
 * A senha nunca vai para o repositório: só o hash bcrypt é gravado.
 */
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { createClient } from '@supabase/supabase-js';

async function main(): Promise<void> {
  const [nome_usuario, email, senha] = process.argv.slice(2);
  if (!nome_usuario || !email || !senha) {
    console.error('Uso: npm run criar-master -- <usuario> <email> <senha>');
    process.exit(1);
  }
  if (senha.length < 8) {
    console.error('A senha do master deve ter pelo menos 8 caracteres.');
    process.exit(1);
  }
  const url = process.env.SUPABASE_URL ?? '';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
  if (!url || !key || key.startsWith('cole_')) {
    console.error('Preencha SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no api/.env antes.');
    process.exit(1);
  }
  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const senha_hash = await bcrypt.hash(senha, 10);
  const { data, error } = await supabase
    .from('plataforma_admins')
    .upsert({ nome_usuario, email, senha_hash }, { onConflict: 'nome_usuario' })
    .select('id, nome_usuario, email, criado_em')
    .single();
  if (error) {
    console.error('Erro ao gravar o master:', error.message);
    process.exit(1);
  }
  console.log(`Master criado/atualizado: ${data.nome_usuario} <${data.email}> (id ${data.id})`);
  console.log('Agora entre em /master no site com esse usuário e senha.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
