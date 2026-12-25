import {describe,it,expect} from 'vitest'
import { emptyStudio, workspaceKey, changeProject, recordReview, addMaterial, kitFormats, makeImagePdf } from './creativeStudio'
describe('Oficina criativa',()=>{
 it('separa dados por empresa',()=>{expect(workspaceKey('abc')).not.toBe(workspaceKey('def'));expect(emptyStudio('JCS').brand.name).toBe('JCS')})
 it('registra aprovação explicitamente e invalida após alteração',()=>{
 const p=emptyStudio('A').project; expect(p.review.status).toBe('rascunho')
 const approved=recordReview(p,'aprovado','Cliente teste','2026-12-25')
 expect(approved.review.status).toBe('aprovado')
 expect(changeProject(approved,{title:'Mudou'}).review.status).toBe('rascunho')
 })
 it('recusa decisão sem identificação',()=>{expect(()=>recordReview(emptyStudio('A').project,'aprovado',' ','2026-12-25')).toThrow()})
 it('permite materiais próprios com cor válida, sem duplicação de nomes',()=>{
 const m=addMaterial([], {name:' Carvalho ',kind:'MDF',color:'#ae875c',note:'18 mm'});expect(m[0].name).toBe('Carvalho')
 expect(()=>addMaterial(m,{name:'carvalho',kind:'MDF',color:'#ae875c',note:''})).toThrow()
 expect(()=>addMaterial([],{name:'MDF',kind:'MDF',color:'red',note:''})).toThrow()
 })
 it('define formatos reais de divulgação',()=>{expect(kitFormats.map(x=>[x.width,x.height])).toEqual([[1080,1350],[1080,1920],[1920,1080],[1080,1080]])})
 it('gera PDF com imagem incorporada e offset xref válido',()=>{
 const jpg=new Uint8Array([255,216,255,217]);const bytes=makeImagePdf(jpg,1080,1350);const raw=new TextDecoder('latin1').decode(bytes);expect(raw.startsWith('%PDF-1.4')).toBe(true)
 expect(raw).toContain('/Filter /DCTDecode');const offset=Number(raw.match(/startxref\n(\d+)/)?.[1]);expect(raw.slice(offset,offset+4)).toBe('xref')
 })
})
