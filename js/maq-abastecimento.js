// ============================================================
// ===== MÓDULO MAQUINÁRIOS (Fase 3 - parte 3: Abastecimento) =
// Máscaras BR (reusa mascaraNumero/num/fmt). Total = litros x preço.
// Floresta automática pela DATA do abastecimento (via localização).
// ============================================================
var _maqAbEditId=null, _maqAbDelId=null;
var MAQ_COMBUSTIVEIS=['Arla 32','Diesel comum','Diesel S10','Gasolina','Outro'];
var MAQ_TANQUES=['Interno','Externo'];

function _maqOrdAlfa(arr){ return (arr||[]).slice().sort(function(a,b){return String(a).localeCompare(String(b),'pt-BR',{sensitivity:'base'})}); }

// Floresta onde a máquina estava NA DATA informada (período que contém a data)
function maqFlorestaNaData(idMaquina, dataISO){
  if(!dataISO) return '';
  var id=String(idMaquina);
  var ents=DB.maqLocalizacao.filter(function(l){ return String(l.ID_MAQUINA)===id && l.DATA_ENTRADA; })
    .sort(function(a,b){ return String(a.DATA_ENTRADA).localeCompare(String(b.DATA_ENTRADA)); });
  var res='';
  for(var i=0;i<ents.length;i++){ if(String(ents[i].DATA_ENTRADA)<=String(dataISO)) res=ents[i].FLORESTA||''; else break; }
  return res;
}
// Floresta efetiva de um lançamento: override manual, senão automática pela data
function maqFlorestaDoLancamento(row){
  if(row.FLORESTA_OPC) return row.FLORESTA_OPC;
  return maqFlorestaNaData(row.ID_MAQUINA, row.DATA);
}
function findAbastById(id){ id=String(id); for(var i=0;i<DB.maqAbastecimento.length;i++){ if(String(DB.maqAbastecimento[i].ID)===id) return DB.maqAbastecimento[i]; } return null; }
function maqMetrica(idMaquina){ var m=findMaqById(idMaquina); return m?(m.METRICA||''):''; }

function _maqPopAbastSelects(){
  var sm=document.getElementById('maqAbFiltroMaq');
  if(sm && sm.options.length<=1){
    var maqsOrd=DB.maquinas.slice().sort(function(a,b){return String(a.IDENTIFICACAO||'').localeCompare(String(b.IDENTIFICACAO||''),'pt-BR',{sensitivity:'base'})});
    maqsOrd.forEach(function(m){ var o=document.createElement('option'); o.value=String(m.ID); o.textContent=m.IDENTIFICACAO||('#'+m.ID); sm.appendChild(o); });
  }
  var sf=document.getElementById('maqAbFiltroFloresta');
  if(sf && sf.options.length<=1){ _maqOrdAlfa(BASE.localCarga).forEach(function(fl){ var o=document.createElement('option'); o.textContent=fl; sf.appendChild(o); }); }
  // Local de abastecimento. A lista NAO e o cadastro inteiro de locais (40 nomes, dos quais
  // 33 sao postos de terceiros que quase nunca abasteceram maquina — daria um select quase
  // todo de opcao morta). Sao duas fontes somadas:
  //   1. os comboios proprios (DB.tanques), SEMPRE, mesmo sem nenhum lancamento. Um tanque
  //      nosso nao pode sumir do filtro: ver "0 registros" e justamente a informacao de que
  //      nada foi lancado ali (em 09/12/2026, DIANOPOLIS, PEDRA FURADA e REDENCAO tinham
  //      compra de diesel e zero saida registrada).
  //   2. os postos de fora que aparecem em algum lancamento.
  var sp=document.getElementById('maqAbFiltroPosto');
  if(sp && sp.options.length<=1){
    var usados={};
    (DB.tanques||[]).forEach(function(t){ var v=String(t.LOCAL_ABASTECIMENTO||'').trim(); if(v) usados[v]=true; });
    DB.maqAbastecimento.forEach(function(r){ var v=String(r.TANQUE_POSTO||'').trim(); if(v) usados[v]=true; });
    _maqOrdAlfa(Object.keys(usados)).forEach(function(p){ var o=document.createElement('option'); o.textContent=p; sp.appendChild(o); });
  }
}

