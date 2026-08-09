---
autor: Flavia
modulo: PS
ticket:
criado: 09/08/2026
tags:
  - sap
  - rap
  - fiori-elements
  - ps
  - copel
  - kaffa
status: em-desenvolvimento
---
# Orçamento de Projetos (Fiori Elements + RAP)

> 📄 Documentação completa com todo o código-fonte, arquitetura e passo a
> passo: [[Orçamento de Projetos - Código Completo]]

## Objetivo
App para **Criar / Modificar / Exibir Orçamento de Projeto** (módulo PS),
integrado ao Kaffa via PEP (`I_WBSELEMENT`), com engine de cálculo de custo
Copel x Cliente (Material, Mão de Obra de Terceiros, Transporte, Remoção,
Frete US, MO 3º US, Remoção US).

Gerado com o Claude Code a partir de uma especificação funcional completa.
As três opções (Criar/Modificar/Exibir) viraram um único app de
**List Report + Object Page com draft**, já que mapeiam para os modos
padrão do Fiori Elements sobre a mesma entidade.

## Onde está o código
- Backend (ABAP/CDS/RAP, para importar via ADT):
  `C:\Users\flavi\projects\orcamentoprojetos-abap`
- Frontend (Fiori Elements V4):
  `C:\Users\flavi\projects\orcamentoprojetos`

## Objetos principais (backend)
| Objeto | Tipo | Papel |
|---|---|---|
| `zps_orcamento` | Tabela Z | Persistência (cabeçalho + versões) |
| `zcds_ps_ext_operations` | CDS | Operações PS03 do projeto (PROJ→PRPS→AFKO→AFVC) |
| `zcds_ps_external_services` | CDS | Junta com EBAN/ESLL → pacote de serviço |
| `zi_ps_orcamento` / `zc_ps_orcamento` | CDS interface/projection | RAP BO raiz |
| `zc_ps_orcamento` (bdef) | Behavior Definition | managed, draft |
| `zbp_ps_orcamento` | Classe de comportamento | validações, determinações, engine de custo |
| `zsd_ps_orcamento` | Service Definition | expõe o BO como OData V4 UI |

## Decisões tomadas
- Stack: **Fiori Elements V4 + RAP** (não CAP), consistente com os outros
  apps do ambiente (`cadastrogta`, `monitor` etc., mesmo backend
  `vhnacnc1ci.sap.naturaeco.com`, embora esses sejam OData V2/SEGW).
- Um único BO/app com draft cobre create/update/display — não foram feitos
  3 apps separados.
- Cálculo de custo isolado em métodos privados por linha do quadro
  (`calc_material`, `calc_mao_obra_terceiros`, `calc_transporte`,
  `calc_remocao`, `calc_frete_material_us`, `calc_mao_obra_terceiros_us`,
  `calc_remocao_us`), reaproveitados para as visões Copel e Cliente.

## Premissas assumidas (⚠️ validar)
Sem acesso a um sistema real ao gerar o código, várias tabelas/estruturas
citadas na especificação foram assumidas com nome/estrutura provisórios:
`ZZ1_PARMETROSCUSTOMIZADOS`, a "LISTA6" (a própria especificação diz que é
"tabela a ser desenvolvida"), tabela de requerentes (validação do
Projetista via login SAP), classificação rural/urbana de centro de custo,
lista de preços de materiais por vigência. Detalhes em
`orcamentoprojetos-abap/README.md`.

## List Report (front) - funcionalidades adicionadas
- Seleção única ou múltipla (`selectionMode: Multi`).
- Botão **Upload Massivo**: dialog de upload CSV/XLSX → action estática
  `Orcamento~importOrcamentos` no backend (parse + create em massa).
- Botão **Editar Selecionados**: linhas selecionadas viram editáveis inline
  (3 colunas customizadas: KaffaId, DataImportacao, TipoRede) via um
  modelo local `editState`; **Salvar Edição** persiste via `submitBatch()`.
- ⚠️ Ponto em aberto: como a entidade é draft-enabled, o PATCH direto pode
  precisar de orquestração `draftEdit`→`draftActivate` por linha - não
  validado contra sistema real.

## Status do motor de cálculo (revisão de 09/08/2026)
Estruturalmente completo (14 linhas do quadro Copel+Cliente implementadas),
mas **não validado contra sistema real**. Na revisão, corrigi 3 bugs reais
(query com campo inexistente em ZZ1_PARMETROSCUSTOMIZADOS, preço de
deslocamento buscado e nunca usado, warning de "serviço sem preço" que era
descartado). Ficou 1 desvio conhecido não corrigido, que precisa de decisão
do time funcional: `Mão de Obra 3º (US)` deveria ler
`I_MaintenanceOrderOperation` segundo a especificação, mas foi implementado
via `ZCDS_PS_EXTERNAL_SERVICES` (mesma fonte do item 02) - maior risco de
estar funcionalmente errado. Detalhes completos na seção 6 do documento
[[Orçamento de Projetos - Código Completo]].

## Pendências
- [ ] 🔴 Validar a fonte de dados de Mão de Obra 3º (US) (ver acima).
- [ ] 🔴 Criar as tabelas assumidas com o time funcional/ABAP.
- [ ] Confirmar os campos completos das CDS `ZCDS_PS_EXT_OPERATIONS` e
      `ZCDS_PS_EXTERNAL_SERVICES` (os prints enviados pareciam cortados).
- [ ] Importar os fontes via ADT, criar data elements (`DATA_ELEMENTS.md`)
      e a tabela de draft.
- [ ] Validar encadeamento PROJ→PRPS→AFKO→AFVC contra o sistema real.
- [ ] Testes unitários ABAP para cada `calc_*` antes de produção.

## Links relacionados
- [[Estudo de caso Rap API]] — material de estudo sobre RAP + CRUD Fiori.
- [[FioriClaude]] — plano de estudo Fiori.
