// ============================================================
// ===== MÓDULO FECHAMENTOS (sub-aba de Contratos) ============
// Controle de fechamento e pagamento das entregas, por LOCAL DE DESCARGA.
// Tabelas: regras_fechamento, precos_descarga, fechamentos (migration 0034).
// Visível para DIRETOR e ADMIN; só ADMIN cadastra e dá baixa.
//
// NADA de quantidade digitada: viagens e volume são somados ao vivo de
// DB.cadastro dentro da janela de cada fechamento, do mesmo jeito que a aba de
// metas já faz. Valor previsto = quantidade x preço vigente na data de
// fechamento; também não é gravado.
//
// Tudo dentro de uma IIFE e exposto no window só o que o HTML chama: o build
// junta todos os js/ num arquivo só, e nome solto aqui pode colidir com outra
// aba.
// ============================================================

// ---------- 1 de 2: O MOTOR ----------
// Sem nenhum acesso ao DOM de propósito: roda igual no Node, e é por isso que
// dá para conferi-lo com scripts/fechamentos-mockup/conferencia.js (27 testes).
(function(root){
"use strict";

var DIA_NOME=['Domingo','Segunda-feira','Terça-feira','Quarta-feira','Quinta-feira','Sexta-feira','Sábado'];
var DIA_ABREV=['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];

// ---------- datas (sempre texto 'YYYY-MM-DD', meio-dia para não cair em fuso) ----------
function iso(d){
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
}
function dt(s){ return new Date(+s.slice(0,4), +s.slice(5,7)-1, +s.slice(8,10), 12,0,0); }
function addDias(s,n){ var d=dt(s); d.setDate(d.getDate()+n); return iso(d); }
function diaSemana(s){ return dt(s).getDay(); }
function ultimoDiaMes(y,m){ return new Date(y,m+1,0).getDate(); }
function cmp(a,b){ return a<b?-1:(a>b?1:0); }
function dataBR(s){ return s? s.slice(8,10)+'/'+s.slice(5,7)+'/'+s.slice(0,4) : ''; }
function diasEntre(a,b){ return Math.round((dt(b)-dt(a))/86400000); }

// ---------- feriados nacionais ----------
// Páscoa pelo algoritmo gregoriano anônimo (Meeus/Jones/Butcher).
function pascoa(y){
  var a=y%19, b=Math.floor(y/100), c=y%100;
  var d=Math.floor(b/4), e=b%4;
  var f=Math.floor((b+8)/25), g=Math.floor((b-f+1)/3);
  var h=(19*a+b-d-g+15)%30;
  var i=Math.floor(c/4), k=c%4;
  var l=(32+2*e+2*i-h-k)%7;
  var m=Math.floor((a+11*h+22*l)/451);
  var mes=Math.floor((h+l-7*m+114)/31), dia=((h+l-7*m+114)%31)+1;
  return iso(new Date(y,mes-1,dia,12,0,0));
}
// Dias em que não há compensação bancária. Inclui Carnaval e Corpus Christi:
// juridicamente são ponto facultativo, não feriado, mas o banco não compensa,
// então o dinheiro não cai — que é o que importa aqui.
function feriados(y){
  var p=pascoa(y), f=[
    {data:y+'-01-01', nome:'Confraternização Universal'},
    {data:y+'-04-21', nome:'Tiradentes'},
    {data:y+'-05-01', nome:'Dia do Trabalho'},
    {data:y+'-09-07', nome:'Independência'},
    {data:y+'-10-12', nome:'Nossa Senhora Aparecida'},
    {data:y+'-11-02', nome:'Finados'},
    {data:y+'-11-15', nome:'Proclamação da República'},
    {data:y+'-12-25', nome:'Natal'},
    {data:addDias(p,-48), nome:'Carnaval (segunda)', banco:true},
    {data:addDias(p,-47), nome:'Carnaval (terça)', banco:true},
    {data:addDias(p,-2),  nome:'Sexta-feira Santa'},
    {data:addDias(p,60),  nome:'Corpus Christi', banco:true}
  ];
  // Consciência Negra virou feriado nacional pela Lei 14.759/2023, válido de 2024 em diante.
  if(y>=2024) f.push({data:y+'-11-20', nome:'Consciência Negra'});
  f.sort(function(a,b){ return cmp(a.data,b.data); });
  return f;
}
var _cacheFer={};
function feriadosSet(y){
  if(!_cacheFer[y]){
    var m={};
    feriados(y).forEach(function(x){ m[x.data]=x.nome; });
    _cacheFer[y]=m;
  }
  return _cacheFer[y];
}
function feriadoNome(s, extras){
  if(extras && extras[s]) return extras[s];
  return feriadosSet(+s.slice(0,4))[s]||null;
}
function ehDiaUtil(s, extras){
  var w=diaSemana(s);
  if(w===0||w===6) return false;
  return !feriadoNome(s, extras);
}
// Adia para o próximo dia útil. Devolve também o motivo, para a tela poder
// explicar por que a data prevista não é a data "crua" da regra.
function proximoDiaUtil(s, extras){
  var d=s, motivo=null, voltas=0;
  while(!ehDiaUtil(d, extras) && voltas<15){
    if(!motivo){
      var w=diaSemana(d);
      motivo=(w===0||w===6) ? ('cai '+(w===0?'domingo':'sábado')) : ('feriado: '+feriadoNome(d, extras));
    }
    d=addDias(d,1); voltas++;
  }
  return {data:d, ajustado:d!==s, motivo:motivo};
}

// ---------- versões de regra e de preço ----------
function versoesDoLocal(lista, local){
  return (lista||[]).filter(function(r){ return r.local===local; })
                    .sort(function(a,b){ return cmp(a.vigenteDe,b.vigenteDe); });
}
// Preço de um fechamento: o vigente na data de fechamento. Sem preço cadastrado
// até ali devolve null — a tela mostra "sem preço", nunca R$ 0.
function precoNaData(precos, local, data){
  var vs=versoesDoLocal(precos, local), achado=null;
  for(var i=0;i<vs.length;i++){ if(vs[i].vigenteDe<=data) achado=vs[i]; else break; }
  return achado;
}

// ---------- geração das janelas de uma versão de regra ----------
// Semanal: a cadência é sempre de 7 dias; a DURAÇÃO pode ser menor (Inpasa
// fecha segunda a sábado = 6 dias). O dia que sobra entra no fechamento que
// acabou de fechar quando anexaDiasSoltos = true, então a janela de CONTAGEM
// vai até a véspera do próximo início, mas a data de FECHAMENTO (de onde sai o
// prazo de pagamento) continua sendo o último dia da duração declarada.
function janelasSemanal(regra, de, ate){
  var dur=Math.max(1, Math.min(7, Number(regra.diasDuracao||7)));
  var ini=regra.vigenteDe;
  // Alinha para trás: a janela que CONTÉM a data de início da regra começou no
  // último "dia de início" em ou antes dela. Sem isso, as entregas dos
  // primeiros dias ficariam fora de qualquer fechamento.
  var recuo=(diaSemana(ini)-Number(regra.diaInicio)+7)%7;
  ini=addDias(ini,-recuo);
  var out=[];
  while(ini<=ate){
    var proxIni=addDias(ini,7);
    var fimDecl=addDias(ini,dur-1);
    var fimCont=regra.anexaDiasSoltos!==false ? addDias(proxIni,-1) : fimDecl;
    out.push({ini:ini, fim:fimCont, fimFechamento:fimDecl});
    ini=proxIni;
  }
  return out.filter(function(j){ return j.fim>=de; });
}
/* Cada ENTREGA é um fechamento: a janela é de um dia só. O motor não conhece as
   entregas, então gera um dia por dia do período; quem chama descarta os dias sem
   entrega, que nesse ciclo simplesmente não são fechamento nenhum. */
function janelasDiarias(regra, de, ate){
  var ini=regra.vigenteDe;
  if(ini<de) ini=de;            // nada antes da vigência, nada antes do pedido
  var out=[];
  while(ini<=ate){
    out.push({ini:ini, fim:ini, fimFechamento:ini});
    ini=addDias(ini,1);
  }
  return out;
}
// Mensal por cortes de dia: 01-10 / 11-20 / 21-fim. diaFim null = fim do mês.
function janelasMensal(regra, de, ate){
  var cortes=(regra.cortes||[]).slice().sort(function(a,b){ return a.diaIni-b.diaIni; });
  var out=[];
  var y=+regra.vigenteDe.slice(0,4), m=+regra.vigenteDe.slice(5,7)-1;
  var fimY=+ate.slice(0,4), fimM=+ate.slice(5,7)-1;
  while(y<fimY || (y===fimY && m<=fimM)){
    var ult=ultimoDiaMes(y,m);
    for(var i=0;i<cortes.length;i++){
      var c=cortes[i];
      var dIni=Math.min(c.diaIni, ult);
      var dFim=(c.diaFim==null) ? ult : Math.min(c.diaFim, ult);
      if(dFim<dIni) continue;
      var jIni=iso(new Date(y,m,dIni,12,0,0)), jFim=iso(new Date(y,m,dFim,12,0,0));
      // A regra só vale a partir da sua data de vigência: corte que terminou
      // antes dela pertence à versão anterior da regra.
      if(jFim<regra.vigenteDe) continue;
      out.push({ini:jIni, fim:jFim, fimFechamento:jFim, corte:c});
    }
    m++; if(m>11){ m=0; y++; }
  }
  return out.filter(function(j){ return j.fim>=de && j.ini<=ate; });
}

// ---------- data de pagamento ----------
function pagamentoCru(regra, janela){
  if(regra.ciclo==='mensal_dias'){
    var c=janela.corte||{};
    var y=+janela.fim.slice(0,4), m=+janela.fim.slice(5,7)-1;
    var alvoM=m+Number(c.pagMes||0), alvoY=y;
    while(alvoM>11){ alvoM-=12; alvoY++; }
    // Dia que não existe no mês (30 em fevereiro) vira o último dia do mês.
    var dia=Math.min(Number(c.pagDia), ultimoDiaMes(alvoY,alvoM));
    return iso(new Date(alvoY,alvoM,dia,12,0,0));
  }
  var base=janela.fimFechamento;
  if(regra.pagTipo==='proximo_dia_semana'){
    var alvo=Number(regra.pagValor);
    var avanca=(alvo-diaSemana(base)+7)%7;
    if(avanca===0) avanca=7;            // "próxima quinta" nunca é o próprio dia
    return addDias(base,avanca);
  }
  return addDias(base, Number(regra.pagValor||0));  // dias corridos após o fim
}

// ---------- geração completa de um local ----------
// Percorre a linha do tempo das versões de regra: cada versão gera janelas da
// sua vigência até a véspera da versão seguinte.
function gerarLocal(regras, precos, local, de, ate, extras){
  var vs=versoesDoLocal(regras, local);
  if(!vs.length) return [];
  var out=[];
  vs.forEach(function(regra, idx){
    var prox=vs[idx+1];
    var limite=prox ? addDias(prox.vigenteDe,-1) : ate;
    if(limite>ate) limite=ate;
    if(limite<de && !prox) return;
    var js=(regra.ciclo==='mensal_dias') ? janelasMensal(regra, de, limite)
         : (regra.ciclo==='diario')       ? janelasDiarias(regra, de, limite)
                                          : janelasSemanal(regra, de, limite);
    js.forEach(function(j){
      if(j.ini>limite) return;
      var cru=pagamentoCru(regra, j);
      var aj=proximoDiaUtil(cru, extras);
      var pv=precoNaData(precos, local, j.fimFechamento);
      out.push({
        local:local,
        ini:j.ini, fim:j.fim, fimFechamento:j.fimFechamento,
        pagamentoCru:cru, pagamento:aj.data, ajustado:aj.ajustado, motivoAjuste:aj.motivo,
        preco: pv? Number(pv.preco) : null,
        precoVigenteDe: pv? pv.vigenteDe : null,
        regraVigenteDe: regra.vigenteDe,
        regraCiclo: regra.ciclo,
        rotulo: rotuloJanela(j)
      });
    });
  });
  out.sort(function(a,b){ return cmp(a.ini,b.ini); });
  return out;
}
function rotuloJanela(j){
  var a=dataBR(j.ini).slice(0,5), b=dataBR(j.fim).slice(0,5);
  if(j.ini===j.fim) return DIA_ABREV[diaSemana(j.ini)]+' '+a;
  return DIA_ABREV[diaSemana(j.ini)]+' '+a+' a '+DIA_ABREV[diaSemana(j.fim)]+' '+b;
}
function gerar(regras, precos, locais, de, ate, extras){
  var out=[];
  (locais||[]).forEach(function(l){ out=out.concat(gerarLocal(regras,precos,l,de,ate,extras)); });
  out.sort(function(a,b){ return cmp(a.ini,b.ini)||cmp(a.local,b.local); });
  return out;
}

// ---------- a regra em português, para conferir sem abrir o cadastro ----------
function descreverRegra(r){
  var p;
  if(r.ciclo==='mensal_dias'){
    var partes=(r.cortes||[]).slice().sort(function(a,b){return a.diaIni-b.diaIni;}).map(function(c){
      var faixa='do dia '+String(c.diaIni).padStart(2,'0')+(c.diaFim==null?' ao fim do mês':(' a '+String(c.diaFim).padStart(2,'0')));
      return faixa+' paga no dia '+String(c.pagDia).padStart(2,'0')+(Number(c.pagMes)?' do mês seguinte':'');
    });
    return 'Fechamento '+partes.join('; ')+'.';
  }
  if(r.pagTipo==='proximo_dia_semana') p='paga na '+DIA_NOME[Number(r.pagValor)].toLowerCase()+' seguinte';
  else p='paga '+Number(r.pagValor)+' dia'+(Number(r.pagValor)===1?'':'s')+' depois do fechamento';
  if(r.ciclo==='diario'){
    return 'Cada entrega é um fechamento e '+
      (r.pagTipo==='proximo_dia_semana'
        ? 'paga na '+DIA_NOME[Number(r.pagValor)].toLowerCase()+' seguinte à entrega'
        : 'paga '+Number(r.pagValor)+' dia'+(Number(r.pagValor)===1?'':'s')+' depois da entrega')+'.';
  }
  var dur=Number(r.diasDuracao||7);
  var fimDia=(Number(r.diaInicio)+dur-1)%7;
  return 'Fechamento de '+DIA_NOME[Number(r.diaInicio)].toLowerCase()+' a '+DIA_NOME[fimDia].toLowerCase()+
         ' e '+p+'.'+(dur<7 && r.anexaDiasSoltos!==false ? ' Entrega em '+DIA_NOME[(Number(r.diaInicio)+6)%7].toLowerCase()+' entra no fechamento que acabou de fechar.' : '');
}

// ---------- travas de cadastro ----------
// Data de vigência (de regra nova ou de preço novo) que cai no meio de uma
// janela parte o fechamento no meio. Avisa antes de salvar, como combinado.
function conferirVigencia(regras, local, dataVig, ate){
  var vs=versoesDoLocal(regras, local);
  if(!vs.length) return {ok:true};
  var js=gerarLocal(regras, [], local, addDias(dataVig,-40), ate||addDias(dataVig,40));
  for(var i=0;i<js.length;i++){
    if(js[i].ini===dataVig) return {ok:true};
    if(js[i].ini<dataVig && js[i].fim>=dataVig){
      return {ok:false, janela:js[i],
        msg:'A data '+dataBR(dataVig)+' cai no meio do fechamento '+dataBR(js[i].ini)+' a '+dataBR(js[i].fim)+
            '. O início desse fechamento é '+dataBR(js[i].ini)+' e o próximo começa em '+dataBR(addDias(js[i].fim,1))+'.'};
    }
  }
  return {ok:true};
}

var API={
  DIA_NOME:DIA_NOME, DIA_ABREV:DIA_ABREV,
  iso:iso, dt:dt, addDias:addDias, diaSemana:diaSemana, dataBR:dataBR, diasEntre:diasEntre,
  ultimoDiaMes:ultimoDiaMes,
  pascoa:pascoa, feriados:feriados, feriadoNome:feriadoNome, ehDiaUtil:ehDiaUtil, proximoDiaUtil:proximoDiaUtil,
  precoNaData:precoNaData, versoesDoLocal:versoesDoLocal, janelasDiarias:janelasDiarias,
  gerar:gerar, gerarLocal:gerarLocal, pagamentoCru:pagamentoCru,
  descreverRegra:descreverRegra, conferirVigencia:conferirVigencia
};
if(typeof module!=='undefined' && module.exports) module.exports=API;
root.FECH=API;
})(typeof globalThis!=='undefined'?globalThis:this);

// ---------- 2 de 2: A TELA ----------
// Tudo encapsulado: só entra no window o que o HTML chama por onclick.
(function(){
"use strict";

var MOTIVOS={umidade:'desconto de umidade', peso:'diferença de peso no romaneio', outro:'outro motivo'};
var MOTIVO_CURTO={umidade:'umidade', peso:'peso', outro:'outro'};

function hojeISO(){
  var d=new Date();
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
}
function esc(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;'); }
function brl(v){ return 'R$ '+Number(v).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2}); }
function brlCurto(v){
  var n=Number(v);
  if(Math.abs(n)>=1000000) return 'R$ '+(n/1000000).toLocaleString('pt-BR',{maximumFractionDigits:1})+' mi';
  if(Math.abs(n)>=1000) return 'R$ '+(n/1000).toLocaleString('pt-BR',{maximumFractionDigits:0})+' mil';
  return 'R$ '+n.toLocaleString('pt-BR',{maximumFractionDigits:0});
}
function qtd(v){ return Number(v).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2}); }
function pct(v){ return Number(v).toLocaleString('pt-BR',{minimumFractionDigits:1,maximumFractionDigits:1})+'%'; }
function mesRotulo(iso){
  var m=['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'];
  return m[+iso.slice(5,7)-1]+'/'+iso.slice(2,4);
}
// Unidade é propriedade do LOCAL. getUnit() já é a fonte do resto do sistema
// (M³ para quem está em BASE.clientesM3, TON para o resto) — não duplicar aqui.
function unidadeDe(l){ return (typeof getUnit==='function')?getUnit(l):'TON'; }
function ehAdmin(){ return (typeof maqIsAdmin==='function') ? maqIsAdmin() : false; }

