/**
 * Leads de Rolante/RS (levantamento 2026-12-07, planilha
 * empresas-rolante-plinweb.ods). A Lia usa isto para já saber com
 * quem está falando — nunca perguntar o segmento a quem já conhecemos.
 * Chave: DDD + 8 dígitos (formato canônico da Meta, sem o 9 extra).
 */
export interface LeadConhecido {
  empresa: string;
  segmento: string;
}

export const LEADS_ROLANTE: Record<string, LeadConhecido> = {
  '5192434365': { empresa: "Academia Corpo e Forma", segmento: "Academia" },
  '5195658681': { empresa: "Academia Impact Fitness", segmento: "Academia" },
  '5199914055': { empresa: "Barbearia Barbados", segmento: "Barbearia" },
  '5198363350': { empresa: "Barbearia Borba", segmento: "Barbearia" },
  '5195122397': { empresa: "Clínica Odonto Excellence - Rolante", segmento: "Clínica odontológica" },
  '5199954570': { empresa: "Clínica Veterinária Walkrupp", segmento: "Clínica veterinária / pet" },
  '5195858981': { empresa: "Anahh Borba", segmento: "Cílios, sobrancelhas, manicure" },
  '5192338235': { empresa: "Esmalteria Nossa Cor", segmento: "Esmalteria" },
  '5197239392': { empresa: "Tevah esmalteria e estética", segmento: "Esmalteria e estética" },
  '5195467796': { empresa: "Alana Rischter Estética", segmento: "Estética" },
  '5199451312': { empresa: "Estética Gisa", segmento: "Estética" },
  '5198780560': { empresa: "Buena Estética", segmento: "Estética e massagem" },
  '5193838589': { empresa: "Maria Rodrigues Beauty Studio", segmento: "Estúdio de beleza" },
  '5196989675': { empresa: "Eduardo K Franck Fisioterapeuta", segmento: "Fisioterapia" },
  '5195465086': { empresa: "Ana Cristina nail spa", segmento: "Manicure / nail spa" },
  '5199594956': { empresa: "Espaço Animal", segmento: "Pet shop" },
  '5193578165': { empresa: "Luana Vieira - Pilates e Massoterapia", segmento: "Pilates e massagem" },
  '5197817007': { empresa: "Déby Collioni Studio de beleza", segmento: "Salão de beleza" },
  '5195626063': { empresa: "Gold - Salão de Beleza", segmento: "Salão de beleza" },
  '5191420996': { empresa: "Karina Beauty", segmento: "Salão de beleza" },
  '5195749408': { empresa: "Salão de Beleza Clarice", segmento: "Salão de beleza" },
  '5193018513': { empresa: "Salão de Beleza Tere", segmento: "Salão de beleza" },
  '5196863964': { empresa: "Tatiner Klein salão de beleza", segmento: "Salão de beleza" },
  '5192279898': { empresa: "TPZN Beauty", segmento: "Salão de beleza" },
  '5198147204': { empresa: "Visualle Salão e Estética", segmento: "Salão de beleza e estética" },
  '5180593598': { empresa: "Palace Tattoo - Rolante", segmento: "Tatuagem" },
  '5196443277': { empresa: "Xameu Tattoo Studio", segmento: "Tatuagem" },
  '4896220413': { empresa: "Lucas Ferreira Laser Tattoo", segmento: "Tatuagem / laser" },
};

export function buscarLead(telefone: string): LeadConhecido | null {
  const d = telefone.replace(/\D/g, '');
  const nacional = d.startsWith('55') && d.length >= 12 ? d.slice(2) : d;
  const chave = nacional.length === 11 && nacional[2] === '9' ? nacional.slice(0, 2) + nacional.slice(3) : nacional;
  return LEADS_ROLANTE[chave] ?? null;
}
