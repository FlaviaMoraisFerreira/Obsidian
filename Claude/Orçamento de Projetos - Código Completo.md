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

# Orçamento de Projetos — Solução Completa (Fiori Elements + RAP)

Documentação de referência do app **Orçamento de Projetos**: backend ABAP/RAP (`orcamentoprojetos-abap`) + frontend Fiori Elements V4 (`orcamentoprojetos`), com o código-fonte completo de cada arquivo criado.

> Gerado com o Claude Code a partir da especificação funcional fornecida (Copel/Kaffa, módulo PS). **Sem acesso a um sistema SAP real** durante a construção — todo o código precisa ser importado, ativado e validado por um desenvolvedor ABAP com acesso ao ambiente antes de qualquer teste de aceite. As seções "Premissas" e "Pendências" listam, com honestidade, tudo que ainda depende dessa validação.

---

## 1. Resposta direta: o motor de cálculo está construído?

**Estruturalmente, sim** — as 14 linhas do quadro de custo (Copel + Cliente) têm um método implementado e estão conectadas na action `calculateCosts`. **Funcionalmente, não está validado** — nada aqui rodou contra um sistema SAP real, e duas lacunas concretas foram encontradas e corrigidas numa revisão desta própria conversa (detalhes na seção 6).

| # | Item do quadro de custo | Status | Observação |
|---|---|---|---|
| 01 | Material (R$) | ✅ Implementado | Depende de `ZPS_LISTA_PRECO_MAT` (tabela assumida, não existe ainda) |
| 02 | Mão de Obra de Terceiros (R$) | ✅ Implementado | Lista de serviços via `ZPS_LISTA6` — desvio da fonte citada na spec (`ZZ1_PARMETROSCUSTOMIZADOS`), ver §6 |
| 03 | Transporte (R$) | ⚠️ Implementado com lacuna | Conversão de unidade de peso não implementada (assume tudo já em KG) |
| 04 | Adição Patrimonial (1 a 3) | ✅ Implementado | Soma simples 01+02+03 |
| 05 | Custo de Remoção (R$) | ✅ Implementado | Usa o preço do 1º serviço de remoção cadastrado (assume tarifa única) |
| 06 | Custo da Obra (4+5) | ✅ Implementado | Soma simples 04+05 |
| — | Frete Material (US$) | ✅ Implementado | Inclui conversão de câmbio via `READ_EXCHANGE_RATE` |
| — | Mão de Obra 3º (US$) | ⚠️ **Desvio conhecido** | A especificação descreve esta regra via `I_MaintenanceOrderOperation` (ordens de manutenção); implementado via `ZCDS_PS_EXTERNAL_SERVICES` por consistência com o item 02 — **maior risco de estar funcionalmente errado**, revisar prioritariamente |
| — | Remoção (US) | ✅ Implementado | |
| — | Total de US | ✅ Implementado | Soma simples |
| — | Visão **Cliente** (todas as linhas acima) | ✅ Implementado | Reaproveita os mesmos métodos com a flag `iv_cliente`, filtrando por `INERENTE_CLIENTE`; Transporte e Frete US zerados por regra |
| — | Regra de exceção (serviço sem preço) | ✅ Implementado | Warnings coletados em `mt_calc_warnings` e devolvidos via `reported-orcamento` |
| — | Testes unitários ABAP | ❌ Não implementado | Nenhum `LTC_...` criado |
| — | Validação contra sistema real | ❌ Não realizado | Nada foi testado contra um SAP real — não há ferramenta de criação de objetos ABAP neste ambiente |

---

## 2. Arquitetura

```mermaid
flowchart LR
    subgraph Frontend["orcamentoprojetos (Fiori Elements V4)"]
        LR["List Report\n(seleção múltipla,\nedição inline,\nupload massivo)"]
        OP["Object Page\n(Criar / Modificar / Exibir)"]
        LR -- navega --> OP
    end

    subgraph Backend["orcamentoprojetos-abap (RAP)"]
        SRV["ZSD_PS_ORCAMENTO\n(Service Definition\n+ Binding OData V4)"]
        BO["ZC_PS_Orcamento\n(RAP BO, draft)"]
        BP["ZBP_PS_ORCAMENTO\n(Behavior: validações,\ndeterminations,\nengine de custo)"]
        TAB[("ZPS_ORCAMENTO\n(tabela Z)")]
        CDS1["ZCDS_PS_EXT_OPERATIONS"]
        CDS2["ZCDS_PS_EXTERNAL_SERVICES"]
        SRV --> BO --> BP --> TAB
        BP --> CDS1
        BP --> CDS2
    end

    subgraph SAPStd["Objetos SAP padrão / Kaffa"]
        WBS["I_WBSElement\n(+ campos ZZ1_* do Kaffa)"]
        RES["I_ReservationDocumentItem"]
        SVCPKG["I_ServicePackage / ESLL"]
        NET["PROJ / PRPS / AFKO / AFVC"]
    end

    Frontend <-- "OData V4" --> SRV
    BP --> WBS
    BP --> RES
    BP --> SVCPKG
    CDS1 --> NET
    CDS2 --> CDS1
```

**Por que um único app cobre Criar/Modificar/Exibir**: as três opções do requisito mapeiam diretamente para os modos padrão do Object Page do Fiori Elements (create / edit / display) sobre a mesma entidade `Orcamento`. Não foram feitas 3 apps separadas.

---

## 3. Passo a passo da construção

1. **Tabela Z** (`zps_orcamento.tabl.abap`) — persistência do cabeçalho do orçamento, uma linha por versão/projeto.
2. **Duas CDS de leitura** (`zcds_ps_ext_operations`, `zcds_ps_external_services`) — a partir dos campos que você enviou por print, encadeando `PROJ→PRPS→AFKO→AFVC` (operações PS03) e depois juntando com `EBAN`/`ESLL` para trazer o pacote de serviço.
3. **CDS interface + projection do RAP BO** (`zi_ps_orcamento`, `zc_ps_orcamento`) — expõe a tabela Z como entidade RAP.
4. **Behavior Definition** (`zc_ps_orcamento.bdef.asbdef`) — managed, draft-enabled; declara create/update/delete, campos obrigatórios/somente-leitura, 2 determinations, 1 validation, 1 action de instância (`calculateCosts`) e 1 action estática (`importOrcamentos`).
5. **Classe de comportamento** (`zbp_ps_orcamento.clas.abap`) — implementa:
   - `fillFromProject`: ao informar o Nº Projeto SAP, busca dados do PEP via `I_WBSElement`, calcula a próxima versão, resolve Solicitante/Protocolo/Projetista.
   - `validateRedeCentroCusto`: valida rede rural/urbana × centro de custo, e contrato subterrâneo × prefixo D42/D43.
   - `calculateCosts` / `deriveCosts`: orquestra os 14 métodos `calc_*` do motor de custo (Copel + Cliente).
   - `importOrcamentos`: parse de CSV em base64 → create em massa.
6. **Metadata Extension** (`zc_ps_orcamento.metadata.uiannotation`) — organiza os campos em 5 facetas: Dados Gerais, Dados Técnicos, Instalado/Retirado, Custo Copel, Custo Cliente.
7. **Service Definition** (`zsd_ps_orcamento.srvd.asddls`) + Service Binding (criado via wizard do ADT, documentado em `SERVICE_BINDING.md`).
8. **App Fiori Elements** (`orcamentoprojetos/`) — List Report + Object Page V4 apontando para o serviço.
9. **Customizações do List Report**: seleção múltipla, 3 colunas editáveis inline, botões Upload Massivo / Editar Selecionados / Salvar / Cancelar, via `manifest.json` + controller extension + fragments.

---

## 4. Código completo — Backend (`orcamentoprojetos-abap`)

### 4.1 `src/zps_orcamento.tabl.abap` — tabela Z

<details><summary>Ver código</summary>

```abap
"! Tabela Z de persistência do Orçamento de Projeto (cabeçalho + versões).
"! Uma linha = uma versão de orçamento de um projeto (chave: projeto + versão).
@EndUserText.label : 'Orçamento de Projeto - Cabeçalho'
@AbapCatalog.enhancement.category : #NOT_EXTENSIBLE
@AbapCatalog.tableCategory : #TRANSPARENT
@AbapCatalog.deliveryClass : #A
@AbapCatalog.dataMaintenance : #RESTRICTED
define table zps_orcamento {

  key client             : abap.clnt not null;
  key uuid                : sysuuid_x16 not null;

  "-------------------------------------------------------------------
  " Dados gerais
  "-------------------------------------------------------------------
  pspid                    : ps_pspid;               "Nº Projeto SAP (PROJ-PSPID) - informado pelo usuário
  kaffa_id                 : zps_de_kaffa_id;         "Nº ID KAFFA (vinculado ao PEP via I_WBSELEMENT)
  versao                   : zps_de_versao;           "Versão de orçamento - gerada automaticamente (1, 2, 3...)
  data_importacao          : dats;                    "Data da importação - informado pelo usuário
  tipo_rede                : zps_de_tipo_rede;         "Tipo de rede (RURAL / URBANA) - vindo do Kaffa (I_WBSELEMENT)
  valor_us                 : zps_de_valor_us;          "Valor de US - vindo do Kaffa (I_WBSELEMENT)
  cod_municipio             : zps_de_cod_municipio;     "Código do Município - incluído pelo Kaffa, vinculado ao PEP
  solicitante               : ad_name_text;             "Preenchido automaticamente ao informar o Projeto
  protocolo                 : zps_de_protocolo;         "Preenchido automaticamente ao informar o Projeto
  projetista                 : ad_name_text;             "Projetista (sistema de projetos OU login SAP validado)
  prazo_execucao             : zps_de_prazo_execucao;    "Prazo de Execução (I_WBSELEMENT) - dias
  descricao_obra             : ps_post1;                 "Descrição da Obra (I_WBSELEMENT)

  status                     : zps_de_status;            "Status do orçamento (0=Em edição,1=Calculado,2=Aprovado...)

  "-------------------------------------------------------------------
  " Dados técnicos
  "-------------------------------------------------------------------
  tipo_contrato               : zps_de_tipo_contrato;     "Tipo de Contrato (I_WBSELEMENT) - ex.: SUBTERRANEO/AEREO
  tipo_obra                   : zps_de_tipo_obra;         "Tipo de Obra (I_WBSELEMENT)
  centro_custo_projeto          : kostl;                    "Centro de Custo do Projeto (I_WBSELEMENT)
  centro_custo_obra             : kostl;                    "Centro de Custo da Obra (I_WBSELEMENT)
  centro_custo_solicitante       : kostl;                    "Centro de Custo Solicitante (coletado do PROJ/PRPS)
  equipe_propria                : zps_de_flag;              "Equipe própria (I_WBSELEMENT)
  plano_obra                    : zps_de_plano_obra;        "Plano de Obra (I_WBSELEMENT)
  evento_especial                : zps_de_flag;              "Evento Especial (I_WBSELEMENT)
  bairro_cidade                  : zps_de_bairro_cidade;     "Bairro/Cidade - informado pelo usuário
  tensao_fase                    : zps_de_tensao_fase;       "Tensão de fase (I_WBSELEMENT)
  num_fases                      : zps_de_num_fases;         "Nº de Fases (I_WBSELEMENT)
  pep_odi                        : ps_posid;                 "PEP ODI (I_WBSELEMENT)
  pep_odd                        : ps_posid;                 "PEP ODD (I_WBSELEMENT)
  pep_ods                        : ps_posid;                 "PEP ODS (I_WBSELEMENT)

  ext_rede_ld_instalada_km        : zps_de_qtd_dec;          "Extensão de Rede e/ou LD (km) Instalada
  postos_transf_instalados        : zps_de_qtd_int;          "Posto(s) de Transformação Instalado(s)
  kvas_instalados                  : zps_de_qtd_dec;          "kVAs Instalados
  postes_instalados                : zps_de_qtd_int;          "Poste(s) Instalado(s)
  num_consumidores                  : zps_de_qtd_int;          "Nº de Consumidores
  ext_rede_ld_retirada_km            : zps_de_qtd_dec;          "Extensão de Rede e/ou LD (km) Retirada
  postos_transf_retirados            : zps_de_qtd_int;          "Posto(s) de Transformação Retirado(s)
  kvas_retirados                      : zps_de_qtd_dec;          "kVAs Retirado(s)
  postes_retirados                    : zps_de_qtd_int;          "Poste(s) Retirado(s)

  inicio_previsao                      : dats;                    "Início Previsão (I_WBSELEMENT)
  fim_previsao                          : dats;                    "Fim Previsão (I_WBSELEMENT)
  inicio_real                            : dats;                    "Início Real (I_WBSELEMENT)
  fim_real                                : dats;                    "Fim Real (PROJ/PRPS)

  "-------------------------------------------------------------------
  " Dados de custo COPEL (R$ e US)
  "-------------------------------------------------------------------
  copel_material                    : zps_de_valor;   "01. Material (R$)
  copel_mao_obra_terceiros           : zps_de_valor;   "02. Mão de Obra de Terceiros (R$)
  copel_transporte                    : zps_de_valor;   "03. Transporte (R$)
  copel_adicao_patrimonial             : zps_de_valor;   "04. Adição Patrimonial (1 a 3)
  copel_custo_remocao                   : zps_de_valor;   "05. Custo de Remoção (R$)
  copel_custo_obra                       : zps_de_valor;   "06. Custo da Obra (4+5)

  copel_frete_material_us                 : zps_de_valor;   "Frete Material (US$)
  copel_mao_obra_terceiros_us              : zps_de_valor;   "Mão de Obra 3º (US$)
  copel_remocao_us                          : zps_de_valor;   "Remoção (US$)
  copel_total_us                             : zps_de_valor;   "Total de US

  "-------------------------------------------------------------------
  " Dados de custo CLIENTE (R$ e US) - mesma estrutura, filtrando
  " apenas materiais/tarefas marcados como inerentes ao cliente
  "-------------------------------------------------------------------
  cliente_material                    : zps_de_valor;  "01. Material
  cliente_mao_obra_terceiros           : zps_de_valor;  "02. Mão de Obra de Terceiros
  cliente_transporte                    : zps_de_valor;  "03. Transporte (sempre zero)
  cliente_adicao_patrimonial             : zps_de_valor;  "04. Adição Patrimonial (1 a 3)
  cliente_custo_remocao                   : zps_de_valor;  "05. Custo de Remoção
  cliente_custo_obra                       : zps_de_valor;  "06. Custo da Obra (4+5)

  cliente_frete_material_us                 : zps_de_valor;  "Frete Material (US$) - sempre zero
  cliente_mao_obra_terceiros_us              : zps_de_valor;  "Mão de Obra 3º (US$)
  cliente_remocao_us                          : zps_de_valor;  "Remoção (US$)
  cliente_total_us                             : zps_de_valor;  "Total de US

  "-------------------------------------------------------------------
  " Campos técnicos RAP / administrativos
  "-------------------------------------------------------------------
  local_last_changed_at    : abp_locinst_lastchange_tstmp;
  last_changed_at           : abp_lastchange_tstmp;
  created_by                : abp_creation_user;
  created_at                : abp_creation_tstmp;
  last_changed_by            : abp_locinst_lastchange_user;

}
```

</details>

### 4.2 `src/zcds_ps_ext_operations.ddls.asddls`

<details><summary>Ver código</summary>

