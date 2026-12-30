// ============================================================
// ===== RELATÓRIO EM PDF — Fechamentos e Pagamentos ==========
// Mesmo caminho de js/utils.js: monta um HTML limpo e abre a caixa de
// impressão, onde a pessoa escolhe "Salvar como PDF". Mesma logo (PDF_LOGO do
// utils), mesma família Barlow, mesmo cabeçalho.
//
// RETRATO, por decisão registrada: relatório novo nasce em retrato. Por isso a
// tabela do papel tem 10 colunas e não as 13 da tela — status e dias viram uma
// coluna, data e valor do recebimento viram outra.
// ============================================================
(function(){
"use strict";
// O módulo da tela expõe o que o relatório precisa; nada aqui remexe no estado.
function E(){ return window.fcEstado(); }
function unidadeDe(l){ return E().unidadeDe(l); }
function diasInfo(f,hoje){ return E().diasInfo(f,hoje); }
function descontoDe(f){ return E().descontoDe(f); }
function brl(v){ return E().brl(v); }
function qtd(v){ return E().qtd(v); }
function pct(v){ return E().pct(v); }
function esc(v){ return E().esc(v); }
function MOTIVO_CURTO_DE(m){ return E().MOTIVO_CURTO[m]||m; }

/* O CSS do papel. Documento à parte, então nada aqui conversa com o
   css/styles.css do sistema: o relatório é branco, impresso. */
function pdfCSS(){
  var brd = '#cccccc';
  var c = '';
  c += '*{margin:0;padding:0;box-sizing:border-box}';
  c += 'body{font-family:"Barlow",sans-serif;background:#ffffff;color:#111111;padding:20px 26px}';
  c += '.pdf-header{display:flex;justify-content:space-between;align-items:center;padding-bottom:10px;border-bottom:2px solid ' + brd + ';margin-bottom:12px}';
  c += '.pdf-marca{font-family:"Barlow Condensed",sans-serif;font-size:16px;font-weight:700;color:#1a4a2e;letter-spacing:.5px}';
  c += '.pdf-sub{font-size:9px;color:#555555}';
  c += '.pdf-tit{font-family:"Barlow Condensed",sans-serif;font-size:13px;font-weight:600}';
  c += '.pdf-aviso{font-size:9px;color:#8a6d00;background:#fff8e1;border:1px solid #e8d79a;border-radius:6px;padding:6px 9px;margin-bottom:10px;line-height:1.5}';
  c += '.pdf-filtros{font-size:10px;color:#555555;margin-bottom:10px;line-height:1.6}';
  c += '.kpi-row{display:grid;grid-template-columns:repeat(5,1fr);gap:7px;margin-bottom:14px}';
  c += '.kpi-card{background:#f8f9fa;border:1px solid ' + brd + ';border-radius:7px;padding:7px 9px;page-break-inside:avoid}';
  c += '.kpi-label{font-size:7.5px;text-transform:uppercase;letter-spacing:.05em;color:#555555;margin-bottom:3px}';
  c += '.kpi-value{font-family:"Barlow Condensed",sans-serif;font-size:17px;font-weight:700;line-height:1.1}';
  c += '.kpi-sub{font-size:7.5px;color:#666666;margin-top:2px;line-height:1.35}';
  c += '.sec{font-family:"Barlow Condensed",sans-serif;font-size:13px;font-weight:600;margin:14px 0 5px;page-break-after:avoid}';
  c += '.sec-nota{font-size:8.5px;color:#666666;margin-bottom:5px;line-height:1.5}';
  c += 'table{width:100%;border-collapse:collapse;font-size:8px}';
  c += 'th{text-align:left;font-size:7px;text-transform:uppercase;letter-spacing:.04em;color:#555555;border-bottom:1px solid ' + brd + ';padding:4px 4px;font-weight:600}';
  c += 'td{padding:3px 4px;border-bottom:1px solid #eeeeee;white-space:nowrap}';
  c += 'td.q{white-space:normal;overflow-wrap:anywhere}';   // local é texto livre: pode quebrar
  c += '.num{text-align:right;font-variant-numeric:tabular-nums}';
  c += 'tfoot td{border-top:1.5px solid #999999;border-bottom:none;font-weight:700;padding-top:5px}';
  c += 'tr{page-break-inside:avoid}';
  c += 'thead{display:table-header-group}';
  c += '.v{color:#1a7f2e}.r{color:#b3261e}.y{color:#8a6d00}.m{color:#777777}';
  c += '.graf-grid{display:grid;grid-template-columns:1fr 1.5fr;gap:10px;margin-top:6px;page-break-inside:avoid}';
  c += '.graf{border:1px solid ' + brd + ';border-radius:7px;padding:8px}';
  c += '.graf h4{font-family:"Barlow Condensed",sans-serif;font-size:11px;font-weight:600;margin-bottom:5px}';
  c += '.graf img{width:100%;height:auto;display:block}';
  c += '.graf-falta{font-size:9px;color:#8a6d00;background:#fff8e1;border:1px dashed #e8d79a;border-radius:6px;padding:14px 10px;text-align:center;line-height:1.5}';
  c += '.rodape{margin-top:14px;padding-top:7px;border-top:1px solid ' + brd + ';font-size:8px;color:#777777;line-height:1.6}';
  return c;
}

/* Os gráficos do papel são os da tela, capturados como imagem.

   Duas armadilhas, as duas já custaram um relatório sem gráfico nenhum:

   1. TEMA. No escuro sairiam com texto claro sobre papel branco. Por isso a
      captura acontece com o tema claro ligado por um instante, e volta.

   2. ANIMAÇÃO. Recém-criado, o Chart.js NÃO pintou o canvas ainda: ele registra
      a animação inicial e pinta no próximo quadro. Pior, enquanto houver animação
      registrada, `render()` nem chama `draw()` — e `update('none')` sozinho não
      resolve, porque não cancela as animações que já estavam na fila. O canvas
      ficava em branco e o PNG saía transparente. Por isso: stop() para tirar da
      fila, update('none') e draw() para pintar agora, e ainda uma conferência de
      tamanho — PNG de canvas vazio é minúsculo — com nova tentativa no quadro
      seguinte.

   Devolve {cConc:..., cEvol:...} com a imagem, ou com o motivo da falta em
   `erro`, que o papel imprime: gráfico sumido sem explicação foi o que deu
   trabalho da primeira vez. */
function quadro() {
  return new Promise(function (ok) {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(function () { setTimeout(ok, 0); });
    else setTimeout(ok, 16);
  });
}

async function capturarGrafico(id) {
  var ch = E().charts[id];
  if (!ch) return { erro: 'Este gráfico não está na tela com os filtros atuais.' };
  for (var tentativa = 0; tentativa < 3; tentativa++) {
    try {
      ch.stop();              // tira da fila de animação
      ch.update('none');      // recalcula sem animar
      ch.draw();              // pinta AGORA, síncrono
      var img = ch.canvas.toDataURL('image/png');
      if (img && img.length > 5000) return { img: img };
    } catch (e) {
      return { erro: 'Não foi possível capturar o gráfico (' + (e && e.message ? e.message : e) + ').' };
    }
    await quadro();
  }
  return { erro: 'O gráfico ainda estava em branco na hora da captura.' };
}

async function pdfGraficos() {
  if (typeof Chart === 'undefined') return { cConc: { erro: 'Biblioteca de gráficos não carregou.' },
                                             cEvol: { erro: 'Biblioteca de gráficos não carregou.' } };
  var out = {};
  out.cConc = await capturarGrafico('fcCharConc');
  out.cEvol = await capturarGrafico('fcCharEvol');
  return out;
}

function pdfFiltrosTxt() {
  var U = E().ultima;
  var NOME = { atrasado: 'somente atrasados', vencer: 'somente a vencer', pago: 'somente pagos', parcial: 'somente parciais' };
  return ['<b>Vencimento</b> de ' + FECH.dataBR(U.de) + ' a ' + FECH.dataBR(U.ate),
          '<b>Local</b>: ' + (U.loc || 'todos'),
          '<b>Status</b>: ' + (U.status ? NOME[U.status] : 'todos')].join(' &nbsp;·&nbsp; ');
}

/* Uma linha da tabela do papel. Junta o que na tela são duas colunas, para o
   relatório caber em retrato. */
function pdfLinha(f, hoje) {
  var un = unidadeDe(f.local), di = diasInfo(f, hoje), st = f._st, p = f._pago;
  var desc = descontoDe(f);
  // No papel a falta do parcial precisa estar ao lado do valor recebido: sem
  // ela a linha diz "Parcial" e mostra um valor, sem dizer parcial de quanto.
  var falta = (st.k === 'parcial') ? E().faltaDe(f) : null;
  var cls = st.k === 'pago' ? 'v' : (st.k === 'atrasado' ? 'r' : (st.k === 'parcial' ? 'y' : 'm'));
  var t = '<tr>';
  t += '<td class="q">' + esc(f.local) + '</td>';
  t += '<td>' + esc(f.rotulo) + (f.fim > hoje ? ' (aberta)' : '') + '</td>';
  t += '<td>' + FECH.dataBR(f.pagamento) + '</td>';
  t += '<td class="num">' + f._ex.viagens + '</td>';
  t += '<td class="num">' + qtd(f._ex.quantidade) + ' ' + un + '</td>';
  t += '<td class="num">' + (f.preco != null ? brl(f.preco) : '<span class="y">sem preço</span>') + '</td>';
  t += '<td class="num">' + (f._valor != null ? brl(f._valor) : '—') + '</td>';
  t += '<td class="num">' + (desc > 0
    ? '<span class="y">-' + brl(desc) + (f._baixa && f._baixa.motivo ? ' ' + MOTIVO_CURTO_DE(f._baixa.motivo) : '') + '</span>'
    : '—') + '</td>';
  t += '<td class="' + cls + '">' + st.t + (di.txt && di.txt !== '—' ? ' · ' + di.txt : '') + '</td>';
  t += '<td class="num">' + (p
    ? FECH.dataBR(p.data) + '<br>' + brl(p.valor) +
      (falta != null ? '<br><span class="y" style="font-size:7px">faltam ' + brl(falta) + '</span>' : '')
    : '—') + '</td>';
  t += '</tr>';
  return t;
}

/* O corpo do relatório, sem <html> em volta: serve tanto à janela nova quanto à
   camada sobre a página. */
async function pdfCorpo() {
  var U = E().ultima;
  var a = U.apur, lista = U.lista, hoje = U.hoje;
  var agora = new Date();
  var pmrPrev = a.nPrazo ? a.somaPrazoPrev / a.nPrazo : 0;
  var pmrReal = a.nPrazo ? a.somaPrazoReal / a.nPrazo : 0;
  var atrasoMedio = a.nPrazo ? a.somaAtraso / a.nPrazo : 0;

  var h = '';
  h += '<div class="pdf-header">';
  h += '<div style="display:flex;align-items:center;gap:12px">';
  h += '<img src="' + PDF_LOGO + '" style="height:40px;width:auto;object-fit:contain" alt="">';
  h += '<div><div class="pdf-marca">BIOMASSA CHAPARINI</div><div class="pdf-sub">Sistema de Gestão de Frota</div></div></div>';
  h += '<div style="text-align:right"><div class="pdf-tit">Fechamentos e Pagamentos</div>';
  h += '<div class="pdf-sub" style="margin-top:2px">Gerado em ' + agora.toLocaleDateString('pt-BR') + ' às ' + agora.toLocaleTimeString('pt-BR') + '</div></div></div>';

  h += '<div class="pdf-filtros"><b>Filtros aplicados:</b> ' + pdfFiltrosTxt() + '</div>';

  // ---- KPIs, os mesmos cinco da tela ----
  function card(l, v, s, c) {
    return '<div class="kpi-card"><div class="kpi-label">' + l + '</div><div class="kpi-value ' + (c || '') + '">' + v + '</div><div class="kpi-sub">' + s + '</div></div>';
  }
  h += '<div class="kpi-row">';
  h += card('Valor recebido', brl(a.recebido), a.nPago + ' pago' + (a.nPago === 1 ? '' : 's') +
    (a.nParcial ? ' + ' + a.nParcial + ' parcial' + (a.nParcial === 1 ? '' : 'is') : ''), 'v');
  h += card('Valor atrasado', brl(a.atrasado), a.nAtrasado + ' vencido' + (a.nAtrasado === 1 ? '' : 's'), 'r');
  h += card('Valor a receber', brl(a.aReceber), a.nAReceber + ' no prazo', '');
  h += card('Prazo médio', a.nPrazo ? Math.round(pmrReal) + ' dias' : '—',
    a.nPrazo ? ('prometido ' + Math.round(pmrPrev) + ' · ' + (atrasoMedio >= 0 ? '+' : '') + atrasoMedio.toFixed(1) + ' de atraso') : 'sem pagamento', atrasoMedio > 2 ? 'y' : '');
  h += card('Desconto de umidade', brl(a.descUmidade),
    a.descTotal > 0.01 ? ('de ' + brl(a.descTotal) + ' no total') : 'nenhum lançado', 'y');
  h += '</div>';

  // ---- fechamentos ----
  h += '<div class="sec">Fechamentos (' + lista.length + ')</div>';
  h += '<div class="sec-nota">O intervalo acima recorta a <b>data de vencimento</b>. O período de entregas de cada linha ' +
    'está na coluna Fechamento.</div>';
  h += '<table><thead><tr>' +
    '<th>Local</th><th>Fechamento</th><th>Vencimento</th><th class="num">Viag.</th><th class="num">Quantidade</th>' +
    '<th class="num">Preço</th><th class="num">Valor previsto</th><th class="num">Desconto</th><th>Status</th>' +
    '<th class="num">Recebido</th></tr></thead><tbody>';
  if (!lista.length) {
    h += '<tr><td colspan="10" style="text-align:center;padding:14px;color:#777">Nenhum fechamento vence neste intervalo.</td></tr>';
  } else {
    lista.forEach(function (f) { h += pdfLinha(f, hoje); });
  }
  h += '</tbody>';
  if (lista.length) {
    // Previsto soma TODOS os fechamentos; recebido, só os pagos. Somar as duas
    // colunas lado a lado sem dizer isso faz parecer perda o que é só dinheiro
    // no caminho — por isso a célula diz "(só os pagos)" e vem a composição abaixo.
    h += '<tfoot><tr><td colspan="6">Total de ' + lista.length + ' fechamento' + (lista.length === 1 ? '' : 's') + '</td>' +
      '<td class="num">' + brl(a.faturado) + '</td>' +
      '<td class="num y">' + (a.descTotal > 0.01 ? '-' + brl(a.descTotal) : '—') + '</td>' +
      '<td></td><td class="num v">' + brl(a.recebido) + '<br><span style="font-weight:400;font-size:7px;color:#666">pagos e parciais</span></td></tr></tfoot>';
  }
  h += '</table>';
  if (lista.length) {
    h += '<div class="sec-nota" style="margin-top:5px">Dos <b>' + brl(a.faturado) + '</b> previstos no período: ' +
      '<span class="v"><b>' + brl(a.recebido) + '</b> já recebidos</span> · ' +
      '<span class="r"><b>' + brl(a.atrasado) + '</b> atrasados</span> · ' +
      '<b>' + brl(a.aReceber) + '</b> ainda no prazo' +
      (a.nParcial ? ' · <span class="y">' + brl(a.faltaParcial) + ' a completar em ' + a.nParcial + ' pagamento' + (a.nParcial === 1 ? '' : 's') + ' parcia' + (a.nParcial === 1 ? 'l' : 'is') + '</span>' : '') +
      (a.descTotal > 0.01 ? ' · <span class="y"><b>' + brl(a.descTotal) + '</b> de desconto lançado</span>' : '') +
      (a.semPreco ? ' · <span class="y">' + a.semPreco + ' sem preço cadastrado</span>' : '') +
      '. Atrasado e a receber já estão líquidos do desconto.</div>';
  }

  // ---- quem paga bem e quem paga mal ----
  var ls = Object.keys(a.porLocal).map(function (k) { return a.porLocal[k]; })
    .filter(function (L) { return L.nPago > 0; })
    .sort(function (x, y) { return (y.somaAtraso / y.nPago) - (x.somaAtraso / x.nPago); });
  h += '<div class="sec">Quem paga bem e quem paga mal</div>';
  h += '<div class="sec-nota">Ordenado do pior para o melhor pagador. O recebido é comparado com o líquido esperado ' +
    '(previsto menos desconto lançado) dos mesmos fechamentos já pagos.</div>';
  h += '<table><thead><tr><th>Local</th><th class="num">Pagos</th><th class="num">Prazo prometido</th>' +
    '<th class="num">Prazo real</th><th class="num">Atraso médio</th><th class="num">Líquido esperado</th>' +
    '<th class="num">Recebido</th><th class="num">Diferença</th><th class="num">Desc. umidade</th></tr></thead><tbody>';
  if (!ls.length) {
    h += '<tr><td colspan="9" style="text-align:center;padding:14px;color:#777">Nenhum pagamento registrado no período.</td></tr>';
  } else {
    ls.forEach(function (L) {
      var prev = L.somaPrazoPrev / L.nPago, real = L.somaPrazoReal / L.nPago, atr = L.somaAtraso / L.nPago;
      var dif = L.recebido - L.liquidoPago;
      h += '<tr><td class="q">' + esc(L.local) + '</td>';
      h += '<td class="num">' + L.nPago + '</td>';
      h += '<td class="num m">' + Math.round(prev) + ' dias</td>';
      h += '<td class="num">' + Math.round(real) + ' dias</td>';
      h += '<td class="num ' + (atr > 2 ? 'r' : (atr > 0.5 ? 'y' : 'v')) + '">' + (atr > 0 ? '+' : '') + atr.toFixed(1) + ' dias</td>';
      h += '<td class="num">' + (brl(L.liquidoPago)) + '</td>';
      h += '<td class="num">' + (brl(L.recebido)) + '</td>';
      h += '<td class="num ' + (dif < -0.01 ? 'y' : '') + '">' + ((dif > 0 ? '+' : '') + brl(dif)) + '</td>';
      h += '<td class="num y">' + (L.descUmidade > 0.01 ? brl(L.descUmidade) : '—') + '</td></tr>';
    });
  }
  h += '</tbody></table>';

  // ---- gráficos ----
  var g = await pdfGraficos();
  function caixaGraf(tit, r) {
    return '<div class="graf"><h4>' + tit + '</h4>' +
      (r && r.img ? '<img src="' + r.img + '" alt="">'
        : '<div class="graf-falta">' + esc((r && r.erro) || 'Gráfico indisponível.') + '</div>') + '</div>';
  }
  h += '<div class="sec">Gráficos</div><div class="graf-grid">';
  h += caixaGraf('Comparativo entre locais', g.cConc);
  h += caixaGraf('Faturado × Recebido', g.cEvol);
  h += '</div>';

  h += '<div class="rodape">Regras de fechamento e preços por local são cadastrados na própria aba. ' +
    'Vencimento que cai em fim de semana ou feriado nacional é adiado para o próximo dia útil.</div>';
  return h;
}

function pdfDocumento(corpo) {
  var d = '<!DOCTYPE html><html><head><meta charset="UTF-8">';
  d += '<title>Fechamentos e Pagamentos - Biomassa Chaparini</title>';
  d += '<link href="https://fonts.googleapis.com/css2?family=Barlow:wght@300;400;500;600;700&family=Barlow+Condensed:wght@400;500;600;700&display=swap" rel="stylesheet">';
  d += '<style>' + pdfCSS() + '@media print{body{padding:8px}@page{size:portrait;margin:12mm 8mm 10mm 8mm}}</style>';
  d += '</head><body>' + corpo;
  d += '<script>window.onload=function(){setTimeout(function(){window.print()},400)}<' + '/script>';
  d += '</body></html>';
  return d;
}

async function gerarPDF() {
  var U = E().ultima;
  if (!U || !U.lista) { showToast('Nada apurado ainda — ajuste os filtros', true); return; }
  // A janela abre JÁ no clique: deixar para depois de montar o relatório faz o
  // navegador bloquear o pop-up em silêncio. Mesmo cuidado do js/utils.js.
  var w = window.open('', '_blank');
  if (!w) { showToast('Seu navegador bloqueou a janela do PDF. Permita pop-ups para este site.', true); return; }
  var corpo = await pdfCorpo();
  w.document.write(pdfDocumento(corpo));
  w.document.close();
}

window.fcGerarPDF = gerarPDF;
})();
// ===== FIM RELATÓRIO EM PDF =====
