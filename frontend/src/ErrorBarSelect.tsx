import {ERROR_BAR_CHOICES,SPREAD_NAME,errorBarChoice,type ErrorBarChoice,type ErrorBarStyle} from './errorBars'

const LABEL:Record<ErrorBarChoice,string>={...SPREAD_NAME,none:'None'}

/** SD, SEM or none; what these mean is explained in the figure settings and the notes of each figure. */
export function ErrorBarSelect({style,onChange,label='Error bars of all figures'}:{style:ErrorBarStyle;onChange:(choice:ErrorBarChoice)=>void;label?:string}) {
 return <label className="error-bar-select">Error bars<select aria-label={label} title="SD: how much the cultures differ. SEM: how precisely their mean is known (SD ÷ √n)." value={errorBarChoice(style)} onChange={event=>onChange(event.target.value as ErrorBarChoice)}>{ERROR_BAR_CHOICES.map(choice=><option key={choice} value={choice}>{LABEL[choice]}</option>)}</select></label>
}
