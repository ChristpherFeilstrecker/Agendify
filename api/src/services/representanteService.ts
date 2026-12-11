import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { planoDe, SITE_ADICIONAL_PRECO } from '../config/planos';
import { badRequest, unauthorized } from '../utils/errors';
import { db, type Empresa } from './empresaService';
import { criarEmpresaComMaster, gerarSlug, SLUGS_RESERVADOS } from './cadastroEmpresaService';
import { primeiroMesPagoDe, situacaoAssinatura } from './assinaturaService';
import { competenciaDe } from './pagamentoService';

/** Comissão mensal prevista exibida no painel: fase vitalícia (10%). */
export const COMISSAO_PERCENTUAL = 0.1;

export interface Representante {
  id: string;
  nome: string;
  codigo: string;
  whatsapp: string | null;
  pix_chave: string | null;
  ativo: boolean;
  criado_em: string;
}

export interface ComissaoCalculada {
  competencia: string;
  tipo: 'inteira' | 'percentual';
  base: number;
  valor: number;
}

interface PagamentoBase {
  competencia: string;
  status: string;
  valor_plano: number | null;
  valor_site?: number | null;
  valor_ia?: number | null;
}

function arredondar(v: number): number {
  return Math.round(v * 100) / 100;
}

/** Base de comissão: plano + site + IA (WhatsApp é repasse, fora da base). */
export function baseComissao(p: PagamentoBase): number {
  return arredondar(Number(p.valor_plano ?? 0) + Number(p.valor_site ?? 0) + Number(p.valor_ia ?? 0));
}

/**
 * Regra do Christopher (revisada 2026-12-09): cortesia de 1 mês → os 2
 * primeiros meses pagos são inteiros do representante; cortesia de
 * 2 meses → só o 1º mês pago é inteiro. Depois: 20% por 12 meses pagos
 * e 10% para sempre. Só mensalidade CONFIRMADA gera comissão.
 */
export const COMISSAO_ANO1 = 0.2;
export const COMISSAO_VITALICIA = 0.1;

export function percentualComissao(indiceMesPago: number, testeMeses: number): number {
  const mesesInteiros = testeMeses <= 1 ? 2 : 1;
  if (indiceMesPago < mesesInteiros) return 1;
  if (indiceMesPago < mesesInteiros + 12) return COMISSAO_ANO1;
  return COMISSAO_VITALICIA;
}

export function calcularComissoes(pagamentos: PagamentoBase[], testeMeses: number): ComissaoCalculada[] {
  const pagos = pagamentos
    .filter((p) => p.status === 'confirmado' && baseComissao(p) > 0)
    .sort((a, b) => a.competencia.localeCompare(b.competencia));
  return pagos.map((p, i) => {
    const base = baseComissao(p);
    const percentual = percentualComissao(i, testeMeses);
    return {
      competencia: p.competencia,
      tipo: percentual === 1 ? ('inteira' as const) : ('percentual' as const),
      base,
      valor: arredondar(base * percentual),
    };
  });
}

/** Materializa/atualiza as comissões de uma empresa a partir dos pagamentos confirmados. */
export async function sincronizarComissoesEmpresa(empresaId: string): Promise<void> {
  const { data: empresa, error } = await db()
    .from('empresas')
    .select('id, representante_id, teste_meses')
    .eq('id', empresaId)
    .maybeSingle();
  if (error) throw error;
  if (!empresa?.representante_id) return;
  const { data: pagamentos, error: pError } = await db()
    .from('pagamentos_assinatura')
    .select('competencia, status, valor_plano, valor_site, valor_ia')
    .eq('empresa_id', empresaId);
  if (pError) throw pError;
  const calculadas = calcularComissoes((pagamentos ?? []) as PagamentoBase[], Number(empresa.teste_meses ?? 0));
  for (const c of calculadas) {
    const { error: uError } = await db()
      .from('comissoes_representante')
      .upsert(
        {
          representante_id: empresa.representante_id,
          empresa_id: empresaId,
          competencia: c.competencia,
          tipo: c.tipo,
          base: c.base,
          valor: c.valor,
        },
        { onConflict: 'representante_id,empresa_id,competencia', ignoreDuplicates: false },
      );
    if (uError) throw uError;
  }
}

