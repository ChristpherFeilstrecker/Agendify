import { badRequest, notFound } from '../utils/errors';
import { db, type Empresa } from './empresaService';
import { gerarPixComValor } from './pixService';

export type TipoMedida = 'unidade' | 'peso' | 'metro' | 'dose';

export interface ProdutoComercio {
  id: string;
  empresa_id: string;
  nome: string;
  tipo_medida: TipoMedida;
  preco: number;
  custo: number;
  estoque: number;
  estoque_minimo: number;
  doses_por_garrafa: number | null;
  garrafas_estoque: number;
  doses_restantes_garrafa: number;
  ativo: boolean;
  criado_em: string;
}

function arredondar(v: number): number {
  return Math.round(v * 100) / 100;
}

/** Custo por dose = custo da garrafa / doses por garrafa. */
export function custoPorDose(produto: Pick<ProdutoComercio, 'custo' | 'doses_por_garrafa'>): number {
  if (!produto.doses_por_garrafa || produto.doses_por_garrafa <= 0) return 0;
  return arredondar(Number(produto.custo) / produto.doses_por_garrafa);
}

/** Subtotal de um item: quantidade (un/kg/m/doses) × preço da medida. */
export function subtotalItem(quantidade: number, preco: number): number {
  return arredondar(quantidade * preco);
}

export interface ResultadoDose {
  dosesRestantes: number;
  garrafasEstoque: number;
  garrafasFechadas: number;
}

/**
 * Baixa de doses: consome da garrafa aberta; ao zerar, fecha a garrafa
 * (conta 1 fechamento) e abre a próxima do estoque, se houver.
 */
export function baixarDoses(
  dosesRestantes: number,
  garrafasEstoque: number,
  dosesPorGarrafa: number,
  dosesVendidas: number,
): ResultadoDose {
  let restantes = dosesRestantes;
  let garrafas = garrafasEstoque;
  let fechadas = 0;
  let faltam = dosesVendidas;
  if (restantes === 0 && garrafas > 0) {
    garrafas -= 1;
    restantes = dosesPorGarrafa;
  }
  while (faltam > 0) {
    if (restantes <= 0) throw badRequest('Sem doses em estoque para este produto');
    const usa = Math.min(restantes, faltam);
    restantes -= usa;
    faltam -= usa;
    if (restantes === 0) {
      fechadas += 1;
      if (faltam > 0) {
        if (garrafas <= 0) throw badRequest('Sem garrafas em estoque para continuar a venda');
        garrafas -= 1;
        restantes = dosesPorGarrafa;
      }
    }
  }
  return { dosesRestantes: restantes, garrafasEstoque: garrafas, garrafasFechadas: fechadas };
}

export async function listarProdutos(empresaId: string): Promise<ProdutoComercio[]> {
  const { data, error } = await db()
    .from('produtos_comercio')
    .select('*')
    .eq('empresa_id', empresaId)
    .eq('ativo', true)
    .order('nome', { ascending: true });
  if (error) throw error;
  return (data ?? []) as ProdutoComercio[];
}

export interface DadosProduto {
  nome: string;
  tipo_medida: TipoMedida;
  preco: number;
  custo?: number;
  estoque?: number;
  estoque_minimo?: number;
  doses_por_garrafa?: number | null;
  garrafas_estoque?: number;
  imagem_url?: string | null;
}

export async function criarProduto(empresaId: string, dados: DadosProduto): Promise<ProdutoComercio> {
  const { data, error } = await db()
    .from('produtos_comercio')
    .insert({
      empresa_id: empresaId,
      nome: dados.nome,
      tipo_medida: dados.tipo_medida,
      preco: dados.preco,
      custo: dados.custo ?? 0,
      estoque: dados.tipo_medida === 'dose' ? 0 : (dados.estoque ?? 0),
      estoque_minimo: dados.estoque_minimo ?? 0,
      doses_por_garrafa: dados.tipo_medida === 'dose' ? (dados.doses_por_garrafa ?? null) : null,
      garrafas_estoque: dados.tipo_medida === 'dose' ? (dados.garrafas_estoque ?? 0) : 0,
      doses_restantes_garrafa: 0,
    })
    .select('*')
    .single();
  if (error) throw error;
  return data as ProdutoComercio;
}

