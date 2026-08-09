---
tipo: abap-report
criado: "{{date}}"
---
# {{title}}

## Descrição
Breve resumo sobre o objetivo deste objeto ABAP.

```abap
*&---------------------------------------------------------------------*
*& Report  {{title}}
*&---------------------------------------------------------------------*
REPORT {{title}}.

PARAMETERS: p_id TYPE char10.

START-OF-SELECTION.
  PERF0RM process_data.

*&---------------------------------------------------------------------*
*& Form PROCESS_DATA
*&---------------------------------------------------------------------*
FORM process_data .
  WRITE: / 'Processando ID:', p_id.
ENDFORM.
```