/* Campo de dinheiro usa a máscara do resto do sistema (js/mascaras.js): digita
   só número e ela põe milhar e vírgula sozinha. Por isso os inputs são type=text
   — um type=number recusa "1.234,56" — e a LEITURA volta por num(), nunca por
   Number(), que daria NaN no ponto de milhar. clonarEMascarar troca o elemento
   por um clone, então chamar a cada abertura não empilha listener.
   maxInt: 4 no preço por unidade (9.999,99 já é muita tarifa) e 7 nos valores de
   fechamento inteiro (9.999.999,99). */
function mascarar(id, maxInt, aoDigitar){
  if(typeof clonarEMascarar==='function') clonarEMascarar(id, maxInt, 2);
  // O cálculo PRECISA vir depois da máscara. Num atributo oninput ele seria
  // registrado no parse do HTML, antes dela, e leria o campo ainda cru: digitar
  // o último 1 de 3275091 dá "3.275,091" no instante da tecla, e a conta saía
  // com 3.275,09 em vez de 32.750,91. Registrando aqui, depois de clonar, a
  // ordem fica máscara -> cálculo. O clone descarta os listeners anteriores,
  // então reabrir o modal não empilha nada.
  if(aoDigitar){
    var e=el(id);
    if(e) e.addEventListener('input', aoDigitar);
  }
}
// Número -> texto já no formato da máscara. Vazio/zero devolve '' para o campo
// ficar em branco em vez de "0,00", que confunde com desconto lançado.
function paraCampo(v){
  var n=Number(v);
  if(!n || isNaN(n)) return '';
  return fmtCampo(n);
}
function fmtCampo(v){
  var n=Number(v); if(isNaN(n)) n=0;
  return n.toLocaleString('pt-BR',{minimumFractionDigits:2, maximumFractionDigits:2});
}

/* ============================================================
   DADOS: o que vem do banco, traduzido para o formato do motor.
   O motor não conhece o Supabase, e é isso que deixa ele testável no Node.
   ============================================================ */
function regras(){
  return (DB.regrasFechamento||[]).map(function(r){
    return {
      _id:r.ID, local:r.LOCAL_DESCARGA, vigenteDe:r.VIGENTE_DE, ciclo:r.CICLO,
      diaInicio:r.DIA_INICIO, diasDuracao:r.DIAS_DURACAO, anexaDiasSoltos:r.ANEXA_DIAS_SOLTOS!==false,
      pagTipo:r.PAG_TIPO, pagValor:r.PAG_VALOR, cortes:r.CORTES||null
    };
  });
}
function precos(){
  return (DB.precosDescarga||[]).map(function(p){
    return {_id:p.ID, local:p.LOCAL_DESCARGA, vigenteDe:p.VIGENTE_DE, preco:Number(p.PRECO)};
  });
}
function chaveF(f){ return f.local+'|'+f.ini+'|'+f.fim; }
// Mapa das baixas (desconto e/ou pagamento) pela janela, para achar em O(1)
// enquanto a tabela é montada.
function baixas(){
  var m={};
  (DB.fechamentos||[]).forEach(function(b){
    m[b.LOCAL_DESCARGA+'|'+b.DATA_INI+'|'+b.DATA_FIM]={
      id:b.ID, desconto:Number(b.DESCONTO||0), motivo:b.MOTIVO_DESCONTO||'',
      data:b.DATA_PAGAMENTO||'', valor:Number(b.VALOR_RECEBIDO||0), obs:b.OBSERVACAO||''
    };
  });
  return m;
}
var _baixas={};

function locais(){
  var m={};
  regras().forEach(function(r){ m[r.local]=1; });
  precos().forEach(function(p){ m[p.local]=1; });
  return Object.keys(m).sort(function(a,b){ return a.localeCompare(b,'pt-BR'); });
}

/* As entregas de verdade: índice local -> [{data, quantidade}], montado uma vez
   por render. Sem o índice, cada fechamento varreria DB.cadastro inteiro e a
   tela com um ano de janelas ficaria pesada. */
var _idx=null;
function indexarCadastro(){
  _idx={};
  (DB.cadastro||[]).forEach(function(r){
    var l=r['LOCAL DESCARGA'];
    if(!l || !r.DATA) return;
    (_idx[l]||(_idx[l]=[])).push({d:String(r.DATA).slice(0,10), q:num(r.QUANTIDADE)||0});
  });
  Object.keys(_idx).forEach(function(l){ _idx[l].sort(function(a,b){ return a.d<b.d?-1:(a.d>b.d?1:0); }); });
}
// Viagens e volume entregues dentro da janela. Nada digitado: é a mesma fonte
// que a aba de metas usa.
function entregas(f){
  var arr=(_idx&&_idx[f.local])||[];
  var viagens=0, quantidade=0;
  for(var i=0;i<arr.length;i++){
    if(arr[i].d<f.ini) continue;
    if(arr[i].d>f.fim) break;
    viagens++; quantidade+=arr[i].q;
  }
  return {viagens:viagens, quantidade:quantidade};
}

/* Para filtrar por VENCIMENTO é preciso gerar janelas que fecharam ANTES do
   início do período, porque elas só pagam lá na frente. Quanto antes depende da
   regra: dia 10 do mês seguinte, 20 dias depois, etc. */
function maxAtrasoRegras(){
  var m=14;
  regras().forEach(function(r){
    if(r.ciclo==='mensal_dias'){
      (r.cortes||[]).forEach(function(c){ m=Math.max(m, Number(c.pagMes||0)*31+31); });
    } else if(r.pagTipo==='dias_apos_fim'){
      m=Math.max(m, Number(r.pagValor||0)+7);
    } else { m=Math.max(m, 7); }
  });
  return m+10;      // folga para o adiamento até o próximo dia útil
}

