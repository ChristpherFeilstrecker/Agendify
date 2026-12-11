import bcrypt from 'bcryptjs';
import { db } from './empresaService';
import { env } from '../config/env';
import { badRequest } from '../utils/errors';
import { normalizarWhatsapp } from '../utils/phoneDates';
import { primeiroMesPagoCalculado } from './assinaturaService';

export const SLUGS_RESERVADOS = new Set([
  'admin', 'master', 'api', 'servicos', 'agendamento', 'meus-agendamentos', 'login', 'health', 'redefinir-senha', 'cadastro', 'representantes',
]);

export function gerarSlug(nome: string): string {
  return nome
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

export interface DadosCadastroEmpresa {
  tipo?: 'agendamento' | 'turmas' | 'loja' | 'comercio';
  nome_exibicao: string;
  slug?: string;
  plano: 'basico' | 'intermediario' | 'completo';
  whatsapp_telefone?: string | null;
  teste_meses: number;
  site_adicional?: boolean;
  atendente_ia?: boolean;
  dominio_tipo?: 'plinweb' | 'proprio';
  dominio?: string;
  tema_site?: 'a' | 'c' | 'd' | 'e';
  extras?: { produtos?: boolean; turmas?: boolean };
  master: { nome_usuario: string; email: string; senha: string };
}

/** Cria a empresa e o usuário master dela (usado pelo Master e pelo autocadastro público). */
export async function criarEmpresaComMaster(dados: DadosCadastroEmpresa) {
  const slug = gerarSlug(dados.slug?.trim() ? dados.slug : dados.nome_exibicao);
  if (!slug || !/^[a-z0-9][a-z0-9-]*$/.test(slug)) throw badRequest('Endereço inválido: use letras, números e hífens');
  if (SLUGS_RESERVADOS.has(slug)) throw badRequest('Este endereço é reservado do sistema, escolha outro');
  let whatsapp: string | null = null;
  if (dados.whatsapp_telefone) {
    whatsapp = normalizarWhatsapp(dados.whatsapp_telefone);
    if (!whatsapp) throw badRequest('WhatsApp inválido: informe DDD + número');
  }
  // Regra dos módulos: Básico = só o tipo principal; Intermediário = principal
  // + 1 serviço adicional; Completo = todos. Pedido fora da regra é cortado.
  const extrasPedidos = { produtos: dados.extras?.produtos === true, turmas: dados.extras?.turmas === true };
  // Grava os dois interruptores explicitamente: quem não marca nada entra só
  // com o serviço principal (sem cair no comportamento antigo de produtos ligado).
  const extras: { produtos?: boolean; turmas?: boolean } = {};
  if (dados.plano === 'completo') {
    extras.produtos = extrasPedidos.produtos;
    extras.turmas = extrasPedidos.turmas;
  } else if (dados.plano === 'intermediario') {
    extras.turmas = extrasPedidos.turmas && dados.tipo !== 'turmas';
    extras.produtos = !extras.turmas && extrasPedidos.produtos;
  }
  const primeiroMesPago = primeiroMesPagoCalculado(new Date(), dados.teste_meses);
  const baseInsert = {
    slug,
    nome_exibicao: dados.nome_exibicao,
    plano: dados.plano,
    whatsapp_telefone: whatsapp,
    teste_meses: dados.teste_meses,
    primeiro_mes_pago: primeiroMesPago,
    cor_primaria: '#7C3AED',
    cor_secundaria: '#EC4899',
    ...(dados.site_adicional ? { site_adicional_ativo: true, site_ativado_em: new Date().toISOString() } : {}),
    ...(dados.atendente_ia ? { atendente_ia_ativo: true } : {}),
    ...(Object.keys(extras).length ? { extras } : {}),
    ...(dados.dominio && dados.dominio_tipo ? { dominio: dados.dominio, dominio_tipo: dados.dominio_tipo, dominio_pendente: dados.dominio_tipo === 'plinweb', dominio_contratado_em: new Date().toISOString() } : {}),
  };
  let { data: empresa, error } = await db()
    .from('empresas')
    .insert({ ...baseInsert, tipo: dados.tipo ?? 'agendamento' })
    .select('id, slug, nome_exibicao, plano, whatsapp_telefone, teste_meses, primeiro_mes_pago, criado_em')
    .single();
  if (error && (dados.tipo === 'turmas' || dados.tipo === 'loja')) {
    // Script 66 ainda não rodado (constraint antiga): turmas/loja nascem
    // como agendamento e o tipo é corrigido quando o script rodar.
    const retry = await db().from('empresas').insert({ ...baseInsert, tipo: 'agendamento' }).select('id, slug, nome_exibicao, plano, whatsapp_telefone, teste_meses, primeiro_mes_pago, criado_em').single();
    empresa = retry.data; error = retry.error;
  }
  if (error && Object.keys(extras).length && ((error as { code?: string }).code === 'PGRST204' || (error as { code?: string }).code === '42703')) {
    const { extras: _extras, ...semExtras } = baseInsert as Record<string, unknown>;
    ({ data: empresa, error } = await db().from('empresas').insert({ ...semExtras, tipo: dados.tipo ?? 'agendamento' }).select('id, slug, nome_exibicao, plano, whatsapp_telefone, teste_meses, primeiro_mes_pago, criado_em').single());
  }
  if (error && ((error as { code?: string }).code === 'PGRST204' || (error as { code?: string }).code === '42703')) {
    // Coluna tipo ainda não existe (script 50 pendente): cadastra sem ela.
    ({ data: empresa, error } = await db()
      .from('empresas')
      .insert(baseInsert)
      .select('id, slug, nome_exibicao, plano, whatsapp_telefone, teste_meses, primeiro_mes_pago, criado_em')
      .single());
  }
  if (error) {
    if ((error as { code?: string }).code === '23505') {
      throw badRequest('Este endereço já está em uso por outra empresa. Escolha outro endereço.');
    }
    throw error;
  }
  if (!empresa) throw new Error('Falha ao criar empresa');
  const senha_hash = await bcrypt.hash(dados.master.senha, 10);
  const { data: master, error: masterError } = await db()
    .from('usuarios_admin')
    .insert({
      empresa_id: empresa.id,
      nome_usuario: dados.master.nome_usuario,
      email: dados.master.email,
      senha_hash,
      papel: 'master',
      pode_ver_outros_profissionais: true,
      pode_ver_financeiro: true,
    })
    .select('id, nome_usuario, email, papel')
    .single();
  if (masterError) {
    // Sem master a empresa fica órfã: desfaz a criação.
    await db().from('empresas').delete().eq('id', empresa.id);
    throw masterError;
  }
  if (dados.site_adicional) {
    const { error: erroTema } = await db()
      .from('sites_empresa')
      .upsert({ empresa_id: empresa.id, tema: dados.tema_site ?? (dados.tipo === 'turmas' ? 'e' : 'a'), atualizado_em: new Date().toISOString() }, { onConflict: 'empresa_id' });
    if (erroTema && erroTema.code !== '42703' && erroTema.code !== 'PGRST204') throw erroTema;
  }
  // Boas-vindas no WhatsApp da empresa (além do e-mail): confirma o cadastro
  // e manda os links de acesso pelo número da plataforma. Best-effort: se a
  // fila da plataforma ainda não existir (script 27), o cadastro segue normal.
  try {
    const telefone = (empresa.whatsapp_telefone ?? '').replace(/\D/g, '');
    if (telefone) {
      await db().from('plataforma_mensagens').insert({
        empresa_id: empresa.id,
        tipo: 'boas_vindas',
        competencia: 'cadastro',
        telefone_destino: telefone,
        template_nome: 'boas_vindas_empresa',
        parametros: {
          valores: [
            empresa.nome_exibicao,
            `${env.publicWebUrl}/admin/${slug}`,
            master.nome_usuario,
            `${env.publicWebUrl}/${slug}`,
          ],
        },
      });
    }
  } catch (err) {
    console.error('[cadastro] falha ao enfileirar boas-vindas WhatsApp', slug, err);
  }
  return { empresa, master, slug };
}