```abap
"! ATENÇÃO: encadeamento PROJ->PRPS->AFKO->AFVC segue o modelo padrão do PS
"! (AFKO-PSPEL = WBS a que a rede está atribuída; AFKO-AUFPL = roteiro de operações).
"! Validar contra o sistema real - pode ser necessário restringir AUFK-AUTYP
"! (categoria de ordem = rede) caso o mandante tenha outras ordens com o mesmo AUFPL.
@AbapCatalog.sqlViewName: 'ZCDSVPSEXTOP'
@AbapCatalog.compiler.compareFilter: true
@AbapCatalog.preserveKey: true
@AccessControl.authorizationCheck: #CHECK
@EndUserText.label: 'Operações Externas do Projeto (PS03)'
@VDM.viewType: #BASIC
define view ZCDS_PS_EXT_OPERATIONS

  as select from        proj
    inner join           prps  on  prps.psphi = proj.pspnr
    inner join           afko  on  afko.pspel = prps.pspnr
    inner join           aufk  on  aufk.aufnr = afko.aufnr
    inner join           afvc  on  afvc.aufpl = afko.aufpl
    left outer join      eban  on  eban.banfn = afvc.banfn
                                and eban.bnfpo = afvc.bnfpo

{
      key proj.pspid,                  --Código Externo do Projeto
      key prps.posid,                  --Código Externo do PEP
      key aufk.aufnr,                  --Diagrama (Network/Ordem)
      key afvc.aufpl,                  --Nº Lista de Operações
      key afvc.aplzl,                  --Contador de Operações
          afvc.vornr,                  --Número da Operação
          afvc.ltxa1,                  --Descrição da Operação
          afvc.steus,                  --Chave de Controle (filtro = 'PS03')
          afvc.banfn,                  --Requisição de Compra gerada pela operação
          afvc.bnfpo,                  --Item da Requisição de Compra
          eban.pckng                   --Indicador de Pacote de Serviços (EBAN-PCKNG)

}
where
  afvc.steus = 'PS03'
```

</details>

### 4.3 `src/zcds_ps_external_services.ddls.asddls`

<details><summary>Ver código</summary>

```abap
"! View final de serviços terceirizados/externos do projeto.
"! Consome ZCDS_PS_EXT_OPERATIONS (alias OPS) e junta com a requisição de
"! compra (EBAN) e o pacote de serviços (ESLL) para trazer preço/quantidade.
@AbapCatalog.sqlViewName: 'ZCDSVPSEXTSRV'
@AbapCatalog.compiler.compareFilter: true
@AbapCatalog.preserveKey: true
@AccessControl.authorizationCheck: #CHECK
@EndUserText.label: 'Serviços Externos do Projeto'
@VDM.viewType: #BASIC
define view ZCDS_PS_EXTERNAL_SERVICES

  as select from        ZCDS_PS_EXT_OPERATIONS as ops
    inner join           eban                    as ebn  on  ebn.banfn = ops.banfn
                                                          and ebn.bnfpo = ops.bnfpo
    inner join           esll                    as srv  on  srv.packno = ebn.packno

{
      key ops.pspid                                          as projeto,
      key ops.posid                                          as elemento_pep,
      key ops.aufnr                                           as network,
      key ops.vornr                                            as operacao,
      key ops.banfn                                             as requisicao_compra,
      key ops.bnfpo                                              as item_requisicao,
      key srv.srvpos                                              as codigo_servico,
          ops.ltxa1                                                as desc_operacao,
          srv.ktext1                                                as desc_servico,

          @Semantics.quantity.unitOfMeasure: 'unidade_medida'
          srv.menge                                                  as quantidade,
          srv.meins                                                   as unidade_medida,

          @Semantics.amount.currencyCode: 'moeda'
          srv.tbtwr                                                    as valor_unitario,
          srv.waers                                                     as moeda,

          ebn.ekorg                                                      as org_compras,
          ebn.matkl                                                       as grupo_mercadorias

}
```

</details>

### 4.4 `src/zi_ps_orcamento.ddls.asddls` — CDS interface

<details><summary>Ver código</summary>

```abap
@AbapCatalog.sqlViewName: 'ZIPSORCAMENTO'
@AccessControl.authorizationCheck: #NOT_REQUIRED
@EndUserText.label: 'Orçamento de Projeto - Interface'
@VDM.viewType: #BASIC
@ObjectModel.usageType: {
  serviceQuality: #X,
  sizeCategory: #S,
  dataClass: #TRANSACTIONAL
}
define root view entity ZI_PS_Orcamento
  as select from zps_orcamento
{
  key uuid                          as Uuid,
      pspid                          as Pspid,
      kaffa_id                        as KaffaId,
      versao                          as Versao,
      data_importacao                  as DataImportacao,
      tipo_rede                        as TipoRede,
      valor_us                          as ValorUs,
      cod_municipio                      as CodMunicipio,
      solicitante                         as Solicitante,
      protocolo                            as Protocolo,
      projetista                            as Projetista,
      prazo_execucao                         as PrazoExecucao,
      descricao_obra                          as DescricaoObra,
      status                                    as Status,

      tipo_contrato                             as TipoContrato,
      tipo_obra                                  as TipoObra,
      centro_custo_projeto                        as CentroCustoProjeto,
      centro_custo_obra                            as CentroCustoObra,
      centro_custo_solicitante                      as CentroCustoSolicitante,
      equipe_propria                                 as EquipePropria,
      plano_obra                                      as PlanoObra,
      evento_especial                                  as EventoEspecial,
      bairro_cidade                                     as BairroCidade,
      tensao_fase                                        as TensaoFase,
      num_fases                                           as NumFases,
      pep_odi                                              as PepOdi,
      pep_odd                                               as PepOdd,
      pep_ods                                                as PepOds,

      ext_rede_ld_instalada_km                                as ExtRedeLdInstaladaKm,
      postos_transf_instalados                                 as PostosTransfInstalados,
      kvas_instalados                                           as KvasInstalados,
      postes_instalados                                          as PostesInstalados,
      num_consumidores                                            as NumConsumidores,
      ext_rede_ld_retirada_km                                      as ExtRedeLdRetiradaKm,
      postos_transf_retirados                                       as PostosTransfRetirados,
      kvas_retirados                                                 as KvasRetirados,
      postes_retirados                                                as PostesRetirados,

      inicio_previsao                                                  as InicioPrevisao,
      fim_previsao                                                      as FimPrevisao,
      inicio_real                                                        as InicioReal,
      fim_real                                                            as FimReal,

      copel_material                                                      as CopelMaterial,
      copel_mao_obra_terceiros                                             as CopelMaoObraTerceiros,
      copel_transporte                                                      as CopelTransporte,
      copel_adicao_patrimonial                                               as CopelAdicaoPatrimonial,
      copel_custo_remocao                                                     as CopelCustoRemocao,
      copel_custo_obra                                                         as CopelCustoObra,
      copel_frete_material_us                                                   as CopelFreteMaterialUs,
      copel_mao_obra_terceiros_us                                                as CopelMaoObraTerceirosUs,
      copel_remocao_us                                                            as CopelRemocaoUs,
      copel_total_us                                                               as CopelTotalUs,

      cliente_material                                                              as ClienteMaterial,
      cliente_mao_obra_terceiros                                                     as ClienteMaoObraTerceiros,
      cliente_transporte                                                              as ClienteTransporte,
      cliente_adicao_patrimonial                                                       as ClienteAdicaoPatrimonial,
      cliente_custo_remocao                                                             as ClienteCustoRemocao,
      cliente_custo_obra                                                                 as ClienteCustoObra,
      cliente_frete_material_us                                                           as ClienteFreteMaterialUs,
      cliente_mao_obra_terceiros_us                                                        as ClienteMaoObraTerceirosUs,
      cliente_remocao_us                                                                    as ClienteRemocaoUs,
      cliente_total_us                                                                       as ClienteTotalUs,

      @Semantics.systemDateTime.localInstanceLastChangedAt: true
      local_last_changed_at                                                                   as LocalLastChangedAt,
      @Semantics.systemDateTime.lastChangedAt: true
      last_changed_at                                                                          as LastChangedAt,
      @Semantics.user.createdBy: true
      created_by                                                                                as CreatedBy,
      @Semantics.systemDateTime.createdAt: true
      created_at                                                                                 as CreatedAt,
      @Semantics.user.lastChangedBy: true
      last_changed_by                                                                            as LastChangedBy
}
```

</details>

### 4.5 `src/zc_ps_orcamento.ddls.asddls` — CDS projection (RAP root)

<details><summary>Ver código</summary>

```abap
@AccessControl.authorizationCheck: #CHECK
@EndUserText.label: 'Orçamento de Projeto'
@Metadata.allowExtensions: true
@Search.searchable: true
@ObjectModel.semanticKey: ['Pspid', 'Versao']
define root view entity ZC_PS_Orcamento
  provider contract transactional_query
  as projection on ZI_PS_Orcamento as Orcamento
{
      @Search.defaultSearchElement: true
  key Uuid,
      @Search.defaultSearchElement: true
      Pspid,
      KaffaId,
      Versao,
      DataImportacao,
      TipoRede,
      ValorUs,
      CodMunicipio,
      Solicitante,
      Protocolo,
      Projetista,
      PrazoExecucao,
      DescricaoObra,
      Status,

      TipoContrato,
      TipoObra,
      CentroCustoProjeto,
      CentroCustoObra,
      CentroCustoSolicitante,
      EquipePropria,
      PlanoObra,
      EventoEspecial,
      BairroCidade,
      TensaoFase,
      NumFases,
      PepOdi,
      PepOdd,
      PepOds,

      ExtRedeLdInstaladaKm,
      PostosTransfInstalados,
      KvasInstalados,
      PostesInstalados,
      NumConsumidores,
      ExtRedeLdRetiradaKm,
      PostosTransfRetirados,
      KvasRetirados,
      PostesRetirados,

      InicioPrevisao,
      FimPrevisao,
      InicioReal,
      FimReal,

      CopelMaterial,
      CopelMaoObraTerceiros,
      CopelTransporte,
      CopelAdicaoPatrimonial,
      CopelCustoRemocao,
      CopelCustoObra,
      CopelFreteMaterialUs,
      CopelMaoObraTerceirosUs,
      CopelRemocaoUs,
      CopelTotalUs,

      ClienteMaterial,
      ClienteMaoObraTerceiros,
      ClienteTransporte,
      ClienteAdicaoPatrimonial,
      ClienteCustoRemocao,
      ClienteCustoObra,
      ClienteFreteMaterialUs,
      ClienteMaoObraTerceirosUs,
      ClienteRemocaoUs,
      ClienteTotalUs,

      LocalLastChangedAt,
      LastChangedAt,
      CreatedBy,
      CreatedAt,
      LastChangedBy,

      /* campos técnicos de draft */
      _DraftAdministrativeData : redirected to composition child DraftAdministrativeData

}
```

</details>

### 4.6 `src/zc_ps_orcamento.bdef.asbdef` — Behavior Definition

<details><summary>Ver código</summary>

```abap
managed implementation in class zbp_ps_orcamento unique;
strict ( 2 );

define behavior for ZC_PS_Orcamento alias Orcamento
persistent table zps_orcamento
draft table zps_orcamento_d   "tabela de draft (gerada via ADT wizard)
lock master
authorization master ( instance )
etag master LocalLastChangedAt
{
  create;
  update;
  delete;

  field ( readonly )
    Uuid, Versao, Solicitante, Protocolo, Status,
    CentroCustoSolicitante, PepOdi, PepOdd, PepOds,
    InicioPrevisao, FimPrevisao, FimReal,
    CopelMaterial, CopelMaoObraTerceiros, CopelTransporte,
    CopelAdicaoPatrimonial, CopelCustoRemocao, CopelCustoObra,
    CopelFreteMaterialUs, CopelMaoObraTerceirosUs, CopelRemocaoUs, CopelTotalUs,
    ClienteMaterial, ClienteMaoObraTerceiros, ClienteTransporte,
    ClienteAdicaoPatrimonial, ClienteCustoRemocao, ClienteCustoObra,
    ClienteFreteMaterialUs, ClienteMaoObraTerceirosUs, ClienteRemocaoUs, ClienteTotalUs;

  field ( mandatory )
    Pspid, TipoRede, DataImportacao;

  " ---- Determinações -----------------------------------------------
  " Ao informar/alterar o Nº Projeto SAP: busca dados do PEP (I_WBSELEMENT),
  " calcula a próxima versão, preenche Solicitante/Protocolo/Projetista/
  " Centro de Custo Solicitante e datas previstas.
  determination fillFromProject on modify { field Pspid; }

  " Valida a regra de tipo de rede x centro de custo x tipo de contrato.
  validation validateRedeCentroCusto on save { field TipoRede, TipoContrato, CentroCustoProjeto, CentroCustoObra; }

  " ---- Ações ----------------------------------------------------------
  " Dispara o motor de cálculo de custos (Copel e Cliente) com base no
  " projeto/PEPs informados. Pode ser chamada manualmente ou automaticamente
  " on save (ver determination calculateCosts).
  action ( features : instance ) calculateCosts result [1] $self;

  determination deriveCosts on save { field TipoRede, TipoContrato, PepOdi, PepOdd, PepOds; }

  " Upload Massivo: action estática (unbound), chamada pelo botão
  " "Upload Massivo" do List Report (ver webapp/ext/controller/ListReportExt.js).
  static action importOrcamentos parameter ZPS_A_MassUploadParam result [1..*] $self;

  mapping for zps_orcamento
  {
    Uuid                       = uuid;
    Pspid                      = pspid;
    KaffaId                    = kaffa_id;
    Versao                     = versao;
    DataImportacao             = data_importacao;
    TipoRede                   = tipo_rede;
    ValorUs                    = valor_us;
    CodMunicipio               = cod_municipio;
    Solicitante                = solicitante;
    Protocolo                  = protocolo;
    Projetista                 = projetista;
    PrazoExecucao               = prazo_execucao;
    DescricaoObra                = descricao_obra;
    Status                        = status;

    TipoContrato                   = tipo_contrato;
    TipoObra                        = tipo_obra;
    CentroCustoProjeto                = centro_custo_projeto;
    CentroCustoObra                    = centro_custo_obra;
    CentroCustoSolicitante               = centro_custo_solicitante;
    EquipePropria                          = equipe_propria;
    PlanoObra                                = plano_obra;
    EventoEspecial                             = evento_especial;
    BairroCidade                                 = bairro_cidade;
    TensaoFase                                     = tensao_fase;
    NumFases                                         = num_fases;
    PepOdi                                             = pep_odi;
    PepOdd                                               = pep_odd;
    PepOds                                                 = pep_ods;

    ExtRedeLdInstaladaKm                                     = ext_rede_ld_instalada_km;
    PostosTransfInstalados                                     = postos_transf_instalados;
    KvasInstalados                                               = kvas_instalados;
    PostesInstalados                                               = postes_instalados;
    NumConsumidores                                                  = num_consumidores;
    ExtRedeLdRetiradaKm                                                = ext_rede_ld_retirada_km;
    PostosTransfRetirados                                                = postos_transf_retirados;
    KvasRetirados                                                          = kvas_retirados;
    PostesRetirados                                                          = postes_retirados;

    InicioPrevisao                                                             = inicio_previsao;
    FimPrevisao                                                                  = fim_previsao;
    InicioReal                                                                     = inicio_real;
    FimReal                                                                          = fim_real;

    CopelMaterial                                                                      = copel_material;
    CopelMaoObraTerceiros                                                                = copel_mao_obra_terceiros;
    CopelTransporte                                                                        = copel_transporte;
    CopelAdicaoPatrimonial                                                                   = copel_adicao_patrimonial;
    CopelCustoRemocao                                                                          = copel_custo_remocao;
    CopelCustoObra                                                                               = copel_custo_obra;
    CopelFreteMaterialUs                                                                           = copel_frete_material_us;
    CopelMaoObraTerceirosUs                                                                          = copel_mao_obra_terceiros_us;
    CopelRemocaoUs                                                                                     = copel_remocao_us;
    CopelTotalUs                                                                                         = copel_total_us;

    ClienteMaterial                                                                                        = cliente_material;
    ClienteMaoObraTerceiros                                                                                  = cliente_mao_obra_terceiros;
    ClienteTransporte                                                                                          = cliente_transporte;
    ClienteAdicaoPatrimonial                                                                                     = cliente_adicao_patrimonial;
    ClienteCustoRemocao                                                                                            = cliente_custo_remocao;
    ClienteCustoObra                                                                                                 = cliente_custo_obra;
    ClienteFreteMaterialUs                                                                                             = cliente_frete_material_us;
    ClienteMaoObraTerceirosUs                                                                                            = cliente_mao_obra_terceiros_us;
    ClienteRemocaoUs                                                                                                       = cliente_remocao_us;
    ClienteTotalUs                                                                                                           = cliente_total_us;

    LocalLastChangedAt = local_last_changed_at;
    LastChangedAt       = last_changed_at;
    CreatedBy             = created_by;
    CreatedAt               = created_at;
    LastChangedBy             = last_changed_by;
  }
}
```