/* ---------- status: três, como pedido ---------- */
function baixaDe(f){ return _baixas[chaveF(f)]||null; }
// Um lançamento pode ter só o desconto, sem pagamento: é o cliente que avisa o
// abatimento antes de depositar. Só é "pago" quando tem data E valor.
function pagoDe(f){ var b=baixaDe(f); return (b && b.data && b.valor>0) ? b : null; }
function descontoDe(f){ var b=baixaDe(f); return (b && b.desconto>0) ? b.desconto : 0; }
// O que você realmente espera receber: o previsto menos o desconto já conhecido.
function liquidoDe(f){ if(f._valor==null) return null; return f._valor-descontoDe(f); }
// Quanto ainda falta entrar: o líquido esperado menos o que já foi recebido.
// É isto que separa um pagamento PARCIAL de um fechamento quitado. Sem preço
// cadastrado devolve null — não dá para saber se falta alguma coisa.
function faltaDe(f){
  var liq=liquidoDe(f); if(liq==null) return null;
  var p=pagoDe(f);
  return liq-(p?p.valor:0);
}
function quitado(f){
  var p=pagoDe(f); if(!p) return false;
  var falta=faltaDe(f);
  return !(falta!=null && falta>0.01);
}
function statusDe(f, hoje){
  if(pagoDe(f)) return quitado(f) ? {k:'pago', t:'Pago'} : {k:'parcial', t:'Parcial'};
  if(f.pagamento<hoje) return {k:'atrasado', t:'Atrasado'};
  return {k:'vencer', t:'A vencer'};
}
function diasInfo(f, hoje){
  // Só quem quitou tem "prazo de pagamento". Quem pagou parte e ainda deve
  // continua somando atraso, que é o que de fato está acontecendo.
  var p=quitado(f)?pagoDe(f):null;
  if(p){
    var d=FECH.diasEntre(f.pagamento,p.data);
    return {n:d, txt:(d>0?'+'+d+' d':(d<0?d+' d':'no prazo')),
            cor:(d>2?'var(--red)':(d>0?'var(--yellow)':'var(--green)')),
            titulo:(d>0?'pagou '+d+' dia(s) depois do vencimento':(d<0?'pagou adiantado':'pagou na data'))};
  }
  if(f.pagamento<hoje){
    var a=FECH.diasEntre(f.pagamento,hoje);
    return {n:a, txt:'+'+a+' d', cor:'var(--red)', titulo:'atrasado há '+a+' dia(s)'};
  }
  var dias=FECH.diasEntre(hoje,f.pagamento);
  // "faltam N" sem unidade colidia com a falta em REAIS do pagamento parcial:
  // num fechamento Parcial que vence hoje a célula dizia "Parcial · faltam 0", e
  // se lia como "falta zero a receber". Aqui a coluna é sempre de DIAS.
  return {n:-dias, txt:(dias===0?'vence hoje':'em '+dias+' d'), cor:'var(--text2)',
          titulo:(dias===0?'vence hoje':'vence em '+dias+' dia(s)')};
}
/* Recebido A MAIS do que o previsto menos o desconto lançado. O recebido a
   menos não entra aqui: virou o status Parcial, que já diz quanto falta. */
function residualDe(f){
  var p=pagoDe(f), liq=liquidoDe(f);
  if(!p || liq==null) return null;
  var d=p.valor-liq;
  return (d>0.01)?d:null;
}

/* ============================================================
   CÁLCULO AGREGADO — uma passada só alimenta KPIs, gráficos e tabelas.
   ============================================================ */
function apurar(lista, hoje){
  var a={
    recebido:0, atrasado:0, aReceber:0, faturado:0,
    nPago:0, nParcial:0, nAtrasado:0, nAReceber:0, semPreco:0, faltaParcial:0,
    porLocal:{}, porMes:{},
    descUmidade:0, descPeso:0, descOutro:0, descTotal:0,
    somaPrazoPrev:0, somaPrazoReal:0, somaAtraso:0, nPrazo:0
  };
  lista.forEach(function(f){
    var ex=entregas(f); f._ex=ex;
    f._valor=(f.preco!=null)?ex.quantidade*f.preco:null;
    var st=statusDe(f,hoje); f._st=st;
    var p=pagoDe(f); f._pago=p;
    var b=baixaDe(f); f._baixa=b;

    var L=a.porLocal[f.local]||(a.porLocal[f.local]={local:f.local, faturado:0, quantidade:0,
      recebido:0, nPago:0, nParcial:0, liquidoPago:0, somaPrazoPrev:0, somaPrazoReal:0, somaAtraso:0,
      atrasado:0, aReceber:0, descUmidade:0, desconto:0});
    L.quantidade+=ex.quantidade;

    if(f._valor==null){ a.semPreco++; return; }
    a.faturado+=f._valor; L.faturado+=f._valor;
    var liq=liquidoDe(f);

    // O desconto conta assim que é lançado, pago ou não: quando o cliente avisa
    // o abatimento antes de depositar, a perda já é real.
    var desc=descontoDe(f);
    if(desc>0){
      a.descTotal+=desc; L.desconto+=desc;
      if(b.motivo==='umidade'){ a.descUmidade+=desc; L.descUmidade+=desc; }
      else if(b.motivo==='peso') a.descPeso+=desc;
      else a.descOutro+=desc;
    }

    // Mês do VENCIMENTO, o mesmo eixo do filtro.
    var mes=f.pagamento.slice(0,7);
    var M=a.porMes[mes]||(a.porMes[mes]={mes:mes, faturadoPago:0, recebido:0, desconto:0});

    if(st.k==='pago'){
      a.recebido+=p.valor; a.nPago++;
      L.recebido+=p.valor; L.nPago++; L.liquidoPago+=liq;
      // Só fechamento PAGO entra no faturado × recebido: comparar com o que
      // ainda não venceu mostraria como perda algo que é só dinheiro no caminho.
      M.faturadoPago+=f._valor; M.recebido+=p.valor; M.desconto+=desc;
      var prazoPrev=FECH.diasEntre(f.fimFechamento,f.pagamento);
      var prazoReal=FECH.diasEntre(f.fimFechamento,p.data);
      L.somaPrazoPrev+=prazoPrev; L.somaPrazoReal+=prazoReal; L.somaAtraso+=(prazoReal-prazoPrev);
      a.somaPrazoPrev+=prazoPrev; a.somaPrazoReal+=prazoReal; a.somaAtraso+=(prazoReal-prazoPrev); a.nPrazo++;
    } else if(st.k==='parcial'){
      // O que entrou é recebido de verdade e conta no KPI; só o que falta segue
      // em cobrança. Fora do prazo médio e do faturado × recebido de propósito:
      // a conta ainda não fechou, e medir prazo de quem não quitou daria um
      // número otimista. A identidade do rodapé continua fechando, porque
      // previsto = desconto + recebido + falta.
      var falta=faltaDe(f);
      a.recebido+=p.valor; L.recebido+=p.valor;
      a.nParcial++; L.nParcial++; a.faltaParcial+=falta;
      if(f.pagamento<hoje){ a.atrasado+=falta; a.nAtrasado++; L.atrasado+=falta; }
      else { a.aReceber+=falta; a.nAReceber++; L.aReceber+=falta; }
    } else if(st.k==='atrasado'){
      // Atrasado e a receber usam o LÍQUIDO: se o cliente já avisou que vai
      // descontar, cobrar o valor cheio é se enganar.
      a.atrasado+=liq; a.nAtrasado++; L.atrasado+=liq;
    } else {
      a.aReceber+=liq; a.nAReceber++; L.aReceber+=liq;
    }
  });
  return a;
}

/* ============================================================
   RENDER
   ============================================================ */
var _ultima=null;

function el(id){ return document.getElementById(id); }
function kpi(l,v,s,c){
  return '<div class="kpi-card '+(c||'')+'"><div class="kpi-label">'+l+'</div>'+
         '<div class="kpi-value">'+v+'</div><div class="kpi-sub">'+s+'</div></div>';
}

function montarFiltros(){
  var sel=el('fcLocal'); if(!sel) return;
  var atual=sel.value;
  var h='<option value="">Todos os locais</option>';
  locais().forEach(function(l){ h+='<option value="'+esc(l)+'">'+esc(l)+'</option>'; });
  sel.innerHTML=h;
  if(atual) sel.value=atual;
  // Período padrão: o ano corrente, que é onde o dinheiro do ano está.
  var hoje=hojeISO(), ano=hoje.slice(0,4);
  if(el('fcDe') && !el('fcDe').value) el('fcDe').value=ano+'-01-01';
  if(el('fcAte') && !el('fcAte').value) el('fcAte').value=ano+'-12-31';
}

function render(){
  if(!el('fcTabela')) return;
  var hoje=hojeISO();
  var loc=el('fcLocal').value;
  var de=el('fcDe').value||hoje.slice(0,4)+'-01-01';
  var ate=el('fcAte').value||hoje.slice(0,4)+'-12-31';
  var fStatus=el('fcStatus').value;
  var alvo=loc?[loc]:locais();

  _baixas=baixas();
  indexarCadastro();

  var rs=regras(), ps=precos();
  el('fcSemRegra').style.display=rs.length?'none':'';
  if(!rs.length){
    el('fcKpis').innerHTML=''; el('fcTabela').innerHTML=''; el('fcPagador').innerHTML='';
    el('fcAviso').innerHTML=''; el('fcBadge').textContent='';
    renderRegras();
    _ultima=null;
    return;
  }

  // O intervalo recorta a DATA DE VENCIMENTO. Gera de antes para não perder o
  // que fechou no mês passado e vence dentro do período.
  var desde=FECH.addDias(de, -maxAtrasoRegras());
  // Gera ALÉM do fim do intervalo de propósito. Entrega de dezembro com 19 dias
  // de prazo vence em janeiro: sem isso ela some da tela sem dizer por quê, e
  // parece que o sistema parou de gerar fechamento. O excedente não entra na
  // lista — vira o aviso de fora do intervalo, logo abaixo.
  var alem=FECH.addDias(ate, maxAtrasoRegras());
  var bruta=FECH.gerar(rs, ps, alvo, desde, alem)
               .filter(function(f){ return f.regraCiclo!=='diario' || entregas(f).viagens>0; });
  var lista=bruta
               .filter(function(f){ return f.pagamento>=de && f.pagamento<=ate; })
               // No ciclo "a cada entrega" o dia sem viagem não é um fechamento vazio:
               // ele não é fechamento nenhum. O motor gera dia a dia porque não
               // conhece o Cadastro, e é aqui que o dia sem entrega cai fora. Nos
               // outros ciclos a janela existe mesmo vazia, e continua aparecendo.
               ;
  // Só conta como "escondido" o que já tem entrega lançada: janela futura vazia
  // não é novidade nenhuma e não deve virar aviso.
  var foraDoFim=bruta.filter(function(f){
    return f.pagamento>ate && entregas(f).viagens>0;
  });
  // statusDe() não depende de nada que apurar() calcula, então dá para recortar
  // aqui e deixar KPIs, tabelas e gráficos todos sobre a mesma fatia.
  if(fStatus) lista=lista.filter(function(f){ return statusDe(f,hoje).k===fStatus; });

  var a=apurar(lista, hoje);
  explicarFiltro(lista, de, ate, fStatus, foraDoFim);

  // ---- KPIs (os cinco pedidos) ----
  var pmrPrev=a.nPrazo?a.somaPrazoPrev/a.nPrazo:0, pmrReal=a.nPrazo?a.somaPrazoReal/a.nPrazo:0;
  var atrasoMedio=a.nPrazo?a.somaAtraso/a.nPrazo:0;
  var h='';
  h+=kpi('Valor recebido', brl(a.recebido),
         a.nPago+' fechamento'+(a.nPago===1?'':'s')+' pago'+(a.nPago===1?'':'s')+
         (a.nParcial?' + '+a.nParcial+' parcial'+(a.nParcial===1?'':'is')+' ('+brl(a.faltaParcial)+' a completar)':''),'green');
  h+=kpi('Valor atrasado', brl(a.atrasado),
         a.nAtrasado+' fechamento'+(a.nAtrasado===1?'':'s')+' com vencimento passado','red');
  h+=kpi('Valor a receber', brl(a.aReceber),
         a.nAReceber+' fechamento'+(a.nAReceber===1?'':'s')+' ainda no prazo','');
  h+=kpi('Prazo médio de recebimento', a.nPrazo?Math.round(pmrReal)+' dias':'—',
         a.nPrazo?('prometido '+Math.round(pmrPrev)+' dias · '+(atrasoMedio>=0?'+':'')+atrasoMedio.toFixed(1)+' de atraso'):'nenhum pagamento registrado',
         atrasoMedio>2?'yellow':'');
  h+=kpi('Desconto de umidade', brl(a.descUmidade),
         a.descTotal>0.01?('de '+brl(a.descTotal)+' de desconto total'):'nenhum desconto lançado','yellow');
  el('fcKpis').innerHTML=h;

  desenharGraficos(a);
  renderPagador(a);
  renderTabela(lista, hoje);
  renderRegras();
  renderFeriados(de,ate);
  _ultima={lista:lista, apur:a, loc:loc, de:de, ate:ate, status:fStatus, hoje:hoje};
}

