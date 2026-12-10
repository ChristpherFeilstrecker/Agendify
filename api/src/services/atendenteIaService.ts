import { db, type Empresa } from './empresaService';
import { IA_TETO_SEGURANCA_MES, IA_USO_INCLUSO_MES, planoDe } from '../config/planos';
import { calcularDisponibilidade, garantirSemColisao, confirmarCapacidadeTurma } from './disponibilidadeService';
import { enfileirarMensagensAgendamento } from './whatsappService';
import { adicionarMinutos, instanteDeDataHora } from '../utils/phoneDates';

function dataHoraLocal(data: Date): { data: string; hora: string; diaSemana: number } {
  const local = new Date(data.getTime() - 3 * 60 * 60_000);
  return { data: local.toISOString().slice(0, 10), hora: local.toISOString().slice(11, 16), diaSemana: local.getUTCDay() };
}
import { env } from '../config/env';

/**
 * Atendente IA: responde as clientes no WhatsApp do salão usando
 * os dados reais do salão (serviços, preços, horários, endereço)
 * e agenda pela conversa. Adicional de R$ 49,90/mês com até
 * R$ 20 de uso de IA inclusos; acima disso, só o excedente é
 * cobrado na fatura seguinte (a IA não para). Teto de segurança
 * de R$ 200/mês: nele, volta ao modo simples até o mês virar.
 */

interface RespostaIa {
  resposta: string;
  acao: 'nenhuma' | 'agendar' | 'escalar';
  nome_cliente?: string;
  servico?: string;
  profissional?: string;
  data?: string; // YYYY-MM-DD
  hora?: string; // HH:MM
}

function mesAtual(): string {
  return new Date(Date.now() - 3 * 60 * 60_000).toISOString().slice(0, 7);
}

async function custoMes(empresaId: string): Promise<number> {
  const { data } = await db().from('ia_uso').select('custo_estimado').eq('empresa_id', empresaId).eq('mes', mesAtual()).maybeSingle();
  return Number(data?.custo_estimado ?? 0);
}

export interface UsoIaMes {
  mensagens: number;
  custo: number;
  incluso: number;
  excedente: number;
}

/** Uso de IA de um mês (contador + custo estimado + excedente além do incluso). */
export async function usoIaMes(empresaId: string, mes: string): Promise<UsoIaMes> {
  const { data } = await db().from('ia_uso').select('mensagens, custo_estimado').eq('empresa_id', empresaId).eq('mes', mes).maybeSingle();
  const custo = Number(data?.custo_estimado ?? 0);
  return {
    mensagens: Number(data?.mensagens ?? 0),
    custo,
    incluso: IA_USO_INCLUSO_MES,
    excedente: Math.round(Math.max(0, custo - IA_USO_INCLUSO_MES) * 100) / 100,
  };
}

async function registrarUso(empresaId: string, tokensEntrada: number, tokensSaida: number): Promise<void> {
  const precoEntrada = Number(process.env.IA_PRECO_1M_ENTRADA ?? 0.9);
  const precoSaida = Number(process.env.IA_PRECO_1M_SAIDA ?? 3.6);
  const custo = (tokensEntrada / 1_000_000) * precoEntrada + (tokensSaida / 1_000_000) * precoSaida;
  const supabase = db();
  const { data: atual } = await supabase.from('ia_uso').select('*').eq('empresa_id', empresaId).eq('mes', mesAtual()).maybeSingle();
  if (atual) {
    await supabase
      .from('ia_uso')
      .update({
        mensagens: Number(atual.mensagens) + 1,
        tokens_entrada: Number(atual.tokens_entrada) + tokensEntrada,
        tokens_saida: Number(atual.tokens_saida) + tokensSaida,
        custo_estimado: Number(atual.custo_estimado) + custo,
      })
      .eq('id', atual.id);
  } else {
    await supabase.from('ia_uso').insert({ empresa_id: empresaId, mes: mesAtual(), mensagens: 1, tokens_entrada: tokensEntrada, tokens_saida: tokensSaida, custo_estimado: custo });
  }
}

async function enviarTexto(empresa: Empresa, telefone: string, texto: string): Promise<void> {
  await db().from('whatsapp_mensagens').insert({
    empresa_id: empresa.id,
    telefone_destino: telefone,
    tipo: 'atendente_ia',
    template_nome: null,
    parametros: { texto },
    categoria: 'servico',
    custo_estimado: 0,
    agendado_para: new Date().toISOString(),
  });
  const { processarFilaEmpresa } = await import('./whatsappService');
  await processarFilaEmpresa(empresa.id).catch((err) => console.error('[atendente-ia] falha na fila', err));
}

