import { db } from './empresaService';
import { planoDe } from '../config/planos';

/**
 * Mensalidades recorrentes das clientes (pilates, estética):
 * 3 dias antes do vencimento gera a cobrança do mês e avisa no
 * WhatsApp. O salão marca pago ao receber o Pix.
 */

function competenciaDe(data: Date): string {
  return data.toISOString().slice(0, 7);
}

function proximoVencimento(diaVencimento: number, depoisDe: Date): string {
  const ano = depoisDe.getUTCFullYear();
  const mes = depoisDe.getUTCMonth();
  const candidato = new Date(Date.UTC(ano, mes, diaVencimento));
  const alvo = candidato > depoisDe ? candidato : new Date(Date.UTC(ano, mes + 1, diaVencimento));
  return alvo.toISOString().slice(0, 10);
}

export async function processarMensalidades(): Promise<void> {
  const supabase = db();
  const hoje = new Date();
  const limite = new Date(hoje.getTime() + 3 * 86_400_000).toISOString().slice(0, 10);
  const { data: assinaturas, error } = await supabase
    .from('assinaturas_mensalidade')
    .select('id, empresa_id, cliente_id, proximo_vencimento, planos_mensalidade(nome, valor, dia_vencimento), clientes(nome, telefone), empresas(nome_exibicao, plano)')
    .eq('status', 'ativa')
    .lte('proximo_vencimento', limite);
  if (error) {
    // Script 41 ainda não rodado: segue sem mensalidades.
    return;
  }
  for (const assinatura of assinaturas ?? []) {
    try {
      const empresa = assinatura.empresas as unknown as { nome_exibicao: string; plano: string } | null;
      if (!empresa || !planoDe(empresa.plano).financeiro) continue;
      const plano = assinatura.planos_mensalidade as unknown as { nome: string; valor: number; dia_vencimento: number };
      const cliente = assinatura.clientes as unknown as { nome: string; telefone: string };
      const vencimento = String(assinatura.proximo_vencimento);
      const competencia = competenciaDe(new Date(`${vencimento}T12:00:00Z`));
      const { data: cobranca, error: erroCobranca } = await supabase
        .from('cobrancas_mensalidade')
        .insert({
          empresa_id: assinatura.empresa_id,
          assinatura_id: assinatura.id,
          competencia,
          valor: plano.valor,
          vencimento,
        })
        .select('id')
        .maybeSingle();
      if (erroCobranca && !/duplicate|unique/i.test(erroCobranca.message)) throw erroCobranca;
      if (cobranca) {
        const destino = cliente.telefone.startsWith('55') ? cliente.telefone : `55${cliente.telefone}`;
        await supabase.from('whatsapp_mensagens').insert({
          empresa_id: assinatura.empresa_id,
          cliente_id: assinatura.cliente_id,
          telefone_destino: destino,
          tipo: 'cobranca_mensalidade',
          template_nome: 'cobranca_mensalidade',
          categoria: 'utilidade',
          custo_estimado: 0.04,
          parametros: {
            cliente: cliente.nome.split(' ')[0],
            servico: `R$ ${Number(plano.valor).toFixed(2).replace('.', ',')}`,
            empresa: empresa.nome_exibicao,
          },
          agendado_para: new Date().toISOString(),
        });
        await supabase.from('cobrancas_mensalidade').update({ avisado_em: new Date().toISOString() }).eq('id', cobranca.id);
      }
      await supabase
        .from('assinaturas_mensalidade')
        .update({ proximo_vencimento: proximoVencimento(plano.dia_vencimento, new Date(`${vencimento}T12:00:00Z`)) })
        .eq('id', assinatura.id);
    } catch (err) {
      console.error('[mensalidades] falha ao processar assinatura', err);
    }
  }
}
