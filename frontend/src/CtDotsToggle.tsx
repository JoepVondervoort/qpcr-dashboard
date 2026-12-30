import {CT_DOTS,type CtDots} from './ctDots'

/** What the dots of every Ct figure show; the figures say in words what the chosen dot is. */
export function CtDotsToggle({value,onChange}:{value:CtDots;onChange:(value:CtDots)=>void}) {
 return <div className="ct-dots-choice"><span aria-hidden="true">Dots show</span><div className="segmented" role="group" aria-label="What the dots of Ct figures show">
  {(Object.keys(CT_DOTS) as CtDots[]).map(choice=><button key={choice} type="button" title={CT_DOTS[choice].title} aria-pressed={value===choice} onClick={()=>onChange(choice)}>{CT_DOTS[choice].label}</button>)}
 </div></div>
}
