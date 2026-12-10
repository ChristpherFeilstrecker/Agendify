import { db } from './empresaService';
import { planoDe } from '../config/planos';
import { gerarPixComValor } from './pixService';
import { enviarTextoServicoMetaCloud } from './whatsappService';
import { normalizarWhatsapp, telefoneCanonicoMeta } from '../utils/phoneDates';
import { badRequest, notFound } from '../utils/errors';

export type FormaPagamentoProduto = 'pix' | 'cartao' | 'dinheiro' | 'crediario';

interface EmpresaVenda {
  id: string;
  plano: string;
  nome_exibicao: string;
  demo?: boolean;
  pix_chave?: string | null;
  pix_nome_recebedor?: string | null;
  pix_cidade?: string | null;
  venda_pix?: boolean | null;
  venda_cartao?: boolean | null;
  venda_dinheiro?: boolean | null;
  venda_crediario?: boolean | null;
  crediario_max_parcelas?: number | null;
  tipo?: string | null;
  entrega_ativo?: boolean | null;
  taxa_entrega?: number | null;
  frete_gratis_acima?: number | null;
  vitrine_ativa?: boolean | null;
}

/** Configuração de entrega da vitrine (loja/comércio). */
export function configEntrega(empresa: EmpresaVenda) {
  return {
    entrega_ativo: empresa.entrega_ativo === true,
    taxa_entrega: Math.max(0, Number(empresa.taxa_entrega ?? 0)),
    frete_gratis_acima: empresa.frete_gratis_acima === null || empresa.frete_gratis_acima === undefined ? null : Math.max(0, Number(empresa.frete_gratis_acima)),
  };
}

function taxaDeEntrega(empresa: EmpresaVenda, subtotal: number, entregaTipo: 'retirada' | 'entrega'): number {
  if (entregaTipo !== 'entrega') return 0;
  const cfg = configEntrega(empresa);
  if (cfg.frete_gratis_acima !== null && subtotal >= cfg.frete_gratis_acima) return 0;
  return Math.round(cfg.taxa_entrega * 100) / 100;
}

export function formasPagamento(empresa: EmpresaVenda): Record<FormaPagamentoProduto, boolean> {
  return {
    pix: empresa.venda_pix !== false,
    cartao: empresa.venda_cartao !== false,
    dinheiro: empresa.venda_dinheiro !== false,
    crediario: empresa.venda_crediario === true,
  };
}

export function maxParcelasCrediario(empresa: EmpresaVenda): number {
  const max = Number(empresa.crediario_max_parcelas ?? 3);
  return Number.isFinite(max) && max >= 1 ? Math.min(24, Math.floor(max)) : 3;
}

function somarMeses(data: Date, meses: number): Date {
  const d = new Date(data);
  d.setMonth(d.getMonth() + meses);
  return d;
}

function dataISO(data: Date): string {
  return data.toISOString().slice(0, 10);
}

/** Produtos que a cliente pode reservar pelo link de agendamento. */
export async function listarProdutosVenda(empresa: EmpresaVenda) {
  const base = { produtos: [] as Array<{ id: string; nome: string; preco: number; esgotado: boolean; imagem_url?: string | null; tipo_medida?: string }>, formas: formasPagamento(empresa), max_parcelas: maxParcelasCrediario(empresa), entrega: configEntrega(empresa), tipo: empresa.tipo ?? 'agendamento', nome_empresa: empresa.nome_exibicao };
  // Comércio (V2): vitrine usa o catálogo do balcão, quando ativada.
  if (empresa.tipo === 'comercio') {
    if (empresa.vitrine_ativa !== true) return base;
    try {
      const { data, error } = await db()
        .from('produtos_comercio')
        .select('id, nome, preco, estoque, imagem_url, tipo_medida')
        .eq('empresa_id', empresa.id)
        .eq('ativo', true)
        .eq('disponivel_venda', true)
        .order('nome');
      if (error) return base;
      return {
        ...base,
        produtos: (data ?? []).map((p) => ({
          id: p.id,
          nome: p.nome,
          preco: Number(p.preco),
          esgotado: Number(p.estoque ?? 0) <= 0,
          imagem_url: p.imagem_url ?? null,
          tipo_medida: p.tipo_medida,
        })),
      };
    } catch {
      return base;
    }
  }
  // Loja vende em qualquer plano; salões/turmas precisam do financeiro (Intermediário+).
  if (empresa.tipo !== 'loja' && !planoDe(empresa.plano).financeiro) return base;
  try {
    const { data, error } = await db()
      .from('produtos')
      .select('id, nome, preco_venda, estoque_qtd')
      .eq('empresa_id', empresa.id)
      .eq('disponivel_venda', true)
      .not('preco_venda', 'is', null)
      .order('nome');
    if (error) return base;
    return {
      ...base,
      produtos: (data ?? []).map((p) => ({
        id: p.id,
        nome: p.nome,
        preco: Number(p.preco_venda),
        esgotado: p.estoque_qtd !== null && p.estoque_qtd !== undefined && Number(p.estoque_qtd) <= 0,
      })),
    };
  } catch {
    return base;
  }
}

