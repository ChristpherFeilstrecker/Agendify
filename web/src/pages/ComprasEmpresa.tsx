import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, aplicarCores, chaveCliente, formatarPreco, lerBrandingCache, type Cliente } from '../api';

interface Compra {
  id: string;
  status: string;
  forma_pagamento: string;
  total: number;
  criado_em: string;
  pago_em: string | null;
  produto_reserva_itens?: Array<{ nome: string; quantidade: number; valor_unitario: number }>;
}

interface Compras { reservados: Compra[]; comprados: Compra[]; cancelados: Compra[] }

const ROTULO_FORMA: Record<string, string> = { pix: 'Pix', cartao: 'Cartão', dinheiro: 'Dinheiro', crediario: 'Crediário' };

export default function ComprasEmpresa() {
  const { empresa: slug = '' } = useParams();
  const [compras, setCompras] = useState<Compras | null>(null);
  const [cliente, setCliente] = useState<Cliente | null>(null);
  const [erro, setErro] = useState('');
  const [carregando, setCarregando] = useState(true);

  useEffect(() => {
    const cache = lerBrandingCache(slug);
    if (cache) aplicarCores(cache);
    const c = localStorage.getItem(chaveCliente(slug));
    const clienteLocal = c ? (JSON.parse(c) as Cliente) : null;
    setCliente(clienteLocal);
    if (!clienteLocal) {
      setCarregando(false);
      return;
    }
    api<Compras>(`/api/${slug}/compras?cliente_id=${clienteLocal.id}`)
      .then(setCompras)
      .catch((err: Error) => setErro(err.message))
      .finally(() => setCarregando(false));
  }, [slug]);

  function lista(itens: Compra[], vazio: string) {
    if (itens.length === 0) return <p className="muted">{vazio}</p>;
    return itens.map((compra) => (
      <div className="linha" key={compra.id}>
        <div>
          <strong>{formatarPreco(Number(compra.total))}</strong> · {ROTULO_FORMA[compra.forma_pagamento] ?? compra.forma_pagamento}
          <div className="muted">
            {(compra.produto_reserva_itens ?? []).map((i) => `${i.quantidade}× ${i.nome}`).join(', ')}
            {' · '}{new Date(compra.criado_em).toLocaleDateString('pt-BR')}
          </div>
          <span className={`selo-status ${compra.status === 'pago' || compra.status === 'entregue' ? 'selo-ok' : compra.status === 'cancelado' ? 'selo-erro' : 'selo-teste'}`}>
            {compra.status === 'reservado' ? 'Reservado · aguardando confirmação da loja' : compra.status === 'pago' ? 'Comprado' : compra.status === 'entregue' ? 'Comprado · entregue' : 'Cancelado'}
          </span>
        </div>
      </div>
    ));
  }

  return (
    <div className="container">
      <nav className="abas-cliente">
        <Link to={`/produtos/${slug}`}>Produtos</Link>
        <Link className="ativa" to={`/compras/${slug}`}>Minhas compras</Link>
      </nav>
      <div className="card">
        <h1>Minhas compras</h1>
        {carregando && <p className="muted"><span className="spinner" /> Carregando suas compras…</p>}
        {!carregando && !cliente && (
          <>
            <p className="muted">Entre com seu nome e WhatsApp para ver suas compras.</p>
            <div className="acoes"><Link className="btn" to={`/${slug}`}>Entrar</Link></div>
          </>
        )}
        {erro && <p className="erro">{erro}</p>}
        {compras && (
          <>
            <h2>Reservados</h2>
            <p className="muted">Pedidos aguardando a confirmação da loja.</p>
            {lista(compras.reservados, 'Nenhum pedido reservado no momento.')}
            <h2 style={{ marginTop: 24 }}>Comprados</h2>
            <p className="muted">Pedidos confirmados pela loja.</p>
            {lista(compras.comprados, 'Você ainda não tem compras confirmadas.')}
            {compras.cancelados.length > 0 && (
              <>
                <h2 style={{ marginTop: 24 }}>Cancelados</h2>
                {lista(compras.cancelados, '')}
              </>
            )}
          </>
        )}
        <div className="acoes" style={{ marginTop: 16 }}>
          <Link className="btn" to={`/produtos/${slug}`}>Ver produtos</Link>
        </div>
      </div>
    </div>
  );
}
