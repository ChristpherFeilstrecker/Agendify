import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, apiForm, formatarPreco } from '../api';
import CampoImagem from '../components/CampoImagem';
import CampoSenha from '../components/CampoSenha';

type TipoMedida = 'unidade' | 'peso' | 'metro' | 'dose';

interface Produto {
  id: string;
  nome: string;
  tipo_medida: TipoMedida;
  preco: number;
  custo: number;
  estoque: number;
  estoque_minimo: number;
  doses_por_garrafa: number | null;
  garrafas_estoque: number;
  doses_restantes_garrafa: number;
  disponivel_venda?: boolean;
  destaque?: boolean;
  imagem_url?: string | null;
  descricao?: string | null;
}

interface Reserva {
  id: string;
  cliente_nome: string;
  cliente_telefone: string;
  forma_pagamento: string;
  status: string;
  total: number;
  criado_em: string;
  entrega_tipo?: string;
  endereco?: string | null;
  taxa_entrega?: number;
  produto_reserva_itens?: Array<{ nome: string; quantidade: number; valor_unitario: number }>;
}

interface ItemCarrinho {
  produto: Produto;
  quantidade: number;
}

interface Financeiro {
  hoje: { vendas: number; total: number; custo: number; lucro: number; pix: number; dinheiro: number; cartao: number };
  periodo?: { de: string; ate: string };
  vendas: Array<{ id: string; total: number; forma_pagamento: string; status: string; criado_em: string; itens?: Array<{ nome: string; quantidade: number; tipo_medida: string }> }>;
  garrafa_fechamentos: Array<{ id: string; doses_vendidas: number; receita: number; custo: number; lucro: number; fechado_em: string }>;
  estoque_baixo: Array<{ id: string; nome: string }>;
}

const ROTULO_MEDIDA: Record<TipoMedida, string> = {
  unidade: 'unidade',
  peso: 'kg',
  metro: 'metro',
  dose: 'dose',
};

function rotuloEstoque(p: Produto): string {
  if (p.tipo_medida === 'dose') {
    return `${p.doses_restantes_garrafa} doses na garrafa aberta · ${p.garrafas_estoque} garrafa(s) fechada(s)`;
  }
  const qtd = Number(p.estoque);
  const rotulo = p.tipo_medida === 'unidade' ? (qtd === 1 ? 'unidade' : 'unidades') : p.tipo_medida === 'metro' ? (qtd === 1 ? 'metro' : 'metros') : ROTULO_MEDIDA[p.tipo_medida];
  return `Estoque: ${qtd.toLocaleString('pt-BR')} ${rotulo}`;
}

