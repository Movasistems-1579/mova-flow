import {describe,it,expect} from 'vitest'
import {newPost,parseCaption,fitText,postDimensions,validatePost,importPost} from './brandPost'
describe('posts institucionais',()=>{
 it('usa marcas e CTAs distintos, sem inventar oferta',()=>{const a=newPost('mova'),b=newPost('movescolar');expect(a.brand).toBe('mova');expect(a.handle).toBe('@sistemasmova');expect(b.handle).toBe('@movescolarmoveis');expect(a.cards.map(c=>c.title)).toContain('ORÇAMENTOS');expect(JSON.stringify(a)).not.toMatch(/7 dias grátis|24h|WhatsApp/i);expect(b.cards.map(c=>c.title)).toContain('SOB MEDIDA')})
 it('preserva legenda do Cérebro e título explicitamente separado',()=>{expect(parseCaption('Título: Organize seu negócio\n\nLegenda: Conheça o Gestão.')).toEqual({title:'Organize seu negócio',caption:'Conheça o Gestão.'});expect(parseCaption('Apenas uma legenda.')).toEqual({title:'',caption:'Apenas uma legenda.'})})
 it('quebra texto longo por largura sem perder palavras nem vazar',()=>{const r=fitText('Uma frase extensa mas legível',16,2,10,(s,n)=>s.length*n/2,100,3);expect(r.lines.join(' ')).toBe('Uma frase extensa mas legível');expect(r.lines.every(l=>l.length*r.size/2<=100)).toBe(true);expect(r.overflow).toBe(false)})
 it('detecta texto que não cabe',()=>{const r=fitText('x'.repeat(120),48,24,24,(s,n)=>s.length*n/2,100,1);expect(r.overflow).toBe(true)})
 it('formatos sociais reais',()=>{expect(postDimensions('feed')).toEqual([1080,1350]);expect(postDimensions('square')).toEqual([1080,1080]);expect(postDimensions('story')).toEqual([1080,1920])})
 it('rejeita arquivo de marca divergente, ou campos inválidos e não muda o atual',()=>{const a=newPost('mova');expect(importPost(JSON.stringify(a),'movescolar')).toBeNull();expect(importPost(JSON.stringify({...a,cards:[]}), 'mova')).toBeNull();expect(importPost(JSON.stringify(a),'mova')).toEqual(a);expect(validatePost({...a,title:''})).toContain('Informe a chamada principal.')})
})
import {postRevealAt} from './postMotion'
describe('animação institucional sem cortes',()=>{
 it('revela cabeçalho, mensagem, destaques e CTA em ordem e termina visível',()=>{expect(postRevealAt(0)).toEqual([0,0,0,0]);expect(postRevealAt(1.2)[0]).toBe(1);expect(postRevealAt(1.2)[3]).toBe(0);expect(postRevealAt(6)).toEqual([1,1,1,1])})
})
import {portfolioPost} from './brandPost'
it('preset de portfólio possui identidade própria e não inventa obra ou especificação',()=>{const p=portfolioPost();expect(p.brand).toBe('movescolar');expect(p.theme).toBe('light');expect(p.layout).toBe('vitrine');expect(p.kicker).toContain('ARACAJU');expect(p.title).not.toBe(newPost('mova').title)})
import {signaturePost} from './brandPost'
it('assinatura institucional é independente de foto e usa a marca MOVESCOLAR',()=>{const p=signaturePost();expect(p.brand).toBe('movescolar');expect(p.layout).toBe('signature');expect(p.theme).toBe('light');expect(importPost(JSON.stringify(p),'movescolar')).toEqual(p);expect(validatePost(p)).toEqual([])})

import {storyContentRect,applyBrandPreset} from './brandPost'
it('enquadra uma arte 4:5 na região central do Story sem reduzir largura ou cortar a arte',()=>{
 expect(storyContentRect()).toEqual({x:0,y:285,width:1080,height:1350})
 const r=storyContentRect();expect(r.y).toBeGreaterThanOrEqual(250);expect(r.y+r.height).toBeLessThanOrEqual(1920-250)
})
it('preserva formato selecionado quando aplica assinatura ou portfólio',()=>{
 for(const f of ['feed','story','square'] as const){const current={...newPost('movescolar'),format:f};for(const preset of [signaturePost(),portfolioPost()]){expect(applyBrandPreset(current,preset).format).toBe(f);expect(applyBrandPreset(current,preset).layout).toBe(preset.layout)}}
})
