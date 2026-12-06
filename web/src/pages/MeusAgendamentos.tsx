import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, chaveCliente, formatarDataHora, formatarPreco, mascaraTelefone, somenteDigitos, type Cliente } from '../api';

interface ItemAgendamento {
  id: string;
  data_hora_inicio: string;
  data_hora_fim: string;
  status: string;
  preco_cobrado: number;
  profissionais?: { nome: string } | null;
  servicos?: { nome: string; duracao_minutos: number } | null;
}

interface Detalhe extends ItemAgendamento {
  pix: { qr_code_url: string | null; copia_cola: string | null; valor: number };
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

  const buscar = useCallback(
    async (tel: string) => {
      setErro('');
      try {
        const r = await api<{ cliente: Cliente | null; agendamentos: ItemAgendamento[] }>(
          `/api/${slug}/meus-agendamentos?telefone=${encodeURIComponent(somenteDigitos(tel))}`,
        );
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

  return (
    <div className="container">
      <div className="card">
        <h1>Meus agendamentos</h1>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void buscar(telefone);
          }}
        >
          <label htmlFor="tel">Telefone</label>
          <input id="tel" value={telefone} onChange={(e) => setTelefone(mascaraTelefone(e.target.value))} placeholder="(11) 99999-9999" inputMode="tel" />
          <button className="btn" type="submit">Buscar</button>
        </form>
        {erro && <p className="erro">{erro}</p>}
        {cliente && <p className="muted">Olá, {cliente.nome}.</p>}
        {itens.map((a) => (
          <div className="linha" key={a.id}>
            <div>
              <strong>{a.servicos?.nome ?? 'Serviço'}</strong> com {a.profissionais?.nome ?? 'profissional'}
              <div className="muted">{formatarDataHora(a.data_hora_inicio)} · {a.status} · {formatarPreco(a.preco_cobrado)}</div>
            </div>
            <button className="btn btn-secundario" onClick={() => abrirDetalhe(a.id)}>Detalhes</button>
          </div>
        ))}
        <p style={{ marginTop: 16 }}><Link to={`/servicos/${slug}`}>Fazer um novo agendamento</Link></p>
      </div>

      {detalhe && (
        <div className="card">
          <h2>{detalhe.servicos?.nome ?? 'Agendamento'}</h2>
          <p>{formatarDataHora(detalhe.data_hora_inicio)} · {detalhe.status} · {formatarPreco(detalhe.preco_cobrado)}</p>
          {!mostrarPix && <button className="btn" onClick={() => setMostrarPix(true)}>Pagar com Pix</button>}
          {mostrarPix && (
            <div>
              <p>Valor do serviço: <strong>{formatarPreco(detalhe.pix.valor)}</strong> (digite este valor no app do seu banco).</p>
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
        </div>
      )}
    </div>
  );
}
