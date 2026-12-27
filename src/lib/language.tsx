import { useCallback, useEffect, useMemo, useState } from "react"
import type { ReactNode } from "react"
import { resolveMarketLanguage } from "./market-language"
import { LanguageContext } from "./language-context"
import type { Language } from "./language-context"
import pack from "./public-language-pack.json"
import extra from "./public-ui-copy.json"
import {supabase} from "./supabase"
import { retainUnchangedLanguagePack } from "./language-pack-stability"
const publicPack:Record<string,Record<Language,string>>=pack
const uiCopy:Record<string,Record<Language,string>>=extra
const keyByEnglish=new Map(Object.entries(publicPack).map(([key,values])=>[values.en,key]))
const protectedWords=["Telegram","Premium","TON Proof","TON","GRAM","USDT","USDC","Freegment","NFT"]
function validLabel(en:string,v:unknown):v is string{return typeof v==="string"&&v.trim().length>0&&v.length<=400&&!/[\x00-\x1f\x7f<>@0-9{}\u202a-\u202e\u2066-\u2069]/.test(v)&&!/(https?:\/\/|www\.)/i.test(v)&&protectedWords.every(w=>en.split(w).length===v.split(w).length)}

export type { Language } from "./language-context"

const TRANSLATIONS: Partial<Record<Language, Record<string, string>>> = {
  "zh-TW": {
    "Default sorting": "預設排序",
    "Price: Low to High": "價格由低至高",
    "Price: High to Low": "價格由高至低",
    "Newest First": "最新上架",
    "Home": "首頁",
    "All Products": "所有商品",
    "View All Products": "瀏覽所有商品",
    "Publish Product": "刊登商品",
    "Connect wallet": "連接錢包",
    "Connect TON Wallet": "連接 TON 錢包",
    "Payment Method": "付款方式",
    "Wallet verified": "錢包已驗證",
    "Verification required": "需要驗證",
    "Not connected": "尚未連接",
    "Preparing...": "準備中……",
    "Verifying...": "驗證中……",
    "Connect your wallet and verify ownership with TON Proof.": "連接錢包並透過 TON Proof 驗證錢包所有權。",
    "Verified wallet version: ": "已驗證錢包版本：",
    "Telegram Premium": "Telegram 高級版",
    "View Details": "查看詳情",
    "Listed Products": "在售商品",
    "Loading products…": "正在載入商品……",
    "No products listed yet. Please check back later.": "目前沒有在售商品，請稍後再查看。",
    "Retry": "重試",
    "Loading…": "載入中……",
    "Failed to load products. Please try again.": "讀取商品失敗，請稍後重試。",
    "Marketplace preview: search and filtering are available. Wallet payments are not enabled yet.": "商城預覽：目前支援搜尋與篩選，錢包付款尚未啟用。",
    "TON Digital Asset Marketplace · Phase 2": "TON 數位資產交易市場 · 第二階段",
    "Explore Usernames, Numbers, Gifts and Telegram Premium": "探索收藏用戶名、匿名號碼、收藏禮物與 Telegram 高級版",
    "Browse listed products from the database. Wallet payments will be added in a later phase.": "瀏覽資料庫中的在售商品。錢包付款將於後續階段開放。",
    "Usernames": "收藏用戶名",
    "Numbers": "匿名號碼",
    "Gifts": "收藏禮物",
  },
  ja: {
    "Home": "ホーム", "All Products": "すべての商品", "View All Products": "すべての商品を見る",
    "Publish Product": "商品を出品", "Connect wallet": "ウォレットを接続", "Connect TON Wallet": "TONウォレットを接続",
    "Payment Method": "支払い方法", "Wallet verified": "ウォレット確認済み", "Verification required": "認証が必要です",
    "Not connected": "未接続", "Preparing...": "準備中...", "Verifying...": "確認中...",
    "Telegram Premium": "Telegram Premium", "View Details": "詳細を見る", "Listed Products": "出品中の商品",
    "Loading products…": "商品を読み込み中…", "Retry": "再試行", "Loading…": "読み込み中…",
    "Usernames": "ユーザー名", "Numbers": "番号", "Gifts": "ギフト", "Sell": "販売",
    "My Assets": "マイアセット", "My Profile": "マイプロフィール", "My Bids": "入札履歴",
    "My Numbers": "マイナンバー", "Active Sessions": "アクティブセッション", "Log out": "ログアウト",
    "Select language": "言語を選択", "Back to marketplace": "マーケットプレイスに戻る",
  },
  fr: {
    "Home": "Accueil", "All Products": "Tous les produits", "View All Products": "Voir tous les produits",
    "Publish Product": "Publier un produit", "Connect wallet": "Connecter le portefeuille", "Connect TON Wallet": "Connecter le portefeuille TON",
    "Payment Method": "Mode de paiement", "Wallet verified": "Portefeuille vérifié", "Verification required": "Vérification requise",
    "Not connected": "Non connecté", "Preparing...": "Préparation...", "Verifying...": "Vérification...",
    "Telegram Premium": "Telegram Premium", "View Details": "Voir les détails", "Listed Products": "Produits en vente",
    "Loading products…": "Chargement des produits…", "Retry": "Réessayer", "Loading…": "Chargement…",
    "Usernames": "Noms d’utilisateur", "Numbers": "Numéros", "Gifts": "Cadeaux", "Sell": "Vendre",
    "My Assets": "Mes actifs", "My Profile": "Mon profil", "My Bids": "Mes offres",
    "My Numbers": "Mes numéros", "Active Sessions": "Sessions actives", "Log out": "Déconnexion",
    "Select language": "Choisir la langue", "Back to marketplace": "Retour à la marketplace",
  },
  es: {
    "Home": "Inicio", "All Products": "Todos los productos", "View All Products": "Ver todos los productos",
    "Publish Product": "Publicar producto", "Connect wallet": "Conectar cartera", "Connect TON Wallet": "Conectar cartera TON",
    "Payment Method": "Método de pago", "Wallet verified": "Cartera verificada", "Verification required": "Verificación necesaria",
    "Not connected": "No conectada", "Preparing...": "Preparando...", "Verifying...": "Verificando...",
    "Telegram Premium": "Telegram Premium", "View Details": "Ver detalles", "Listed Products": "Productos publicados",
    "Loading products…": "Cargando productos…", "Retry": "Reintentar", "Loading…": "Cargando…",
    "Usernames": "Nombres de usuario", "Numbers": "Números", "Gifts": "Regalos", "Sell": "Vender",
    "My Assets": "Mis activos", "My Profile": "Mi perfil", "My Bids": "Mis ofertas",
    "My Numbers": "Mis números", "Active Sessions": "Sesiones activas", "Log out": "Cerrar sesión",
    "Select language": "Seleccionar idioma", "Back to marketplace": "Volver al mercado",
  },
  ru: {
    "Default sorting": "Сортировка по умолчанию",
    "Price: Low to High": "Цена: по возрастанию",
    "Price: High to Low": "Цена: по убыванию",
    "Newest First": "Сначала новые",
    "Home": "Главная",
    "All Products": "Все товары",
    "View All Products": "Смотреть все товары",
    "Publish Product": "Разместить товар",
    "Connect wallet": "Подключить кошелёк",
    "Connect TON Wallet": "Подключить TON-кошелёк",
    "Payment Method": "Способ оплаты",
    "Wallet verified": "Кошелёк подтверждён",
    "Verification required": "Требуется проверка",
    "Not connected": "Не подключён",
    "Preparing...": "Подготовка...",
    "Verifying...": "Проверка...",
    "Connect your wallet and verify ownership with TON Proof.": "Подключите кошелёк и подтвердите владение с помощью TON Proof.",
    "Verified wallet version: ": "Подтверждённая версия кошелька: ",
    "Telegram Premium": "Telegram Premium",
    "View Details": "Подробнее",
    "Listed Products": "Товары в продаже",
    "Loading products…": "Загрузка товаров…",
    "No products listed yet. Please check back later.": "Пока нет товаров. Загляните позже.",
    "Retry": "Повторить",
    "Loading…": "Загрузка…",
    "Failed to load products. Please try again.": "Не удалось загрузить товары. Попробуйте ещё раз.",
    "Marketplace preview: search and filtering are available. Wallet payments are not enabled yet.": "Предварительная версия: доступны поиск и фильтры. Оплата кошельком пока отключена.",
    "TON Digital Asset Marketplace · Phase 2": "Торговая площадка цифровых активов TON · Этап 2",
    "Explore Usernames, Numbers, Gifts and Telegram Premium": "Ищите имена пользователей, номера, подарки и Telegram Premium",
    "Browse listed products from the database. Wallet payments will be added in a later phase.": "Просматривайте товары из базы данных. Оплата кошельком появится на следующем этапе.",
    "Usernames": "Имена пользователей",
    "Numbers": "Номера",
    "Gifts": "Подарки",
  },
  ar: {
    "Default sorting": "الفرز الافتراضي",
    "Price: Low to High": "السعر: من الأقل إلى الأعلى",
    "Price: High to Low": "السعر: من الأعلى إلى الأقل",
    "Newest First": "الأحدث أولاً",
    "Home": "الرئيسية",
    "All Products": "جميع المنتجات",
    "View All Products": "عرض جميع المنتجات",
    "Publish Product": "نشر منتج",
    "Connect wallet": "ربط المحفظة",
    "Connect TON Wallet": "ربط محفظة TON",
    "Payment Method": "طريقة الدفع",
    "Wallet verified": "تم التحقق من المحفظة",
    "Verification required": "التحقق مطلوب",
    "Not connected": "غير متصلة",
    "Preparing...": "جارٍ التحضير...",
    "Verifying...": "جارٍ التحقق...",
    "Connect your wallet and verify ownership with TON Proof.": "اربط محفظتك وأثبت ملكيتها باستخدام TON Proof.",
    "Verified wallet version: ": "إصدار المحفظة الذي تم التحقق منه: ",
    "Telegram Premium": "Telegram Premium",
    "View Details": "عرض التفاصيل",
    "Listed Products": "المنتجات المعروضة",
    "Loading products…": "جارٍ تحميل المنتجات...",
    "No products listed yet. Please check back later.": "لا توجد منتجات معروضة حاليًا. يرجى العودة لاحقًا.",
    "Retry": "إعادة المحاولة",
    "Loading…": "جارٍ التحميل...",
    "Failed to load products. Please try again.": "تعذر تحميل المنتجات. يرجى المحاولة مرة أخرى.",
    "Marketplace preview: search and filtering are available. Wallet payments are not enabled yet.": "نسخة معاينة السوق: البحث والتصفية متاحان. الدفع بالمحفظة غير مفعّل بعد.",
    "TON Digital Asset Marketplace · Phase 2": "سوق الأصول الرقمية TON · المرحلة الثانية",
    "Explore Usernames, Numbers, Gifts and Telegram Premium": "استكشف أسماء المستخدمين والأرقام والهدايا وTelegram Premium",
    "Browse listed products from the database. Wallet payments will be added in a later phase.": "تصفح المنتجات المعروضة في قاعدة البيانات. ستتوفر مدفوعات المحفظة في مرحلة لاحقة.",
    "Usernames": "أسماء المستخدمين",
    "Numbers": "الأرقام",
    "Gifts": "الهدايا",
  },
}

