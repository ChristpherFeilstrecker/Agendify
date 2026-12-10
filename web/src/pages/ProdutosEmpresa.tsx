import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, aplicarCores, chaveCliente, formatarPreco, lerBrandingCache, type Cliente } from '../api';

interface ProdutoVenda { id: string; nome: string; preco: number; esgotado: boolean; imagem_url?: string | null; tipo_medida?: string }
interface ConfigEntrega { entrega_ativo: boolean; taxa_entrega: number; frete_gratis_acima: number | null }
interface ReservaCriada { total: number; taxa_entrega?: number; entrega_tipo?: string; forma_pagamento: string; itens: Array<{ nome: string; quantidade: number; valor_unitario: number }>; parcelas?: Array<{ numero: number; valor: number; vencimento: string }>; pix: { copia_cola: string; qr_code_url: string } | null }

export default function ProdutosEmpresa() {
  const { empresa: slug = '' } = useParams();
  const [produtos, setProdutos] = useState<ProdutoVenda[]>([]);
  const [formas, setFormas] = useState<{ pix: boolean; cartao: boolean; dinheiro: boolean; crediario: boolean }>({ pix: true, cartao: true, dinheiro: true, crediario: false });
  const [maxParcelas, setMaxParcelas] = useState(3);
  const [parcelas, setParcelas] = useState(3);
  const [entrada, setEntrada] = useState('');
  const [qtd, setQtd] = useState<Record<string, number>>({});
  const [forma, setForma] = useState<'pix' | 'cartao' | 'dinheiro' | 'crediario'>('pix');
  const [cliente, setCliente] = useState<Cliente | null>(null);
  const [nome, setNome] = useState('');
  const [telefone, setTelefone] = useState('');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [reserva, setReserva] = useState<ReservaCriada | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [entrega, setEntrega] = useState<ConfigEntrega>({ entrega_ativo: false, taxa_entrega: 0, frete_gratis_acima: null });
  const [tipoEmpresa, setTipoEmpresa] = useState('agendamento');
  const [entregaTipo, setEntregaTipo] = useState<'retirada' | 'entrega'>('retirada');
  const [endereco, setEndereco] = useState('');
  const [carregando, setCarregando] = useState(true);

  useEffect(() => {
    const cache = lerBrandingCache(slug);
    if (cache) aplicarCores(cache);
    const c = localStorage.getItem(chaveCliente(slug));
    if (c) setCliente(JSON.parse(c) as Cliente);
    api<{ produtos: ProdutoVenda[]; formas: { pix: boolean; cartao: boolean; dinheiro: boolean; crediario: boolean }; max_parcelas: number; entrega?: ConfigEntrega; tipo?: string }>(`/api/${slug}/produtos`)
      .then((r) => {
        if (r.entrega) setEntrega(r.entrega);
        if (r.tipo) setTipoEmpresa(r.tipo);
        setProdutos(r.produtos ?? []);
        setFormas(r.formas);
        setMaxParcelas(r.max_parcelas ?? 3);
        setParcelas(Math.min(3, r.max_parcelas ?? 3));
        setForma(r.formas.pix ? 'pix' : r.formas.cartao ? 'cartao' : 'dinheiro');
      })
      .catch((err: Error) => setErro(err.message))
      .finally(() => setCarregando(false));
  }, [slug]);

  const selecionados = produtos.filter((p) => (qtd[p.id] ?? 0) > 0).map((p) => ({ produto_id: p.id, quantidade: qtd[p.id] }));
  const subtotal = selecionados.reduce((soma, item) => soma + (produtos.find((p) => p.id === item.produto_id)?.preco ?? 0) * item.quantidade, 0);
  const taxaEntrega = entregaTipo === 'entrega' ? (entrega.frete_gratis_acima !== null && subtotal >= entrega.frete_gratis_acima ? 0 : entrega.taxa_entrega) : 0;
  const total = subtotal + taxaEntrega;
  const ehLoja = tipoEmpresa === 'loja' || tipoEmpresa === 'comercio';

  async function reservar() {
    setEnviando(true);
    setErro('');
    try {
      const r = await api<ReservaCriada>(`/api/${slug}/produtos/reservar`, {
        method: 'POST',
        body: JSON.stringify({
          ...(cliente ? { cliente_id: cliente.id } : { nome, telefone }),
          forma_pagamento: forma,
          itens: selecionados,
          ...(forma === 'crediario' ? { parcelas, entrada: Number(entrada.replace(',', '.')) || 0 } : {}),
          entrega_tipo: entregaTipo,
          ...(entregaTipo === 'entrega' ? { endereco } : {}),
        }),
      });
      setReserva(r);
    } catch (err) {
      setErro((err as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  if (reserva) {
    return (
      <div className="container">
        <div className="card">
          <h1>Produto reservado</h1>
          {reserva.itens.map((item) => (
            <div className="linha" key={item.nome}><span>{item.quantidade}× {item.nome}</span><span>{formatarPreco(item.quantidade * item.valor_unitario)}</span></div>
          ))}
          {(reserva.taxa_entrega ?? 0) > 0 && <div className="linha"><span>Taxa de entrega</span><span>{formatarPreco(reserva.taxa_entrega ?? 0)}</span></div>}
          <p>Total: <strong>{formatarPreco(reserva.total)}</strong></p>
          <p className="muted">{reserva.entrega_tipo === 'entrega' ? 'Entregaremos no endereço informado.' : 'Retire seu pedido na loja.'}</p>
          {reserva.forma_pagamento === 'crediario' ? (
            <>
              <p className="muted">Crediário: {(reserva.parcelas ?? []).filter((p) => p.numero > 0).length}× mensais{(reserva.parcelas ?? []).some((p) => p.numero === 0) ? `, com entrada de ${formatarPreco((reserva.parcelas ?? []).find((p) => p.numero === 0)?.valor ?? 0)}` : ''}. Um dia antes de cada vencimento, te mandamos o Pix da parcela no WhatsApp.</p>
              {(reserva.parcelas ?? []).map((p) => (
                <div className="linha" key={p.numero}><span>{p.numero === 0 ? 'Entrada' : `Parcela ${p.numero}`} · vence {new Date(`${p.vencimento}T12:00:00`).toLocaleDateString('pt-BR')}</span><span>{formatarPreco(p.valor)}</span></div>
              ))}
              {reserva.pix && (
                <>
                  <p className="muted">Pague a entrada pelo Pix abaixo:</p>
                  <img className="qr" src={reserva.pix.qr_code_url} alt="QR Code Pix da entrada" style={{ maxWidth: 240, display: 'block', margin: '12px auto' }} />
                  <div className="acoes">
                    <button className="btn" onClick={() => { void navigator.clipboard.writeText(reserva.pix!.copia_cola); setCopiado(true); }}>{copiado ? 'Pix copia e cola copiado' : 'Copiar Pix copia e cola'}</button>
                  </div>
                </>
              )}
            </>
          ) : reserva.forma_pagamento === 'pix' && reserva.pix ? (
            <>
              <p className="muted">Pague pelo Pix abaixo para garantir sua reserva. Também enviamos o código no seu WhatsApp.</p>
              <img className="qr" src={reserva.pix.qr_code_url} alt="QR Code Pix" style={{ maxWidth: 240, display: 'block', margin: '12px auto' }} />
              <div className="acoes">
                <button className="btn" onClick={() => { void navigator.clipboard.writeText(reserva.pix!.copia_cola); setCopiado(true); }}>{copiado ? 'Pix copia e cola copiado' : 'Copiar Pix copia e cola'}</button>
              </div>
            </>
          ) : (
            <p className="muted">Você paga {reserva.forma_pagamento === 'cartao' ? 'no cartão' : 'em dinheiro'} {reserva.entrega_tipo === 'entrega' ? 'na entrega' : 'na retirada'}.</p>
          )}
          <div className="acoes">
            {!ehLoja && <Link className="btn" to={`/servicos/${slug}`}>Agendar um horário</Link>}
            <Link className="btn btn-secundario" to={`/${slug}`}>Voltar</Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="container">
      {!ehLoja && (
        <nav className="abas-cliente">
          <Link to={`/servicos/${slug}`}>Agendar</Link>
          <Link className="ativa" to={`/produtos/${slug}`}>Produtos</Link>
          <Link to={`/meus-agendamentos/${slug}`}>Agendamentos</Link>
        </nav>
      )}
      <div className="card">
        <h1>Produtos</h1>
        <p className="muted">{ehLoja ? 'Escolha seus produtos, faça o pedido e pague pelo Pix ou na entrega/retirada.' : 'Escolha o que quer levar, reserve e retire no salão — sem precisar agendar serviço.'}</p>
        {carregando && <p className="muted"><span className="spinner" /> Carregando produtos…</p>}
        {!carregando && produtos.length === 0 && <p className="muted">Nenhum produto à venda no momento.</p>}
        {produtos.map((p) => (
          <div className="linha" key={p.id}>
            <span>{p.imagem_url ? <img src={p.imagem_url} alt="" style={{ width: 36, height: 36, objectFit: 'cover', borderRadius: 6, verticalAlign: 'middle', marginRight: 8 }} /> : null}{p.nome} · {formatarPreco(p.preco)}{p.tipo_medida === 'peso' ? '/kg' : ''}{p.esgotado ? ' · esgotado' : ''}</span>
            <span>
              <button className="btn btn-secundario" disabled={p.esgotado || (qtd[p.id] ?? 0) <= 0} onClick={() => setQtd({ ...qtd, [p.id]: Math.max(0, (qtd[p.id] ?? 0) - 1) })}>−</button>
              <span style={{ margin: '0 8px' }}>{qtd[p.id] ?? 0}</span>
              <button className="btn btn-secundario" disabled={p.esgotado} onClick={() => setQtd({ ...qtd, [p.id]: (qtd[p.id] ?? 0) + 1 })}>+</button>
            </span>
          </div>
        ))}
        {selecionados.length > 0 && (
          <>
            {!cliente && (
              <>
                <label htmlFor="nome">Seu nome</label>
                <input id="nome" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Nome completo" />
                <label htmlFor="telefone">Seu WhatsApp (DDD + número)</label>
                <input id="telefone" value={telefone} onChange={(e) => setTelefone(e.target.value)} placeholder="(51) 99999-9999" inputMode="tel" />
              </>
            )}
            {entrega.entrega_ativo && (
              <>
                <label>Como quer receber?</label>
                <div className="formas-pagamento">
                  <label className={`forma-opcao${entregaTipo === 'retirada' ? ' selecionada' : ''}`}><input type="radio" name="entrega" checked={entregaTipo === 'retirada'} onChange={() => setEntregaTipo('retirada')} /><span>Retirar na loja<small>Sem taxa</small></span></label>
                  <label className={`forma-opcao${entregaTipo === 'entrega' ? ' selecionada' : ''}`}><input type="radio" name="entrega" checked={entregaTipo === 'entrega'} onChange={() => setEntregaTipo('entrega')} /><span>Entrega em casa<small>{entrega.frete_gratis_acima !== null && subtotal >= entrega.frete_gratis_acima ? 'Frete grátis neste pedido' : `Taxa de ${formatarPreco(entrega.taxa_entrega)}${entrega.frete_gratis_acima !== null ? ` · grátis acima de ${formatarPreco(entrega.frete_gratis_acima)}` : ''}`}</small></span></label>
                </div>
                {entregaTipo === 'entrega' && (
                  <>
                    <label htmlFor="endereco">Endereço de entrega</label>
                    <input id="endereco" value={endereco} onChange={(e) => setEndereco(e.target.value)} placeholder="Rua, número, bairro, cidade" />
                  </>
                )}
              </>
            )}
            <label>Como quer pagar? (total {formatarPreco(total)}{taxaEntrega > 0 ? `, com entrega de ${formatarPreco(taxaEntrega)}` : ''})</label>
            <div className="formas-pagamento">
              {formas.pix && <label className={`forma-opcao${forma === 'pix' ? ' selecionada' : ''}`}><input type="radio" name="forma" checked={forma === 'pix'} onChange={() => setForma('pix')} /><span>Pix<small>Recebe o código para pagar agora</small></span></label>}
              {formas.cartao && <label className={`forma-opcao${forma === 'cartao' ? ' selecionada' : ''}`}><input type="radio" name="forma" checked={forma === 'cartao'} onChange={() => setForma('cartao')} /><span>Cartão<small>Paga na retirada</small></span></label>}
              {formas.dinheiro && <label className={`forma-opcao${forma === 'dinheiro' ? ' selecionada' : ''}`}><input type="radio" name="forma" checked={forma === 'dinheiro'} onChange={() => setForma('dinheiro')} /><span>Dinheiro<small>Paga na retirada</small></span></label>}
              {formas.crediario && <label className={`forma-opcao${forma === 'crediario' ? ' selecionada' : ''}`}><input type="radio" name="forma" checked={forma === 'crediario'} onChange={() => setForma('crediario')} /><span>Crediário<small>Parcelado direto com o salão, sem cartão</small></span></label>}
            </div>
            {forma === 'crediario' && (
              <div className="crediario-campos">
                <label>Em quantas parcelas?</label>
                <select value={parcelas} onChange={(e) => setParcelas(Number(e.target.value))}>
                  {Array.from({ length: maxParcelas }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}× de {formatarPreco(Math.max(0, total - (Number(entrada.replace(',', '.')) || 0)) / n)}</option>)}
                </select>
                <label>Entrada (opcional, paga agora no Pix)</label>
                <input value={entrada} onChange={(e) => setEntrada(e.target.value)} placeholder="0,00" inputMode="decimal" />
                <p className="muted">As parcelas vencem uma por mês. Um dia antes de cada vencimento, te mandamos o Pix da parcela no WhatsApp.</p>
              </div>
            )}
          </>
        )}
        {erro && <p className="erro">{erro}</p>}
        <div className="acoes" style={{ marginTop: 16 }}>
          <button className="btn" disabled={selecionados.length === 0 || enviando || (!cliente && (!nome.trim() || !telefone.trim())) || (entregaTipo === 'entrega' && endereco.trim().length < 8)} onClick={reservar}>{enviando ? <><span className="spinner" />Reservando…</> : ehLoja ? 'Fazer pedido' : 'Reservar produto'}</button>
          {!ehLoja && <Link className="btn btn-secundario" to={`/servicos/${slug}`}>Agendar horário</Link>}
        </div>
      </div>
    </div>
  );
}