async function sincronizarComissoesRepresentante(representanteId: string): Promise<void> {
  const { data: empresas, error } = await db().from('empresas').select('id').eq('representante_id', representanteId);
  if (error) throw error;
  for (const e of empresas ?? []) await sincronizarComissoesEmpresa(e.id as string);
}

// ---------- Autenticação do representante ----------

export interface RepToken {
  sub: string;
  tipo: 'representante';
  codigo: string;
}

export function assinarTokenRepresentante(rep: Representante): string {
  if (!env.jwtSecret) throw new Error('JWT_SECRET não configurado');
  const payload: RepToken = { sub: rep.id, tipo: 'representante', codigo: rep.codigo };
  return jwt.sign(payload, env.jwtSecret, { expiresIn: '12h' });
}

export function verificarTokenRepresentante(header: string | undefined): RepToken {
  const token = header?.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token || !env.jwtSecret) throw unauthorized();
  try {
    const payload = jwt.verify(token, env.jwtSecret) as RepToken;
    if (payload.tipo !== 'representante') throw unauthorized();
    return payload;
  } catch {
    throw unauthorized('Sessão expirada. Entre de novo.');
  }
}

export async function loginRepresentante(codigo: string, senha: string): Promise<{ token: string; representante: Representante }> {
  const { data, error } = await db()
    .from('representantes')
    .select('*')
    .eq('codigo', codigo.toLowerCase())
    .maybeSingle();
  if (error) throw error;
  if (!data || !data.ativo) throw unauthorized('Representante não encontrado ou desativado');
  const ok = await bcrypt.compare(senha, data.senha_hash as string);
  if (!ok) throw unauthorized('Senha incorreta');
  const representante = data as unknown as Representante;
  return { token: assinarTokenRepresentante(representante), representante };
}

// ---------- Cadastro de empresa pelo representante ----------

export async function cadastrarEmpresaPeloRepresentante(
  representanteId: string,
  dados: {
    nome_exibicao: string;
    plano: 'basico' | 'intermediario' | 'completo';
    whatsapp_telefone?: string | null;
    cortesia_meses: 1 | 2;
    site_adicional?: boolean;
    atendente_ia?: boolean;
    tema_site?: 'a' | 'c' | 'd' | 'e';
    extras?: { produtos?: boolean; turmas?: boolean };
    master: { nome_usuario: string; email: string; senha: string };
  },
) {
  if (dados.cortesia_meses !== 1 && dados.cortesia_meses !== 2) {
    throw badRequest('A cortesia do representante é de 1 ou 2 meses');
  }
  // Mesma regra do cadastro público: 2 meses só com Intermediário ou
  // Completo + site + atendente IA (IA paga desde o 1º mês); sem a IA, 1 mês.
  const cortesiaPermitida = dados.plano !== 'basico' && dados.site_adicional && dados.atendente_ia ? 2 : 1;
  const cortesia = Math.min(dados.cortesia_meses, cortesiaPermitida) as 1 | 2;
  const resultado = await criarEmpresaComMaster({
    nome_exibicao: dados.nome_exibicao,
    plano: dados.plano,
    whatsapp_telefone: dados.whatsapp_telefone,
    teste_meses: cortesia,
    site_adicional: dados.site_adicional,
    atendente_ia: dados.atendente_ia,
    tema_site: dados.tema_site,
    extras: dados.extras,
    master: dados.master,
  });
  const { error } = await db()
    .from('empresas')
    .update({ representante_id: representanteId })
    .eq('id', (resultado as { empresa: { id: string } }).empresa.id);
  if (error) throw error;
  return resultado;
}

// ---------- Painel do representante ----------

