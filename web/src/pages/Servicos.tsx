import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { esconderSplash } from '../splash';
import { api, aplicarCores, preCarregarAbasCliente, preCarregarServicos, chaveCliente, formatarDataHora, formatarHora, formatarPreco, lerBrandingCache, lerCacheAba, salvarBrandingCache, salvarCacheAba, type Cliente, type Empresa, type Profissional, type Servico } from '../api';

interface Slot { inicio: string; fim: string; vagas_restantes?: number }
interface SinalInfo { status: string; valor: number; br_code: string; qr_code_image: string | null; expira_em: string; prazo_min: number }
interface AgendamentoCriado { id: string; data_hora_inicio: string; preco_cobrado: number; sinal?: SinalInfo }
interface ProdutoVenda { id: string; nome: string; preco: number; esgotado: boolean }

function hojeISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export default function Servicos() {
  const { empresa: slug = '' } = useParams();
  const navigate = useNavigate();
  const [busca] = useSearchParams();
  const servicoPre = busca.get('servico');
  const promocaoPre = busca.get('promocao');
  const [empresa, setEmpresa] = useState<Empresa | null>(() => lerCacheAba<{ empresa: Empresa }>(slug, 'agendar')?.empresa ?? null);
  const [profissionais, setProfissionais] = useState<Profissional[]>(() => lerCacheAba<{ profissionais: Profissional[] }>(slug, 'agendar')?.profissionais ?? []);
  const [profissional, setProfissional] = useState<Profissional | null>(null);
  const [servicos, setServicos] = useState<Servico[]>([]);
  const [servico, setServico] = useState<Servico | null>(null);
  const [erro, setErro] = useState('');
  const [carregando, setCarregando] = useState(() => !lerCacheAba(slug, 'agendar'));
  const [carregandoServicos, setCarregandoServicos] = useState(false);
  const passo2Ref = useRef<HTMLDivElement>(null);
  const passo3Ref = useRef<HTMLDivElement>(null);
  const [data, setData] = useState(hojeISO());
  const [horarios, setHorarios] = useState<Slot[]>([]);
  const [horario, setHorario] = useState<Slot | null>(null);
  const [listaEsperaDisponivel, setListaEsperaDisponivel] = useState(false);
  const [naListaEspera, setNaListaEspera] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [confirmado, setConfirmado] = useState<AgendamentoCriado | null>(null);
  const [aguardandoSinal, setAguardandoSinal] = useState<{ agendamento: AgendamentoCriado; sinal: SinalInfo } | null>(null);
  const [sinalExpirado, setSinalExpirado] = useState(false);
  const [segundosRestantes, setSegundosRestantes] = useState(0);
  const [copiado, setCopiado] = useState(false);
  const [modalProdutos, setModalProdutos] = useState(false);
  const [produtosVenda, setProdutosVenda] = useState<ProdutoVenda[]>(() => lerCacheAba<{ produtos: ProdutoVenda[] }>(slug, 'produtos')?.produtos ?? []);
  const [formasProduto, setFormasProduto] = useState<{ pix: boolean; cartao: boolean; dinheiro: boolean; crediario: boolean }>({ pix: true, cartao: true, dinheiro: true, crediario: false });
  const [maxParcelas, setMaxParcelas] = useState(3);
  const [parcelasProduto, setParcelasProduto] = useState(3);
  const [entradaProduto, setEntradaProduto] = useState('');
  const [qtdProdutos, setQtdProdutos] = useState<Record<string, number>>({});
  const [formaProduto, setFormaProduto] = useState<'pix' | 'cartao' | 'dinheiro' | 'crediario'>('pix');
  const [reservaProduto, setReservaProduto] = useState<{ total: number; forma_pagamento: string; itens: Array<{ nome: string; quantidade: number; valor_unitario: number }>; parcelas?: Array<{ numero: number; valor: number; vencimento: string }>; pix: { copia_cola: string; qr_code_url: string } | null } | null>(null);
  const [erroProduto, setErroProduto] = useState('');
  const [temProdutos, setTemProdutos] = useState(() => (lerCacheAba<{ produtos: unknown[] }>(slug, 'produtos')?.produtos?.length ?? 0) > 0);

  useEffect(() => {
    api<{ produtos: ProdutoVenda[]; formas: { pix: boolean; cartao: boolean; dinheiro: boolean; crediario: boolean }; max_parcelas: number }>(`/api/${slug}/produtos`)
      .then((r) => {
        salvarCacheAba(slug, 'produtos', r);
        setTemProdutos((r.produtos ?? []).length > 0);
        setProdutosVenda(r.produtos ?? []);
        if (r.formas) { setFormasProduto(r.formas); setFormaProduto(r.formas.pix ? 'pix' : r.formas.cartao ? 'cartao' : 'dinheiro'); }
        setMaxParcelas(r.max_parcelas ?? 3);
        setParcelasProduto(Math.min(3, r.max_parcelas ?? 3));
      })
      .catch(() => undefined);
  }, [slug]);

  useEffect(() => {
    const cache = lerBrandingCache(slug);
    if (cache) aplicarCores(cache);
    if (!localStorage.getItem(chaveCliente(slug))) {
      const destino = new URLSearchParams();
      if (servicoPre) destino.set('servico', servicoPre);
      if (promocaoPre) destino.set('promocao', promocaoPre);
      navigate(`/${slug}${destino.toString() ? `?${destino.toString()}` : ''}`);
      return;
    }
    Promise.all([api<Empresa>(`/api/empresas/${slug}`), api<Profissional[]>(`/api/${slug}/profissionais`)])
      .then(async ([e, profs]) => {
        setEmpresa(e);
        aplicarCores(e);
        salvarCacheAba(slug, 'agendar', { empresa: e, profissionais: profs });
        salvarBrandingCache(slug, e);
        preCarregarAbasCliente(slug);
        preCarregarServicos(slug, profs);
        setProfissionais(profs);
        // Veio de uma promoção do site: pré-seleciona o serviço e a profissional.
        if (servicoPre) {
          for (const p of profs) {
            const lista = await api<Servico[]>(`/api/${slug}/servicos?profissional_id=${p.id}`).catch(() => [] as Servico[]);
            const alvo = lista.find((s) => s.id === servicoPre);
            if (alvo) {
              setProfissional(p);
              setServicos(lista);
              setServico(alvo);
              break;
            }
          }
        }
      })
      .catch((err: Error) => setErro(err.message))
      .finally(() => { setCarregando(false); esconderSplash(); });
  }, [slug, navigate]);

  async function escolherProfissional(p: Profissional) {
    setProfissional(p);
    setServico(null);
    setErro('');
    const doCache = lerCacheAba<Servico[]>(slug, `servicos-${p.id}`);
    if (doCache) setServicos(doCache);
    setCarregandoServicos(!doCache);
    try {
      const lista = await api<Servico[]>(`/api/${slug}/servicos?profissional_id=${p.id}`);
      salvarCacheAba(slug, `servicos-${p.id}`, lista);
      setServicos(lista);
    } catch (err) {
      setErro((err as Error).message);
    } finally {
      setCarregandoServicos(false);
    }
  }

  const cliente = (() => { try { const c = localStorage.getItem(chaveCliente(slug)); return c ? (JSON.parse(c) as Cliente) : null; } catch { return null; } })();
  const itensSelecionados = produtosVenda.filter((p) => (qtdProdutos[p.id] ?? 0) > 0).map((p) => ({ produto_id: p.id, quantidade: qtdProdutos[p.id] }));
  const totalProdutos = itensSelecionados.reduce((soma, item) => soma + (produtosVenda.find((p) => p.id === item.produto_id)?.preco ?? 0) * item.quantidade, 0);

  useEffect(() => {
    if (profissional && !servico) passo2Ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [profissional, servico]);

  useEffect(() => {
    if (servico) passo3Ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [servico]);

  useEffect(() => {
    if (!profissional || !servico || !data) return;
    setHorario(null);
    setNaListaEspera(false);
    api<{ horarios: Slot[]; lista_espera_disponivel?: boolean }>(`/api/${slug}/disponibilidade?profissional_id=${profissional.id}&servico_id=${servico.id}&data=${data}`)
      .then((r) => { setHorarios(r.horarios); setListaEsperaDisponivel(Boolean(r.lista_espera_disponivel)); })
      .catch((err: Error) => setErro(err.message));
  }, [slug, profissional, servico, data]);

  useEffect(() => {
    if (!aguardandoSinal) return;
    const expira = new Date(aguardandoSinal.sinal.expira_em).getTime();
    const tick = () => setSegundosRestantes(Math.max(0, Math.floor((expira - Date.now()) / 1000)));
    tick();
    const relogio = setInterval(tick, 1000);
    const conferir = () => {
      api<{ status: string; sinal_status: string | null }>(`/api/${slug}/agendamentos/${aguardandoSinal.agendamento.id}/sinal`)
        .then((r) => {
          if (r.sinal_status === 'pago') {
            setConfirmado(aguardandoSinal.agendamento);
            setAguardandoSinal(null);
            void reservarProdutos(aguardandoSinal.agendamento.id);
          } else if (r.sinal_status === 'expirado' || r.status === 'cancelado') {
            setSinalExpirado(true);
            setAguardandoSinal(null);
          }
        })
        .catch(() => undefined);
    };
    const poll = setInterval(conferir, 3000);
    return () => { clearInterval(relogio); clearInterval(poll); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aguardandoSinal, slug]);

  async function reservarProdutos(agendamentoId: string) {
    if (!cliente || itensSelecionados.length === 0) return;
    try {
      const r = await api<{ total: number; forma_pagamento: string; itens: Array<{ nome: string; quantidade: number; valor_unitario: number }>; parcelas?: Array<{ numero: number; valor: number; vencimento: string }>; pix: { copia_cola: string; qr_code_url: string } | null }>(`/api/${slug}/produtos/reservar`, {
        method: 'POST',
        body: JSON.stringify({ cliente_id: cliente.id, agendamento_id: agendamentoId, forma_pagamento: formaProduto, itens: itensSelecionados, ...(formaProduto === 'crediario' ? { parcelas: parcelasProduto, entrada: Number(entradaProduto.replace(',', '.')) || 0 } : {}) }),
      });
      setReservaProduto(r);
    } catch (err) {
      setErroProduto((err as Error).message);
    }
  }

  async function entrarListaEspera() {
    if (!cliente || !profissional || !servico) return;
    setEnviando(true);
    setErro('');
    try {
      await api(`/api/${slug}/lista-espera`, {
        method: 'POST',
        body: JSON.stringify({ cliente_id: cliente.id, profissional_id: profissional.id, servico_id: servico.id, data }),
      });
      setNaListaEspera(true);
    } catch (err) {
      setErro((err as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  async function confirmar() {
    if (!cliente || !profissional || !servico || !horario) return;
    setEnviando(true);
    setErro('');
    try {
      const criado = await api<AgendamentoCriado>(`/api/${slug}/agendamentos`, {
        method: 'POST',
        body: JSON.stringify({ cliente_id: cliente.id, profissional_id: profissional.id, servico_id: servico.id, data_hora_inicio: horario.inicio, ...(promocaoPre && servico.id === servicoPre ? { promocao_id: promocaoPre } : {}) }),
      });
      setModalProdutos(false);
      if (criado.sinal) {
        setAguardandoSinal({ agendamento: criado, sinal: criado.sinal });
      } else {
        setConfirmado(criado);
        await reservarProdutos(criado.id);
      }
    } catch (err) {
      setErro((err as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  const estiloCores = { '--cor-primaria': empresa?.cor_primaria || '#7C3AED', '--cor-secundaria': empresa?.cor_secundaria || '#6D28D9' } as React.CSSProperties;

  if (sinalExpirado) {
    return (
      <div className="container" style={estiloCores}>
        <div className="card">
          <h1>Horário liberado</h1>
          <p className="erro">O prazo para pagar o sinal terminou e o horário foi liberado para outra cliente.</p>
          <div className="acoes">
            <button className="btn" onClick={() => { setSinalExpirado(false); setHorario(null); }}>Escolher outro horário</button>
          </div>
        </div>
      </div>
    );
  }

  if (aguardandoSinal) {
    const mm = String(Math.floor(segundosRestantes / 60)).padStart(2, '0');
    const ss = String(segundosRestantes % 60).padStart(2, '0');
    return (
      <div className="container" style={estiloCores}>
        <div className="card">
          <h1>Pague o sinal para confirmar</h1>
          <p className="muted">{servico?.nome} com {profissional?.nome} · {formatarDataHora(aguardandoSinal.agendamento.data_hora_inicio)}</p>
          <p>Para garantir seu horário, pague o sinal de <strong>{formatarPreco(aguardandoSinal.sinal.valor)}</strong> via Pix. O restante você paga no dia do atendimento.</p>
          {aguardandoSinal.sinal.qr_code_image && <img className="qr" src={aguardandoSinal.sinal.qr_code_image} alt="QR Code Pix do sinal" style={{ maxWidth: 260, display: 'block', margin: '12px auto' }} />}
          <div className="acoes">
            <button className="btn" onClick={() => { void navigator.clipboard.writeText(aguardandoSinal.sinal.br_code); setCopiado(true); }}>{copiado ? 'Pix copia e cola copiado' : 'Copiar Pix copia e cola'}</button>
          </div>
          <p className="muted" style={{ textAlign: 'center' }}>Seu horário está reservado por <strong>{mm}:{ss}</strong>. Assim que o Pix cair, seu agendamento confirma sozinho e você recebe a confirmação no WhatsApp.</p>
          <p className="muted" style={{ textAlign: 'center' }}><span className="spinner" /> Aguardando pagamento…</p>
        </div>
      </div>
    );
  }

  if (confirmado) {
    return (
      <div className="container" style={estiloCores}>
        <div className="card">
          <h1>Agendamento confirmado</h1>
          <p className="ok">{servico?.nome} com {profissional?.nome}</p>
          <p>{formatarDataHora(confirmado.data_hora_inicio)} · {Number(confirmado.preco_cobrado) > 0 ? formatarPreco(confirmado.preco_cobrado) : 'Incluído na mensalidade'}</p>
          {erroProduto && <p className="erro">Seu horário está confirmado, mas não deu para reservar os produtos: {erroProduto}</p>}
          {reservaProduto && (
            <div className="card" style={{ marginTop: 12 }}>
              <strong>Produtos reservados</strong>
              {reservaProduto.itens.map((item) => (
                <div className="linha" key={item.nome}><span>{item.quantidade}× {item.nome}</span><span>{formatarPreco(item.quantidade * item.valor_unitario)}</span></div>
              ))}
              <p>Total dos produtos: <strong>{formatarPreco(reservaProduto.total)}</strong></p>
              {reservaProduto.forma_pagamento === 'pix' && reservaProduto.pix ? (
                <>
                  <p className="muted">Pague os produtos pelo Pix abaixo e retire no dia do seu atendimento. Também enviamos o código no seu WhatsApp.</p>
                  <img className="qr" src={reservaProduto.pix.qr_code_url} alt="QR Code Pix dos produtos" style={{ maxWidth: 240, display: 'block', margin: '12px auto' }} />
                  <div className="acoes">
                    <button className="btn" onClick={() => { void navigator.clipboard.writeText(reservaProduto.pix!.copia_cola); setCopiado(true); }}>{copiado ? 'Pix copia e cola copiado' : 'Copiar Pix copia e cola'}</button>
                  </div>
                </>
              ) : reservaProduto.forma_pagamento === 'crediario' ? (
                <p className="muted">Crediário: {(reservaProduto.parcelas ?? []).filter((p) => p.numero > 0).length}× mensais. Um dia antes de cada vencimento, te mandamos o Pix da parcela no WhatsApp.</p>
              ) : (
                <p className="muted">Você paga {reservaProduto.forma_pagamento === 'cartao' ? 'no cartão' : 'em dinheiro'} na retirada, no dia do atendimento.</p>
              )}
            </div>
          )}
          <div className="acoes">
            <Link className="btn" to={`/meus-agendamentos/${slug}`}>Ver meus agendamentos</Link>
            <button className="btn btn-secundario" onClick={() => { setConfirmado(null); setServico(null); setHorario(null); setReservaProduto(null); setQtdProdutos({}); }}>Agendar outro</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="container" style={estiloCores}>
      <div className="topo">
        {empresa?.imagem_url && <img src={empresa.imagem_url} alt={empresa.nome_exibicao} />}
        <div>
          <h1 style={{ margin: 0 }}>{empresa?.nome_exibicao ?? 'Agendamento'}</h1>
          <p className="muted">Escolha o profissional e o serviço.</p>
        </div>
      </div>
      {erro && <p className="erro">{erro}</p>}

      <nav className="abas-cliente">
        <Link className="ativa" to={`/servicos/${slug}`}>Agendar</Link>
        {temProdutos && <Link to={`/produtos/${slug}`}>Produtos</Link>}
        <Link to={`/meus-agendamentos/${slug}`}>Agendamentos</Link>
      </nav>

      <div className="card">
        <h2>1. Profissional</h2>
        {carregando && <p className="muted">Carregando…</p>}
        {!carregando && profissionais.length === 0 && <p className="muted">Nenhum profissional ativo no momento.</p>}
        <div className="grid">
          {profissionais.map((p) => (
            <button key={p.id} className={`opcao opcao-prof ${profissional?.id === p.id ? 'selecionada' : ''}`} onClick={() => escolherProfissional(p)}>
              {p.foto_url && <img className="prof-foto" src={p.foto_url} alt={p.nome} loading="lazy" />}
              <span>
                <strong>{p.nome}</strong>
                {p.especialidade && <div className="muted">{p.especialidade}</div>}
              </span>
            </button>
          ))}
        </div>
      </div>

      {profissional && (
        <div className="card" ref={passo2Ref} style={{ scrollMarginTop: 12 }}>
          <h2>2. Serviço com {profissional.nome}</h2>
          {carregandoServicos && <p>Carregando serviços…</p>}
          {!carregandoServicos && servicos.length === 0 && <p className="muted">Este profissional ainda não tem serviços cadastrados.</p>}
          <div className="grid">
            {servicos.map((s) => (
              <button key={s.id} className={`opcao ${servico?.id === s.id ? 'selecionada' : ''}`} onClick={() => setServico(s)}>
                <strong>{s.nome}</strong>
                <div className="muted">{s.aula_regular ? 'Mensalidade' : formatarPreco(s.preco)} · {s.duracao_minutos} min</div>
                {s.descricao && <div className="muted">{s.descricao}</div>}
              </button>
            ))}
          </div>
        </div>
      )}

      {profissional && servico && (
        <div className="card" ref={passo3Ref} style={{ scrollMarginTop: 12 }}>
          <h2>3. Escolha um horário</h2>
          <p className="muted">{servico.nome} com {profissional.nome} · {servico.aula_regular ? 'Mensalidade' : formatarPreco(servico.preco)} · {servico.duracao_minutos} min</p>
          <label htmlFor="data">Dia</label>
          <input id="data" type="date" value={data} min={hojeISO()} onChange={(e) => setData(e.target.value)} />
          {horarios.length === 0 && !naListaEspera && <p className="muted">Sem horários livres neste dia. Tente outro dia{listaEsperaDisponivel ? ' ou entre na lista de espera: se alguém cancelar, te chamamos no WhatsApp.' : '.'}</p>}
          {naListaEspera && <p className="ok">Você entrou na lista de espera deste dia. Se abrir um horário, te chamamos no WhatsApp.</p>}
          {horarios.length === 0 && listaEsperaDisponivel && !naListaEspera && (
            <div className="acoes">
              <button className="btn" disabled={enviando} onClick={entrarListaEspera}>{enviando ? <><span className="spinner" />Entrando…</> : 'Entrar na lista de espera'}</button>
            </div>
          )}
          <div className="horarios" style={{ minHeight: 196 }}>
            {horarios.map((h) => (
              <button key={h.inicio} className={`horario ${horario?.inicio === h.inicio ? 'selecionado' : ''}`} onClick={() => setHorario(h)}>
                {formatarHora(h.inicio)}
                {h.vagas_restantes !== undefined && <span className="muted" style={{ display: 'block', fontSize: 11 }}>{h.vagas_restantes} {h.vagas_restantes === 1 ? 'vaga' : 'vagas'}</span>}
              </button>
            ))}
          </div>
          {horario && produtosVenda.length > 0 && (
            <div style={{ marginTop: 18 }}>
              <button className="btn btn-secundario" style={{ width: '100%' }} onClick={() => setModalProdutos(true)}>Quer levar um produto?{itensSelecionados.length > 0 ? ` (${itensSelecionados.reduce((t, i) => t + i.quantidade, 0)} selecionado${itensSelecionados.reduce((t, i) => t + i.quantidade, 0) > 1 ? 's' : ''} · ${formatarPreco(totalProdutos)})` : ''}</button>
            </div>
          )}
          <div style={{ marginTop: 14 }} className="acoes">
            <button className="btn" style={{ width: '100%' }} disabled={!horario || enviando} onClick={confirmar}>{enviando ? <><span className="spinner" />Confirmando…</> : 'Agendar'}</button>
          </div>
        </div>
      )}

      {modalProdutos && (
        <div className="modal-fundo" onClick={() => setModalProdutos(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-cabecalho">
              <h2>Quer levar um produto?</h2>
              <button className="modal-fechar" aria-label="Fechar" onClick={() => setModalProdutos(false)}>✕</button>
            </div>
            <p className="muted">Reserve agora e retire no dia do atendimento.</p>
            {produtosVenda.map((p) => (
              <div className="linha linha-produto" key={p.id}>
                <span style={{ flex: 1, minWidth: 0 }}>{p.nome} · {formatarPreco(p.preco)}{p.esgotado ? ' · esgotado' : ''}</span>
                <span style={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>
                  <button className="btn btn-secundario" style={{ width: 38, height: 38, padding: 0, borderRadius: '50%' }} disabled={p.esgotado || (qtdProdutos[p.id] ?? 0) <= 0} onClick={() => setQtdProdutos({ ...qtdProdutos, [p.id]: Math.max(0, (qtdProdutos[p.id] ?? 0) - 1) })}>−</button>
                  <span style={{ margin: '0 8px', minWidth: 16, textAlign: 'center' }}>{qtdProdutos[p.id] ?? 0}</span>
                  <button className="btn btn-secundario" style={{ width: 38, height: 38, padding: 0, borderRadius: '50%' }} disabled={p.esgotado} onClick={() => setQtdProdutos({ ...qtdProdutos, [p.id]: (qtdProdutos[p.id] ?? 0) + 1 })}>+</button>
                </span>
              </div>
            ))}
            {itensSelecionados.length > 0 && (
              <>
                <label>Como quer pagar os produtos? (total {formatarPreco(totalProdutos)})</label>
                <div className="formas-pagamento">
                  {formasProduto.pix && <label className={`forma-opcao${formaProduto === 'pix' ? ' selecionada' : ''}`}><input type="radio" name="forma-produto" checked={formaProduto === 'pix'} onChange={() => setFormaProduto('pix')} /><span>Pix<small>Recebe o código para pagar agora</small></span></label>}
                  {formasProduto.cartao && <label className={`forma-opcao${formaProduto === 'cartao' ? ' selecionada' : ''}`}><input type="radio" name="forma-produto" checked={formaProduto === 'cartao'} onChange={() => setFormaProduto('cartao')} /><span>Cartão<small>Paga na retirada, no dia do atendimento</small></span></label>}
                  {formasProduto.dinheiro && <label className={`forma-opcao${formaProduto === 'dinheiro' ? ' selecionada' : ''}`}><input type="radio" name="forma-produto" checked={formaProduto === 'dinheiro'} onChange={() => setFormaProduto('dinheiro')} /><span>Dinheiro<small>Paga na retirada, no dia do atendimento</small></span></label>}
                  {formasProduto.crediario && <label className={`forma-opcao${formaProduto === 'crediario' ? ' selecionada' : ''}`}><input type="radio" name="forma-produto" checked={formaProduto === 'crediario'} onChange={() => setFormaProduto('crediario')} /><span>Crediário<small>Parcelado direto com o salão, sem cartão</small></span></label>}
                </div>
                {formaProduto === 'crediario' && (
                  <div className="crediario-campos">
                    <label>Em quantas parcelas?</label>
                    <select value={parcelasProduto} onChange={(e) => setParcelasProduto(Number(e.target.value))}>
                      {Array.from({ length: maxParcelas }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}× de {formatarPreco(Math.max(0, totalProdutos - (Number(entradaProduto.replace(',', '.')) || 0)) / n)}</option>)}
                    </select>
                    <label>Entrada (opcional, paga agora no Pix)</label>
                    <input value={entradaProduto} onChange={(e) => setEntradaProduto(e.target.value)} placeholder="0,00" inputMode="decimal" />
                    <p className="muted">As parcelas vencem uma por mês. Um dia antes de cada vencimento, te mandamos o Pix da parcela no WhatsApp.</p>
                  </div>
                )}
              </>
            )}
            <div style={{ marginTop: 16 }} className="acoes">
              <button className="btn" style={{ width: '100%' }} disabled={!horario || enviando} onClick={confirmar}>{enviando ? <><span className="spinner" />Confirmando…</> : 'Confirmar agendamento'}</button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
