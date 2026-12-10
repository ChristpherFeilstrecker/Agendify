import { db, type Empresa } from './empresaService';
import { DOMINIO_PRECO_ANUAL } from '../config/planos';
import { buscarConfigPlataforma, competenciaDe, criarNotificacao, obterOuCriarPagamento } from './pagamentoService';
import { gerarPixComValor } from './pixService';
import { buscarConexao, enviarTextoServicoMetaCloud } from './whatsappService';
import { normalizarWhatsapp, telefoneCanonicoMeta } from '../utils/phoneDates';

/**
 * Domínio próprio do salão.
 *
 * - tipo 'plinweb': a PlinWeb registra o domínio (R$ 40/ano) e cobra
 *   na mensalidade — na primeira fatura após a contratação e de novo
 *   na fatura do mês em que faltam 14 dias para vencer. Quando a
 *   mensalidade com o domínio é confirmada, o vencimento avança 1 ano
 *   (o registro/renovação no registro.br é feito manualmente).
 * - tipo 'proprio': a cliente já tinha o domínio; a PlinWeb só
 *   configura. Sem cobrança e sem lembrete de renovação.
 *
 * Lembretes: 14 e 7 dias antes do vencimento, por WhatsApp (número da
 * plataforma quando configurado; senão o número da própria empresa) e
 * notificação no admin, com o Pix da mensalidade que já inclui a
 * renovação e o link da aba Pagamento.
 */

export interface EmpresaDominio {
  dominio?: string | null;
  dominio_tipo?: string | null;
  dominio_vencimento?: string | null;
  dominio_pendente?: boolean | null;
}

function somarAnos(dataISO: string, anos: number): string {
  const [ano, mes, dia] = dataISO.split('-').map(Number);
  const d = new Date(Date.UTC(ano + anos, mes - 1, dia));
  return d.toISOString().slice(0, 10);
}

function hojeISO(): string {
  return new Date(Date.now() - 3 * 60 * 60_000).toISOString().slice(0, 10);
}