/* Diz em texto o que as datas recortaram: o intervalo é de vencimento, mas as
   entregas que o geraram são de outro período, e isso precisa estar na tela. */
function explicarFiltro(lista, de, ate, fStatus, foraDoFim){
  var e=el('fcAviso'); if(!e) return;
  var NOME={atrasado:'atrasado', vencer:'a vencer', pago:'pago', parcial:'parcial'};
  var sufStatus=fStatus?(' Mostrando <b>só o que está '+NOME[fStatus]+'</b>, e os números do topo seguem esse recorte.'):'';
  var h='';
  if(!lista.length){
    h='Nenhum fechamento'+(fStatus?' '+NOME[fStatus]:'')+' vence entre '+FECH.dataBR(de)+' e '+FECH.dataBR(ate)+'.';
  } else {
    var minI=lista[0].ini, maxF=lista[0].fim;
    lista.forEach(function(f){ if(f.ini<minI) minI=f.ini; if(f.fim>maxF) maxF=f.fim; });
    h='📅 O intervalo filtra a <b>data de vencimento</b>: '+FECH.dataBR(de)+' a '+FECH.dataBR(ate)+
      '. São entregas feitas entre '+FECH.dataBR(minI)+' e '+FECH.dataBR(maxF)+'.'+sufStatus;
  }
  e.innerHTML=h+avisoForaDoFim(foraDoFim, ate);
}

/* Entrega já feita cujo vencimento cai depois do fim do intervalo. Sem este
   aviso a pessoa vê a lista parar numa semana qualquer e conclui que o sistema
   deixou de gerar fechamento — quando na verdade o prazo jogou o vencimento
   para o ano seguinte. */
function avisoForaDoFim(fora, ate){
  if(!fora || !fora.length) return '';
  var maxPag=fora[0].pagamento, ult=fora[0].fim;
  fora.forEach(function(f){ if(f.pagamento>maxPag) maxPag=f.pagamento; if(f.fim>ult) ult=f.fim; });
  var n=fora.length;
  return '<div class="fc-aviso-fora">⚠️ <b>'+n+' fechamento'+(n===1?'':'s')+' com entrega já lançada</b> '+
    (n===1?'fica':'ficam')+' de fora deste intervalo: '+
    (n===1?'vence':'o último vai até '+FECH.dataBR(ult)+' e vence')+
    ' em '+FECH.dataBR(maxPag)+', depois de '+FECH.dataBR(ate)+'. '+
    '<span class="fc-act" style="text-decoration:underline" onclick="fcAmpliar(\''+maxPag+'\')">'+
    'Ampliar o intervalo até lá →</span></div>';
}
function ampliar(ateISO){
  var e=el('fcAte'); if(!e) return;
  e.value=ateISO;
  render();
}

function renderTabela(lista, hoje){
  var t='', admin=ehAdmin();
  lista.forEach(function(f,i){
    var st=f._st, id='fcd'+i, p=f._pago, di=diasInfo(f,hoje), un=unidadeDe(f.local);
    var desc=descontoDe(f), resid=residualDe(f), b=f._baixa;
    t+='<tr class="fc-row" onclick="fcToggleDet(\''+id+'\')">';
    t+='<td><span class="fc-seta" id="s'+id+'">▸</span></td>';
    t+='<td>'+esc(f.local)+'</td>';
    t+='<td>'+esc(f.rotulo)+(f.fim>hoje?' <span class="fc-mut" style="font-size:10.5px" title="A janela ainda não terminou: o volume pode aumentar">(aberta)</span>':'')+'</td>';
    t+='<td>'+FECH.dataBR(f.pagamento)+' <span class="fc-mut" style="font-size:10.5px">'+FECH.DIA_ABREV[FECH.diaSemana(f.pagamento)]+'</span>'+
       (f.ajustado?' <span title="'+esc(f.motivoAjuste)+'" style="color:var(--yellow)">⚠</span>':'')+'</td>';
    t+='<td class="fc-num">'+f._ex.viagens+'</td>';
    t+='<td class="fc-num">'+qtd(f._ex.quantidade)+' <span class="fc-mut" style="font-size:10px">'+un+'</span></td>';
    t+='<td class="fc-num">'+(f.preco!=null?brl(f.preco)
        :'<span class="fc-act" style="color:var(--yellow)" title="Clique para cadastrar o preço deste local" onclick="event.stopPropagation();fcAbrirPreco(\''+esc(f.local)+'\')">sem preço →</span>')+'</td>';
    t+='<td class="fc-num">'+(f._valor!=null?'<b>'+brl(f._valor)+'</b>':'<span class="fc-mut">—</span>')+'</td>';
    t+='<td class="fc-num">'+(desc>0
        ? '<span style="color:var(--yellow)" title="'+esc(MOTIVOS[b.motivo]||'')+'">-'+brl(desc)+'</span>'+
          (b.motivo?' <span class="fc-mut" style="font-size:10.5px">'+esc(MOTIVO_CURTO[b.motivo]||b.motivo)+'</span>':'')
        : '<span class="fc-mut">—</span>')+'</td>';
    t+='<td><span class="fc-st '+st.k+'"><span class="fc-dot"></span>'+st.t+'</span></td>';
    t+='<td class="fc-num" style="color:'+di.cor+'" title="'+esc(di.titulo)+'">'+di.txt+'</td>';
    t+='<td>'+(p?FECH.dataBR(p.data):'<span class="fc-mut">—</span>')+'</td>';
    t+='<td class="fc-num">'+(p
        ? brl(p.valor)+(resid!=null?' <span style="color:var(--yellow)" title="O cliente pagou '+brl(resid)+' a mais que o previsto menos o desconto. Confira.">⚠</span>':'')+
          (st.k==='parcial'?'<br><span style="color:var(--yellow);font-size:10.5px" title="Esta parte ainda não entrou e continua sendo cobrada">falta '+brl(faltaDe(f))+'</span>':'')
        : '<span class="fc-mut">—</span>')+'</td>';
    t+='<td>'+(admin?'<span class="fc-act" title="'+(p?'Ver ou alterar o recebimento':'Lançar desconto ou pagamento')+'" onclick="event.stopPropagation();fcAbrirPago(\''+esc(chaveF(f))+'\')">'+(p?'🧾':'✅')+'</span>':'')+'</td>';
    t+='</tr>';
    t+='<tr class="fc-det" id="'+id+'" style="display:none"><td></td><td colspan="13">'+detalhe(f,hoje)+'</td></tr>';
  });
  el('fcTabela').innerHTML=
    '<table class="fc-tbl"><thead><tr><th style="width:22px"></th><th>Local</th><th>Fechamento</th><th>Vencimento</th>'+
    '<th class="fc-num">Viagens</th><th class="fc-num">Quantidade</th><th class="fc-num">Preço</th>'+
    '<th class="fc-num">Valor previsto</th><th class="fc-num">Desconto</th><th>Status</th><th class="fc-num">Dias</th>'+
    '<th>Recebido em</th><th class="fc-num">Valor recebido</th><th style="width:34px"></th></tr></thead><tbody>'+
    (t||'<tr><td colspan="14" style="text-align:center;padding:26px;color:var(--text2)">Nenhum fechamento vence neste intervalo. Amplie as datas ou tire o filtro de status.</td></tr>')+
    '</tbody></table>';
  el('fcBadge').textContent=lista.length+' fechamento'+(lista.length===1?'':'s');
}

function detalhe(f,hoje){
  var d='';
  d+='<b>Janela de contagem:</b> '+FECH.dataBR(f.ini)+' a '+FECH.dataBR(f.fim)+
     ' ('+(FECH.diasEntre(f.ini,f.fim)+1)+' dias), fechando em '+FECH.dataBR(f.fimFechamento)+'.';
  if(f.fim!==f.fimFechamento) d+=' O dia seguinte ao fechamento entra nesta janela porque a regra manda anexar o dia solto.';
  if(f.fim>hoje) d+=' <span style="color:var(--yellow)">A janela ainda não terminou, então o volume pode aumentar até lá.</span>';
  d+='<br><b>Vencimento:</b> a regra dá '+FECH.dataBR(f.pagamentoCru)+' ('+FECH.DIA_NOME[FECH.diaSemana(f.pagamentoCru)]+')';
  d+=f.ajustado ? ' → adiado para '+FECH.dataBR(f.pagamento)+' porque '+f.motivoAjuste+'.' : ' e é dia útil, então fica nessa data.';
  d+='<br><b>Preço:</b> '+(f.preco!=null ? brl(f.preco)+' por '+unidadeDe(f.local)+' — vigente desde '+FECH.dataBR(f.precoVigenteDe)
      : '<span style="color:var(--yellow)">nenhum preço cadastrado até a data de fechamento. O valor fica em branco de propósito, nunca R$ 0.</span>');
  d+='<br><b>Regra aplicada:</b> a que vale desde '+FECH.dataBR(f.regraVigenteDe)+'.';
  var desc=descontoDe(f);
  if(desc>0 && f._valor!=null){
    d+='<br><b>Desconto lançado:</b> '+brl(f._valor)+' − '+brl(desc)+' = <b>'+brl(liquidoDe(f))+'</b> a receber'+
       ' ('+esc(MOTIVOS[f._baixa.motivo]||'motivo não informado')+', '+pct(desc/f._valor*100)+').';
  }
  if(f._pago){
    var resid=residualDe(f), di=diasInfo(f,hoje);
    d+='<br><b>Recebido:</b> '+FECH.dataBR(f._pago.data)+' — '+di.titulo+', '+brl(f._pago.valor);
    if(f._st.k==='parcial'){
      var fa=faltaDe(f), lq=liquidoDe(f);
      d+='<br><b>Pagamento parcial:</b> <span style="color:var(--yellow)">faltam '+brl(fa)+'</span> de '+brl(lq)+
         ' ('+pct(fa/lq*100)+' do líquido). Esse valor continua em <b>'+
         (f.pagamento<hoje?'atrasado':'a receber')+'</b>, e a data acima é a do último depósito.'+
         ' Quando o resto entrar, reabra e troque o valor recebido pelo total.';
    }
    if(resid!=null) d+='<br><b>Pagou a mais:</b> <span style="color:var(--yellow)">+'+brl(resid)+
       '</span> — entrou mais do que o previsto menos o desconto lançado.';
  } else if(desc>0){
    d+='<br><span class="fc-mut">Desconto lançado, pagamento ainda não. O fechamento segue '+
       (f.pagamento<hoje?'atrasado':'a vencer')+' pelo valor já abatido.</span>';
  }
  if(f._baixa && f._baixa.obs) d+='<br><b>Observação:</b> '+esc(f._baixa.obs);
  d+='<br><br>'+listaEntregas(f);
  return d;
}

/* As entregas que formaram o fechamento, para bater contra o que o cliente
   mandou. É o detalhe que o protótipo só prometia. */
function listaEntregas(f){
  var linhas=[];
  (DB.cadastro||[]).forEach(function(r){
    if(r['LOCAL DESCARGA']!==f.local) return;
    var d=String(r.DATA||'').slice(0,10);
    if(d<f.ini || d>f.fim) return;
    linhas.push(r);
  });
  if(!linhas.length) return '<span class="fc-mut">Nenhuma entrega lançada nesta janela.</span>';
  linhas.sort(function(a,b){ return String(a.DATA).localeCompare(String(b.DATA)); });
  var h='<div class="fc-mut" style="margin-bottom:5px">Entregas deste fechamento ('+linhas.length+'):</div>';
  h+='<table class="fc-sub"><thead><tr><th>Data</th><th>Placa</th><th>Motorista</th><th>Nota</th><th class="fc-num">Quantidade</th></tr></thead><tbody>';
  linhas.forEach(function(r){
    h+='<tr><td>'+FECH.dataBR(String(r.DATA).slice(0,10))+'</td><td>'+esc(r.PLACA||'—')+'</td>'+
       '<td>'+esc(r.MOTORISTA||'—')+'</td><td>'+esc(r.NOTA||'—')+'</td>'+
       '<td class="fc-num">'+qtd(num(r.QUANTIDADE)||0)+'</td></tr>';
  });
  h+='</tbody></table>';
  return h;
}

