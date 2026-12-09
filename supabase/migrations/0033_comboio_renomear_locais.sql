-- 0033 — Comboios: "FAZENDA - X" / "FLORESTA - X" passam a chamar "COMBOIO - X"
--
-- Por que: os 7 locais que têm tanque próprio dividiam o campo Posto com 33 postos de
-- terceiros, sem nada que os diferenciasse. Pior, havia nome quase igual para coisas
-- diferentes — "FAZENDA - DIANÓPOLIS" (o comboio) e "FAZ. DIANÓPOLIS" (a fazenda de
-- carga), idem ALVORADA, BACABA, NOVO ACORDO e PEDRA FURADA.
--
-- O NOME É A CHAVE que liga o comboio aos seus movimentos: vw_saldo_tanques casa
-- tanques.local_abastecimento com tanque_entradas, maq_abastecimento.tanque_posto e
-- cadastro.local_abastecimento por igualdade de texto. Renomear só em locais (que é o
-- que a tela de Locais faz) desliga o tanque do histórico: o saldo para de descontar as
-- saídas novas e vai inflando, sem erro na tela. Por isso o rename tem de ser atômico
-- nas 5 tabelas — são 1.184 linhas:
--     locais.nome                            7
--     tanques.local_abastecimento            7
--     tanque_entradas.local_abastecimento  187
--     cadastro.local_abastecimento         268
--     maq_abastecimento.tanque_posto       715
--
-- Backup antes de aplicar: node scripts/backup-rename-comboio.js
-- (gera o JSON e o desfazer-rename-comboio-<data>.sql em scripts/exports/)
--
-- Conferido em simulação com rollback: os 7 saldos ficam idênticos ao centavo.

-- 1) A FK de tanque_entradas passa a propagar o rename. Sem isso o update em tanques é
--    barrado ("update on table tanques violates foreign key constraint"), e qualquer
--    rename futuro de comboio volta a dar o mesmo problema.
alter table public.tanque_entradas
  drop constraint tanque_entradas_local_abastecimento_fkey;
alter table public.tanque_entradas
  add constraint tanque_entradas_local_abastecimento_fkey
  foreign key (local_abastecimento) references public.tanques(local_abastecimento)
  on update cascade;

-- 2) Os dois triggers do cadastro barram update em massa e nada têm a ver com o rename:
--    - protect_owner_fields: roda como "não dono" (auth.uid() é nulo fora do app) e recusa
--      alterar um campo já preenchido;
--    - validar_tipos_locais: 1 das 268 linhas tem local_descarga 'DEPÓSITO', que não existe
--      mais no cadastro de locais, e a validação olha a linha inteira.
--    Religados no fim da mesma transação.
alter table public.cadastro disable trigger trg_cadastro_protect_owner_fields;
alter table public.cadastro disable trigger trg_validar_tipos_locais;

-- 3) O rename em si. tanque_entradas vem de carona pelo ON UPDATE CASCADE do passo 1.
update public.locais
   set nome = regexp_replace(nome, '^(FAZENDA|FLORESTA) - ', 'COMBOIO - ')
 where tipo = 'abastecimento'
   and (nome like 'FAZENDA - %' or nome like 'FLORESTA - %');

update public.tanques
   set local_abastecimento = regexp_replace(local_abastecimento, '^(FAZENDA|FLORESTA) - ', 'COMBOIO - ')
 where local_abastecimento like 'FAZENDA - %' or local_abastecimento like 'FLORESTA - %';

update public.cadastro
   set local_abastecimento = regexp_replace(local_abastecimento, '^(FAZENDA|FLORESTA) - ', 'COMBOIO - ')
 where local_abastecimento like 'FAZENDA - %' or local_abastecimento like 'FLORESTA - %';

update public.maq_abastecimento
   set tanque_posto = regexp_replace(tanque_posto, '^(FAZENDA|FLORESTA) - ', 'COMBOIO - ')
 where tanque_posto like 'FAZENDA - %' or tanque_posto like 'FLORESTA - %';

alter table public.cadastro enable trigger trg_cadastro_protect_owner_fields;
alter table public.cadastro enable trigger trg_validar_tipos_locais;

-- 4) Trava de segurança: se sobrou qualquer ponta solta, a migration inteira volta atrás.
do $$
declare
  sobrou  int;
  orfaos  int;
begin
  select count(*) into sobrou from (
      select nome                v from public.locais where tipo='abastecimento'
    union all select local_abastecimento from public.tanques
    union all select local_abastecimento from public.tanque_entradas
    union all select local_abastecimento from public.cadastro
    union all select tanque_posto        from public.maq_abastecimento
  ) q where v like 'FAZENDA - %' or v like 'FLORESTA - %';
  if sobrou > 0 then
    raise exception 'Rename incompleto: % linha(s) ainda com o nome antigo.', sobrou;
  end if;

  -- todo movimento de comboio tem de continuar achando o tanque dele
  select count(*) into orfaos from public.tanque_entradas te
   where not exists (select 1 from public.tanques t where t.local_abastecimento = te.local_abastecimento);
  if orfaos > 0 then
    raise exception 'Rename deixou % entrada(s) de tanque sem tanque.', orfaos;
  end if;

  select count(*) into orfaos from public.tanques t
   where not exists (select 1 from public.locais l where l.nome = t.local_abastecimento and l.tipo='abastecimento');
  if orfaos > 0 then
    raise exception 'Rename deixou % tanque(s) sem local cadastrado.', orfaos;
  end if;
end $$;
