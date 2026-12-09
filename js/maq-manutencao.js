// ============================================================
// ===== MÓDULO MAQUINÁRIOS (Fase 3 - parte 4: Manutenção) ====
// Total = peças + mão de obra + terceiros (somado ao vivo e no servidor).
// ============================================================
var _maqMtEditId=null, _maqMtDelId=null;
var MAQ_MANUT_TIPOS=['Preventiva','Corretiva','Insumo'];
var MAQ_MT_SEM_MAQ='__SEM__'; // valor do filtro "sem maquina"
// Maquina e opcional: insumo comprado a granel (ex: 7 baldes de oleo numa nota) nao
// pertence a uma maquina so, o custo e conhecido no nivel da fazenda.
function _maqMtTemMaquina(r){ return r && r.ID_MAQUINA!=null && String(r.ID_MAQUINA)!==''; }
function findManutById(id){ id=String(id); for(var i=0;i<DB.maqManutencao.length;i++){ if(String(DB.maqManutencao[i].ID)===id) return DB.maqManutencao[i]; } return null; }

function _maqMtPopSelects(){
  var sm=document.getElementById('maqMtFiltroMaq');
  if(sm && sm.options.length<=1){ DB.maquinas.slice().sort(function(a,b){return String(a.IDENTIFICACAO||'').localeCompare(String(b.IDENTIFICACAO||''),'pt-BR',{sensitivity:'base'})}).forEach(function(m){ var o=document.createElement('option'); o.value=String(m.ID); o.textContent=m.IDENTIFICACAO||('#'+m.ID); sm.appendChild(o); });
    var os=document.createElement('option'); os.value=MAQ_MT_SEM_MAQ; os.textContent='— Sem máquina (insumo) —'; sm.appendChild(os);
  }
  var sf=document.getElementById('maqMtFiltroFloresta');
  if(sf && sf.options.length<=1){ _maqOrdAlfa(BASE.localCarga).forEach(function(fl){ var o=document.createElement('option'); o.textContent=fl; sf.appendChild(o); }); }
}

// ==================== BUSCA POR TEXTO ====================
// "escrevo MANGUEIRA e aparece toda maquina que teve manutencao em mangueira".
// Procura em tudo que descreve o servico, inclusive NOS ITENS DA NOTA FISCAL: sem isso a
// busca perde caso real — "BICO P/MANGUEIRA 1/4" esta na nota de uma manutencao cujo
// servico digitado e so "4 pecas". Nao procura no nome da maquina de proposito: isso e o
// que o select ao lado faz, e os dois se combinam (filtra a maquina, escreve o termo).
//
// Acento e caixa nao importam (_nfNorm de js/nf-parse.js, o mesmo do importador de notas):
// quem escreve "oleo" acha "ÓLEO". Varias palavras = todas tem de aparecer, em qualquer
// ordem e em qualquer um dos campos.
function _maqMtNorm(t){ return (typeof _nfNorm==='function')?_nfNorm(t):String(t==null?'':t).toUpperCase(); }

// Itens de nota que pertencem a ESTA manutencao: os que a divisao da nota marcou com o id
// dela, mais os itens ainda nao divididos das notas do lancamento. Assim uma nota dividida
// entre duas maquinas nao faz a busca trazer a manutencao da outra.
function _maqMtItensDaNota(id){
  var alvo=String(id);
  var proprios=(DB.nfItens||[]).filter(function(i){ return String(i.MAQ_MANUTENCAO_ID)===alvo; });
  var docs=(typeof nfDocsDoLancamento==='function')?nfDocsDoLancamento('maq',id):[];
  var idsDoc={}; docs.forEach(function(d){ idsDoc[String(d.ID)]=true; });
  var soltos=(DB.nfItens||[]).filter(function(i){
    return idsDoc[String(i.DOCUMENTO_ID)] && (i.MAQ_MANUTENCAO_ID==null || i.MAQ_MANUTENCAO_ID==='');
  });
  return proprios.concat(soltos);
}

