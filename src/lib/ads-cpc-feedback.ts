// Normalize a single optional TON suffix without accepting signs, exponents, or ambiguous separators.
export function cpcBudgetInput(raw:string):string{
 const value=raw.trim().replace(/\s*TON$/i,"").trim();
 if(!/^(?:0|[1-9]\d{0,6})(?:\.\d{1,9})?$/.test(value))throw Error("Invalid TON amount");
 return value;
}
type Authorization={id:string;enabled:boolean;guest:boolean;daily:string;total:string;desktop:string;mobile:string};
type Saved={id:string;cpc_enabled:boolean;anonymous_cpc_enabled?:boolean;daily_budget_nano:string;total_budget_nano:string;desktop_cap_nano:string;mobile_cap_nano:string};
export function cpcAuthorizationMatches(saved:Saved|undefined,expected:Authorization){
 return !!saved&&saved.id===expected.id&&saved.cpc_enabled===expected.enabled&&
 (saved.anonymous_cpc_enabled===true)===expected.guest&&(!expected.enabled||
 (saved.daily_budget_nano===expected.daily&&saved.total_budget_nano===expected.total&&saved.desktop_cap_nano===expected.desktop&&saved.mobile_cap_nano===expected.mobile));
}
