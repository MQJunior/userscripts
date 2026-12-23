// ==UserScript==
// @name         Mapa Fácil → Gerenciador de Projetos
// @namespace    marciovicariotopografia.com.br
// @version      1.3
// @description  Junta o que o Mapa Fácil já consulta ao clicar no lote/setor (lote, quadra, bairro, inscrição, IPTU, cartório, plano diretor, restrições…) e entrega ao Gerenciador: copiar o pacote ou baixar GeoJSON.
// @match        https://portalmapa.goiania.go.gov.br/mapafacil/*
// @run-at       document-start
// @grant        none
// @homepageURL  https://github.com/MQJunior/userscripts
// @updateURL    https://raw.githubusercontent.com/MQJunior/userscripts/main/mapafacil_gerenciador.user.js
// @downloadURL  https://raw.githubusercontent.com/MQJunior/userscripts/main/mapafacil_gerenciador.user.js
// ==/UserScript==
/* Lê as respostas que o próprio site busca (fetch/XHR). Só consulta o servidor da prefeitura quando você clica em
   "📎 Buscar anexos". Não envia nada a outro lugar. */
(function () {
  'use strict';
  const W = (typeof unsafeWindow !== 'undefined') ? unsafeWindow : window;
  const VERSAO = '1.3';
  const BASE = 'https://portalmapa.goiania.go.gov.br/servicogyn/rest/services/MapaServer/';

  // ------------------------------------------------------------------ catálogo (nome das camadas que interessam)
  const CAMADAS = {
    'Feature_Base/0': 'Lote', 'Feature_Base/1': 'Quadra', 'Feature_Base/2': 'Bairro', 'Feature_Base/3': 'Cadastro imobiliário',
    'Feature_Base/4': 'Área pública / IPTU', 'Feature_Base/5': 'Número predial', 'Feature_Base/6': 'Setor cadastral',
    'Feature_Base/7': 'Segmento de logradouro', 'Feature_Base/8': 'Logradouro', 'Feature_Base/9': 'Atividade econômica',
    'Feature_Base/10': 'Logradouro por bairro',
    'Mapa_Limites/3': 'Circunscrição cartorária', 'Mapa_Limites/4': 'Macrozona', 'Mapa_Limites/5': 'Região administrativa',
    'Mapa_Limites/6': 'Região', 'Mapa_Limites/7': 'Setor cadastral (divisa)', 'Mapa_Limites/10': 'Zona eleitoral',
    'Mapa_ModeloEspacial/0': 'Plano Diretor 2022', 'Mapa_ModeloEspacial/1': 'Corredores', 'Mapa_ModeloEspacial/2': 'Declividade > 30%',
    'Mapa_ModeloEspacial/3': 'Vias (PD)', 'Mapa_ModeloEspacial/4': 'Eixo de Desenvolvimento', 'Mapa_ModeloEspacial/5': 'Influência vias expressas',
    'Mapa_ModeloEspacial/6': 'Programas especiais', 'Mapa_ModeloEspacial/7': 'AEIS', 'Mapa_ModeloEspacial/8': 'Interesse urbanístico',
    'Mapa_ModeloEspacial/9': 'Interesse ambiental', 'Mapa_ModeloEspacial/10': 'Interesse econômico', 'Mapa_ModeloEspacial/11': 'ARAR',
    'Mapa_ModeloEspacial/14': 'APP (PD)', 'Mapa_ModeloEspacial/33': 'Macrozoneamento', 'Mapa_ModeloEspacial/37': 'Restrição aeroportuária',
    'Mapa_ModeloEspacial/38': 'Aproximação do aeroporto', 'Mapa_ModeloEspacial/39': 'Cone de ruído', 'Mapa_ModeloEspacial/40': 'Segurança aeroportuária',
    'Mapa_MeioAmbiente/0': 'Erosão', 'Mapa_MeioAmbiente/1': 'Nascente', 'Mapa_MeioAmbiente/6': 'Declividade > 30%',
    'Mapa_MeioAmbiente/8': 'Hidrografia', 'Mapa_MeioAmbiente/10': 'APP', 'Mapa_MeioAmbiente/11': 'Parque',
    'Mapa_MeioAmbiente/12': 'Unidade de conservação', 'Mapa_MeioAmbiente/13': 'APA', 'Mapa_MeioAmbiente/14': 'Risco geológico',
    'Mapa_Edificios/7': 'Valor (VL_2023)', 'Mapa_OcupacaoIlegal/0': 'Ocupação ilegal',
    'Mapa_PontosNotaveis/0': 'Pontos notáveis', 'Mapa_PontosNotaveis/1': 'Pontos notáveis', 'Mapa_RedeViaria/17': 'Logradouro (rede viária)',
  };
  // camadas "de proximidade" (o site pergunta com raio de 1 km): não são do lote, só ficam no pacote
  const PROXIMIDADE = /[?&]distance=\d/;
  const ALERTA = new Set(['Mapa_ModeloEspacial/14', 'Mapa_MeioAmbiente/10', 'Mapa_MeioAmbiente/14', 'Mapa_MeioAmbiente/0',
    'Mapa_ModeloEspacial/37', 'Mapa_ModeloEspacial/38', 'Mapa_ModeloEspacial/39', 'Mapa_ModeloEspacial/40', 'Mapa_OcupacaoIlegal/0',
    'Mapa_MeioAmbiente/1', 'Mapa_ModeloEspacial/2', 'Mapa_MeioAmbiente/6', 'Mapa_ModeloEspacial/11']);

  // ------------------------------------------------------------------ captura
  const cap = { porChave: {}, ordem: [], inicio: Date.now(), anexos: {}, clique: null };

  // Um clique novo no mapa (lote OU setor) = consulta por ponto/retângulo com outra posição: começa do zero.
  // As consultas seguintes que o site faz com o polígono do lote (rings) fazem parte do mesmo clique.
  function marcaDoClique(params) {
    if (!/geometryType=esriGeometryEnvelope|geometryType=esriGeometryPoint/.test(params)) return null;
    const m = params.match(/[?&]geometry=([^&]*)/);
    return m ? decodeURIComponent(m[1]) : null;
  }
  function zerar() { cap.porChave = {}; cap.ordem = []; cap.anexos = {}; cap.inicio = Date.now(); }   // anexos: 'Servico/camada/oid' -> [{id,nome,url,tipo}]

  function chaveDaUrl(url) {
    const m = String(url).match(/\/rest\/services\/MapaServer\/([^/]+)\/(?:MapServer|FeatureServer)\/(\d+)\/query/i);
    return m ? `${m[1]}/${m[2]}` : null;
  }
  const ehDoMapa = url => /\/rest\/services\/MapaServer\/[^/]+\/(?:MapServer|FeatureServer)\/\d+\/(?:query|\d+\/attachments)/i.test(String(url));

  function guardarAnexos(url, j) {
    const m = String(url).match(/\/rest\/services\/MapaServer\/([^/]+)\/(?:MapServer|FeatureServer)\/(\d+)\/(\d+)\/attachments/i);
    if (!m) return false;
    const dono = `${m[1]}/${m[2]}/${m[3]}`;
    const base = `${BASE}${m[1]}/FeatureServer/${m[2]}/${m[3]}/attachments/`;
    let lista = [];
    if (Array.isArray(j.attachmentInfos)) {
      lista = j.attachmentInfos.map(a => ({ id: a.id, nome: a.name || ('anexo ' + a.id), tipo: a.contentType || '', tamanho: a.size || null, url: base + a.id }));
    } else if (Array.isArray(j.features)) {
      lista = j.features.map(f => f.attributes || {}).filter(a => a.ATTACHMENTID)
        .map(a => ({ id: a.ATTACHMENTID, nome: (a.NM || a.ATT_NAME || ('anexo ' + a.ATTACHMENTID)).replace(/\s+/g, ' ').trim(), tipo: a.CONTENT_TYPE || '', url: base + a.ATTACHMENTID }));
    }
    const camada = dono.split('/').slice(0, 2).join('/');
    const atual = ((cap.porChave[camada] || {}).features || [])[0];
    if (atual && atual.attributes && atual.attributes.OBJECTID !== undefined && String(atual.attributes.OBJECTID) !== String(m[3])) return true;  // de outro setor/lote (chegou atrasado)
    for (const d of Object.keys(cap.anexos)) if (d !== dono && d.startsWith(camada + '/')) delete cap.anexos[d];   // outro setor/lote da mesma camada
    cap.anexos[dono] = lista; agendarPainel(); return true;
  }

  function guardar(url, corpo, texto) {
    let j;
    try { j = JSON.parse(texto); } catch (e) { return; }
    if (j && guardarAnexos(url, j)) return;
    const chave = chaveDaUrl(url);
    if (!chave) return;
    if (!j || !Array.isArray(j.features)) return;
    const params = String(url) + '&' + String(corpo || '');
    if (/outStatistics=/.test(params)) return;                       // só contagem
    const marca = marcaDoClique(params);
    if (marca && marca !== cap.clique && /^(Feature_Base\/[0-2])$/.test(chave)) { zerar(); cap.clique = marca; }
    cap.porChave[chave] = { chave, nome: CAMADAS[chave] || chave, proximidade: PROXIMIDADE.test(params),
                            features: j.features, wkid: (j.spatialReference || {}).wkid || 31982, url: String(url) };
    if (!cap.ordem.includes(chave)) cap.ordem.push(chave);
    agendarPainel();
  }

  // fetch
  const fetchOrig = W.fetch;
  if (fetchOrig) {
    W.fetch = function (entrada, opcoes) {
      const url = (entrada && entrada.url) || entrada;
      const corpo = opcoes && typeof opcoes.body === 'string' ? opcoes.body : '';
      return fetchOrig.apply(this, arguments).then(function (resp) {
        try { if (ehDoMapa(url)) resp.clone().text().then(t => guardar(url, corpo, t)).catch(() => {}); } catch (e) { /* nada */ }
        return resp;
      });
    };
  }
  // XHR
  const XO = W.XMLHttpRequest && W.XMLHttpRequest.prototype;
  if (XO) {
    const abrir = XO.open, enviar = XO.send;
    XO.open = function (metodo, url) { this.__mfUrl = url; return abrir.apply(this, arguments); };
    XO.send = function (corpo) {
      if (ehDoMapa(this.__mfUrl)) {
        this.addEventListener('load', () => {
          try { if (this.responseType === '' || this.responseType === 'text') guardar(this.__mfUrl, corpo, this.responseText); } catch (e) { /* nada */ }
        });
      }
      return enviar.apply(this, arguments);
    };
  }

  // ------------------------------------------------------------------ montar o pacote
  const vazio = v => v === null || v === undefined || (typeof v === 'string' && !v.trim());
  const at = (chave, i = 0) => ((cap.porChave[chave] || {}).features || [])[i] ? cap.porChave[chave].features[i].attributes || {} : null;

  function areaPerimetro(rings) {
    let a = 0, p = 0;
    for (const r of rings || []) {
      for (let i = 0; i < r.length - 1; i++) {
        a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1];
        p += Math.hypot(r[i + 1][0] - r[i][0], r[i + 1][1] - r[i][1]);
      }
    }
    return { area: Math.abs(a) / 2, perimetro: p };
  }

  function nomes(chave) {
    const c = cap.porChave[chave];
    if (!c) return [];
    const out = [];
    for (const f of c.features) {
      const a = f.attributes || {};
      const v = a.nm || a.NM || a.nm_bai || a.nm_qdr || a.nm_npo || a.VL_2023 || a.CD_ATIV1 || '';
      if (!vazio(v) && !out.includes(String(v).trim())) out.push(String(v).trim());
    }
    return out;
  }

  const donoNome = d => ({ 'Feature_Base/0': 'Lote', 'Feature_Base/1': 'Quadra', 'Feature_Base/2': 'Bairro/loteamento' }[d.split('/').slice(0, 2).join('/')] || d);

  function bairroInfo() {
    const a = at('Feature_Base/2');
    if (!a) return null;
    return { nome: a.nm || a.nm1 || null, tipo: a.tp_bai || null, nome_base: a.nm_bai || null, objectid: a.OBJECTID,
             populacao: a.pop_total || null, editado_em: a.last_edited_date ? new Date(a.last_edited_date).toISOString().slice(0, 10) : null };
  }

  const cnae = c => { const t = String(c || '').padStart(9, '0').slice(0, 7); return /^\d{7}$/.test(t) ? `${t.slice(0, 4)}-${t[4]}/${t.slice(5)}` : String(c || ''); };
  function comercios() {
    const c = cap.porChave['Feature_Base/9'];
    if (!c) return [];
    return c.features.map(f => ({ nome: ((f.attributes || {}).NM || '').trim() || null, cnae: cnae((f.attributes || {}).CD_ATIV1),
                                  x: f.geometry && f.geometry.x, y: f.geometry && f.geometry.y }));
  }

  async function buscarAnexos(botao) {
    const alvos = [];
    const lo = at('Feature_Base/0'), ba = at('Feature_Base/2'), qd = at('Feature_Base/1');
    if (lo && lo.OBJECTID) alvos.push(`Feature_Base/0/${lo.OBJECTID}`);
    if (qd && qd.OBJECTID) alvos.push(`Feature_Base/1/${qd.OBJECTID}`);
    if (ba && ba.OBJECTID) alvos.push(`Feature_Base/2/${ba.OBJECTID}`);
    if (!alvos.length) { alert('Clique antes num lote ou setor.'); return; }
    botao.textContent = '⏳ Buscando…';
    for (const d of alvos) {
      if (cap.anexos[d]) continue;
      const [srv, cam, oid] = d.split('/');
      const url = `${BASE}${srv}/FeatureServer/${cam}/${oid}/attachments?f=json`;
      try { const r = await fetchOrig.call(W, url, { credentials: 'include' }); guardarAnexos(url, await r.json()); }
      catch (e) { cap.anexos[d] = []; }
    }
    desenhar();
  }

  function pacote() {
    const lote = cap.porChave['Feature_Base/0'];
    const fl = lote && lote.features[0];
    const al = (fl && fl.attributes) || {};
    const ap = fl && fl.geometry ? areaPerimetro(fl.geometry.rings) : null;
    const ins = at('Feature_Base/3') || {}, iptu = at('Feature_Base/4') || {}, npo = at('Feature_Base/5') || {};
    const camadas = {};
    for (const k of cap.ordem) {
      const c = cap.porChave[k];
      camadas[k] = { nome: c.nome, proximidade: c.proximidade, quantidade: c.features.length, nomes: nomes(k) };
    }
    return {
      formato: 'mapafacil-gerenciador/1', versao_script: VERSAO, capturado_em: new Date().toISOString(),
      fonte: 'Mapa Fácil – Prefeitura de Goiânia (portalmapa.goiania.go.gov.br)', epsg: (lote && lote.wkid) || 31982,
      lote: fl ? {
        id: al.id, nome: al.nm_lot || al.nm, imovel: al.nm_imovel, ci: al.ci, id_quadra: al.id_qdr, id_bairro: al.id_dis,
        condominio: vazio(al.nm_cond) ? null : al.nm_cond, objectid: al.OBJECTID,
        area_servico: al['shape.STArea()'], perimetro_servico: al['shape.STLength()'],
        area_calc: ap && +ap.area.toFixed(2), perimetro_calc: ap && +ap.perimetro.toFixed(2),
        desenhado_em: al.created_date ? new Date(al.created_date).toISOString().slice(0, 10) : null,
        editado_em: al.last_edited_date ? new Date(al.last_edited_date).toISOString().slice(0, 10) : null,
        aneis: fl.geometry ? fl.geometry.rings : null,
      } : null,
      quadra: nomes('Feature_Base/1')[0] || (at('Feature_Base/1') || {}).nm_qdr || null,
      bairro: nomes('Feature_Base/2')[0] || null,
      bairro_info: bairroInfo(),
      comercios: comercios(),
      anexos: Object.entries(cap.anexos).map(([dono, l]) => ({ de: donoNome(dono), dono, itens: l })),
      inscricao: ins.nrinscr || null, iptu: iptu.nr_iptu || null, apm: iptu.nr_apm || null,
      numero_predial: npo.nm_npo || null, cod_logradouro: npo.cd_log || npo.cd_rua || null,
      logradouro: nomes('Mapa_RedeViaria/17')[0] || nomes('Feature_Base/8')[0] || null,
      circunscricao_cartorio: nomes('Mapa_Limites/3')[0] || null,
      plano_diretor: [...nomes('Mapa_ModeloEspacial/0'), ...nomes('Mapa_ModeloEspacial/33')],
      alertas: cap.ordem.filter(k => ALERTA.has(k) && !cap.porChave[k].proximidade && cap.porChave[k].features.length)
        .map(k => cap.porChave[k].nome + (nomes(k).length ? ': ' + nomes(k).join(', ') : '')),
      camadas,
    };
  }

  function geojson() {
    const feats = [];
    for (const k of cap.ordem) {
      const c = cap.porChave[k];
      for (const f of c.features) {
        const g = f.geometry;
        if (!g) continue;
        let geo = null;
        if (g.rings) geo = { type: 'Polygon', coordinates: g.rings };
        else if (g.paths) geo = { type: 'MultiLineString', coordinates: g.paths };
        else if (g.x !== undefined) geo = { type: 'Point', coordinates: [g.x, g.y] };
        if (geo) feats.push({ type: 'Feature', geometry: geo, properties: Object.assign({ camada: c.nome, chave: k }, f.attributes || {}) });
      }
    }
    return { type: 'FeatureCollection', name: 'mapafacil', crs: { type: 'name', properties: { name: 'urn:ogc:def:crs:EPSG::31982' } }, features: feats };
  }

  // ------------------------------------------------------------------ painel
  let tPainel = null, minimizado = false;
  function agendarPainel() { clearTimeout(tPainel); tPainel = setTimeout(desenhar, 600); }
  const esc = s => String(s === null || s === undefined ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const br = (n, d = 2) => (n === null || n === undefined || n === '') ? '—' : Number(n).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });

  function baixar(nome, texto, tipo) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([texto], { type: tipo }));
    a.download = nome; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  function copiar(texto, botao) {
    const ok = () => { const t = botao.textContent; botao.textContent = '✔ Copiado'; setTimeout(() => (botao.textContent = t), 1500); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(texto).then(ok, () => { prompt('Copie (Ctrl+C):', texto); });
    } else { prompt('Copie (Ctrl+C):', texto); }
  }


  // ------------------------------------------------------------------ 🗺 atividades no mapa do próprio site
  // categoria pela divisão CNAE (2 primeiros dígitos) -> [rótulo, cor]
  function categoria(cn) {
    const d = parseInt(String(cn || '').slice(0, 2), 10);
    if (d >= 45 && d <= 47) return ['Comércio', '#EA580C'];
    if (d === 55 || d === 56) return ['Alimentação/hospedagem', '#DC2626'];
    if (d >= 10 && d <= 33) return ['Indústria', '#6B7280'];
    if (d === 86 || d === 87 || d === 88 || d === 75) return ['Saúde', '#16A34A'];
    if (d === 85) return ['Educação', '#0891B2'];
    if (d === 94) return ['Igreja/associação', '#7C3AED'];
    if (d === 41 || d === 42 || d === 43) return ['Construção', '#A16207'];
    return ['Serviços', '#2563EB'];
  }

  function utmSulParaGeo(E, N, fuso = 22) {           // SIRGAS 2000 / UTM sul -> [lon, lat] (GRS80)
    const a = 6378137, f = 1 / 298.257222101, k0 = 0.9996, e2 = f * (2 - f), ep2 = e2 / (1 - e2);
    const x = E - 500000, y = N - 10000000, lon0 = (fuso * 6 - 183) * Math.PI / 180;
    const M = y / k0, mu = M / (a * (1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * e2 ** 3 / 256));
    const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
    const p1 = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) + (21 * e1 * e1 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu)
      + (151 * e1 ** 3 / 96) * Math.sin(6 * mu) + (1097 * e1 ** 4 / 512) * Math.sin(8 * mu);
    const C1 = ep2 * Math.cos(p1) ** 2, T1 = Math.tan(p1) ** 2, N1 = a / Math.sqrt(1 - e2 * Math.sin(p1) ** 2);
    const R1 = a * (1 - e2) / (1 - e2 * Math.sin(p1) ** 2) ** 1.5, D = x / (N1 * k0);
    const lat = p1 - (N1 * Math.tan(p1) / R1) * (D * D / 2 - (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * ep2) * D ** 4 / 24
      + (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * ep2 - 3 * C1 * C1) * D ** 6 / 720);
    const lon = lon0 + (D - (1 + 2 * T1 + C1) * D ** 3 / 6 + (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * ep2 + 24 * T1 * T1) * D ** 5 / 120) / Math.cos(p1);
    return [lon * 180 / Math.PI, lat * 180 / Math.PI];
  }

  function acharMapa() {
    const ok3 = m => m && typeof m.toScreen === 'function' && m.graphics !== undefined && m.addLayer;
    const ok4 = v => v && v.map && typeof v.toScreen === 'function' && v.map.add;
    if (ok3(W._viewerMap)) return { v: 3, m: W._viewerMap };
    for (const k of Object.keys(W)) {
      let o; try { o = W[k]; } catch (e) { continue; }
      if (!o || typeof o !== 'object') continue;
      try {
        if (ok3(o)) return { v: 3, m: o };
        if (ok4(o)) return { v: 4, m: o };
        if (ok3(o.map)) return { v: 3, m: o.map };
        if (ok4(o.view)) return { v: 4, m: o.view };
      } catch (e) { /* ignora */ }
    }
    return null;
  }

  let camadaMapa = null;
  function tirarDoMapa() {
    if (!camadaMapa) return;
    try { camadaMapa.tirar(); } catch (e) { /* nada */ }
    camadaMapa = null;
  }

  function mostrarNoMapa(lista, aoTerminar) {
    tirarDoMapa();
    const M = acharMapa();
    if (!M || typeof W.require !== 'function') { aoTerminar(false); return; }
    const wk = ((M.v === 3 ? M.m.spatialReference : M.m.spatialReference) || {}).wkid;
    const mesmoSR = wk === 31982;
    if (M.v === 3) {
      W.require(['esri/layers/GraphicsLayer', 'esri/graphic', 'esri/geometry/Point', 'esri/SpatialReference',
        'esri/symbols/SimpleMarkerSymbol', 'esri/symbols/SimpleLineSymbol', 'esri/symbols/TextSymbol', 'esri/symbols/Font',
        'esri/Color', 'esri/InfoTemplate'], function (GL, Graphic, Point, SR, SMS, SLS, TS, Font, Color, Info) {
        try {
          const pts = new GL({ id: 'mfg_atividades' }), rot = new GL({ id: 'mfg_atividades_nomes', minScale: 8000 });
          const pt = c => {
            if (mesmoSR) return new Point(c.x, c.y, new SR(31982));
            const [lon, lat] = utmSulParaGeo(c.x, c.y);
            return new Point(lon, lat, new SR(4326));      // a API 3.x converte para Web Mercator sozinha
          };
          for (const c of lista) {
            const [cat, cor] = categoria(c.cnae);
            const sym = new SMS(SMS.STYLE_CIRCLE, 11, new SLS(SLS.STYLE_SOLID, new Color('#FFFFFF'), 1.5), new Color(cor));
            const g = new Graphic(pt(c), sym, { nome: c.nome || '(sem nome)', cnae: c.cnae, cat });
            g.setInfoTemplate(new Info('${nome}', 'CNAE ${cnae}<br>${cat}'));
            pts.add(g);
            if (c.nome) {
              const t = new TS(c.nome).setColor(new Color('#111827')).setOffset(0, 9)
                .setFont(new Font('9pt', Font.STYLE_NORMAL, Font.VARIANT_NORMAL, Font.WEIGHT_BOLD, 'Arial'));
              if (t.setHaloColor) { t.setHaloColor(new Color('#FFFFFF')); t.setHaloSize(1.5); }
              rot.add(new Graphic(pt(c), t));
            }
          }
          M.m.addLayer(pts); M.m.addLayer(rot);
          camadaMapa = { tirar: () => { M.m.removeLayer(pts); M.m.removeLayer(rot); } };
          aoTerminar(true);
        } catch (e) { console.error('[MFG] mapa 3.x', e); aoTerminar(false); }
      }, () => aoTerminar(false));
    } else {
      W.require(['esri/layers/GraphicsLayer', 'esri/Graphic'], function (GL, Graphic) {
        try {
          const pts = new GL({ id: 'mfg_atividades', title: 'Atividades econômicas' });
          const rot = new GL({ id: 'mfg_atividades_nomes', minScale: 8000 });
          const geo = c => mesmoSR ? { type: 'point', x: c.x, y: c.y, spatialReference: { wkid: 31982 } }
            : (([lon, lat]) => ({ type: 'point', longitude: lon, latitude: lat }))(utmSulParaGeo(c.x, c.y));
          for (const c of lista) {
            const [cat, cor] = categoria(c.cnae);
            pts.add(new Graphic({ geometry: geo(c), attributes: { nome: c.nome || '(sem nome)', cnae: c.cnae, cat },
              symbol: { type: 'simple-marker', style: 'circle', size: 9, color: cor, outline: { color: 'white', width: 1.2 } },
              popupTemplate: { title: '{nome}', content: 'CNAE {cnae}<br>{cat}' } }));
            if (c.nome) rot.add(new Graphic({ geometry: geo(c), symbol: { type: 'text', text: c.nome, color: '#111827', yoffset: 9,
              haloColor: 'white', haloSize: 1.5, font: { size: 9, weight: 'bold', family: 'Arial' } } }));
          }
          M.m.map.add(pts); M.m.map.add(rot);
          camadaMapa = { tirar: () => { M.m.map.remove(pts); M.m.map.remove(rot); } };
          aoTerminar(true);
        } catch (e) { console.error('[MFG] mapa 4.x', e); aoTerminar(false); }
      }, () => aoTerminar(false));
    }
  }

  function kmlAtividades(lista) {
    const x = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const cores = {};
    const pm = lista.map(c => {
      const [cat, cor] = categoria(c.cnae); const [lon, lat] = utmSulParaGeo(c.x, c.y);
      const id = 's' + cor.slice(1); cores[id] = cor;
      return `<Placemark><name>${x(c.nome || '')}</name><description>CNAE ${x(c.cnae)} – ${x(cat)}</description><styleUrl>#${id}</styleUrl>` +
        `<Point><coordinates>${lon.toFixed(8)},${lat.toFixed(8)},0</coordinates></Point></Placemark>`;
    }).join('');
    const est = Object.entries(cores).map(([id, c]) => `<Style id="${id}"><IconStyle><color>ff${c.slice(5, 7)}${c.slice(3, 5)}${c.slice(1, 3)}</color>` +
      `<scale>0.7</scale><Icon><href>http://maps.google.com/mapfiles/kml/shapes/shopping.png</href></Icon></IconStyle><LabelStyle><scale>0.7</scale></LabelStyle></Style>`).join('');
    return `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Atividades econômicas – Mapa Fácil</name>${est}${pm}</Document></kml>`;
  }

  const abertos = {};
  const nomeArqSeguro = s => String(s).replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 120);
  function blocoAnexos(k) {
    if (!k.anexos.length) return '';
    const n = k.anexos.reduce((t, g) => t + g.itens.length, 0);
    const corpo = k.anexos.map(g => `<div style="margin-top:3px;color:#64748B">${esc(g.de)}: ${g.itens.length ? '' : 'nenhum'}</div>` +
      g.itens.map(a => `<div>📄 <a href="${esc(a.url)}" target="_blank" rel="noopener" download="${esc(nomeArqSeguro(a.nome))}">${esc(a.nome)}</a></div>`).join('')).join('');
    return `<div style="margin-top:6px"><span class="mfg-tg" data-alvo="mfg-anexos" style="cursor:pointer;color:#0F766E"><b>📎 Anexos (${n})</b> ▾</span>
      <div id="mfg-anexos" style="display:${abertos['mfg-anexos'] === false ? 'none' : 'block'};font-size:11px">${corpo}</div></div>`;
  }
  function blocoComercios(k) {
    if (!k.comercios.length) return '';
    const nomeados = k.comercios.filter(c => c.nome);
    const leg = [...new Set(k.comercios.map(c => categoria(c.cnae)).map(JSON.stringify))].map(JSON.parse)
      .map(([r, c]) => `<span style="white-space:nowrap"><span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${c}"></span> ${esc(r)}</span>`).join(' ');
    return `<div style="margin-top:6px"><span class="mfg-tg" data-alvo="mfg-com" style="cursor:pointer;color:#0F766E"><b>🏪 Atividades econômicas (${k.comercios.length})</b> ▾</span>
      <div style="margin:3px 0;display:flex;gap:6px"><button id="mfg-mapa">${camadaMapa ? '✖ Tirar do mapa' : '🗺 Mostrar no mapa'}</button>
        <button id="mfg-kml" title="Para abrir no Google Earth">⬇ KML</button></div>
      <div style="font-size:10px;color:#475569">${leg}</div>
      <div id="mfg-com" style="display:${abertos['mfg-com'] ? 'block' : 'none'};font-size:11px;max-height:160px;overflow:auto">${
        nomeados.map(c => `${esc(c.nome)} <span style="color:#94A3B8">CNAE ${esc(c.cnae)}</span>`).join('<br>')}${
        k.comercios.length > nomeados.length ? `<br><span style="color:#94A3B8">+ ${k.comercios.length - nomeados.length} sem nome</span>` : ''}</div></div>`;
  }

  function desenhar() {
    if (!document.body) { agendarPainel(); return; }
    let p = document.getElementById('mfg-painel');
    if (!p) {
      p = document.createElement('div'); p.id = 'mfg-painel';
      p.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:2147483647;width:340px;max-height:70vh;overflow:auto;' +
        'background:#fff;border:1px solid #CBD5E1;border-radius:8px;box-shadow:0 6px 24px rgba(0,0,0,.18);' +
        'font:12px/1.45 Segoe UI,Arial,sans-serif;color:#0F172A';
      document.body.appendChild(p);
    }
    const k = pacote(); const L = k.lote;
    const nomeArq = 'MapaFacil_' + ((L && (L.ci || L.id)) || 'captura');
    const lin = (r, v) => vazio(v) ? '' : `<tr><td style="color:#64748B;padding-right:6px;vertical-align:top">${esc(r)}</td><td><b>${esc(v)}</b></td></tr>`;
    p.innerHTML =
      `<div style="background:#0F766E;color:#fff;padding:6px 10px;border-radius:8px 8px 0 0;display:flex;justify-content:space-between;align-items:center">
         <b>🏙 Mapa Fácil → Gerenciador</b><span id="mfg-min" style="cursor:pointer" title="minimizar">▁</span></div>
       <div id="mfg-corpo" style="padding:8px 10px;display:${minimizado ? 'none' : 'block'}">` +
      (L ? `<table style="border-collapse:collapse;width:100%">
          ${lin('Lote', L.nome)}${lin('Quadra', k.quadra)}${lin('Bairro', k.bairro)}${lin('Logradouro', k.logradouro)}
          ${lin('Nº predial', k.numero_predial)}${lin('CI', L.ci)}${lin('Inscrição', k.inscricao)}${lin('IPTU', k.iptu)}
          ${lin('Cartório (circunscrição)', k.circunscricao_cartorio)}${lin('Plano Diretor', k.plano_diretor.join('; '))}
          ${lin('Condomínio', L.condominio)}
          ${lin('Área cadastral', br(L.area_calc) + ' m²')}${lin('Perímetro', br(L.perimetro_calc) + ' m')}
          ${lin('Desenho da prefeitura', (L.desenhado_em || '').split('-').reverse().join('/'))}</table>` +
        (k.alertas.length ? `<div style="margin-top:6px;padding:5px 7px;background:#FEF3C7;border-radius:5px">⚠ ${k.alertas.map(esc).join('<br>⚠ ')}</div>` : '')
        : (k.bairro_info ? `<table style="border-collapse:collapse;width:100%">${lin('Bairro/loteamento', k.bairro_info.nome)}
            ${lin('População', k.bairro_info.populacao ? Number(k.bairro_info.populacao).toLocaleString('pt-BR') : '')}</table>`
          : `<div style="color:#64748B">Clique num lote (ou setor) no mapa.<br>${cap.ordem.length} camada(s) capturada(s).</div>`)) +
      blocoAnexos(k) + blocoComercios(k) +
      `<div style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap">
         <button id="mfg-copiar" style="flex:1">📋 Copiar p/ Gerenciador</button>
         <button id="mfg-geo">⬇ GeoJSON</button><button id="mfg-json">⬇ Pacote</button>
         <button id="mfg-anx" title="Lista os anexos (decreto, planta do loteamento…) do lote, quadra e bairro">📎 Buscar anexos</button>
         <button id="mfg-limpar" title="Esquecer o que foi capturado">🗑</button></div>
       <div style="margin-top:6px;color:#94A3B8;font-size:11px">${cap.ordem.length} camada(s) lidas do próprio site · v${VERSAO}
         <span id="mfg-ver" style="cursor:pointer;text-decoration:underline">ver camadas</span></div>
       <div id="mfg-lista" style="display:none;margin-top:4px;font-size:11px">${cap.ordem.map(c => {
          const x = cap.porChave[c]; return `${esc(x.nome)}${x.proximidade ? ' (1 km)' : ''}: ${x.features.length}${nomes(c).length ? ' – ' + esc(nomes(c).slice(0, 4).join(', ')) : ''}`;
        }).join('<br>')}</div></div>`;
    p.querySelector('#mfg-copiar').onclick = e => copiar(JSON.stringify(pacote()), e.target);
    p.querySelector('#mfg-geo').onclick = () => baixar(nomeArq + '.geojson', JSON.stringify(geojson()), 'application/geo+json');
    p.querySelector('#mfg-json').onclick = () => baixar(nomeArq + '.mapafacil.json', JSON.stringify(pacote(), null, 1), 'application/json');
    p.querySelector('#mfg-anx').onclick = e => buscarAnexos(e.target);
    const bm = p.querySelector('#mfg-mapa');
    if (bm) bm.onclick = () => {
      if (camadaMapa) { tirarDoMapa(); desenhar(); return; }
      bm.textContent = '⏳…';
      mostrarNoMapa(comercios(), ok => {
        if (!ok) alert('Não consegui desenhar no mapa do site.\nUse ⬇ KML (Google Earth) ou ⬇ GeoJSON (QGIS).\n\n' +
                       'Para eu ajustar: no console (F12) rode  MFG.diagnostico()  e me mande o resultado.');
        desenhar();
      });
    };
    const bk = p.querySelector('#mfg-kml');
    if (bk) bk.onclick = () => baixar(nomeArq + '_atividades.kml', kmlAtividades(comercios()), 'application/vnd.google-earth.kml+xml');
    p.querySelector('#mfg-limpar').onclick = () => { zerar(); cap.clique = null; desenhar(); };
    p.querySelectorAll('.mfg-tg').forEach(t => { t.onclick = () => { const l = p.querySelector('#' + t.dataset.alvo); l.style.display = l.style.display === 'none' ? 'block' : 'none'; abertos[t.dataset.alvo] = l.style.display === 'block'; }; });
    p.querySelector('#mfg-ver').onclick = () => { const l = p.querySelector('#mfg-lista'); l.style.display = l.style.display === 'none' ? 'block' : 'none'; };
    p.querySelector('#mfg-min').onclick = () => { minimizado = !minimizado; p.querySelector('#mfg-corpo').style.display = minimizado ? 'none' : 'block'; };
  }

  // para testes/diagnóstico no console: MFG.pacote()
  function diagnostico() {
    const M = acharMapa();
    return { versao_script: VERSAO, require: typeof W.require, viewerMap: !!W._viewerMap, mapa: M ? ('API ' + M.v + '.x') : 'não achado',
             sr: M ? (M.m.spatialReference || {}).wkid : null, esri_version: (W.esri && W.esri.version) || null,
             candidatos: Object.keys(W).filter(k => { try { const o = W[k]; return o && typeof o === 'object' && (o.graphics || o.toScreen || (o.map && o.map.layers)); } catch (e) { return false; } }).slice(0, 15) };
  }
  W.MFG = { pacote, geojson, captura: cap, _guardar: guardar, diagnostico, utmSulParaGeo };
})();