// Texto onde a busca procura, montado uma vez por linha e guardado no proprio registro
// (_mtBusca). A lista inteira tem poucas centenas de linhas, mas a busca roda a cada tecla
// digitada e o indice de itens de nota seria refeito em todas elas.
function _maqMtTextoBusca(r){
  if(r._mtBusca!=null) return r._mtBusca;
  var partes=[r.SERVICO, r.OBS, r.OFICINA_FORNECEDOR, r.TIPO];
  _maqMtItensDaNota(r.ID).forEach(function(i){ partes.push(i.DESCRICAO); partes.push(i.APELIDO); });
  var docs=(typeof nfDocsDoLancamento==='function')?nfDocsDoLancamento('maq',r.ID):[];
  docs.forEach(function(d){ partes.push(d.NUMERO); partes.push(d.EMITENTE_NOME); });
  r._mtBusca=_maqMtNorm(partes.filter(function(x){ return x!=null && x!==''; }).join(' | '));
  return r._mtBusca;
}

// Nao precisa invalidar: todo caminho que altera manutencao ou anexa nota chama
// loadFromSheets, que remonta DB.maqManutencao com objetos novos — o cache morre com os
// antigos. ATENCAO ao mexer nisto: se algum dia uma edicao passar a alterar a linha no
// lugar (como saveEdit faz com o cadastro), tem de zerar r._mtBusca ali, senao a busca
// continua respondendo pelo texto velho.

function _maqMtCasaBusca(r, termos){
  if(!termos.length) return true;
  var txt=_maqMtTextoBusca(r);
  for(var i=0;i<termos.length;i++){ if(txt.indexOf(termos[i])<0) return false; }
  return true;
}

// Recorte da aba: os seis filtros lidos da tela mais as linhas que passam por eles, já
// ordenadas (mais recente primeiro). A tabela e o relatório em PDF chamam esta mesma
// função — assim o papel nunca discorda do que a pessoa está vendo.
function _maqMtFiltrar(){
  var di=(document.getElementById('maqMtIni')||{}).value||'';
  var df=(document.getElementById('maqMtFim')||{}).value||'';
  var fMaq=(document.getElementById('maqMtFiltroMaq')||{}).value||'';
  var fFl=(document.getElementById('maqMtFiltroFloresta')||{}).value||'';
  var fTipo=(document.getElementById('maqMtFiltroTipo')||{}).value||'';
  var busca=(document.getElementById('maqMtBusca')||{}).value||'';
  var termos=_maqMtNorm(busca).split(/\s+/).filter(function(t){ return t; });
  var rows=DB.maqManutencao.filter(function(r){
    if(di && String(r.DATA||'')<di) return false;
    if(df && String(r.DATA||'')>df) return false;
    if(fMaq===MAQ_MT_SEM_MAQ){ if(_maqMtTemMaquina(r)) return false; }
    else if(fMaq && String(r.ID_MAQUINA)!==fMaq) return false;
    if(fTipo && (r.TIPO||'')!==fTipo) return false;
    if(fFl && maqFlorestaDoLancamento(r)!==fFl) return false;
    if(!_maqMtCasaBusca(r, termos)) return false;
    return true;
  });
  rows.sort(function(a,b){ return String(b.DATA||'').localeCompare(String(a.DATA||'')); });
  return {di:di,df:df,fMaq:fMaq,fFl:fFl,fTipo:fTipo,busca:busca,termos:termos,rows:rows};
}