</details>

### 4.7 `src/zps_a_massuploadparam.ddls.asddls` — parâmetro da action de upload

<details><summary>Ver código</summary>

```abap
"! Parâmetro da action estática (unbound) Orcamento~importOrcamentos.
"! FileContent vem em base64 a partir do FileReader/FileUploader do front
"! (ver webapp/ext/controller/ListReportExt.controller.js#_callImportAction).
@EndUserText.label: 'Parâmetro - Upload Massivo de Orçamentos'
@ObjectModel.usageType: {
  serviceQuality: #X,
  sizeCategory: #S,
  dataClass: #MIXED
}
define abstract entity ZPS_A_MassUploadParam
{
  FileName    : abap.string( 0 );
  MimeType    : abap.string( 0 );
  FileContent : abap.string( 0 );
}
```

</details>

### 4.8 `src/zc_ps_orcamento.metadata.uiannotation` — anotações de UI

<details><summary>Ver código</summary>

```abap
@Metadata.layer: #CORE
@UI: {
  headerInfo: {
    typeName: 'Orçamento de Projeto',
    typeNamePlural: 'Orçamentos de Projeto',
    title: { type: #STANDARD, value: 'Pspid' },
    description: { type: #STANDARD, value: 'DescricaoObra' }
  }
}
annotate entity ZC_PS_Orcamento with
{
  @UI.facet: [
    { id: 'DadosGerais',   purpose: #STANDARD, type: #IDENTIFICATION_REFERENCE, label: 'Dados Gerais',          position: 10 },
    { id: 'DadosTecnicos', purpose: #STANDARD, type: #FIELDGROUP_REFERENCE, targetQualifier: 'DadosTecnicos',   label: 'Dados Técnicos',       position: 20 },
    { id: 'InstalRetir',   purpose: #STANDARD, type: #FIELDGROUP_REFERENCE, targetQualifier: 'InstalRetir',     label: 'Instalado / Retirado', position: 30 },
    { id: 'CustoCopel',    purpose: #STANDARD, type: #FIELDGROUP_REFERENCE, targetQualifier: 'CustoCopel',      label: 'Dados de Custo Copel',  position: 40 },
    { id: 'CustoCliente',  purpose: #STANDARD, type: #FIELDGROUP_REFERENCE, targetQualifier: 'CustoCliente',    label: 'Dados de Custo Cliente', position: 50 }
  ]

  @UI.lineItem: [ { position: 10, importance: #HIGH } ]
  @UI.identification: [ { position: 10 } ]
  @UI.selectionField: [ { position: 10 } ]
  Pspid;

  @UI.lineItem: [ { position: 20 } ]
  @UI.identification: [ { position: 20 } ]
  KaffaId;

  @UI.lineItem: [ { position: 30 } ]
  @UI.identification: [ { position: 30 } ]
  Versao;

  @UI.lineItem: [ { position: 40 } ]
  @UI.identification: [ { position: 40 } ]
  @UI.selectionField: [ { position: 20 } ]
  DataImportacao;

  @UI.lineItem: [ { position: 50 } ]
  @UI.identification: [ { position: 50 } ]
  @UI.selectionField: [ { position: 30 } ]
  TipoRede;

  @UI.identification: [ { position: 60 } ]
  ValorUs;
  @UI.identification: [ { position: 70 } ]
  CodMunicipio;
  @UI.identification: [ { position: 80 } ]
  Solicitante;
  @UI.identification: [ { position: 90 } ]
  Protocolo;
  @UI.identification: [ { position: 100 } ]
  Projetista;
  @UI.identification: [ { position: 110 } ]
  PrazoExecucao;
  @UI.identification: [ { position: 120 } ]
  DescricaoObra;
  @UI.lineItem: [ { position: 60 } ]
  @UI.identification: [ { position: 130 } ]
  Status;

  @UI.fieldGroup: [ { qualifier: 'DadosTecnicos', position: 10 } ] TipoContrato;
  @UI.fieldGroup: [ { qualifier: 'DadosTecnicos', position: 20 } ] TipoObra;
  @UI.fieldGroup: [ { qualifier: 'DadosTecnicos', position: 30 } ] CentroCustoProjeto;
  @UI.fieldGroup: [ { qualifier: 'DadosTecnicos', position: 40 } ] CentroCustoObra;
  @UI.fieldGroup: [ { qualifier: 'DadosTecnicos', position: 50 } ] CentroCustoSolicitante;
  @UI.fieldGroup: [ { qualifier: 'DadosTecnicos', position: 60 } ] EquipePropria;
  @UI.fieldGroup: [ { qualifier: 'DadosTecnicos', position: 70 } ] PlanoObra;
  @UI.fieldGroup: [ { qualifier: 'DadosTecnicos', position: 80 } ] EventoEspecial;
  @UI.fieldGroup: [ { qualifier: 'DadosTecnicos', position: 90 } ] BairroCidade;
  @UI.fieldGroup: [ { qualifier: 'DadosTecnicos', position: 100 } ] TensaoFase;
  @UI.fieldGroup: [ { qualifier: 'DadosTecnicos', position: 110 } ] NumFases;
  @UI.fieldGroup: [ { qualifier: 'DadosTecnicos', position: 120 } ] PepOdi;
  @UI.fieldGroup: [ { qualifier: 'DadosTecnicos', position: 130 } ] PepOdd;
  @UI.fieldGroup: [ { qualifier: 'DadosTecnicos', position: 140 } ] PepOds;
  @UI.fieldGroup: [ { qualifier: 'DadosTecnicos', position: 150 } ] InicioPrevisao;
  @UI.fieldGroup: [ { qualifier: 'DadosTecnicos', position: 160 } ] FimPrevisao;
  @UI.fieldGroup: [ { qualifier: 'DadosTecnicos', position: 170 } ] InicioReal;
  @UI.fieldGroup: [ { qualifier: 'DadosTecnicos', position: 180 } ] FimReal;

  @UI.fieldGroup: [ { qualifier: 'InstalRetir', position: 10 } ] ExtRedeLdInstaladaKm;
  @UI.fieldGroup: [ { qualifier: 'InstalRetir', position: 20 } ] PostosTransfInstalados;
  @UI.fieldGroup: [ { qualifier: 'InstalRetir', position: 30 } ] KvasInstalados;
  @UI.fieldGroup: [ { qualifier: 'InstalRetir', position: 40 } ] PostesInstalados;
  @UI.fieldGroup: [ { qualifier: 'InstalRetir', position: 50 } ] NumConsumidores;
  @UI.fieldGroup: [ { qualifier: 'InstalRetir', position: 60 } ] ExtRedeLdRetiradaKm;
  @UI.fieldGroup: [ { qualifier: 'InstalRetir', position: 70 } ] PostosTransfRetirados;
  @UI.fieldGroup: [ { qualifier: 'InstalRetir', position: 80 } ] KvasRetirados;
  @UI.fieldGroup: [ { qualifier: 'InstalRetir', position: 90 } ] PostesRetirados;

  @UI.fieldGroup: [ { qualifier: 'CustoCopel', position: 10 } ] CopelMaterial;
  @UI.fieldGroup: [ { qualifier: 'CustoCopel', position: 20 } ] CopelMaoObraTerceiros;
  @UI.fieldGroup: [ { qualifier: 'CustoCopel', position: 30 } ] CopelTransporte;
  @UI.fieldGroup: [ { qualifier: 'CustoCopel', position: 40 } ] CopelAdicaoPatrimonial;
  @UI.fieldGroup: [ { qualifier: 'CustoCopel', position: 50 } ] CopelCustoRemocao;
  @UI.fieldGroup: [ { qualifier: 'CustoCopel', position: 60 } ] CopelCustoObra;
  @UI.fieldGroup: [ { qualifier: 'CustoCopel', position: 70 } ] CopelFreteMaterialUs;
  @UI.fieldGroup: [ { qualifier: 'CustoCopel', position: 80 } ] CopelMaoObraTerceirosUs;
  @UI.fieldGroup: [ { qualifier: 'CustoCopel', position: 90 } ] CopelRemocaoUs;
  @UI.fieldGroup: [ { qualifier: 'CustoCopel', position: 100 } ] CopelTotalUs;

  @UI.fieldGroup: [ { qualifier: 'CustoCliente', position: 10 } ] ClienteMaterial;
  @UI.fieldGroup: [ { qualifier: 'CustoCliente', position: 20 } ] ClienteMaoObraTerceiros;
  @UI.fieldGroup: [ { qualifier: 'CustoCliente', position: 30 } ] ClienteTransporte;
  @UI.fieldGroup: [ { qualifier: 'CustoCliente', position: 40 } ] ClienteAdicaoPatrimonial;
  @UI.fieldGroup: [ { qualifier: 'CustoCliente', position: 50 } ] ClienteCustoRemocao;
  @UI.fieldGroup: [ { qualifier: 'CustoCliente', position: 60 } ] ClienteCustoObra;
  @UI.fieldGroup: [ { qualifier: 'CustoCliente', position: 70 } ] ClienteFreteMaterialUs;
  @UI.fieldGroup: [ { qualifier: 'CustoCliente', position: 80 } ] ClienteMaoObraTerceirosUs;
  @UI.fieldGroup: [ { qualifier: 'CustoCliente', position: 90 } ] ClienteRemocaoUs;
  @UI.fieldGroup: [ { qualifier: 'CustoCliente', position: 100 } ] ClienteTotalUs;
}
```

</details>

### 4.9 `src/zsd_ps_orcamento.srvd.asddls` — Service Definition

<details><summary>Ver código</summary>

```abap
@EndUserText.label: 'Orçamento de Projeto - Serviço UI'
define service ZSD_PS_ORCAMENTO {
  expose ZC_PS_Orcamento as Orcamento;
}
```

</details>

### 4.10 `src/zbp_ps_orcamento.clas.abap` — classe de comportamento (engine de custo completo)

Este é o arquivo mais importante e mais longo — todas as validações, determinations e os 14 métodos de cálculo de custo (Copel + Cliente).

<details><summary>Ver código completo (≈870 linhas)</summary>

