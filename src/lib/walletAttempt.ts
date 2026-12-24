import { UserRejectsError, isWalletConnectInitialized } from "@tonconnect/sdk"
import type { Language } from "./language-context"

export type BridgeIssue = "declined" | "interrupted" | "timeout" | "network"
export function bridgeIssue(error: unknown): BridgeIssue {
  // Only an explicit TON Connect rejection is terminal. A disappearing window
  // or an arbitrary message containing "cancel" is not a rejection.
  if (error instanceof Error) {
    // SDK 5.1.2 can synthesize 300 from legacy bridge exceptions. Its
    // optional WalletConnect adapter can infer 300 from text and reports
    // the same provider type as an injected wallet. Fail closed if enabled.
    if (error instanceof UserRejectsError && error.walletError?.code === 300 &&
        !error.walletError.normalized && !isWalletConnectInitialized()) return "declined"
    if (error.name === "TimeoutError") return "timeout"
    if (error.name === "NetworkError" || error instanceof TypeError) return "network"
  }
  return "interrupted"
}

export async function walletReply<T>(request: () => Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const reply = await Promise.race([request(),new Promise<never>((_,reject)=>{
      timer=setTimeout(()=>reject(new DOMException("Wallet timeout","TimeoutError")),90000)
    })])
    const boc = (reply as {boc?:unknown}|null)?.boc
    if (typeof boc !== "string" || !boc.trim()) throw new Error("Missing wallet reply")
    return reply
  } finally { clearTimeout(timer) }
}

// Short, non-queued origin-wide critical section. Recheck storage inside
// the lock. Never let a queued click open a wallet on another screen.
export async function exclusiveAttempt(key:string, run:()=>void, updateOnly=false) {
  if (!navigator.locks) throw new Error("Wallet request lock unavailable")
  await navigator.locks.request(key, {ifAvailable:!updateOnly}, lock=>{
    if (!lock) throw new Error("Another wallet request is active")
    run()
  })
}

// Timing of a new request is fixed before the wallet opens. Reject stale
// preflights and skewed device clocks. A timestamp is never a payment proof.
export function freshStart(value:unknown):value is number {
  return typeof value==="number" && Number.isSafeInteger(value) && value>0 && Math.abs(Date.now()-value)<=30000
}

