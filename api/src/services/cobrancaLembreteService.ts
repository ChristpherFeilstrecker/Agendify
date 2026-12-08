import { db, type Empresa } from './empresaService';
import { env } from '../config/env';
import { situacaoAssinatura } from './assinaturaService';

/**
 * Lembretes de cobrança da PlinWeb para as empresas clientes,
 * enviados pelo número do Christopher (plataforma) via Meta Cloud API.
 *
 * Regra definida por Christopher (2026-12-08): dois avisos, e só
 * para quem está com a mensalidade em aberto e SEM comprovante enviado:
 * - dia 8: a mensalidade vence dia 10 (link para a aba Pagamento);
 * - dia 15: se não pagar/enviar o comprovante, o serviço bloqueia dia 18.
 * Quem enviou comprovante não recebe aviso: o site fica liberado até
 * o Christopher confirmar ou recusar (comportamento já existente).
 *
 * Desligado por padrão: só envia com COBRANCA_LEMBRETE_ATIVO=true e
 * PLATAFORMA_META_PHONE_NUMBER_ID configurado (número do Christopher
 * conectado na Meta). Sem isso, enfileira nada e não envia nada.
 */

const TEMPLATES = {
  lembrete_mensalidade: 'lembrete_mensalidade_plinweb',
  aviso_bloqueio: 'aviso_bloqueio_plinweb',
} as const;

type TipoLembrete = keyof typeof TEMPLATES;

function ativo(): boolean {
  return process.env.COBRANCA_LEMBRETE_ATIVO === 'true' && Boolean(process.env.PLATAFORMA_META_PHONE_NUMBER_ID);
}

function agoraSP(): { dia: number; hora: number; competencia: string } {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const get = (t: string) => Number(partes.find((p) => p.type === t)?.value ?? 0);
  const ano = get('year');
  const mes = String(get('month')).padStart(2, '0');
  return { dia: get('day'), hora: get('hour') % 24, competencia: `${ano}-${mes}` };
}

function formatarValor(valor: number): string {
  return valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

/**
 * Enfileira os avisos do dia (8 ou 15) para empresas pendentes.
 * Idempotente: o índice único (empresa, tipo, competência) impede duplicar.
 */
export async function enfileirarLembretesCobranca(): Promise<number> {
  if (!ativo()) return 0;
  const { dia, hora, competencia } = agoraSP();
  const tipo: TipoLembrete | null = dia === 8 ? 'lembrete_mensalidade' : dia === 15 ? 'aviso_bloqueio' : null;
  if (!tipo || hora < 9) return 0;

  const { data: empresas, error } = await db().from('empresas').select('*');
  if (error || !empresas) return 0;

  let enfileiradas = 0;
  for (const row of empresas) {
    const empresa = row as Empresa;
    try {
      const assinatura = await situacaoAssinatura(empresa);
      // Só cobra quem tem mensalidade em aberto aguardando pagamento:
      // 'pendente' exclui teste sem cobrança, em dia e aguardando confirmação.
      if (assinatura.situacao !== 'pendente') continue;
      const pagamento = assinatura.pagamento;
      if (!pagamento || pagamento.status !== 'aguardando_pagamento' || pagamento.valor <= 0) continue;
      const telefone = (empresa.whatsapp_telefone ?? '').replace(/\D/g, '');
      if (!telefone) continue;

      const { error: erroInsert } = await db().from('plataforma_mensagens').insert({
        empresa_id: empresa.id,
        tipo,
        competencia,
        telefone_destino: telefone,
        template_nome: TEMPLATES[tipo],
        parametros: {
          empresa: empresa.nome_exibicao,
          valor: formatarValor(pagamento.valor),
          link: `${env.publicWebUrl}/admin/${empresa.slug}`,
        },
      });
      if (!erroInsert) enfileiradas += 1;
      // Erro de unicidade = já enfileirado neste mês; ignora.
    } catch (err) {
      console.error('[cobranca] falha ao enfileirar lembrete', empresa.slug, err);
    }
  }
  return enfileiradas;
}

/** Envia as mensagens pendentes da plataforma pelo número do Christopher. */
export async function processarFilaPlataforma(): Promise<{ enviadas: number; falhas: number }> {
  if (!ativo() || !env.whatsappMetaAccessToken) return { enviadas: 0, falhas: 0 };
  const phoneNumberId = process.env.PLATAFORMA_META_PHONE_NUMBER_ID as string;

  const { data: pendentes, error } = await db()
    .from('plataforma_mensagens')
    .select('*')
    .eq('status', 'pendente')
    .lte('agendado_para', new Date().toISOString())
    .order('agendado_para', { ascending: true })
    .limit(50);
  if (error || !pendentes) return { enviadas: 0, falhas: 0 };

  let enviadas = 0;
  let falhas = 0;
  for (const msg of pendentes) {
    try {
      // Se a empresa pagou ou enviou comprovante depois do enfileiramento,
      // o aviso não sai mais.
      const { data: empresaRow } = await db().from('empresas').select('*').eq('id', msg.empresa_id).maybeSingle();
      if (empresaRow && msg.tipo !== 'boas_vindas') {
        const assinatura = await situacaoAssinatura(empresaRow as Empresa);
        if (assinatura.situacao !== 'pendente') {
          await db().from('plataforma_mensagens').update({ status: 'cancelada' }).eq('id', msg.id);
          continue;
        }
      }
      const parametros = (msg.parametros ?? {}) as Record<string, unknown>;
      const lista = Array.isArray(parametros.valores)
        ? (parametros.valores as string[])
        : [parametros.empresa, parametros.valor, parametros.link].filter((v): v is string => Boolean(v));
      const valores = lista.map((text) => ({ type: 'text', text }));
      const resp = await fetch(`https://graph.facebook.com/${env.whatsappGraphVersion}/${phoneNumberId}/messages`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.whatsappMetaAccessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: msg.telefone_destino,
          type: 'template',
          template: {
            name: msg.template_nome,
            language: { code: 'pt_BR' },
            components: valores.length ? [{ type: 'body', parameters: valores }] : [],
          },
        }),
      });
      const corpo = (await resp.json().catch(() => ({}))) as {
        messages?: { id: string }[];
        error?: { message?: string };
      };
      if (!resp.ok) throw new Error(corpo.error?.message ?? `Meta respondeu ${resp.status}`);
      await db()
        .from('plataforma_mensagens')
        .update({ status: 'enviada', enviado_em: new Date().toISOString(), meta_message_id: corpo.messages?.[0]?.id ?? null })
        .eq('id', msg.id);
      enviadas += 1;
    } catch (err) {
      falhas += 1;
      await db()
        .from('plataforma_mensagens')
        .update({ status: 'falhou', erro: err instanceof Error ? err.message : String(err) })
        .eq('id', msg.id);
    }
  }
  return { enviadas, falhas };
}