```abap
"! Classe de implementação de comportamento do RAP BO ZC_PS_Orcamento.
"!
"! PREMISSAS / A VALIDAR NO SISTEMA REAL (sem acesso a um backend ao gerar
"! este fonte, os nomes abaixo seguem a convenção descrita na especificação
"! funcional e precisam ser confirmados/ajustados por um desenvolvedor ABAP
"! com acesso ao sistema):
"!   - ZZ1_PARMETROSCUSTOMIZADOS: assumida com os campos
"!       PARAM_ID (chave), SERVNR, PARAM_VALUE (quantidade/fator), PARAM_TEXT
"!   - Tabela de requerentes (validação de Projetista via login SAP):
"!       ZPS_REQUERENTES( SAP_USER, NOME, ATIVO )
"!   - LISTA6 (materiais/serviços de frete, remoção, frete US e mão de
"!     obra de terceiros - "tabela a ser desenvolvida" segundo a
"!     especificação): ZPS_LISTA6
"!       ( TIPO ["FRETE"/"FRETE_US"/"REMOCAO"/"MO_TERCEIROS"/"CLIENTE_MAT"],
"!         MATNR, SERVNR, INERENTE_CLIENTE )
"!     Linhas de tipo material preenchem MATNR (SERVNR em branco); linhas
"!     de tipo serviço preenchem SERVNR (MATNR em branco). Usada também
"!     como fonte da LISTA de códigos de serviço de Mão de Obra de
"!     Terceiros (a especificação cita ZZ1_PARMETROSCUSTOMIZADOS para
"!     isso, mas essa tabela foi assumida 1:1 PARAM_ID->SERVNR - ver
"!     detalhes nos métodos calc_mao_obra_terceiros*).
"!   - ztdis_ps_ibge_ar: existente, campos COD_MUNICIPIO, GR_CENTRO (S/N)
"!   - I_WBSELEMENT: campos customizados (ZZ1_*) alimentados pelo Kaffa já
"!     existem na CDS padrão (não recriados aqui)
CLASS zbp_ps_orcamento DEFINITION PUBLIC ABSTRACT FINAL FOR BEHAVIOR OF zc_ps_orcamento.

  PRIVATE SECTION.

    CONSTANTS:
      BEGIN OF c_tipo_rede,
        rural  TYPE string VALUE 'RURAL',
        urbana TYPE string VALUE 'URBANA',
      END OF c_tipo_rede,

      BEGIN OF c_param_id,
        frete_servico       TYPE string VALUE 'FRETE_SERVICO',
        frete_peso_minimo   TYPE string VALUE 'FRETE_PESO_MINIMO',
        frete_us_servico    TYPE string VALUE 'FRETE_US_SERVICO',
        frete_us_minimo     TYPE string VALUE 'FRETE_US_MINIMO',
        remocao_fator       TYPE string VALUE 'REMOCAO_FATOR',
        remocao_us_servico  TYPE string VALUE 'REMOCAO_US_SERVICO',
        remocao_us_fator    TYPE string VALUE 'REMOCAO_US_FATOR',
        mo_terc_us_servico  TYPE string VALUE 'MO_TERC_US_SERVICO',
        mo_terc_us_fator    TYPE string VALUE 'MO_TERC_US_FATOR',
        grandes_centros     TYPE string VALUE 'GRANDES_CENTROS',
        deslocamento_serv   TYPE string VALUE 'DESLOCAMEN',
      END OF c_param_id.

    "! Warnings de negócio coletados durante o cálculo de UM orçamento
    "! (ex.: tarefa terceirizada sem preço cadastrado). Populado pelos
    "! métodos calc_* via add_calc_warning(); esvaziado e despejado em
    "! reported-orcamento ao final de cada iteração em calculateCosts.
    DATA mt_calc_warnings TYPE string_table.

    METHODS add_calc_warning IMPORTING iv_text TYPE string.

    METHODS fillFromProject   FOR DETERMINE ON MODIFY IMPORTING keys FOR Orcamento~fillFromProject.
    METHODS validateRedeCentroCusto FOR VALIDATE ON SAVE IMPORTING keys FOR Orcamento~validateRedeCentroCusto.
    METHODS deriveCosts       FOR DETERMINE ON SAVE IMPORTING keys FOR Orcamento~deriveCosts.

    METHODS calculateCosts FOR MODIFY
      IMPORTING keys FOR ACTION Orcamento~calculateCosts RESULT result.

    "! Upload Massivo (action estática/unbound). "keys" contém uma única
    "! linha (chamada não é ligada a instância); o payload real está em
    "! keys[ 1 ]-%param (FileName/MimeType/FileContent, ver
    "! zps_a_massuploadparam.ddls.asddls). Assinatura a confirmar contra
    "! o código gerado pelo ADT ao criar a action estática.
    METHODS importOrcamentos FOR MODIFY
      IMPORTING keys FOR ACTION Orcamento~importOrcamentos RESULT result.

    "---------------------------------------------------------------
    " Engine de cálculo - um método por linha do quadro de custos.
    " iv_cliente = abap_true => calcula a visão "Cliente" (filtra
    " apenas materiais/tarefas marcados como inerentes ao cliente e
    " zera Transporte / Frete US conforme a regra funcional).
    "---------------------------------------------------------------
    METHODS calc_material
      IMPORTING iv_pep_odi     TYPE ps_posid
                iv_cliente     TYPE abap_bool
      RETURNING VALUE(rv_valor) TYPE zps_de_valor.

    METHODS calc_mao_obra_terceiros
      IMPORTING iv_pep_odi     TYPE ps_posid
                iv_pep_ods     TYPE ps_posid
                iv_tipo_contrato TYPE zps_de_tipo_contrato
                iv_centro_custo_sol TYPE kostl
                iv_cliente     TYPE abap_bool
      RETURNING VALUE(rv_valor) TYPE zps_de_valor.

    METHODS calc_transporte
      IMPORTING iv_pep_odi     TYPE ps_posid
                iv_cliente     TYPE abap_bool
      RETURNING VALUE(rv_valor) TYPE zps_de_valor.

    METHODS calc_remocao
      IMPORTING iv_pep_odd     TYPE ps_posid
                iv_cliente     TYPE abap_bool
      RETURNING VALUE(rv_valor) TYPE zps_de_valor.

    METHODS calc_frete_material_us
      IMPORTING iv_pep_odi     TYPE ps_posid
                iv_cliente     TYPE abap_bool
      RETURNING VALUE(rv_valor) TYPE zps_de_valor.

    METHODS calc_mao_obra_terceiros_us
      IMPORTING iv_pspid       TYPE ps_pspid
                iv_cod_municipio TYPE zps_de_cod_municipio
                iv_centro_custo  TYPE kostl
                iv_cliente     TYPE abap_bool
      RETURNING VALUE(rv_valor) TYPE zps_de_valor.

    METHODS calc_remocao_us
      IMPORTING iv_pep_odd     TYPE ps_posid
                iv_cliente     TYPE abap_bool
      RETURNING VALUE(rv_valor) TYPE zps_de_valor.

    METHODS get_param_servnr
      IMPORTING iv_param_id       TYPE string
      RETURNING VALUE(rv_servnr) TYPE char18.  "ajustar tipo ao domínio real (SERVNR/EBELP etc.)

    METHODS get_param_value
      IMPORTING iv_param_id       TYPE string
      RETURNING VALUE(rv_value)  TYPE zps_de_qtd_dec.

    METHODS get_preco_servico
      IMPORTING iv_servnr      TYPE char18
      RETURNING VALUE(rv_preco) TYPE zps_de_valor.

    METHODS is_grande_centro
      IMPORTING iv_cod_municipio TYPE zps_de_cod_municipio
      RETURNING VALUE(rv_result) TYPE abap_bool.

ENDCLASS.


CLASS zbp_ps_orcamento IMPLEMENTATION.

  METHOD fillFromProject.

    READ ENTITIES OF zc_ps_orcamento IN LOCAL MODE
      ENTITY Orcamento
        FIELDS ( Pspid )
        WITH CORRESPONDING #( keys )
      RESULT DATA(orcamentos).

    DATA: sap_user TYPE syuname VALUE sy-uname.

    LOOP AT orcamentos INTO DATA(orc) WHERE Pspid IS NOT INITIAL.

      "-- 1) Dados vindos do projeto / PEP (I_WBSELEMENT + PROJ/PRPS) -----
      SELECT SINGLE
             wbs~pspid                    AS pspid,
             wbs~zz1_kaffa_id             AS kaffa_id,        "campo custom já existente
             wbs~zz1_tipo_rede            AS tipo_rede,
             wbs~zz1_valor_us             AS valor_us,
             wbs~zz1_cod_municipio        AS cod_municipio,
             wbs~zz1_prazo_execucao       AS prazo_execucao,
             wbs~description              AS descricao_obra,
             wbs~zz1_tipo_contrato        AS tipo_contrato,
             wbs~zz1_tipo_obra            AS tipo_obra,
             wbs~zz1_centro_custo_projeto AS centro_custo_projeto,
             wbs~zz1_centro_custo_obra    AS centro_custo_obra,
             wbs~zz1_equipe_propria       AS equipe_propria,
             wbs~zz1_plano_obra           AS plano_obra,
             wbs~zz1_evento_especial      AS evento_especial,
             wbs~zz1_tensao_fase          AS tensao_fase,
             wbs~zz1_num_fases            AS num_fases,
             wbs~responsibleCostCenter    AS centro_custo_solicitante,
             wbs~zz1_pep_odi              AS pep_odi,
             wbs~zz1_pep_odd              AS pep_odd,
             wbs~zz1_pep_ods              AS pep_ods,
             wbs~plannedStartDate         AS inicio_previsao,
             wbs~plannedEndDate           AS fim_previsao,
             wbs~actualEndDate            AS fim_real,
             proj~kunnr                   AS solicitante_kunnr,
             proj~zz1_protocolo           AS protocolo,
             proj~zz1_projetista          AS projetista_sistema
        FROM I_WBSElement AS wbs
        INNER JOIN proj AS proj ON proj~pspid = wbs~pspid
        WHERE wbs~pspid = @orc-Pspid
        INTO @DATA(ls_pep).

      "-- 2) Próxima versão do orçamento para este projeto ---------------
      SELECT SINGLE MAX( versao ) FROM zps_orcamento
        WHERE pspid = @orc-Pspid
        INTO @DATA(lv_max_versao).
      DATA(lv_nova_versao) = COND #( WHEN lv_max_versao IS INITIAL THEN 1 ELSE lv_max_versao + 1 ).

      "-- 3) Projetista: sistema de projetos, senão login SAP validado ----
      DATA(lv_projetista) = ls_pep-projetista_sistema.
      IF lv_projetista IS INITIAL.
        SELECT SINGLE nome FROM zps_requerentes
          WHERE sap_user = @sap_user AND ativo = @abap_true
          INTO @lv_projetista.
        " se não encontrado na tabela de requerentes, o campo permanece em
        " branco e deve ser sinalizado via mensagem (ver validação abaixo).
      ENDIF.

      "-- 4) Update dos campos derivados ----------------------------------
      MODIFY ENTITIES OF zc_ps_orcamento IN LOCAL MODE
        ENTITY Orcamento
          UPDATE FIELDS ( KaffaId TipoRede ValorUs CodMunicipio Protocolo
                           Solicitante Projetista PrazoExecucao DescricaoObra
                           TipoContrato TipoObra CentroCustoProjeto CentroCustoObra
                           CentroCustoSolicitante EquipePropria PlanoObra EventoEspecial
                           TensaoFase NumFases PepOdi PepOdd PepOds
                           InicioPrevisao FimPrevisao FimReal Versao )
          WITH VALUE #( ( %tky              = orc-%tky
                           KaffaId           = ls_pep-kaffa_id
                           TipoRede          = ls_pep-tipo_rede
                           ValorUs           = ls_pep-valor_us
                           CodMunicipio      = ls_pep-cod_municipio
                           Protocolo         = ls_pep-protocolo
                           Solicitante       = ls_pep-solicitante_kunnr
                           Projetista        = lv_projetista
                           PrazoExecucao     = ls_pep-prazo_execucao
                           DescricaoObra     = ls_pep-descricao_obra
                           TipoContrato      = ls_pep-tipo_contrato
                           TipoObra          = ls_pep-tipo_obra
                           CentroCustoProjeto = ls_pep-centro_custo_projeto
                           CentroCustoObra    = ls_pep-centro_custo_obra
                           CentroCustoSolicitante = ls_pep-centro_custo_solicitante
                           EquipePropria      = ls_pep-equipe_propria
                           PlanoObra          = ls_pep-plano_obra
                           EventoEspecial     = ls_pep-evento_especial
                           TensaoFase         = ls_pep-tensao_fase
                           NumFases           = ls_pep-num_fases
                           PepOdi             = ls_pep-pep_odi
                           PepOdd             = ls_pep-pep_odd
                           PepOds             = ls_pep-pep_ods
                           InicioPrevisao     = ls_pep-inicio_previsao
                           FimPrevisao        = ls_pep-fim_previsao
                           FimReal            = ls_pep-fim_real
                           Versao             = lv_nova_versao ) ).
    ENDLOOP.

  ENDMETHOD.


  METHOD validateRedeCentroCusto.

    READ ENTITIES OF zc_ps_orcamento IN LOCAL MODE
      ENTITY Orcamento
        FIELDS ( TipoRede TipoContrato CentroCustoProjeto CentroCustoObra )
        WITH CORRESPONDING #( keys )
      RESULT DATA(orcamentos).

    LOOP AT orcamentos INTO DATA(orc).

      APPEND VALUE #( %tky = orc-%tky ) TO reported-orcamento.

      " -- Regra: rede RURAL só aceita centros de custo rurais; URBANA só
      "    aceita centros de custo urbanos. A classificação do centro de
      "    custo (rural/urbano) é assumida cadastrada em tabela ZPS_CCUSTO_TIPO
      "    (KOSTL, TIPO_AREA) - ajustar para a fonte real (ex. campo
      "    customizado na mestre de centro de custo CSKS/CSKT).
      IF orc-TipoRede IS NOT INITIAL.
        SELECT SINGLE tipo_area FROM zps_ccusto_tipo
          WHERE kostl = @orc-CentroCustoProjeto
          INTO @DATA(lv_area_projeto).
        SELECT SINGLE tipo_area FROM zps_ccusto_tipo
          WHERE kostl = @orc-CentroCustoObra
          INTO @DATA(lv_area_obra).

        IF orc-TipoRede = c_tipo_rede-rural
           AND ( lv_area_projeto <> 'RURAL' OR lv_area_obra <> 'RURAL' ).
          APPEND VALUE #(
            %tky        = orc-%tky
            %msg        = NEW /iwbep/cx_mgw_busi_exception( )
            %element-CentroCustoProjeto = if_abap_behv=>mk-on
            %element-CentroCustoObra    = if_abap_behv=>mk-on
          ) TO failed-orcamento.
          APPEND VALUE #(
            %tky = orc-%tky
            %msg = new_message( id       = 'ZPS_ORCAMENTO'
                                 number   = '001'
                                 severity = if_abap_behv_message=>severity-error
                                 v1       = 'Rede rural exige centro de custo rural' )
          ) TO reported-orcamento.
        ENDIF.

        IF orc-TipoRede = c_tipo_rede-urbana
           AND ( lv_area_projeto <> 'URBANA' OR lv_area_obra <> 'URBANA' ).
          APPEND VALUE #(
            %tky = orc-%tky
            %msg = new_message( id       = 'ZPS_ORCAMENTO'
                                 number   = '002'
                                 severity = if_abap_behv_message=>severity-error
                                 v1       = 'Rede urbana exige centro de custo urbano' )
          ) TO reported-orcamento.
        ENDIF.
      ENDIF.

      " -- Regra: contrato SUBTERRANEO exige que o Tp Contrato comece com
      "    D42 ou D43.
      IF orc-TipoContrato IS NOT INITIAL
         AND to_upper( orc-TipoContrato ) CS 'SUBTERR'
         AND NOT ( orc-TipoContrato(3) = 'D42' OR orc-TipoContrato(3) = 'D43' ).
        APPEND VALUE #(
          %tky = orc-%tky
          %msg = new_message( id       = 'ZPS_ORCAMENTO'
                               number   = '003'
                               severity = if_abap_behv_message=>severity-error
                               v1       = 'Contrato subterrâneo deve iniciar com D42 ou D43' )
        ) TO reported-orcamento.
      ENDIF.

    ENDLOOP.

  ENDMETHOD.


  METHOD deriveCosts.
    " Recalcula automaticamente ao gravar quando campos-chave do PEP mudarem.
    MODIFY ENTITIES OF zc_ps_orcamento IN LOCAL MODE
      ENTITY Orcamento
        EXECUTE calculateCosts
        FROM CORRESPONDING #( keys ).
  ENDMETHOD.


  METHOD calculateCosts.

    READ ENTITIES OF zc_ps_orcamento IN LOCAL MODE
      ENTITY Orcamento
        FIELDS ( Pspid TipoContrato CentroCustoSolicitante CodMunicipio
                 PepOdi PepOdd PepOds )
        WITH CORRESPONDING #( keys )
      RESULT DATA(orcamentos).

    LOOP AT orcamentos INTO DATA(orc).

      CLEAR mt_calc_warnings.

      "======================= CUSTO COPEL =============================
      DATA(lv_c_material)   = calc_material( iv_pep_odi = orc-PepOdi iv_cliente = abap_false ).
      DATA(lv_c_mo_terc)    = calc_mao_obra_terceiros(
                                 iv_pep_odi = orc-PepOdi iv_pep_ods = orc-PepOds
                                 iv_tipo_contrato = orc-TipoContrato
                                 iv_centro_custo_sol = orc-CentroCustoSolicitante
                                 iv_cliente = abap_false ).
      DATA(lv_c_transporte) = calc_transporte( iv_pep_odi = orc-PepOdi iv_cliente = abap_false ).
      DATA(lv_c_add_patr)   = lv_c_material + lv_c_mo_terc + lv_c_transporte.
      DATA(lv_c_remocao)    = calc_remocao( iv_pep_odd = orc-PepOdd iv_cliente = abap_false ).
      DATA(lv_c_custo_obra) = lv_c_add_patr + lv_c_remocao.

      DATA(lv_c_frete_us)   = calc_frete_material_us( iv_pep_odi = orc-PepOdi iv_cliente = abap_false ).
      DATA(lv_c_mo_us)      = calc_mao_obra_terceiros_us(
                                 iv_pspid = orc-Pspid iv_cod_municipio = orc-CodMunicipio
                                 iv_centro_custo = orc-CentroCustoSolicitante iv_cliente = abap_false ).
      DATA(lv_c_remocao_us) = calc_remocao_us( iv_pep_odd = orc-PepOdd iv_cliente = abap_false ).
      DATA(lv_c_total_us)   = lv_c_frete_us + lv_c_mo_us + lv_c_remocao_us.

      "======================= CUSTO CLIENTE ============================
      DATA(lv_cli_material)   = calc_material( iv_pep_odi = orc-PepOdi iv_cliente = abap_true ).
      DATA(lv_cli_mo_terc)    = calc_mao_obra_terceiros(
                                   iv_pep_odi = orc-PepOdi iv_pep_ods = orc-PepOds
                                   iv_tipo_contrato = orc-TipoContrato
                                   iv_centro_custo_sol = orc-CentroCustoSolicitante
                                   iv_cliente = abap_true ).
      DATA(lv_cli_transporte) = CONV zps_de_valor( 0 ).   "não se aplica ao cliente
      DATA(lv_cli_add_patr)   = lv_cli_material + lv_cli_mo_terc + lv_cli_transporte.
      DATA(lv_cli_remocao)    = calc_remocao( iv_pep_odd = orc-PepOdd iv_cliente = abap_true ).
      DATA(lv_cli_custo_obra) = lv_cli_add_patr + lv_cli_remocao.

      DATA(lv_cli_frete_us)   = CONV zps_de_valor( 0 ).   "frete US sempre zero p/ cliente
      DATA(lv_cli_mo_us)      = calc_mao_obra_terceiros_us(
                                   iv_pspid = orc-Pspid iv_cod_municipio = orc-CodMunicipio
                                   iv_centro_custo = orc-CentroCustoSolicitante iv_cliente = abap_true ).
      DATA(lv_cli_remocao_us) = calc_remocao_us( iv_pep_odd = orc-PepOdd iv_cliente = abap_true ).
      DATA(lv_cli_total_us)   = lv_cli_frete_us + lv_cli_mo_us + lv_cli_remocao_us.

      MODIFY ENTITIES OF zc_ps_orcamento IN LOCAL MODE
        ENTITY Orcamento
          UPDATE FIELDS (
            CopelMaterial CopelMaoObraTerceiros CopelTransporte
            CopelAdicaoPatrimonial CopelCustoRemocao CopelCustoObra
            CopelFreteMaterialUs CopelMaoObraTerceirosUs CopelRemocaoUs CopelTotalUs
            ClienteMaterial ClienteMaoObraTerceiros ClienteTransporte
            ClienteAdicaoPatrimonial ClienteCustoRemocao ClienteCustoObra
            ClienteFreteMaterialUs ClienteMaoObraTerceirosUs ClienteRemocaoUs ClienteTotalUs
            Status )
          WITH VALUE #( ( %tky = orc-%tky
                           CopelMaterial            = lv_c_material
                           CopelMaoObraTerceiros     = lv_c_mo_terc
                           CopelTransporte           = lv_c_transporte
                           CopelAdicaoPatrimonial    = lv_c_add_patr
                           CopelCustoRemocao         = lv_c_remocao
                           CopelCustoObra            = lv_c_custo_obra
                           CopelFreteMaterialUs      = lv_c_frete_us
                           CopelMaoObraTerceirosUs   = lv_c_mo_us
                           CopelRemocaoUs            = lv_c_remocao_us
                           CopelTotalUs              = lv_c_total_us
                           ClienteMaterial           = lv_cli_material
                           ClienteMaoObraTerceiros   = lv_cli_mo_terc
                           ClienteTransporte         = lv_cli_transporte
                           ClienteAdicaoPatrimonial  = lv_cli_add_patr
                           ClienteCustoRemocao       = lv_cli_remocao
                           ClienteCustoObra          = lv_cli_custo_obra
                           ClienteFreteMaterialUs    = lv_cli_frete_us
                           ClienteMaoObraTerceirosUs = lv_cli_mo_us
                           ClienteRemocaoUs          = lv_cli_remocao_us
                           ClienteTotalUs            = lv_cli_total_us
                           Status                    = '1' ) ).

      READ ENTITIES OF zc_ps_orcamento IN LOCAL MODE
        ENTITY Orcamento ALL FIELDS WITH VALUE #( ( %tky = orc-%tky ) )
        RESULT DATA(lt_result_row).
      APPEND LINES OF lt_result_row TO result.

      LOOP AT mt_calc_warnings INTO DATA(lv_warning).
        " new_message_with_text: os warnings são texto livre (podem passar
        " de 50 chars), diferente das mensagens fixas usadas nas
        " validações (que usam new_message + classe de mensagem ZPS_ORCAMENTO).
        APPEND VALUE #(
          %tky = orc-%tky
          %msg = new_message_with_text( severity = if_abap_behv_message=>severity-warning
                                         text     = lv_warning )
        ) TO reported-orcamento.
      ENDLOOP.

    ENDLOOP.

  ENDMETHOD.


  METHOD importOrcamentos.

    DATA: lt_lines   TYPE TABLE OF string,
          ls_create  TYPE TABLE FOR CREATE zc_ps_orcamento\\orcamento,
          lv_xstring TYPE xstring,
          lv_content TYPE string.

    " Action estática: keys tem uma única linha; o payload vem em %param
    " (FileName / MimeType / FileContent) - ver zps_a_massuploadparam.
    READ TABLE keys INTO DATA(ls_key) INDEX 1.
    CHECK sy-subrc = 0.

    TRY.
        lv_xstring = cl_http_utility=>decode_base64( ls_key-%param-filecontent ).
        lv_content = cl_abap_codepage=>convert_from( lv_xstring ).
      CATCH cx_root.
        APPEND VALUE #(
          %msg = new_message( id       = 'ZPS_ORCAMENTO'
                               number   = '010'
                               severity = if_abap_behv_message=>severity-error
                               v1       = 'Arquivo inválido (base64/encoding)' )
        ) TO reported-orcamento.
        RETURN.
    ENDTRY.

    " Quebra em linhas (CRLF ou LF conforme a origem do arquivo).
    SPLIT lv_content AT cl_abap_char_utilities=>cr_lf INTO TABLE lt_lines.
    IF lines( lt_lines ) <= 1.
      SPLIT lv_content AT cl_abap_char_utilities=>newline INTO TABLE lt_lines.
    ENDIF.

    " Formato de arquivo ASSUMIDO (confirmar com o time funcional):
    "   1ª linha = cabeçalho (ignorada);
    "   colunas separadas por ";" -> PSPID;DATA_IMPORTACAO (AAAAMMDD).
    " Os demais campos (KaffaId, TipoRede, dados técnicos etc.) são
    " preenchidos automaticamente pela determination fillFromProject a
    " partir do I_WBSElement, igual ao fluxo de criação manual. Se o
    " layout real do Excel/CSV tiver mais colunas, ajustar o SPLIT e o
    " VALUE # abaixo.
    LOOP AT lt_lines INTO DATA(lv_line) FROM 2.
      CHECK lv_line IS NOT INITIAL.

      SPLIT lv_line AT ';' INTO DATA(lv_pspid) DATA(lv_data_importacao).
      CONDENSE lv_pspid.
      CONDENSE lv_data_importacao.
      CHECK lv_pspid IS NOT INITIAL.

      APPEND VALUE #( %cid           = |MASSUPLOAD_{ sy-tabix }|
                       Pspid          = lv_pspid
                       DataImportacao = lv_data_importacao )
        TO ls_create.
    ENDLOOP.

    IF ls_create IS INITIAL.
      APPEND VALUE #(
        %msg = new_message( id       = 'ZPS_ORCAMENTO'
                             number   = '011'
                             severity = if_abap_behv_message=>severity-warning
                             v1       = 'Nenhuma linha válida encontrada no arquivo' )
      ) TO reported-orcamento.
      RETURN.
    ENDIF.

    " O CREATE reaproveita as mesmas determinations/validations do fluxo
    " manual (fillFromProject, validateRedeCentroCusto, deriveCosts) -
    " falhas por linha (ex.: projeto inexistente, regra rede x centro de
    " custo) chegam em failed-orcamento/reported-orcamento por %cid, sem
    " abortar as demais linhas do arquivo.
    MODIFY ENTITIES OF zc_ps_orcamento IN LOCAL MODE
      ENTITY Orcamento
        CREATE FIELDS ( Pspid DataImportacao ) WITH ls_create
      MAPPED   DATA(ls_mapped)
      FAILED   DATA(ls_failed)
      REPORTED DATA(ls_reported).

    APPEND LINES OF ls_failed-orcamento   TO failed-orcamento.
    APPEND LINES OF ls_reported-orcamento TO reported-orcamento.

    result = VALUE #( FOR ls_map IN ls_mapped-orcamento ( %tky = ls_map-%tky ) ).

  ENDMETHOD.


  "=====================================================================
  " 01. Material (R$) - soma Qtd x Vl.Unitário dos materiais do PEP ODI
  "     com sinal de aplicação "+". Fonte: I_ReservationDocumentItem
  "     (SpecialStockIdfgWBSElement). Lista de preços de orçamento por
  "     data de validade - assumida em ZPS_LISTA_PRECO_MAT.
  "=====================================================================
  METHOD calc_material.

    SELECT res~material, res~requiredquantity, res~baseunit
      FROM I_ReservationDocumentItem AS res
      WHERE res~specialstockidfgwbselement = @iv_pep_odi
        AND res~debitcreditcode            = 'S'   "sinal de aplicação "+"
      INTO TABLE @DATA(lt_materiais).

    IF iv_cliente = abap_true.
      " restringe aos materiais marcados como inerentes ao cliente
      DELETE lt_materiais WHERE material NOT IN
        ( SELECT matnr FROM zps_lista6 WHERE tipo = 'CLIENTE_MAT' AND inerente_cliente = @abap_true ).
    ENDIF.

    LOOP AT lt_materiais INTO DATA(ls_mat).
      SELECT SINGLE preco_unitario FROM zps_lista_preco_mat
        WHERE matnr = @ls_mat-material
          AND data_validade_ini <= @sy-datum
          AND ( data_validade_fim >= @sy-datum OR data_validade_fim = @abap_false )
        INTO @DATA(lv_preco).
      rv_valor += ls_mat-requiredquantity * lv_preco.
    ENDLOOP.

  ENDMETHOD.


  "=====================================================================
  " 02. Mão de Obra de Terceiros (R$) - soma, por tarefa "+"/PEP ODI ou
  "     "*+"/PEP ODS: Qtd tarefa x Qtd US x Vl US (validado por
  "     Tp Contrato x Centro de Custo Solicitante), lida via
  "     ZCDS_PS_EXTERNAL_SERVICES filtrando pelos SERVNR cadastrados em
  "     ZPS_LISTA6 (tipo = 'MO_TERCEIROS'). Note: a especificação cita
  "     "ZZ1_PARMETROSCUSTOMIZADOS" como fonte da lista de SERVNR, mas
  "     essa tabela foi assumida como 1 SERVNR por PARAM_ID (ver
  "     README/DATA_ELEMENTS); como aqui é necessária uma LISTA de
  "     códigos de serviço, usamos ZPS_LISTA6 (que já suporta N SERVNR
  "     por "tipo" e já carrega o indicador INERENTE_CLIENTE). Ajustar
  "     para a fonte real assim que confirmada.
  "=====================================================================
  METHOD calc_mao_obra_terceiros.

    SELECT servnr, inerente_cliente FROM zps_lista6
      WHERE tipo = 'MO_TERCEIROS'
      INTO TABLE @DATA(lt_servnr_mo).

    DATA(lt_servnr_mo_keys) = VALUE string_table( FOR ls IN lt_servnr_mo ( ls-servnr ) ).

    SELECT srv~codigo_servico, srv~quantidade, srv~valor_unitario, srv~elemento_pep
      FROM zcds_ps_external_services AS srv
      WHERE srv~elemento_pep IN ( @iv_pep_odi, @iv_pep_ods )
        AND srv~codigo_servico IN @lt_servnr_mo_keys
      INTO TABLE @DATA(lt_tarefas).

    IF iv_cliente = abap_true.
      DATA(lt_servnr_cliente) = VALUE string_table(
        FOR ls IN lt_servnr_mo WHERE ( inerente_cliente = abap_true ) ( ls-servnr ) ).
      DELETE lt_tarefas WHERE codigo_servico NOT IN lt_servnr_cliente.
    ENDIF.

    LOOP AT lt_tarefas INTO DATA(ls_tarefa).
      " valor da US validado por Tp Contrato x Centro de Custo Solicitante
      SELECT SINGLE valor_us FROM zps_tabela_us
        WHERE tipo_contrato = @iv_tipo_contrato
          AND centro_custo  = @iv_centro_custo_sol
        INTO @DATA(lv_valor_us).
      IF lv_valor_us IS INITIAL.
        lv_valor_us = ls_tarefa-valor_unitario.  "fallback: preço do pacote de serviço
      ENDIF.

      IF ls_tarefa-valor_unitario IS INITIAL.
        " Regra de exceção: tarefa terceirizada sem preço cadastrado -> warning
        add_calc_warning( |Serviço { ls_tarefa-codigo_servico } sem preço cadastrado | &&
                           |no contrato (ESLL/I_ServicePackage) - custo não computado| ).
        CONTINUE.
      ENDIF.

      rv_valor += ls_tarefa-quantidade * lv_valor_us.
    ENDLOOP.

  ENDMETHOD.


  "=====================================================================
  " 03. Transporte (R$) = qtd_frete (peso total/1000, mínimo parametrizado)
  "     x preço unitário do serviço de frete (I_ServicePackage/ESLL).
  "=====================================================================
  METHOD calc_transporte.

    " Etapa 1: peso bruto total dos materiais elegíveis (LISTA6)
    SELECT res~material, res~requiredquantity
      FROM I_ReservationDocumentItem AS res
      WHERE res~specialstockidfgwbselement = @iv_pep_odi
        AND res~material IN ( SELECT matnr FROM zps_lista6 WHERE tipo = 'FRETE' )
      INTO TABLE @DATA(lt_materiais).

    DATA lv_peso_total_kg TYPE zps_de_qtd_dec.
    LOOP AT lt_materiais INTO DATA(ls_mat).
      SELECT SINGLE brgew, gewei FROM I_Product
        WHERE product = @ls_mat-material
        INTO @DATA(ls_peso).
      DATA(lv_peso_kg) = COND zps_de_qtd_dec( WHEN ls_peso-gewei = 'KG' THEN ls_peso-brgew
                                               ELSE ls_peso-brgew ).  " TODO: conversão UoM real (UNIT_CONVERSION_SIMPLE)
      lv_peso_total_kg += ls_mat-requiredquantity * lv_peso_kg.
    ENDLOOP.

    " Etapa 2/3: parâmetros e regra do mínimo
    DATA(lv_servnr_frete)   = get_param_servnr( c_param_id-frete_servico ).
    DATA(lv_peso_minimo)    = get_param_value( c_param_id-frete_peso_minimo ).
    DATA(lv_qtd_ton)        = lv_peso_total_kg / 1000.
    DATA(lv_qtd_frete)      = COND zps_de_qtd_dec( WHEN lv_qtd_ton < lv_peso_minimo THEN lv_peso_minimo
                                                     ELSE lv_qtd_ton ).

    IF iv_cliente = abap_true.
      " tarefas de transporte não inerentes ao cliente são desconsideradas;
      " conforme regra funcional, o custo de transporte do cliente é zero.
      rv_valor = 0.
      RETURN.
    ENDIF.

    " Etapa 5: preço unitário e valor final
    DATA(lv_preco) = get_preco_servico( lv_servnr_frete ).
    rv_valor = lv_qtd_frete * lv_preco.

  ENDMETHOD.


  "=====================================================================
  " Custo de Remoção (R$) - tarefas "-" ou "*-" (PEP ODD) x qtd US x
  " valor US de terceiros x fator de remoção (ZZ1_PARMETROSCUSTOMIZADOS).
  "=====================================================================
  METHOD calc_remocao.

    SELECT servnr FROM zps_lista6 WHERE tipo = 'REMOCAO'
      INTO TABLE @DATA(lt_servnr_remocao).

    SELECT srv~codigo_servico, srv~quantidade
      FROM zcds_ps_external_services AS srv
      WHERE srv~elemento_pep = @iv_pep_odd
        AND srv~codigo_servico IN @lt_servnr_remocao
      INTO TABLE @DATA(lt_tarefas).

    IF iv_cliente = abap_true.
      DELETE lt_tarefas WHERE codigo_servico NOT IN
        ( SELECT servnr FROM zps_lista6 WHERE tipo = 'REMOCAO' AND inerente_cliente = @abap_true ).
    ENDIF.

    DATA(lv_qtd_total) = REDUCE zps_de_qtd_dec( INIT s = 0 FOR ls IN lt_tarefas NEXT s += ls-quantidade ).

    " Preço aplicado é o do 1º serviço de remoção cadastrado em ZPS_LISTA6
    " (assume um único serviço de remoção "guarda-chuva"; se houver preços
    " diferentes por serviço, este cálculo precisa ser refeito por item).
    DATA(lv_servnr) = COND char18( WHEN lt_servnr_remocao IS NOT INITIAL THEN lt_servnr_remocao[ 1 ] ).
    DATA(lv_fator)   = get_param_value( c_param_id-remocao_fator ).
    IF lv_fator IS INITIAL.
      lv_fator = 1.
    ENDIF.

    DATA(lv_qtd_servico) = lv_qtd_total * lv_fator.
    DATA(lv_preco)        = get_preco_servico( lv_servnr ).

    rv_valor = lv_qtd_servico * lv_preco.

  ENDMETHOD.


  "=====================================================================
  " Frete Material (US$) - serviços 259000890/259000891, peso materiais
  " em moeda estrangeira / 1000 x qtd US. Custo cliente = sempre zero.
  "=====================================================================
  METHOD calc_frete_material_us.

    IF iv_cliente = abap_true.
      rv_valor = 0.
      RETURN.
    ENDIF.

    SELECT res~material, res~requiredquantity
      FROM I_ReservationDocumentItem AS res
      WHERE res~specialstockidfgwbselement = @iv_pep_odi
        AND res~material IN ( SELECT matnr FROM zps_lista6 WHERE tipo = 'FRETE_US' )
      INTO TABLE @DATA(lt_materiais).

    DATA lv_peso_us_kg TYPE zps_de_qtd_dec.
    LOOP AT lt_materiais INTO DATA(ls_mat).
      SELECT SINGLE brgew FROM I_Product WHERE product = @ls_mat-material INTO @DATA(lv_brgew).
      lv_peso_us_kg += ls_mat-requiredquantity * lv_brgew.
    ENDLOOP.

    DATA(lv_servnr_us)   = get_param_servnr( c_param_id-frete_us_servico ).
    DATA(lv_peso_min_us) = get_param_value( c_param_id-frete_us_minimo ).
    DATA(lv_qtd_ton_us)  = lv_peso_us_kg / 1000.
    DATA(lv_qtd_frete_us) = COND zps_de_qtd_dec( WHEN lv_qtd_ton_us < lv_peso_min_us THEN lv_peso_min_us
                                                   ELSE lv_qtd_ton_us ).

    " Preço em USD via ESLL/I_ServicePackage + conversão de câmbio do dia
    DATA(lv_preco_usd) = get_preco_servico( lv_servnr_us ).

    DATA lv_taxa TYPE bapi1093_0-exch_rate.
    CALL FUNCTION 'READ_EXCHANGE_RATE'
      EXPORTING
        date             = sy-datum
        foreign_currency = 'USD'
        local_currency   = 'BRL'
      IMPORTING
        exchange_rate    = lv_taxa
      EXCEPTIONS
        OTHERS           = 1.

    rv_valor = lv_qtd_frete_us * lv_preco_usd * lv_taxa.

  ENDMETHOD.


  "=====================================================================
  " Mão de Obra 3º (US) - total de US de tarefas "+"/"*+" (excl. frete),
  " + acréscimo por deslocamento adicional (faixas de 200 US) +
  " adicional de grandes centros urbanos (5% do total de US, via
  " ztdis_ps_ibge_ar-gr_centro = 'S').
  "
  " ⚠️ DESVIO CONHECIDO DA ESPECIFICAÇÃO: o texto funcional descreve a
  " Etapa 1 desta regra como leitura via I_Project -> I_WBSElement ->
  " I_MaintenanceOrder -> I_MaintenanceOrderOperation (ordens de
  " manutenção/processo), filtrando operações com categoria "Mão de Obra
  " Terceirizada" - uma fonte de dados diferente da usada abaixo
  " (ZCDS_PS_EXTERNAL_SERVICES, baseada em redes/PS03). Implementei via
  " ZCDS_PS_EXTERNAL_SERVICES por consistência com o método
  " calc_mao_obra_terceiros (R$) e por não ter acesso a um sistema real
  " para validar o caminho I_MaintenanceOrderOperation. Revisar com o
  " time funcional/ABAP qual fonte é a correta antes de ir a produção -
  " pode ser necessário reescrever este método usando
  " I_MaintenanceOrderOperation.
  "=====================================================================
  METHOD calc_mao_obra_terceiros_us.

    SELECT servnr, inerente_cliente FROM zps_lista6
      WHERE tipo = 'MO_TERCEIROS'
      INTO TABLE @DATA(lt_servnr_mo).

    DATA(lt_servnr_mo_keys) = VALUE string_table( FOR ls IN lt_servnr_mo ( ls-servnr ) ).

    SELECT srv~codigo_servico, srv~quantidade
      FROM zcds_ps_external_services AS srv
      INNER JOIN zcds_ps_ext_operations AS ops
        ON ops~pspid = srv~projeto AND ops~vornr = srv~operacao
      WHERE srv~projeto = @iv_pspid
        AND srv~codigo_servico IN @lt_servnr_mo_keys
      INTO TABLE @DATA(lt_tarefas).

    IF iv_cliente = abap_true.
      DATA(lt_servnr_cliente) = VALUE string_table(
        FOR ls IN lt_servnr_mo WHERE ( inerente_cliente = abap_true ) ( ls-servnr ) ).
      DELETE lt_tarefas WHERE codigo_servico NOT IN lt_servnr_cliente.
    ENDIF.

    DATA(lv_qtd_us_total) = REDUCE zps_de_qtd_dec( INIT s = 0 FOR ls IN lt_tarefas NEXT s += ls-quantidade ).

    " Acréscimo por deslocamento adicional: 1 faixa a cada 200 US (arred.
    " p/ cima), somada como quantidade extra de US ao total apurado -
    " assumindo que o "serviço padrão de deslocamento" (DESLOCAMEN em
    " ZPS_LISTA6) define apenas QUAL serviço identifica essa regra, e que
    " o adicional em si é cobrado à mesma tarifa de Mão de Obra 3º (US)
    " (não como uma linha de preço separada). Se o negócio confirmar que
    " o deslocamento tem preço próprio, trocar a linha abaixo por
    " "rv_valor += lv_int_qtd * get_preco_servico( get_param_servnr( ... ) )".
    IF lv_qtd_us_total >= 200.
      DATA(lv_int_qtd) = trunc( lv_qtd_us_total / 200 ).
      IF frac( lv_qtd_us_total / 200 ) > 0.
        lv_int_qtd += 1.
      ENDIF.
      lv_qtd_us_total += lv_int_qtd.  "quantidade adicional de deslocamento (em US)
    ENDIF.

    " Adicional de Grandes Centros Urbanos: +5% do total de US
    IF is_grande_centro( iv_cod_municipio ).
      lv_qtd_us_total += lv_qtd_us_total * '0.05'.
    ENDIF.

    DATA(lv_fator)  = get_param_value( c_param_id-mo_terc_us_fator ).
    IF lv_fator IS INITIAL.
      lv_fator = 1.
    ENDIF.
    DATA(lv_qtd_final) = lv_qtd_us_total * lv_fator.

    DATA(lv_servnr) = get_param_servnr( c_param_id-mo_terc_us_servico ).
    DATA(lv_preco)   = get_preco_servico( lv_servnr ).

    rv_valor = lv_qtd_final * lv_preco.

  ENDMETHOD.


  "=====================================================================
  " Remoção (US) - total de US das tarefas "-"/"*-" (PEP ODD) x fator.
  "=====================================================================
  METHOD calc_remocao_us.

    DATA(lv_servnr) = get_param_servnr( c_param_id-remocao_us_servico ).
    DATA(lv_fator)  = get_param_value( c_param_id-remocao_us_fator ).
    IF lv_fator IS INITIAL.
      lv_fator = 1.
    ENDIF.

    SELECT SUM( srv~quantidade )
      FROM zcds_ps_external_services AS srv
      WHERE srv~elemento_pep = @iv_pep_odd
      INTO @DATA(lv_qtd_total).

    DATA(lv_qtd_final) = lv_qtd_total * lv_fator.
    DATA(lv_preco)      = get_preco_servico( lv_servnr ).

    rv_valor = lv_qtd_final * lv_preco.

  ENDMETHOD.


  "---------------------------------------------------------------------
  " Helpers de leitura dos parâmetros customizados / preço de serviço
  "---------------------------------------------------------------------
  METHOD add_calc_warning.
    APPEND iv_text TO mt_calc_warnings.
  ENDMETHOD.

  METHOD get_param_servnr.
    SELECT SINGLE servnr FROM zz1_parmetroscustomizados
      WHERE param_id = @iv_param_id
      INTO @rv_servnr.
  ENDMETHOD.

  METHOD get_param_value.
    SELECT SINGLE param_value FROM zz1_parmetroscustomizados
      WHERE param_id = @iv_param_id
      INTO @rv_value.
  ENDMETHOD.

  METHOD get_preco_servico.
    SELECT SINGLE tbtwr FROM I_ServicePackage
      WHERE srvpos = @iv_servnr
      INTO @rv_preco.
  ENDMETHOD.

  METHOD is_grande_centro.
    SELECT SINGLE gr_centro FROM ztdis_ps_ibge_ar
      WHERE cod_municipio = @iv_cod_municipio
      INTO @DATA(lv_flag).
    rv_result = xsdbool( lv_flag = 'S' ).
  ENDMETHOD.

ENDCLASS.
```