function renderPagador(a){
  var ls=Object.keys(a.porLocal).map(function(k){ return a.porLocal[k]; })
          .filter(function(L){ return L.nPago>0; })
          .sort(function(x,y){ return (y.somaAtraso/y.nPago)-(x.somaAtraso/x.nPago); });
  var h='';
  ls.forEach(function(L){
    var prev=L.somaPrazoPrev/L.nPago, real=L.somaPrazoReal/L.nPago, atr=L.somaAtraso/L.nPago;
    // Compara o recebido com o LÍQUIDO ESPERADO dos mesmos fechamentos (previsto
    // menos desconto lançado). Comparar com L.faturado, que inclui o que ainda nem
    // venceu, daria uma diferença enorme e falsa.
    var dif=L.recebido-L.liquidoPago;
    h+='<tr>';
    h+='<td>'+esc(L.local)+'</td>';
    h+='<td class="fc-num">'+L.nPago+'</td>';
    h+='<td class="fc-num fc-mut">'+Math.round(prev)+' dias</td>';
    h+='<td class="fc-num">'+Math.round(real)+' dias</td>';
    h+='<td class="fc-num" style="color:'+(atr>2?'var(--red)':(atr>0.5?'var(--yellow)':'var(--green)'))+'">'+
       (atr>0?'+':'')+atr.toFixed(1)+' dias</td>';
    h+='<td class="fc-num">'+brl(L.liquidoPago)+'</td>';
    h+='<td class="fc-num">'+brl(L.recebido)+'</td>';
    h+='<td class="fc-num" style="color:'+(dif<-0.01?'var(--yellow)':'var(--text2)')+'">'+
       ((dif>0?'+':'')+brl(dif)+(L.liquidoPago?' · '+pct(dif/L.liquidoPago*100):''))+'</td>';
    h+='<td class="fc-num">'+(L.descUmidade>0.01?'<span style="color:var(--yellow)">'+brl(L.descUmidade)+'</span>':'<span class="fc-mut">—</span>')+'</td>';
    h+='</tr>';
  });
  el('fcPagador').innerHTML=
    '<table class="fc-tbl"><thead><tr><th>Local</th><th class="fc-num">Pagos</th><th class="fc-num">Prazo prometido</th>'+
    '<th class="fc-num">Prazo real</th><th class="fc-num">Atraso médio</th><th class="fc-num">Líquido esperado</th>'+
    '<th class="fc-num">Recebido</th><th class="fc-num">Diferença</th><th class="fc-num">Desc. umidade</th></tr></thead><tbody>'+
    (h||'<tr><td colspan="9" style="text-align:center;padding:22px;color:var(--text2)">Nenhum pagamento registrado no período. Clique no ✅ de um fechamento para dar baixa.</td></tr>')+
    '</tbody></table>';
}

function renderFeriados(de,ate){
  if(!el('fcFeriados')) return;
  var a1=+de.slice(0,4), a2=+ate.slice(0,4), h='', anos=[];
  for(var y=a1;y<=a2 && y<a1+3;y++){ anos.push(y); FECH.feriados(y).forEach(function(f){
    h+='<div>'+FECH.dataBR(f.data)+' <span class="fc-mut">'+FECH.DIA_ABREV[FECH.diaSemana(f.data)]+'</span> — '+esc(f.nome)+
       (f.banco?' <span class="fc-mut" style="font-size:10.5px">(banco fechado)</span>':'')+'</div>';
  }); }
  el('fcAnoFer').textContent=anos.join(', ');
  el('fcFeriados').innerHTML=h;
}

/* ============================================================
   GRÁFICOS (Chart.js 4, o mesmo que o sistema já carrega)
   Cor por PAPEL e não por ordem de série: azul = faturado, verde = recebido.
   Verde e vermelho nunca no mesmo empilhamento (par indistinguível em
   deuteranopia, medido com o validador de paleta).
   ============================================================ */
var _charts={};
function cssVar(n){ return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); }
function corSuperficie(){ return cssVar('--surface')||'#161b22'; }
function legenda(){
  return {display:true, position:'bottom', align:'start',
    labels:{color:cssVar('--text2'), usePointStyle:true, pointStyle:'circle', boxWidth:7, padding:14, font:{size:11}}};
}
/* A cor de um local é dele, não da posição que ele ocupa no gráfico: vem da
   ordem alfabética dos locais cadastrados e não muda quando o filtro muda a
   ordem ou tira alguém da tela. Do 7º local em diante a fatia é cinza e entra
   em "Outros" — nunca uma cor nova gerada na hora. */
var SLOTS=['#257de0','#f47230','#00b894','#f2a600','#ee7fac','#008a17'];
var CINZA='#8b949e';
function slotDoLocal(l){ var i=locais().indexOf(l); return (i>=0 && i<SLOTS.length)?i:-1; }
function corDoLocal(l){ var i=slotDoLocal(l); return i<0?CINZA:SLOTS[i]; }
// Rótulo dentro da fatia: branco, menos no amarelo e no cinza, onde o branco some.
function inkNaFatia(l){ var i=slotDoLocal(l); return (i===3 || i<0)?'#0b0b0b':'#ffffff'; }
function destruir(id){ if(_charts[id]){ _charts[id].destroy(); delete _charts[id]; } }
function vazio(boxId,msg){ el(boxId).innerHTML='<div class="fc-chart-vazio">'+msg+'</div>'; }
function tela(boxId,canvasId){
  var box=el(boxId);
  if(!document.getElementById(canvasId)) box.innerHTML='<canvas id="'+canvasId+'"></canvas>';
  return document.getElementById(canvasId).getContext('2d');
}

function desenharGraficos(a){
  if(typeof Chart==='undefined') return;
  graficoConcentracao(a);
  graficoFaturadoRecebido(a);
}

function graficoConcentracao(a){
  var ls=Object.keys(a.porLocal).map(function(k){ return a.porLocal[k]; })
          .filter(function(L){ return L.faturado>0; })
          .sort(function(x,y){ return y.faturado-x.faturado; });
  destruir('fcCharConc');
  if(ls.length<2){ vazio('fcBoxConc','O comparativo precisa de mais de um local com valor no período.'); el('fcBadgeConc').textContent=''; return; }
  var vis=ls.filter(function(L){ return slotDoLocal(L.local)>=0; });
  var resto=ls.filter(function(L){ return slotDoLocal(L.local)<0; });
  var labels=vis.map(function(L){ return L.local; }), vals=vis.map(function(L){ return L.faturado; });
  var cores=vis.map(function(L){ return corDoLocal(L.local); });
  var inks=vis.map(function(L){ return inkNaFatia(L.local); });
  if(resto.length){
    labels.push('Outros ('+resto.length+')');
    vals.push(resto.reduce(function(s,L){ return s+L.faturado; },0));
    cores.push(CINZA); inks.push('#0b0b0b');
  }
  var total=vals.reduce(function(s,v){ return s+v; },0);
  _charts.fcCharConc=new Chart(tela('fcBoxConc','fcCanvasConc'),{
    type:'doughnut',
    data:{labels:labels, datasets:[{data:vals, backgroundColor:cores, borderColor:corSuperficie(), borderWidth:2}]},
    options:{maintainAspectRatio:false, responsive:true, cutout:'58%',
      plugins:{legend:legenda(),
        datalabels:{color:function(c){ return inks[c.dataIndex]; }, font:{size:11,weight:'600'},
          formatter:function(v){ var p=v/total*100; return p>=7?p.toFixed(0)+'%':''; }},
        tooltip:{callbacks:{label:function(c){ return c.label+': '+brl(c.parsed)+' ('+pct(c.parsed/total*100)+')'; }}}}}
  });
  el('fcBadgeConc').textContent='maior: '+pct(ls[0].faturado/total*100)+' em '+ls[0].local;
}

/* Faturado × Recebido: barras agrupadas, azul e verde (par que passa em todos
   os testes de daltonismo). SÓ fechamentos pagos — a diferença entre as barras
   é o desconto, e nada mais. Sem segundo eixo: a perda vai no selo e no hover. */
function graficoFaturadoRecebido(a){
  destruir('fcCharEvol');
  var meses=Object.keys(a.porMes).sort().filter(function(m){ return a.porMes[m].faturadoPago>0; });
  if(!meses.length){ vazio('fcBoxEvol','Nenhum fechamento pago no período. Dê baixa no ✅ da tabela para comparar faturado com recebido.'); el('fcBadgeEvol').textContent=''; return; }
  var sup=corSuperficie();
  _charts.fcCharEvol=new Chart(tela('fcBoxEvol','fcCanvasEvol'),{
    type:'bar',
    data:{labels:meses.map(mesRotulo), datasets:[
      {label:'Faturado', data:meses.map(function(m){ return a.porMes[m].faturadoPago; }),
       backgroundColor:'#257de0', borderColor:sup, borderWidth:2, borderRadius:4, borderSkipped:false, maxBarThickness:22},
      {label:'Recebido', data:meses.map(function(m){ return a.porMes[m].recebido; }),
       backgroundColor:'#0aac23', borderColor:sup, borderWidth:2, borderRadius:4, borderSkipped:false, maxBarThickness:22}
    ]},
    options:{maintainAspectRatio:false, responsive:true,
      scales:{
        x:{grid:{display:false}, ticks:{color:cssVar('--text2'), font:{size:10.5}}},
        y:{grid:{color:cssVar('--border')}, border:{display:false},
           ticks:{color:cssVar('--text2'), font:{size:10.5}, callback:function(v){ return brlCurto(v); }}}},
      plugins:{legend:legenda(), datalabels:{display:false},
        tooltip:{callbacks:{
          label:function(c){ return c.dataset.label+': '+brl(c.parsed.y); },
          footer:function(items){
            var m=meses[items[0].dataIndex], d=a.porMes[m].desconto;
            return d>0.01?('desconto no mês: '+brl(d)+' ('+pct(d/a.porMes[m].faturadoPago*100)+')'):'sem desconto no mês';
          }}}}}
  });
  el('fcBadgeEvol').textContent=a.descTotal>0.01
    ? brl(a.descTotal)+' de desconto ('+pct(a.descTotal/(a.recebido+a.descTotal)*100)+')'
    : 'nenhum desconto no período';
}

/* ============================================================
   CARDS DE REGRA E PREÇO
   ============================================================ */
function renderRegras(){
  var h='', admin=ehAdmin(), rs=regras(), ps=precos();
  locais().forEach(function(l){
    var vs=FECH.versoesDoLocal(rs,l);
    var pl=FECH.versoesDoLocal(ps,l);
    h+='<div class="fc-regra-card">';
    if(admin){
      h+='<div class="fc-regra-acoes">'+
         '<span class="fc-act" title="Editar regra" onclick="fcAbrirRegra(\''+esc(l)+'\')">✏️</span>'+
         '<span class="fc-act" title="Preços" onclick="fcAbrirPreco(\''+esc(l)+'\')">💲</span>'+
         '<span class="fc-act" title="Excluir regra deste local" onclick="fcExcluirLocal(\''+esc(l)+'\')">🗑️</span></div>';
    }
    h+='<div class="fc-regra-nome">'+esc(l)+' <span class="fc-badge" style="font-size:10px">'+unidadeDe(l)+'</span></div>';
    if(!vs.length){
      h+='<div class="fc-regra-desc" style="color:var(--yellow)">Sem regra de fechamento — as entregas deste local não entram em nenhum fechamento.</div>';
    } else {
      vs.forEach(function(r){
        // Com mais de uma versão cada uma precisa do seu próprio lápis: o do
        // cabeçalho abre sempre a mais recente, e aí não haveria como corrigir a
        // antiga de quem trocou de modelo no meio do ano.
        var acoes = (admin && vs.length>1)
          ? '<span class="fc-act" title="Editar esta vers\u00e3o" onclick="fcAbrirRegra(\''+esc(l)+'\',\''+r.vigenteDe+'\')">\u270f\ufe0f</span>'+
            '<span class="fc-act" title="Excluir s\u00f3 esta vers\u00e3o" onclick="fcExcluirVersao(\''+esc(l)+'\',\''+r.vigenteDe+'\')">\ud83d\uddd1\ufe0f</span>'
          : '';
        h+='<div class="fc-regra-desc">'+(vs.length>1?'<b>Desde '+FECH.dataBR(r.vigenteDe)+':</b> ':'')+esc(FECH.descreverRegra(r))+
           (vs.length===1?'<br><span style="font-size:11px">Vale desde '+FECH.dataBR(r.vigenteDe)+'.</span>':'')+
           (acoes?'<span class="fc-versao-acoes">'+acoes+'</span>':'')+'</div>';
      });
    }
    h+='<div class="fc-mini-lbl">Preço por '+unidadeDe(l)+'</div>';
    if(!pl.length) h+='<div class="fc-regra-desc" style="color:var(--yellow);margin:0 0 8px">Nenhum preço cadastrado — os fechamentos deste local ficam sem valor previsto.</div>';
    else pl.forEach(function(p){
      h+='<div class="fc-preco-linha"><span class="fc-mut">desde '+FECH.dataBR(p.vigenteDe)+'</span><b>'+brl(p.preco)+'</b></div>';
    });
    if(admin){
      h+='<button class="btn btn-secondary btn-sm" style="margin-top:8px" onclick="fcAbrirPreco(\''+esc(l)+'\')">'+
         (pl.length?'💲 Preços e reajustes':'➕ Cadastrar preço por '+unidadeDe(l))+'</button>';
    }
    h+='</div>';
  });
  el('fcRegraCards').innerHTML=h||'<div class="fc-mut" style="padding:18px">Nenhum local com regra cadastrada.</div>';
}

