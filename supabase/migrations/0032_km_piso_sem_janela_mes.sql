-- 0032 — KM do Cadastro: piso sem janela de mês, com o último lançamento por data
--
-- Problema original (08/12/2026): a validação comparava o KM novo só com lançamentos do
-- MESMO mês civil (date_trunc('month', data) = date_trunc('month', new.data)). Resultado:
-- o primeiro abastecimento do mês de cada placa não tinha piso nenhum — dava para gravar
-- um KM menor que o de dias antes, só porque a virada do mês tinha acontecido. Flagrado
-- complementando lançamentos: KIF1E63 (03/12) e TVA2D18 (04/12) entraram sem conferência,
-- por serem a única linha de dezembro da placa.
--
-- O que esta migration faz:
--
--   PISO       o KM tem de ser maior que o do ÚLTIMO lançamento da placa até aquela data,
--              em qualquer mês (desempate: maior KM do mesmo dia). Sem janela de mês.
--              É o último POR DATA, não o maior KM da história: usar o máximo trava a placa
--              para sempre quando existe um KM inflado herdado da planilha antiga — ela só
--              voltaria a aceitar lançamento quando o odômetro real alcançasse o erro.
--              Casos reais: RIM8C68 preso por 413.000 de 16/03/2026 (o lançamento seguinte,
--              02/04, é 325.187) e MXD2D05 preso por 294.158 de 25/01/2026.
--
--   TETO       2.500 km acima do maior KM DO MESMO MÊS até aquela data. Inalterado de
--              propósito: medido no histórico (1.413 intervalos desde jun/2026), teto fixo
--              atravessando mês recusaria 9 lançamentos legítimos de placas que ficam de
--              7 a 98 dias sem abastecer.
--
--   POSTERIOR  o próximo lançamento por data não pode ter KM menor ou igual — espelho do
--              piso, também sem janela de mês. É o que permite lançamento retroativo.
--
--   km <= 0    deixa de contar como leitura de odômetro, igual o front sempre fez
--              (js/cadastro.js: r.KM && num(r.KM) > 0). Há 9 linhas com km = 0 gravadas no
--              lugar de deixar o campo vazio; uma delas (MXD2D05, 01/12/2026) virava piso
--              zero e o teto de 2.500 recusava qualquer lançamento da placa no mês.
--
--   UPDATE     que não mexe em km, data nem placa não revalida mais a sequência. Antes,
--              complementar uma linha antiga (preencher horário, nota, quantidade) era
--              recusado quando o KM dela, importado da planilha, já violava a regra.

create or replace function public.validar_km_sequencia_cadastro()
returns trigger
language plpgsql
as $function$
declare
  anterior_km    numeric;
  anterior_data  date;
  anterior_mes   numeric;
  posterior_km   numeric;
  posterior_data date;
begin
  -- km vazio ou zero não é leitura de odômetro: nada a validar
  if new.km is null or new.km <= 0 then
    return new;
  end if;

  if tg_op = 'UPDATE'
     and new.km    is not distinct from old.km
     and new.data  is not distinct from old.data
     and new.placa is not distinct from old.placa then
    return new;
  end if;

  -- PISO: último lançamento com KM até esta data, em qualquer mês
  select km, data into anterior_km, anterior_data
  from public.cadastro
  where placa = new.placa
    and km is not null and km > 0
    and data <= new.data
    and id is distinct from new.id
  order by data desc, km desc, id desc
  limit 1;

  if anterior_km is not null and new.km <= anterior_km then
    raise exception 'KM inválido: o último KM da placa % é % (lançamento de %). Informe um valor maior.',
      new.placa, anterior_km, to_char(anterior_data, 'DD/MM/YYYY');
  end if;

  -- TETO de 2.500 km: só contra lançamento do mesmo mês (ver nota no cabeçalho)
  select max(km) into anterior_mes
  from public.cadastro
  where placa = new.placa
    and km is not null and km > 0
    and data <= new.data
    and date_trunc('month', data) = date_trunc('month', new.data)
    and id is distinct from new.id;

  if anterior_mes is not null and new.km > anterior_mes + 2500 then
    raise exception 'KM inválido: % ultrapassa o limite de 2.500 km acima do último registrado (%).',
      new.km, anterior_mes;
  end if;

  -- POSTERIOR: o próximo lançamento com KM não pode ter KM menor ou igual
  select km, data into posterior_km, posterior_data
  from public.cadastro
  where placa = new.placa
    and km is not null and km > 0
    and data > new.data
    and id is distinct from new.id
  order by data asc, km asc, id asc
  limit 1;

  if posterior_km is not null and new.km >= posterior_km then
    raise exception 'KM inválido: já existe um lançamento posterior (%) com KM %. Informe um valor menor.',
      to_char(posterior_data, 'DD/MM/YYYY'), posterior_km;
  end if;

  return new;
end;
$function$;