</details>

### 4.11 `SERVICE_BINDING.md` — como criar o Service Binding (não é fonte, é wizard)

<details><summary>Ver conteúdo</summary>

```markdown
# Service Binding

O Service Binding não é um objeto "fonte" puro (é criado via wizard do ADT),
então não está incluído como arquivo de texto. Ao importar este pacote:

1. Botão direito em `ZSD_PS_ORCAMENTO` → New Service Binding.
2. Nome sugerido: `ZSB_PS_ORCAMENTO_O4`
3. Binding Type: **ODATA V4 - UI**
4. Service Version: `0001`
5. Publicar o serviço e ativar (gera a entidade OData `Orcamento` com
   suporte a draft, create/update/delete e a action `calculateCosts`).
6. Anotar a Service URL gerada (algo como
   `/sap/opu/odata4/sap/zsb_ps_orcamento_o4/srvd/sap/zsd_ps_orcamento/0001/`)
   — ela é usada no `manifest.json` do app Fiori em `../orcamentoprojetos`.
```

</details>

---

## 5. Código completo — Frontend (`orcamentoprojetos`)

### 5.1 `webapp/manifest.json`

<details><summary>Ver código</summary>

```json
{
  "_version": "1.65.0",
  "sap.app": {
    "id": "net.natura.sap.ps.orcamentoprojetos",
    "type": "application",
    "i18n": "i18n/i18n.properties",
    "applicationVersion": {
      "version": "0.0.1"
    },
    "title": "{{appTitle}}",
    "description": "{{appDescription}}",
    "resources": "resources.json",
    "sourceTemplate": {
      "id": "@sap/generator-fiori:lrop",
      "version": "1.18.1",
      "toolsId": ""
    },
    "dataSources": {
      "mainService": {
        "uri": "/sap/opu/odata4/sap/zsb_ps_orcamento_o4/srvd/sap/zsd_ps_orcamento/0001/",
        "type": "OData",
        "settings": {
          "annotations": [],
          "localUri": "localService/metadata.xml",
          "odataVersion": "4.0"
        }
      }
    }
  },
  "sap.ui": {
    "technology": "UI5",
    "icons": {
      "icon": "sap-icon://money-bills",
      "favIcon": "",
      "phone": "",
      "phone@2": "",
      "tablet": "",
      "tablet@2": ""
    },
    "deviceTypes": {
      "desktop": true,
      "tablet": true,
      "phone": true
    }
  },
  "sap.ui5": {
    "flexEnabled": true,
    "dependencies": {
      "minUI5Version": "1.120.14",
      "libs": {
        "sap.m": {},
        "sap.ui.core": {},
        "sap.ushell": {},
        "sap.fe.templates": {}
      }
    },
    "extends": {
      "extensions": {
        "sap.ui.controllerExtensions": {
          "sap.fe.templates.ListReport.ListReportController": {
            "controllerName": "net.natura.sap.ps.orcamentoprojetos.ext.controller.ListReportExt"
          }
        }
      }
    },
    "contentDensities": {
      "compact": true,
      "cozy": true
    },
    "models": {
      "i18n": {
        "type": "sap.ui.model.resource.ResourceModel",
        "settings": {
          "bundleName": "net.natura.sap.ps.orcamentoprojetos.i18n.i18n"
        }
      },
      "": {
        "dataSource": "mainService",
        "preload": true,
        "settings": {
          "synchronizationMode": "None",
          "operationMode": "Server",
          "autoExpandSelect": true,
          "earlyRequests": true
        }
      },
      "editState": {
        "type": "sap.ui.model.json.JSONModel",
        "settings": {
          "data": { "editing": false, "rows": {} }
        }
      }
    },
    "resources": {
      "css": []
    },
    "routing": {
      "config": {},
      "routes": [
        {
          "pattern": ":?query:",
          "name": "OrcamentoList",
          "target": "OrcamentoList"
        },
        {
          "pattern": "Orcamento({key}):?query:",
          "name": "OrcamentoObjectPage",
          "target": "OrcamentoObjectPage"
        }
      ],
      "targets": {
        "OrcamentoList": {
          "type": "Component",
          "id": "OrcamentoList",
          "name": "sap.fe.templates.ListReport",
          "options": {
            "settings": {
              "contextPath": "/Orcamento",
              "variantManagement": "Page",
              "navigation": {
                "Orcamento": {
                  "detail": {
                    "route": "OrcamentoObjectPage"
                  }
                }
              },
              "initialLoad": true,
              "controlConfiguration": {
                "@com.sap.vocabularies.UI.v1.LineItem": {
                  "tableSettings": {
                    "type": "ResponsiveTable",
                    "selectionMode": "Multi"
                  },
                  "columns": {
                    "KaffaIdCustom": {
                      "header": "{i18n>colKaffaId}",
                      "position": { "placement": "After", "anchor": "KaffaId" },
                      "template": "net.natura.sap.ps.orcamentoprojetos.ext.fragment.EditableCellKaffaId"
                    },
                    "DataImportacaoCustom": {
                      "header": "{i18n>colDataImportacao}",
                      "position": { "placement": "After", "anchor": "DataImportacao" },
                      "template": "net.natura.sap.ps.orcamentoprojetos.ext.fragment.EditableCellDataImportacao"
                    },
                    "TipoRedeCustom": {
                      "header": "{i18n>colTipoRede}",
                      "position": { "placement": "After", "anchor": "TipoRede" },
                      "template": "net.natura.sap.ps.orcamentoprojetos.ext.fragment.EditableCellTipoRede"
                    }
                  }
                }
              },
              "header": {
                "actions": {
                  "UploadMassivo": {
                    "id": "UploadMassivoAction",
                    "text": "{i18n>btnUploadMassivo}",
                    "press": "net.natura.sap.ps.orcamentoprojetos.ext.controller.ListReportExt.onUploadMassivo"
                  },
                  "EditarSelecionados": {
                    "id": "EditarSelecionadosAction",
                    "text": "{i18n>btnEditarSelecionados}",
                    "press": "net.natura.sap.ps.orcamentoprojetos.ext.controller.ListReportExt.onEditarSelecionados"
                  },
                  "SalvarEdicaoInline": {
                    "id": "SalvarEdicaoInlineAction",
                    "text": "{i18n>btnSalvarEdicao}",
                    "visible": "{= ${editState>/editing} === true}",
                    "press": "net.natura.sap.ps.orcamentoprojetos.ext.controller.ListReportExt.onSalvarEdicaoInline"
                  },
                  "CancelarEdicaoInline": {
                    "id": "CancelarEdicaoInlineAction",
                    "text": "{i18n>btnCancelarEdicao}",
                    "visible": "{= ${editState>/editing} === true}",
                    "press": "net.natura.sap.ps.orcamentoprojetos.ext.controller.ListReportExt.onCancelarEdicaoInline"
                  }
                }
              }
            }
          }
        },
        "OrcamentoObjectPage": {
          "type": "Component",
          "id": "OrcamentoObjectPage",
          "name": "sap.fe.templates.ObjectPage",
          "options": {
            "settings": {
              "editableHeaderContent": false,
              "contextPath": "/Orcamento"
            }
          }
        }
      }
    }
  },
  "sap.fiori": {
    "registrationIds": [],
    "archeType": "transactional"
  },
  "sap.cloud": {
    "public": true,
    "service": "sap.ps.orcamentoprojetos"
  }
}
```

