sap.ui.define([
    "sap/fe/core/AppComponent",
    "sap/m/MessageToast"
], function (AppComponent, MessageToast) {
    "use strict";

    return AppComponent.extend("sap.ui.zffeteste.Component", {
        metadata: {
            manifest: "json"
        },

        init: function () {
            AppComponent.prototype.init.apply(this, arguments);
            
            // Aguarda a view carregar e injeta o botão
            setTimeout(this._injetarBotao.bind(this), 3000);
        },

        _injetarBotao: function () {
            // Primeiro: descobrir onde está a tabela
            this._procurarETabela(0);
        },

        _procurarETabela: function (tentativa) {
            if (tentativa > 30) {
                console.log("Desistindo após 30 tentativas");
                return;
            }

            // Procura pela tabela SAPUI5 que tem o binding para ZFFE_C_TESTE
            var oTable = null;
            sap.ui.getCore().applyChanges();
            
            // Varre todos os controles
            var aAllElements = sap.ui.getCore().getElementsByFunc(function(oEl) {
                if (oEl.getMetadata && oEl.getMetadata().getName() === "sap.ui.table.Table") {
                    return true;
                }
                if (oEl.getMetadata && oEl.getMetadata().getName() === "sap.m.Table") {
                    return true;
                }
                return false;
            });

            if (aAllElements && aAllElements.length > 0) {
                oTable = aAllElements[0];
                console.log("Tabela encontrada:", oTable.getId());
                this._adicionarBotaoDOM(oTable);
                return;
            }

            // Não achou - tenta novamente
            setTimeout(this._procurarETabela.bind(this, tentativa + 1), 1000);
        },

        _adicionarBotaoDOM: function (oTable) {
            var that = this;
            
            // Tenta adicionar o botão a cada 1s até conseguir
            var timer = setInterval(function () {
                // Procura pelo toolbar da tabela no DOM
                var $toolbar = oTable.$().closest(".sapUiVltCell").find(".sapMTB-Transparent");
                
                if (!$toolbar || $toolbar.length === 0) {
                    $toolbar = oTable.$().closest(".sapMIBar");
                }
                
                if (!$toolbar || $toolbar.length === 0) {
                    $toolbar = oTable.$().parent().find(".sapMIBar");
                }

                if ($toolbar && $toolbar.length > 0) {
                    clearInterval(timer);
                    
                    // Verifica se o botão já existe
                    if ($toolbar.find("#btnCopiarIdCustom").length > 0) return;
                    
                    // Cria o botão
                    var $btn = jQuery('<button id="btnCopiarIdCustom" style="margin: 0 8px; padding: 4px 12px; height: 32px; cursor: pointer; border: 1px solid #ccc; border-radius: 4px; background: #fff; display: flex; align-items: center; gap: 4px;">' +
                        '<span style="font-size: 16px;">📋</span> Copiar ID' +
                        '</button>');
                    
                    $btn.on("click", function () {
                        that._executarCopia(oTable);
                    });
                    
                    $toolbar.prepend($btn);
                    console.log("✅ Botão Copiar ID adicionado!");
                }
            }, 500);
            
            // Para após 15 segundos
            setTimeout(function () {
                clearInterval(timer);
            }, 15000);
        },

        _executarCopia: function (oTable) {
            var aSelected = oTable.getSelectedContexts();
            
            if (!aSelected || aSelected.length === 0) {
                MessageToast.show("Selecione uma linha.");
                return;
            }

            var oItem = aSelected[0].getObject();
            var sProductName = oItem.ProductName;

            if (!sProductName) {
                MessageToast.show("ProductName vazio.");
                return;
            }

            // Copia para clipboard
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(sProductName)
                    .then(function () {
                        MessageToast.show("✅ Copiado: " + sProductName);
                    })
                    .catch(function (oErr) {
                        MessageToast.show("❌ Erro: " + oErr.message);
                    });
            } else {
                var oInput = document.createElement("input");
                oInput.value = sProductName;
                document.body.appendChild(oInput);
                oInput.select();
                document.execCommand("copy");
                document.body.removeChild(oInput);
                MessageToast.show("✅ Copiado: " + sProductName);
            }
        }
    });
});