export async function painelRepresentante(representanteId: string) {
  await sincronizarComissoesRepresentante(representanteId);
  const { data: rep, error } = await db().from('representantes').select('*').eq('id', representanteId).maybeSingle();
  if (error) throw error;
  if (!rep) throw unauthorized('Representante não encontrado');
  const { data: empresas, error: eError } = await db()
    .from('empresas')
    .select('*')
    .eq('representante_id', representanteId)
    .order('criado_em', { ascending: false });
  if (eError) throw eError;
  const { data: comissoes, error: cError } = await db()
    .from('comissoes_representante')
    .select('*')
    .eq('representante_id', representanteId)
    .order('competencia', { ascending: false });
  if (cError) throw cError;

  const mesAtual = competenciaDe().slice(0, 7);
  const listaEmpresas: Array<Record<string, unknown>> = [];
  for (const e of (empresas ?? []) as Empresa[]) {
    const assinatura = await situacaoAssinatura(e);
    const primeiroPago = primeiroMesPagoDe(e);
    const emTeste = mesAtual < primeiroPago.slice(0, 7);
    const baseMensal = arredondar(
      planoDe(e.plano).precoMensal + (e.site_adicional_ativo ? SITE_ADICIONAL_PRECO : 0),
    );
    const { data: pagamentosEmpresa } = await db()
      .from('pagamentos_assinatura')
      .select('competencia, status, valor_plano, valor_site, valor_ia')
      .eq('empresa_id', e.id);
    const mesesPagos = ((pagamentosEmpresa ?? []) as PagamentoBase[]).filter(
      (p) => p.status === 'confirmado' && baseComissao(p) > 0,
    ).length;
    const percentualAtual = percentualComissao(mesesPagos, Number(e.teste_meses ?? 0));
    const comissoesEmpresa = (comissoes ?? []).filter((c) => c.empresa_id === e.id);
    const ganho = comissoesEmpresa.filter((c) => c.status === 'paga').reduce((s, c) => s + Number(c.valor), 0);
    const aReceber = comissoesEmpresa.filter((c) => c.status === 'prevista').reduce((s, c) => s + Number(c.valor), 0);
    listaEmpresas.push({
      id: e.id,
      slug: e.slug,
      nome_exibicao: e.nome_exibicao,
      plano: e.plano,
      site_adicional: Boolean(e.site_adicional_ativo),
      criado_em: e.criado_em,
      cortesia_meses: e.teste_meses ?? 0,
      situacao: emTeste ? 'em_teste' : assinatura.bloqueada ? 'atrasada' : 'pagante',
      primeiro_mes_pago: primeiroPago,
      base_mensal: baseMensal,
      comissao_mensal_prevista: arredondar(baseMensal * percentualAtual),
      percentual_atual: percentualAtual,
      total_ganho: arredondar(ganho),
      total_a_receber: arredondar(aReceber),
    });
  }

  const previstas = (comissoes ?? []).filter((c) => c.status === 'prevista');
  const pagas = (comissoes ?? []).filter((c) => c.status === 'paga');
  return {
    representante: { id: rep.id, nome: rep.nome, codigo: rep.codigo, whatsapp: rep.whatsapp, pix_chave: rep.pix_chave },
    empresas: listaEmpresas,
    financeiro: {
      total_a_receber: arredondar(previstas.reduce((s, c) => s + Number(c.valor), 0)),
      total_recebido: arredondar(pagas.reduce((s, c) => s + Number(c.valor), 0)),
      comissoes: (comissoes ?? []).map((c) => ({
        id: c.id,
        empresa_id: c.empresa_id,
        empresa_nome: listaEmpresas.find((e) => e.id === c.empresa_id)?.nome_exibicao ?? '',
        competencia: c.competencia,
        tipo: c.tipo,
        base: Number(c.base),
        valor: Number(c.valor),
        status: c.status,
        pago_em: c.pago_em,
      })),
    },
  };
}

// ---------- Master: CRUD de representantes ----------