async function contextoSalao(empresa: Empresa): Promise<string> {
  const supabase = db();
  const [{ data: profissionais }, { data: servicos }, { data: horarios }] = await Promise.all([
    supabase.from('profissionais').select('id, nome, especialidade').eq('empresa_id', empresa.id).eq('ativo', true),
    supabase.from('servicos').select('id, nome, preco, duracao_minutos, profissional_servicos(profissional_id, preco, duracao_minutos)').eq('empresa_id', empresa.id).eq('ativo', true),
    supabase.from('horarios_trabalho').select('profissional_id, dia_semana, hora_inicio, hora_fim').in('profissional_id', ((await supabase.from('profissionais').select('id').eq('empresa_id', empresa.id).eq('ativo', true)).data ?? []).map((p) => p.id)),
  ]);
  const dias = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
  const nomesProf = new Map((profissionais ?? []).map((p) => [p.id, p.nome]));
  const linhasServicos = (servicos ?? []).map((s) => {
    const vinculos = (s.profissional_servicos as Array<{ profissional_id: string; preco: number; duracao_minutos: number }> | null) ?? [];
    const detalhes = vinculos.map((v) => `${nomesProf.get(v.profissional_id) ?? 'profissional'}: R$ ${Number(v.preco).toFixed(2).replace('.', ',')} (${v.duracao_minutos} min)`).join('; ');
    return `- ${s.nome}${detalhes ? ` — ${detalhes}` : ` — R$ ${Number(s.preco).toFixed(2).replace('.', ',')}`}`;
  });
  const linhasHorarios = (horarios ?? [])
    .map((h) => `${nomesProf.get(h.profissional_id) ?? ''} ${dias[h.dia_semana]}: ${String(h.hora_inicio ?? '').slice(0, 5)} às ${String(h.hora_fim ?? '').slice(0, 5)}`)
    .join('; ');
  const hoje = dataHoraLocal(new Date());
  return [
    `Salão: ${empresa.nome_exibicao}`,
    (empresa as Empresa & { endereco?: string | null }).endereco ? `Endereço: ${(empresa as Empresa & { endereco?: string | null }).endereco}` : '',
    `Horários de atendimento por profissional: ${linhasHorarios || 'consulte ao agendar'}`,
    `Serviços e preços:\n${linhasServicos.join('\n')}`,
    `Link de agendamento online: ${env.publicWebUrl.replace(/\/$/, '')}/${empresa.slug}`,
    `Hoje é ${hoje.data} (${dias[hoje.diaSemana]}), agora são ${hoje.hora}.`,
  ]
    .filter(Boolean)
    .join('\n');
}

