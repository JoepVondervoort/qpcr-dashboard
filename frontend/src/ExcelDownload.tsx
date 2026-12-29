import {useState} from 'react'
import {EXCEL_TYPE,excelName,fetchFile,saveFile} from './download'

type Props={/** The experiment's address in the API. */path:string;experiment:string
 /** One calculation from History instead of the current results. */
 calculation?:{key:string;savedAt:string};label:string;title?:string;className?:string;ariaLabel?:string}

/** Every gene in one Excel file. A refusal is shown here, because a plain link would save the message as a file. */
export function ExcelDownload({path,experiment,calculation,label,title,className='quiet-button',ariaLabel}:Props) {
 const [busy,setBusy]=useState(false),[error,setError]=useState('')
 async function download() {
  setBusy(true);setError('')
  try{
   const query=calculation?`?calculation=${encodeURIComponent(calculation.key)}`:''
   saveFile(await fetchFile(`${path}/export.xlsx${query}`),EXCEL_TYPE,excelName(experiment,calculation?.savedAt))
  }catch(reason){setError(reason instanceof Error?reason.message:'The Excel file could not be made.')}finally{setBusy(false)}
 }
 return <span className="excel-download"><button className={className} disabled={busy} title={title} aria-label={ariaLabel} onClick={()=>void download()}>{busy?'Preparing…':label}</button>
  {error&&<span className="excel-download-error" role="alert">{error}</span>}</span>
}