function renderMaqManutTable(){
  var cont=document.getElementById('maqMtTableContainer'); if(!cont) return;
  _maqMtPopSelects();
  var admin=maqIsAdmin();
  var addBtn=document.getElementById('maqMtAddBtn'); if(addBtn) addBtn.style.display=maqCanLancar()?'inline-flex':'none';
  var nfeBtn=document.getElementById('maqNfeBtn'); if(nfeBtn) nfeBtn.style.display=maqCanLancar()?'inline-flex':'none';
  var F=_maqMtFiltrar(), rows=F.rows;
  var di=F.di, df=F.df, fMaq=F.fMaq, fFl=F.fFl, fTipo=F.fTipo, termos=F.termos;
  document.getElementById('maqMtCount').textContent=rows.length+(rows.length===1?' registro':' registros');
  // Totais ANTES do desenho da tabela: os cards do topo mostram o mesmo que o rodapé
  // (que só aparece depois de rolar até o fim) e continuam aparecendo com a lista vazia.
  var totPec=0, totMao=0, totTer=0, totGeral=0;
  rows.forEach(function(r){ totPec+=num(r.CUSTO_PECAS); totMao+=num(r.CUSTO_MAO_OBRA); totTer+=num(r.CUSTO_TERCEIROS); totGeral+=num(r.CUSTO_TOTAL); });
  _maqMtKpis(totPec,totMao,totTer,totGeral);
  if(!rows.length){ cont.innerHTML='<div style="padding:30px;text-align:center;color:var(--text2)">Nenhuma manutenção'+((di||df||fMaq||fFl||fTipo||termos.length)?' no filtro.':'.')+'</div>'; return; }
  var h='<table class="maq-table"><thead><tr><th>Data</th><th>Máquina</th><th>Tipo</th><th>Serviço</th><th>Floresta (auto)</th><th>Peças</th><th>M. obra</th><th>Terceiros</th><th>Total</th><th>Oficina</th><th style="text-align:center">Ações</th></tr></thead><tbody>';
  rows.forEach(function(r){
    var canEdit=admin||maqEhDono(r), acts='';
    if(canEdit) acts+='<span class="maq-act" title="Editar" onclick="openMaqManutModal(\''+r.ID+'\')">✏️</span> ';
    if(admin) acts+='<span class="maq-act" title="Excluir" onclick="openMaqManutDelete(\''+r.ID+'\')">🗑️</span>';
    if(!acts) acts='<span style="color:var(--text2)">—</span>';
    var tipoChip=r.TIPO==='Preventiva'?'<span class="maq-chip maq-chip-g">Preventiva</span>':(r.TIPO==='Corretiva'?'<span class="maq-chip maq-chip-y">Corretiva</span>':(r.TIPO==='Insumo'?'<span class="maq-chip maq-chip-b">Insumo</span>':'<span class="maq-chip maq-chip-gray">'+_maqEsc(r.TIPO||'-')+'</span>'));
    var fl=maqFlorestaDoLancamento(r);
    h+='<tr><td class="maq-mono">'+_maqEsc(formatDateBR(r.DATA))+'</td><td>'+(_maqMtTemMaquina(r)?_maqEsc(maqNome(r.ID_MAQUINA)):'<span style="color:var(--text2)">— insumo (fazenda)</span>')+'</td><td>'+tipoChip+'</td><td>'+_maqEsc(r.SERVICO||'-')+(typeof nfSeloNotas==='function'&&nfSeloNotas('maq',r.ID)?'<div style="margin-top:3px">'+nfSeloNotas('maq',r.ID)+'</div>':'')+'</td><td>'+(fl?_maqEsc(fl):'<span style="color:var(--text2)">— sem localização</span>')+'</td><td class="maq-mono">'+fmtR(num(r.CUSTO_PECAS))+'</td><td class="maq-mono">'+fmtR(num(r.CUSTO_MAO_OBRA))+'</td><td class="maq-mono">'+fmtR(num(r.CUSTO_TERCEIROS))+'</td><td class="maq-mono"><strong>'+fmtR(num(r.CUSTO_TOTAL))+'</strong></td><td>'+_maqEsc(r.OFICINA_FORNECEDOR||'-')+'</td><td style="text-align:center;white-space:nowrap">'+acts+'</td></tr>';
  });
  h+='</tbody><tfoot><tr style="font-weight:700;background:var(--surface2)"><td colspan="5" style="text-align:right">TOTAIS:</td><td class="maq-mono">'+fmtR(Math.round(totPec*100)/100)+'</td><td class="maq-mono">'+fmtR(Math.round(totMao*100)/100)+'</td><td class="maq-mono">'+fmtR(Math.round(totTer*100)/100)+'</td><td class="maq-mono">'+fmtR(Math.round(totGeral*100)/100)+'</td><td colspan="2"></td></tr></tfoot>';
  h+='</table>';
  cont.innerHTML=h;
}