/* ============================================================
   MODAL DE REGRA
   ============================================================ */
var _editLocal=null, _editId=null, _cortes=[];

// vig opcional: abre essa versão da regra. Sem ele, abre a mais recente.
function abrirRegra(local, vig){
  if(!ehAdmin()){ showToast('Apenas ADMIN pode cadastrar regra',true); return; }
  _editLocal=local||null;
  var vs=local?FECH.versoesDoLocal(regras(),local):[];
  var r=null;
  if(vig) r=vs.filter(function(x){ return x.vigenteDe===vig; })[0]||null;
  if(!r) r=vs.length?vs[vs.length-1]:null;
  _editId=r?r._id:null;
  el('fcRegraTitulo').textContent=local?('Regra de '+local):'Nova regra de local';
  montarSelectLocal(local);
  el('fcrVig').value=r?r.vigenteDe:(hojeISO().slice(0,4)+'-01-01');
  var ciclo=r?r.ciclo:'mensal_dias';
  document.querySelectorAll('[name=fcrciclo]').forEach(function(e){ e.checked=(e.value===ciclo); });
  el('fcrDiaIni').value=String(r&&r.diaInicio!=null?r.diaInicio:1);
  el('fcrDur').value=String(r&&r.diasDuracao?r.diasDuracao:7);
  el('fcrAnexa').checked=!r||r.anexaDiasSoltos!==false;
  var pt=(r&&r.pagTipo)||'dias_apos_fim';
  document.querySelectorAll('[name=fcrpag]').forEach(function(e){ e.checked=(e.value===pt); });
  el('fcrPagDias').value=(pt==='dias_apos_fim'&&r)?r.pagValor:2;
  el('fcrPagSemana').value=String((pt==='proximo_dia_semana'&&r)?r.pagValor:4);
  _cortes=(r&&r.cortes)?JSON.parse(JSON.stringify(r.cortes)):[{diaIni:1,diaFim:10,pagDia:20,pagMes:0}];
  // O preço entra aqui porque é onde a pessoa procura: ela acabou de dizer como
  // o cliente fecha e quer dizer quanto ele paga. Reajuste depois vai no botão
  // Preços do card, que guarda o histórico.
  var pv=(local&&r)?FECH.versoesDoLocal(precos(),local).filter(function(x){ return x.vigenteDe===r.vigenteDe; })[0]:null;
  mascarar('fcrPreco',4,previaRegra);   // antes de preencher: o clone não leva o .value
  el('fcrPreco').value=pv?paraCampo(pv.preco):'';
  trocaUnidade(); trocaCiclo(); trocaPag(); renderCortes(); previaRegra();
  el('fcRegraOverlay').classList.add('show');
}
function montarSelectLocal(atual){
  var sel=el('fcrLocal');
  var lista=(BASE.localDescarga||[]).slice().sort(function(a,b){ return String(a).localeCompare(String(b),'pt-BR'); });
  if(atual && lista.indexOf(atual)<0) lista=lista.concat([atual]);
  var h='<option value="">— escolha —</option>';
  lista.forEach(function(l){ h+='<option value="'+esc(l)+'"'+(l===atual?' selected':'')+'>'+esc(l)+'</option>'; });
  sel.innerHTML=h;
  sel.disabled=!!atual;   // trocar o local de uma regra existente viraria órfão de preço e baixa
}
function fecharRegra(){ el('fcRegraOverlay').classList.remove('show'); _editLocal=null; _editId=null; }
function cicloSel(){ var e=document.querySelector('[name=fcrciclo]:checked'); return e?e.value:'mensal_dias'; }
function pagSel(){ var e=document.querySelector('[name=fcrpag]:checked'); return e?e.value:'dias_apos_fim'; }
function trocaCiclo(){
  var c=cicloSel(), diario=(c==='diario');
  el('fcrBlocoMensal').style.display=(c==='mensal_dias')?'':'none';
  el('fcrBlocoSemanal').style.display=(c==='semanal')?'':'none';
  // O vencimento é do semanal E do diário; só o mensal tem o dele dentro do corte.
  el('fcrBlocoPag').style.display=(c==='mensal_dias')?'none':'';
  // No ciclo diário não existe "período de fechamento", então some um passo e o
  // prazo conta a partir da ENTREGA, que é como o cliente fala.
  el('fcrPagLbl').textContent=diario?'2º — o vencimento':'3º — o vencimento';
  el('fcrPrecoNum').textContent=diario?'3º':'4º';
  el('fcrPagTxtDias').textContent=diario?'tantos dias depois da entrega':'tantos dias depois do fechamento';
  el('fcrPagTxtSem').textContent=diario?'no próximo dia da semana após a entrega':'no próximo dia da semana';
  previaRegra();
}
function trocaPag(){
  var s=pagSel()==='proximo_dia_semana';
  el('fcrPagSemanaBox').style.display=s?'':'none';
  el('fcrPagDiasBox').style.display=s?'none':'';
  previaRegra();
}
/* O rótulo do preço acompanha a unidade do local. Sem isso o campo diz só
   "preço" e a pessoa não sabe por qual medida. */
function trocaUnidade(){
  var local=el('fcrLocal').value;
  var u=local?unidadeDe(local):'TON';
  el('fcrLblUni').textContent=u;
  var pl=local?FECH.versoesDoLocal(precos(),local):[];
  var e=el('fcrPrecoAjuda');
  if(!pl.length){
    e.innerHTML='Quanto este cliente paga por '+u+'. Sem preço, o fechamento aparece na tabela com "sem preço" e sem valor previsto.';
  } else {
    e.innerHTML='Já cadastrado: '+pl.map(function(p){ return brl(p.preco)+' desde '+FECH.dataBR(p.vigenteDe); }).join(' · ')+
      '. Para um reajuste, use <b>💲 Preços</b> no card do local — lá o histórico fica guardado.';
  }
  previaRegra();
}

/* Monta a regra a partir do formulário e devolve {r, erro}. Sem diálogo nenhum:
   a prévia chama isto a cada tecla, e salvarRegra reaproveita a mesma validação,
   para a prévia nunca mostrar uma coisa e o salvar aceitar outra. */
function regraDoForm(){
  var local=el('fcrLocal').value;
  var vig=el('fcrVig').value;
  var r={local:local, vigenteDe:vig, ciclo:cicloSel()};
  if(r.ciclo==='mensal_dias'){
    r.cortes=_cortes.slice().sort(function(a,b){ return Number(a.diaIni)-Number(b.diaIni); });
    for(var i=0;i<r.cortes.length;i++){
      var c=r.cortes[i], ant=r.cortes[i-1];
      if(!(Number(c.diaIni)>=1)) return {r:r, erro:'Tem corte sem o dia de início.'};
      if(c.diaFim!=null && Number(c.diaFim)<Number(c.diaIni))
        return {r:r, erro:'No corte que começa no dia '+c.diaIni+', o dia final é menor que o inicial.'};
      if(i && ant.diaFim==null) return {r:r, erro:'Só o último corte pode terminar no "fim do mês".'};
      if(i && ant.diaFim!=null && Number(c.diaIni)<=Number(ant.diaFim))
        return {r:r, erro:'Os cortes se sobrepõem: o dia '+c.diaIni+' já está dentro do corte anterior.'};
    }
  } else {
    // Diário não tem período: a janela é o dia da entrega. Só o vencimento é lido.
    if(r.ciclo!=='diario'){
      r.diaInicio=Number(el('fcrDiaIni').value);
      r.diasDuracao=Number(el('fcrDur').value);
      r.anexaDiasSoltos=el('fcrAnexa').checked;
    }
    r.pagTipo=pagSel();
    r.pagValor=(r.pagTipo==='proximo_dia_semana')?Number(el('fcrPagSemana').value):Number(el('fcrPagDias').value);
    if(!(r.pagValor>=0)) return {r:r, erro:'Informe em quantos dias o cliente paga depois d'+(r.ciclo==='diario'?'a entrega':'o fechamento')+'.'};
  }
  if(!local) return {r:r, erro:'Escolha o local de descarga.'};
  if(!vig) return {r:r, erro:'Informe a partir de que data a regra vale.'};
  return {r:r, erro:''};
}

/* Dia do mês que não entra em corte nenhum é entrega que some do fechamento. O
   caso mais fácil de cair nele é fixar 30 na última linha: em março o dia 31
   fica órfão. Por isso a última linha deve terminar em "fim do mês". */
function buracosDosCortes(cortes){
  var avisos=[];
  if(!cortes || !cortes.length) return avisos;
  if(Number(cortes[0].diaIni)>1) avisos.push('Os dias 1 a '+(Number(cortes[0].diaIni)-1)+' do mês não entram em nenhum fechamento.');
  for(var i=1;i<cortes.length;i++){
    var fimAnt=cortes[i-1].diaFim, ini=Number(cortes[i].diaIni);
    if(fimAnt!=null && ini>Number(fimAnt)+1) avisos.push('Os dias '+(Number(fimAnt)+1)+' a '+(ini-1)+' do mês não entram em nenhum fechamento.');
  }
  var ultimo=cortes[cortes.length-1];
  if(ultimo.diaFim!=null && Number(ultimo.diaFim)<31){
    avisos.push('A última linha para no dia '+ultimo.diaFim+'. Em mês com mais dias que isso, o que vier depois fica de fora. '+
                'Escolha "fim do mês (28, 30 ou 31)" em "até o dia".');
  }
  return avisos;
}

/* A prévia é a explicação: em vez de descrever os campos, mostra os próximos
   fechamentos com data de início, fim e vencimento, do jeito que vão aparecer
   na tabela. */
/* A data de vigência é o que separa uma versão da regra da seguinte, e isso não
   é óbvio olhando um campo de data: quando o local já tem regra, a dica diz se
   este salvar vai CORRIGIR a versão atual ou CRIAR outra. É a dúvida real de
   quem mudou de modelo no meio do ano (mês inteiro até agosto, decêndio depois). */
function dicaVigencia(){
  var e=el('fcrVigDica'); if(!e) return;
  var local=el('fcrLocal').value, vig=el('fcrVig').value;
  var vs=local?FECH.versoesDoLocal(regras(),local):[];
  if(!local){ e.innerHTML='Nenhum fechamento nasce antes desta data.'; return; }
  if(!vs.length){
    e.innerHTML='Nenhum fechamento nasce antes desta data. Coloque o dia em que este cliente passou a receber.';
    return;
  }
  var mesma=vs.filter(function(x){ return x.vigenteDe===vig; });
  var datas=vs.map(function(x){ return FECH.dataBR(x.vigenteDe); }).join(' · ');
  if(mesma.length){
    e.innerHTML='✏️ Vai <b>corrigir</b> a regra que já vale desde '+FECH.dataBR(vig)+
      '. Para guardar a antiga e começar um modelo novo, mude esta data.'+
      (vs.length>1?' <span class="fc-mut">Versões deste local: '+datas+'.</span>':'');
  } else {
    var ant=vs.filter(function(x){ return x.vigenteDe<vig; }).pop();
    e.innerHTML='➕ Vai criar uma <b>versão nova</b>'+(ant?', e a de '+FECH.dataBR(ant.vigenteDe)+' continua valendo até a véspera':'')+
      '. <span class="fc-mut">Versões deste local: '+datas+'.</span>';
  }
}