const browserPreference = {
  read: (): string | null => localStorage.getItem("ton-marketplace-language"),
  write: (language: Language) => localStorage.setItem("ton-marketplace-language", language),
}

export function LanguageProvider({ children, preference = browserPreference }: {
  children: ReactNode
  preference?: typeof browserPreference
}) {
  const [language, setLanguageState] = useState<Language>(() => {
    let saved: string | null = null
    try { saved = preference.read() } catch { /* Storage may be blocked. */ }
    const preferred = typeof navigator === "undefined" ? [] :
      [...(navigator.languages ?? []), navigator.language]
    return resolveMarketLanguage(saved, preferred)
  })

  const setLanguage = useCallback((next: Language) => {
    setLanguageState(next)
    // Only an explicit choice overrides browser preferences on later visits.
    try { preference.write(next) } catch { /* Keep the in-memory choice. */ }
  }, [preference])

  const [published,setPublished]=useState<{language:Language;entries:Record<string,string>}|null>(null)
  useEffect(()=>{
    let alive=true,loading=false
    async function refresh(){
      if(loading)return;loading=true
      try{
        const {data,error}=await supabase.rpc("v4_public_language_pack",{p_lang:language})
        if(!alive||error||!data||typeof data.entries!=="object"||!data.entries)return
        const entries:Record<string,string>={}
        for(const [key,values] of Object.entries(publicPack)){
          const value=data.entries[key];if(validLabel(values.en,value)&&(language!=="en"||value===values.en))entries[key]=value
        }
        if(Object.keys(entries).length===Object.keys(publicPack).length)setPublished(previous=>retainUnchangedLanguagePack(previous,{language,entries}))
      }catch{/* Static language pack remains available. */}finally{loading=false}
    }
    void refresh();const timer=window.setInterval(()=>{if(!document.hidden)void refresh()},60000)
    return()=>{alive=false;window.clearInterval(timer)}
  },[language])
  const t = useCallback((english: string, chinese: string) => {
    const key=keyByEnglish.get(english)
    if(key)return (published?.language===language?published.entries[key]:undefined)??publicPack[key][language]
    if(Object.prototype.hasOwnProperty.call(uiCopy,english))return uiCopy[english][language]
    if (language === "en") return english
    if (language === "zh") return chinese
    return TRANSLATIONS[language]?.[english] ?? english
  }, [language,published])

  const value=useMemo(()=>({language,setLanguage,t}),[language,setLanguage,t])

  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  )
}