// Cards de total da aba (mesmos números do rodapé da tabela, só no topo).
function _maqMtKpis(pec,mao,ter,tot){
  var el=document.getElementById('maqMtKpis'); if(!el) return;
  function r2(v){ return Math.round(v*100)/100; }
  el.innerHTML='<div class="kpi-row kpi-row-mini">'+
    _maqKpi('🧩',fmtR(r2(pec)),'Peças')+
    _maqKpi('🔧',fmtR(r2(mao)),'Mão de obra')+
    _maqKpi('🤝',fmtR(r2(ter)),'Terceiros')+
    _maqKpi('💰',fmtR(r2(tot)),'Total no filtro')+
    '</div>';
}

function _maqMtBuildForm(row){
  row=row||{};
  var mo='<option value="">— sem máquina (insumo p/ fazenda) —</option>';
  DB.maquinas.slice().sort(function(a,b){return String(a.IDENTIFICACAO||'').localeCompare(String(b.IDENTIFICACAO||''),'pt-BR',{sensitivity:'base'})}).forEach(function(m){ mo+='<option value="'+m.ID+'"'+(String(row.ID_MAQUINA)===String(m.ID)?' selected':'')+'>'+_maqEsc(m.IDENTIFICACAO||('#'+m.ID))+'</option>'; });
  var to='<option value="">—</option>';
  MAQ_MANUT_TIPOS.forEach(function(t){ to+='<option'+(String(row.TIPO)===t?' selected':'')+'>'+t+'</option>'; });
  var fo='<option value="">— automático (pela localização) —</option>';
  _maqOrdAlfa(locaisFiltrados(BASE.localCarga,'Ativos')).forEach(function(fl){ fo+='<option'+(String(row.FLORESTA_OPC)===String(fl)?' selected':'')+'>'+_maqEsc(fl)+'</option>'; });
  if(row.FLORESTA_OPC && locaisFiltrados(BASE.localCarga,'Ativos').indexOf(row.FLORESTA_OPC)===-1) fo+='<option selected>'+_maqEsc(row.FLORESTA_OPC)+' (inativo)</option>';
  var dataVal=row.DATA||new Date().toISOString().slice(0,10);
  var pecVal=(row.CUSTO_PECAS!=null&&row.CUSTO_PECAS!=='')?fmt(num(row.CUSTO_PECAS),2):'';
  var maoVal=(row.CUSTO_MAO_OBRA!=null&&row.CUSTO_MAO_OBRA!=='')?fmt(num(row.CUSTO_MAO_OBRA),2):'';
  var terVal=(row.CUSTO_TERCEIROS!=null&&row.CUSTO_TERCEIROS!=='')?fmt(num(row.CUSTO_TERCEIROS),2):'';
  var horVal=(row.HORIMETRO!=null&&row.HORIMETRO!=='')?num(row.HORIMETRO):'';
  var kmVal=(row.KM!=null&&row.KM!=='')?num(row.KM):'';
  return ''+
    '<div class="form-group"><label>Data *</label><input id="mmt_data" type="date" value="'+_maqEsc(dataVal)+'"></div>'+
    '<div class="form-group"><label>Máquina *</label><select id="mmt_maq" onchange="_maqMtToggleLeitura()">'+mo+'</select></div>'+
    '<div class="form-group"><label>Tipo *</label><select id="mmt_tipo">'+to+'</select></div>'+
    '<div class="form-group" style="grid-column:1/-1"><label>Serviço executado *</label><input id="mmt_serv" type="text" value="'+_maqEsc(row.SERVICO||'')+'" placeholder="ex: troca de óleo e filtros"></div>'+
    '<div class="form-group" id="mmt_horGrp"><label>Horímetro (h)</label><input id="mmt_hor" type="number" step="0.1" value="'+_maqEsc(horVal)+'"></div>'+
    '<div class="form-group" id="mmt_kmGrp"><label>KM</label><input id="mmt_km" type="number" step="1" value="'+_maqEsc(kmVal)+'"></div>'+
    '<div class="form-group"><label>Custo peças (R$)</label><input id="mmt_pec" type="text" inputmode="decimal" value="'+_maqEsc(pecVal)+'"></div>'+
    '<div class="form-group"><label>Mão de obra (R$)</label><input id="mmt_mao" type="text" inputmode="decimal" value="'+_maqEsc(maoVal)+'"></div>'+
    '<div class="form-group"><label>Terceiros (R$)</label><input id="mmt_ter" type="text" inputmode="decimal" value="'+_maqEsc(terVal)+'"></div>'+
    '<div class="form-group"><label>Custo total</label><input id="mmt_tot" type="text" value="" readonly style="background:var(--surface2);font-weight:600"></div>'+
    '<div class="form-group"><label>Oficina / Fornecedor</label><input id="mmt_ofic" type="text" value="'+_maqEsc(row.OFICINA_FORNECEDOR||'')+'"></div>'+
    '<div class="form-group"><label id="mmt_flLabel">Floresta (opcional)</label><select id="mmt_flopc">'+fo+'</select></div>'+
    '<div class="form-group" style="grid-column:1/-1"><label>Observação</label><input id="mmt_obs" type="text" value="'+_maqEsc(row.OBS||'')+'"></div>';
}
function _maqMtToggleLeitura(){
  var maq=document.getElementById('mmt_maq').value;
  var hor=document.getElementById('mmt_horGrp'), km=document.getElementById('mmt_kmGrp');
  var lab=document.getElementById('mmt_flLabel');
  if(lab) lab.textContent=maq?'Floresta (opcional)':'Floresta * (obrigatória sem máquina)';
  // sem máquina não há horímetro/km para registrar
  if(!maq){ hor.style.display='none'; km.style.display='none'; return; }
  var met=maqMetrica(maq);
  if(!met){ hor.style.display=''; km.style.display=''; return; }
  hor.style.display=(met==='HORIMETRO'||met==='AMBOS')?'':'none';
  km.style.display=(met==='KM'||met==='AMBOS')?'':'none';
}
function _maqMtCalcTotal(){
  var t=num(document.getElementById('mmt_pec').value)+num(document.getElementById('mmt_mao').value)+num(document.getElementById('mmt_ter').value);
  document.getElementById('mmt_tot').value=fmtR(Math.round(t*100)/100);
}
function openMaqManutModal(id){
  _maqMtEditId=(id!==undefined&&id!==null&&id!=='')?String(id):null;
  var row=_maqMtEditId?findManutById(_maqMtEditId):{};
  if(_maqMtEditId){
    if(!row){ showToast('Registro não encontrado',true); return; }
    if(!maqIsAdmin() && !maqEhDono(row)){ showToast('❌ Você só pode editar os seus próprios lançamentos',true); return; }
  } else if(!maqCanLancar()){ showToast('Sem permissão',true); return; }
  document.getElementById('maqMtModalTitle').textContent=_maqMtEditId?'✏️ Editar Manutenção':'🔧 Nova Manutenção';
  var aud=document.getElementById('maqMtAudit');
  if(_maqMtEditId){ aud.innerHTML=_maqAuditTxt(row); aud.style.display=''; } else { aud.style.display='none'; }
  document.getElementById('maqMtModalGrid').innerHTML=_maqMtBuildForm(row);
  mascaraNumero(document.getElementById('mmt_pec'),6,2);
  mascaraNumero(document.getElementById('mmt_mao'),6,2);
  mascaraNumero(document.getElementById('mmt_ter'),6,2);
  document.getElementById('mmt_pec').addEventListener('input',_maqMtCalcTotal);
  document.getElementById('mmt_mao').addEventListener('input',_maqMtCalcTotal);
  document.getElementById('mmt_ter').addEventListener('input',_maqMtCalcTotal);
  _maqMtToggleLeitura();
  _maqMtCalcTotal();
  document.getElementById('maqMtModalOverlay').classList.add('show');
}
function closeMaqManutModal(){ document.getElementById('maqMtModalOverlay').classList.remove('show'); _maqMtEditId=null; }
function salvarManutMaq(){
  var maq=document.getElementById('mmt_maq').value;
  var data=document.getElementById('mmt_data').value;
  var tipo=document.getElementById('mmt_tipo').value;
  var serv=document.getElementById('mmt_serv').value.trim();
  var flopc=document.getElementById('mmt_flopc').value;
  // máquina é opcional (insumo a granel), mas o lançamento precisa cair em algum lugar
  if(!maq && !flopc){ showToast('Sem máquina, informe a floresta',true); return; }
  if(!data){ showToast('Informe a data',true); return; }
  if(!tipo){ showToast('Selecione o tipo',true); return; }
  if(!serv){ showToast('Descreva o serviço',true); return; }
  var horVis=document.getElementById('mmt_horGrp').style.display!=='none';
  var kmVis=document.getElementById('mmt_kmGrp').style.display!=='none';
  var horEl=document.getElementById('mmt_hor'), kmEl=document.getElementById('mmt_km');
  var row={
    DATA:data, ID_MAQUINA:maq, TIPO:tipo, SERVICO:serv,
    HORIMETRO:(horVis && horEl.value!=='')?num(horEl.value):'',
    KM:(kmVis && kmEl.value!=='')?num(kmEl.value):'',
    CUSTO_PECAS:num(document.getElementById('mmt_pec').value),
    CUSTO_MAO_OBRA:num(document.getElementById('mmt_mao').value),
    CUSTO_TERCEIROS:num(document.getElementById('mmt_ter').value),
    OFICINA_FORNECEDOR:document.getElementById('mmt_ofic').value.trim(),
    FLORESTA_OPC:flopc,
    OBS:document.getElementById('mmt_obs').value.trim()
  };
  var btn=document.getElementById('maqMtSalvarBtn'); if(btn){ btn.disabled=true; btn.textContent='Salvando...'; }
  function done(ok,res){
    if(btn){ btn.disabled=false; btn.textContent='💾 Salvar'; }
    if(!ok){ showToast('❌ Erro: '+((res&&res.error)||'desconhecido'),true); return; }
    showToast('✅ Manutenção salva!');
    closeMaqManutModal();
    loadFromSheets(function(){ if(document.getElementById('pageMaquinarios').classList.contains('active')) renderMaqManutTable(); });
  }
  if(_maqMtEditId) saveToSheets('updateManutMaq',{id:_maqMtEditId,row:row},done);
  else { row.USUARIO=currentUserData?currentUserData.nome:''; saveToSheets('addManutMaq',row,done); }
}
function openMaqManutDelete(id){
  if(!maqIsAdmin()){ showToast('Apenas ADMIN pode excluir',true); return; }
  var r=findManutById(id); if(!r){ showToast('Registro não encontrado',true); return; }
  _maqMtDelId=String(id);
  document.getElementById('maqMtDelDetails').innerHTML='<div><strong>Máquina:</strong> '+(_maqMtTemMaquina(r)?_maqEsc(maqNome(r.ID_MAQUINA)):('— insumo · '+_maqEsc(r.FLORESTA_OPC||'sem fazenda')))+'</div><div><strong>Serviço:</strong> '+_maqEsc(r.SERVICO||'-')+'</div><div><strong>Total:</strong> '+fmtR(num(r.CUSTO_TOTAL))+'</div>'+(typeof nfAvisoExclusao==='function'?nfAvisoExclusao('maq',id):'');
  document.getElementById('maqMtDelOverlay').classList.add('show');
}
function closeMaqManutDelete(){ document.getElementById('maqMtDelOverlay').classList.remove('show'); _maqMtDelId=null; }
function confirmMaqManutDelete(){
  if(!_maqMtDelId) return;
  var btn=document.getElementById('maqMtDelBtn'); if(btn){ btn.disabled=true; btn.textContent='Excluindo...'; }
  saveToSheets('deleteManutMaq',{id:_maqMtDelId},function(ok,res){
    if(btn){ btn.disabled=false; btn.textContent='🗑️ Excluir'; }
    if(!ok){ showToast('❌ Erro: '+((res&&res.error)||'desconhecido'),true); return; }
    showToast('✅ Manutenção excluída');
    closeMaqManutDelete();
    loadFromSheets(function(){ if(document.getElementById('pageMaquinarios').classList.contains('active')) renderMaqManutTable(); });
  });
}