interface ItemReserva { produto_id: string; quantidade: number }

export async function criarReservaProduto(
  empresa: EmpresaVenda,
  dados: { clienteId?: string; clienteNome: string; clienteTelefone: string; itens: ItemReserva[]; formaPagamento: FormaPagamentoProduto; agendamentoId?: string; parcelas?: number; entrada?: number; entregaTipo?: 'retirada' | 'entrega'; endereco?: string },
) {
  const supabase = db();
  const formas = formasPagamento(empresa);
  if (!formas[dados.formaPagamento]) throw badRequest('Esta forma de pagamento não está disponível para produtos.');
  if (dados.itens.length === 0) throw badRequest('Escolha ao menos um produto.');

  const ids = dados.itens.map((i) => i.produto_id);
  interface ProdutoReserva { id: string; nome: string; custo: number; preco: number; estoque: number | null; comercio: boolean }
  let catalogo: ProdutoReserva[] = [];
  if (empresa.tipo === 'comercio') {
    if (empresa.vitrine_ativa !== true) throw badRequest('A vitrine online desta loja não está ativa.');
    const { data, error } = await supabase
      .from('produtos_comercio')
      .select('id, nome, custo, preco, estoque, disponivel_venda, ativo')
      .eq('empresa_id', empresa.id)
      .in('id', ids);
    if (error) throw error;
    catalogo = (data ?? []).filter((p) => p.ativo && p.disponivel_venda).map((p) => ({ id: p.id, nome: p.nome, custo: Number(p.custo ?? 0), preco: Number(p.preco), estoque: Number(p.estoque ?? 0), comercio: true }));
  } else {
    const { data, error } = await supabase
      .from('produtos')
      .select('id, nome, custo, preco_venda, estoque_qtd, disponivel_venda')
      .eq('empresa_id', empresa.id)
      .in('id', ids);
    if (error) throw error;
    catalogo = (data ?? []).filter((p) => p.disponivel_venda && p.preco_venda !== null).map((p) => ({ id: p.id, nome: p.nome, custo: Number(p.custo ?? 0), preco: Number(p.preco_venda), estoque: p.estoque_qtd === null || p.estoque_qtd === undefined ? null : Number(p.estoque_qtd), comercio: false }));
  }
  const porId = new Map(catalogo.map((p) => [p.id, p]));

  let subtotal = 0;
  const itensValidados = dados.itens.map((item) => {
    const produto = porId.get(item.produto_id);
    if (!produto) throw notFound('Produto não disponível para reserva');
    const quantidade = Number(item.quantidade);
    if (!(quantidade > 0)) throw badRequest('Quantidade inválida');
    if (produto.estoque !== null && produto.estoque < quantidade) {
      throw badRequest(`O produto ${produto.nome} está esgotado no momento.`);
    }
    subtotal += produto.preco * quantidade;
    return { produto, quantidade };
  });
  subtotal = Math.round(subtotal * 100) / 100;

  // Frete adiado (decisão 2026-12-10): por enquanto o pedido é só reserva,
  // sem escolha de entrega/frete. A loja combina a entrega com o cliente
  // depois; a questão do frete volta quando o site estiver pronto.
  const entregaTipo: 'retirada' | 'entrega' = 'retirada' as 'retirada' | 'entrega';
  const taxaEntrega = taxaDeEntrega(empresa, subtotal, entregaTipo);
  const total = Math.round((subtotal + taxaEntrega) * 100) / 100;

  // Valida o crediário ANTES de criar a reserva (senão uma entrada ou
  // número de parcelas inválido deixaria reserva órfã e estoque baixado).
  interface ParcelaGerada { numero: number; valor: number; vencimento: string }
  let parcelasGeradas: ParcelaGerada[] = [];
  if (dados.formaPagamento === 'crediario') {
    const qtdParcelas = Math.floor(Number(dados.parcelas ?? maxParcelasCrediario(empresa)));
    if (!(qtdParcelas >= 1) || qtdParcelas > maxParcelasCrediario(empresa)) throw badRequest(`Escolha de 1 a ${maxParcelasCrediario(empresa)} parcelas.`);
    const entrada = Math.round(Number(dados.entrada ?? 0) * 100) / 100;
    if (entrada < 0 || entrada >= total) throw badRequest('A entrada precisa ser menor que o total.');
    const restante = Math.round((total - entrada) * 100) / 100;
    const valorParcela = Math.round((restante / qtdParcelas) * 100) / 100;
    const hoje = new Date();
    if (entrada > 0) parcelasGeradas.push({ numero: 0, valor: entrada, vencimento: dataISO(hoje) });
    for (let i = 1; i <= qtdParcelas; i++) {
      const valor = i === qtdParcelas ? Math.round((restante - valorParcela * (qtdParcelas - 1)) * 100) / 100 : valorParcela;
      parcelasGeradas.push({ numero: i, valor, vencimento: dataISO(somarMeses(hoje, i)) });
    }
  }

  const baseReserva = {
    empresa_id: empresa.id,
    cliente_id: dados.clienteId ?? null,
    cliente_nome: dados.clienteNome,
    cliente_telefone: dados.clienteTelefone,
    agendamento_id: dados.agendamentoId ?? null,
    forma_pagamento: dados.formaPagamento,
    status: 'reservado',
    total,
  };
  let reserva: { id: string } | null = null;
  {
    const { data, error: rError } = await supabase
      .from('produto_reservas')
      .insert({ ...baseReserva, entrega_tipo: entregaTipo, endereco: entregaTipo === 'entrega' ? dados.endereco!.trim() : null, taxa_entrega: taxaEntrega })
      .select('*')
      .single();
    if (!rError) reserva = data;
    else {
      // Script 66 ainda não rodado: grava sem os campos de entrega.
      const { data: data2, error: rError2 } = await supabase.from('produto_reservas').insert(baseReserva).select('*').single();
      if (rError2) throw rError2;
      reserva = data2;
    }
  }
  if (!reserva) throw new Error('Não foi possível criar a reserva');

  {
    const itensInsert = itensValidados.map(({ produto, quantidade }) => ({
      reserva_id: reserva!.id,
      produto_id: produto.comercio ? null : produto.id,
      produto_comercio_id: produto.comercio ? produto.id : null,
      nome: produto.nome,
      quantidade,
      valor_unitario: produto.preco,
      custo_unitario: produto.custo,
    }));
    const { error: iError } = await supabase.from('produto_reserva_itens').insert(itensInsert);
    if (iError) {
      await supabase.from('produto_reserva_itens').insert(itensInsert.map(({ produto_comercio_id: _omit, ...resto }) => resto));
    }
  }

  // Reserva segura o estoque; cancelar devolve.
  for (const { produto, quantidade } of itensValidados) {
    if (produto.estoque === null) continue;
    if (produto.comercio) {
      await supabase.from('produtos_comercio').update({ estoque: Math.max(0, produto.estoque - quantidade) }).eq('id', produto.id);
    } else if (planoDe(empresa.plano).estoqueProdutos || empresa.tipo === 'loja') {
      await supabase.from('produtos').update({ estoque_qtd: Math.max(0, produto.estoque - quantidade) }).eq('id', produto.id);
    }
  }

  // Crediário: grava as parcelas já validadas (entrada = parcela 0).
  if (dados.formaPagamento === 'crediario' && parcelasGeradas.length > 0) {
    await supabase.from('produto_parcelas').insert(parcelasGeradas.map((p) => ({ reserva_id: reserva.id, numero: p.numero, valor: p.valor, vencimento: p.vencimento })));
  }

  let pix: { valor: number; copia_cola: string; qr_code_url: string } | null = null;
  const valorPix = dados.formaPagamento === 'pix' ? total : dados.formaPagamento === 'crediario' ? (parcelasGeradas.find((p) => p.numero === 0)?.valor ?? 0) : 0;
  if (valorPix > 0 && empresa.pix_chave) {
    const gerado = await gerarPixComValor({
      chave: empresa.pix_chave,
      nomeRecebedor: empresa.pix_nome_recebedor || empresa.nome_exibicao,
      cidade: empresa.pix_cidade || 'BRASIL',
      valor: valorPix,
      txid: reserva.id.replace(/-/g, '').slice(0, 25),
      descricao: itensValidados.length === 1 ? `${itensValidados[0].quantidade}x ${itensValidados[0].produto.nome}` : `${itensValidados.reduce((soma, i) => soma + i.quantidade, 0)} itens ${empresa.nome_exibicao}`,
    });
    pix = { valor: valorPix, copia_cola: gerado.copia_cola, qr_code_url: gerado.qr_code_url };
  }

  // Confirmação no WhatsApp (texto livre; se a janela estiver fechada,
  // a tela de confirmação já mostra o Pix). Demos não enviam.
  if (!empresa.demo) {
    void (async () => {
      try {
        const destino = telefoneCanonicoMeta(dados.clienteTelefone) ?? normalizarWhatsapp(dados.clienteTelefone);
        if (!destino) return;
        const { data: conexao } = await supabase.from('whatsapp_conexoes').select('*').eq('empresa_id', empresa.id).eq('status', 'conectado').maybeSingle();
        if (!conexao) return;
        const lista = itensValidados.map(({ produto, quantidade }) => `${quantidade}× ${produto.nome}`).join(', ');
        const linhaEntrega = entregaTipo === 'entrega' ? `\nEntrega em: ${dados.endereco!.trim()}${taxaEntrega > 0 ? ` (taxa de R$ ${taxaEntrega.toFixed(2).replace('.', ',')})` : ' (frete grátis)'}` : '\nRetirada na loja.';
        const valor = `R$ ${total.toFixed(2).replace('.', ',')}`;
        const formatar = (v: number) => `R$ ${v.toFixed(2).replace('.', ',')}`;
        const pagamento =
          dados.formaPagamento === 'crediario'
            ? [
                `Pagamento no crediário: ${parcelasGeradas.filter((p) => p.numero > 0).length}× de ${formatar(parcelasGeradas.find((p) => p.numero === 1)?.valor ?? 0)}${parcelasGeradas.some((p) => p.numero === 0) ? `, com entrada de ${formatar(parcelasGeradas[0].valor)}` : ''}.`,
                pix ? `Pague a entrada pelo Pix:\n${pix.copia_cola}` : '',
                `Um dia antes de cada vencimento te mandamos o Pix da parcela por aqui. ${entregaTipo === 'entrega' ? 'Entregaremos no endereço informado.' : 'Retire seu produto na loja!'}`,
              ].filter(Boolean).join('\n')
            : dados.formaPagamento === 'pix' && pix
              ? `Pagamento via Pix de ${valor}. Copie o código para pagar:\n${pix.copia_cola}\n\n${entregaTipo === 'entrega' ? 'Assim que pagar, preparamos sua entrega.' : 'Assim que pagar, é só retirar na loja.'}`
              : dados.formaPagamento === 'cartao'
                ? `Pagamento de ${valor} no cartão, ${entregaTipo === 'entrega' ? 'na entrega' : 'na retirada'}.`
                : `Pagamento de ${valor} em dinheiro, ${entregaTipo === 'entrega' ? 'na entrega' : 'na retirada'}.`;
        await enviarTextoServicoMetaCloud(
          conexao as never,
          destino,
          `Olá, ${dados.clienteNome}! Você reservou: ${lista}.\nTotal: ${valor}.${linhaEntrega}\n${pagamento}\n\nObrigada pela preferência! 💛`,
        );
      } catch (err) {
        console.error('[reserva-produto] falha no WhatsApp', err);
      }
    })();
  }

  return {
    reserva_id: reserva.id,
    total,
    subtotal,
    taxa_entrega: taxaEntrega,
    entrega_tipo: entregaTipo,
    forma_pagamento: dados.formaPagamento,
    itens: itensValidados.map(({ produto, quantidade }) => ({ nome: produto.nome, quantidade, valor_unitario: produto.preco })),
    parcelas: parcelasGeradas,
    pix,
  };
}

