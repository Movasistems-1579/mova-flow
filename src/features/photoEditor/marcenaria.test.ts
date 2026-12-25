import { describe, expect, it } from 'vitest'
import { STUDIO_TEMPLATES, projectFromTemplate, parseSavedProject, serializeProject, applyTypographyPreset } from './studioModel.ts'
const ids=['marcenaria-editorial','marcenaria-detalhes','marcenaria-prancha','marcenaria-entrega','marcenaria-comparativo','marcenaria-story']
describe('Coleção marcenaria',()=>{
 it('inclui seis modelos distintos e preserva catálogo anterior',()=>{
  expect(STUDIO_TEMPLATES.filter(t=>t.collection==='marcenaria').map(t=>t.id)).toEqual(ids)
  expect(STUDIO_TEMPLATES.filter(t=>!t.collection)).toHaveLength(13)
  for(const id of ids){
   const p=projectFromTemplate(id)
   expect(p.templateId).toBe(id)
   expect(p.layers.some(l=>l.kind==='photo')).toBe(true)
   expect(p.layers.some(l=>l.kind==='logo'&&l.rotation===0)).toBe(true)
   expect(p.layers.every(l=>l.x>=0&&l.y>=0&&l.x+l.width<=1.001&&l.y+l.height<=1.001)).toBe(true)
   expect(new Set(p.layers.map(l=>l.id)).size).toBe(p.layers.length)
   expect(p.layers.filter(l=>l.kind==='text').every(l=>!l.locked)).toBe(true)
  }
 })
 it('prancha e story mantêm formato nativo e comparação possui duas fotos',()=>{
   expect(projectFromTemplate('marcenaria-prancha').format).toBe('landscape')
   expect(projectFromTemplate('marcenaria-story').format).toBe('story')
   expect(projectFromTemplate('marcenaria-comparativo').layers.filter(l=>l.kind==='photo').map(l=>l.slot)).toEqual(['main','second'])
 })
 it('editar e reabrir preserva layout editorial sem aplicar preset legado',()=>{
  const p=projectFromTemplate('marcenaria-editorial');const l=p.layers.find(x=>x.id==='titulo')!
  expect(l.fontSize).toBeGreaterThan(30); l.text='COZINHA DE TESTE'; l.x=.07
  const saved=parseSavedProject(serializeProject(p,{main:null,second:null}))!
  expect(saved.project.layers).toEqual(p.layers)
  expect(applyTypographyPreset(saved.project,'movescolar-amplo').layers).toEqual(p.layers)
 })
})