function previaRegra(){
  dicaVigencia();
  var e=el('fcrPrevia'); if(!e) return;
  var f=regraDoForm();
  if(f.erro){ e.innerHTML='<div class="fc-previa-tit">Como vai ficar</div><div class="fc-previa-erro">⚠️ '+esc(f.erro)+'</div>'; return; }
  var r=f.r;
  var js=FECH.gerarLocal([r], [], r.local, r.vigenteDe, FECH.addDias(r.vigenteDe,100));
  var h='<div class="fc-previa-tit">Como vai ficar</div><div class="fc-previa-frase">'+esc(FECH.descreverRegra(r))+'</div>';
  if(!js.length){
    h+='<div class="fc-previa-erro">Com esses dados não nasce nenhum fechamento. Confira os cortes.</div>';
  } else {
    var diario=(r.ciclo==='diario');
    h+='<table class="fc-previa-tbl"><thead><tr><th>'+(diario?'Entrega em':'Fechamento')+'</th><th>Vence em</th></tr></thead><tbody>';
    js.slice(0,4).forEach(function(j){
      h+='<tr><td>'+(diario?FECH.dataBR(j.ini):(FECH.dataBR(j.ini)+' a '+FECH.dataBR(j.fim)))+'</td>'+
         '<td>'+FECH.dataBR(j.pagamento)+' <span class="fc-mut">'+FECH.DIA_NOME[FECH.diaSemana(j.pagamento)].replace('-feira','')+'</span>'+
         (j.ajustado?' <span style="color:var(--yellow);font-size:10.5px">adiado — '+esc(j.motivoAjuste)+'</span>':'')+'</td></tr>';
    });
    h+='</tbody></table>';
    if(js[0].ini<r.vigenteDe){
      h+='<div class="fc-previa-nota">O primeiro fechamento começa em '+FECH.dataBR(js[0].ini)+
         ', antes da data de vigência, porque o período já estava correndo nessa data.</div>';
    }
    if(r.ciclo==='mensal_dias'){
      buracosDosCortes(r.cortes).forEach(function(m){ h+='<div class="fc-previa-erro">⚠️ '+esc(m)+'</div>'; });
    }
    if(diario){
      h+='<div class="fc-previa-nota">São os quatro primeiros dias, só de exemplo. Na tabela aparece '+
         '<b>uma linha por dia em que houve entrega</b> — dia sem viagem não vira fechamento.</div>';
    }
    var pvF=num(el('fcrPreco').value);
    var uF=r.local?unidadeDe(r.local):'TON';
    if(pvF>0){
      h+='<div class="fc-previa-nota">A '+brl(pvF)+' por '+uF+', cada fechamento vale essa tarifa vezes a quantidade entregue na janela.</div>';
    } else if(r.local && !FECH.versoesDoLocal(precos(),r.local).length){
      h+='<div class="fc-previa-erro">Falta o preço por '+uF+' (passo 4). Sem ele estes fechamentos nascem sem valor previsto.</div>';
    }
  }
  e.innerHTML=h;
}

function renderCortes(){
  var h='';
  _cortes.forEach(function(c,i){
    h+='<div class="fc-corte-row">'+
      '<div class="fc-campo"><label>do dia</label><input type="number" min="1" max="31" value="'+c.diaIni+'" onchange="fcSetCorte('+i+',\'diaIni\',this.value)"></div>'+
      '<div class="fc-campo"><label>até o dia</label><select onchange="fcSetCorte('+i+',\'diaFim\',this.value)">'+optDias(c.diaFim)+'</select></div>'+
      '<div class="fc-campo"><label>paga dia</label><input type="number" min="1" max="31" value="'+c.pagDia+'" onchange="fcSetCorte('+i+',\'pagDia\',this.value)"></div>'+
      '<div class="fc-campo"><label>no mês</label><select onchange="fcSetCorte('+i+',\'pagMes\',this.value)">'+
        '<option value="0"'+(Number(c.pagMes)?'':' selected')+'>mesmo mês</option>'+
        '<option value="1"'+(Number(c.pagMes)?' selected':'')+'>mês seguinte</option></select></div>'+
      '<div class="fc-campo">'+(_cortes.length>1?'<span class="fc-act" title="Remover" onclick="fcDelCorte('+i+')">🗑️</span>':'')+'</div>'+
    '</div>';
  });
  el('fcrCortes').innerHTML=h;
}
function optDias(sel){
  var h='<option value="fim"'+(sel==null?' selected':'')+'>fim do mês (28, 30 ou 31)</option>';
  for(var d=1;d<=31;d++) h+='<option value="'+d+'"'+(Number(sel)===d?' selected':'')+'>'+d+'</option>';
  return h;
}
function setCorte(i,campo,v){ _cortes[i][campo]=(campo==='diaFim'&&v==='fim')?null:Number(v); previaRegra(); }
function addCorte(){
  var ult=_cortes[_cortes.length-1];
  var ini=(ult.diaFim==null)?1:Math.min(31,Number(ult.diaFim)+1);
  _cortes.push({diaIni:ini,diaFim:null,pagDia:10,pagMes:1}); renderCortes(); previaRegra();
}
function delCorte(i){ _cortes.splice(i,1); renderCortes(); previaRegra(); }

function salvarRegra(){
  if(!ehAdmin()){ showToast('Sem permissão',true); return; }
  var f=regraDoForm();
  if(f.erro){ showToast(f.erro,true); return; }
  var r=f.r, local=r.local, vig=r.vigenteDe;
  // Trava: vigência de uma versão NOVA não pode cair no meio de uma janela da
  // versão anterior, senão nasce fechamento picotado.
  var rs=regras();
  var jaTem=FECH.versoesDoLocal(rs,local);
  var mesma=jaTem.filter(function(x){ return x.vigenteDe===vig; });
  if(jaTem.length && !mesma.length){
    var chk=FECH.conferirVigencia(rs,local,vig,FECH.addDias(hojeISO(),365));
    if(!chk.ok && !window.confirm(chk.msg+'\n\nSalvar assim mesmo?')) return;
  }
  var row={
    local_descarga:local, vigente_de:vig, ciclo:r.ciclo,
    dia_inicio:null, dias_duracao:null, anexa_dias_soltos:true, pag_tipo:null, pag_valor:null, cortes:null
  };
  if(r.ciclo==='mensal_dias'){ row.cortes=r.cortes; }
  else if(r.ciclo==='diario'){
    // Sem dia de início nem duração: a migration 0035 só exige o vencimento.
    row.pag_tipo=r.pagTipo; row.pag_valor=r.pagValor;
  } else {
    row.dia_inicio=r.diaInicio; row.dias_duracao=r.diasDuracao;
    row.anexa_dias_soltos=r.anexaDiasSoltos; row.pag_tipo=r.pagTipo; row.pag_valor=r.pagValor;
  }
  var preco=num(el('fcrPreco').value);
  var btn=el('fcrSalvarBtn'); if(btn){ btn.disabled=true; btn.textContent='Salvando...'; }
  var idExistente=mesma.length?mesma[0]._id:null;
  var acao=idExistente?'updateRegraFechamento':'addRegraFechamento';
  var payload=idExistente?{id:idExistente,row:row}:row;
  saveToSheets(acao, payload, function(ok,res){
    if(!ok){
      if(btn){ btn.disabled=false; btn.textContent='💾 Salvar regra'; }
      showToast('❌ Erro ao salvar: '+((res&&res.error)||'desconhecido'),true); return;
    }
    // Preço preenchido aqui vale a partir da mesma data da regra. Campo vazio
    // não apaga nada: quem já tem histórico continua com ele.
    if(preco>0){
      saveToSheets('savePrecoDescarga', {local_descarga:local, vigente_de:vig, preco:preco}, function(ok2,res2){
        if(btn){ btn.disabled=false; btn.textContent='💾 Salvar regra'; }
        if(!ok2){ showToast('Regra salva, mas o preço falhou: '+((res2&&res2.error)||'erro'),true); }
        else showToast('✅ Regra e preço salvos');
        fecharRegra(); recarregar();
      });
    } else {
      if(btn){ btn.disabled=false; btn.textContent='💾 Salvar regra'; }
      showToast('✅ Regra salva');
      fecharRegra(); recarregar();
    }
  });
}

function excluirVersao(l, vig){
  if(!ehAdmin()){ showToast('Apenas ADMIN pode excluir',true); return; }
  var vs=FECH.versoesDoLocal(regras(),l);
  var r=vs.filter(function(x){ return x.vigenteDe===vig; })[0];
  if(!r){ showToast('Versão não encontrada',true); return; }
  if(vs.length===1){ excluirLocal(l); return; }
  // Tirar uma versão do meio faz a anterior passar a valer o período dela: vale
  // dizer isso antes, porque os fechamentos daquele trecho mudam de formato.
  var ant=vs.filter(function(x){ return x.vigenteDe<vig; }).pop();
  var msg='Excluir a versão que vale desde '+FECH.dataBR(vig)+' em '+l+'?\n\n';
  msg += ant ? ('A partir daí volta a valer a regra de '+FECH.dataBR(ant.vigenteDe)+': "'+FECH.descreverRegra(ant)+'"')
             : ('Esta é a versão mais antiga — as entregas antes de '+FECH.dataBR(vs[1].vigenteDe)+' deixam de ter fechamento.');
  if(!window.confirm(msg)) return;
  saveToSheets('deleteRegraFechamento', {id:r._id}, function(ok,res){
    if(!ok){ showToast('❌ '+((res&&res.error)||'erro'),true); return; }
    showToast('✅ Versão excluída'); recarregar();
  });
}
function excluirLocal(l){
  if(!ehAdmin()){ showToast('Apenas ADMIN pode excluir',true); return; }
  var vs=FECH.versoesDoLocal(regras(),l);
  if(!vs.length){ showToast('Este local não tem regra cadastrada',true); return; }
  if(!window.confirm('Excluir '+vs.length+' versão(ões) da regra de '+l+'?\n\n'+
     'Os preços e os pagamentos já lançados NÃO são apagados — sem a regra, só deixam de gerar fechamento.')) return;
  var falta=vs.length, erro=null;
  vs.forEach(function(r){
    saveToSheets('deleteRegraFechamento', {id:r._id}, function(ok,res){
      if(!ok) erro=(res&&res.error)||'erro';
      if(--falta===0){
        if(erro) showToast('❌ '+erro,true); else showToast('✅ Regra excluída');
        recarregar();
      }
    });
  });
}

/* ============================================================
   MODAL DE PREÇOS
   ============================================================ */
var _precoLocal=null;
function abrirPreco(l){
  if(!ehAdmin()){ showToast('Apenas ADMIN pode cadastrar preço',true); return; }
  _precoLocal=l;
  el('fcPrecoTitulo').textContent='Preços de '+l+' (por '+unidadeDe(l)+')';
  el('fcpVig').value=''; el('fcpValor').value='';
  mascarar('fcpValor',4);
  el('fcpAviso').innerHTML='';
  renderPrecoLista();
  el('fcPrecoOverlay').classList.add('show');
}
function fecharPreco(){ el('fcPrecoOverlay').classList.remove('show'); _precoLocal=null; }
function renderPrecoLista(){
  var pl=FECH.versoesDoLocal(precos(),_precoLocal), h='';
  if(!pl.length) h='<div class="fc-mut" style="font-size:12.5px">Nenhum preço cadastrado ainda.</div>';
  pl.forEach(function(p){
    h+='<div class="fc-preco-linha" style="padding:7px 0"><span>desde <b>'+FECH.dataBR(p.vigenteDe)+'</b></span>'+
       '<span><b>'+brl(p.preco)+'</b> <span class="fc-act" onclick="fcDelPreco(\''+p._id+'\')" title="Remover">🗑️</span></span></div>';
  });
  el('fcPrecoLista').innerHTML=h;
}
function salvarPreco(){
  if(!ehAdmin()){ showToast('Sem permissão',true); return; }
  var vig=el('fcpVig').value, v=num(el('fcpValor').value);
  if(!vig || !(v>0)){ showToast('Informe a data de vigência e um preço maior que zero',true); return; }
  var chk=FECH.conferirVigencia(regras(),_precoLocal,vig,FECH.addDias(hojeISO(),365));
  if(!chk.ok){
    el('fcpAviso').innerHTML='<div class="fc-previa-erro">⚠️ '+esc(chk.msg)+
      '<br><br>O reajuste deve começar junto com um fechamento novo. Confirme a data com o cliente antes de salvar.</div>';
    if(!window.confirm(chk.msg+'\n\nSalvar assim mesmo?')) return;
  }
  var btn=el('fcpSalvarBtn'); if(btn){ btn.disabled=true; btn.textContent='Salvando...'; }
  saveToSheets('savePrecoDescarga', {local_descarga:_precoLocal, vigente_de:vig, preco:v}, function(ok,res){
    if(btn){ btn.disabled=false; btn.textContent='➕ Adicionar preço'; }
    if(!ok){ showToast('❌ Erro: '+((res&&res.error)||'desconhecido'),true); return; }
    showToast('✅ Preço cadastrado');
    el('fcpVig').value=''; el('fcpValor').value='';
    recarregar(function(){ if(_precoLocal) renderPrecoLista(); });
  });
}
function delPreco(id){
  if(!ehAdmin()){ showToast('Sem permissão',true); return; }
  if(!window.confirm('Remover este preço do histórico?\n\nOs fechamentos do período dele voltam a usar o preço anterior, ou ficam sem preço.')) return;
  saveToSheets('deletePrecoDescarga', {id:id}, function(ok,res){
    if(!ok){ showToast('❌ Erro: '+((res&&res.error)||'desconhecido'),true); return; }
    showToast('✅ Preço removido');
    recarregar(function(){ if(_precoLocal) renderPrecoLista(); });
  });
}

