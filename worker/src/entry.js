// Entrypoint do Worker (P1 homologação local): o workerd recusa exports
// nomeados que não são handlers ("Incorrect type for map entry 'VERSION'").
// index.js mantém exports nomeados para os testes; o deploy usa só o default.
import worker from './index.js'
export default worker
