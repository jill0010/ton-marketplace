// A paid order may enter delivery only through an independently finalized
// payment adapter. This pure function is not a finality verifier or a sender.
export function channelDeliveryReadiness({payment,expectedOrderId,expectedVault,recipientTelegramId,ownership}){
 if(!payment||payment.orderId!==expectedOrderId||payment.vault!==expectedVault)return {state:"payment_unmatched",mayNotify:false};
 // Current structural verifier explicitly cannot finalize. Fail closed even
 // if a caller supplies a made-up boolean. No release adapter exists yet.
 if(payment.structurallyMatched!==true)return {state:"payment_unmatched",mayNotify:false};
 if(typeof recipientTelegramId!=="string"||!/^[1-9][0-9]{0,19}$/.test(recipientTelegramId))return {state:"recipient_unverified",mayNotify:false};
 if(ownership!=="verified")return {state:"ownership_unverified",mayNotify:false};
 return {state:"awaiting_independent_finality",mayNotify:false};
}
