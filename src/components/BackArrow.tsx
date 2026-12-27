// Decorative only. The containing link/button owns the accessible label and action.
export function BackArrow({className=""}:{className?:string}){
  return <svg aria-hidden="true" className={"fg-back-arrow "+className} viewBox="0 0 24 24" width="1em" height="1em"
    fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M20 12H4m7-7-7 7 7 7"/>
  </svg>
}
