-- ============================================================
-- 0034 — Fechamento e pagamento das entregas, por LOCAL DE DESCARGA.
--
-- Migration ADITIVA: cria três tabelas novas e não encosta em nenhuma
-- existente. Para desfazer, basta derrubar as três.
--
-- Decisões da conversa de 28/12/2026:
--  - a regra pertence ao local de descarga, não ao contrato;
--  - regra e preço têm histórico ("vale a partir de"), várias versões por local;
--  - pagamento em dia não útil adia para o próximo dia útil (feriados nacionais
--    ficam no código, não em tabela — não mudam de cliente para cliente);
--  - dia que não existe no mês (30 em fevereiro) vira o último dia do mês;
--  - desconto do cliente é INDEPENDENTE do pagamento (29/12/2026): tem cliente
--    que avisa o abatimento antes de depositar, e até lá o "a receber" precisa
--    já estar líquido;
--  - valor do fechamento NÃO é armazenado: é sempre calculado (quantidade do
--    cadastro x preço vigente na data de fechamento), mesma escolha já feita
--    para a quantidade entregue dos contratos. Corrigir um preço antigo
--    recalcula os fechamentos daquele intervalo, sem retrabalho.
-- ============================================================

-- local_descarga é TEXTO SOLTO, sem foreign key, igual à tabela contratos. O
-- schema inicial declarava locais.nome unique, mas o banco em produção não tem
-- essa constraint (a FK foi recusada ao aplicar esta migration), e criar uma
-- unique em locais agora mexeria numa tabela existente — justamente o que esta
-- migration não deve fazer. Consequência a lembrar: renomear um local NÃO
-- propaga para cá, como já acontece em contratos.

-- ---------- 1. REGRA DE FECHAMENTO (com histórico) ----------
create table public.regras_fechamento (
  id uuid primary key default gen_random_uuid(),
  local_descarga text not null,
  -- a partir de quando esta versão da regra vale; versão nova = linha nova
  vigente_de date not null,
  ciclo text not null check (ciclo in ('mensal_dias','semanal')),

  -- --- só para ciclo = 'semanal' ---
  dia_inicio smallint check (dia_inicio between 0 and 6),        -- 0=domingo .. 6=sábado
  dias_duracao smallint check (dias_duracao between 1 and 7),    -- Inpasa fecha seg a sáb = 6
  -- dia que sobra fora da janela (domingo na Inpasa) entra no fechamento que
  -- acabou de fechar; a cadência continua sendo de 7 em 7 dias
  anexa_dias_soltos boolean not null default true,
  pag_tipo text check (pag_tipo in ('dias_apos_fim','proximo_dia_semana')),
  -- dias corridos, ou o dia da semana alvo (0..6), conforme pag_tipo
  pag_valor smallint,

  -- --- só para ciclo = 'mensal_dias' ---
  -- [{"diaIni":1,"diaFim":10,"pagDia":20,"pagMes":0}, ...]  diaFim null = fim do mês.
  -- JSON em vez de tabela filha de propósito: os cortes são sempre lidos e
  -- gravados junto com a regra, e js/data.js mapeia tabela por tabela — uma
  -- tabela a mais seria encanamento sem ganho.
  cortes jsonb,

  usuario_id uuid references public.profiles(id),
  usuario_nome_legado text,
  criado_em timestamptz not null default now(),

  unique (local_descarga, vigente_de),

  -- cada ciclo exige o seu próprio conjunto de campos
  constraint regra_semanal_completa check (
    ciclo <> 'semanal' or (
      dia_inicio is not null and dias_duracao is not null
      and pag_tipo is not null and pag_valor is not null
      and (pag_tipo <> 'proximo_dia_semana' or pag_valor between 0 and 6)
    )
  ),
  constraint regra_mensal_completa check (
    ciclo <> 'mensal_dias' or (cortes is not null and jsonb_array_length(cortes) >= 1)
  )
);
create index regras_fech_local_idx on public.regras_fechamento (local_descarga, vigente_de);

comment on table public.regras_fechamento is
  'Como cada local de descarga corta o período de entrega e quando paga. Uma linha por versão da regra; a vigente numa data é a de maior vigente_de <= data.';

-- ---------- 2. PREÇO POR LOCAL (com histórico) ----------
create table public.precos_descarga (
  id uuid primary key default gen_random_uuid(),
  local_descarga text not null,
  vigente_de date not null,
  -- por TON ou M3 conforme locais.unidade — a unidade não se repete aqui para
  -- não haver duas fontes de verdade
  preco numeric not null check (preco > 0),
  usuario_id uuid references public.profiles(id),
  usuario_nome_legado text,
  criado_em timestamptz not null default now(),
  unique (local_descarga, vigente_de)
);
create index precos_desc_local_idx on public.precos_descarga (local_descarga, vigente_de);

comment on table public.precos_descarga is
  'Histórico de preço por local de descarga. Nunca editar para "atualizar": cadastrar linha nova com a data em que o preço passou a valer. Um fechamento usa o preço vigente na sua data de fechamento.';

