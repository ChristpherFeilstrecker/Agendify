import { db } from './empresaService';
import { conflict, notFound } from '../utils/errors';
import { adicionarMinutos, diaSemanaDeData, instanteDeDataHora, intervalosSobrepoem } from '../utils/phoneDates';

export interface Slot {
  inicio: string;
  fim: string;
}

/** Horários livres conforme a seção 4 do desenho da API. */
export async function calcularDisponibilidade(params: {
  empresaId: string;
  profissionalId: string;
  servicoId: string;
  data: string;
}): Promise<Slot[]> {
  const supabase = db();

  const { data: servico, error: servicoError } = await supabase
    .from('servicos')
    .select('id, duracao_minutos, ativo')
    .eq('id', params.servicoId)
    .eq('empresa_id', params.empresaId)
    .maybeSingle();
  if (servicoError) throw servicoError;
  if (!servico || !servico.ativo) throw notFound('Serviço não encontrado');

  // Duração do vínculo profissional+serviço, se houver; senão a base.
  const { data: vinculo } = await supabase
    .from('profissional_servicos')
    .select('duracao_minutos')
    .eq('profissional_id', params.profissionalId)
    .eq('servico_id', params.servicoId)
    .maybeSingle();
  const duracao: number = vinculo?.duracao_minutos ?? servico.duracao_minutos;
  const diaSemana = diaSemanaDeData(params.data);

  const { data: horarios, error: horariosError } = await supabase
    .from('horarios_trabalho')
    .select('hora_inicio, hora_fim')
    .eq('profissional_id', params.profissionalId)
    .eq('dia_semana', diaSemana)
    .order('hora_inicio');
  if (horariosError) throw horariosError;

  const inicioDia = instanteDeDataHora(params.data, '00:00');
  const fimDia = adicionarMinutos(inicioDia, 24 * 60);
  const { data: ocupados, error: ocupadosError } = await supabase
    .from('agendamentos')
    .select('data_hora_inicio, data_hora_fim')
    .eq('profissional_id', params.profissionalId)
    .in('status', ['agendado', 'concluido'])
    .lt('data_hora_inicio', fimDia.toISOString())
    .gt('data_hora_fim', inicioDia.toISOString());
  if (ocupadosError) throw ocupadosError;

  const agora = new Date();
  const slots: Slot[] = [];

  for (const janela of horarios ?? []) {
    let cursor = instanteDeDataHora(params.data, String(janela.hora_inicio).slice(0, 8));
    const fimJanela = instanteDeDataHora(params.data, String(janela.hora_fim).slice(0, 8));
    while (adicionarMinutos(cursor, duracao) <= fimJanela) {
      const fim = adicionarMinutos(cursor, duracao);
      const colide = (ocupados ?? []).some((o) =>
        intervalosSobrepoem(cursor, fim, new Date(o.data_hora_inicio), new Date(o.data_hora_fim)),
      );
      if (!colide && cursor > agora) {
        slots.push({ inicio: cursor.toISOString(), fim: fim.toISOString() });
      }
      cursor = adicionarMinutos(cursor, duracao);
    }
  }
  return slots;
}

export async function garantirSemColisao(profissionalId: string, inicio: Date, fim: Date): Promise<void> {
  const { data, error } = await db()
    .from('agendamentos')
    .select('id')
    .eq('profissional_id', profissionalId)
    .in('status', ['agendado', 'concluido'])
    .lt('data_hora_inicio', fim.toISOString())
    .gt('data_hora_fim', inicio.toISOString())
    .limit(1);
  if (error) throw error;
  if (data && data.length > 0) throw conflict();
}
