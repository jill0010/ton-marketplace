import defaults from "../../contracts/marketplace/scripts/freegment-customer-menu-defaults.json"

const actions=["lookup","market","subscriptions","invite","support","language"] as const
type Action=typeof actions[number]
const title:Record<Action,string>={lookup:"NFT 查询",market:"市场动态",subscriptions:"我的订阅",invite:"邀请推广",support:"客户服务",language:"语言设置"}
const marks:Record<Action,string>={lookup:"🔎",market:"📈",subscriptions:"🔔",invite:"🎁",support:"💬",language:"🌐"}
const isAction=(s:string):s is Action=>(actions as readonly string[]).includes(s)

export function CustomerBotMenuEditor({draft,onChange,language,editable}:{draft:Record<string,string>;onChange:(v:Record<string,string>)=>void;language:string;editable:boolean}){
  const base=defaults[language as keyof typeof defaults]??defaults.en
  const raw=(draft.menu_order??"").split(",")
  const order:Action[]=raw.length===6&&new Set(raw).size===6&&raw.every(isAction)?raw:[...actions]
  const key=(action:Action)=>"menu_"+action+"_"+language
  const value=(action:Action)=>draft[key(action)]??base[action]
  const update=(action:Action,text:string)=>{
    if(!editable)return
    const next={...draft}
    if(text==="")delete next[key(action)]
    else next[key(action)]=text
    onChange(next)
  }
  const move=(i:number,delta:number)=>{
    if(!editable)return
    const next=[...order],j=i+delta
    if(j<0||j>=next.length)return
    ;[next[i],next[j]]=[next[j],next[i]]
    onChange({...draft,menu_order:next.join(",")})
  }
  const reset=()=>{
    if(!editable)return
    const next={...draft}
    for(const action of actions)delete next[key(action)]
    delete next.menu_order
    onChange(next)
  }
  const nameValues=actions.map(value)
  const duplicate=new Set(nameValues.map(v=>v.toLowerCase())).size!==6
  const invalid=duplicate||actions.some(action=>{
    const v=value(action)
    return !v.trim()||v.trim()!==v||[...v].length>32||/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>@{}\/]|www\.|\.[a-z]{2,}/iu.test(v)||
      Object.entries(base).some(([k,t])=>k!==action&&t.toLowerCase()===v.toLowerCase())
  })
  return <div className="space-y-3 rounded-xl border border-white/10 p-3">
    <h3 className="font-semibold">客户 Bot 原生菜单</h3>
    <p className="text-xs text-zinc-400">当前语言 {language}。名称可按语言修改，顺序对八种语言统一生效。六项动作固定，自定义名称自动附带对应图标，旧菜单仍对应原动作。</p>
    {order.map((action,i)=><div key={action} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-end gap-2">
      <label className="min-w-0 text-xs text-zinc-400">{title[action]}
        <input className="mt-1 w-full rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-sm text-white" maxLength={32} value={value(action)} readOnly={!editable} onChange={e=>update(action,e.target.value)}/>
      </label>
      <button type="button" aria-label={title[action]+"上移"} disabled={!editable||i===0} className="rounded-md border border-white/10 px-3 py-2 disabled:opacity-30" onClick={()=>move(i,-1)}>↑</button>
      <button type="button" aria-label={title[action]+"下移"} disabled={!editable||i===order.length-1} className="rounded-md border border-white/10 px-3 py-2 disabled:opacity-30" onClick={()=>move(i,1)}>↓</button>
    </div>)}
    {invalid&&<p role="alert" className="text-xs text-amber-300">菜单名称重复或包含不允许的字符，发布前须修正。</p>}
    <p className="text-xs text-zinc-400">草稿预览</p>
    <div dir={language==="ar"?"rtl":"ltr"} className="grid grid-cols-2 gap-1.5 rounded-xl bg-[#212930] p-2 text-sm text-white">
      {order.map(action=><div key={action} className="rounded-md bg-[#354657] px-2 py-3 text-center break-words">{value(action)!==base[action]?marks[action]+" "+value(action):value(action)}</div>)}
    </div>
    {editable&&<button type="button" className="rounded-lg border border-white/10 px-3 py-2 text-xs text-zinc-300" onClick={reset}>恢复当前语言名称及默认顺序</button>}
    <p className="text-xs text-zinc-400">保留 Marketplace 等五个小程序入口及独立运行开关。保存草稿、根管理员发布或回滚仍使用下方原有操作。</p>
  </div>
}