// ==================== RELATÓRIO EM PDF DAS MANUTENÇÕES ====================
// Mesma folha do relatório de Abastecimentos: retrato, cabeçalho verde com logo, filtros
// aplicados, uma linha de cards e a tabela (_maqRelCabecalho/_maqRelCards/_maqRelFechar
// vivem em js/maq-abastecimento.js e são compartilhados). O recorte sai de _maqMtFiltrar(),
// o mesmo da tela, então o papel lista exatamente as manutenções que estão filtradas.
// Observação fica fora: em retrato não cabe uma 11ª coluna de texto livre sem apertar as
// outras — o mesmo critério do relatório de abastecimento.
function _maqMtRelFiltrosTxt(F){
  var fl=[];
  if(F.di||F.df) fl.push('Período: '+(F.di?formatDateBR(F.di):'(início)')+' até '+(F.df?formatDateBR(F.df):'(hoje)'));
  if(F.fFl) fl.push('Floresta: '+F.fFl);
  if(F.fMaq) fl.push('Máquina: '+(F.fMaq===MAQ_MT_SEM_MAQ?'sem máquina (insumo)':maqNome(F.fMaq)));
  if(F.fTipo) fl.push('Tipo: '+F.fTipo);
  // a busca entra no cabeçalho porque muda MUITO o que a tabela mostra: sem isso o papel
  // sai com uma lista curta e nada explicando por quê
  if(F.busca) fl.push('Busca: "'+F.busca+'"');
  return fl.join(' · ')||'Todos os períodos · todas as máquinas';
}