async function chamarIa(contexto: string, historico: Array<{ papel: string; texto: string }>, mensagem: string): Promise<{ resposta: RespostaIa; tokensEntrada: number; tokensSaida: number } | null> {
  const chave = process.env.IA_API_KEY;
  if (!chave) return null;
  const url = process.env.IA_API_URL ?? 'https://api.openai.com/v1/chat/completions';
  const modelo = process.env.IA_MODELO ?? 'gpt-4o-mini';
  const sistema = `Você é a atendente virtual do salão abaixo, conversando pelo WhatsApp com uma cliente. Seja simpática, breve e clara, em português brasileiro. Use SOMENTE os dados do salão abaixo — nunca invente preço, serviço ou horário.

${contexto}

Você pode: responder dúvidas (preços, horários, endereço, serviços), ajudar a agendar e escalar para a equipe quando não souber ou quando a cliente pedir para falar com uma pessoa.

Para agendar, você precisa de: nome da cliente, serviço, profissional (se a cliente não escolher, pergunte a preferência ou sugira), data e hora. Peça o que faltar, uma coisa de cada vez. Quando tiver tudo, use acao "agendar" com os campos preenchidos (data no formato AAAA-MM-DD, hora HH:MM). O sistema confirma se o horário está livre; não prometa o horário antes da confirmação — diga que vai verificar.

Responda SEMPRE em JSON válido, sem markdown:
{"resposta": "texto para a cliente", "acao": "nenhuma"|"agendar"|"escalar", "nome_cliente": "...", "servico": "...", "profissional": "...", "data": "AAAA-MM-DD", "hora": "HH:MM"}
Inclua nome_cliente/servico/profissional/data/hora sempre que souber (mesmo em acao "nenhuma"), para não perder o fio da conversa.`;
  const mensagens = [
    { role: 'system', content: sistema },
    ...historico.slice(-10).map((h) => ({ role: h.papel === 'cliente' ? 'user' : 'assistant', content: h.texto })),
    { role: 'user', content: mensagem },
  ];
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${chave}` },
    body: JSON.stringify({ model: modelo, messages: mensagens, temperature: 0.4, response_format: { type: 'json_object' } }),
  });
  if (!resp.ok) {
    console.error('[atendente-ia] IA respondeu', resp.status);
    return null;
  }
  const corpo = (await resp.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const texto = corpo.choices?.[0]?.message?.content ?? '';
  try {
    const parsed = JSON.parse(texto) as RespostaIa;
    if (!parsed.resposta) return null;
    return {
      resposta: { ...parsed, acao: parsed.acao ?? 'nenhuma' },
      tokensEntrada: Number(corpo.usage?.prompt_tokens ?? 0),
      tokensSaida: Number(corpo.usage?.completion_tokens ?? 0),
    };
  } catch {
    return null;
  }
}

async function tentarAgendar(empresa: Empresa, telefone: string, dados: RespostaIa): Promise<string> {
  const supabase = db();
  const { data: servicos } = await supabase
    .from('servicos')
    .select('id, nome, preco, duracao_minutos, vagas, profissional_servicos(profissional_id, preco, duracao_minutos)')
    .eq('empresa_id', empresa.id)
    .eq('ativo', true);
  const servico = (servicos ?? []).find((s) => s.nome.toLowerCase() === String(dados.servico ?? '').toLowerCase())
    ?? (servicos ?? []).find((s) => s.nome.toLowerCase().includes(String(dados.servico ?? '').toLowerCase()));
  if (!servico) return 'Não encontrei esse serviço aqui. Pode me dizer o nome exato do serviço que você quer?';
  const { data: profissionais } = await supabase.from('profissionais').select('id, nome').eq('empresa_id', empresa.id).eq('ativo', true);
  const vinculos = (servico.profissional_servicos as Array<{ profissional_id: string; preco: number; duracao_minutos: number }> | null) ?? [];
  const profissional = (profissionais ?? []).find((p) => p.nome.toLowerCase().includes(String(dados.profissional ?? '').toLowerCase()))
    ?? (profissionais ?? []).find((p) => vinculos.some((v) => v.profissional_id === p.id));
  if (!profissional) return 'Não encontrei essa profissional. Com quem você gostaria de agendar?';
  const vinculo = vinculos.find((v) => v.profissional_id === profissional.id);
  const preco = Number(vinculo?.preco ?? servico.preco);
  const duracao = Number(vinculo?.duracao_minutos ?? servico.duracao_minutos);
  const inicio = instanteDeDataHora(String(dados.data), String(dados.hora));
  if (inicio <= new Date()) return 'Esse horário já passou. Pode escolher outro dia e horário?';
  const fim = adicionarMinutos(inicio, duracao);
  try {
    await garantirSemColisao(profissional.id, inicio, fim, empresa.id, { servicoId: servico.id, vagas: Number(servico.vagas ?? 1) });
  } catch {
    const disponibilidade = await calcularDisponibilidade({ empresaId: empresa.id, profissionalId: profissional.id, servicoId: servico.id, data: String(dados.data) }).catch(() => null);
    const livres = (disponibilidade ?? []).slice(0, 4).map((h) => dataHoraLocal(new Date(h.inicio)).hora);
    return livres.length > 0
      ? `Esse horário está ocupado. Nesse dia, ${profissional.nome} tem livre: ${livres.join(', ')}. Algum serve para você?`
      : `Nesse dia não há mais horários livres com ${profissional.nome}. Quer tentar outro dia?`;
  }
  const digitos = telefone.replace(/\D/g, '');
  const { data: clienteExistente } = await supabase.from('clientes').select('id, nome').eq('empresa_id', empresa.id).eq('telefone', digitos).maybeSingle();
  let clienteId = clienteExistente?.id as string | undefined;
  let clienteNome = clienteExistente?.nome as string | undefined;
  if (!clienteId) {
    const { data: novo, error } = await supabase
      .from('clientes')
      .insert({ empresa_id: empresa.id, nome: dados.nome_cliente ?? 'Cliente', telefone: digitos })
      .select('id, nome')
      .single();
    if (error) throw error;
    clienteId = novo.id;
    clienteNome = novo.nome;
  }
  const { data: agendamento, error } = await supabase
    .from('agendamentos')
    .insert({
      empresa_id: empresa.id,
      cliente_id: clienteId,
      profissional_id: profissional.id,
      servico_id: servico.id,
      data_hora_inicio: inicio.toISOString(),
      data_hora_fim: fim.toISOString(),
      status: 'agendado',
      preco_cobrado: preco,
    })
    .select('id')
    .single();
  if (error) throw error;
  await confirmarCapacidadeTurma(agendamento.id, profissional.id, servico.id, inicio, fim, Number(servico.vagas ?? 1));
  await enfileirarMensagensAgendamento(empresa, {
    agendamentoId: agendamento.id,
    clienteId: clienteId!,
    clienteNome: clienteNome ?? dados.nome_cliente ?? 'Cliente',
    clienteTelefone: digitos,
    servicoNome: servico.nome,
    profissionalNome: profissional.nome,
    inicioISO: inicio.toISOString(),
  });
  const local = dataHoraLocal(inicio);
  return `Prontinho! Agendei ${servico.nome} com ${profissional.nome} para ${local.data.split('-').reverse().join('/')} às ${local.hora}. Você vai receber a confirmação aqui no WhatsApp. 💜`;
}

/**
 * Processa uma mensagem da cliente com o Atendente IA.
 * Retorna true se respondeu (o webhook não manda o link padrão).
 */
export async function processarMensagemAtendenteIa(empresa: Empresa, telefone: string, texto: string): Promise<boolean> {
  const empresaIa = empresa as Empresa & { atendente_ia_ativo?: boolean };
  if (!empresaIa.atendente_ia_ativo) return false;
  if (!planoDe(empresa.plano).financeiro) return false;
  if (!process.env.IA_API_KEY) return false;
  if (!texto.trim()) return false;
  const supabase = db();
  try {
    if ((await custoMes(empresa.id)) >= IA_TETO_SEGURANCA_MES) {
      await enviarTexto(empresa, telefone, `Olá! Para agendar no ${empresa.nome_exibicao}, é só tocar aqui: ${env.publicWebUrl.replace(/\/$/, '')}/${empresa.slug} — ou me conte o que você precisa que a equipe te responde.`);
      await supabase.from('notificacoes').insert({
        empresa_id: empresa.id,
        tipo: 'atendente_ia_teto',
        titulo: 'Atendente IA no modo simples',
        mensagem: 'O limite mensal do Atendente IA foi atingido e ele passou a responder só com o link de agendamento. Fale com a PlinWeb para ampliar o pacote.',
      });
      return true;
    }
    const { data: conversa } = await supabase.from('ia_conversas').select('*').eq('empresa_id', empresa.id).eq('telefone_cliente', telefone).maybeSingle();
    const historico = ((conversa?.historico as Array<{ papel: string; texto: string }> | null) ?? []).slice(-10);
    const contexto = await contextoSalao(empresa);
    const resultado = await chamarIa(contexto, historico, texto);
    if (!resultado) return false;
    await registrarUso(empresa.id, resultado.tokensEntrada, resultado.tokensSaida);
    const ia = resultado.resposta;
    let respostaFinal = ia.resposta;
    if (ia.acao === 'agendar' && ia.servico && ia.data && ia.hora) {
      respostaFinal = await tentarAgendar(empresa, telefone, ia);
    } else if (ia.acao === 'escalar') {
      await supabase.from('notificacoes').insert({
        empresa_id: empresa.id,
        tipo: 'atendente_ia_escalacao',
        titulo: 'Cliente quer falar com a equipe',
        mensagem: `A cliente do número ${telefone} pediu atendimento humano no WhatsApp. Última mensagem: "${texto.slice(0, 200)}"`,
      });
      respostaFinal = `${ia.resposta}\n\nJá avisei a equipe daqui, e eles te respondem neste mesmo número.`;
    }
    await enviarTexto(empresa, telefone, respostaFinal);
    const novoHistorico = [...historico, { papel: 'cliente', texto }, { papel: 'atendente', texto: respostaFinal }].slice(-12);
    if (conversa) {
      await supabase.from('ia_conversas').update({ historico: novoHistorico, atualizado_em: new Date().toISOString() }).eq('id', conversa.id);
    } else {
      await supabase.from('ia_conversas').insert({ empresa_id: empresa.id, telefone_cliente: telefone, historico: novoHistorico });
    }
    return true;
  } catch (err) {
    console.error('[atendente-ia] erro ao processar', err);
    return false;
  }
}
