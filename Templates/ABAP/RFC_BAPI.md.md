---
tipo: documentacao-bapi
modulo: [Ex: MM / FI / SD]
criado: "{{date}}"
---
# BAPI / RFC: {{title}}

## 🔍 Descrição Funcional
Explique o que esta função executa no SAP (ex: Criação de Ordem de Vendas, Liberação de Pedido).

## ⚙️ Parâmetros de Importação (Input)
* `IV_BO_NUMBER` TYPE `BAPIVBELN-VBELN` -> Número do documento de vendas.
* `IS_HEADER` TYPE `BAPISDHD1` -> Estrutura com dados de cabeçalho.

## ⚙️ Parâmetros de Exportação (Output)
* `EV_DOCUMENT` TYPE `BAPIVBELN-VBELN` -> Número gerado pelo sistema.

## 📊 Tabelas (Tables / Changing)
* `IT_ITEMS` STRUCTURE `BAPISDITM` -> Itens da ordem.
* `RETURN` STRUCTURE `BAPIRET2` -> Tabela padrão de retorno de erros/sucesso (Obrigatório checar).

## 💡 Exemplo de Chamada no Código

```abap
DATA: lv_salesdoc TYPE bapivbeln-vbeln,
      lt_return   TYPE TABLE OF bapiret2.

CALL FUNCTION '{{title}}'
  EXPORTING
    iv_bo_number = '0001000000'
  IMPORTING
    ev_document  = lv_salesdoc
  TABLES
    return       = lt_return.

LOOP AT lt_return INTO DATA(ls_return) WHERE type = 'E' OR type = 'A'.
  " Tratar erro aqui
ENDLOOP.
```