// Recorte da aba: os cinco filtros lidos da tela mais as linhas que passam por eles, já
// ordenadas (mais recente primeiro). A tabela e o relatório em PDF chamam esta mesma
// função — assim o papel nunca discorda do que a pessoa está vendo.
function _maqAbFiltrar(){
  var di=(document.getElementById('maqAbIni')||{}).value||'';
  var df=(document.getElementById('maqAbFim')||{}).value||'';
  var fMaq=(document.getElementById('maqAbFiltroMaq')||{}).value||'';
  var fFl=(document.getElementById('maqAbFiltroFloresta')||{}).value||'';
  var fPo=(document.getElementById('maqAbFiltroPosto')||{}).value||'';
  var rows=DB.maqAbastecimento.filter(function(r){
    if(di && String(r.DATA||'')<di) return false;
    if(df && String(r.DATA||'')>df) return false;
    if(fMaq && String(r.ID_MAQUINA)!==fMaq) return false;
    if(fFl && maqFlorestaDoLancamento(r)!==fFl) return false;
    if(fPo && String(r.TANQUE_POSTO||'').trim()!==fPo) return false;
    return true;
  });
  rows.sort(function(a,b){ return String(b.DATA||'').localeCompare(String(a.DATA||'')); });
  return {di:di,df:df,fMaq:fMaq,fFl:fFl,fPo:fPo,rows:rows};
}

function renderMaqAbastTable(){
  var cont=document.getElementById('maqAbTableContainer'); if(!cont) return;
  _maqPopAbastSelects();
  var admin=maqIsAdmin();
  var addBtn=document.getElementById('maqAbAddBtn'); if(addBtn) addBtn.style.display=maqCanLancar()?'inline-flex':'none';
  var F=_maqAbFiltrar(), rows=F.rows;
  var di=F.di, df=F.df, fMaq=F.fMaq, fFl=F.fFl, fPo=F.fPo;
  document.getElementById('maqAbCount').textContent=rows.length+(rows.length===1?' registro':' registros');
  // Totais ANTES do desenho da tabela (ver comentário igual em maq-manutencao.js).
  var totLit=0, totVal=0;
  rows.forEach(function(r){ totLit+=num(r.LITROS); totVal+=num(r.VALOR_TOTAL); });
  _maqAbKpis(totLit,totVal);
  if(!rows.length){ cont.innerHTML='<div style="padding:30px;text-align:center;color:var(--text2)">Nenhum abastecimento'+((di||df||fMaq||fFl||fPo)?' no filtro.':'.')+'</div>'; return; }
  var h='<table class="maq-table"><thead><tr><th>Data</th><th>Máquina</th><th>Floresta (auto)</th><th>Leitura</th><th>Tanque / Posto</th><th>Litros</th><th>Vlr Unit.</th><th>Total</th><th>Operador</th><th style="text-align:center">Ações</th></tr></thead><tbody>';
  rows.forEach(function(r){
    var canEdit=admin||maqEhDono(r), acts='';
    if(canEdit) acts+='<span class="maq-act" title="Editar" onclick="openMaqAbastModal(\''+r.ID+'\')">✏️</span> ';
    if(admin) acts+='<span class="maq-act" title="Excluir" onclick="openMaqAbastDelete(\''+r.ID+'\')">🗑️</span>';
    if(!acts) acts='<span style="color:var(--text2)">—</span>';
    var leitura=(r.HORIMETRO!==''&&r.HORIMETRO!=null)?(fmt(num(r.HORIMETRO),0)+' h'):((r.KM!==''&&r.KM!=null)?(fmt(num(r.KM),0)+' km'):'—');
    var fl=maqFlorestaDoLancamento(r);
    h+='<tr><td class="maq-mono">'+_maqEsc(formatDateBR(r.DATA))+'</td><td>'+_maqEsc(maqNome(r.ID_MAQUINA))+'</td><td>'+(fl?_maqEsc(fl):'<span style="color:var(--text2)">— sem localização</span>')+'</td><td class="maq-mono">'+leitura+'</td><td>'+(r.TANQUE_POSTO?_maqEsc(r.TANQUE_POSTO):'<span style="color:var(--text2)">—</span>')+'</td><td class="maq-mono">'+fmt(num(r.LITROS),2)+'</td><td class="maq-mono">'+fmtR(num(r.PRECO_LITRO))+'</td><td class="maq-mono">'+fmtR(num(r.VALOR_TOTAL))+'</td><td>'+_maqEsc(r.OPERADOR||'-')+'</td><td style="text-align:center;white-space:nowrap">'+acts+'</td></tr>';
  });
  h+='</tbody><tfoot><tr style="font-weight:700;background:var(--surface2)"><td colspan="5" style="text-align:right">TOTAIS:</td><td class="maq-mono">'+fmt(totLit,2)+'</td><td></td><td class="maq-mono">'+fmtR(Math.round(totVal*100)/100)+'</td><td colspan="2"></td></tr></tfoot>';
  h+='</table>';
  cont.innerHTML=h;
}

