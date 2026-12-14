export type WalletFeedbackLanguage="en"|"zh"|"zh-TW"|"ru"|"ja"|"fr"|"es"|"ar";
type Language=WalletFeedbackLanguage;
type Labels=readonly [string,string,string,string,string,string,string,string];
const locales:readonly Language[]=["en","zh","zh-TW","ru","ja","fr","es","ar"];
const labels=(values:Labels,language:Language)=>values[locales.indexOf(language)]??values[0];
const wallet={
 none:["","","","","","","",""],
 restoring:["Restoring wallet verification…","正在恢复钱包验证……","正在恢復錢包驗證……","Восстановление проверки кошелька…","ウォレット認証を復元中…","Restauration de la vérification du portefeuille…","Restaurando la verificación de la cartera…","جارٍ استعادة التحقق من المحفظة…"],
 preparing:["Preparing wallet verification…","正在准备钱包验证……","正在準備錢包驗證……","Подготовка проверки кошелька…","ウォレット認証を準備中…","Préparation de la vérification du portefeuille…","Preparando la verificación de la cartera…","جارٍ إعداد التحقق من المحفظة…"],
 required:["Please connect and verify your wallet again.","请重新连接并验证钱包。","請重新連接並驗證錢包。","Подключите и подтвердите кошелёк снова.","ウォレットを再接続して認証してください。","Reconnectez et vérifiez votre portefeuille.","Vuelve a conectar y verificar tu cartera.","أعد ربط محفظتك والتحقق منها."],
 verified:["Wallet verified","钱包验证成功","錢包驗證成功","Кошелёк подтверждён","ウォレット認証済み","Portefeuille vérifié","Cartera verificada","تم التحقق من المحفظة"],
 changed:["Wallet or network changed. Please reconnect.","钱包或网络已变更，请重新连接。","錢包或網路已變更，請重新連接。","Кошелёк или сеть изменились. Подключитесь снова.","ウォレットまたはネットワークが変更されました。再接続してください。","Le portefeuille ou le réseau a changé. Reconnectez-vous.","La cartera o la red ha cambiado. Vuelve a conectarte.","تغيرت المحفظة أو الشبكة. أعد الاتصال."],
 unsupported:["This wallet does not support TON Proof. Try another wallet.","当前钱包不支持 TON Proof，请尝试其他钱包。","目前錢包不支援 TON Proof，請嘗試其他錢包。","Кошелёк не поддерживает TON Proof. Попробуйте другой.","このウォレットは TON Proof に対応していません。別のウォレットをお試しください。","Ce portefeuille ne prend pas en charge TON Proof. Essayez-en un autre.","Esta cartera no admite TON Proof. Prueba otra.","هذه المحفظة لا تدعم TON Proof. جرّب محفظة أخرى."],
 network:["Switch to TON mainnet and reconnect.","请切换至 TON 主网并重新连接。","請切換至 TON 主網並重新連接。","Переключитесь на основную сеть TON и подключитесь снова.","TON メインネットに切り替えて再接続してください。","Passez au réseau principal TON et reconnectez-vous.","Cambia a la red principal de TON y vuelve a conectarte.","انتقل إلى شبكة TON الرئيسية وأعد الاتصال."],
 timeout:["Wallet verification timed out. Please reconnect.","钱包验证超时，请重新连接。","錢包驗證逾時，請重新連接。","Время проверки кошелька истекло. Подключитесь снова.","ウォレット認証がタイムアウトしました。再接続してください。","Délai de vérification dépassé. Reconnectez-vous.","La verificación de la cartera agotó el tiempo. Vuelve a conectarte.","انتهت مهلة التحقق من المحفظة. أعد الاتصال."],
 failed:["Wallet verification failed. Please reconnect.","钱包验证失败，请重新连接。","錢包驗證失敗，請重新連接。","Проверка кошелька не удалась. Подключитесь снова.","ウォレット認証に失敗しました。再接続してください。","Échec de la vérification du portefeuille. Reconnectez-vous.","No se pudo verificar la cartera. Vuelve a conectarte.","تعذر التحقق من المحفظة. أعد الاتصال."],
} satisfies Record<string,Labels>;
export type WalletFeedbackCode=keyof typeof wallet;
export function walletFeedback(code:WalletFeedbackCode,language:Language,version?:string){
 const text=labels(wallet[code],language);
 return code==="verified"&&version?text+" · "+version:text;
}
// Localize at render time. Server/SDK diagnostics never become public copy.
const ads={
 request:["Request not confirmed. Refresh and check the current status before retrying.","请求未确认，请先刷新核对状态，再重试。","請求未確認，請先重新整理核對狀態，再重試。","Запрос не подтверждён. Обновите страницу и проверьте статус.","リクエストは未確認です。更新して状態を確認してから再試行してください。","Demande non confirmée. Actualisez et vérifiez son état avant de réessayer.","Solicitud sin confirmar. Actualiza y comprueba el estado antes de reintentar.","لم يتم تأكيد الطلب. حدّث الصفحة وتحقق من الحالة قبل إعادة المحاولة."],
 unavailable:["Ads is temporarily unavailable. Verify your wallet and refresh.","广告服务暂不可用，请验证钱包并刷新。","廣告服務暫不可用，請驗證錢包並重新整理。","Реклама временно недоступна. Подтвердите кошелёк и обновите страницу.","広告サービスは一時的に利用できません。ウォレットを認証して更新してください。","Le service publicitaire est temporairement indisponible. Vérifiez votre portefeuille et actualisez.","El servicio de anuncios no está disponible temporalmente. Verifica tu cartera y actualiza.","خدمة الإعلانات غير متاحة مؤقتًا. تحقق من محفظتك وحدّث الصفحة."],
 amount:["Enter a valid TON amount.","请输入有效的 TON 金额。","請輸入有效的 TON 金額。","Введите допустимую сумму TON.","有効な TON 金額を入力してください。","Saisissez un montant TON valide.","Introduce un importe TON válido.","أدخل مبلغ TON صالحًا."],
 budget:["Total budget cannot be below the daily budget or amount spent.","总预算不能低于每日预算或已消费金额。","總預算不能低於每日預算或已消費金額。","Общий бюджет не может быть меньше дневного бюджета или расходов.","総予算は日予算または消費額を下回れません。","Le budget total ne peut être inférieur au budget quotidien ou aux dépenses.","El presupuesto total no puede ser inferior al diario ni al importe gastado.","لا يمكن أن تقل الميزانية الإجمالية عن اليومية أو المبلغ المنفق."],
 preview:["Media preview unavailable. Retry or select another asset.","素材预览暂不可用，请重试或选择其他素材。","素材預覽暫不可用，請重試或選擇其他素材。","Предпросмотр недоступен. Повторите попытку или выберите другой файл.","メディアのプレビューを表示できません。再試行するか別の素材を選択してください。","Aperçu indisponible. Réessayez ou choisissez un autre média.","Vista previa no disponible. Reintenta o elige otro recurso.","معاينة الوسائط غير متاحة. أعد المحاولة أو اختر ملفًا آخر."],
 media:["Media is not approved or available. Select an approved asset.","素材尚未获批或不可用，请选择已审核素材。","素材尚未獲批或不可用，請選擇已審核素材。","Материал не одобрен или недоступен. Выберите одобренный файл.","素材が未承認または利用できません。承認済みの素材を選択してください。","Média non approuvé ou indisponible. Choisissez un média approuvé.","Recurso no aprobado o no disponible. Elige uno aprobado.","الوسائط غير معتمدة أو غير متاحة. اختر وسائط معتمدة."],
 link:["The promotion link did not pass the safety check.","推广链接未通过安全核查。","推廣連結未通過安全核查。","Рекламная ссылка не прошла проверку безопасности.","宣伝リンクは安全性チェックに合格しませんでした。","Le lien promotionnel n’a pas passé le contrôle de sécurité.","El enlace promocional no superó la revisión de seguridad.","لم يجتز رابط الترويج فحص الأمان."],
 prepare:["Unable to prepare the deposit order. Check the amount and refresh before continuing.","无法准备充值订单，请核对金额并刷新后再继续。","無法準備充值訂單，請核對金額並重新整理後再繼續。","Не удалось подготовить пополнение. Проверьте сумму и обновите страницу.","入金注文を準備できません。金額を確認して更新してください。","Impossible de préparer le dépôt. Vérifiez le montant et actualisez.","No se pudo preparar el depósito. Comprueba el importe y actualiza.","تعذر إعداد طلب الإيداع. تحقق من المبلغ وحدّث الصفحة."],
 payment:["Payment status is unconfirmed. Check the original order and wallet history. Do not pay again.","付款状态尚未确认，请核对原订单和钱包记录，勿重复付款。","付款狀態尚未確認，請核對原訂單及錢包紀錄，勿重複付款。","Статус оплаты не подтверждён. Проверьте исходный заказ и историю кошелька. Не платите повторно.","支払い状態は未確認です。元の注文とウォレット履歴を確認し、再度支払わないでください。","Paiement non confirmé. Vérifiez la commande initiale et l’historique du portefeuille. Ne payez pas à nouveau.","Pago sin confirmar. Comprueba el pedido original y el historial de la cartera. No vuelvas a pagar.","حالة الدفع غير مؤكدة. تحقق من الطلب الأصلي وسجل المحفظة. لا تدفع مجددًا."],
 transfer:["Transfer status is unconfirmed. Check the same request before retrying.","余额转移状态尚未确认，请先核对同一请求再操作。","餘額轉移狀態尚未確認，請先核對同一請求再操作。","Перевод не подтверждён. Проверьте тот же запрос перед повтором.","振替状態は未確認です。再試行前に同じリクエストを確認してください。","Transfert non confirmé. Vérifiez la même demande avant de réessayer.","Transferencia sin confirmar. Comprueba la misma solicitud antes de reintentar.","التحويل غير مؤكد. تحقق من الطلب نفسه قبل إعادة المحاولة."],
} satisfies Record<string,Labels>;
export function adsErrorFeedback(message:string,language:Language,context:"request"|"preview"|"prepare"|"payment"|"transfer"="request"){
 if(!message)return "";
 if(context==="payment"||context==="transfer")return labels(ads[context],language);
 if(context==="preview")return labels(ads.preview,language);
 if(context==="prepare")return labels(ads.prepare,language);
 if(/Fresh TON Proof required|钱包验证已过期|錢包驗證已過期/i.test(message))return walletFeedback("required",language);
 if(/Invalid TON amount/i.test(message))return labels(ads.amount,language);
 if(/Invalid total budget|总预算不能低于|總預算不能低於/i.test(message))return labels(ads.budget,language);
 if(/Ads unavailable or request rejected/i.test(message))return labels(ads.unavailable,language);
 if(/Web Risk|Official link review not cleared/i.test(message))return labels(ads.link,language);
 if(/素材上传尚未开放|素材未登记|素材尚未通过|Image upload not released|Official media not enrolled|Media safety review not cleared/i.test(message))return labels(ads.media,language);
 return labels(ads.request,language);
}

export function mayResetRestoredWallet(input:{admin:boolean;requestCurrent:boolean;scanPending:boolean;restoredAddress?:string;restoredNetwork?:string;currentAddress?:string;currentNetwork?:string}){
 return !input.admin&&input.requestCurrent&&!input.scanPending&&!!input.restoredAddress&&input.currentAddress===input.restoredAddress&&input.currentNetwork===input.restoredNetwork;
}