</details>

### 5.2 `webapp/ext/controller/ListReportExt.controller.js`

<details><summary>Ver código</summary>

```javascript
sap.ui.define(
  [
    "sap/fe/core/ControllerExtension",
    "sap/m/MessageToast",
    "sap/m/MessageBox",
    "sap/ui/core/Fragment"
  ],
  function (ControllerExtension, MessageToast, MessageBox, Fragment) {
    "use strict";

    /**
     * Extensão do controller do List Report de Orçamento de Projeto.
     *
     * Implementa:
     *  - "Upload Massivo": abre diálogo de upload de arquivo (CSV/XLSX),
     *    envia o conteúdo em base64 para a action estática do backend
     *    Orcamento~importOrcamentos, que faz o parse e grava na tabela Z.
     *  - "Editar Selecionados" / "Salvar Edição" / "Cancelar Edição":
     *    edição inline das colunas customizadas (KaffaId, DataImportacao,
     *    TipoRede - ver webapp/ext/fragment/EditableCell*.fragment.xml)
     *    para as linhas selecionadas na tabela, sem navegar ao Object
     *    Page. As alterações usam o two-way binding padrão do modelo
     *    OData V4 e são persistidas via submitBatch().
     *
     * ATENÇÃO: os caminhos de action ("/importOrcamentos(...)") e nomes
     * de parâmetro (FileContent/FileName) assumem a nomenclatura definida
     * em orcamentoprojetos-abap (ver zc_ps_orcamento.bdef.asbdef). Ajustar
     * aqui caso o metadata gerado pelo serviço real use nomes diferentes.
     */
    return ControllerExtension.extend(
      "net.natura.sap.ps.orcamentoprojetos.ext.controller.ListReportExt",
      {
        override: {
          onInit: function () {
            var oEditModel = this.base.getView().getModel("editState");
            if (oEditModel) {
              oEditModel.setData({ editing: false, rows: {} });
            }
          }
        },

        // ===================================================================
        // Edição inline em massa
        // ===================================================================

        onEditarSelecionados: function () {
          var oExtensionAPI = this.base.getExtensionAPI();
          var aContexts = oExtensionAPI.getSelectedContexts
            ? oExtensionAPI.getSelectedContexts()
            : [];

          if (!aContexts || aContexts.length === 0) {
            MessageToast.show(this._text("msgEditNoSelection"));
            return;
          }

          var oEditModel = this.base.getView().getModel("editState");
          var mRows = Object.assign({}, oEditModel.getProperty("/rows"));

          aContexts.forEach(function (oContext) {
            var sUuid = oContext.getProperty("Uuid");
            if (sUuid) {
              mRows[sUuid] = true;
            }
          });

          oEditModel.setProperty("/rows", mRows);
          oEditModel.setProperty("/editing", true);
          // refresh(true) força a reavaliação de todas as bindings mesmo
          // quando o objeto "rows" é mutado por referência (JSONModel só
          // notifica automaticamente comparações simples de valor).
          oEditModel.refresh(true);
        },

        onCancelarEdicaoInline: function () {
          var oODataModel = this.base.getView().getModel();
          var oEditModel = this.base.getView().getModel("editState");

          // Descarta qualquer alteração pendente (ainda não enviada via
          // submitBatch) nas entidades editadas.
          if (oODataModel.resetChanges) {
            oODataModel.resetChanges();
          }
          oEditModel.setData({ editing: false, rows: {} });
        },

        onSalvarEdicaoInline: function () {
          var that = this;
          var oView = this.base.getView();
          var oODataModel = oView.getModel();
          var oEditModel = oView.getModel("editState");

          oView.setBusy(true);
          oODataModel
            .submitBatch(oODataModel.getUpdateGroupId())
            .then(function () {
              oView.setBusy(false);
              MessageToast.show(that._text("msgEditSaved"));
              oEditModel.setData({ editing: false, rows: {} });
              if (that.base.getExtensionAPI().refresh) {
                that.base.getExtensionAPI().refresh();
              }
            })
            .catch(function () {
              oView.setBusy(false);
              MessageBox.error(that._text("msgEditSaveError"));
            });
        },

        // ===================================================================
        // Upload Massivo
        // ===================================================================

        onUploadMassivo: function () {
          var oView = this.base.getView();

          if (!this._pUploadDialog) {
            this._pUploadDialog = Fragment.load({
              id: oView.getId(),
              name: "net.natura.sap.ps.orcamentoprojetos.ext.fragment.UploadMassivoDialog",
              controller: this
            }).then(function (oDialog) {
              oView.addDependent(oDialog);
              return oDialog;
            });
          }

          this._pUploadDialog.then(function (oDialog) {
            oDialog.open();
          });
        },

        onUploadDialogCancel: function () {
          this._pUploadDialog.then(function (oDialog) {
            oDialog.close();
          });
        },

        onUploadDialogConfirm: function () {
          var that = this;
          var oView = this.base.getView();
          var oFileUploader = Fragment.byId
            ? Fragment.byId(oView.getId(), "massUploadFileUploader")
            : oView.byId("massUploadFileUploader");

          var oDomFileUpload =
            oFileUploader &&
            oFileUploader.oFileUpload &&
            oFileUploader.oFileUpload.files;
          var oFile = oDomFileUpload && oDomFileUpload[0];

          if (!oFile) {
            MessageToast.show(that._text("msgUploadNoFile"));
            return;
          }

          var oReader = new FileReader();
          oReader.onload = function () {
            // oReader.result = "data:<mime>;base64,AAAA..." -> extrai só o base64
            var sBase64 = String(oReader.result).split(",")[1] || "";
            that._callImportAction(sBase64, oFile.name);
          };
          oReader.readAsDataURL(oFile);
        },

        _callImportAction: function (sFileContentBase64, sFileName) {
          var that = this;
          var oView = this.base.getView();
          var oODataModel = oView.getModel();

          var oOperation = oODataModel.bindContext("/importOrcamentos(...)");
          oOperation.setParameter("FileName", sFileName);
          oOperation.setParameter("FileContent", sFileContentBase64);

          oView.setBusy(true);
          oOperation
            .execute()
            .then(function () {
              oView.setBusy(false);
              that._pUploadDialog.then(function (oDialog) {
                oDialog.close();
              });

              var aResult = [];
              try {
                var oBoundContext = oOperation.getBoundContext();
                var vObj = oBoundContext && oBoundContext.getObject();
                aResult = Array.isArray(vObj) ? vObj : vObj ? [vObj] : [];
              } catch (e) {
                aResult = [];
              }

              MessageToast.show(
                that._text("msgUploadSuccess", [aResult.length])
              );
              if (that.base.getExtensionAPI().refresh) {
                that.base.getExtensionAPI().refresh();
              }
            })
            .catch(function () {
              oView.setBusy(false);
              MessageBox.error(that._text("msgUploadError"));
            });
        },

        // ===================================================================
        // Helpers
        // ===================================================================

        _text: function (sKey, aArgs) {
          var oBundle = this.base
            .getView()
            .getModel("i18n")
            .getResourceBundle();
          return oBundle.getText(sKey, aArgs);
        }
      }
    );
  }
);
```