// Cards de total da aba. O preço médio é total / litros do filtro (não a média dos
// R$/L lançados), para que um abastecimento grande pese mais que um pequeno.
function _maqAbKpis(lit,val){
  var el=document.getElementById('maqAbKpis'); if(!el) return;
  var medio=lit?(val/lit):0;
  el.innerHTML='<div class="kpi-row kpi-row-mini">'+
    _maqKpi('🪣',fmt(lit,2)+' L','Litros no filtro')+
    _maqKpi('💰',fmtR(Math.round(val*100)/100),'Total no filtro')+
    _maqKpi('📊',fmtR(Math.round(medio*100)/100),'Preço médio / litro')+
    '</div>';
}

function _maqAbBuildForm(row){
  row=row||{};
  var mo='<option value="">—</option>';
  var maqsOrdForm=DB.maquinas.slice().sort(function(a,b){return String(a.IDENTIFICACAO||'').localeCompare(String(b.IDENTIFICACAO||''),'pt-BR',{sensitivity:'base'})});
  maqsOrdForm.forEach(function(m){ mo+='<option value="'+m.ID+'"'+(String(row.ID_MAQUINA)===String(m.ID)?' selected':'')+'>'+_maqEsc(m.IDENTIFICACAO||('#'+m.ID))+'</option>'; });
  var co=''; MAQ_COMBUSTIVEIS.forEach(function(c){ co+='<option'+(String(row.TIPO_COMBUSTIVEL||'Diesel S10')===c?' selected':'')+'>'+c+'</option>'; });
  var curPosto=row.TANQUE_POSTO||''; var achouPosto=false;
  var to='<option value="">—</option>';
  _maqOrdAlfa(locaisFiltrados(BASE.localAbast,'Ativos')).forEach(function(p){ var sel=String(curPosto).trim().toUpperCase()===String(p).trim().toUpperCase(); if(sel)achouPosto=true; to+='<option'+(sel?' selected':'')+'>'+_maqEsc(p)+'</option>'; });
  if(curPosto && !achouPosto) to+='<option selected>'+_maqEsc(curPosto)+'</option>'; // preserva valor antigo (ex.: Interno/Externo, ou posto inativado depois)
  var fo='<option value="">— automático (pela localização) —</option>';
  _maqOrdAlfa(locaisFiltrados(BASE.localCarga,'Ativos')).forEach(function(fl){ fo+='<option'+(String(row.FLORESTA_OPC)===String(fl)?' selected':'')+'>'+_maqEsc(fl)+'</option>'; });
  if(row.FLORESTA_OPC && locaisFiltrados(BASE.localCarga,'Ativos').indexOf(row.FLORESTA_OPC)===-1) fo+='<option selected>'+_maqEsc(row.FLORESTA_OPC)+' (inativo)</option>';
  var dataVal=row.DATA||new Date().toISOString().slice(0,10);
  var litVal=(row.LITROS!=null&&row.LITROS!=='')?fmt(num(row.LITROS),2):'';
  var preVal=(row.PRECO_LITRO!=null&&row.PRECO_LITRO!=='')?fmt(num(row.PRECO_LITRO),2):'';
  var horVal=(row.HORIMETRO!=null&&row.HORIMETRO!=='')?fmt(num(row.HORIMETRO),2):'';
  var kmVal=(row.KM!=null&&row.KM!=='')?fmt(num(row.KM),2):'';
  return ''+
    '<div class="form-group"><label>Data *</label><input id="mab_data" type="date" value="'+_maqEsc(dataVal)+'"></div>'+
    '<div class="form-group"><label>Máquina *</label><select id="mab_maq" onchange="_maqAbToggleLeitura()">'+mo+'</select></div>'+
    '<div class="form-group" id="mab_horGrp"><label>Horímetro (h)</label><input id="mab_hor" type="text" inputmode="decimal" value="'+_maqEsc(horVal)+'"></div>'+
    '<div class="form-group" id="mab_kmGrp"><label>KM</label><input id="mab_km" type="text" inputmode="decimal" value="'+_maqEsc(kmVal)+'"></div>'+
    '<div class="form-group"><label>Litros *</label><input id="mab_lit" type="text" inputmode="decimal" value="'+_maqEsc(litVal)+'"></div>'+
    '<div class="form-group"><label>Valor unitário (R$/L) *</label><input id="mab_pre" type="text" inputmode="decimal" value="'+_maqEsc(preVal)+'"></div>'+
    '<div class="form-group"><label>Valor total</label><input id="mab_tot" type="text" value="" readonly style="background:var(--surface2);font-weight:600"></div>'+
    '<div class="form-group"><label>Combustível</label><select id="mab_comb" onchange="_maqAbPrecoAuto()">'+co+'</select></div>'+
    '<div class="form-group"><label>Tanque / Posto</label><select id="mab_tanq" onchange="_maqAbPrecoAuto()">'+to+'</select></div>'+
    '<div class="form-group"><label>Operador</label><input id="mab_oper" type="text" value="'+_maqEsc(row.OPERADOR||'')+'"></div>'+
    '<div class="form-group"><label>Floresta (opcional)</label><select id="mab_flopc">'+fo+'</select></div>'+
    '<div class="form-group" style="grid-column:1/-1"><label>Observação</label><input id="mab_obs" type="text" value="'+_maqEsc(row.OBS||'')+'"></div>';
}
function _maqAbToggleLeitura(){
  var met=maqMetrica(document.getElementById('mab_maq').value);
  var hor=document.getElementById('mab_horGrp'), km=document.getElementById('mab_kmGrp');
  if(!met){ hor.style.display=''; km.style.display=''; return; }
  hor.style.display=(met==='HORIMETRO'||met==='AMBOS')?'':'none';
  km.style.display=(met==='KM'||met==='AMBOS')?'':'none';
}
function _maqAbCalcTotal(){
  var l=num(document.getElementById('mab_lit').value), p=num(document.getElementById('mab_pre').value);
  document.getElementById('mab_tot').value=fmtR(Math.round(l*p*100)/100);
}
function openMaqAbastModal(id){
  _maqAbEditId=(id!==undefined&&id!==null&&id!=='')?String(id):null;
  var row=_maqAbEditId?findAbastById(_maqAbEditId):{};
  if(_maqAbEditId){
    if(!row){ showToast('Registro não encontrado',true); return; }
    if(!maqIsAdmin() && !maqEhDono(row)){ showToast('❌ Você só pode editar os seus próprios lançamentos',true); return; }
  } else if(!maqCanLancar()){ showToast('Sem permissão',true); return; }
  document.getElementById('maqAbModalTitle').textContent=_maqAbEditId?'✏️ Editar Abastecimento':'⛽ Novo Abastecimento';
  var aaud=document.getElementById('maqAbAudit');
  if(_maqAbEditId){ aaud.innerHTML=_maqAuditTxt(row); aaud.style.display=''; } else { aaud.style.display='none'; }
  document.getElementById('maqAbModalGrid').innerHTML=_maqAbBuildForm(row);
  mascaraNumero(document.getElementById('mab_lit'),LIMITES_CAMPOS.litros,2);
  mascaraNumero(document.getElementById('mab_pre'),LIMITES_CAMPOS.valorUnit,2);
  mascaraNumero(document.getElementById('mab_km'),LIMITES_CAMPOS.km,2);
  mascaraNumero(document.getElementById('mab_hor'),LIMITES_CAMPOS.horimetro,2);
  document.getElementById('mab_lit').addEventListener('input',_maqAbCalcTotal);
  document.getElementById('mab_pre').addEventListener('input',_maqAbCalcTotal);
  _maqAbToggleLeitura();
  _maqAbCalcTotal();
  document.getElementById('maqAbastModalOverlay').classList.add('show');
}
function closeMaqAbastModal(){ document.getElementById('maqAbastModalOverlay').classList.remove('show'); _maqAbEditId=null; }
function salvarAbastecimento(){
  var maq=document.getElementById('mab_maq').value;
  var data=document.getElementById('mab_data').value;
  var lit=num(document.getElementById('mab_lit').value);
  var pre=num(document.getElementById('mab_pre').value);
  if(!maq){ showToast('Selecione a máquina',true); return; }
  if(!data){ showToast('Informe a data',true); return; }
  if(!lit){ showToast('Informe os litros',true); return; }
  if(!pre){ showToast('Informe o valor unitário (R$/L)',true); return; }
  var horVis=document.getElementById('mab_horGrp').style.display!=='none';
  var kmVis=document.getElementById('mab_kmGrp').style.display!=='none';
  var horEl=document.getElementById('mab_hor'), kmEl=document.getElementById('mab_km');
  var row={
    DATA:data, ID_MAQUINA:maq,
    HORIMETRO:(horVis && horEl.value!=='')?num(horEl.value):'',
    KM:(kmVis && kmEl.value!=='')?num(kmEl.value):'',
    LITROS:lit, PRECO_LITRO:pre,
    TIPO_COMBUSTIVEL:document.getElementById('mab_comb').value,
    TANQUE_POSTO:document.getElementById('mab_tanq').value,
    OPERADOR:document.getElementById('mab_oper').value.trim(),
    FLORESTA_OPC:document.getElementById('mab_flopc').value,
    OBS:document.getElementById('mab_obs').value.trim()
  };
  var btn=document.getElementById('maqAbSalvarBtn'); if(btn){ btn.disabled=true; btn.textContent='Salvando...'; }
  function done(ok,res){
    if(btn){ btn.disabled=false; btn.textContent='💾 Salvar'; }
    if(!ok){ showToast('❌ Erro: '+((res&&res.error)||'desconhecido'),true); return; }
    showToast('✅ Abastecimento salvo!');
    closeMaqAbastModal();
    loadFromSheets(function(){ if(document.getElementById('pageMaquinarios').classList.contains('active')) renderMaqAbastTable(); });
  }
  if(_maqAbEditId) saveToSheets('updateAbastecimentoMaq',{id:_maqAbEditId,row:row},done);
  else { row.USUARIO=currentUserData?currentUserData.nome:''; saveToSheets('addAbastecimentoMaq',row,done); }
}
function openMaqAbastDelete(id){
  if(!maqIsAdmin()){ showToast('Apenas ADMIN pode excluir',true); return; }
  var r=findAbastById(id); if(!r){ showToast('Registro não encontrado',true); return; }
  _maqAbDelId=String(id);
  document.getElementById('maqAbDelDetails').innerHTML='<div><strong>Máquina:</strong> '+_maqEsc(maqNome(r.ID_MAQUINA))+'</div><div><strong>Data:</strong> '+_maqEsc(formatDateBR(r.DATA))+'</div><div><strong>Total:</strong> '+fmtR(num(r.VALOR_TOTAL))+'</div>';
  document.getElementById('maqAbDelOverlay').classList.add('show');
}
function closeMaqAbastDelete(){ document.getElementById('maqAbDelOverlay').classList.remove('show'); _maqAbDelId=null; }
function confirmMaqAbastDelete(){
  if(!_maqAbDelId) return;
  var btn=document.getElementById('maqAbDelBtn'); if(btn){ btn.disabled=true; btn.textContent='Excluindo...'; }
  saveToSheets('deleteAbastecimentoMaq',{id:_maqAbDelId},function(ok,res){
    if(btn){ btn.disabled=false; btn.textContent='🗑️ Excluir'; }
    if(!ok){ showToast('❌ Erro: '+((res&&res.error)||'desconhecido'),true); return; }
    showToast('✅ Abastecimento excluído');
    closeMaqAbastDelete();
    loadFromSheets(function(){ if(document.getElementById('pageMaquinarios').classList.contains('active')) renderMaqAbastTable(); });
  });
}
// ==================== RELATÓRIO EM PDF DOS ABASTECIMENTOS ====================
// Mesma folha dos relatórios do Financeiro e da Produção: retrato, cabeçalho verde com
// logo, filtros aplicados, uma linha de cards e a tabela. O recorte sai de _maqAbFiltrar(),
// o mesmo da tela, então o papel lista exatamente os abastecimentos que estão filtrados.
// A observação do lançamento fica fora: em retrato não cabe uma 11ª coluna de texto livre
// sem apertar as outras.
function _maqAbRelFiltrosTxt(F){
  var fl=[];
  if(F.di||F.df) fl.push('Período: '+(F.di?formatDateBR(F.di):'(início)')+' até '+(F.df?formatDateBR(F.df):'(hoje)'));
  if(F.fFl) fl.push('Floresta: '+F.fFl);
  if(F.fMaq) fl.push('Máquina: '+maqNome(F.fMaq));
  if(F.fPo) fl.push('Local de abastecimento: '+F.fPo);
  return fl.join(' · ')||'Todos os períodos · todas as máquinas';
}