const labels = {
  conflict:["商品、订单或钱包信息不一致，请刷新后核对。","商品、訂單或錢包資訊不一致，請重新整理後核對。","Listing, order or wallet mismatch. Refresh to check.","Проверьте товар, заказ и кошелёк после обновления.","商品・注文・ウォレットの情報を再読み込みして確認してください。","Actualisez et vérifiez l’article, la commande et le portefeuille.","Actualiza y revisa el artículo, el pedido y la cartera.","حدّث الصفحة وتحقق من السلعة والطلب والمحفظة."],
  clock:["无法核实请求时间，请校准设备时间后重试。","無法核實請求時間，請校準裝置時間後重試。","Request time unverified. Check your device clock and try again.","Проверьте время устройства и повторите попытку.","端末の時刻を確認して再試行してください。","Vérifiez l’heure de votre appareil et réessayez.","Comprueba la hora del dispositivo e inténtalo de nuevo.","تحقق من وقت الجهاز وأعد المحاولة."],
  cancelled:["已取消上架","已取消上架","Listing cancelled","Размещение отменено","出品をキャンセルしました","Mise en vente annulée","Publicación cancelada","أُلغي العرض"],
  kept:["已取消下架，商品仍在出售。","已取消下架，商品仍在出售。","Delisting cancelled. The item is still for sale.","Снятие отменено. Товар ещё в продаже.","取り下げをキャンセルしました。販売中です。","Retrait annulé. L’article est toujours en vente.","Retirada cancelada. El artículo sigue en venta.","أُلغي سحب العرض. لا يزال العنصر معروضًا."],
  declined:["已取消下架","已取消下架","Delisting cancelled","Снятие отменено","取り下げをキャンセルしました","Retrait annulé","Retirada cancelada","أُلغي سحب العرض"],
  interrupted:["钱包确认中断，正在核对交易。","錢包確認中斷，正在核對交易。","Wallet interrupted. Checking the transaction.","Связь с кошельком прервана. Проверяем операцию.","ウォレットの応答が途絶えました。取引を確認中です。","Confirmation interrompue. Vérification en cours.","Confirmación interrumpida. Verificando la operación.","انقطع تأكيد المحفظة. نتحقق من المعاملة."],
  timeout:["钱包回复超时，结果待核实。","錢包回覆逾時，結果待核實。","Wallet timed out. Result unknown.","Кошелёк не ответил вовремя. Результат неизвестен.","応答がタイムアウトしました。結果は未確認です。","Délai du portefeuille dépassé. Résultat inconnu.","El tiempo de espera terminó. Resultado desconocido.","انتهت مهلة المحفظة. النتيجة غير مؤكدة."],
  network:["网络异常，暂时无法确认交易。","網路異常，暫時無法確認交易。","Network error. Transaction unverified.","Ошибка сети. Операция не подтверждена.","通信エラー。取引は未確認です。","Erreur réseau. Transaction non vérifiée.","Error de red. Transacción sin verificar.","خطأ في الشبكة. تعذر التحقق من المعاملة."],
  unknown:["结果待核实，请勿重复提交。","結果待核實，請勿重複提交。","Result unknown. Do not resubmit.","Результат неизвестен. Не повторяйте запрос.","結果は未確認です。再送しないでください。","Résultat inconnu. Ne renvoyez pas la demande.","Resultado sin verificar. No repitas la solicitud.","النتيجة غير مؤكدة. لا تُعد الإرسال."],
  checking:["正在确认链上交易","正在確認鏈上交易","Checking the transaction on chain","Проверяем операцию в сети","チェーン上で取引を確認中","Vérification sur la blockchain","Verificando en la cadena","جارٍ التحقق من المعاملة على الشبكة"],
  expired:["交易请求已安全失效，可以重新操作。","交易請求已安全失效，可以重新操作。","Request expired safely. You can try again.","Запрос истёк. Можно повторить.","リクエストは失効しました。再試行できます。","Demande expirée. Vous pouvez réessayer.","La solicitud caducó. Puedes volver a intentarlo.","انتهت صلاحية الطلب بأمان. يمكنك المحاولة مجددًا."],
  partial:["上架已登记，待完成 NFT 托管。","上架已登記，待完成 NFT 託管。","Listing registered. NFT transfer pending.","Регистрация завершена. Требуется передача NFT.","登録済みです。NFT の移転が必要です。","Annonce enregistrée. Transfert du NFT en attente.","Registro completado. Falta transferir el NFT.","سُجل العرض. يلزم نقل NFT."],
  stopped:["已取消 NFT 转移，原登记已保留。","已取消 NFT 轉移，原登記已保留。","NFT transfer cancelled. Registration kept.","Передача NFT отменена. Регистрация сохранена.","NFT 移転をキャンセルしました。登録は保持されます。","Transfert du NFT annulé. Enregistrement conservé.","Transferencia del NFT cancelada. Se conserva el registro.","أُلغي نقل NFT. تم الاحتفاظ بالتسجيل."],
  resume:["继续原上架，确认 NFT 托管","繼續原上架，確認 NFT 託管","Resume and confirm NFT transfer","Продолжить и подтвердить передачу NFT","再開して NFT 移転を確認","Reprendre et confirmer le transfert NFT","Continuar y confirmar la transferencia NFT","متابعة وتأكيد نقل NFT"],
  ready:["NFT 已托管，待同步商品。","NFT 已託管，待同步商品。","NFT in escrow. Listing sync required.","NFT на хранении. Нужна синхронизация.","NFT 預託済み。同期が必要です。","NFT déposé. Synchronisation requise.","NFT en custodia. Falta sincronizar.","تم إيداع NFT. يلزم مزامنة العرض."],
  returned:["NFT 已退回，待同步商品。","NFT 已退回，待同步商品。","NFT returned. Listing sync required.","NFT возвращён. Нужна синхронизация.","NFT は返却済みです。同期が必要です。","NFT rendu. Synchronisation requise.","NFT devuelto. Falta sincronizar.","تمت إعادة NFT. يلزم مزامنة العرض."],
  sync:["同步商品状态","同步商品狀態","Sync listing","Синхронизировать","出品状態を同期","Synchroniser l’annonce","Sincronizar anuncio","مزامنة العرض"],
  query:["查询状态","查詢狀態","Check status","Проверить статус","状態を確認","Vérifier le statut","Consultar estado","التحقق من الحالة"],
  review:["核对交易状态","核對交易狀態","Check transaction status","Проверка операции","取引状況を確認","Vérification de la transaction","Consultar la operación","التحقق من المعاملة"],
  waiting:["等待钱包确认","等待錢包確認","Waiting for wallet","Ожидаем кошелёк","ウォレット確認待ち","En attente du portefeuille","Esperando la cartera","بانتظار المحفظة"],
  blocked:["上次请求尚未核实，商品可能仍在出售。","上次請求尚未核實，商品可能仍在出售。","Previous request unverified. Item may still be for sale.","Запрос не подтверждён. Товар может быть в продаже.","未確認です。販売中の可能性があります。","Demande non vérifiée. L’article peut rester en vente.","Solicitud sin verificar. El artículo podría seguir a la venta.","الطلب غير مؤكد. قد يستمر العرض."],
  manual:["未能排除旧交易，请核对钱包记录或联系客服。","未能排除舊交易，請核對錢包記錄或聯絡客服。","Earlier transaction unresolved. Check wallet history or contact support.","Проверьте историю кошелька или обратитесь в поддержку.","履歴を確認するか、サポートにお問い合わせください。","Consultez l’historique du portefeuille ou contactez le support.","Revisa el historial de la cartera o contacta con soporte.","راجع سجل المحفظة أو تواصل مع الدعم."],
  done:["完成","完成","Done","Готово","完了","Terminé","Listo","تم"]
} as const satisfies Record<string,readonly [string,string,string,string,string,string,string,string]>
export type Feedback = keyof typeof labels
const index:Record<Language,number>={zh:0,"zh-TW":1,en:2,ru:3,ja:4,fr:5,es:6,ar:7}
export function walletText(language:Language,key:Feedback):string {
  return labels[key][index[language] ?? 2]
}
