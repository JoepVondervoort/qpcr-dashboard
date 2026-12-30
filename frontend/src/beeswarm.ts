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