export async function atualizarProduto(
  empresaId: string,
  produtoId: string,
  dados: Partial<DadosProduto> & { ativo?: boolean; destaque?: boolean; descricao?: string | null },
): Promise<ProdutoComercio> {
  const patch: Record<string, unknown> = {};
  if (dados.nome !== undefined) patch.nome = dados.nome;
  if (dados.tipo_medida !== undefined) patch.tipo_medida = dados.tipo_medida;
  if (dados.preco !== undefined) patch.preco = dados.preco;
  if (dados.custo !== undefined) patch.custo = dados.custo;
  if (dados.estoque !== undefined) patch.estoque = dados.estoque;
  if (dados.estoque_minimo !== undefined) patch.estoque_minimo = dados.estoque_minimo;
  if (dados.doses_por_garrafa !== undefined) patch.doses_por_garrafa = dados.doses_por_garrafa;
  if (dados.garrafas_estoque !== undefined) patch.garrafas_estoque = dados.garrafas_estoque;
  if (dados.ativo !== undefined) patch.ativo = dados.ativo;
  if (dados.imagem_url !== undefined) patch.imagem_url = dados.imagem_url;
  if (dados.destaque !== undefined) patch.destaque = dados.destaque;
  if (dados.descricao !== undefined) patch.descricao = dados.descricao;
  let { data, error } = await db()
    .from('produtos_comercio')
    .update(patch)
    .eq('id', produtoId)
    .eq('empresa_id', empresaId)
    .select('*')
    .maybeSingle();
  // Coluna nova (destaque script 77 / descricao script 78) ainda não rodada: salva o resto sem ela.
  if (error && (error.code === '42703' || error.code === 'PGRST204') && ('destaque' in patch || 'descricao' in patch)) {
    delete patch.destaque;
    delete patch.descricao;
    ({ data, error } = await db()
      .from('produtos_comercio')
      .update(patch)
      .eq('id', produtoId)
      .eq('empresa_id', empresaId)
      .select('*')
      .maybeSingle());
  }
  if (error) throw error;
  if (!data) throw notFound('Produto não encontrado');
  return data as ProdutoComercio;
}

export interface ItemVendaEntrada {
  produto_id: string;
  quantidade: number;
}

