# Userscripts – Márcio Vicario Topografia

Scripts para o [Tampermonkey](https://www.tampermonkey.net/).

## Mapa Fácil → Gerenciador de Projetos

**Instalar / atualizar:** com o Tampermonkey instalado, abra
<https://raw.githubusercontent.com/MQJunior/userscripts/main/mapafacil_gerenciador.user.js>
e clique em **Instalar**. Depois disso o Tampermonkey procura versões novas sozinho
(ou em *Painel → Utilitários → Verificar atualizações*).

No [Mapa Fácil](https://portalmapa.goiania.go.gov.br/mapafacil/), ao clicar num lote ou setor, abre um painel com:

- lote, quadra, bairro/loteamento, logradouro, nº predial, CI, inscrição, IPTU;
- circunscrição cartorária e Plano Diretor;
- avisos (APP, nascente, risco geológico, declividade > 30%, área do aeroporto…);
- 📎 anexos (decreto de aprovação, planta do loteamento) com link para baixar e **📁 Salvar na pasta do setor**
  (Chrome/Edge: você escolhe a pasta; os arquivos saem como "Setor 01.pdf", "Setor 02.pdf"… + um índice "Setor - anexos.txt");
- 🏪 atividades econômicas (nome + CNAE), com **🗺 Mostrar no mapa** por categoria e **⬇ KML**;
- **📋 Copiar p/ Gerenciador**, **⬇ GeoJSON** (QGIS, SIRGAS 2000 / UTM 22S), **⬇ KML** do lote (Google Earth) e **⬇ Pacote**;
- **📐 Abrir KML levantado**: desenha o seu levantamento (polígono e pontos) no mapa do Mapa Fácil e compara com o lote da prefeitura
  (áreas, diferença, área em comum e maior afastamento entre as divisas).

O script lê as respostas que o próprio site já busca. Só consulta o servidor da prefeitura
quando você clica em **📎 Buscar anexos**. Não envia dados para nenhum outro lugar.

Diagnóstico (F12 → Console): `MFG.diagnostico()` e `MFG.pacote()`.

## Versões
- **1.5** – 📁 salvar os anexos na pasta do setor com o nome do setor (01, 02…) e índice .txt.
- **1.4** – ⬇ KML do lote; 📐 abrir KML do levantamento no mapa e comparar com o cadastro da prefeitura.
- **1.3** – clicar em outro setor/lote limpa a captura anterior (os anexos não se acumulam mais).
- **1.2** – atividades econômicas no mapa (ícone por categoria CNAE + nome a partir de 1:8.000), legenda, KML.
- **1.1** – setor/loteamento, anexos, atividades econômicas.
- **1.0** – ficha do lote, GeoJSON e pacote para o Gerenciador.
