// Original, local vector artwork. One palette and illustration per collectible.
export const colors=[
  ["#211453","#7544e0","#d9aaff"],["#082562","#137cff","#6df6ff"],
  ["#043c4a","#00a39a","#89ffcf"],["#6c2718","#f28722","#ffeb8f"],
  ["#631846","#eb4188","#ffc5db"],["#331d72","#6a65ee","#a5d9ff"]
]
export type Art={icon:string;tone:number}
export function Icon({name,size=20}:{name:string;size?:number}){
  const paths:Record<string,string>={
    home:"M3 10 12 3 21 10V21H15V14H9V21H3Z",
    catalog:"M3 3H10V10H3Z M14 3H21V10H14Z M3 14H10V21H3Z M14 14H21V21H14Z",
    orders:"M5 3H19V22L15.5 20 12 22 8.5 20 5 22Z M9 9H15 M9 13H14",
    heart:"M12 21 4 13C-2 6 7 0 12 6 17 0 26 6 20 13Z",
    search:"M17.5 10.5A7 7 0 1 1 3.5 10.5A7 7 0 1 1 17.5 10.5M16 16L21 21",
    back:"M14 5 7 12 14 19",next:"M10 5 17 12 10 19",arrow:"M3 12H21 M14 5 21 12 14 19",
    close:"M5 5 19 19M5 19 19 5",sort:"M7 4V20L3 16M17 20V4L21 8",
    feedback:"M4 4H20V17H10L4 21Z M8 9H16M8 13H13",phone:"M7 2H17Q19 2 19 4V20Q19 22 17 22H7Q5 22 5 20V4Q5 2 7 2M11 18H13",
    screen:"M3 4H21V17H3Z M12 17V21M8 21H16",star:"M12 1Q13 11 22 12Q13 13 12 23Q11 13 2 12Q11 11 12 1Z",
    lock:"M5 10H19V21H5Z M8 10V7A4 4 0 0 1 16 7V10M12 14V17",
    check:"M4 12 9 17 20 6",down:"M6 9 12 15 18 9",circle:"M20 12A8 8 0 1 1 4 12A8 8 0 1 1 20 12M12 11V16M12 8V8.1"
  }
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]}/></svg>
}
function gem(ice:string,mid:string,deep:string){
  const facets=[
    ["28,91 68,42 91,91",ice],["68,42 120,42 91,91",mid],["120,42 91,91 149,91","#fff"],
    ["120,42 172,42 149,91",ice],["172,42 212,91 149,91",mid],
    ["28,91 91,91 120,201",mid],["91,91 149,91 120,201",ice],["149,91 212,91 120,201",deep],
    ["28,91 61,91 120,201",deep],["120,201 180,91 212,91",mid],
    ["91,91 120,136 149,91",mid],["28,91 68,42 61,91","#fff"],
    ["61,91 68,42 91,91",mid],["91,91 120,42 120,91",ice],["172,42 180,91 212,91",ice]
  ]
  return <g transform="rotate(9 120 120)">{facets.map(([points,fill],i)=>
    <polygon key={points} points={points} fill={fill} fillOpacity={i>7?.66:1} stroke="#fff" strokeOpacity=".38" strokeWidth=".7"/>)}
    <path d="M28 91H212M68 42H172" stroke="white" strokeWidth="2"/>
    <path d="M60 90 120 199 180 90 120 136Z" fill="white" opacity=".17"/></g>
}
export function Artwork({art,uid}:{art:Art;uid:string}){
  const [deep,mid,ice]=colors[art.tone]
  const id=(s:string)=>"url(#"+uid+s+")"
  const glass=id("g"),metal=id("m"),gold=id("a")
  const star=(x:number,y:number,r:number)=><path transform={'translate('+x+' '+y+') scale('+r+')'}
    d="M0-12Q1-1 10 0Q1 1 0 12Q-1 1-10 0Q-1-1 0-12" fill="white"/>
  const shape=()=>{
    switch(art.icon){
      case "diamond":return gem(ice,mid,deep)
      case "at":return <g transform="rotate(-14 120 120)">
        {Array.from({length:10},(_,i)=><text key={i} x="120" y={190-i} textAnchor="middle" fontFamily="Arial,sans-serif" fontSize="185" fontWeight="900"
          fill={i===9?metal:deep} stroke={i===9?"white":mid} strokeWidth={i===9?.9:2}>@</text>)}</g>
      case "crown":return <g transform="rotate(-10 120 120)">
        <path d="M32 72 76 108 120 39 164 108 208 72 181 174Q120 205 59 174Z" fill={gold} stroke="#fff2aa" strokeWidth="3"/>
        <path d="M46 93 92 140 65 166ZM194 93 148 140 175 166Z" fill="#a94a15"/>
        <path d="M120 46 88 139 120 163 152 139Z" fill={metal} stroke="#fff2bc" strokeWidth="4"/>
        <path d="M120 52V156L148 139Z" fill={mid}/><path d="M120 70 106 127 120 144 134 127Z" fill={glass}/>
        <path d="M57 160Q120 184 183 160L178 184Q120 208 62 184Z" fill={gold} stroke="#fff3af" strokeWidth="2"/>
        {[[32,72],[120,39],[208,72],[80,142],[160,142]].map(([x,y],i)=><circle key={x} cx={x} cy={y} r={i<3?11:8} fill={i<3?gold:glass} stroke="#fff8ce" strokeWidth="2"/>)}</g>
      case "sim":return <g transform="rotate(-16 120 120)">
        <path d="M66 39Q66 28 79 28H143L180 66V197Q180 210 167 210H79Q66 210 66 197Z" fill={deep} stroke={ice} strokeWidth="3"/>
        <path d="M60 39Q60 25 74 25H141L174 60V190Q174 202 162 202H74Q60 202 60 190Z" fill={metal} stroke="white" strokeWidth="2"/>
        <rect x="83" y="56" width="64" height="55" rx="12" fill={gold} stroke="#d08c38"/>
        <path d="M83 74H103V56M83 93H103V111M147 74H127V56M147 93H127V111M103 74H127V93H103Z" fill="none" stroke="#97661a" strokeWidth="2"/>
        <text x="117" y="160" textAnchor="middle" fontSize="34" fontWeight="900" fill={deep}>+888</text>
        <path stroke={deep} strokeWidth="3" d="M85 176H147" strokeDasharray="2 4"/></g>
      case "plane":return <g transform="rotate(-8 120 120)" strokeLinejoin="round">
        <path d="M22 106 211 39 167 204 110 157 78 179 77 128Z" fill={glass} stroke={ice} strokeWidth="4"/>
        <path d="M22 106 211 39 76 129Z" fill="white"/>
        <path d="M76 129 211 39 99 142 78 179Z" fill={mid}/>
        <path d="M99 142 211 39 167 200Z" fill={metal}/></g>
      case "heart":return <g transform="rotate(-12 120 120)">
        <path d="M120 202C97 180 29 137 29 87C29 28 98 22 120 66C143 22 211 28 211 87C211 137 143 180 120 202" fill={glass} stroke={ice} strokeWidth="3"/>
        <path d="M54 85Q60 50 91 64" fill="none" stroke="white" opacity=".8" strokeWidth="10" strokeLinecap="round"/></g>
      case "bot":return <g transform="rotate(8 120 120)">
        <path d="M120 72V35" stroke={ice} strokeWidth="9"/><circle cx="120" cy="36" r="14" fill={glass}/>
        <rect x="38" y="64" width="164" height="133" rx="46" fill={metal} stroke="white" strokeWidth="2"/>
        <rect x="52" y="88" width="136" height="80" rx="33" fill={deep}/>
        <path d="M84 115V131M156 115V131M111 140Q120 150 129 140" stroke={ice} strokeWidth="9" strokeLinecap="round" fill="none"/></g>
      default:return <g transform="rotate(-23 120 120)">
        <circle cx="120" cy="120" r="75" fill={glass}/>
        <path d="M54 99Q120 72 186 99M60 155Q120 133 180 155" fill="none" stroke={ice} strokeWidth="10" opacity=".4"/>
        <path d="M50 101C-65 150 309 152 190 102" fill="none" stroke={gold} strokeWidth="14" strokeLinecap="round"/></g>
    }
  }
  return <svg viewBox="0 0 240 240" className="object" aria-hidden="true">
    <defs><radialGradient id={uid+"g"} cx=".3" cy=".23" r=".85">
      <stop stopColor="#fff"/><stop offset=".25" stopColor={ice}/><stop offset=".6" stopColor={mid}/><stop offset=".91" stopColor={deep}/><stop offset="1" stopColor={ice}/>
    </radialGradient>
    {[[ice,"white",ice,mid,ice],["#fffda8","#ffac27","#fff5a4","#fb9019","#fff3ab"]].map((stops,i)=>
      <linearGradient key={i} id={uid+(i?"a":"m")} x1="0" y1="0" x2=".9" y2="1">{stops.map((c,j)=><stop key={j} offset={j/4} stopColor={c}/>)}</linearGradient>)}</defs>
    {shape()}{star(53,55,1.1)}{star(187,157,1.4)}{star(44,173,.6)}{star(207,93,.6)}
  </svg>
}