export async function criarVenda(
  empresa: Empresa,
  itens: ItemVendaEntrada[],
  formaPagamento: 'pix' | 'dinheiro' | 'cartao',
) {
  if (itens.length === 0) throw badRequest('Adicione pelo menos um produto');
  const produtos = await listarProdutos(empresa.id);
  const porId = new Map(produtos.map((p) => [p.id, p]));

  const linhas: Array<{
    produto: ProdutoComercio;
    quantidade: number;
    subtotal: number;
    custoUnitario: number;
    novoEstoque?: number;
    dose?: ResultadoDose;
  }> = [];
  let total = 0;
  let custoTotal = 0;

  for (const item of itens) {
    const produto = porId.get(item.produto_id);
    if (!produto) throw badRequest('Produto não encontrado ou inativo');
    if (!(item.quantidade > 0)) throw badRequest(`Quantidade inválida para ${produto.nome}`);
    const subtotal = subtotalItem(item.quantidade, Number(produto.preco));
    total = arredondar(total + subtotal);
    if (produto.tipo_medida === 'dose') {
      const doses = Math.round(item.quantidade);
      if (!produto.doses_por_garrafa) throw badRequest(`${produto.nome}: informe as doses por garrafa no cadastro`);
      const dose = baixarDoses(
        Number(produto.doses_restantes_garrafa),
        Number(produto.garrafas_estoque),
        Number(produto.doses_por_garrafa),
        doses,
      );
      const custoUnitario = custoPorDose(produto);
      custoTotal = arredondar(custoTotal + custoUnitario * doses);
      linhas.push({ produto, quantidade: doses, subtotal, custoUnitario, dose });
    } else {
      const novoEstoque = Number(produto.estoque) - item.quantidade;
      if (novoEstoque < 0) throw badRequest(`Estoque insuficiente de ${produto.nome}`);
      custoTotal = arredondar(custoTotal + Number(produto.custo) * item.quantidade);
      linhas.push({ produto, quantidade: item.quantidade, subtotal, custoUnitario: Number(produto.custo), novoEstoque });
    }
  }

  let pix: { copia_cola: string; qr_code_url: string } | null = null;
  if (formaPagamento === 'pix') {
    if (!empresa.pix_chave) throw badRequest('Cadastre a chave Pix do comércio nas configurações para vender com Pix');
    pix = await gerarPixComValor({
      chave: empresa.pix_chave,
      nomeRecebedor: empresa.pix_nome_recebedor ?? empresa.nome_exibicao,
      cidade: empresa.pix_cidade ?? 'Rolante',
      valor: total,
      txid: `V2${Date.now().toString(36).toUpperCase()}`,
      descricao: linhas.length === 1 ? `${linhas[0].quantidade}x ${linhas[0].produto.nome}` : `${linhas.length} itens ${empresa.nome_exibicao}`,
    });
  }

  const { data: venda, error } = await db()
    .from('vendas')
    .insert({
      empresa_id: empresa.id,
      total,
      custo_total: custoTotal,
      forma_pagamento: formaPagamento,
      pix_copia_cola: pix?.copia_cola ?? null,
    })
    .select('*')
    .single();
  if (error) throw error;

  const { error: itensError } = await db().from('venda_itens').insert(
    linhas.map((l) => ({
      venda_id: venda.id,
      produto_id: l.produto.id,
      nome: l.produto.nome,
      tipo_medida: l.produto.tipo_medida,
      quantidade: l.quantidade,
      preco_unitario: Number(l.produto.preco),
      custo_unitario: l.custoUnitario,
      subtotal: l.subtotal,
    })),
  );
  if (itensError) throw itensError;

  for (const l of linhas) {
    if (l.dose) {
      await db()
        .from('produtos_comercio')
        .update({
          doses_restantes_garrafa: l.dose.dosesRestantes,
          garrafas_estoque: l.dose.garrafasEstoque,
        })
        .eq('id', l.produto.id);
      for (let i = 0; i < l.dose.garrafasFechadas; i += 1) {
        const dosesGarrafa = Number(l.produto.doses_por_garrafa);
        const receita = arredondar(dosesGarrafa * Number(l.produto.preco));
        const custo = Number(l.produto.custo);
        await db().from('garrafa_fechamentos').insert({
          empresa_id: empresa.id,
          produto_id: l.produto.id,
          doses_vendidas: dosesGarrafa,
          receita,
          custo,
          lucro: arredondar(receita - custo),
        });
      }
    } else if (l.novoEstoque !== undefined) {
      await db().from('produtos_comercio').update({ estoque: l.novoEstoque }).eq('id', l.produto.id);
    }
  }

  return { venda, total, custo_total: custoTotal, lucro: arredondar(total - custoTotal), pix };
}

export async function cancelarVenda(empresaId: string, vendaId: string) {
  const { data: venda, error } = await db()
    .from('vendas')
    .select('*')
    .eq('id', vendaId)
    .eq('empresa_id', empresaId)
    .maybeSingle();
  if (error) throw error;
  if (!venda) throw notFound('Venda não encontrada');
  if (venda.status === 'cancelada') throw badRequest('Esta venda já está cancelada');
  const { data: itens } = await db().from('venda_itens').select('*').eq('venda_id', vendaId);
  for (const item of itens ?? []) {
    if (!item.produto_id) continue;
    const { data: produto } = await db().from('produtos_comercio').select('*').eq('id', item.produto_id).maybeSingle();
    if (!produto) continue;
    if (produto.tipo_medida === 'dose') {
      // Devolve as doses à garrafa aberta (sem reabrir fechamentos antigos).
      await db()
        .from('produtos_comercio')
        .update({ doses_restantes_garrafa: Number(produto.doses_restantes_garrafa) + Number(item.quantidade) })
        .eq('id', produto.id);
    } else {
      await db()
        .from('produtos_comercio')
        .update({ estoque: Number(produto.estoque) + Number(item.quantidade) })
        .eq('id', produto.id);
    }
  }
  const { data, error: uError } = await db()
    .from('vendas')
    .update({ status: 'cancelada' })
    .eq('id', vendaId)
    .select('*')
    .single();
  if (uError) throw uError;
  return data;
}

