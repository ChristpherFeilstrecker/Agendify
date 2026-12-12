import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { esconderSplash } from '../splash';
import TopoEmpresa from '../components/TopoEmpresa';
import { api, aplicarCores, lerBrandingCache, lerCacheAba, salvarCacheAba, chaveCliente, formatarDataHora, formatarPreco, mascaraTelefone, somenteDigitos, type Cliente } from '../api';

interface ItemAgendamento {
  id: string;
  profissional_id?: string;
  servico_id?: string;
  data_hora_inicio: string;
  data_hora_fim: string;
  status: string;
  preco_cobrado: number;
  pago?: boolean;
  profissionais?: { nome: string } | null;
  servicos?: { nome: string; duracao_minutos: number } | null;
}

interface Detalhe extends ItemAgendamento {
  pix: { qr_code_url: string | null; copia_cola: string | null; valor: number; valor_fixo?: boolean };
}

interface PixCombinado {
  valor: number;
  valor_fixo: boolean;
  copia_cola: string | null;
  qr_code_url: string | null;
  itens: Array<{ id: string; servico: string; valor: number }>;
}

export default function MeusAgendamentos() {
  const { empresa: slug = '' } = useParams();
  const [telefone, setTelefone] = useState('');
  const [cliente, setCliente] = useState<Cliente | null>(null);
  const [itens, setItens] = useState<ItemAgendamento[]>([]);
  const [detalhe, setDetalhe] = useState<Detalhe | null>(null);
  const [mostrarPix, setMostrarPix] = useState(false);
  const [erro, setErro] = useState('');
  const [copiado, setCopiado] = useState(false);
  const [selecionados, setSelecionados] = useState<string[]>([]);
  const [pixCombinado, setPixCombinado] = useState<PixCombinado | null>(null);
  const [copiadoCombinado, setCopiadoCombinado] = useState(false);
  const [reagendando, setReagendando] = useState<ItemAgendamento | null>(null);
  const [dataReagendar, setDataReagendar] = useState('');
  const [horariosReagendar, setHorariosReagendar] = useState<Array<{ inicio: string; vagas_restantes?: number }>>([]);
  const [reagendadoOk, setReagendadoOk] = useState(false);

  const buscar = useCallback(
    async (tel: string) => {
      setErro('');
      try {
        const r = await api<{ cliente: Cliente | null; agendamentos: ItemAgendamento[] }>(
          `/api/${slug}/meus-agendamentos?telefone=${encodeURIComponent(somenteDigitos(tel))}`,
        );
        salvarCacheAba(slug, 'agendamentos', r);
        setCliente(r.cliente);
        setItens(r.agendamentos);
        if (!r.cliente) setErro('Nenhum agendamento encontrado para este telefone nesta empresa.');
      } catch (err) {
        setErro((err as Error).message);
      }
    },
    [slug],
  );

  useEffect(() => {
    const cache = lerBrandingCache(slug);
    if (cache) aplicarCores(cache);
    esconderSplash();
  }, [slug]);

  useEffect(() => {
    const doCache = lerCacheAba<{ cliente: Cliente | null; agendamentos: ItemAgendamento[] }>(slug, 'agendamentos');
    if (doCache) { setCliente(doCache.cliente); setItens(doCache.agendamentos ?? []); }
    const salvo = localStorage.getItem(chaveCliente(slug));
    if (salvo) {
      const c = JSON.parse(salvo) as Cliente;
      setTelefone(mascaraTelefone(c.telefone));
      void buscar(c.telefone);
    }
  }, [slug, buscar]);

  async function abrirDetalhe(id: string) {
    setMostrarPix(false);
    setCopiado(false);
    try {
      setDetalhe(await api<Detalhe>(`/api/${slug}/agendamentos/${id}`));
    } catch (err) {
      setErro((err as Error).message);
    }
  }

  async function copiarPix() {
    if (!detalhe?.pix.copia_cola) return;
    await navigator.clipboard.writeText(detalhe.pix.copia_cola);
    setCopiado(true);
  }

  const emAberto = itens.filter((a) => a.status !== 'cancelado' && !a.pago);
  const totalSelecionado = emAberto.filter((a) => selecionados.includes(a.id)).reduce((s, a) => s + Number(a.preco_cobrado), 0);

  function alternarSelecao(id: string) {
    setPixCombinado(null);
    setSelecionados((atual) => (atual.includes(id) ? atual.filter((x) => x !== id) : [...atual, id]));
  }

  async function gerarPixCombinado() {
    setErro('');
    setCopiadoCombinado(false);
    try {
      const r = await api<PixCombinado>(`/api/${slug}/pix`, {
        method: 'POST',
        body: JSON.stringify({ telefone: somenteDigitos(telefone), agendamento_ids: selecionados }),
      });
      setPixCombinado(r);
    } catch (err) {
      setErro((err as Error).message);
    }
  }

  return (
    <div className="container">
      <TopoEmpresa slug={slug} subtitulo="Veja e gerencie os seus horários." />
      <nav className="abas-cliente">
        <Link to={`/servicos/${slug}`}>Agendar</Link>
        <Link to={`/produtos/${slug}`}>Produtos</Link>
        <Link className="ativa" to={`/meus-agendamentos/${slug}`}>Agendamentos</Link>
      </nav>
      <div className="card">
        <h1>Meus agendamentos</h1>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void buscar(telefone);
          }}
        >
          <label htmlFor="tel">Telefone</label>
          <div style={{ display: 'flex', gap: 8, alignItems: 'stretch' }}>
            <input id="tel" style={{ flex: 1, minWidth: 0 }} value={telefone} onChange={(e) => setTelefone(mascaraTelefone(e.target.value))} placeholder="(51) 99999-9999" inputMode="tel" />
            <button className="btn" type="submit" style={{ flexShrink: 0, height: 44, padding: '0 18px', alignSelf: 'center' }}>Buscar</button>
          </div>
        </form>
        {erro && <p className="erro">{erro}</p>}
        {cliente && <p className="muted">Olá, {cliente.nome}.</p>}
        {cliente && itens.length === 0 && <p className="muted" style={{ textAlign: 'center' }}>Você ainda não tem agendamentos.</p>}
        {itens.map((a) => (
          <div className="linha" key={a.id}>
            <div>
              {a.status !== 'cancelado' && !a.pago && (
                <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 400 }}>
                  <input type="checkbox" style={{ width: 'auto', margin: 0 }} checked={selecionados.includes(a.id)} onChange={() => alternarSelecao(a.id)} />
                  Pagar junto
                </label>
              )}
              <strong>{a.servicos?.nome ?? 'Serviço'}</strong> com {a.profissionais?.nome ?? 'profissional'}
              {a.pago && <span className="ok"> · ✓ Pago</span>}
              <div className="muted">{formatarDataHora(a.data_hora_inicio)} · {a.status} · {Number(a.preco_cobrado) > 0 ? formatarPreco(a.preco_cobrado) : 'Mensalidade'}</div>
            </div>
            <div className="acoes">
              {a.status === 'agendado' && new Date(a.data_hora_inicio) > new Date() && (
                <button className="btn btn-secundario" onClick={() => { setReagendando(a); setReagendadoOk(false); setDataReagendar(''); setHorariosReagendar([]); }}>Reagendar</button>
              )}
              <button className="btn btn-secundario" onClick={() => abrirDetalhe(a.id)}>Detalhes</button>
            </div>
          </div>
        ))}
        {emAberto.length > 1 && (
          <p className="muted">Vai fazer mais de um serviço? Marque "Pagar junto" nos agendamentos e pague tudo num Pix só.</p>
        )}
        {selecionados.length > 0 && (
          <div style={{ marginTop: 12 }}>
            <button className="btn" onClick={() => void gerarPixCombinado()}>
              Pagar {selecionados.length} serviço(s) · {formatarPreco(totalSelecionado)}
            </button>
          </div>
        )}
        {pixCombinado && (
          <div style={{ marginTop: 16 }}>
            <h3>Pix de {formatarPreco(pixCombinado.valor)}</h3>
            <p className="muted">{pixCombinado.itens.map((i) => `${i.servico} (${formatarPreco(i.valor)})`).join(' + ')}</p>
            {pixCombinado.valor_fixo ? (
              <p>O valor já vem preenchido: é só ler o QR Code ou colar o código no app do seu banco.</p>
            ) : (
              <p>Digite o valor de <strong>{formatarPreco(pixCombinado.valor)}</strong> no app do seu banco.</p>
            )}
            {pixCombinado.qr_code_url ? (
              <img className="qr" src={pixCombinado.qr_code_url} alt="QR Code Pix" />
            ) : (
              <p className="muted">A empresa ainda não cadastrou o Pix.</p>
            )}
            {pixCombinado.copia_cola && (
              <>
                <p className="codigo">{pixCombinado.copia_cola}</p>
                <button
                  className="btn btn-secundario"
                  onClick={() => {
                    void navigator.clipboard.writeText(pixCombinado.copia_cola ?? '');
                    setCopiadoCombinado(true);
                  }}
                >
                  {copiadoCombinado ? 'Copiado' : 'Copiar código Pix'}
                </button>
              </>
            )}
          </div>
        )}
        {reagendando && (
          <div style={{ marginTop: 16 }}>
            <h3>Reagendar {reagendando.servicos?.nome ?? 'serviço'}</h3>
            <p className="muted">Horário atual: {formatarDataHora(reagendando.data_hora_inicio)}. Escolha o novo dia e horário:</p>
            <input type="date" value={dataReagendar} onChange={(e) => { const d = e.target.value; setDataReagendar(d); if (d && reagendando.profissional_id && reagendando.servico_id) { void api<{ horarios: Array<{ inicio: string; vagas_restantes?: number }> }>(`/api/${slug}/disponibilidade?profissional_id=${reagendando.profissional_id}&servico_id=${reagendando.servico_id}&data=${d}`).then((r) => setHorariosReagendar(r.horarios)).catch(() => setHorariosReagendar([])); } }} />
            {dataReagendar && horariosReagendar.length === 0 && <p className="muted">Sem horários livres neste dia.</p>}
            <div className="horarios">
              {horariosReagendar.map((h) => (
                <button key={h.inicio} className="horario" onClick={() => { void (async () => { try { await api(`/api/${slug}/agendamentos/${reagendando.id}/reagendar`, { method: 'POST', body: JSON.stringify({ telefone: somenteDigitos(telefone), novo_inicio: h.inicio }) }); setReagendadoOk(true); setReagendando(null); await buscar(telefone); } catch (err) { setErro((err as Error).message); } })(); }}>
                  {new Date(h.inicio).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                  {h.vagas_restantes !== undefined && <span className="muted" style={{ display: 'block', fontSize: 11 }}>{h.vagas_restantes} vagas</span>}
                </button>
              ))}
            </div>
            <button className="btn btn-secundario" onClick={() => setReagendando(null)}>Voltar</button>
          </div>
        )}
        {reagendadoOk && <p className="ok">Horário reagendado! Você vai receber a nova confirmação no WhatsApp.</p>}
        <p style={{ marginTop: 16 }}><Link to={`/servicos/${slug}`}>Fazer um novo agendamento</Link></p>
      </div>

      {detalhe && (
        <div className="card">
          <h2>{detalhe.servicos?.nome ?? 'Agendamento'}</h2>
          <p>{formatarDataHora(detalhe.data_hora_inicio)} · {detalhe.status} · {Number(detalhe.preco_cobrado) > 0 ? formatarPreco(detalhe.preco_cobrado) : 'Mensalidade'}</p>
          {detalhe.pago ? (
            <p className="ok">✓ Este agendamento já está pago.</p>
          ) : (
            <>
              {!mostrarPix && <button className="btn" onClick={() => setMostrarPix(true)}>Pagar com Pix</button>}
              {mostrarPix && (
                <div>
                  {detalhe.pix.valor_fixo ? (
                    <p>Valor do serviço: <strong>{formatarPreco(detalhe.pix.valor)}</strong>. O valor já vem preenchido no QR Code e no código.</p>
                  ) : (
                    <p>Valor do serviço: <strong>{formatarPreco(detalhe.pix.valor)}</strong> (digite este valor no app do seu banco).</p>
                  )}
              {detalhe.pix.qr_code_url ? (
                <img className="qr" src={detalhe.pix.qr_code_url} alt="QR Code Pix" />
              ) : (
                <p className="muted">A empresa ainda não cadastrou o QR Code Pix.</p>
              )}
              {detalhe.pix.copia_cola && (
                <>
                  <p className="codigo">{detalhe.pix.copia_cola}</p>
                  <button className="btn btn-secundario" onClick={copiarPix}>{copiado ? 'Copiado' : 'Copiar código Pix'}</button>
                </>
              )}
            </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
