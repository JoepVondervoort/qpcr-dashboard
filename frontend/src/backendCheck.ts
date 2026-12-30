/** Whether the running server knows everything this interface asks of it; read from its own description (/openapi.json). */
type Properties={properties?:Record<string,unknown>}
export type ServerDescription={paths?:Record<string,unknown>;components?:{schemas?:{AnalysisRequest?:Properties;SampleAnnotation?:Properties}}}

const EXPERIMENT='/api/projects/{project_id}/experiments/{experiment_id}'
export function serverProblem({paths,components}:ServerDescription):string {
 const analysis=components?.schemas?.AnalysisRequest?.properties,sample=components?.schemas?.SampleAnnotation?.properties
 // The confirmation of test assumptions was replaced by one question about the replicates.
 const current=analysis?.comparison_controls&&!analysis.assumptions_confirmed&&sample?.concentration_nm&&paths?.[`${EXPERIMENT}/quality-review`]&&paths[`${EXPERIMENT}/analysis-setup`]
 return current?'':'The running qPCR backend is outdated. Restart the backend with the current code, then refresh this page.'
}