</details>

### 5.3 `webapp/ext/fragment/EditableCellKaffaId.fragment.xml`

<details><summary>Ver código</summary>

```xml
<core:FragmentDefinition
  xmlns="sap.m"
  xmlns:core="sap.ui.core"
>
  <!--
    Coluna customizada "editável" do List Report. O Input fica com
    editable=true apenas quando a linha (Uuid) está marcada no modelo
    "editState" (setado via botão "Editar Selecionados" / limpo em
    "Salvar"/"Cancelar Edição" - ver ext/controller/ListReportExt.js).
    O value já é two-way bound ao modelo OData V4 padrão: a alteração
    fica pendente no modelo até o submitBatch() disparado por
    onSalvarEdicaoInline, que persiste na tabela Z via o update do RAP BO.
  -->
  <Input
    value="{KaffaId}"
    editable="{parts: [{path: 'Uuid'}, {path: 'editState>/rows'}], formatter: 'net.natura.sap.ps.orcamentoprojetos.ext.util.formatter.isRowEditable'}"
    width="100%"
  />
</core:FragmentDefinition>
```

</details>

### 5.4 `webapp/ext/fragment/EditableCellDataImportacao.fragment.xml`

<details><summary>Ver código</summary>

```xml
<core:FragmentDefinition
  xmlns="sap.m"
  xmlns:core="sap.ui.core"
>
  <DatePicker
    value="{path: 'DataImportacao', type: 'sap.ui.model.odata.type.Date', constraints: {displayFormat: 'Date'}}"
    editable="{parts: [{path: 'Uuid'}, {path: 'editState>/rows'}], formatter: 'net.natura.sap.ps.orcamentoprojetos.ext.util.formatter.isRowEditable'}"
    width="100%"
  />
</core:FragmentDefinition>
```

</details>

### 5.5 `webapp/ext/fragment/EditableCellTipoRede.fragment.xml`

<details><summary>Ver código</summary>

```xml
<core:FragmentDefinition
  xmlns="sap.m"
  xmlns:core="sap.ui.core"
>
  <Select
    selectedKey="{TipoRede}"
    enabled="{parts: [{path: 'Uuid'}, {path: 'editState>/rows'}], formatter: 'net.natura.sap.ps.orcamentoprojetos.ext.util.formatter.isRowEditable'}"
    width="100%"
  >
    <core:Item key="RURAL" text="RURAL" />
    <core:Item key="URBANA" text="URBANA" />
  </Select>
</core:FragmentDefinition>
```

</details>

### 5.6 `webapp/ext/fragment/UploadMassivoDialog.fragment.xml`

<details><summary>Ver código</summary>

```xml
<core:FragmentDefinition
  xmlns="sap.m"
  xmlns:core="sap.ui.core"
  xmlns:u="sap.ui.unified"
>
  <Dialog
    id="massUploadDialog"
    title="{i18n>uploadDialogTitle}"
    contentWidth="28rem"
  >
    <content>
      <VBox class="sapUiSmallMargin">
        <Label text="{i18n>uploadDialogFileLabel}" labelFor="massUploadFileUploader" />
        <u:FileUploader
          id="massUploadFileUploader"
          fileType="csv,xlsx"
          width="100%"
          placeholder="CSV ou XLSX"
        />
      </VBox>
    </content>
    <beginButton>
      <Button
        text="{i18n>uploadDialogConfirm}"
        type="Emphasized"
        press=".onUploadDialogConfirm"
      />
    </beginButton>
    <endButton>
      <Button
        text="{i18n>uploadDialogCancel}"
        press=".onUploadDialogCancel"
      />
    </endButton>
  </Dialog>
</core:FragmentDefinition>
```

</details>

### 5.7 `webapp/ext/util/formatter.js`

<details><summary>Ver código</summary>

```javascript
sap.ui.define([], function () {
  "use strict";

  return {
    /**
     * @param {string} sUuid - Uuid da linha (contexto padrão, path "Uuid")
     * @param {Object<string,boolean>} mRows - mapa uuid -> true do modelo "editState"
     */
    isRowEditable: function (sUuid, mRows) {
      return !!(mRows && sUuid && mRows[sUuid] === true);
    }
  };
});
```

</details>

### 5.8 `webapp/Component.js`

<details><summary>Ver código</summary>

```javascript
sap.ui.define(
  ["sap/fe/core/AppComponent"],
  function (AppComponent) {
    "use strict";
    return AppComponent.extend("net.natura.sap.ps.orcamentoprojetos.Component", {
      metadata: {
        manifest: "json"
      }
    });
  }
);
```

</details>

### 5.9 `webapp/index.html`

<details><summary>Ver código</summary>

```html
<!DOCTYPE html>
<html>
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Orçamento de Projetos</title>
    <script
      id="sap-ui-bootstrap"
      src="resources/sap-ui-core.js"
      data-sap-ui-theme="sap_horizon"
      data-sap-ui-resourceroots='{"net.natura.sap.ps.orcamentoprojetos": "./"}'
      data-sap-ui-onInit="module:net/natura/sap/ps/orcamentoprojetos/index"
      data-sap-ui-compatVersion="edge"
      data-sap-ui-async="true"
      data-sap-ui-frameOptions="trusted"
    ></script>
  </head>
  <body class="sapUiBody" id="content">
    <div
      data-sap-ui-component
      data-name="net.natura.sap.ps.orcamentoprojetos"
      data-id="container"
      data-settings='{"id" : "orcamentoprojetos"}'
      style="height: 100%"
    ></div>
  </body>
</html>
```

</details>

### 5.10 `webapp/index.js`

<details><summary>Ver código</summary>

```javascript
sap.ui.define(["sap/ui/core/ComponentSupport"], function () {
  "use strict";
});
```

</details>

### 5.11 `webapp/i18n/i18n.properties`

<details><summary>Ver código</summary>

```properties
#XTIT: Application title
appTitle=Orçamento de Projetos

#YDES: Application description
appDescription=Criar, Modificar e Exibir Orçamento de Projeto

#XBUT: List Report toolbar button - open mass upload dialog
btnUploadMassivo=Upload Massivo

#XBUT: List Report toolbar button - enable inline edit on selected rows
btnEditarSelecionados=Editar Selecionados

#XBUT: List Report toolbar button - save inline edits
btnSalvarEdicao=Salvar Edição

#XBUT: List Report toolbar button - cancel inline edits
btnCancelarEdicao=Cancelar Edição

#XCOL: custom editable column header
colKaffaId=Nº ID KAFFA (edição)
#XCOL: custom editable column header
colDataImportacao=Data Importação (edição)
#XCOL: custom editable column header
colTipoRede=Tipo de Rede (edição)

#XTIT: Mass upload dialog title
uploadDialogTitle=Upload Massivo de Orçamentos
#XFLD: file uploader label
uploadDialogFileLabel=Arquivo (CSV/XLSX)
#XBUT: confirm upload
uploadDialogConfirm=Enviar
#XBUT: cancel upload dialog
uploadDialogCancel=Cancelar
#YMSG: no file chosen
msgUploadNoFile=Selecione um arquivo antes de enviar.
#YMSG: upload success
msgUploadSuccess=Upload processado. {0} linha(s) criada(s), {1} com erro.
#YMSG: upload generic error
msgUploadError=Falha ao processar o upload massivo.
#YMSG: no rows selected for inline edit
msgEditNoSelection=Selecione ao menos uma linha para editar.
#YMSG: inline edit saved
msgEditSaved=Alterações salvas com sucesso.
#YMSG: inline edit save error
msgEditSaveError=Falha ao salvar uma ou mais linhas. Veja o log de mensagens.
```

</details>

### 5.12 `webapp/localService/metadata.xml` (stub local para mock server)

<details><summary>Ver código</summary>

