
<%*
let autor = await tp.system.prompt("Nome do Desenvolvedor:");
let modulo = await tp.system.prompt("Módulo SAP (ex: MM, FI, SD):");
let ticket = await tp.system.prompt("Número da Task/Chamado:");
-%>
---
autor: <% autor %>
modulo: <% modulo %>
ticket: <% ticket %>
criado: <% tp.file.creation_date("DD/MM/YYYY HH:mm") %>
---
# Objeto: <% tp.file.title %>

## Especificação Técnica
* **Chamado:** <% ticket %>
* **Módulo:** <% modulo %>
* **Autor:** <% autor %>

```abap
*&---------------------------------------------------------------------*
*& Objeto: <% tp.file.title %>
*& Autor:  <% autor %> | Data: <% tp.file.creation_date("DD/MM/YYYY") %>
*& Request: <% ticket %>
*&---------------------------------------------------------------------*

" Código ABAP automatizado aqui...
```
