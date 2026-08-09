---
tipo: abap-class
criado: "{{date}}"
autor: "{{time}}"
aliases:
---
# Classe: {{title}}

## Diagrama Funcional / Objetivo
Descreva aqui a responsabilidade principal desta classe (Padrão de projeto, Facade, Utility, etc).

```abap
*&---------------------------------------------------------------------*
*& Class {{title}}
*&---------------------------------------------------------------------*
CLASS {{title}} DEFINITION
  PUBLIC
  FINAL
  CREATE PUBLIC .

  PUBLIC SECTION.
    METHODS:
      execute
        IMPORTING
          !iv_id        TYPE string
        RETURNING
          VALUE(rv_ok)  TYPE abap_bool.

  PROTECTED SECTION.
  PRIVATE SECTION.
ENDCLASS.

CLASS {{title}} IMPLEMENTATION.

  METHOD execute.
    " Lógica de negócio aqui
    rv_ok = abap_true.
  ENDMETHOD.

ENDCLASS.
```