function diasEntre(deISO: string, ateISO: string): number {
  const a = Date.parse(`${deISO}T00:00:00Z`);
  const b = Date.parse(`${ateISO}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

/** O domínio entra na fatura desta competência? */
export function valorDominioDaCompetencia(empresa: EmpresaDominio, competencia: string): number {
  if (empresa.dominio_tipo !== 'plinweb' || !empresa.dominio) return 0;
  if (empresa.dominio_pendente || !empresa.dominio_vencimento) return DOMINIO_PRECO_ANUAL;
  const [ano, mes] = competencia.split('-').map(Number);
  const ultimoDia = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  const fimCompetencia = `${competencia.slice(0, 7)}-${String(ultimoDia).padStart(2, '0')}`;
  // Cobra quando faltam 14 dias ou menos para vencer (ou já venceu).
  return diasEntre(fimCompetencia, empresa.dominio_vencimento) <= 14 ? DOMINIO_PRECO_ANUAL : 0;
}

/** Mensalidade com domínio confirmada: avança o vencimento 1 ano. */
export async function registrarPagamentoDominio(empresaId: string): Promise<void> {
  const supabase = db();
  const { data: empresa } = await supabase
    .from('empresas')
    .select('dominio, dominio_tipo, dominio_vencimento, nome_exibicao')
    .eq('id', empresaId)
    .maybeSingle();
  if (!empresa || empresa.dominio_tipo !== 'plinweb' || !empresa.dominio) return;
  const hoje = hojeISO();
  const base = empresa.dominio_vencimento && empresa.dominio_vencimento > hoje ? empresa.dominio_vencimento : hoje;
  const novoVencimento = somarAnos(base, 1);
  await supabase
    .from('empresas')
    .update({ dominio_vencimento: novoVencimento, dominio_pendente: false, dominio_lembrete_14: false, dominio_lembrete_7: false })
    .eq('id', empresaId);
  const venc = novoVencimento.split('-').reverse().join('/');
  await criarNotificacao(
    empresaId,
    'dominio_renovado',
    'Domínio garantido por mais 1 ano',
    `Recebemos o pagamento do domínio ${empresa.dominio}. Ele está garantido até ${venc}.`,
  ).catch(() => undefined);
  await avisarChristopher(empresaId, `✅ Domínio pago: *${empresa.nome_exibicao ?? 'empresa'}* pagou o domínio ${empresa.dominio}. Registra no registro.br no nome dela — garantido até ${venc}.`);
}

async function conexaoPlataforma(empresaId: string) {
  const phoneId = process.env.PLATAFORMA_META_PHONE_NUMBER_ID;
  if (phoneId) return { meta_phone_number_id: phoneId } as never;
  return buscarConexao(empresaId);
}

async function pixDaMensalidade(empresa: Empresa): Promise<{ valor: number; copiaCola: string | null }> {
  const pagamento = await obterOuCriarPagamento(empresa);
  const config = await buscarConfigPlataforma();
  if (!config.pix_chave || Number(pagamento.valor) <= 0) return { valor: Number(pagamento.valor ?? 0), copiaCola: null };
  const pix = await gerarPixComValor({
    chave: config.pix_chave,
    nomeRecebedor: config.pix_nome_recebedor || config.nome_recebedor || 'AGENDIFY',
    cidade: config.pix_cidade || 'BRASIL',
    valor: Number(pagamento.valor),
    txid: `ASS${pagamento.competencia.replace(/-/g, '')}${String(empresa.id).replace(/-/g, '').slice(0, 8)}`,
  });
  return { valor: Number(pagamento.valor), copiaCola: pix.copia_cola };
}

export async function enviarWhatsappDominio(empresa: Empresa, texto: string): Promise<boolean> {
  try {
    const conexao = await conexaoPlataforma(empresa.id);
    if (!conexao) return false;
    const destino = telefoneCanonicoMeta(empresa.whatsapp_telefone ?? '') ?? normalizarWhatsapp(empresa.whatsapp_telefone ?? '');
    if (!destino) return false;
    await enviarTextoServicoMetaCloud(conexao as never, destino, texto);
    return true;
  } catch (err) {
    console.error('[dominio] falha no WhatsApp', empresa.slug, err);
    return false;
  }
}

/** Alerta operacional no WhatsApp pessoal do Christopher. */
async function avisarChristopher(empresaId: string, texto: string): Promise<void> {
  try {
    const conexao = await conexaoPlataforma(empresaId);
    if (!conexao) return;
    const destino = process.env.CHRISTOPHER_WHATSAPP ?? '5551989477910';
    await enviarTextoServicoMetaCloud(conexao as never, destino, texto);
  } catch (err) {
    console.error('[dominio] falha no alerta ao Christopher', err);
  }
}

/** Aviso de contratação do domínio (cadastro ou aquisição posterior). */
export async function avisarContratacaoDominio(empresa: Empresa): Promise<void> {
  const emp = empresa as Empresa & EmpresaDominio;
  if (emp.dominio_tipo !== 'plinweb' || !emp.dominio) return;
  const { valor, copiaCola } = await pixDaMensalidade(empresa);
  const valorFmt = valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const link = `https://pw.tec.br/admin/${empresa.slug}`;
  let texto = `Olá! Seu domínio *${emp.dominio}* foi reservado 🎉\n\nO registro dele por 1 ano (R$ 40,00) já está incluído na sua mensalidade deste mês (${valorFmt}). Assim que o pagamento for confirmado, registramos o domínio no seu nome.\n\nPague aqui: ${link} (aba Pagamento)`;
  if (copiaCola) texto += `\n\nPix copia e cola:\n${copiaCola}`;
  await enviarWhatsappDominio(empresa, texto);
  await avisarChristopher(empresa.id, `🌐 Domínio contratado: *${empresa.nome_exibicao}* reservou ${emp.dominio} para a PlinWeb registrar. Os R$ 40,00 entraram na mensalidade dela — quando o pagamento for confirmado, te aviso aqui para registrar no registro.br. Acompanhe em Master → Domínios.`);
  await criarNotificacao(
    empresa.id,
    'dominio_contratado',
    'Domínio reservado',
    `O domínio ${emp.dominio} foi reservado. O registro de 1 ano (R$ 40,00) está na sua mensalidade deste mês; após a confirmação do pagamento, registramos no seu nome.`,
  ).catch(() => undefined);
}

/** Lembretes de renovação: 14 e 7 dias antes do vencimento. */
export async function processarLembretesDominio(): Promise<void> {
  const supabase = db();
  const hoje = hojeISO();
  let empresas: Array<Record<string, unknown>> = [];
  try {
    const { data, error } = await supabase
      .from('empresas')
      .select('id, slug, nome_exibicao, whatsapp_telefone, plano, criado_em, teste_meses, dominio, dominio_tipo, dominio_vencimento, dominio_lembrete_14, dominio_lembrete_7')
      .eq('dominio_tipo', 'plinweb')
      .not('dominio_vencimento', 'is', null);
    if (error) return;
    empresas = (data ?? []) as Array<Record<string, unknown>>;
  } catch {
    return; // script 59 ainda não rodado
  }
  for (const emp of empresas) {
    try {
      const vencimento = String(emp.dominio_vencimento);
      const dias = diasEntre(hoje, vencimento);
      const janela14 = dias <= 14 && dias > 7 && !emp.dominio_lembrete_14;
      const janela7 = dias <= 7 && dias >= 0 && !emp.dominio_lembrete_7;
      if (!janela14 && !janela7) continue;
      const empresa = emp as unknown as Empresa;
      const { valor, copiaCola } = await pixDaMensalidade(empresa);
      const valorFmt = valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
      const venc = vencimento.split('-').reverse().join('/');
      const link = `https://pw.tec.br/admin/${empresa.slug}`;
      let texto = `Olá! Faltam ${dias} ${dias === 1 ? 'dia' : 'dias'} para vencer o seu domínio *${emp.dominio}* (${venc}) ⏰\n\nPara não perder o endereço do seu site, renove por mais 1 ano (R$ 40,00). A renovação já está incluída na sua mensalidade deste mês (${valorFmt}).\n\nPague aqui: ${link} (aba Pagamento)`;
      if (copiaCola) texto += `\n\nPix copia e cola:\n${copiaCola}`;
      texto += '\n\nAssim que o pagamento for confirmado, renovamos o domínio para você. 💛';
      await enviarWhatsappDominio(empresa, texto);
      await criarNotificacao(
        empresa.id,
        'dominio_vencendo',
        `Seu domínio vence em ${dias} ${dias === 1 ? 'dia' : 'dias'}`,
        `O domínio ${emp.dominio} vence em ${venc}. A renovação de 1 ano (R$ 40,00) está na sua mensalidade deste mês — pague na aba Pagamento para não perder o endereço do seu site.`,
      ).catch(() => undefined);
      await supabase
        .from('empresas')
        .update(janela7 ? { dominio_lembrete_7: true, dominio_lembrete_14: true } : { dominio_lembrete_14: true })
        .eq('id', empresa.id);
    } catch (err) {
      console.error('[dominio] falha no lembrete', emp.slug, err);
    }
  }
}

export { competenciaDe };
