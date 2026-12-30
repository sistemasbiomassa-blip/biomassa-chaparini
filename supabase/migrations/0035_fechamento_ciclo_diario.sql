-- ============================================================
-- 0035 — ciclo "a cada entrega" nas regras de fechamento
--
-- Tem local de descarga em que o fechamento nao e periodico: cada entrega
-- fecha sozinha e vence N dias depois (entregou 09/10, paga 19/10). Nem o
-- ciclo mensal_dias nem o semanal representam isso, entao entra um terceiro:
-- 'diario', em que a janela e de um dia so.
--
-- A regra diaria usa os mesmos campos de pagamento do semanal (pag_tipo e
-- pag_valor) e nao usa dia_inicio, dias_duracao nem cortes. Nada e removido
-- nem reescrito: a migration so amplia o dominio de `ciclo` e acrescenta o
-- check do ciclo novo.
-- ============================================================

-- 1) o dominio de ciclo passa a aceitar 'diario'
alter table public.regras_fechamento
  drop constraint regras_fechamento_ciclo_check;

alter table public.regras_fechamento
  add constraint regras_fechamento_ciclo_check
  check (ciclo in ('mensal_dias','semanal','diario'));

-- 2) a regra diaria precisa dizer como paga, igual a semanal
alter table public.regras_fechamento
  add constraint regra_diaria_completa check (
    ciclo <> 'diario' or (
      pag_tipo is not null and pag_valor is not null
      and (pag_tipo <> 'proximo_dia_semana' or pag_valor between 0 and 6)
    )
  );

comment on column public.regras_fechamento.ciclo is
  'mensal_dias = cortes por dia do mes; semanal = dia de inicio + duracao; diario = cada entrega e um fechamento';