/** Cancelar devolve o estoque reservado e cancela as parcelas pendentes. */
export async function cancelarReservaProduto(empresa: EmpresaVenda, reservaId: string): Promise<void> {
  const supabase = db();
  const { data: reserva } = await supabase.from('produto_reservas').select('id, status').eq('id', reservaId).eq('empresa_id', empresa.id).maybeSingle();
  if (!reserva || reserva.status === 'cancelado') return;
  try {
    await supabase.from('produto_parcelas').update({ status: 'cancelado' }).eq('reserva_id', reservaId).eq('status', 'pendente');
  } catch { /* sem parcelas */ }
  {
    let itens: Array<{ produto_id: string | null; produto_comercio_id?: string | null; quantidade: number }> | null = null;
    const comComercio = await supabase.from('produto_reserva_itens').select('produto_id, produto_comercio_id, quantidade').eq('reserva_id', reservaId);
    if (!comComercio.error) itens = (comComercio.data ?? []) as Array<{ produto_id: string | null; produto_comercio_id?: string | null; quantidade: number }>;
    else {
      const semComercio = await supabase.from('produto_reserva_itens').select('produto_id, quantidade').eq('reserva_id', reservaId);
      itens = (semComercio.data ?? []) as Array<{ produto_id: string | null; quantidade: number }>;
    }
    for (const item of itens ?? []) {
      if (item.produto_comercio_id) {
        const { data: prod } = await supabase.from('produtos_comercio').select('estoque').eq('id', item.produto_comercio_id).maybeSingle();
        if (prod) await supabase.from('produtos_comercio').update({ estoque: Number(prod.estoque ?? 0) + Number(item.quantidade) }).eq('id', item.produto_comercio_id);
      } else if (item.produto_id && (planoDe(empresa.plano).estoqueProdutos || empresa.tipo === 'loja')) {
        const { data: prod } = await supabase.from('produtos').select('estoque_qtd').eq('id', item.produto_id).maybeSingle();
        if (prod && prod.estoque_qtd !== null && prod.estoque_qtd !== undefined) {
          await supabase.from('produtos').update({ estoque_qtd: Number(prod.estoque_qtd) + Number(item.quantidade) }).eq('id', item.produto_id);
        }
      }
    }
  }
}

