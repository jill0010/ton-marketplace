export function customerNoticeText(kind:string,order:string){
 if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(order))throw Error("Invalid order");
 const copy:Record<string,[string,string]>={
 appeal_received:["Your appeal was received. Check your channel orders.","已收到申诉，请在频道订单中查看。"],
 appeal_accepted:["Your appeal was accepted for review. Check your order for the decision.","您的申诉已受理，请在订单中查看审核说明。"],
 appeal_rejected:["Your appeal was rejected. Check your order for the decision.","您的申诉已驳回，请在订单中查看审核说明。"],
 seller_fault:["A Testnet seller-fault decision was recorded. Check your channel order or contact support.","测试网订单已记录卖家责任认定，请查看订单或联系客服。"],
 fault_corrected:["A Testnet seller-fault decision was corrected. Check your channel order or contact support.","测试网订单责任认定已更正，请查看订单或联系客服。"],
 refund_completed:["Your Testnet channel refund is verified. See your channel orders for the receipt and amount.","您的测试网频道订单已完成退款核验，请在频道订单中查看凭证和金额。"]
 };
 const m=Object.hasOwn(copy,kind)?copy[kind]:null;if(!m)throw Error("Unknown notice");
 return "Freegment · Channel order "+order+"\n"+m[0]+"\n"+m[1]+"\nNo payment action is authorized by this message. / 此消息不授权任何资金操作。";
}
