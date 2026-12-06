import { useRef, useState } from 'react';

interface Props {
  rotulo: string;
  valor: string;
  aoMudar: (url: string) => void;
  /** Envia o arquivo e devolve a URL pública da imagem. */
  aoEnviar: (arquivo: File) => Promise<string>;
  ajuda?: string;
}

/** Campo de imagem: enviar o arquivo (foto/print do banco, logo)
 *  ou colar uma URL. O envio preenche a URL automaticamente. */
export default function CampoImagem({ rotulo, valor, aoMudar, aoEnviar, ajuda }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');

  async function escolher(arquivo: File | undefined) {
    if (!arquivo) return;
    setErro('');
    setEnviando(true);
    try {
      const url = await aoEnviar(arquivo);
      aoMudar(url);
    } catch (err) {
      setErro((err as Error).message);
    } finally {
      setEnviando(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  return (
    <div>
      <label>{rotulo}</label>
      {valor && <img className="qr" src={valor} alt={rotulo} style={{ display: 'block', margin: '6px 0' }} />}
      <div className="acoes" style={{ margin: '6px 0 8px' }}>
        <button className="btn btn-secundario" type="button" disabled={enviando} onClick={() => inputRef.current?.click()}>
          {enviando ? 'Enviando…' : valor ? 'Trocar imagem' : 'Enviar imagem'}
        </button>
        {valor && (
          <button className="btn btn-perigo" type="button" onClick={() => aoMudar('')}>Remover</button>
        )}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        style={{ display: 'none' }}
        onChange={(e) => void escolher(e.target.files?.[0])}
      />
      <input
        value={valor}
        onChange={(e) => aoMudar(e.target.value)}
        placeholder="…ou cole a URL da imagem"
        aria-label={`URL de ${rotulo}`}
      />
      {ajuda && <p className="muted">{ajuda}</p>}
      {erro && <p className="erro">{erro}</p>}
    </div>
  );
}