// Nome para agrupar e exibir: insumo comprado a granel não pertence a uma máquina, e
// maqNome(null) devolveria "#null".
function _maqMtNomeMaquina(r){
  return _maqMtTemMaquina(r)?maqNome(r.ID_MAQUINA):'— insumo (fazenda) —';
}

function exportMaqManutPDF(){
  // a janela abre já no clique: se esperar o processamento, o navegador bloqueia calado
  var win=window.open('','_blank');
  if(!win){ showToast('Seu navegador bloqueou a janela do PDF. Permita pop-ups para este site.',true); return; }

  var F=_maqMtFiltrar(), rows=F.rows;
  var tPec=0, tMao=0, tTer=0, tGer=0, semCusto=0, porMaq={};
  rows.forEach(function(r){
    var pec=num(r.CUSTO_PECAS), mao=num(r.CUSTO_MAO_OBRA), ter=num(r.CUSTO_TERCEIROS), tot=num(r.CUSTO_TOTAL);
    tPec+=pec; tMao+=mao; tTer+=ter; tGer+=tot;
    if(tot<=0) semCusto++;
    // agrupa pelo ID, não pelo nome: duas máquinas cadastradas com a mesma identificação
    // virariam uma só linha no resumo. As de insumo caem todas na chave __SEM__.
    var idm=_maqMtTemMaquina(r)?String(r.ID_MAQUINA):MAQ_MT_SEM_MAQ;
    if(!porMaq[idm]) porMaq[idm]={nome:_maqMtNomeMaquina(r),n:0,pec:0,mao:0,ter:0,tot:0};
    var g=porMaq[idm]; g.n++; g.pec+=pec; g.mao+=mao; g.ter+=ter; g.tot+=tot;
  });
  var maqs=Object.keys(porMaq).sort(function(a,b){ return porMaq[b].tot-porMaq[a].tot; });

  var html=_maqRelCabecalho('Relatório de Manutenções — Maquinários',_maqMtRelFiltrosTxt(F));
  html+=_maqRelCards([
    ['🔧',String(rows.length),rows.length===1?'Manutenção':'Manutenções'],
    ['🧩','R$'+numBR(tPec,2),'Peças'],
    ['🛠️','R$'+numBR(tMao,2),'Mão de obra'],
    ['🤝','R$'+numBR(tTer,2),'Terceiros'],
    ['💰','R$'+numBR(tGer,2),'Total'],
    ['🚜',String(maqs.length),maqs.length===1?'Máquina':'Máquinas']
  ]);

  if(!rows.length){
    html+='<p style="padding:20px;text-align:center;color:#888">Nenhuma manutenção encontrada para os filtros aplicados.</p>';
    _maqRelFechar(win,html); return;
  }

  // Resumo por máquina só quando há mais de uma: com uma só, repetiria os cards de cima.
  if(maqs.length>1){
    html+='<h2>Resumo por máquina</h2>';
    html+='<table><colgroup><col style="width:30%"><col style="width:9%"><col style="width:13%"><col style="width:13%"><col style="width:13%"><col style="width:13%"><col style="width:9%"></colgroup>';
    html+='<thead><tr><th>Máquina</th><th>Manut.</th><th>Peças</th><th>M. obra</th><th>Terceiros</th><th>Total</th><th>% do Total</th></tr></thead><tbody>';
    maqs.forEach(function(idm){
      var g=porMaq[idm], pct=tGer>0?(g.tot/tGer*100):0;
      html+='<tr><td class="esq">'+_maqEsc(g.nome)+'</td>'+
        '<td class="num">'+g.n+'</td>'+
        '<td class="num">R$'+numBR(g.pec,2)+'</td>'+
        '<td class="num">R$'+numBR(g.mao,2)+'</td>'+
        '<td class="num">R$'+numBR(g.ter,2)+'</td>'+
        '<td class="num">R$'+numBR(g.tot,2)+'</td>'+
        '<td class="num">'+numBR(pct,1)+'%</td></tr>';
    });
    html+='</tbody><tfoot><tr><td class="esq">TOTAL</td>'+
      '<td class="num">'+rows.length+'</td>'+
      '<td class="num">R$'+numBR(tPec,2)+'</td>'+
      '<td class="num">R$'+numBR(tMao,2)+'</td>'+
      '<td class="num">R$'+numBR(tTer,2)+'</td>'+
      '<td class="num">R$'+numBR(tGer,2)+'</td>'+
      '<td class="num">100,0%</td></tr></tfoot></table>';
  }

  html+='<h2>Manutenções lançadas</h2>';
  html+='<table><colgroup><col style="width:7.5%"><col style="width:13%"><col style="width:8.5%"><col style="width:19%">'+
        '<col style="width:11%"><col style="width:8%"><col style="width:8%"><col style="width:8%"><col style="width:9%"><col style="width:12%"></colgroup>';
  html+='<thead><tr><th>Data</th><th>Máquina</th><th>Tipo</th><th>Serviço</th><th>Floresta</th><th>Peças</th><th>M. obra</th><th>Terceiros</th><th>Total</th><th>Oficina</th></tr></thead><tbody>';
  rows.forEach(function(r){
    var fl=maqFlorestaDoLancamento(r);
    html+='<tr><td>'+formatDateBR(r.DATA)+'</td>'+
      '<td class="esq">'+_maqEsc(_maqMtNomeMaquina(r))+'</td>'+
      '<td>'+_maqEsc(r.TIPO||'-')+'</td>'+
      '<td class="esq">'+_maqEsc(r.SERVICO||'-')+'</td>'+
      '<td class="esq">'+(fl?_maqEsc(fl):'—')+'</td>'+
      '<td class="num">'+(num(r.CUSTO_PECAS)?'R$'+numBR(num(r.CUSTO_PECAS),2):'-')+'</td>'+
      '<td class="num">'+(num(r.CUSTO_MAO_OBRA)?'R$'+numBR(num(r.CUSTO_MAO_OBRA),2):'-')+'</td>'+
      '<td class="num">'+(num(r.CUSTO_TERCEIROS)?'R$'+numBR(num(r.CUSTO_TERCEIROS),2):'-')+'</td>'+
      '<td class="num">'+(num(r.CUSTO_TOTAL)?'R$'+numBR(num(r.CUSTO_TOTAL),2):'-')+'</td>'+
      '<td class="esq">'+_maqEsc(r.OFICINA_FORNECEDOR||'-')+'</td></tr>';
  });
  html+='</tbody><tfoot><tr><td class="esq" colspan="5">TOTAIS</td>'+
    '<td class="num">R$'+numBR(tPec,2)+'</td>'+
    '<td class="num">R$'+numBR(tMao,2)+'</td>'+
    '<td class="num">R$'+numBR(tTer,2)+'</td>'+
    '<td class="num">R$'+numBR(tGer,2)+'</td>'+
    '<td></td></tr></tfoot></table>';

  if(semCusto>0){
    html+='<div class="aviso">⚠️ '+semCusto+' manutenção(ões) sem custo lançado. Aparecem na lista, '+
          'mas não somam nos totais deste relatório.</div>';
  }
  html+='<div class="foot">'+rows.length+' manutenção(ões) · '+maqs.length+' máquina(s) · R$'+numBR(tGer,2)+'</div>';

  _maqRelFechar(win,html);
}

// ===== FIM MÓDULO MAQUINÁRIOS (parte 4) =====