/**
 * Lembrete do crediário: um dia antes do vencimento (e no dia, se
 * ainda não foi), manda WhatsApp com o Pix da parcela.
 */
export async function processarLembretesParcelas(): Promise<void> {
  const supabase = db();
  const hoje = new Date(new Date().getTime() - 3 * 60 * 60_000);
  const amanha = new Date(hoje.getTime() + 24 * 60 * 60_000);
  const { data: parcelas, error } = await supabase
    .from('produto_parcelas')
    .select('id, numero, valor, vencimento, reserva_id')
    .eq('status', 'pendente')
    .eq('lembrete_enviado', false)
    .in('vencimento', [dataISO(hoje), dataISO(amanha)])
    .limit(50);
  if (error || !parcelas || parcelas.length === 0) return;
  for (const parcela of parcelas) {
    try {
      const { data: reserva } = await supabase
        .from('produto_reservas')
        .select('id, empresa_id, cliente_nome, cliente_telefone, status, total')
        .eq('id', parcela.reserva_id)
        .maybeSingle();
      if (!reserva || reserva.status === 'cancelado') continue;
      const { data: empresa } = await supabase.from('empresas').select('id, nome_exibicao, demo, pix_chave, pix_nome_recebedor, pix_cidade').eq('id', reserva.empresa_id).maybeSingle();
      if (!empresa || empresa.demo) continue;
      const { data: conexao } = await supabase.from('whatsapp_conexoes').select('*').eq('empresa_id', empresa.id).eq('status', 'conectado').maybeSingle();
      if (!conexao) continue;
      const destino = telefoneCanonicoMeta(reserva.cliente_telefone) ?? normalizarWhatsapp(reserva.cliente_telefone);
      if (!destino) continue;
      const { data: todas } = await supabase.from('produto_parcelas').select('numero').eq('reserva_id', reserva.id).gt('numero', 0);
      const totalParcelas = (todas ?? []).length;
      const valor = `R$ ${Number(parcela.valor).toFixed(2).replace('.', ',')}`;
      const venceHoje = parcela.vencimento === dataISO(hoje);
      const rotulo = parcela.numero === 0 ? 'a entrada' : `a parcela ${parcela.numero}/${totalParcelas}`;
      let texto = `Olá, ${reserva.cliente_nome}! ${venceHoje ? 'Hoje vence' : 'Amanhã vence'} ${rotulo} do seu produto na ${empresa.nome_exibicao}: ${valor}.`;
      if (empresa.pix_chave) {
        const gerado = await gerarPixComValor({
          chave: empresa.pix_chave,
          nomeRecebedor: empresa.pix_nome_recebedor || empresa.nome_exibicao,
          cidade: empresa.pix_cidade || 'BRASIL',
          valor: Number(parcela.valor),
          txid: parcela.id.replace(/-/g, '').slice(0, 25),
          descricao: parcela.numero === 0 ? `Entrada ${empresa.nome_exibicao}` : `Parcela ${parcela.numero}/${totalParcelas} ${empresa.nome_exibicao}`,
        });
        texto += `\n\nPague pelo Pix copia e cola:\n${gerado.copia_cola}`;
      }
      texto += '\n\nQualquer dúvida, é só responder por aqui. Obrigada! 💛';
      await enviarTextoServicoMetaCloud(conexao as never, destino, texto);
      await supabase.from('produto_parcelas').update({ lembrete_enviado: true }).eq('id', parcela.id);
    } catch (err) {
      console.error('[crediario] falha no lembrete da parcela', parcela.id, err);
    }
  }
}
