import './shared/styles/global.css'
import { onSessionReady } from './auth/session.js'
import { initRouter } from './router/index.js'
import { iniciarValoresOcultos } from './shared/utils/valoresOcultos.js'
import { iniciarTema } from './shared/utils/tema.js'
import { iniciarResumoCortex } from './modules/relatorios/cortexResumo.js'

iniciarTema()
iniciarValoresOcultos()

onSessionReady((perfil) => {
  initRouter()
  iniciarResumoCortex(perfil)
})
