import {useEffect} from 'react'

const FOCUSABLE='.sidebar button:not(:disabled), .sidebar input:not(:disabled), .sidebar select:not(:disabled), .sidebar a[href]'

/** While the upload dialog is open: the page behind it stands still, Tab stays inside, and Escape closes it unless files are being imported. */
export function useUploadDialog(open:boolean,importing:boolean,setOpen:(open:boolean)=>void) {
 useEffect(()=>{
  if(!open)return
  const previous=document.activeElement as HTMLElement|null
  const overflow=document.body.style.overflow
  document.body.style.overflow='hidden'
  document.querySelector<HTMLButtonElement>('.upload-close')?.focus()
  function keys(event:KeyboardEvent){
   if(event.key==='Escape'&&!importing){setOpen(false);return}
   if(event.key!=='Tab')return
   const nodes=Array.from(document.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(node=>node.getClientRects().length>0)
   const first=nodes[0],last=nodes[nodes.length-1]
   if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus()}
   else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus()}
  }
  document.addEventListener('keydown',keys)
  return()=>{document.body.style.overflow=overflow;document.removeEventListener('keydown',keys);previous?.focus()}
 },[open,importing,setOpen])
}