// Cabecalho, cards e fechamento sao COMPARTILHADOS com o PDF de Maquinarios > Manutencao
// (js/maq-manutencao.js). Moram aqui pelo mesmo motivo que maqFlorestaDoLancamento: foi a
// primeira aba do modulo a precisar. Mexer na folha muda os dois relatorios de proposito —
// eles tem de sair com a mesma cara.
function _maqRelCabecalho(titulo,filtrosTxt){
  var html='<!DOCTYPE html><html><head><meta charset="UTF-8"><title>'+_maqEsc(titulo)+'</title><style>';
  html+='*{margin:0;padding:0;box-sizing:border-box}';
  html+='body{font-family:Arial,sans-serif;padding:14px;color:#222;font-size:10px}';
  html+='.rep-head{display:flex;align-items:center;gap:14px;border-bottom:2px solid #0D692C;padding-bottom:10px;margin-bottom:12px}';
  html+='.rep-head img{width:54px;height:54px;border-radius:8px;object-fit:cover}';
  html+='.rep-head h1{font-size:18px;color:#085425;line-height:1.1}';
  html+='.rep-head .sub{font-size:11px;color:#444;margin-top:2px}';
  html+='.rep-head .gen{font-size:9px;color:#888;margin-top:3px}';
  html+='.aviso{border:1px solid #d9b382;background:#fdf6ec;border-radius:6px;padding:6px 9px;font-size:9px;color:#6b4e16;margin-bottom:12px}';
  html+='.kpi-row{display:grid;gap:6px;margin-bottom:14px}';
  html+='.kpi-card{border:1px solid #ccc;border-radius:8px;padding:6px 3px;text-align:center}';
  html+='.kpi-icon{font-size:12px;margin-bottom:2px}';
  html+='.kpi-value{font-size:13px;font-weight:700;color:#085425}';
  html+='.kpi-label{font-size:7px;text-transform:uppercase;color:#666;margin-top:2px;letter-spacing:.2px}';
  html+='h2{font-size:11px;color:#0D692C;margin:0 0 4px;text-transform:uppercase;letter-spacing:.3px}';
  html+='table{width:100%;border-collapse:collapse;table-layout:fixed;margin-bottom:14px}';
  html+='th,td{border:1px solid #ccc;padding:3px 4px;font-size:8px;text-align:center;vertical-align:middle;overflow-wrap:anywhere}';
  html+='th{background:#0D692C;color:#fff;font-weight:600;font-size:7.5px;text-transform:uppercase}';
  html+='tbody tr:nth-child(even){background:#f4f8fb}';
  html+='td.num{text-align:right;font-variant-numeric:tabular-nums}';
  html+='td.esq{text-align:left}';
  html+='tfoot td{background:#eaf2ea;font-weight:700;font-size:8.5px;border-top:2px solid #0D692C}';
  html+='thead{display:table-header-group}tr{page-break-inside:avoid}';
  html+='.foot{margin-top:10px;font-size:9px;color:#666;text-align:center}';
  html+='@page{size:portrait;margin:10mm}';
  html+='@media print{body{padding:0}}';
  html+='</style></head><body>';
  html+='<div class="rep-head"><img src="'+PDF_LOGO+'" alt="Logo">';
  html+='<div><h1>BIOMASSA CHAPARINI</h1>';
  html+='<div class="sub">'+_maqEsc(titulo)+'</div>';
  html+='<div class="sub"><b>Filtros:</b> '+_maqEsc(filtrosTxt)+'</div>';
  html+='<div class="gen">Gerado em '+new Date().toLocaleString('pt-BR')+'</div>';
  html+='</div></div>';
  return html;
}