/* ============================================================
   MODAL DE DESCONTO E PAGAMENTO
   Dois blocos independentes: tem cliente que avisa o desconto antes de pagar, e
   até lá o "a receber" precisa já estar líquido.
   ============================================================ */
var _pagoChave=null, _pagoPrevisto=null, _pagoId=null, _pagoVenceu=false;
function acharPorChave(ch){
  if(!_ultima) return null;
  for(var i=0;i<_ultima.lista.length;i++){ if(chaveF(_ultima.lista[i])===ch) return _ultima.lista[i]; }
  return null;
}
function abrirPago(ch){
  if(!ehAdmin()){ showToast('Apenas ADMIN pode dar baixa',true); return; }
  var f=acharPorChave(ch);
  if(!f) return;
  _pagoChave=ch; _pagoPrevisto=f._valor; _pagoVenceu=(f.pagamento<hojeISO());
  var b=baixaDe(f);
  _pagoId=b?b.id:null;
  el('fcPagoResumo').innerHTML=
    '<b>'+esc(f.local)+'</b><br>Fechamento de '+FECH.dataBR(f.ini)+' a '+FECH.dataBR(f.fim)+
    ', vencimento em <b>'+FECH.dataBR(f.pagamento)+'</b>.'+
    (f._valor!=null?'<br>Valor previsto: <b>'+brl(f._valor)+'</b> ('+qtd(f._ex.quantidade)+' '+unidadeDe(f.local)+' × '+brl(f.preco)+').':
      '<br><span style="color:var(--yellow)">Sem preço cadastrado para esta janela, então não há valor previsto para comparar.</span>');
  mascarar('fcgDesconto',7,porDesconto); mascarar('fcgValor',7,porValor);   // antes de preencher
  el('fcgDesconto').value=(b&&b.desconto>0)?paraCampo(b.desconto):'';
  el('fcgMotivo').value=(b&&b.motivo)?b.motivo:'umidade';
  el('fcgData').value=(b&&b.data)?b.data:'';
  el('fcgValor').value=(b&&b.valor>0)?paraCampo(b.valor):'';
  el('fcgObs').value=b?(b.obs||''):'';
  el('fcgDesfazer').style.display=b?'':'none';
  calcDiferenca();
  el('fcPagoOverlay').classList.add('show');
}
function fecharPago(){ el('fcPagoOverlay').classList.remove('show'); _pagoChave=null; _pagoId=null; }

/* Desconto e valor recebido são dois lados da mesma conta: previsto − desconto.
   Mexer num preenche o outro, para você nunca ter que fazer a conta de cabeça. */
function porDesconto(){
  var desc=num(el('fcgDesconto').value);
  if(_pagoPrevisto!=null && desc>=0) el('fcgValor').value=fmtCampo(_pagoPrevisto-desc);
  calcDiferenca();
}
function porValor(){
  // Não preenche mais o desconto sozinho. Receber menos que o previsto pode ser
  // desconto do cliente OU parcela que ainda vai entrar, e só quem lança sabe
  // qual é — decidir por ele transformava pendência em perda.
  calcDiferenca();
}
/* Caminho de quem sabe que o resto não vem mais: joga a diferença no desconto. */
function comoDesconto(){
  var v=num(el('fcgValor').value)||0;
  if(_pagoPrevisto==null || !(v>0)) return;
  var d=_pagoPrevisto-v;
  if(d<=0.01){ showToast('Não há diferença para lançar como desconto',true); return; }
  el('fcgDesconto').value=fmtCampo(d);
  calcDiferenca();
  var m=el('fcgMotivo'); if(m){ m.focus(); }
}
function calcDiferenca(){
  var e=el('fcgDiferenca');
  if(_pagoPrevisto==null){ e.innerHTML=''; return; }
  var desc=num(el('fcgDesconto').value)||0;
  var v=num(el('fcgValor').value)||0;
  var data=el('fcgData').value;
  var motivo=el('fcgMotivo').value;
  var liq=_pagoPrevisto-desc;
  var h='';
  if(desc>0){
    h+='<div class="fc-previa-erro">⚠️ '+brl(_pagoPrevisto)+' − '+brl(desc)+' = <b>'+brl(liq)+'</b> a receber'+
       ' ('+esc(MOTIVOS[motivo])+', '+pct(desc/_pagoPrevisto*100)+'). Soma no KPI de desconto.</div>';
  } else if(desc<0){
    h+='<div class="fc-previa-erro">ℹ️ O cliente pagou '+brl(-desc)+' <b>a mais</b> que o previsto. Confira o valor antes de salvar.</div>';
  }
  var falta=liq-v;
  if(v>0 && falta>0.01){
    h+='<div class="fc-previa-erro">⚠️ Recebido <b>'+brl(v)+'</b> de '+brl(liq)+': <b>faltam '+brl(falta)+'</b>.'+
       ' O fechamento fica <b>Parcial</b> e esse valor continua em '+(_pagoVenceu?'<b>atrasado</b>':'<b>a receber</b>')+
       ', não some da cobrança.<br><span class="fc-act" style="text-decoration:underline" '+
       'onclick="fcComoDesconto()">Não vou receber o resto — lançar como desconto →</span></div>';
  } else if(v>0 && falta<-0.01){
    h+='<div class="fc-previa-erro">ℹ️ O cliente pagou '+brl(-falta)+' <b>a mais</b> que o esperado. Confira antes de salvar.</div>';
  }
  if(!data && v>0) h+='<div class="fc-previa-erro">Falta a data do recebimento. Num pagamento parcelado, use a data do último depósito.</div>';
  if(data && !v)   h+='<div class="fc-previa-erro">Falta o valor recebido para marcar como pago.</div>';
  if(!h && v>0)    h='<div class="fc-previa-ok">✓ Quitado: bate certinho com o previsto.</div>';
  e.innerHTML=h;
}
function salvarPago(){
  if(!ehAdmin()){ showToast('Sem permissão',true); return; }
  var f=acharPorChave(_pagoChave);
  if(!f){ showToast('Fechamento não encontrado',true); return; }
  var data=el('fcgData').value;
  var valor=num(el('fcgValor').value)||0;
  var desc=num(el('fcgDesconto').value)||0;
  var obs=el('fcgObs').value.trim();
  // Pagamento é tudo ou nada: data sem valor (ou o contrário) deixaria o
  // fechamento num estado que nenhuma coluna sabe mostrar — e o banco recusa.
  if(data && !(valor>0)){ showToast('Informou a data do recebimento mas não o valor',true); return; }
  if(!data && valor>0){ showToast('Informou o valor recebido mas não a data',true); return; }
  if(desc<0){ showToast('O desconto não pode ser negativo',true); return; }
  if(!data && !(valor>0) && !(desc>0)){ showToast('Não há nada para salvar: informe um desconto, um pagamento, ou os dois',true); return; }
  var row={
    local_descarga:f.local, data_ini:f.ini, data_fim:f.fim,
    desconto:desc>0?desc:0,
    motivo_desconto:desc>0?el('fcgMotivo').value:null,
    data_pagamento:data||null,
    valor_recebido:valor>0?valor:null,
    observacao:obs||null
  };
  var btn=el('fcgSalvarBtn'); if(btn){ btn.disabled=true; btn.textContent='Salvando...'; }
  saveToSheets('saveFechamento', {id:_pagoId, row:row}, function(ok,res){
    if(btn){ btn.disabled=false; btn.textContent='💾 Salvar'; }
    if(!ok){ showToast('❌ Erro ao salvar: '+((res&&res.error)||'desconhecido'),true); return; }
    showToast('✅ Lançamento salvo');
    fecharPago(); recarregar();
  });
}
function desfazerPago(){
  if(!ehAdmin()){ showToast('Sem permissão',true); return; }
  if(!_pagoId){ fecharPago(); return; }
  if(!window.confirm('Apagar o desconto e o pagamento deste fechamento? Ele volta ao valor cheio.')) return;
  saveToSheets('deleteFechamento', {id:_pagoId}, function(ok,res){
    if(!ok){ showToast('❌ Erro: '+((res&&res.error)||'desconhecido'),true); return; }
    showToast('✅ Lançamento apagado');
    fecharPago(); recarregar();
  });
}

function toggleDet(id){
  var r=el(id), s=el('s'+id);
  var ab=r.style.display==='none';
  r.style.display=ab?'table-row':'none';
  s.style.transform=ab?'rotate(90deg)':'';
}

/* Recarrega do banco e redesenha, sem sair da sub-aba. */
function recarregar(depois){
  loadFromSheets(function(){
    var pg=document.getElementById('pageContratos');
    var vista=document.getElementById('ctrViewFech');
    // Redesenha só se esta visão está aberta. Na de Metas não há o que atualizar
    // aqui, e render() mexeria em elemento escondido à toa.
    if(pg && pg.classList.contains('active') && vista && vista.style.display!=='none') render();
    if(typeof depois==='function') depois();
  });
}

/* Entrada da sub-aba. O try/catch é proposital: um erro aqui não pode derrubar
   o carregamento do resto do sistema, que vive no mesmo index.html. */
function buildFechamentos(){
  try{
    montarFiltros();
    render();
  }catch(e){
    if(typeof showToast==='function') showToast('Erro ao montar Fechamentos: '+e.message,true);
    if(window.console) console.error('[fechamentos]',e);
  }
}

// ---- só isto sai para o window: o que o HTML chama ----
window.buildFechamentos=buildFechamentos;
window.fcRender=render;
window.fcAmpliar=ampliar;
window.fcToggleDet=toggleDet;
window.fcAbrirRegra=abrirRegra;
window.fcFecharRegra=fecharRegra;
window.fcSalvarRegra=salvarRegra;
window.fcExcluirLocal=excluirLocal;
window.fcExcluirVersao=excluirVersao;
window.fcTrocaCiclo=trocaCiclo;
window.fcTrocaPag=trocaPag;
window.fcTrocaUnidade=trocaUnidade;
window.fcPrevia=previaRegra;
window.fcSetCorte=setCorte;
window.fcAddCorte=addCorte;
window.fcDelCorte=delCorte;
window.fcAbrirPreco=abrirPreco;
window.fcFecharPreco=fecharPreco;
window.fcSalvarPreco=salvarPreco;
window.fcDelPreco=delPreco;
window.fcAbrirPago=abrirPago;
window.fcFecharPago=fecharPago;
window.fcSalvarPago=salvarPago;
window.fcDesfazerPago=desfazerPago;
window.fcPorDesconto=porDesconto;
window.fcPorValor=porValor;
window.fcComoDesconto=comoDesconto;
window.fcCalcDif=calcDiferenca;
// para o módulo do PDF, que é outro arquivo
window.fcEstado=function(){ return {ultima:_ultima, charts:_charts, unidadeDe:unidadeDe,
  diasInfo:diasInfo, descontoDe:descontoDe, faltaDe:faltaDe, MOTIVO_CURTO:MOTIVO_CURTO,
  brl:brl, qtd:qtd, pct:pct, esc:esc}; };
})();
// ===== FIM MÓDULO FECHAMENTOS =====
