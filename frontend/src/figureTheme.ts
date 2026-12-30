/** Figure styling shared by screen display and every export; sizes are SVG user units. */
export const FIGURE_THEMES=['screen','journal','nature','science','cell'] as const
export type FigureThemeName=typeof FIGURE_THEMES[number]
/** Column widths in millimetres, and the size of the smallest text in print. */
export type FigureFormat={single:number;double:number;pt:number}
export type FigureTheme={
 name:FigureThemeName;label:string;detail:string;font:string;format:FigureFormat
 /** The sizes are those of this journal or publisher. */journal?:string
 text:{tick:number;axisTitle:number;legend:number;title:number;subtitle:number;footer:number}
 ink:string;muted:string;axis:string;axisWidth:number;gridColor:string;grid:boolean;yAxisLine:boolean;tickDirection:'out'|'none'
 baseline:{color:string;width:number;dash:string}
}
export type FigurePreset='single'|'double'

const SANS="Arial, Helvetica, 'Liberation Sans', sans-serif"
const GENERAL:FigureFormat={single:85,double:180,pt:8}
const JOURNAL:FigureTheme={name:'journal',label:'Journal',detail:'Arial, no grid lines',font:SANS,format:GENERAL,
 text:{tick:12,axisTitle:12,legend:12,title:13,subtitle:12,footer:12},
 ink:'#111111',muted:'#333333',axis:'#222222',axisWidth:1,gridColor:'#e6e6e6',grid:false,yAxisLine:true,tickDirection:'out',
 baseline:{color:'#555555',width:.9,dash:'3 2'}}

/**
 * Journal column widths and text sizes, as found on 2026-12-30. Nature: its own guide, research-figure-guide.nature.com (5–7 pt text).
 * Cell Press (two-column articles, 6–8 pt) and Science (57 and 121 mm, about 7 pt): from a published summary of their
 * guides, because the journals' pages could not be read. The app therefore tells authors to check the journal's page.
 */
const THEMES:Record<FigureThemeName,FigureTheme>={
 screen:{name:'screen',label:'Screen',detail:'light grid lines',font:"'Inter Variable', Inter, 'Helvetica Neue', Arial, 'Liberation Sans', sans-serif",format:GENERAL,
  text:{tick:12,axisTitle:13,legend:12,title:16,subtitle:12,footer:12},
  ink:'#1b2b30',muted:'#4a5c62',axis:'#5f7178',axisWidth:1,gridColor:'#eef2f2',grid:true,yAxisLine:true,tickDirection:'out',
  baseline:{color:'#7f9095',width:1,dash:'4 3'}},
 journal:JOURNAL,
 nature:{...JOURNAL,name:'nature',label:'Nature',journal:'Nature',format:{single:89,double:183,pt:7}},
 science:{...JOURNAL,name:'science',label:'Science',journal:'Science',format:{single:57,double:121,pt:7}},
 cell:{...JOURNAL,name:'cell',label:'Cell Press',journal:'Cell Press',format:{single:85,double:174,pt:7}},
}

/** Exports name fonts every recipient has: web fonts are neither embedded nor available when SVG is rendered to PNG. */
export const EXPORT_FONT=SANS

export function figureTheme(name:string):FigureTheme {return THEMES[(FIGURE_THEMES as readonly string[]).includes(name)?name as FigureThemeName:'screen']}

const POINT_MM=25.4/72
/** The drawing width that prints the smallest text (12 units) at the promised size. */
export function figureFrame(theme:FigureTheme,preset:FigurePreset):{units:number;mm:number} {
 const mm=theme.format[preset]
 // The general sizes keep round numbers, which are a little larger than 8 pt.
 if(theme.format===GENERAL)return {units:preset==='single'?360:720,mm}
 return {units:Math.floor(mm*theme.text.tick/(theme.format.pt*POINT_MM)),mm}
}
