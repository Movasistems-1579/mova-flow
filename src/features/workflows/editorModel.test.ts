import { describe, expect, it } from 'vitest'
import { executeWorkflow } from './executeWorkflow'
import {
  blankWorkflow,
  editorIssues,
  parseKeyValues,
  seedWorkflows,
  toDefinition,
} from './editorModel'
import { validateWorkflow } from './validateWorkflow'

describe('editorModel', () => {
  it('converte o fluxo em branco numa definição válida e executável', async () => {
    const workflow = blankWorkflow()
    expect(editorIssues(workflow)).toEqual([])
    const definition = toDefinition(workflow)
    expect(validateWorkflow(definition)).toEqual([])
    const result = await executeWorkflow(definition, { input: { cliente: 'Maria' } })
    expect(result.status).toBe('succeeded')
    expect(result.context.status).toBe('novo')
  })

  it('fluxos de exemplo são válidos e o ramo da condição é seguido', async () => {
    const seeds = seedWorkflows()
    expect(seeds).toHaveLength(6)
    for (const seed of seeds) {
      expect(editorIssues(seed)).toEqual([])
      expect(validateWorkflow(toDefinition(seed))).toEqual([])
    }
    // Todos os templates genéricos executam com a própria entrada de exemplo;
    // os que têm espera/aprovação pausam aguardando, como devem.
    for (const seed of seeds) {
      const input = parseKeyValues(seed.sampleInputText)
      expect(input.errors).toEqual([])
      const result = await executeWorkflow(toDefinition(seed), { input: input.values })
      expect(['succeeded', 'waiting', 'waiting_approval']).toContain(result.status)
    }
    const triagem = seeds[0]
    const alto = await executeWorkflow(toDefinition(triagem), { input: { valor_potencial: 8500 } })
    expect(alto.status).toBe('succeeded')
    expect(alto.context.prioridade).toBe('alta')
    const baixo = await executeWorkflow(toDefinition(triagem), { input: { valor_potencial: 900 } })
    expect(baixo.status).toBe('succeeded')
    expect(baixo.context.prioridade).toBe('normal')
  })

  it('lê chave = valor com números, booleanos e texto', () => {
    const parsed = parseKeyValues('valor = 1500\nativo = true\ncliente = Maria Silva\n# comentário\n')
    expect(parsed.errors).toEqual([])
    expect(parsed.values).toEqual({ valor: 1500, ativo: true, cliente: 'Maria Silva' })
  })

  it('aponta erro em linha sem o formato chave = valor', () => {
    expect(parseKeyValues('valor 1500').errors).toHaveLength(1)
  })
})