export async function financeiroComercio(empresaId: string, inicio?: string, fim?: string) {
  const { data: vendas, error } = await db()
    .from('vendas')
    .select('*')
    .eq('empresa_id', empresaId)
    .order('criado_em', { ascending: false })
    .limit(500);
  if (error) throw error;
  const hoje = new Date().toISOString().slice(0, 10);
  const de = inicio && /^\d{4}-\d{2}-\d{2}$/.test(inicio) ? inicio : hoje;
  const ate = fim && /^\d{4}-\d{2}-\d{2}$/.test(fim) ? fim : de;
  const concluidas = (vendas ?? []).filter((v) => v.status === 'concluida');
  const doDia = concluidas.filter((v) => {
    const dia = String(v.criado_em).slice(0, 10);
    return dia >= de && dia <= ate;
  });
  const idsPeriodo = (vendas ?? []).filter((v) => {
    const dia = String(v.criado_em).slice(0, 10);
    return dia >= de && dia <= ate;
  }).map((v) => v.id);
  const { data: itensPeriodo } = idsPeriodo.length > 0
    ? await db().from('venda_itens').select('venda_id, nome, quantidade, tipo_medida, preco_unitario, subtotal').in('venda_id', idsPeriodo)
    : { data: [] as never[] };
  const itensPorVenda = new Map<string, unknown[]>();
  for (const it of itensPeriodo ?? []) {
    const lista = itensPorVenda.get(it.venda_id) ?? [];
    lista.push(it);
    itensPorVenda.set(it.venda_id, lista);
  }
  const somar = (lista: typeof concluidas, campo: 'total' | 'custo_total') =>
    arredondar(lista.reduce((s, v) => s + Number(v[campo]), 0));
  const porForma = (forma: string) => somar(doDia.filter((v) => v.forma_pagamento === forma), 'total');
  const { data: fechamentos } = await db()
    .from('garrafa_fechamentos')
    .select('*')
    .eq('empresa_id', empresaId)
    .order('fechado_em', { ascending: false })
    .limit(20);
  const produtos = await listarProdutos(empresaId);
  const estoqueBaixo = produtos.filter((p) =>
    p.tipo_medida === 'dose'
      ? Number(p.garrafas_estoque) === 0 && Number(p.doses_restantes_garrafa) <= 2
      : Number(p.estoque) <= Number(p.estoque_minimo),
  );
  return {
    hoje: {
      vendas: doDia.length,
      total: somar(doDia, 'total'),
      custo: somar(doDia, 'custo_total'),
      lucro: arredondar(somar(doDia, 'total') - somar(doDia, 'custo_total')),
      pix: porForma('pix'),
      dinheiro: porForma('dinheiro'),
      cartao: porForma('cartao'),
    },
    periodo: { de, ate },
    vendas: (vendas ?? [])
      .filter((v) => { const dia = String(v.criado_em).slice(0, 10); return dia >= de && dia <= ate; })
      .slice(0, 100)
      .map((v) => ({ ...v, itens: itensPorVenda.get(v.id) ?? [] })),
    garrafa_fechamentos: fechamentos ?? [],
    estoque_baixo: estoqueBaixo.map((p) => ({ id: p.id, nome: p.nome, estoque: p.estoque, doses_restantes_garrafa: p.doses_restantes_garrafa, garrafas_estoque: p.garrafas_estoque })),
  };
}