// cards numa linha só, largura dividida igualmente: [[icone, valor, rótulo], ...]
function _maqRelCards(cards){
  var html='<div class="kpi-row" style="grid-template-columns:repeat('+cards.length+',1fr)">';
  cards.forEach(function(c){
    html+='<div class="kpi-card"><div class="kpi-icon">'+c[0]+'</div><div class="kpi-value">'+c[1]+'</div><div class="kpi-label">'+c[2]+'</div></div>';
  });
  return html+'</div>';
}

function exportMaqAbastPDF(){
  // a janela abre já no clique: se esperar o processamento, o navegador bloqueia calado
  var win=window.open('','_blank');
  if(!win){ showToast('Seu navegador bloqueou a janela do PDF. Permita pop-ups para este site.',true); return; }

  var F=_maqAbFiltrar(), rows=F.rows;
  var tLit=0, tVal=0, litSemValor=0, porMaq={};
  rows.forEach(function(r){
    var lit=num(r.LITROS), val=num(r.VALOR_TOTAL);
    tLit+=lit; tVal+=val;
    // litro sem preço lançado (lançamento antigo importado) puxa o preço médio pra baixo;
    // fica contado à parte pra poder avisar embaixo da tabela.
    if(val<=0&&lit>0) litSemValor+=lit;
    // agrupa pelo ID, não pelo nome: duas máquinas cadastradas com a mesma identificação
    // virariam uma só linha no resumo (e o card de máquinas contaria uma a menos).
    var idm=String(r.ID_MAQUINA);
    if(!porMaq[idm]) porMaq[idm]={nome:maqNome(r.ID_MAQUINA),n:0,lit:0,val:0};
    var p=porMaq[idm]; p.n++; p.lit+=lit; p.val+=val;
  });
  var maqs=Object.keys(porMaq).sort(function(a,b){ return porMaq[b].val-porMaq[a].val; });
  var pMedio=tLit>0?tVal/tLit:0;

  var html=_maqRelCabecalho('Relatório de Abastecimentos — Maquinários',_maqAbRelFiltrosTxt(F));
  html+=_maqRelCards([
    ['⛽',String(rows.length),rows.length===1?'Abastecimento':'Abastecimentos'],
    ['🪣',numBR(tLit,2)+' L','Total de Litros'],
    ['💰','R$'+numBR(tVal,2),'Valor Total'],
    ['📊','R$'+numBR(pMedio,2),'Preço Médio/Litro'],
    ['🚜',String(maqs.length),maqs.length===1?'Máquina':'Máquinas']
  ]);

  if(!rows.length){
    html+='<p style="padding:20px;text-align:center;color:#888">Nenhum abastecimento encontrado para os filtros aplicados.</p>';
    _maqRelFechar(win,html); return;
  }

  // Resumo por máquina só quando há mais de uma: com uma só, repetiria os cards de cima.
  if(maqs.length>1){
    html+='<h2>Resumo por máquina</h2>';
    html+='<table><colgroup><col style="width:34%"><col style="width:10%"><col style="width:14%"><col style="width:14%"><col style="width:16%"><col style="width:12%"></colgroup>';
    html+='<thead><tr><th>Máquina</th><th>Abast.</th><th>Litros</th><th>Preço Médio/L</th><th>Valor Total</th><th>% do Total</th></tr></thead><tbody>';
    maqs.forEach(function(idm){
      var p=porMaq[idm], pm=p.lit>0?p.val/p.lit:0, pct=tVal>0?(p.val/tVal*100):0;
      html+='<tr><td class="esq">'+_maqEsc(p.nome)+'</td>'+
        '<td class="num">'+p.n+'</td>'+
        '<td class="num">'+numBR(p.lit,2)+'</td>'+
        '<td class="num">'+(p.lit>0?'R$'+numBR(pm,2):'-')+'</td>'+
        '<td class="num">R$'+numBR(p.val,2)+'</td>'+
        '<td class="num">'+numBR(pct,1)+'%</td></tr>';
    });
    html+='</tbody><tfoot><tr><td class="esq">TOTAL</td>'+
      '<td class="num">'+rows.length+'</td>'+
      '<td class="num">'+numBR(tLit,2)+'</td>'+
      '<td class="num">R$'+numBR(pMedio,2)+'</td>'+
      '<td class="num">R$'+numBR(tVal,2)+'</td>'+
      '<td class="num">100,0%</td></tr></tfoot></table>';
  }

  html+='<h2>Abastecimentos lançados</h2>';
  html+='<table><colgroup><col style="width:7.5%"><col style="width:14%"><col style="width:12%"><col style="width:8.5%">'+
        '<col style="width:9.5%"><col style="width:12%"><col style="width:7.5%"><col style="width:7%"><col style="width:9%"><col style="width:13%"></colgroup>';
  html+='<thead><tr><th>Data</th><th>Máquina</th><th>Floresta</th><th>Leitura</th><th>Comb.</th><th>Tanque / Posto</th><th>Litros</th><th>R$/L</th><th>Total</th><th>Operador</th></tr></thead><tbody>';
  rows.forEach(function(r){
    var leitura=(r.HORIMETRO!==''&&r.HORIMETRO!=null)?(numBR(num(r.HORIMETRO),0)+' h'):((r.KM!==''&&r.KM!=null)?(numBR(num(r.KM),0)+' km'):'-');
    var fl=maqFlorestaDoLancamento(r);
    var val=num(r.VALOR_TOTAL);
    html+='<tr><td>'+formatDateBR(r.DATA)+'</td>'+
      '<td class="esq">'+_maqEsc(maqNome(r.ID_MAQUINA))+'</td>'+
      '<td class="esq">'+(fl?_maqEsc(fl):'—')+'</td>'+
      '<td class="num">'+leitura+'</td>'+
      '<td>'+_maqEsc(r.TIPO_COMBUSTIVEL||'-')+'</td>'+
      '<td class="esq">'+_maqEsc(r.TANQUE_POSTO||'-')+'</td>'+
      '<td class="num">'+numBR(num(r.LITROS),2)+'</td>'+
      '<td class="num">'+(num(r.PRECO_LITRO)?'R$'+numBR(num(r.PRECO_LITRO),2):'-')+'</td>'+
      '<td class="num">'+(val?'R$'+numBR(val,2):'-')+'</td>'+
      '<td class="esq">'+_maqEsc(r.OPERADOR||'-')+'</td></tr>';
  });
  html+='</tbody><tfoot><tr><td class="esq" colspan="6">TOTAIS</td>'+
    '<td class="num">'+numBR(tLit,2)+'</td>'+
    '<td class="num">R$'+numBR(pMedio,2)+'</td>'+
    '<td class="num">R$'+numBR(tVal,2)+'</td>'+
    '<td></td></tr></tfoot></table>';

  if(litSemValor>0){
    html+='<div class="aviso">⚠️ '+numBR(litSemValor,2)+' L lançados sem preço por litro. Esses litros entram na coluna Litros, '+
          'mas não no Valor Total — o preço médio deste relatório fica abaixo do real.</div>';
  }
  html+='<div class="foot">'+rows.length+' abastecimento(s) · '+maqs.length+' máquina(s) · '+numBR(tLit,2)+' L · R$'+numBR(tVal,2)+'</div>';

  _maqRelFechar(win,html);
}

function _maqRelFechar(win,html){
  html+='<script>window.onload=function(){setTimeout(function(){window.print()},300)}<'+'/script>';
  html+='</body></html>';
  win.document.write(html);
  win.document.close();
}

// ===== FIM MÓDULO MAQUINÁRIOS (parte 3) =====