export default function ComercioApp() {
  const { slug = '' } = useParams();
  const chaveToken = `plinweb-admin-${slug}`;
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(chaveToken));
  const [usuario, setUsuario] = useState('');
  const [senha, setSenha] = useState('');
  const [nomeEmpresa, setNomeEmpresa] = useState('');
  const [produtos, setProdutos] = useState<Produto[]>([]);
  const [financeiro, setFinanceiro] = useState<Financeiro | null>(null);
  const [aba, setAba] = useState<'venda' | 'produtos' | 'vitrine' | 'financeiro' | 'config'>('venda');
  const [vitrine, setVitrine] = useState<{ vitrine_ativa: boolean; pix: boolean; cartao: boolean; dinheiro: boolean; entrega_ativo: boolean; taxa_entrega: number; frete_gratis_acima: number | null }>({ vitrine_ativa: false, pix: true, cartao: true, dinheiro: true, entrega_ativo: false, taxa_entrega: 0, frete_gratis_acima: null });
  const [produtosSiteAtivo, setProdutosSiteAtivo] = useState(true);
  const [reservas, setReservas] = useState<Reserva[]>([]);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [carregando, setCarregando] = useState(false);
  const [busca, setBusca] = useState('');
  const [carrinho, setCarrinho] = useState<ItemCarrinho[]>([]);
  const [quantidades, setQuantidades] = useState<Record<string, string>>({});
  const [pixTela, setPixTela] = useState<{ vendaId: string; total: number; copiaCola: string; qr: string } | null>(null);
  const [copiado, setCopiado] = useState(false);

  const [formProduto, setFormProduto] = useState({
    nome: '', tipo_medida: 'unidade' as TipoMedida, preco: '', custo: '', estoque: '', estoque_minimo: '', doses_por_garrafa: '', garrafas_estoque: '',
  });
  const [editando, setEditando] = useState<string | null>(null);
  const [pixForm, setPixForm] = useState({ pix_chave: '', pix_nome_recebedor: '', pix_cidade: '' });
  const [cores, setCores] = useState({ primaria: '#16A34A', secundaria: '#F97316' });
  const [carregandoDados, setCarregandoDados] = useState(true);
  const [valorRecebido, setValorRecebido] = useState('');
  const [periodo, setPeriodo] = useState({ inicio: '', fim: '' });
  const [nomeLoja, setNomeLoja] = useState('');
  const [senhaForm, setSenhaForm] = useState({ atual: '', nova: '' });

  const carregar = useCallback(async () => {
    if (!token) return;
    try {
      const [empresa, lista] = await Promise.all([
        api<{ nome_exibicao: string; pix_chave: string | null; pix_nome_recebedor: string | null; pix_cidade: string | null; cor_primaria?: string; cor_secundaria?: string }>(`/api/v2/${slug}/empresa`, {}, token),
        api<Produto[]>(`/api/v2/${slug}/produtos`, {}, token),
      ]);
      setNomeEmpresa(empresa.nome_exibicao);
      setNomeLoja(empresa.nome_exibicao);
      if (empresa.cor_primaria) setCores({ primaria: empresa.cor_primaria, secundaria: empresa.cor_secundaria || empresa.cor_primaria });
      setPixForm({
        pix_chave: empresa.pix_chave ?? '',
        pix_nome_recebedor: empresa.pix_nome_recebedor ?? '',
        pix_cidade: empresa.pix_cidade ?? '',
      });
      setProdutos(lista);
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível carregar.');
    } finally {
      setCarregandoDados(false);
    }
  }, [slug, token]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  useEffect(() => {
    api<{ nome_exibicao?: string; cor_primaria?: string; cor_secundaria?: string }>(`/api/empresas/${slug}`)
      .then((e) => {
        if (e.nome_exibicao) setNomeEmpresa(e.nome_exibicao);
        if (e.cor_primaria) setCores({ primaria: e.cor_primaria, secundaria: e.cor_secundaria || e.cor_primaria });
      })
      .catch(() => undefined);
  }, [slug]);

  useEffect(() => {
    if (!aviso) return;
    const t = window.setTimeout(() => setAviso(''), 6000);
    return () => window.clearTimeout(t);
  }, [aviso]);

  const carregarFinanceiro = useCallback(async () => {
    if (!token) return;
    const params = new URLSearchParams();
    if (periodo.inicio) params.set('inicio', periodo.inicio);
    if (periodo.fim) params.set('fim', periodo.fim);
    const qs = params.toString() ? `?${params.toString()}` : '';
    await api<Financeiro>(`/api/v2/${slug}/financeiro${qs}`, {}, token).then(setFinanceiro).catch(() => undefined);
  }, [periodo, slug, token]);

  useEffect(() => {
    if (aba === 'financeiro') void carregarFinanceiro();
  }, [aba, carregarFinanceiro]);

  const carregarVitrine = useCallback(async () => {
    if (!token) return;
    const emp = await api<{ vitrine_ativa?: boolean; formas?: { pix: boolean; cartao: boolean; dinheiro: boolean }; entrega?: { entrega_ativo: boolean; taxa_entrega: number; frete_gratis_acima: number | null } }>(`/api/v2/${slug}/empresa`, {}, token).catch(() => null);
    if (emp) setVitrine({ vitrine_ativa: emp.vitrine_ativa === true, pix: emp.formas?.pix !== false, cartao: emp.formas?.cartao !== false, dinheiro: emp.formas?.dinheiro !== false, entrega_ativo: emp.entrega?.entrega_ativo === true, taxa_entrega: emp.entrega?.taxa_entrega ?? 0, frete_gratis_acima: emp.entrega?.frete_gratis_acima ?? null });
    const lista = await api<Reserva[]>(`/api/v2/${slug}/reservas`, {}, token).catch(() => [] as Reserva[]);
    setReservas(lista);
    const site = await api<{ conteudo?: { produtos_ativo?: boolean } | null }>(`/api/admin/${slug}/site`, {}, token).catch(() => null);
    setProdutosSiteAtivo(site?.conteudo?.produtos_ativo !== false);
  }, [slug, token]);

  useEffect(() => {
    if (aba === 'vitrine') void carregarVitrine();
  }, [aba, carregarVitrine]);

  function trocarAba(nova: 'venda' | 'produtos' | 'vitrine' | 'financeiro' | 'config') {
    setAba(nova);
    setErro('');
    setAviso('');
  }

  async function entrar() {
    setCarregando(true);
    setErro('');
    try {
      const r = await api<{ token: string }>(`/api/admin/${slug}/login`, {
        method: 'POST',
        body: JSON.stringify({ nome_usuario: usuario, senha }),
      });
      localStorage.setItem(chaveToken, r.token);
      setToken(r.token);
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Usuário ou senha inválidos.');
    } finally {
      setCarregando(false);
    }
  }

  const totalCarrinho = useMemo(
    () => Math.round(carrinho.reduce((s, i) => s + i.quantidade * Number(i.produto.preco), 0) * 100) / 100,
    [carrinho],
  );

  function adicionar(produto: Produto) {
    const bruto = (quantidades[produto.id] ?? '').replace(',', '.');
    const qtd = produto.tipo_medida === 'unidade' || produto.tipo_medida === 'dose'
      ? Math.max(1, Math.round(Number(bruto) || 1))
      : Number(bruto) || 0;
    if (!(qtd > 0)) {
      setErro(produto.tipo_medida === 'peso' ? 'Informe o peso em kg' : 'Informe a quantidade');
      return;
    }
    setErro('');
    setCarrinho((atual) => {
      const existente = atual.find((i) => i.produto.id === produto.id);
      if (existente) return atual.map((i) => (i.produto.id === produto.id ? { ...i, quantidade: i.quantidade + qtd } : i));
      return [...atual, { produto, quantidade: qtd }];
    });
    setQuantidades((q) => ({ ...q, [produto.id]: '' }));
  }

  async function finalizar(forma: 'pix' | 'dinheiro' | 'cartao') {
    setCarregando(true);
    setErro('');
    setAviso('');
    try {
      const r = await api<{ venda: { id: string }; total: number; pix: { copia_cola: string; qr_code_url: string } | null }>(
        `/api/v2/${slug}/vendas`,
        {
          method: 'POST',
          body: JSON.stringify({
            forma_pagamento: forma,
            itens: carrinho.map((i) => ({ produto_id: i.produto.id, quantidade: i.quantidade })),
          }),
        },
        token ?? undefined,
      );
      setCarrinho([]);
      await carregar();
      if (forma === 'pix' && r.pix) {
        setPixTela({ vendaId: r.venda.id, total: r.total, copiaCola: r.pix.copia_cola, qr: r.pix.qr_code_url });
        setCopiado(false);
      } else {
        const recebido = Number(valorRecebido.replace(',', '.')) || 0;
        const troco = forma === 'dinheiro' && recebido > r.total ? ` · Troco: ${formatarPreco(Math.round((recebido - r.total) * 100) / 100)}` : '';
        setAviso(`Venda registrada: ${formatarPreco(r.total)}${troco}`);
        setValorRecebido('');
      }
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível registrar a venda.');
    } finally {
      setCarregando(false);
    }
  }

  async function cancelarVendaPix() {
    if (!pixTela) return;
    setCarregando(true);
    try {
      await api(`/api/v2/${slug}/vendas/${pixTela.vendaId}/cancelar`, { method: 'POST', body: JSON.stringify({}) }, token ?? undefined);
      setPixTela(null);
      setAviso('Venda cancelada e estoque devolvido.');
      await carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível cancelar.');
    } finally {
      setCarregando(false);
    }
  }

  async function salvarProduto() {
    setCarregando(true);
    setErro('');
    try {
      const corpo = {
        nome: formProduto.nome,
        tipo_medida: formProduto.tipo_medida,
        preco: Number(formProduto.preco.replace(',', '.')) || 0,
        custo: Number(formProduto.custo.replace(',', '.')) || 0,
        estoque: Number(formProduto.estoque.replace(',', '.')) || 0,
        estoque_minimo: Number(formProduto.estoque_minimo.replace(',', '.')) || 0,
        doses_por_garrafa: formProduto.tipo_medida === 'dose' ? Number(formProduto.doses_por_garrafa) || null : null,
        garrafas_estoque: Number(formProduto.garrafas_estoque) || 0,
      };
      if (editando) {
        await api(`/api/v2/${slug}/produtos/${editando}`, { method: 'PUT', body: JSON.stringify(corpo) }, token ?? undefined);
      } else {
        await api(`/api/v2/${slug}/produtos`, { method: 'POST', body: JSON.stringify(corpo) }, token ?? undefined);
      }
      setEditando(null);
      setFormProduto({ nome: '', tipo_medida: 'unidade', preco: '', custo: '', estoque: '', estoque_minimo: '', doses_por_garrafa: '', garrafas_estoque: '' });
      setAviso('Produto salvo.');
      await carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível salvar o produto.');
    } finally {
      setCarregando(false);
    }
  }

  async function salvarPix() {
    setCarregando(true);
    setErro('');
    try {
      await api(`/api/v2/${slug}/pix`, { method: 'PUT', body: JSON.stringify(pixForm) }, token ?? undefined);
      setAviso('Chave Pix salva. Já pode vender com Pix.');
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível salvar a chave Pix.');
    } finally {
      setCarregando(false);
    }
  }

  if (!token) {
    return (
      <div className="container login-pagina comercio-app" style={{ '--cor-primaria': cores.primaria, '--cor-secundaria': cores.secundaria } as React.CSSProperties}>
        <div className="card login-card">
          <div className="login-topo">
            <div>
              <h1>{nomeEmpresa || slug}</h1>
              <p>Entre para vender e controlar seu comércio.</p>
            </div>
          </div>
          {erro && <p className="erro">{erro}</p>}
          <label>Usuário ou e-mail</label>
          <input value={usuario} onChange={(e) => setUsuario(e.target.value)} autoCapitalize="none" />
          <label>Senha</label>
          <CampoSenha value={senha} onChange={setSenha} />
          <button className="btn" style={{ width: '100%', marginTop: 14 }} disabled={carregando || !usuario || !senha} onClick={() => void entrar()}>
            {carregando ? 'Entrando…' : 'Entrar'}
          </button>
        </div>
      </div>
    );
  }

  const produtosFiltrados = produtos.filter((p) => p.nome.toLowerCase().includes(busca.toLowerCase()));

  return (
    <div className="container master-container comercio-app" style={{ '--cor-primaria': cores.primaria, '--cor-secundaria': cores.secundaria } as React.CSSProperties}>
      <div className="master-topo">
        <div className="master-topo-info">
          <h1>{nomeEmpresa || slug}</h1>
          <p className="muted">Comércio · pw.tec.br/v2/{slug}</p>
        </div>
        <button className="btn btn-secundario master-sair" onClick={() => { localStorage.removeItem(chaveToken); setToken(null); setErro(''); setAviso(''); setPixTela(null); }}>Sair</button>
      </div>

      <div className="abas">
        <button className={aba === 'venda' ? 'ativa' : ''} onClick={() => trocarAba('venda')}>Venda</button>
        <button className={aba === 'produtos' ? 'ativa' : ''} onClick={() => trocarAba('produtos')}>Produtos</button>
        <button className={aba === 'vitrine' ? 'ativa' : ''} onClick={() => trocarAba('vitrine')}>Vendas pelo link</button>
        <button className={aba === 'financeiro' ? 'ativa' : ''} onClick={() => trocarAba('financeiro')}>Financeiro</button>
        <button className={aba === 'config' ? 'ativa' : ''} onClick={() => trocarAba('config')}>Configurações</button>
      </div>

      {erro && <p className="erro">{erro}</p>}
      {aviso && <p className="ok">{aviso}</p>}

      {aba === 'venda' && !pixTela && (
        <>
          <div className="card">
            <h2>Nova venda</h2>
            <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar produto…" />
            {carregandoDados ? <p className="muted">Carregando produtos…</p> : produtosFiltrados.length === 0 && <p className="muted">Nenhum produto. Cadastre na aba Produtos.</p>}
            {produtosFiltrados.map((p) => {
              const bruto = (quantidades[p.id] ?? '').replace(',', '.');
              const qtd = Number(bruto) || 0;
              return (
                <div key={p.id} className="linha">
                  <span>
                    <strong>{p.nome}</strong>
                    <br />
                    <span className="muted">{formatarPreco(Number(p.preco))}/{ROTULO_MEDIDA[p.tipo_medida]} · {rotuloEstoque(p)}</span>
                    {qtd > 0 && <><br /><span className="muted">= {formatarPreco(Math.round(qtd * Number(p.preco) * 100) / 100)}</span></>}
                  </span>
                  <span className="acoes">
                    <span className="muted" style={{ fontSize: '.8rem' }}>{p.tipo_medida === 'peso' ? 'kg' : p.tipo_medida === 'metro' ? 'metros' : p.tipo_medida === 'dose' ? 'doses' : 'qtd'}</span>
                    <input
                      style={{ width: 90 }}
                      value={quantidades[p.id] ?? ''}
                      onChange={(e) => setQuantidades((q) => ({ ...q, [p.id]: e.target.value }))}
                      placeholder={p.tipo_medida === 'peso' ? 'kg' : p.tipo_medida === 'metro' ? 'metros' : p.tipo_medida === 'dose' ? 'doses' : 'qtd'}
                      inputMode="decimal"
                    />
                    <button className="btn" onClick={() => adicionar(p)}>Adicionar</button>
                  </span>
                </div>
              );
            })}
          </div>
          <div className="card">
            <h3>Itens da venda</h3>
            {carrinho.length === 0 && <p className="muted">Nenhum item ainda.</p>}
            {carrinho.map((i) => (
              <div key={i.produto.id} className="linha">
                <span>{i.produto.nome} <span className="muted">· {i.quantidade.toLocaleString('pt-BR')} {ROTULO_MEDIDA[i.produto.tipo_medida]}</span></span>
                <span>
                  {formatarPreco(Math.round(i.quantidade * Number(i.produto.preco) * 100) / 100)}{' '}
                  <button className="btn btn-secundario" onClick={() => setCarrinho((c) => c.filter((x) => x.produto.id !== i.produto.id))}>Remover</button>
                </span>
              </div>
            ))}
            <p><strong>Total: {formatarPreco(totalCarrinho)}</strong></p>
            <label style={{ display: 'block', maxWidth: 260 }}>Valor recebido (só no dinheiro, para o troco)
              <input value={valorRecebido} onChange={(e) => setValorRecebido(e.target.value)} inputMode="decimal" placeholder="0,00" />
            </label>
            {Number(valorRecebido.replace(',', '.')) > totalCarrinho && totalCarrinho > 0 && (
              <p className="ok">Troco: {formatarPreco(Math.round((Number(valorRecebido.replace(',', '.')) - totalCarrinho) * 100) / 100)}</p>
            )}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn" disabled={carregando || carrinho.length === 0} onClick={() => void finalizar('pix')}>{carregando ? 'Registrando…' : 'Gerar Pix'}</button>
              <button className="btn btn-secundario" disabled={carregando || carrinho.length === 0} onClick={() => void finalizar('dinheiro')}>{carregando ? 'Registrando…' : 'Dinheiro'}</button>
              <button className="btn btn-secundario" disabled={carregando || carrinho.length === 0} onClick={() => void finalizar('cartao')}>{carregando ? 'Registrando…' : 'Cartão'}</button>
              <button className="btn btn-perigo" disabled={carregando || carrinho.length === 0} onClick={() => { setCarrinho([]); setValorRecebido(''); }}>Limpar venda</button>
            </div>
          </div>
        </>
      )}

      {aba === 'venda' && pixTela && (
        <div className="card" style={{ textAlign: 'center' }}>
          <h2>Pix de {formatarPreco(pixTela.total)}</h2>
          <p className="muted">Mostre o QR Code para o cliente ou copie o código. Quando o pagamento cair, conclua a venda.</p>
          <img src={pixTela.qr} alt="QR Code Pix" style={{ width: 240, height: 240 }} />
          <div className="link-linha" style={{ textAlign: 'left' }}>
            <span style={{ wordBreak: 'break-all' }}>{pixTela.copiaCola}</span>
            <button className="btn btn-secundario btn-copiar" onClick={() => { void navigator.clipboard.writeText(pixTela.copiaCola); setCopiado(true); }}>
              {copiado ? 'Copiado!' : 'Copiar'}
            </button>
          </div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap', marginTop: 12 }}>
            <button className="btn" onClick={() => { setPixTela(null); setAviso('Venda concluída.'); }}>Cliente pagou — concluir</button>
            <button className="btn btn-perigo" disabled={carregando} onClick={() => void cancelarVendaPix()}>Cancelar venda</button>
          </div>
        </div>
      )}

      {aba === 'produtos' && (
        <>
          <div className="card">
            <h2>{editando ? 'Editar produto' : 'Novo produto'}</h2>
            <div className="form-grid">
              <label>Nome<input value={formProduto.nome} onChange={(e) => setFormProduto({ ...formProduto, nome: e.target.value })} placeholder="Ex.: Banana prata" /></label>
              <label>Vende por
                <select value={formProduto.tipo_medida} onChange={(e) => setFormProduto({ ...formProduto, tipo_medida: e.target.value as TipoMedida })}>
                  <option value="unidade">Unidade</option>
                  <option value="peso">Peso (kg)</option>
                  <option value="metro">Metro</option>
                  <option value="dose">Dose (garrafa)</option>
                </select>
              </label>
              <label>{formProduto.tipo_medida === 'peso' ? 'Preço por kg (R$)' : formProduto.tipo_medida === 'metro' ? 'Preço por metro (R$)' : formProduto.tipo_medida === 'dose' ? 'Preço da dose (R$)' : 'Preço (R$)'}<input value={formProduto.preco} onChange={(e) => setFormProduto({ ...formProduto, preco: e.target.value })} inputMode="decimal" placeholder="0,00" /></label>
              <label>{formProduto.tipo_medida === 'dose' ? 'Custo da garrafa (R$)' : 'Custo (R$)'}<input value={formProduto.custo} onChange={(e) => setFormProduto({ ...formProduto, custo: e.target.value })} inputMode="decimal" placeholder="0,00" /></label>
              {formProduto.tipo_medida === 'dose' ? (
                <>
                  <label>Doses por garrafa<input value={formProduto.doses_por_garrafa} onChange={(e) => setFormProduto({ ...formProduto, doses_por_garrafa: e.target.value })} inputMode="numeric" placeholder="Ex.: 20" /></label>
                  <label>Garrafas em estoque<input value={formProduto.garrafas_estoque} onChange={(e) => setFormProduto({ ...formProduto, garrafas_estoque: e.target.value })} inputMode="numeric" placeholder="0" /></label>
                </>
              ) : (
                <>
                  <label>Estoque ({ROTULO_MEDIDA[formProduto.tipo_medida]})<input value={formProduto.estoque} onChange={(e) => setFormProduto({ ...formProduto, estoque: e.target.value })} inputMode="decimal" placeholder="0" /></label>
                  <label>Estoque mínimo<input value={formProduto.estoque_minimo} onChange={(e) => setFormProduto({ ...formProduto, estoque_minimo: e.target.value })} inputMode="decimal" placeholder="0" /></label>
                </>
              )}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn" disabled={carregando || !formProduto.nome.trim()} onClick={() => void salvarProduto()}>{editando ? 'Salvar alterações' : 'Cadastrar produto'}</button>
              {editando && <button className="btn btn-secundario" onClick={() => { setEditando(null); setFormProduto({ nome: '', tipo_medida: 'unidade', preco: '', custo: '', estoque: '', estoque_minimo: '', doses_por_garrafa: '', garrafas_estoque: '' }); }}>Cancelar edição</button>}
            </div>
          </div>
          <div className="card">
            <h3>Produtos cadastrados</h3>
            {produtos.map((p) => (
              <div key={p.id} className="linha">
                <span>
                  <strong>{p.nome}</strong>
                  <br />
                  <span className="muted">{formatarPreco(Number(p.preco))}/{ROTULO_MEDIDA[p.tipo_medida]} · {rotuloEstoque(p)}</span>
                </span>
                <span className="acoes">
                  <button className="btn btn-secundario" onClick={() => {
                    setEditando(p.id);
                    setFormProduto({
                      nome: p.nome, tipo_medida: p.tipo_medida, preco: String(p.preco).replace('.', ','), custo: String(p.custo).replace('.', ','),
                      estoque: String(p.estoque).replace('.', ','), estoque_minimo: String(p.estoque_minimo).replace('.', ','),
                      doses_por_garrafa: p.doses_por_garrafa ? String(p.doses_por_garrafa) : '', garrafas_estoque: String(p.garrafas_estoque),
                    });
                  }}>Editar</button>
                  <button className="btn btn-perigo" onClick={() => { if (window.confirm(`Excluir o produto "${p.nome}"? Ele sai da lista de venda.`)) void api(`/api/v2/${slug}/produtos/${p.id}`, { method: 'PUT', body: JSON.stringify({ ativo: false }) }, token ?? undefined).then(() => carregar()); }}>Excluir</button>
                </span>
              </div>
            ))}
          </div>
        </>
      )}

      {aba === 'vitrine' && (
        <div className="card">
          <h2>Vendas pelo link</h2>
          <p className="muted">Sua vitrine online: o cliente vê os produtos e faz o pedido como reserva. Você confirma o pedido aqui e combina a entrega ou retirada com o cliente.</p>
          <p className="muted">Link da vitrine: <strong>{window.location.origin}/produtos/{slug}</strong></p>
          <label className="check-linha"><input type="checkbox" checked={vitrine.vitrine_ativa} onChange={(e) => setVitrine({ ...vitrine, vitrine_ativa: e.target.checked })} /> Vitrine online ativa</label>
          <label className="check-linha"><input type="checkbox" checked={vitrine.pix} onChange={(e) => setVitrine({ ...vitrine, pix: e.target.checked })} /> Pix (o cliente recebe o código para pagar)</label>
          <label className="check-linha"><input type="checkbox" checked={vitrine.cartao} onChange={(e) => setVitrine({ ...vitrine, cartao: e.target.checked })} /> Cartão na retirada/entrega combinada</label>
          <label className="check-linha"><input type="checkbox" checked={vitrine.dinheiro} onChange={(e) => setVitrine({ ...vitrine, dinheiro: e.target.checked })} /> Dinheiro na retirada/entrega combinada</label>
          <div className="acoes">
            <button className="btn" onClick={() => void (async () => { try { await api(`/api/v2/${slug}/vitrine-config`, { method: 'PUT', body: JSON.stringify(vitrine) }, token); setAviso('Vitrine salva.'); } catch (err) { setErro((err as Error).message); } })()}>Salvar vitrine</button>
          </div>
          <h3 style={{ marginTop: 20 }}>Produtos no site</h3>
          <label className="check-linha">
            <input type="checkbox" checked={produtosSiteAtivo} onChange={(e) => void (async () => { try { await api(`/api/admin/${slug}/site`, { method: 'PUT', body: JSON.stringify({ produtos_ativo: e.target.checked }) }, token); setProdutosSiteAtivo(e.target.checked); setAviso(e.target.checked ? 'Seção Nossos produtos ligada no site.' : 'Seção Nossos produtos desligada do site.'); } catch (err) { setErro((err as Error).message); } })()} />
            Mostrar a seção "Nossos produtos" no site
          </label>
          <p className="muted">Com a seção ligada, aparecem no site os produtos marcados como "Destaque no site" abaixo. Desligue se não quiser mostrar produtos no site.</p>
          <h3 style={{ marginTop: 20 }}>Produtos na vitrine</h3>
          {produtos.map((p) => (
            <div className="linha" key={p.id}>
              <div>
                <span>{p.nome} · {formatarPreco(p.preco)}</span>
                <CampoImagem rotulo="Foto do produto" valor={p.imagem_url ?? ''} aoEnviar={async (arquivo) => { const form = new FormData(); form.append('arquivo', arquivo); const r = await apiForm<{ url: string }>(`/api/admin/${slug}/upload-imagem`, form, token); return r.url; }} aoMudar={(url) => void (async () => { try { await api(`/api/v2/${slug}/produtos/${p.id}`, { method: 'PUT', body: JSON.stringify({ imagem_url: url || null }) }, token); setProdutos(produtos.map((x) => (x.id === p.id ? { ...x, imagem_url: url || null } : x))); setAviso('Foto do produto salva.'); } catch (err) { setErro((err as Error).message); } })()} />
              </div>
              <label className="check-linha">
                <input type="checkbox" checked={Boolean(p.disponivel_venda)} onChange={(e) => void (async () => { try { await api(`/api/v2/${slug}/produtos/${p.id}/vitrine`, { method: 'PUT', body: JSON.stringify({ disponivel_venda: e.target.checked }) }, token); setProdutos(produtos.map((x) => (x.id === p.id ? { ...x, disponivel_venda: e.target.checked } : x))); } catch (err) { setErro((err as Error).message); } })()} />
                Vender no link
              </label>
              <label className="check-linha">
                <input type="checkbox" checked={Boolean(p.destaque)} onChange={(e) => void (async () => { try { await api(`/api/v2/${slug}/produtos/${p.id}`, { method: 'PUT', body: JSON.stringify({ destaque: e.target.checked }) }, token); setProdutos(produtos.map((x) => (x.id === p.id ? { ...x, destaque: e.target.checked } : x))); setAviso(e.target.checked ? 'Produto em destaque: aparece na seção Nossos produtos do site.' : 'Produto retirado do destaque do site.'); } catch (err) { setErro((err as Error).message); } })()} />
                Destaque no site
              </label>
              <label style={{ display: 'block', width: '100%' }}>
                Descrição no site
                <textarea rows={3} defaultValue={p.descricao ?? ''} placeholder="Ex.: Cada álbum já vem com todas as figurinhas..." onBlur={(e) => void (async () => { const valor = e.target.value.trim(); if (valor === (p.descricao ?? '')) return; try { await api(`/api/v2/${slug}/produtos/${p.id}`, { method: 'PUT', body: JSON.stringify({ descricao: valor || null }) }, token); setProdutos(produtos.map((x) => (x.id === p.id ? { ...x, descricao: valor || null } : x))); setAviso('Descrição do produto salva.'); } catch (err) { setErro((err as Error).message); } })()} />
              </label>
            </div>
          ))}
          <h3 style={{ marginTop: 20 }}>Pedidos pelo link</h3>
          {reservas.length === 0 && <p className="muted">Nenhum pedido ainda. Quando um cliente pedir pelo link, aparece aqui.</p>}
          {reservas.map((r) => (
            <div className="linha" key={r.id}>
              <div>
                <strong>{r.cliente_nome}</strong> ({r.cliente_telefone}) · {formatarPreco(Number(r.total))}
                <div className="muted">
                  {(r.produto_reserva_itens ?? []).map((i) => `${i.quantidade}× ${i.nome}`).join(', ')} · {r.forma_pagamento === 'pix' ? 'Pix' : r.forma_pagamento === 'cartao' ? 'Cartão' : 'Dinheiro'}
                  {r.entrega_tipo === 'entrega' ? ` · Entrega: ${r.endereco ?? ''}${Number(r.taxa_entrega ?? 0) > 0 ? ` (taxa ${formatarPreco(Number(r.taxa_entrega))})` : ' (frete grátis)'}` : ' · Retirada na loja'}
                </div>
                <span className={`selo-status ${r.status === 'pago' || r.status === 'entregue' ? 'selo-ok' : r.status === 'cancelado' ? 'selo-erro' : 'selo-teste'}`}>{r.status === 'reservado' ? 'Aguardando confirmação' : r.status === 'pago' ? 'Pedido confirmado' : r.status === 'entregue' ? 'Entregue' : 'Cancelado'}</span>
              </div>
              {r.status !== 'cancelado' && (
                <div className="acoes">
                  {r.status === 'reservado' && <button className="btn" onClick={() => void (async () => { try { await api(`/api/v2/${slug}/reservas/${r.id}/confirmar`, { method: 'POST' }, token); await carregarVitrine(); setAviso('Pedido confirmado.'); } catch (err) { setErro((err as Error).message); } })()}>Confirmar pedido</button>}
                  {r.status === 'pago' && <button className="btn btn-secundario" onClick={() => void (async () => { try { await api(`/api/v2/${slug}/reservas/${r.id}/confirmar`, { method: 'POST' }, token); await carregarVitrine(); setAviso('Pedido entregue.'); } catch (err) { setErro((err as Error).message); } })()}>Entregue</button>}
                  <button className="btn btn-perigo" onClick={() => void (async () => { try { await api(`/api/v2/${slug}/reservas/${r.id}/cancelar`, { method: 'POST' }, token); await carregarVitrine(); setAviso('Pedido cancelado e estoque devolvido.'); } catch (err) { setErro((err as Error).message); } })()}>Cancelar</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {aba === 'financeiro' && !financeiro && <div className="card"><p className="muted">Carregando financeiro…</p></div>}
      {aba === 'financeiro' && financeiro && (
        <div className="card">
          <h2>{periodo.inicio || periodo.fim ? 'Financeiro do período' : 'Financeiro de hoje'}</h2>
          <div className="grade-campos grade-2" style={{ marginBottom: 10 }}>
            <label>De<input type="date" value={periodo.inicio} onChange={(e) => setPeriodo({ ...periodo, inicio: e.target.value })} /></label>
            <label>Até<input type="date" value={periodo.fim} onChange={(e) => setPeriodo({ ...periodo, fim: e.target.value })} /></label>
          </div>
          <button className="btn btn-secundario" style={{ marginBottom: 12 }} onClick={() => void carregarFinanceiro()}>Consultar período</button>
          <div className="grade-campos grade-2">
            <div><span className="muted">Vendas</span><br /><strong>{financeiro.hoje.vendas}</strong></div>
            <div><span className="muted">Total vendido</span><br /><strong>{formatarPreco(financeiro.hoje.total)}</strong></div>
            <div><span className="muted">Lucro estimado</span><br /><strong>{formatarPreco(financeiro.hoje.lucro)}</strong></div>
            <div><span className="muted">Pix / Dinheiro / Cartão</span><br /><strong>{formatarPreco(financeiro.hoje.pix)} / {formatarPreco(financeiro.hoje.dinheiro)} / {formatarPreco(financeiro.hoje.cartao)}</strong></div>
          </div>
          {financeiro.estoque_baixo.length > 0 && (
            <p className="erro">Estoque baixo: {financeiro.estoque_baixo.map((p) => p.nome).join(', ')}</p>
          )}
          <h3>Últimas vendas</h3>
          {financeiro.vendas.map((v) => (
            <div key={v.id} className="linha" style={v.status === 'cancelada' ? { opacity: .55 } : undefined}>
              <span>
                <span style={v.status === 'cancelada' ? { textDecoration: 'line-through' } : undefined}>
                  {new Date(v.criado_em).toLocaleString('pt-BR')} <span className="muted">· {v.forma_pagamento === 'pix' ? 'Pix' : v.forma_pagamento === 'cartao' ? 'Cartão' : 'Dinheiro'}{v.status === 'cancelada' ? ' · cancelada' : ''}</span>
                </span>
                {(v.itens ?? []).length > 0 && (
                  <><br /><span className="muted">{(v.itens ?? []).map((it) => `${it.nome} (${Number(it.quantidade).toLocaleString('pt-BR')} ${ROTULO_MEDIDA[it.tipo_medida as TipoMedida] ?? it.tipo_medida})`).join(' · ')}</span></>
                )}
              </span>
              <span style={v.status === 'cancelada' ? { textDecoration: 'line-through' } : undefined}>{formatarPreco(Number(v.total))}</span>
            </div>
          ))}
          {financeiro.garrafa_fechamentos.length > 0 && (
            <>
              <h3>Garrafas fechadas</h3>
              {financeiro.garrafa_fechamentos.map((g) => (
                <div key={g.id} className="linha">
                  <span>{new Date(g.fechado_em).toLocaleString('pt-BR')} <span className="muted">· {g.doses_vendidas} doses · receita {formatarPreco(Number(g.receita))} · custo {formatarPreco(Number(g.custo))}</span></span>
                  <span>Lucro {formatarPreco(Number(g.lucro))}</span>
                </div>
              ))}
            </>
          )}
        </div>
      )}

      {aba === 'config' && (
        <div className="card">
          <h2>Pix do comércio</h2>
          <p className="muted">A chave que recebe as vendas. O QR Code da venda sai com o valor exato da compra.</p>
          <div className="form-grid">
            <label>Chave Pix<input value={pixForm.pix_chave} onChange={(e) => setPixForm({ ...pixForm, pix_chave: e.target.value })} placeholder="E-mail, telefone, CPF/CNPJ ou aleatória" /></label>
            <label>Nome do recebedor<input value={pixForm.pix_nome_recebedor} onChange={(e) => setPixForm({ ...pixForm, pix_nome_recebedor: e.target.value })} /></label>
            <label>Cidade<input value={pixForm.pix_cidade} onChange={(e) => setPixForm({ ...pixForm, pix_cidade: e.target.value })} /></label>
          </div>
          <button className="btn" disabled={carregando || pixForm.pix_chave.trim().length < 3} onClick={() => void salvarPix()}>Salvar chave Pix</button>
        </div>
      )}

      {aba === 'config' && (
        <div className="card">
          <h2>Nome do comércio</h2>
          <div className="form-grid">
            <label>Nome que aparece no sistema<input value={nomeLoja} onChange={(e) => setNomeLoja(e.target.value)} /></label>
          </div>
          <button className="btn" disabled={carregando || !nomeLoja.trim()} onClick={() => void (async () => {
            setCarregando(true); setErro('');
            try {
              await api(`/api/v2/${slug}/empresa`, { method: 'PUT', body: JSON.stringify({ nome_exibicao: nomeLoja.trim() }) }, token ?? undefined);
              setNomeEmpresa(nomeLoja.trim());
              setAviso('Nome do comércio atualizado.');
            } catch (e) { setErro(e instanceof Error ? e.message : 'Não foi possível salvar.'); } finally { setCarregando(false); }
          })()}>Salvar nome</button>
          <h2 style={{ marginTop: 22 }}>Trocar senha</h2>
          <div className="form-grid">
            <label>Senha atual<CampoSenha value={senhaForm.atual} onChange={(v) => setSenhaForm({ ...senhaForm, atual: v })} /></label>
            <label>Nova senha<CampoSenha value={senhaForm.nova} onChange={(v) => setSenhaForm({ ...senhaForm, nova: v })} /></label>
          </div>
          <button className="btn" disabled={carregando || !senhaForm.atual || senhaForm.nova.length < 6} onClick={() => void (async () => {
            setCarregando(true); setErro('');
            try {
              await api(`/api/admin/${slug}/minha-senha`, { method: 'PUT', body: JSON.stringify({ senha_atual: senhaForm.atual, nova_senha: senhaForm.nova }) }, token ?? undefined);
              setSenhaForm({ atual: '', nova: '' });
              setAviso('Senha trocada. Use a nova senha no próximo acesso.');
            } catch (e) { setErro(e instanceof Error ? e.message : 'Não foi possível trocar a senha.'); } finally { setCarregando(false); }
          })()}>Trocar senha</button>
        </div>
      )}
    </div>
  );
}
