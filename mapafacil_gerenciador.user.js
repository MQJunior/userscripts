// ==UserScript==
// @name         Mapa Fácil → Gerenciador de Projetos
// @namespace    marciovicariotopografia.com.br
// @version      1.5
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
  const VERSAO = '1.5';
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


  // ------------------------------------------------------------------ 📐 KML: exportar o lote e comparar com o levantamento
  function geoParaUtmSul(lon, lat, fuso = 22) {        // [lon, lat] (SIRGAS/WGS84) -> [E, N] UTM sul (GRS80)
    const a = 6378137, f = 1 / 298.257222101, k0 = 0.9996, e2 = f * (2 - f), ep2 = e2 / (1 - e2);
    const fi = lat * Math.PI / 180, lam = lon * Math.PI / 180, lam0 = (fuso * 6 - 183) * Math.PI / 180;
    const N = a / Math.sqrt(1 - e2 * Math.sin(fi) ** 2), T = Math.tan(fi) ** 2, C = ep2 * Math.cos(fi) ** 2, A = (lam - lam0) * Math.cos(fi);
    const M = a * ((1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * fi - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * fi)
      + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * fi) - (35 * e2 ** 3 / 3072) * Math.sin(6 * fi));
    const E = 500000 + k0 * N * (A + (1 - T + C) * A ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5 / 120);
    const Nn = 10000000 + k0 * (M + N * Math.tan(fi) * (A * A / 2 + (5 - T + 9 * C + 4 * C * C) * A ** 4 / 24
      + (61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6 / 720));
    return [E, Nn];
  }

  // KML do lote (e da quadra/setor capturados) para o Google Earth / QGIS
  function kmlLote() {
    const x = s => String(s === null || s === undefined ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const k = pacote(), pm = [];
    const poligono = (nome, desc, aneis, estilo) => `<Placemark><name>${x(nome)}</name><description><![CDATA[${desc}]]></description>` +
      `<styleUrl>#${estilo}</styleUrl><Polygon><tessellate>1</tessellate>` + aneis.map((r, i) =>
        `<${i ? 'innerBoundaryIs' : 'outerBoundaryIs'}><LinearRing><coordinates>` +
        r.map(([e, n]) => { const [lo, la] = utmSulParaGeo(e, n); return `${lo.toFixed(9)},${la.toFixed(9)},0`; }).join(' ') +
        `</coordinates></LinearRing></${i ? 'innerBoundaryIs' : 'outerBoundaryIs'}>`).join('') + '</Polygon></Placemark>';
    const geo = c => (((cap.porChave[c] || {}).features || [])[0] || {}).geometry;
    if (k.lote && k.lote.aneis) {
      pm.push(poligono('Lote ' + (k.lote.nome || '') + (k.quadra ? ' – Qd ' + k.quadra : ''),
        `Cadastro da Prefeitura de Goiânia (Mapa Fácil)<br>CI ${x(k.lote.ci)}${k.inscricao ? '<br>Inscrição ' + x(k.inscricao) : ''}` +
        `<br>Área ${br(k.lote.area_calc)} m² · perímetro ${br(k.lote.perimetro_calc)} m<br>Desenho de ${x(k.lote.desenhado_em)}`, k.lote.aneis, 'lote'));
      k.lote.aneis[0].slice(0, -1).forEach(([e, n], i) => {
        const [lo, la] = utmSulParaGeo(e, n);
        pm.push(`<Placemark><name>V${i + 1}</name><description>E ${e.toFixed(3)} N ${n.toFixed(3)}</description><styleUrl>#vert</styleUrl>` +
          `<Point><coordinates>${lo.toFixed(9)},${la.toFixed(9)},0</coordinates></Point></Placemark>`);
      });
    }
    const gq = geo('Feature_Base/1'); if (gq && gq.rings) pm.push(poligono('Quadra ' + (k.quadra || ''), 'Quadra (Mapa Fácil)', gq.rings, 'quadra'));
    const gb = geo('Feature_Base/2'); if (gb && gb.rings) pm.push(poligono(k.bairro || 'Setor', 'Setor/loteamento (Mapa Fácil)', gb.rings, 'setor'));
    if (!pm.length) return null;
    return '<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document>' +
      `<name>${x('Mapa Fácil – ' + (mapafacilId(k) || 'lote'))}</name>` +
      '<Style id="lote"><LineStyle><color>ffef46d9</color><width>2.5</width></LineStyle><PolyStyle><color>33ef46d9</color></PolyStyle></Style>' +
      '<Style id="quadra"><LineStyle><color>ff9ca3af</color><width>1.5</width></LineStyle><PolyStyle><fill>0</fill></PolyStyle></Style>' +
      '<Style id="setor"><LineStyle><color>ff0f766e</color><width>2</width></LineStyle><PolyStyle><fill>0</fill></PolyStyle></Style>' +
      '<Style id="vert"><IconStyle><color>ffef46d9</color><scale>0.5</scale><Icon><href>http://maps.google.com/mapfiles/kml/shapes/placemark_circle.png</href></Icon></IconStyle><LabelStyle><scale>0.6</scale></LabelStyle></Style>' +
      pm.join('') + '</Document></kml>';
  }
  const mapafacilId = k => [k.lote && k.lote.nome ? 'Lote ' + k.lote.nome : '', k.quadra ? 'Qd ' + k.quadra : '', k.bairro || ''].filter(Boolean).join(' · ');

  // ler KML (Polygon / LineString / Point) -> {nome, poligonos:[{nome, aneis(UTM)}], linhas, pontos}
  function lerKml(texto, nomeArq) {
    const doc = new DOMParser().parseFromString(texto, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('Arquivo KML inválido.');
    const coords = el => (el ? el.textContent.trim().split(/\s+/).map(t => t.split(',').map(Number)).filter(c => c.length >= 2 && isFinite(c[0]) && isFinite(c[1])) : [])
      .map(([lo, la]) => geoParaUtmSul(lo, la));
    const nomeDe = pm => { const n = pm.getElementsByTagName('name')[0]; return n ? n.textContent.trim() : ''; };
    const out = { nome: nomeArq || 'KML', poligonos: [], linhas: [], pontos: [] };
    for (const pm of Array.from(doc.getElementsByTagName('Placemark'))) {
      const nm = nomeDe(pm);
      for (const pg of Array.from(pm.getElementsByTagName('Polygon'))) {
        const ob = pg.getElementsByTagName('outerBoundaryIs')[0];
        const aneis = [coords(ob && ob.getElementsByTagName('coordinates')[0])];
        for (const ib of Array.from(pg.getElementsByTagName('innerBoundaryIs'))) aneis.push(coords(ib.getElementsByTagName('coordinates')[0]));
        if (aneis[0].length >= 3) out.poligonos.push({ nome: nm, aneis });
      }
      for (const ls of Array.from(pm.getElementsByTagName('LineString'))) {
        const c = coords(ls.getElementsByTagName('coordinates')[0]);
        if (c.length >= 2) out.linhas.push({ nome: nm, coords: c });
      }
      for (const pt of Array.from(pm.getElementsByTagName('Point'))) {
        const c = coords(pt.getElementsByTagName('coordinates')[0]);
        if (c.length) out.pontos.push({ nome: nm, e: c[0][0], n: c[0][1] });
      }
    }
    // uma linha fechada (sem polígono) também serve de contorno
    if (!out.poligonos.length) for (const l of out.linhas) {
      const a = l.coords[0], b = l.coords[l.coords.length - 1];
      if (l.coords.length >= 4 && Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.05) out.poligonos.push({ nome: l.nome, aneis: [l.coords] });
    }
    if (!out.poligonos.length && !out.linhas.length && !out.pontos.length) throw new Error('Não achei polígono, linha nem ponto no KML.');
    return out;
  }

  function distPontoSeg(p, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
    let t = L ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L : 0; t = Math.max(0, Math.min(1, t));
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
  }
  function distPontoAnel(p, r) { let m = Infinity; for (let i = 0; i < r.length - 1; i++) m = Math.min(m, distPontoSeg(p, r[i], r[i + 1])); return m; }
  function fechar(r) { const a = r[0], b = r[r.length - 1]; return (a[0] === b[0] && a[1] === b[1]) ? r : r.concat([a]); }

  // comparação levantamento (KML) × lote da prefeitura – afastamento pelos vértices (Hausdorff dos contornos)
  function compararKml(kmlPol, lote) {
    const a = fechar(kmlPol.aneis[0]), b = fechar(lote.aneis[0]);
    const ap = areaPerimetro([a]), bp = areaPerimetro([b]);
    let maxA = 0, ondeA = null, maxB = 0, ondeB = null;
    a.slice(0, -1).forEach((p, i) => { const d = distPontoAnel(p, b); if (d > maxA) { maxA = d; ondeA = i; } });
    b.slice(0, -1).forEach((p, i) => { const d = distPontoAnel(p, a); if (d > maxB) { maxB = d; ondeB = i; } });
    return { area_kml: ap.area, perim_kml: ap.perimetro, area_pref: bp.area, perim_pref: bp.perimetro, dif: ap.area - bp.area,
             afast: Math.max(maxA, maxB), onde: maxA >= maxB ? `vértice ${ondeA + 1} do levantamento` : `vértice V${ondeB + 1} da prefeitura`,
             comum: null };
  }

  let kmlCarregado = null, camadaKml = null;
  function tirarKml() { if (camadaKml) { try { camadaKml.tirar(); } catch (e) { /* nada */ } camadaKml = null; } }

  function desenharKml(kml, aoTerminar) {
    tirarKml();
    const M = acharMapa();
    if (!M || typeof W.require !== 'function') { aoTerminar(false); return; }
    const wk = (M.m.spatialReference || {}).wkid, mesmoSR = wk === 31982;
    const xy = ([e, n]) => mesmoSR ? [e, n] : utmSulParaGeo(e, n);
    const srw = mesmoSR ? 31982 : 4326;
    const mods3 = ['esri/layers/GraphicsLayer', 'esri/graphic', 'esri/geometry/Polygon', 'esri/geometry/Polyline', 'esri/geometry/Point',
      'esri/SpatialReference', 'esri/symbols/SimpleFillSymbol', 'esri/symbols/SimpleLineSymbol', 'esri/symbols/SimpleMarkerSymbol',
      'esri/symbols/TextSymbol', 'esri/symbols/Font', 'esri/Color', 'esri/graphicsUtils'];
    const lote = (pacote().lote || {});
    const pedirComum = (fazer) => {           // área comum pelo geometryEngine do próprio ArcGIS (se houver)
      W.require(['esri/geometry/geometryEngine'], ge => { try { fazer(ge); } catch (e) { /* sem área comum */ } }, () => {});
    };
    if (M.v === 3) {
      W.require(mods3, function (GL, Graphic, Polygon, Polyline, Point, SR, SFS, SLS, SMS, TS, Font, Color, gu) {
        try {
          const gl = new GL({ id: 'mfg_kml' }), sr = new SR(srw);
          const linhaV = new SLS(SLS.STYLE_SOLID, new Color([220, 38, 38, 1]), 2.2);
          for (const p of kml.poligonos) gl.add(new Graphic(new Polygon({ rings: p.aneis.map(r => fechar(r).map(xy)), spatialReference: { wkid: srw } }),
            new SFS(SFS.STYLE_SOLID, linhaV, new Color([220, 38, 38, 0.12])), { nome: p.nome }));
          for (const l of kml.linhas) gl.add(new Graphic(new Polyline({ paths: [l.coords.map(xy)], spatialReference: { wkid: srw } }),
            new SLS(SLS.STYLE_DASH, new Color([220, 38, 38, 0.8]), 1.2)));
          for (const p of kml.pontos) {
            const pt = new Point(...xy([p.e, p.n]), sr);
            gl.add(new Graphic(pt, new SMS(SMS.STYLE_CIRCLE, 6, new SLS(SLS.STYLE_SOLID, new Color('#fff'), 1), new Color('#DC2626'))));
            if (p.nome) gl.add(new Graphic(pt, new TS(p.nome).setColor(new Color('#991B1B')).setOffset(0, 7)
              .setFont(new Font('8pt', Font.STYLE_NORMAL, Font.VARIANT_NORMAL, Font.WEIGHT_BOLD, 'Arial'))));
          }
          M.m.addLayer(gl);
          camadaKml = { tirar: () => M.m.removeLayer(gl) };
          try { const ext = gu.graphicsExtent(gl.graphics); if (ext) M.m.setExtent(ext.expand(1.8)); } catch (e) { /* sem zoom */ }
          if (kml.poligonos.length && lote.aneis) pedirComum(ge => {
            const a = new Polygon({ rings: [fechar(kml.poligonos[0].aneis[0])], spatialReference: { wkid: 31982 } });
            const b = new Polygon({ rings: [fechar(lote.aneis[0])], spatialReference: { wkid: 31982 } });
            const i = ge.intersect(a, b); kml._comum = i ? Math.abs(ge.planarArea(i, 'square-meters')) : 0; desenhar();
          });
          aoTerminar(true);
        } catch (e) { console.error('[MFG] KML 3.x', e); aoTerminar(false); }
      }, () => aoTerminar(false));
    } else {
      W.require(['esri/layers/GraphicsLayer', 'esri/Graphic'], function (GL, Graphic) {
        try {
          const gl = new GL({ id: 'mfg_kml', title: 'Levantamento (KML)' }), sr = { wkid: srw }, gs = [];
          for (const p of kml.poligonos) gs.push(new Graphic({ geometry: { type: 'polygon', rings: p.aneis.map(r => fechar(r).map(xy)), spatialReference: sr },
            symbol: { type: 'simple-fill', color: [220, 38, 38, 0.12], outline: { color: [220, 38, 38, 1], width: 2 } }, attributes: { nome: p.nome } }));
          for (const l of kml.linhas) gs.push(new Graphic({ geometry: { type: 'polyline', paths: [l.coords.map(xy)], spatialReference: sr },
            symbol: { type: 'simple-line', color: [220, 38, 38, 0.8], width: 1, style: 'dash' } }));
          for (const p of kml.pontos) {
            const [x0, y0] = xy([p.e, p.n]);
            gs.push(new Graphic({ geometry: { type: 'point', x: x0, y: y0, spatialReference: sr }, symbol: { type: 'simple-marker', size: 5, color: '#DC2626', outline: { color: 'white', width: 1 } } }));
            if (p.nome) gs.push(new Graphic({ geometry: { type: 'point', x: x0, y: y0, spatialReference: sr },
              symbol: { type: 'text', text: p.nome, color: '#991B1B', yoffset: 7, font: { size: 8, weight: 'bold' } } }));
          }
          gl.addMany(gs); M.m.map.add(gl);
          camadaKml = { tirar: () => M.m.map.remove(gl) };
          try { M.m.goTo(gs).catch(() => {}); } catch (e) { /* sem zoom */ }
          aoTerminar(true);
        } catch (e) { console.error('[MFG] KML 4.x', e); aoTerminar(false); }
      }, () => aoTerminar(false));
    }
  }

  function abrirKml() {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.kml,application/vnd.google-earth.kml+xml';
    inp.onchange = () => {
      const f = inp.files && inp.files[0]; if (!f) return;
      const rd = new FileReader();
      rd.onload = () => {
        try { kmlCarregado = lerKml(String(rd.result), f.name); }
        catch (e) { alert('KML: ' + e.message + (/\.kmz$/i.test(f.name) ? '\nKMZ é compactado: no Google Earth use "Salvar lugar como…" → KML.' : '')); return; }
        desenharKml(kmlCarregado, ok => {
          if (!ok) alert('O KML foi lido, mas não consegui desenhar no mapa do site. A comparação aparece no painel.');
          desenhar();
        });
      };
      rd.readAsText(f);
    };
    inp.click();
  }

  function blocoKml(k) {
    let h = `<div style="margin-top:6px;padding-top:6px;border-top:1px solid #E2E8F0"><b>📐 Levantamento (KML)</b>
      <div style="margin:3px 0;display:flex;gap:6px;flex-wrap:wrap"><button id="mfg-kml-abrir">📂 Abrir KML levantado</button>` +
      (kmlCarregado ? `<button id="mfg-kml-tirar">✖ Tirar</button>` : '') + `</div>`;
    if (kmlCarregado) {
      const K = kmlCarregado;
      h += `<div style="font-size:11px;color:#475569">${esc(K.nome)}: ${K.poligonos.length} polígono(s), ${K.pontos.length} ponto(s)</div>`;
      if (K.poligonos.length && k.lote && k.lote.aneis) {
        const c = compararKml(K.poligonos[0], k.lote);
        const cor = c.afast > 1 ? '#B91C1C' : c.afast > 0.3 ? '#B45309' : '#15803D';
        h += `<table style="border-collapse:collapse;width:100%;margin-top:3px">
          <tr><td style="color:#64748B">Levantado</td><td><b>${br(c.area_kml)} m²</b> · ${br(c.perim_kml)} m</td></tr>
          <tr><td style="color:#64748B">Prefeitura</td><td><b>${br(c.area_pref)} m²</b> · ${br(c.perim_pref)} m</td></tr>
          <tr><td style="color:#64748B">Diferença</td><td><b>${c.dif >= 0 ? '+' : '−'}${br(Math.abs(c.dif))} m²</b> (${br(c.area_pref ? 100 * c.dif / c.area_pref : 0, 1)}%)</td></tr>` +
          (K._comum !== undefined ? `<tr><td style="color:#64748B">Em comum</td><td>${br(K._comum)} m² · só levantado ${br(c.area_kml - K._comum)} · só prefeitura ${br(c.area_pref - K._comum)}</td></tr>` : '') +
          `<tr><td style="color:#64748B">Maior afastamento</td><td style="color:${cor}"><b>${br(c.afast)} m</b> <span style="font-size:10px">(${esc(c.onde)})</span></td></tr></table>`;
      } else if (K.poligonos.length) {
        const ap = areaPerimetro([fechar(K.poligonos[0].aneis[0])]);
        h += `<div style="font-size:11px">Área levantada: <b>${br(ap.area)} m²</b> · clique no lote para comparar.</div>`;
      }
    }
    return h + '</div>';
  }


  // ------------------------------------------------------------------ 📁 salvar os anexos na pasta do setor ("Setor 01.pdf"…)
  const EXT = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png', 'image/tiff': 'tif', 'image/tif': 'tif',
                'application/zip': 'zip', 'application/x-zip-compressed': 'zip', 'image/vnd.dwg': 'dwg', 'application/acad': 'dwg',
                'image/x-dwg': 'dwg', 'application/dxf': 'dxf', 'image/bmp': 'bmp', 'image/gif': 'gif' };
  const extDe = (tipo, nome) => {
    const t = String(tipo || '').split(';')[0].trim().toLowerCase();
    if (EXT[t]) return EXT[t];
    const m = String(nome || '').match(/\.([a-z0-9]{2,4})$/i); return m ? m[1].toLowerCase() : 'pdf';
  };
  const nomeSetor = k => nomeArqSeguro((k.bairro_info && k.bairro_info.nome) || k.bairro || 'Setor');

  // lista com o nome final de cada anexo: setor -> "Setor 01"; lote/quadra -> "Setor Qd X Lt Y 01"
  function planoAnexos(k) {
    const setor = nomeSetor(k), out = [];
    const grupos = k.anexos.slice().sort((a, b) => (a.dono.startsWith('Feature_Base/2') ? 0 : 1) - (b.dono.startsWith('Feature_Base/2') ? 0 : 1));
    for (const g of grupos) {
      const ehSetor = g.dono.startsWith('Feature_Base/2/');
      const qd = k.quadra ? 'Qd ' + k.quadra : '', lt = k.lote && k.lote.nome ? 'Lt ' + k.lote.nome : '';
      const pref = ehSetor ? setor : nomeArqSeguro([setor, qd, g.dono.startsWith('Feature_Base/1/') ? '' : lt].filter(Boolean).join(' '));
      const itens = g.itens.slice().sort((a, b) => Number(a.id) - Number(b.id));
      itens.forEach((a, i) => out.push({ a, base: `${pref} ${String(i + 1).padStart(2, '0')}`, origem: g.de }));
    }
    return out;
  }

  async function baixarBlob(url) {
    const r = await fetchOrig.call(W, url, { credentials: 'include' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.blob();
  }

  async function salvarAnexosNaPasta(botao) {
    const k = pacote();
    const plano = planoAnexos(k);
    if (!plano.length) { alert('Nenhum anexo capturado. Clique no setor e em 📎 Buscar anexos antes.'); return; }
    const setor = nomeSetor(k);
    const rotulo = botao.textContent;
    const fim = (t) => { botao.textContent = rotulo; if (t) alert(t); };
    // sem acesso a pastas (Firefox…): baixa com o nome do setor para a pasta de Downloads
    if (typeof W.showDirectoryPicker !== 'function') {
      if (!confirm(`Este navegador não grava direto numa pasta.\nBaixar os ${plano.length} anexo(s) com o nome "${setor} 01…" para a pasta de Downloads?`)) return;
      botao.textContent = '⏳…';
      for (const it of plano) {
        try { const b = await baixarBlob(it.a.url); baixarArquivo(`${it.base}.${extDe(b.type || it.a.tipo, it.a.nome)}`, b); }
        catch (e) { console.warn('[MFG] anexo', it.a.url, e); }
      }
      return fim();
    }
    let pasta;
    try { pasta = await W.showDirectoryPicker({ id: 'mfg-setor', mode: 'readwrite' }); }
    catch (e) { return fim(); }                                  // cancelou
    if (pasta.name.trim().toLowerCase() !== setor.trim().toLowerCase()
        && confirm(`A pasta escolhida é "${pasta.name}".\n\nOK = criar/usar a subpasta "${setor}" dentro dela\nCancelar = salvar aqui mesmo`)) {
      pasta = await pasta.getDirectoryHandle(setor, { create: true });
    }
    botao.textContent = '⏳ Salvando…';
    const existe = async n => { try { await pasta.getFileHandle(n); return true; } catch (e) { return false; } };
    const linhas = [`Anexos do Mapa Fácil – ${setor} (${new Date().toLocaleDateString('pt-BR')})`, ''];
    let novos = 0, ja = 0; const erros = [];
    for (const it of plano) {
      try {
        // se já existe com qualquer extensão conhecida, não baixa de novo
        let nome = null;
        for (const e of new Set([extDe(it.a.tipo, it.a.nome), 'pdf', 'jpg', 'png', 'tif', 'dwg', 'zip'])) {
          if (await existe(`${it.base}.${e}`)) { nome = `${it.base}.${e}`; break; }
        }
        if (nome) { ja++; }
        else {
          const b = await baixarBlob(it.a.url);
          nome = `${it.base}.${extDe(b.type || it.a.tipo, it.a.nome)}`;
          const fh = await pasta.getFileHandle(nome, { create: true });
          const w = await fh.createWritable(); await w.write(b); await w.close(); novos++;
        }
        linhas.push(`${nome}\t${it.a.nome}${it.origem && !/Bairro/.test(it.origem) ? ' (' + it.origem + ')' : ''}`);
      } catch (e) { erros.push(`${it.base}: ${e.message || e}`); }
    }
    try {
      const fh = await pasta.getFileHandle(`${setor} - anexos.txt`, { create: true });
      const w = await fh.createWritable(); await w.write('\ufeff' + linhas.join('\r\n') + '\r\n'); await w.close();
    } catch (e) { erros.push('índice: ' + (e.message || e)); }
    fim(`📁 ${pasta.name}: ${novos} anexo(s) salvo(s)` + (ja ? `, ${ja} já estava(m) lá` : '') +
        `\nÍndice: "${setor} - anexos.txt"` + (erros.length ? `\n\n⚠ ${erros.length} com erro:\n` + erros.slice(0, 5).join('\n') : ''));
  }

  function baixarArquivo(nome, blob) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nome;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  }

  const abertos = {};
  const nomeArqSeguro = s => String(s).replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 120);
  function blocoAnexos(k) {
    if (!k.anexos.length) return '';
    const n = k.anexos.reduce((t, g) => t + g.itens.length, 0);
    const corpo = k.anexos.map(g => `<div style="margin-top:3px;color:#64748B">${esc(g.de)}: ${g.itens.length ? '' : 'nenhum'}</div>` +
      g.itens.map(a => `<div>📄 <a href="${esc(a.url)}" target="_blank" rel="noopener" download="${esc(nomeArqSeguro(a.nome))}">${esc(a.nome)}</a></div>`).join('')).join('');
    return `<div style="margin-top:6px"><span class="mfg-tg" data-alvo="mfg-anexos" style="cursor:pointer;color:#0F766E"><b>📎 Anexos (${n})</b> ▾</span>
      ${n ? `<div style="margin:3px 0"><button id="mfg-anx-pasta" title="Escolha a pasta do setor: os arquivos saem como &quot;${esc(nomeSetor(k))} 01&quot;, &quot;02&quot;… e um índice .txt">📁 Salvar na pasta do setor</button></div>` : ''}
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
      blocoAnexos(k) + blocoComercios(k) + blocoKml(k) +
      `<div style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap">
         <button id="mfg-copiar" style="flex:1">📋 Copiar p/ Gerenciador</button>
         <button id="mfg-geo">⬇ GeoJSON</button><button id="mfg-kml-lote" title="Lote (e quadra/setor capturados) para o Google Earth">⬇ KML</button><button id="mfg-json">⬇ Pacote</button>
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
    const bpa = p.querySelector('#mfg-anx-pasta'); if (bpa) bpa.onclick = e => salvarAnexosNaPasta(e.target);
    p.querySelector('#mfg-kml-lote').onclick = () => { const t = kmlLote(); if (!t) { alert('Clique antes num lote (ou setor) no mapa.'); return; }
      baixar(nomeArq + '.kml', t, 'application/vnd.google-earth.kml+xml'); };
    p.querySelector('#mfg-kml-abrir').onclick = abrirKml;
    const bt_ = p.querySelector('#mfg-kml-tirar'); if (bt_) bt_.onclick = () => { tirarKml(); kmlCarregado = null; desenhar(); };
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
  W.MFG = { planoAnexos: () => planoAnexos(pacote()), _salvarAnexos: salvarAnexosNaPasta, pacote, geojson, captura: cap, _guardar: guardar, diagnostico, utmSulParaGeo, geoParaUtmSul, kmlLote, lerKml, compararKml,
            _kml: () => kmlCarregado, _setKml: (t, n) => { kmlCarregado = lerKml(t, n); desenhar(); return kmlCarregado; } };
})();