```xml
<?xml version="1.0" encoding="utf-8"?>
<!--
  STUB local para preview offline (npm run start-local / ui5-mock).
  NÃO é o metadata definitivo: assim que o Service Binding
  ZSB_PS_ORCAMENTO_O4 estiver ativo no backend, refaça este arquivo via
  "Fiori tools: Refresh OData Service" apontando para o serviço real
  (isso trará também o suporte a draft e a action calculateCosts com a
  assinatura exata gerada pelo RAP).
-->
<edmx:Edmx xmlns:edmx="http://docs.oasis-open.org/odata/ns/edmx" Version="4.0">
  <edmx:DataServices>
    <Schema xmlns="http://docs.oasis-open.org/odata/ns/edm" Namespace="net.natura.sap.ps.orcamentoprojetos">

      <EntityType Name="Orcamento">
        <Key><PropertyRef Name="Uuid"/></Key>
        <Property Name="Uuid" Type="Edm.Guid" Nullable="false"/>
        <Property Name="Pspid" Type="Edm.String" MaxLength="24"/>
        <Property Name="KaffaId" Type="Edm.String" MaxLength="40"/>
        <Property Name="Versao" Type="Edm.Int32"/>
        <Property Name="DataImportacao" Type="Edm.Date"/>
        <Property Name="TipoRede" Type="Edm.String" MaxLength="10"/>
        <Property Name="ValorUs" Type="Edm.Decimal" Precision="15" Scale="2"/>
        <Property Name="CodMunicipio" Type="Edm.String" MaxLength="10"/>
        <Property Name="Solicitante" Type="Edm.String" MaxLength="40"/>
        <Property Name="Protocolo" Type="Edm.String" MaxLength="40"/>
        <Property Name="Projetista" Type="Edm.String" MaxLength="40"/>
        <Property Name="PrazoExecucao" Type="Edm.Int32"/>
        <Property Name="DescricaoObra" Type="Edm.String" MaxLength="80"/>
        <Property Name="Status" Type="Edm.String" MaxLength="1"/>

        <Property Name="TipoContrato" Type="Edm.String" MaxLength="10"/>
        <Property Name="TipoObra" Type="Edm.String" MaxLength="10"/>
        <Property Name="CentroCustoProjeto" Type="Edm.String" MaxLength="10"/>
        <Property Name="CentroCustoObra" Type="Edm.String" MaxLength="10"/>
        <Property Name="CentroCustoSolicitante" Type="Edm.String" MaxLength="10"/>
        <Property Name="EquipePropria" Type="Edm.Boolean"/>
        <Property Name="PlanoObra" Type="Edm.String" MaxLength="20"/>
        <Property Name="EventoEspecial" Type="Edm.Boolean"/>
        <Property Name="BairroCidade" Type="Edm.String" MaxLength="60"/>
        <Property Name="TensaoFase" Type="Edm.String" MaxLength="10"/>
        <Property Name="NumFases" Type="Edm.Int32"/>
        <Property Name="PepOdi" Type="Edm.String" MaxLength="24"/>
        <Property Name="PepOdd" Type="Edm.String" MaxLength="24"/>
        <Property Name="PepOds" Type="Edm.String" MaxLength="24"/>

        <Property Name="ExtRedeLdInstaladaKm" Type="Edm.Decimal" Precision="13" Scale="3"/>
        <Property Name="PostosTransfInstalados" Type="Edm.Int32"/>
        <Property Name="KvasInstalados" Type="Edm.Decimal" Precision="13" Scale="3"/>
        <Property Name="PostesInstalados" Type="Edm.Int32"/>
        <Property Name="NumConsumidores" Type="Edm.Int32"/>
        <Property Name="ExtRedeLdRetiradaKm" Type="Edm.Decimal" Precision="13" Scale="3"/>
        <Property Name="PostosTransfRetirados" Type="Edm.Int32"/>
        <Property Name="KvasRetirados" Type="Edm.Decimal" Precision="13" Scale="3"/>
        <Property Name="PostesRetirados" Type="Edm.Int32"/>

        <Property Name="InicioPrevisao" Type="Edm.Date"/>
        <Property Name="FimPrevisao" Type="Edm.Date"/>
        <Property Name="InicioReal" Type="Edm.Date"/>
        <Property Name="FimReal" Type="Edm.Date"/>

        <Property Name="CopelMaterial" Type="Edm.Decimal" Precision="15" Scale="2"/>
        <Property Name="CopelMaoObraTerceiros" Type="Edm.Decimal" Precision="15" Scale="2"/>
        <Property Name="CopelTransporte" Type="Edm.Decimal" Precision="15" Scale="2"/>
        <Property Name="CopelAdicaoPatrimonial" Type="Edm.Decimal" Precision="15" Scale="2"/>
        <Property Name="CopelCustoRemocao" Type="Edm.Decimal" Precision="15" Scale="2"/>
        <Property Name="CopelCustoObra" Type="Edm.Decimal" Precision="15" Scale="2"/>
        <Property Name="CopelFreteMaterialUs" Type="Edm.Decimal" Precision="15" Scale="2"/>
        <Property Name="CopelMaoObraTerceirosUs" Type="Edm.Decimal" Precision="15" Scale="2"/>
        <Property Name="CopelRemocaoUs" Type="Edm.Decimal" Precision="15" Scale="2"/>
        <Property Name="CopelTotalUs" Type="Edm.Decimal" Precision="15" Scale="2"/>

        <Property Name="ClienteMaterial" Type="Edm.Decimal" Precision="15" Scale="2"/>
        <Property Name="ClienteMaoObraTerceiros" Type="Edm.Decimal" Precision="15" Scale="2"/>
        <Property Name="ClienteTransporte" Type="Edm.Decimal" Precision="15" Scale="2"/>
        <Property Name="ClienteAdicaoPatrimonial" Type="Edm.Decimal" Precision="15" Scale="2"/>
        <Property Name="ClienteCustoRemocao" Type="Edm.Decimal" Precision="15" Scale="2"/>
        <Property Name="ClienteCustoObra" Type="Edm.Decimal" Precision="15" Scale="2"/>
        <Property Name="ClienteFreteMaterialUs" Type="Edm.Decimal" Precision="15" Scale="2"/>
        <Property Name="ClienteMaoObraTerceirosUs" Type="Edm.Decimal" Precision="15" Scale="2"/>
        <Property Name="ClienteRemocaoUs" Type="Edm.Decimal" Precision="15" Scale="2"/>
        <Property Name="ClienteTotalUs" Type="Edm.Decimal" Precision="15" Scale="2"/>

        <Property Name="CreatedBy" Type="Edm.String" MaxLength="12"/>
        <Property Name="CreatedAt" Type="Edm.DateTimeOffset" Precision="7"/>
        <Property Name="LastChangedBy" Type="Edm.String" MaxLength="12"/>
        <Property Name="LastChangedAt" Type="Edm.DateTimeOffset" Precision="7"/>
      </EntityType>

      <Action Name="calculateCosts" IsBound="true">
        <Parameter Name="in" Type="net.natura.sap.ps.orcamentoprojetos.Orcamento"/>
        <ReturnType Type="net.natura.sap.ps.orcamentoprojetos.Orcamento"/>
      </Action>

      <EntityContainer Name="EntityContainer">
        <EntitySet Name="Orcamento" EntityType="net.natura.sap.ps.orcamentoprojetos.Orcamento"/>
      </EntityContainer>

    </Schema>
  </edmx:DataServices>
</edmx:Edmx>
```

</details>

### 5.13 `package.json`

<details><summary>Ver código</summary>

```json
{
  "name": "orcamentoprojetos",
  "version": "0.0.1",
  "private": true,
  "sapux": true,
  "description": "Orçamento de Projetos",
  "keywords": [
    "ui5",
    "fiori-elements"
  ],
  "main": "webapp/index.html",
  "scripts": {
    "start": "fiori run --open \"test/flpSandbox.html#orcamentoprojetos-manage\"",
    "start-local": "fiori run --config ./ui5-local.yaml --open \"test/flpSandbox.html#orcamentoprojetos-manage\"",
    "build": "ui5 build --config ui5.yaml --clean-dest --dest dist",
    "deploy": "fiori deploy",
    "deploy-config": "fiori add deploy-config",
    "start-noflp": "fiori run --open index.html",
    "int-test": "fiori run --config ./ui5-mock.yaml --open 'test/integration/opaTests.qunit.html'"
  },
  "devDependencies": {
    "@sap/ux-ui5-tooling": "1",
    "@sap-ux/ui5-middleware-fe-mockserver": "2"
  }
}
```

</details>

### 5.14 `ui5.yaml`

<details><summary>Ver código</summary>

```yaml
# yaml-language-server: $schema=https://sap.github.io/ui5-tooling/schema/ui5.yaml.json

specVersion: "3.1"
metadata:
  name: net.natura.sap.ps.orcamentoprojetos
type: application
server:
  customMiddleware:
    - name: fiori-tools-proxy
      afterMiddleware: compression
      configuration:
        ignoreCertError: false # If set to true, certificate errors will be ignored. E.g. self-signed certificates will be accepted
        ui5:
          path:
            - /resources
            - /test-resources
          url: https://ui5.sap.com
        backend:
          - path: /sap
            url: https://vhnacnc1ci.sap.naturaeco.com:44300
            client: '210'
    - name: fiori-tools-appreload
      afterMiddleware: compression
      configuration:
        port: 35729
        path: webapp
        delay: 300
    - name: fiori-tools-preview
      afterMiddleware: fiori-tools-appreload
      configuration:
        flp:
          theme: sap_horizon
```

</details>

### 5.15 `ui5-local.yaml`

<details><summary>Ver código</summary>

```yaml
# yaml-language-server: $schema=https://sap.github.io/ui5-tooling/schema/ui5.yaml.json

specVersion: "3.1"
metadata:
  name: net.natura.sap.ps.orcamentoprojetos
type: application
framework:
  name: SAPUI5
  version: 1.135.0
  libraries:
    - name: sap.m
    - name: sap.ui.core
    - name: sap.ushell
    - name: sap.f
    - name: sap.fe.templates
    - name: sap.fe.core
    - name: themelib_sap_horizon
server:
  customMiddleware:
    - name: fiori-tools-appreload
      afterMiddleware: compression
      configuration:
        port: 35729
        path: webapp
        delay: 300
    - name: fiori-tools-preview
      afterMiddleware: fiori-tools-appreload
      configuration:
        flp:
          theme: sap_horizon
    - name: fiori-tools-proxy
      afterMiddleware: compression
      configuration:
        ignoreCertError: false # If set to true, certificate errors will be ignored. E.g. self-signed certificates will be accepted
        backend:
          - path: /sap
            url: https://vhnacnc1ci.sap.naturaeco.com:44300
            client: '210'
    - name: sap-fe-mockserver
      beforeMiddleware: csp
      configuration:
        mountPath: /
        services:
          - urlPath: /sap/opu/odata4/sap/zsb_ps_orcamento_o4/srvd/sap/zsd_ps_orcamento/0001/
            metadataPath: ./webapp/localService/metadata.xml
            mockdataPath: ./webapp/localService/data
            generateMockData: true
```

</details>

### 5.16 `ui5-mock.yaml`

<details><summary>Ver código</summary>

```yaml
# yaml-language-server: $schema=https://sap.github.io/ui5-tooling/schema/ui5.yaml.json

specVersion: "3.1"
metadata:
  name: net.natura.sap.ps.orcamentoprojetos
type: application
server:
  customMiddleware:
    - name: fiori-tools-proxy
      afterMiddleware: compression
      configuration:
        ignoreCertError: false # If set to true, certificate errors will be ignored. E.g. self-signed certificates will be accepted
        ui5:
          path:
            - /resources
            - /test-resources
          url: https://ui5.sap.com
        backend:
          - path: /sap
            url: https://vhnacnc1ci.sap.naturaeco.com:44300
            client: '210'
    - name: fiori-tools-appreload
      afterMiddleware: compression
      configuration:
        port: 35729
        path: webapp
        delay: 300
    - name: fiori-tools-preview
      afterMiddleware: fiori-tools-appreload
      configuration:
        flp:
          theme: sap_horizon
    - name: sap-fe-mockserver
      beforeMiddleware: csp
      configuration:
        mountPath: /
        services:
          - urlPath: /sap/opu/odata4/sap/zsb_ps_orcamento_o4/srvd/sap/zsd_ps_orcamento/0001/
            metadataPath: ./webapp/localService/metadata.xml
            mockdataPath: ./webapp/localService/data
            generateMockData: true
```

</details>

### 5.17 `.nwabaprc` (placeholder — preencher localmente, não commitar)

<details><summary>Ver código</summary>

```json
{
    "base": "./dist",
    "conn_server": "https://vhnacnc1ci.sap.naturaeco.com:44300",
    "conn_user": "<SEU_USUARIO_SAP>",
    "conn_password": "<PREENCHER_LOCALMENTE_NAO_COMMITAR>",
    "abap_package": "<PACOTE_ABAP_A_DEFINIR>",
    "abap_bsp": "ZUI5_PSORCAMENTO",
    "abap_bsp_text": "Orcamento de Projeto",
    "abap_transport": "<ORDEM_DE_TRANSPORTE>"
}
```

</details>

---

## 6. O que foi corrigido nesta revisão

Ao responder "todo o cálculo foi construído?", reli o `zbp_ps_orcamento.clas.abap` linha a linha e encontrei — e já corrigi no código acima — três problemas reais:

1. **Campo inexistente na query de SERVNR.** `calc_mao_obra_terceiros` e `calc_mao_obra_terceiros_us` liam `zz1_parmetroscustomizados WHERE tipo = 'MAO_OBRA_TERCEIROS'`, mas a estrutura assumida para essa tabela é `PARAM_ID`/`SERVNR`/`PARAM_VALUE` (1:1) — não tem campo `TIPO` nem suporta uma lista de códigos. **Correção**: passei a ler `ZPS_LISTA6` (que já suporta N `SERVNR` por "tipo" e carrega `INERENTE_CLIENTE`), consistente com o resto do motor.
2. **Preço de deslocamento buscado e nunca usado.** Em `calc_mao_obra_terceiros_us`, o código buscava `lv_preco_desloc` mas nunca somava esse valor ao resultado — uma variável morta que sugeria uma regra mais completa do que a implementada. **Correção**: removida a busca; o adicional de deslocamento agora é claramente documentado como quantidade extra de US (não uma linha de preço própria), com uma nota indicando como mudar isso se o negócio confirmar tarifa própria.
3. **Warning descartado.** A regra de exceção (tarefa terceirizada sem preço) gravava a mensagem num `MESSAGE ... INTO lv_dummy`, que a descarta imediatamente. **Correção**: criei `mt_calc_warnings` + `add_calc_warning()`, despejados em `reported-orcamento` ao final de cada cálculo — agora o usuário realmente vê o aviso na UI.

Também documentei, sem "consertar" (porque depende de uma decisão de negócio/arquitetura, não de um bug), o desvio mais sério: **`calc_mao_obra_terceiros_us` deveria ler `I_MaintenanceOrderOperation`** segundo a especificação, mas usa a mesma fonte (`ZCDS_PS_EXTERNAL_SERVICES`) dos outros itens de custo. Isso é uma decisão que precisa voltar para o time funcional antes de qualquer teste de aceite.

---

## 7. Premissas assumidas (consolidado)

| Nome assumido | Papel | Onde é usada |
|---|---|---|
| `zz1_*` em `I_WBSElement` | Campos customizados já enviados pelo Kaffa (não recriados) | `fillFromProject` |
| `zps_requerentes` (`SAP_USER`, `NOME`, `ATIVO`) | Validação de login SAP como Projetista | `fillFromProject` |
| `zps_lista6` (`TIPO`, `MATNR`, `SERVNR`, `INERENTE_CLIENTE`) | "LISTA6" da spec — materiais/serviços de frete, remoção, frete US, mão de obra de terceiros e inerência ao cliente — **tabela a ser desenvolvida** | quase todos os `calc_*` |
| `zps_lista_preco_mat` | Lista de preços de materiais por vigência | `calc_material` |
| `zps_tabela_us` | Valor de US por Tp Contrato × Centro de Custo Solicitante | `calc_mao_obra_terceiros` |
| `zps_ccusto_tipo` (`KOSTL`, `TIPO_AREA`) | Classificação Rural/Urbano do centro de custo | `validateRedeCentroCusto` |
| `zz1_parmetroscustomizados` (`PARAM_ID`, `SERVNR`, `PARAM_VALUE`) | Parâmetros de frete/remoção/deslocamento | `get_param_servnr`, `get_param_value` |
| `ztdis_ps_ibge_ar` (`COD_MUNICIPIO`, `GR_CENTRO`) | Já existente segundo a spec — classificação de Grande Centro Urbano | `is_grande_centro` |

Nenhuma dessas tabelas existe hoje. Todas precisam ser criadas (ou remapeadas para tabelas reais equivalentes) antes de qualquer teste.

---

## 8. Como implantar (passo a passo)

**Backend:**
1. Criar pacote ABAP + ordem de transporte.
2. Criar os data elements/domínios de `DATA_ELEMENTS.md`.
3. Criar as tabelas da seção 7 (ou remapear para as reais).
4. Importar os fontes via ADT na ordem: tabela → CDS views → CDS interface/projection → behavior definition → classe de comportamento → service definition → service binding (wizard, ver `SERVICE_BINDING.md`).
5. Gerar a tabela de draft no wizard da Behavior Definition.
6. Ativar tudo e publicar o Service Binding.

**Frontend:**
1. Preencher `.nwabaprc` localmente (usuário/senha/pacote/transporte reais — nunca commitar).
2. `npm install`.
3. `npm run start-local` para preview com mock, ou `npm start` contra o backend real.
4. Assim que o Service Binding estiver publicado, regenerar `webapp/localService/metadata.xml` via *Fiori tools: Refresh OData Service* — o stub atual não tem draft nem a assinatura real da action.

---

## 9. Pendências priorizadas

1. 🔴 **Validar a fonte de dados de Mão de Obra 3º (US)** — maior risco funcional (§6).
2. 🔴 Criar as tabelas assumidas na seção 7 com o time funcional/ABAP.
3. 🟡 Confirmar os campos completos das duas CDS enviadas por print (pareciam cortadas).
4. 🟡 Implementar conversão de unidade de peso (`UNIT_CONVERSION_SIMPLE`) em `calc_transporte`/`calc_frete_material_us`.
5. 🟡 Confirmar se a edição inline via PATCH direto funciona com draft ativo, ou se precisa orquestrar `draftEdit`/`draftActivate` por linha.
6. 🟢 Confirmar layout real do arquivo de Upload Massivo.
7. 🟢 Escrever testes ABAP Unit para os métodos `calc_*` antes de qualquer teste de aceite.
