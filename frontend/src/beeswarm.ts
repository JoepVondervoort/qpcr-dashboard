/** Free space between two dots, in SVG units. */
const GAP=.8

/**
 * Horizontal offsets that keep dots from covering each other: each dot goes as close to the middle as it fits.
 * Too many dots for the room move closer together, so the swarm never leaves it.
 */
export function beeswarm(ys:number[],radius:number,room:number):number[] {
 const distance=radius*2+GAP,step=radius/2
 const order=ys.map((_,index)=>index).sort((a,b)=>ys[a]-ys[b]||a-b)
 const placed=order.reduce<{index:number;x:number;y:number}[]>((done,index)=>{
  const y=ys[index],near=done.filter(dot=>Math.abs(dot.y-y)<distance)
  const free=(x:number)=>near.every(dot=>(dot.x-x)**2+(dot.y-y)**2>=distance**2-1e-9)
  let turn=0
  const candidate=()=>Math.ceil(turn/2)*step*(turn%2?1:-1)
  while(!free(candidate()))turn++
  return [...done,{index,x:candidate()+0,y}]
 },[])
 const widest=Math.max(0,...placed.map(dot=>Math.abs(dot.x))),scale=widest>room/2?room/2/widest:1
 const offsets=new Map(placed.map(dot=>[dot.index,dot.x*scale]))
 return ys.map((_,index)=>offsets.get(index)||0)
}

/** Space between two groups, in dots. */
const GROUP_GAP=.6
const reach=(offsets:number[])=>Math.max(0,...offsets.map(Math.abs))
/**
 * Offsets for dots that belong to groups, such as the qPCR wells of each culture. Every group gets its own place,
 * side by side, when all dots then fit without covering each other; otherwise all dots form one swarm.
 * `width` is the room the dots take.
 */
export function groupedSwarm(groups:number[][],radius:number,room:number):{centres:number[];offsets:number[][];width:number} {
 const dot=radius*2+GAP,own=groups.map(group=>beeswarm(group,radius,Infinity)),column=2*Math.max(0,...own.map(reach))+dot*(1+GROUP_GAP)
 const centres=groups.map((_,i)=>(i-(groups.length-1)/2)*column),placed=own.map((offsets,i)=>offsets.map(x=>centres[i]+x))
 if(groups.length>0&&reach(placed.flat())<=room/2)return {centres,offsets:placed,width:2*reach(placed.flat())+dot}
 const starts=groups.map((_,i)=>groups.slice(0,i).reduce((sum,group)=>sum+group.length,0)),all=beeswarm(groups.flat(),radius,room)
 return {centres:groups.map(()=>0),offsets:groups.map((group,i)=>all.slice(starts[i],starts[i]+group.length)),width:2*reach(all)+dot}
}