export async function listarRepresentantes() {
  const { data, error } = await db().from('representantes').select('*').order('criado_em', { ascending: true });
  if (error) throw error;
  const resultado = [];
  for (const r of (data ?? []) as Representante[]) {
    await sincronizarComissoesRepresentante(r.id);
    const { data: empresas } = await db().from('empresas').select('id').eq('representante_id', r.id);
    const { data: comissoes } = await db()
      .from('comissoes_representante')
      .select('valor, status')
      .eq('representante_id', r.id);
    resultado.push({
      ...r,
      total_empresas: (empresas ?? []).length,
      total_a_receber: arredondar(
        (comissoes ?? []).filter((c) => c.status === 'prevista').reduce((s, c) => s + Number(c.valor), 0),
      ),
      total_pago: arredondar(
        (comissoes ?? []).filter((c) => c.status === 'paga').reduce((s, c) => s + Number(c.valor), 0),
      ),
    });
  }
  return resultado;
}

export async function criarRepresentante(dados: {
  nome: string;
  codigo: string;
  whatsapp?: string | null;
  pix_chave?: string | null;
  cidade?: string | null;
  senha: string;
}): Promise<Representante> {
  const codigo = gerarSlug(dados.codigo);
  if (!codigo || !/^[a-z0-9][a-z0-9-]*$/.test(codigo)) throw badRequest('Código inválido: use letras, números e hífens');
  if (SLUGS_RESERVADOS.has(codigo)) throw badRequest('Este código é reservado do sistema');
  const { data: empresaConflito } = await db().from('empresas').select('id').eq('slug', codigo).maybeSingle();
  if (empresaConflito) throw badRequest('Este código já é o endereço de uma empresa');
  const senha_hash = await bcrypt.hash(dados.senha, 10);
  const registro: Record<string, unknown> = {
    nome: dados.nome,
    codigo,
    whatsapp: dados.whatsapp ?? null,
    pix_chave: dados.pix_chave ?? null,
    senha_hash,
  };
  if (dados.cidade) registro.cidade = dados.cidade;
  let { data, error } = await db().from('representantes').insert(registro).select('*').single();
  if (error && dados.cidade) {
    // Coluna cidade ainda não criada (script 72 pendente): cadastra sem ela.
    delete registro.cidade;
    ({ data, error } = await db().from('representantes').insert(registro).select('*').single());
  }
  if (error) {
    if ((error as { code?: string }).code === '23505') throw badRequest('Este código já está em uso');
    throw error;
  }
  return data as unknown as Representante;
}

export async function atualizarRepresentante(
  id: string,
  dados: { nome?: string; whatsapp?: string | null; pix_chave?: string | null; ativo?: boolean; senha?: string },
): Promise<Representante> {
  const patch: Record<string, unknown> = {};
  if (dados.nome !== undefined) patch.nome = dados.nome;
  if (dados.whatsapp !== undefined) patch.whatsapp = dados.whatsapp;
  if (dados.pix_chave !== undefined) patch.pix_chave = dados.pix_chave;
  if (dados.ativo !== undefined) patch.ativo = dados.ativo;
  if (dados.senha) patch.senha_hash = await bcrypt.hash(dados.senha, 10);
  const { data, error } = await db().from('representantes').update(patch).eq('id', id).select('*').single();
  if (error) throw error;
  return data as unknown as Representante;
}

export async function excluirRepresentante(id: string): Promise<void> {
  const { error } = await db().from('representantes').delete().eq('id', id);
  if (error) throw error;
}

export async function detalheRepresentante(id: string) {
  const painel = await painelRepresentante(id);
  return painel;
}

export async function marcarComissoesPagas(representanteId: string, competencia?: string): Promise<number> {
  let query = db()
    .from('comissoes_representante')
    .update({ status: 'paga', pago_em: new Date().toISOString() })
    .eq('representante_id', representanteId)
    .eq('status', 'prevista');
  if (competencia) query = query.eq('competencia', competencia);
  const { data, error } = await query.select('id');
  if (error) throw error;
  return (data ?? []).length;
}
