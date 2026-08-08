sap.ui.define([
    "sap/m/MessageToast"
], function (MessageToast) {
    "use strict";

    return {
        /**
         * Handler oficial para ações do Fiori Elements V4 (FPM)
         * Resolve o erro de operação não suportada do ODataModel v4
         */
        CopyButton: function (oBindingContext, aSelectedContexts) {
            
            // Verifica se alguma linha foi selecionada na tabela
            if (aSelectedContexts && aSelectedContexts.length > 0) {
                
                // Captura o contexto exato da primeira linha selecionada
                var oContext = aSelectedContexts[0];
                
                // CORREÇÃO OData V4: No V4 usamos getProperty('campo') direto no contexto da linha
                var sValueToCopy = oContext.getProperty("ProductName"); 

                if (sValueToCopy) {
                    // Executa a cópia nativa para a área de transferência do sistema
                    navigator.clipboard.writeText(sValueToCopy)
                        .then(function () {
                            MessageToast.show("Produto copiado: " + sValueToCopy);
                        })
                        .catch(function (err) {
                            MessageToast.show("Erro ao acessar a área de transferência do computador.");
                            console.error(err);
                        });
                } else {
                    MessageToast.show("O campo 'productname' está sem dados para este registro.");
                }
            } else {
                MessageToast.show("Por favor, selecione uma linha na tabela.");
            }
        }
    };
});