-- ---------- 3. DESCONTO E PAGAMENTO (o único dado digitado) ----------
-- Só existe linha quando alguém lança alguma coisa: o desconto que o cliente
-- avisou, o recebimento, ou os dois. A janela em si, a quantidade e o valor
-- previsto são calculados — não ficam aqui.
--
-- Desconto e pagamento são INDEPENDENTES de propósito: tem cliente que avisa o
-- desconto de umidade antes de pagar. Se o desconto só pudesse ser lançado junto
-- com o pagamento, o "a receber" e o "atrasado" ficariam inflados até o dinheiro
-- cair. Com as duas colunas separadas, o fechamento continua a vencer já com o
-- valor abatido.
create table public.fechamentos (
  id uuid primary key default gen_random_uuid(),
  local_descarga text not null,
  data_ini date not null,
  data_fim date not null,
  -- Desconto do cliente, EM REAIS (foi a escolha do usuário: ele recebe o aviso
  -- em valor, não em percentual). Pode existir sem pagamento nenhum.
  desconto numeric not null default 0 check (desconto >= 0),
  -- Motivo do desconto. É categoria, não texto livre, porque o KPI "desconto de
  -- umidade" soma por motivo — com texto livre não dá para totalizar. A
  -- observação continua livre, ao lado.
  motivo_desconto text check (motivo_desconto in ('umidade','peso','outro')),
  -- Pagamento: ou os dois preenchidos, ou nenhum (ver check abaixo).
  data_pagamento date,
  valor_recebido numeric check (valor_recebido >= 0),
  observacao text,
  usuario_id uuid references public.profiles(id),
  usuario_nome_legado text,
  criado_em timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (local_descarga, data_ini, data_fim),
  check (data_fim >= data_ini),
  -- Pagamento é tudo ou nada: data sem valor (ou valor sem data) não diz nada e
  -- bagunça o prazo médio de recebimento.
  check ((data_pagamento is null) = (valor_recebido is null)),
  -- Desconto lançado tem que dizer de quê, senão não entra em nenhum KPI.
  check (desconto = 0 or motivo_desconto is not null)
);
create index fechamentos_local_idx on public.fechamentos (local_descarga, data_ini);

create trigger fechamentos_updated_at before update on public.fechamentos
  for each row execute function public.set_updated_at();

comment on table public.fechamentos is
  'Desconto e/ou recebimento de um fechamento (local + janela). Valor previsto e quantidade NÃO são gravados: são calculados a partir de cadastro + precos_descarga. Fechamento sem linha aqui é fechamento sem desconto e sem pagamento.';
comment on column public.fechamentos.desconto is
  'Desconto do cliente em REAIS, independente do pagamento. Lançado assim que o cliente avisa: o valor líquido a receber (previsto - desconto) é o que entra em "a receber" e "atrasado".';
comment on column public.fechamentos.motivo_desconto is
  'De quê foi o desconto: umidade | peso (romaneio) | outro. Alimenta o KPI de desconto por motivo.';
comment on column public.fechamentos.valor_recebido is
  'O que caiu na conta. Normalmente previsto - desconto, mas pode diferir: a sobra aparece na tela como diferença não explicada.';

-- A unidade (M3/TON) de cada local NÃO entra aqui: já existe em locais.unidade,
-- e duplicar criaria duas fontes de verdade.

-- ---------- RLS: mesmo padrão da aba Contratos ----------
-- Leitura para DIRETOR e ADMIN; escrita só ADMIN. Não usar
-- pode_ver_operacional() aqui: o módulo é de diretoria, não operacional.
alter table public.regras_fechamento enable row level security;
alter table public.precos_descarga  enable row level security;
alter table public.fechamentos      enable row level security;

create policy regras_fech_select on public.regras_fechamento
  for select using (public.is_admin() or public.is_diretor());
create policy regras_fech_insert on public.regras_fechamento
  for insert with check (public.is_admin());
create policy regras_fech_update on public.regras_fechamento
  for update using (public.is_admin());
create policy regras_fech_delete on public.regras_fechamento
  for delete using (public.is_admin());

create policy precos_desc_select on public.precos_descarga
  for select using (public.is_admin() or public.is_diretor());
create policy precos_desc_insert on public.precos_descarga
  for insert with check (public.is_admin());
create policy precos_desc_update on public.precos_descarga
  for update using (public.is_admin());
create policy precos_desc_delete on public.precos_descarga
  for delete using (public.is_admin());

create policy fechamentos_select on public.fechamentos
  for select using (public.is_admin() or public.is_diretor());
create policy fechamentos_insert on public.fechamentos
  for insert with check (public.is_admin());
create policy fechamentos_update on public.fechamentos
  for update using (public.is_admin());
create policy fechamentos_delete on public.fechamentos
  for delete using (public.is_admin());

-- ---------- Carga inicial das três regras ditadas ----------
-- Comentada: só rodar depois de conferir que o nome do local bate EXATAMENTE
-- com public.locais.nome, senão a FK derruba o insert.
--
-- insert into public.regras_fechamento (local_descarga, vigente_de, ciclo, cortes) values
--   ('FAZENDÃO','2026-01-01','mensal_dias',
--    '[{"diaIni":1,"diaFim":10,"pagDia":20,"pagMes":0},
--      {"diaIni":11,"diaFim":20,"pagDia":30,"pagMes":0},
--      {"diaIni":21,"diaFim":null,"pagDia":10,"pagMes":1}]'::jsonb);
--
-- insert into public.regras_fechamento
--   (local_descarga, vigente_de, ciclo, dia_inicio, dias_duracao, pag_tipo, pag_valor) values
--   ('CARGILL - PORTO NACIONAL','2026-01-01','semanal',3,7,'proximo_dia_semana',4),  -- qua a ter, paga quinta
--   ('INPASA','2026-01-01','semanal',1,6,'dias_apos_fim',20);                        -- seg a sáb, paga +20
